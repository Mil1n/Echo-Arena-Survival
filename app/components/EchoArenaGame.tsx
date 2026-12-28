"use client";

import { useEffect, useRef } from "react";
import type { Application, Graphics, Ticker } from "pixi.js";
import { ARENA_INFO, bossActions, bossInfo, difficultyAt, resolveRules } from "../paradox-rules";
import type { ArenaId, BossId, ModeId, RunConfig } from "../paradox-rules";
import { ECHO_STYLES, echoHit, echoShield, echoSynergy, prepareEcho } from "../paradox-echo";
import type { EchoStyle } from "../paradox-echo";
import { applyUpgrade, buildStats, initialBuild, upgradeOffer } from "../paradox-upgrades";
import type { UpgradeId, UpgradeOffer } from "../paradox-upgrades";
import { createRouteRecorder } from "../paradox-replay";
import type { ReplayData } from "../paradox-replay";

export type GameSettings = {
  volume: number;
  screenShake: boolean;
  flash: number;
  haptics: boolean;
  highContrast: boolean;
  quality?: "low" | "high";
  gamepad?: boolean;
};

export type GameResult = {
  score: number;
  survived: number;
  enemies: number;
  maxCombo: number;
  echoes: number;
  cause: string;
  title: string;
  won: boolean;
  mode: ModeId;
  arena: ArenaId;
  stage: number;
  bossKills: number;
  echoKills: number;
  replay?: ReplayData;
};

export type GameHud = {
  score: number;
  timeLeft: number;
  health: number;
  combo: number;
  echoes: number;
  echoCountdown: number;
  boss: boolean;
  elapsed: number;
  echoCap: number;
  bossName?: string;
  bossKills: number;
  objective?: string;
};

export type EchoArenaGameProps = {
  seed: number;
  settings: GameSettings;
  runConfig?: RunConfig;
  echoStyle?: EchoStyle;
  trailColor?: number;
  paused?: boolean;
  onOffer?: (offer: UpgradeOffer | null) => void;
  onGameOver: (result: GameResult) => void;
  onHud?: (hud: GameHud) => void;
};

/** Dispatch this event on `window` to activate the player's pulse. */
export const ECHO_ARENA_ACTION_EVENT = "echo-arena-action" as const;

/** Dispatch `new CustomEvent(ECHO_ARENA_PAUSE_EVENT, { detail: true | false })`. */
export const ECHO_ARENA_PAUSE_EVENT = "echo-arena-pause" as const;

const WORLD_WIDTH = 960;
const WORLD_HEIGHT = 600;
const ECHO_SECONDS = 6;
const PLAYER_RADIUS = 14;
const PLAYER_SPEED = 255;
const ATTACK_COOLDOWN = 0.72;
const ATTACK_RADIUS = 118;

type Point = { x: number; y: number };
type RecordingFrame = Point & { t: number; angle: number };
type RecordingAttack = Point & { t: number };

type EnemyKind = "hunter" | "charger" | "boss";
type EnemyState = "pursuit" | "telegraph" | "dash";

type Enemy = Point & {
  id: number;
  kind: EnemyKind;
  bossId?: BossId;
  attackIndex: number;
  drain?: Point & { at: number; radius: number };
  state: EnemyState;
  radius: number;
  speed: number;
  hp: number;
  maxHp: number;
  knockX: number;
  knockY: number;
  attackTimer: number;
  stateTimer: number;
  targetX: number;
  targetY: number;
  hitFlash: number;
  graphic: Graphics;
  telegraph: Graphics;
};

type Echo = {
  age: number;
  frames: RecordingFrame[];
  attacks: RecordingAttack[];
  graphic: Graphics;
  trace: Graphics;
};

type Hazard = Point & {
  radius: number;
  age: number;
  warmup: number;
  activeFor: number;
  hit: boolean;
  graphic: Graphics;
};

type Projectile = Point & {
  vx: number;
  vy: number;
  radius: number;
  age: number;
  life: number;
  graphic: Graphics;
};

type Particle = Point & {
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  graphic: Graphics;
};

type Pulse = Point & {
  age: number;
  duration: number;
  maxRadius: number;
  fromEcho: boolean;
  graphic: Graphics;
};

type PickupKind = "repair" | "charge";
type Pickup = Point & {
  kind: PickupKind;
  age: number;
  life: number;
  graphic: Graphics;
};

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const lengthSquared = (x: number, y: number) => x * x + y * y;

const normalizeSetting = (value: number) =>
  clamp(value > 1 ? value / 100 : value, 0, 1);

function createRng(seed: number) {
  let state = (seed >>> 0) || 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function removeGraphic(graphic: Graphics) {
  graphic.removeFromParent();
  graphic.destroy();
}

function sampleRecording(frames: RecordingFrame[], time: number): RecordingFrame {
  if (frames.length === 0) {
    return { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, angle: 0, t: time };
  }
  if (time <= frames[0].t) return frames[0];
  const last = frames[frames.length - 1];
  if (time >= last.t) return last;

  let low = 0;
  let high = frames.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (frames[middle].t <= time) low = middle;
    else high = middle;
  }

  const from = frames[low];
  const to = frames[high];
  const progress = clamp((time - from.t) / Math.max(0.0001, to.t - from.t), 0, 1);
  return {
    t: time,
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    angle: from.angle + (to.angle - from.angle) * progress,
  };
}

export default function EchoArenaGame({
  seed,
  settings,
  runConfig,
  echoStyle = "classic",
  trailColor = 0x51deff,
  paused = false,
  onOffer,
  onGameOver,
  onHud,
}: EchoArenaGameProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef(settings);
  const gameOverRef = useRef(onGameOver);
  const hudRef = useRef(onHud);
  const offerRef = useRef(onOffer);
  const pauseRef = useRef(paused);
  const mode = runConfig?.mode ?? "classic";
  const arena = runConfig?.arena ?? "core";
  const stage = runConfig?.stage ?? 0;
  useEffect(() => { offerRef.current = onOffer; }, [onOffer]);
  useEffect(() => { pauseRef.current = paused; }, [paused]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    gameOverRef.current = onGameOver;
  }, [onGameOver]);

  useEffect(() => {
    hudRef.current = onHud;
  }, [onHud]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    let app: Application | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let destroyed = false;
    let mediaQuery: MediaQueryList | null = null;
    let reducedMotion = false;
    let audioContext: AudioContext | null = null;

    const rules = resolveRules({mode,arena,seed,stage});
    const legacy = rules.mode === "classic" || rules.mode === "daily";
    const worldInfo = ARENA_INFO[rules.arena];
    const style: EchoStyle = !legacy && Object.hasOwn(ECHO_STYLES,echoStyle) ? echoStyle : "classic";
    const echoStyleColor = ECHO_STYLES[style].color;
    const playerTrail = Number.isInteger(trailColor) && trailColor>=0 && trailColor<=0xffffff ? trailColor : 0x51deff;
    const lowQuality = settingsRef.current.quality === "low";
    const roundSeconds = rules.duration;
    const timerText = (elapsed: number) => roundSeconds === null ? Math.floor(elapsed) : Math.max(0, Math.ceil(roundSeconds-elapsed));
    const gameRng = createRng(rules.seed ^ 0x51f15e);
    const fxRng = createRng(seed ^ 0xa7c3e21);

    const initialize = async () => {
      const { Application, Container, Graphics } = await import("pixi.js");
      const pixi = new Application();
      await pixi.init({
        antialias: !lowQuality,
        autoDensity: true,
        background: "#05060b",
        preference: "webgl",
        resolution: lowQuality ? 1 : Math.min(window.devicePixelRatio || 1, 2),
        width: Math.max(1, host.clientWidth),
        height: Math.max(1, host.clientHeight),
      });

      if (destroyed) {
        pixi.destroy(true, { children: true });
        return;
      }

      app = pixi;
      const canvas = pixi.canvas;
      canvas.style.display = "block";
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      canvas.style.touchAction = "none";
      canvas.setAttribute("aria-hidden", "true");
      host.appendChild(canvas);

      mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      reducedMotion = mediaQuery.matches;
      const onMotionPreference = (event: MediaQueryListEvent) => {
        reducedMotion = event.matches;
      };
      mediaQuery.addEventListener("change", onMotionPreference);

      const world = new Container();
      const backgroundLayer = new Container();
      const traceLayer = new Container();
      const hazardLayer = new Container();
      const entityLayer = new Container();
      const effectLayer = new Container();
      const overlayLayer = new Container();
      world.addChild(
        backgroundLayer,
        traceLayer,
        hazardLayer,
        entityLayer,
        effectLayer,
        overlayLayer,
      );
      pixi.stage.addChild(world);

      const background = new Graphics();
      const playerGraphic = new Graphics();
      const playerCooldown = new Graphics();
      const flashGraphic = new Graphics();
      backgroundLayer.addChild(background);
      const terrainGraphic = new Graphics();
      const plateGraphic = new Graphics();
      backgroundLayer.addChild(terrainGraphic, plateGraphic);
      entityLayer.addChild(playerGraphic, playerCooldown);
      overlayLayer.addChild(flashGraphic);

      const stars = Array.from({ length: 38 }, () => ({
        x: 24 + fxRng() * (WORLD_WIDTH - 48),
        y: 24 + fxRng() * (WORLD_HEIGHT - 48),
        radius: 0.5 + fxRng() * 1.3,
      }));

      let lastHighContrast = settingsRef.current.highContrast;
      const drawBackground = () => {
        const contrast = settingsRef.current.highContrast;
        background.clear();
        background.rect(0, 0, WORLD_WIDTH, WORLD_HEIGHT).fill({
          color: contrast ? 0x02050a : worldInfo.background,
        });

        for (let x = 40; x < WORLD_WIDTH; x += 80) {
          background
            .moveTo(x, 0)
            .lineTo(x, WORLD_HEIGHT)
            .stroke({ color: contrast ? 0x16304a : worldInfo.grid, width: 1, alpha: 0.72 });
        }
        for (let y = 40; y < WORLD_HEIGHT; y += 80) {
          background
            .moveTo(0, y)
            .lineTo(WORLD_WIDTH, y)
            .stroke({ color: contrast ? 0x16304a : worldInfo.grid, width: 1, alpha: 0.72 });
        }
        background
          .circle(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 160)
          .stroke({ color: worldInfo.ring, width: 1, alpha: 0.5 })
          .circle(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 265)
          .stroke({ color: worldInfo.ring, width: 1, alpha: 0.34 });
        for (const star of stars) {
          background.circle(star.x, star.y, star.radius).fill({
            color: contrast ? 0x9defff : 0x43536c,
            alpha: contrast ? 0.62 : 0.35,
          });
        }
        background
          .roundRect(8, 8, WORLD_WIDTH - 16, WORLD_HEIGHT - 16, 20)
          .stroke({ color: contrast ? 0x63eaff : worldInfo.border, width: contrast ? 3 : 2, alpha: 0.9 });
      };
      drawBackground();

      playerGraphic
        .circle(0, 0, PLAYER_RADIUS + 5)
        .fill({ color: 0x0b1b2b, alpha: 0.94 })
        .stroke({ color: 0x72f4ff, width: 2, alpha: 0.48 })
        .circle(0, 0, PLAYER_RADIUS)
        .fill({ color: 0x57e9ff })
        .stroke({ color: 0xf4feff, width: 3 })
        .poly([4, 0, -5, -5, -2, 0, -5, 5])
        .fill({ color: 0x07131d });

      const player = {
        x: WORLD_WIDTH / 2,
        y: WORLD_HEIGHT / 2,
        vx: 0,
        vy: 0,
        angle: 0,
        health: rules.initialHealth,
        invulnerable: 0,
        cooldown: 0,
      };
      playerGraphic.position.set(player.x, player.y);
      playerCooldown.position.set(player.x, player.y);

      const enemies: Enemy[] = [];
      const echoes: Echo[] = [];
      const hazards: Hazard[] = [];
      const projectiles: Projectile[] = [];
      const particles: Particle[] = [];
      const pulses: Pulse[] = [];
      const pickups: Pickup[] = [];
      const movementHistory: RecordingFrame[] = [
        { x: player.x, y: player.y, angle: 0, t: 0 },
      ];
      const attackHistory: RecordingAttack[] = [];
      const recorder = createRouteRecorder();
      recorder.sample(0,player.x,player.y);
      // Three independent targets. No enemy attacks in puzzle mode; only an
      // echo's recorded pulse activates each plate.
      const puzzleRng=createRng(rules.seed ^ 0x44877ac);
      const plates=rules.puzzle ? [[185,170],[775,170],[480,457]].map(([x,y])=>({
        x:x+(puzzleRng()-.5)*24,y:y+(puzzleRng()-.5)*24,lit:false
      })) : [];
      const drawPlates=()=>{
        plateGraphic.clear();
        for(const plate of plates){
          plateGraphic.circle(plate.x,plate.y,36).fill({color:plate.lit?0x65efb0:0x9b6bff,alpha:plate.lit?.34:.12})
            .stroke({color:plate.lit?0x8dffbd:0xc2a1ff,width:3})
            .circle(plate.x,plate.y,10).fill({color:plate.lit?0x75ff9b:0x4c376d});
        }
      };
      drawPlates();
      const pendingTraps: (Point & { at:number; marker:Graphics })[]=[];
      let build=initialBuild(),stats=buildStats(build);
      let upgradeLevel=1, nextUpgradeAt=18, awaitingOffer:UpgradeOffer|null=null;

      const keys = new Set<string>();
      let pointerActive = false;
      let pointerId = -1;
      let pointerTarget: Point = { x: player.x, y: player.y };
      let elapsed = 0;
      let score = 0;
      let kills = 0;
      let combo = 0;
      let maxCombo = 0;
      let comboTimer = 0;
      let echoesCreated = 0;
      let nextEchoAt = ECHO_SECONDS;
      let bossIndex=0, nextSurvivalBossAt=300;
      let bossKills=0, echoKills=0;
      let padPressed=false;
      let enemySpawnTimer = 0.5;
      let hazardSpawnTimer = 7.5;
      let pickupSpawnTimer = 9;
      let historyTimer = 0;
      let trailTimer = 0;
      let hudTimer = 0;
      let shakeAmount = 0;
      let flashAmount = 0;
      let hitStop = 0;
      let enemyId = 0;
      let ended = false;
      let manuallyPaused = pauseRef.current;
      let visibilityPaused = document.hidden;
      let focusPaused = false;
      let portraitCamera = false;
      let cameraBaseX = 0;
      let cameraBaseY = 0;

      const isPaused = () => manuallyPaused || visibilityPaused || focusPaused || !!awaitingOffer;

      const getCameraTarget = (): Point => {
        const screenWidth = pixi.screen.width;
        const screenHeight = pixi.screen.height;
        const scale = world.scale.x;
        const scaledWidth = WORLD_WIDTH * scale;
        const scaledHeight = WORLD_HEIGHT * scale;
        const minX = Math.min(0, screenWidth - scaledWidth);
        const minY = Math.min(0, screenHeight - scaledHeight);

        if (!portraitCamera) {
          return {
            x: (screenWidth - scaledWidth) / 2,
            y: (screenHeight - scaledHeight) / 2,
          };
        }

        return {
          x: clamp(screenWidth / 2 - player.x * scale, minX, 0),
          y: clamp(screenHeight / 2 - player.y * scale, minY, 0),
        };
      };

      const updateCamera = (dt: number, snap = false) => {
        const target = getCameraTarget();
        const follow = snap || reducedMotion ? 1 : Math.min(1, dt * 8.5);
        cameraBaseX += (target.x - cameraBaseX) * follow;
        cameraBaseY += (target.y - cameraBaseY) * follow;
      };

      const ensureAudio = () => {
        if (!audioContext) {
          const AudioContextClass =
            window.AudioContext ??
            (window as typeof window & { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (AudioContextClass) audioContext = new AudioContextClass();
        }
        if (audioContext?.state === "suspended") void audioContext.resume();
        return audioContext;
      };

      const playTone = (
        frequency: number,
        endFrequency: number,
        duration: number,
        gainValue: number,
        type: OscillatorType = "sine",
        delay = 0,
      ) => {
        const context = ensureAudio();
        if (!context) return;
        const masterVolume = normalizeSetting(settingsRef.current.volume);
        if (masterVolume <= 0) return;
        const start = context.currentTime + delay;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(frequency, start);
        oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), start + duration);
        gain.gain.setValueAtTime(Math.max(0.0001, gainValue * masterVolume), start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + duration + 0.02);
      };

      const sfx = (kind: "pulse" | "echo" | "hit" | "hurt" | "pickup" | "boss" | "win") => {
        if (kind === "pulse") playTone(245, 78, 0.16, 0.12, "sine");
        if (kind === "echo") playTone(510, 250, 0.2, 0.045, "triangle");
        if (kind === "hit") playTone(150, 72, 0.09, 0.045, "square");
        if (kind === "hurt") playTone(112, 42, 0.25, 0.15, "sawtooth");
        if (kind === "pickup") {
          playTone(520, 820, 0.13, 0.09, "sine");
          playTone(760, 1080, 0.12, 0.06, "sine", 0.08);
        }
        if (kind === "boss") {
          playTone(88, 44, 0.5, 0.18, "sawtooth");
          playTone(140, 64, 0.46, 0.09, "square", 0.05);
        }
        if (kind === "win") {
          playTone(330, 660, 0.18, 0.08, "triangle");
          playTone(495, 990, 0.24, 0.07, "triangle", 0.13);
        }
      };

      const vibrate = (pattern: number | number[]) => {
        if (settingsRef.current.haptics && "vibrate" in navigator) {
          navigator.vibrate(pattern);
        }
      };

      const spawnParticle = (
        x: number,
        y: number,
        color: number,
        speed: number,
        life: number,
        size: number,
        angle = fxRng() * Math.PI * 2,
      ) => {
        if (particles.length >= (lowQuality ? 65 : reducedMotion ? 90 : 220)) {
          const oldest = particles.shift();
          if (oldest) removeGraphic(oldest.graphic);
        }
        const graphic = new Graphics();
        graphic.circle(0, 0, size).fill({ color, alpha: 0.95 });
        graphic.position.set(x, y);
        effectLayer.addChild(graphic);
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life,
          maxLife: life,
          size,
          graphic,
        });
      };

      const burst = (x: number, y: number, color: number, count: number, speed = 150) => {
        const adjustedCount = lowQuality || reducedMotion ? Math.ceil(count * 0.45) : count;
        for (let index = 0; index < adjustedCount; index += 1) {
          spawnParticle(
            x,
            y,
            color,
            25 + fxRng() * speed,
            0.22 + fxRng() * 0.38,
            1.2 + fxRng() * 2.8,
          );
        }
      };

      const createPulseVisual = (x: number, y: number, echo: boolean, radius: number) => {
        const graphic = new Graphics();
        graphic.position.set(x, y);
        effectLayer.addChild(graphic);
        pulses.push({
          x,
          y,
          age: 0,
          duration: echo ? 0.42 : 0.34,
          maxRadius: radius,
          fromEcho: echo,
          graphic,
        });
      };

      const spawnPickup = (x: number, y: number, kind?: PickupKind) => {
        if (pickups.length >= 8) return;
        const resolvedKind = kind ?? (gameRng() < 0.34 ? "repair" : "charge");
        const graphic = new Graphics();
        const color = resolvedKind === "repair" ? 0x75ff9b : 0xffdc62;
        graphic
          .poly([0, -10, 9, 0, 0, 10, -9, 0])
          .fill({ color, alpha: 0.96 })
          .stroke({ color: 0xffffff, width: 2, alpha: 0.9 });
        if (resolvedKind === "repair") {
          graphic
            .moveTo(-4, 0)
            .lineTo(4, 0)
            .moveTo(0, -4)
            .lineTo(0, 4)
            .stroke({ color: 0x173820, width: 2 });
        } else {
          graphic.poly([-2, -6, 4, -6, 0, 0, 5, 0, -4, 7, -1, 1, -5, 1]).fill({
            color: 0x4f3600,
          });
        }
        graphic.position.set(x, y);
        entityLayer.addChild(graphic);
        pickups.push({ x, y, kind: resolvedKind, age: 0, life: 12, graphic });
      };

      const spawnProjectile = (x: number, y: number, angle: number, speed: number) => {
        if (projectiles.length >= 50) return;
        const graphic = new Graphics();
        graphic
          .circle(0, 0, 5)
          .fill({ color: 0xff3d55 })
          .stroke({ color: 0xffe4d8, width: 1.5 });
        graphic.position.set(x, y);
        entityLayer.addChild(graphic);
        projectiles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          radius: 5,
          age: 0,
          life: 5.2,
          graphic,
        });
      };

      const spawnHazard = (x: number, y: number, radius: number, warmup = 1.05) => {
        if (hazards.length >= 18) return;
        const graphic = new Graphics();
        graphic.position.set(x, y);
        hazardLayer.addChild(graphic);
        hazards.push({
          x,
          y,
          radius,
          age: 0,
          warmup,
          activeFor: 0.45,
          hit: false,
          graphic,
        });
      };

      const drawEnemy = (enemy: Enemy) => {
        const graphic = enemy.graphic;
        const contrast = settingsRef.current.highContrast;
        graphic.clear();
        if (enemy.kind === "hunter") {
          graphic
            .poly([
              0,
              -enemy.radius,
              enemy.radius,
              enemy.radius * 0.75,
              0,
              enemy.radius * 0.45,
              -enemy.radius,
              enemy.radius * 0.75,
            ])
            .fill({ color: 0xff334d })
            .stroke({ color: contrast ? 0xffffff : 0xff9aa7, width: contrast ? 2.5 : 1.5 });
        } else if (enemy.kind === "charger") {
          graphic
            .poly([
              0,
              -enemy.radius - 3,
              enemy.radius,
              enemy.radius,
              0,
              enemy.radius * 0.5,
              -enemy.radius,
              enemy.radius,
            ])
            .fill({ color: 0xff6038 })
            .stroke({ color: contrast ? 0xffffff : 0xffb38e, width: contrast ? 3 : 2 })
            .circle(0, 2, 4)
            .fill({ color: 0x30070a });
        } else {
          graphic
            .circle(0, 0, enemy.radius + 7)
            .fill({ color: 0x2b060e, alpha: 0.9 })
            .stroke({ color: 0xff2d51, width: 4 })
            .poly([
              0,
              -enemy.radius,
              enemy.radius * 0.92,
              -enemy.radius * 0.25,
              enemy.radius * 0.58,
              enemy.radius,
              -enemy.radius * 0.58,
              enemy.radius,
              -enemy.radius * 0.92,
              -enemy.radius * 0.25,
            ])
            .fill({ color: legacy ? 0xd91f43 : bossInfo[enemy.bossId ?? "collector"].color })
            .stroke({ color: contrast ? 0xffffff : 0xff8aa1, width: 2.5 })
            .circle(0, 0, 9)
            .fill({ color: 0xffd35a });
        }
      };

      const spawnEnemy = (forcedKind?: EnemyKind, bossId:BossId="collector") => {
        const difficulty = legacy ? elapsed/60 : difficultyAt(elapsed,rules);
        const kind: EnemyKind =
          forcedKind ??
          (elapsed > 14 && gameRng() < 0.23 + difficulty * 0.17 ? "charger" : "hunter");
        const side = Math.floor(gameRng() * 4);
        const inset = 22;
        let x = inset;
        let y = inset;
        if (side === 0) {
          x = 30 + gameRng() * (WORLD_WIDTH - 60);
          y = inset;
        } else if (side === 1) {
          x = WORLD_WIDTH - inset;
          y = 30 + gameRng() * (WORLD_HEIGHT - 60);
        } else if (side === 2) {
          x = 30 + gameRng() * (WORLD_WIDTH - 60);
          y = WORLD_HEIGHT - inset;
        } else {
          x = inset;
          y = 30 + gameRng() * (WORLD_HEIGHT - 60);
        }

        const radius = kind === "boss" ? 34 : kind === "charger" ? 16 : 13;
        const hp =
          kind === "boss"
            ? (legacy ? 42 : bossInfo[bossId].hp)
            : kind === "charger"
              ? 4 + Math.floor(difficulty * 2)
              : 2 + Math.floor(difficulty * 2);
        const graphic = new Graphics();
        const telegraph = new Graphics();
        entityLayer.addChild(graphic);
        hazardLayer.addChild(telegraph);
        const enemy: Enemy = {
          id: enemyId++,
          x,
          y,
          kind,
          bossId: kind==="boss" ? bossId : undefined,
          attackIndex:0,
          state: "pursuit",
          radius,
          speed: (kind === "boss" ? (legacy ? 42 : bossInfo[bossId].speed) : kind === "charger" ? 80 : 66 + difficulty * 42) * rules.speedScale,
          hp,
          maxHp: hp,
          knockX: 0,
          knockY: 0,
          attackTimer: kind === "boss" ? 2.1 : 1.4 + gameRng() * 1.6,
          stateTimer: 0,
          targetX: player.x,
          targetY: player.y,
          hitFlash: 0,
          graphic,
          telegraph,
        };
        drawEnemy(enemy);
        graphic.position.set(x, y);
        enemies.push(enemy);
        burst(x, y, kind === "boss" ? 0xffd35a : 0xff3b55, kind === "boss" ? 26 : 8, 120);
        if (kind === "boss") {

          shakeAmount = Math.max(shakeAmount, 13);
          flashAmount = Math.max(flashAmount, 0.7);
          sfx("boss");
          vibrate([25, 35, 65]);
        }
      };

      const deleteEnemy = (index: number) => {
        const enemy = enemies[index];
        removeGraphic(enemy.graphic);
        removeGraphic(enemy.telegraph);
        enemies.splice(index, 1);
      };

      const killEnemy = (index: number, fromEcho: boolean) => {
        const enemy = enemies[index];
        const boss = enemy.kind === "boss";
        const reward = boss ? 1800 : enemy.kind === "charger" ? 150 : 90;
        combo += 1;
        maxCombo = Math.max(maxCombo, combo);
        comboTimer = 2.7;
        score += reward * Math.max(1, Math.min(combo, 12)) + (fromEcho ? 45 : 0);
        kills += 1;
        if(fromEcho)echoKills++;
        if(boss)bossKills++;
        burst(enemy.x, enemy.y, boss ? 0xffd35a : 0xff4059, boss ? 35 : 13, boss ? 260 : 170);
        if (boss || gameRng() < 0.12) spawnPickup(enemy.x, enemy.y, boss ? "repair" : undefined);
        if (boss) {
          flashAmount = Math.max(flashAmount, 1);
          shakeAmount = Math.max(shakeAmount, 18);
          hitStop = reducedMotion ? 0 : 0.11;
          sfx("win");
          vibrate([30, 20, 90]);
        } else {
          sfx("hit");
        }
        deleteEnemy(index);
      };

      const damagePlayer = (amount: number, cause: string) => {
        if (ended || player.invulnerable > 0) return;
        const shield=legacy?1:echoShield(style,player,echoes.map(e=>({x:e.graphic.position.x,y:e.graphic.position.y})));
        player.health = Math.max(0, player.health - amount*rules.damageScale*stats.shieldScale*shield);
        player.invulnerable = 0.72;
        combo = 0;
        comboTimer = 0;
        flashAmount = Math.max(flashAmount, 0.68);
        shakeAmount = Math.max(shakeAmount, 10);
        hitStop = reducedMotion ? 0 : 0.055;
        burst(player.x, player.y, 0xff3654, 16, 190);
        sfx("hurt");
        vibrate(45);
        if (player.health <= 0) finish(false, cause);
      };

      const doPulse = (x: number, y: number, fromEcho: boolean, source?:Echo, secondary=false) => {
        if(ended)return;
        const synergy=fromEcho&&!legacy&&!!source&&echoSynergy({x,y},echoes.filter(e=>e!==source).map(e=>({x:e.graphic.position.x,y:e.graphic.position.y})))>1;
        const mod=fromEcho?echoHit(style,synergy):{radiusScale:1,damageScale:1,trapDelay:0};
        const radius = (fromEcho ? ATTACK_RADIUS * 0.91 : ATTACK_RADIUS)*mod.radiusScale*stats.radiusScale;
        createPulseVisual(x, y, fromEcho,radius);
        if(fromEcho&&mod.trapDelay>0&&!secondary&&pendingTraps.length<24){
          const marker=new Graphics();
          marker.circle(x,y,radius*.48).stroke({color:echoStyleColor,alpha:.65,width:2});
          effectLayer.addChild(marker);
          pendingTraps.push({x,y,at:elapsed+mod.trapDelay,marker});
        }
        if(fromEcho&&rules.puzzle){
          for(const plate of plates)if(!plate.lit&&lengthSquared(x-plate.x,y-plate.y)<=(radius+15)**2){
            plate.lit=true;score+=300;burst(plate.x,plate.y,0x75ff9b,16,130);drawPlates();
          }
          if(plates.every(p=>p.lit)){finish(true,"Все три плиты активированы импульсами эха");return;}
        }
        burst(x, y, fromEcho ? 0x8b7cff : 0x5ff3ff, fromEcho ? 7 : 11, 110);
        if (fromEcho) sfx("echo");

        const radiusSquared = radius * radius;
        let connected = false;
        for (let index = enemies.length - 1; index >= 0; index -= 1) {
          const enemy = enemies[index];
          const dx = enemy.x - x;
          const dy = enemy.y - y;
          if (lengthSquared(dx, dy) > (radius + enemy.radius) ** 2) continue;
          connected = true;
          const distance = Math.max(1, Math.hypot(dx, dy));
          const force = fromEcho ? 155 : 215;
          enemy.knockX += (dx / distance) * force;
          enemy.knockY += (dy / distance) * force;
          enemy.hitFlash = 0.11;
          enemy.hp -= fromEcho ? 1.35*mod.damageScale*stats.echoDamageScale : 2.15*stats.damageScale;
          if (enemy.hp <= 0) killEnemy(index, fromEcho);
        }

        for (let index = projectiles.length - 1; index >= 0; index -= 1) {
          const projectile = projectiles[index];
          if (lengthSquared(projectile.x - x, projectile.y - y) <= radiusSquared) {
            burst(projectile.x, projectile.y, 0x75efff, 4, 80);
            removeGraphic(projectile.graphic);
            projectiles.splice(index, 1);
            score += fromEcho ? 16 : 24;
            connected = true;
          }
        }

        if (connected && !fromEcho) {
          shakeAmount = Math.max(shakeAmount, 3.5);
          hitStop = reducedMotion ? 0 : Math.max(hitStop, 0.025);
        }
      };

      const triggerAttack = () => {
        if (ended || isPaused() || player.cooldown > 0) return;
        player.cooldown = ATTACK_COOLDOWN*stats.cooldownScale;
        attackHistory.push({ t: elapsed, x: player.x, y: player.y });
        recorder.sample(elapsed,player.x,player.y,true);
        doPulse(player.x, player.y, false);
        sfx("pulse");
      };

      const createEcho = () => {
        const windowStart = Math.max(0, elapsed - ECHO_SECONDS);
        const rawFrames = movementHistory.filter((frame) => frame.t >= windowStart - 0.06);
        if (rawFrames.length < 2) return;
        const frames = rawFrames.map((frame) => ({
          ...frame,
          t: clamp(frame.t - windowStart, 0, ECHO_SECONDS),
        }));
        if (frames[0].t > 0.001) {
          frames.unshift({ ...frames[0], t: 0 });
        }
        const finalFrame = frames[frames.length - 1];
        if (finalFrame.t < ECHO_SECONDS) {
          frames.push({ ...finalFrame, t: ECHO_SECONDS });
        }
        const attacks = attackHistory
          .filter((attack) => attack.t >= windowStart && attack.t <= elapsed)
          .map((attack) => ({ ...attack, t: clamp(attack.t - windowStart, 0, ECHO_SECONDS) }));

        const prepared=prepareEcho(style,frames,attacks,ECHO_SECONDS);
        const echoFrames=prepared.frames,echoAttacks=prepared.attacks;
        if(echoes.length>=rules.echoCap){const oldest=echoes.shift();if(oldest){removeGraphic(oldest.graphic);removeGraphic(oldest.trace);}}
        const trace = new Graphics();
        trace.moveTo(echoFrames[0].x, echoFrames[0].y);
        for (let index = 1; index < echoFrames.length; index += 2) {
          trace.lineTo(echoFrames[index].x, echoFrames[index].y);
        }
        trace.stroke({ color: legacy?0x786bff:echoStyleColor, width: 2, alpha: legacy?.16:.28 });
        traceLayer.addChild(trace);

        const graphic = new Graphics();
        graphic
          .circle(0, 0, PLAYER_RADIUS + 3)
          .fill({ color: legacy?0x766bff:echoStyleColor, alpha: 0.18 })
          .stroke({ color: legacy?0xa59cff:echoStyleColor, width: 2, alpha: 0.72 })
          .circle(0, 0, 6)
          .fill({ color: 0x9ef7ff, alpha: 0.62 });
        graphic.alpha = 0.74;
        const first = echoFrames[0];
        graphic.position.set(first.x, first.y);
        entityLayer.addChild(graphic);
        echoes.push({ age: 0, frames:echoFrames, attacks:echoAttacks, graphic, trace });
        echoesCreated += 1;
        burst(first.x, first.y, 0x8d83ff, 18, 135);
        flashAmount = Math.max(flashAmount, 0.24);
        sfx("echo");
      };

      const getTitle = (won: boolean) => {
        if (won && combo >= 8) return "Повелитель комбо";
        if (won && player.health <= 25) return "На последнем импульсе";
        if (won && kills >= 28) return "Гроза красного роя";
        if (won) return "Архитектор эха";
        if (elapsed >= 45) return "Почти легенда";
        if (echoesCreated >= 5) return "Король паники";
        return "Смелый оригинал";
      };

      function finish(won: boolean, cause: string) {
        if (ended) return;
        ended = true;
        awaitingOffer=null;offerRef.current?.(null);
        if (won) {
          score += Math.round(player.health * 18 + 1500);
          sfx("win");
          vibrate([25, 20, 25]);
          flashAmount = Math.max(flashAmount, 0.8);
        }
        const result: GameResult = {
          score: Math.round(score),
          survived: Math.min(roundSeconds??elapsed, Math.round(elapsed * 10) / 10),
          enemies: kills,
          maxCombo,
          echoes: echoesCreated,
          cause,
          title: getTitle(won),
          won,mode:rules.mode,arena:rules.arena,stage:rules.stage,bossKills,echoKills,
          replay:(recorder.sample(elapsed,player.x,player.y),recorder.finish()),
        };
        hudRef.current?.({
          score: result.score,
          timeLeft: timerText(elapsed),
          health: Math.round(player.health),
          combo,
          echoes: echoes.length,
          echoCountdown: 0,
          boss: enemies.some((enemy) => enemy.kind === "boss"),
          bossName: enemies.some(enemy=>enemy.kind==="boss")?bossInfo[enemies.find(enemy=>enemy.kind==="boss")?.bossId??"collector"].name:undefined,
          elapsed: Math.round(elapsed*10)/10, echoCap:rules.echoCap,bossKills,
          objective:rules.puzzle?`Активировано ${plates.filter(p=>p.lit).length}/3`:rules.bossGoal?`Боссы ${bossKills}/${rules.bossGoal}`:undefined,
        });
        queueMicrotask(() => gameOverRef.current(result));
      }

      const emitHud = () => {
        hudRef.current?.({
          score: Math.round(score),
          timeLeft: timerText(elapsed),
          health: Math.round(player.health),
          combo,
          echoes: echoes.length,
          echoCountdown: Math.max(0, Math.ceil(nextEchoAt - elapsed)),
          boss: enemies.some((enemy) => enemy.kind === "boss"),
          bossName: enemies.some(enemy=>enemy.kind==="boss")?bossInfo[enemies.find(enemy=>enemy.kind==="boss")?.bossId??"collector"].name:undefined,
          elapsed: Math.round(elapsed*10)/10, echoCap:rules.echoCap,bossKills,
          objective:rules.puzzle?`Активировано ${plates.filter(p=>p.lit).length}/3`:rules.bossGoal?`Боссы ${bossKills}/${rules.bossGoal}`:undefined,
        });
      };

      const toWorldPoint = (event: PointerEvent): Point => {
        const bounds = canvas.getBoundingClientRect();
        const screenX = ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * pixi.screen.width;
        const screenY = ((event.clientY - bounds.top) / Math.max(1, bounds.height)) * pixi.screen.height;
        return {
          x: clamp((screenX - world.position.x) / Math.max(0.001, world.scale.x), 10, WORLD_WIDTH - 10),
          y: clamp((screenY - world.position.y) / Math.max(0.001, world.scale.y), 10, WORLD_HEIGHT - 10),
        };
      };

      const onKeyDown = (event: KeyboardEvent) => {
        const target = event.target;
        if (
          isPaused() ||
          (target instanceof HTMLElement &&
            (target.matches("input, textarea, select, button, [contenteditable='true']") ||
              Boolean(target.closest("[role='dialog']"))))
        ) {
          return;
        }
        const key = event.key.toLowerCase();
        if (
          key === "w" ||
          key === "a" ||
          key === "s" ||
          key === "d" ||
          key.startsWith("arrow") ||
          event.code === "Space"
        ) {
          event.preventDefault();
        }
        keys.add(key);
        if (event.code === "Space" && !event.repeat) triggerAttack();
      };

      const onKeyUp = (event: KeyboardEvent) => {
        keys.delete(event.key.toLowerCase());
      };

      const onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0 && event.pointerType === "mouse") return;
        event.preventDefault();
        host.focus({ preventScroll: true });
        pointerActive = true;
        pointerId = event.pointerId;
        pointerTarget = toWorldPoint(event);
        canvas.setPointerCapture?.(event.pointerId);
        triggerAttack();
      };

      const onPointerMove = (event: PointerEvent) => {
        if (!pointerActive || event.pointerId !== pointerId) return;
        event.preventDefault();
        pointerTarget = toWorldPoint(event);
      };

      const onPointerUp = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        pointerActive = false;
        pointerId = -1;
        if (canvas.hasPointerCapture?.(event.pointerId)) {
          canvas.releasePointerCapture(event.pointerId);
        }
      };

      const onWindowBlur = () => {
        keys.clear();
        pointerActive = false;
        pointerId = -1;
        focusPaused = true;
      };

      const onWindowFocus = () => {
        focusPaused = false;
      };

      const onVisibilityChange = () => {
        visibilityPaused = document.hidden;
        if (visibilityPaused) {
          keys.clear();
          pointerActive = false;
          pointerId = -1;
        }
      };

      const onExternalAction = () => triggerAttack();
      const onExternalPause = (event: Event) => {
        const detail = (event as CustomEvent<boolean>).detail;
        if (typeof detail !== "boolean") return;
        manuallyPaused = detail;
        if (detail) {
          keys.clear();
          pointerActive = false;
          pointerId = -1;
          if (audioContext?.state === "running") void audioContext.suspend();
        }
      };

      const onUpgrade = (event:Event)=>{
        const selection=(event as CustomEvent<{level:number;id:UpgradeId}>).detail;
        if(ended||!awaitingOffer||!selection||selection.level!==awaitingOffer.level||!awaitingOffer.choices.includes(selection.id))return;
        const before=stats.healthHeal;
        build=applyUpgrade(build,selection.id);stats=buildStats(build);
        player.health=Math.min(rules.initialHealth,player.health+Math.max(0,stats.healthHeal-before));
        awaitingOffer=null;offerRef.current?.(null);emitHud();
      };
      const onEnd=()=>{if(!ended)finish(false,rules.mode==="zen"?"Тренировка завершена":"Забег завершён игроком");};
      window.addEventListener("echo-arena-upgrade",onUpgrade);
      window.addEventListener("echo-arena-end",onEnd);
      window.addEventListener("keydown", onKeyDown, { passive: false });
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onWindowBlur);
      window.addEventListener("focus", onWindowFocus);
      window.addEventListener(ECHO_ARENA_ACTION_EVENT, onExternalAction);
      window.addEventListener(ECHO_ARENA_PAUSE_EVENT, onExternalPause);
      document.addEventListener("visibilitychange", onVisibilityChange);
      canvas.addEventListener("pointerdown", onPointerDown, { passive: false });
      canvas.addEventListener("pointermove", onPointerMove, { passive: false });
      canvas.addEventListener("pointerup", onPointerUp);
      canvas.addEventListener("pointercancel", onPointerUp);

      const layout = () => {
        const width = Math.max(1, host.clientWidth);
        const height = Math.max(1, host.clientHeight);
        pixi.renderer.resize(width, height);
        portraitCamera = height > width;
        const scale = portraitCamera
          ? Math.max(width / WORLD_WIDTH, height / WORLD_HEIGHT)
          : Math.min(width / WORLD_WIDTH, height / WORLD_HEIGHT);
        world.scale.set(scale);
        updateCamera(0, true);
        world.position.set(cameraBaseX, cameraBaseY);
      };
      resizeObserver = new ResizeObserver(layout);
      resizeObserver.observe(host);
      layout();

      const removeProjectile = (index: number) => {
        removeGraphic(projectiles[index].graphic);
        projectiles.splice(index, 1);
      };

      const updatePlayer = (dt: number) => {
        let inputX = 0;
        let inputY = 0;
        if (keys.has("a") || keys.has("arrowleft")) inputX -= 1;
        if (keys.has("d") || keys.has("arrowright")) inputX += 1;
        if (keys.has("w") || keys.has("arrowup")) inputY -= 1;
        if (keys.has("s") || keys.has("arrowdown")) inputY += 1;

        if (inputX === 0 && inputY === 0 && pointerActive) {
          const dx = pointerTarget.x - player.x;
          const dy = pointerTarget.y - player.y;
          const distance = Math.hypot(dx, dy);
          if (distance > 18) {
            inputX = dx / distance;
            inputY = dy / distance;
          }
        }

        if(settingsRef.current.gamepad!==false&&navigator.getGamepads){
          try{
            const pad=Array.from(navigator.getGamepads()).find(p=>!!p?.connected);
            if(pad){
              const ax=pad.axes[0]||0,ay=pad.axes[1]||0;
              if(!inputX&&!inputY){inputX=Math.abs(ax)>.15?ax:0;inputY=Math.abs(ay)>.15?ay:0;}
              const pressed=!!pad.buttons[0]?.pressed;
              if(pressed&&!padPressed)triggerAttack();
              padPressed=pressed;
            }else padPressed=false;
          }catch{padPressed=false;}
        }
        const magnitude = Math.hypot(inputX, inputY);
        if (magnitude > 1) {
          inputX /= magnitude;
          inputY /= magnitude;
        }
        const smoothing = Math.min(1, dt * 13 * worldInfo.friction);
        const speed=PLAYER_SPEED*worldInfo.speedScale*stats.speedScale;
        player.vx += (inputX * speed - player.vx) * smoothing;
        player.vy += (inputY * speed - player.vy) * smoothing;
        if(!legacy&&rules.arena==="space"&&!rules.noEnemies&&Math.floor(elapsed/8)%2===1){
          const dx=WORLD_WIDTH/2-player.x,dy=WORLD_HEIGHT/2-player.y,d=Math.max(1,Math.hypot(dx,dy));
          player.vx+=dx/d*dt*100;player.vy+=dy/d*dt*100;
        }
        if (magnitude === 0) {
          player.vx *= Math.max(0, 1 - dt * 7 * worldInfo.friction);
          player.vy *= Math.max(0, 1 - dt * 7 * worldInfo.friction);
        }

        player.x += player.vx * dt;
        player.y += player.vy * dt;
        const padding = PLAYER_RADIUS + 15 + (rules.arena==="void"&&!rules.noEnemies?Math.min(76,elapsed*.8):0);
        if (player.x < padding || player.x > WORLD_WIDTH - padding) player.vx *= -0.22;
        if (player.y < padding || player.y > WORLD_HEIGHT - padding) player.vy *= -0.22;
        player.x = clamp(player.x, padding, WORLD_WIDTH - padding);
        player.y = clamp(player.y, padding, WORLD_HEIGHT - padding);
        if (Math.hypot(player.vx, player.vy) > 8) {
          player.angle = Math.atan2(player.vy, player.vx);
        }
        player.cooldown = Math.max(0, player.cooldown - dt);
        player.invulnerable = Math.max(0, player.invulnerable - dt);

        playerGraphic.position.set(player.x, player.y);
        playerGraphic.rotation = player.angle;
        playerGraphic.alpha = player.invulnerable > 0 && Math.floor(elapsed * 18) % 2 === 0 ? 0.34 : 1;
        playerCooldown.position.set(player.x, player.y);
        playerCooldown.clear();
        if (player.cooldown > 0) {
          const progress = 1 - player.cooldown / (ATTACK_COOLDOWN*stats.cooldownScale);
          playerCooldown
            .arc(0, 0, PLAYER_RADIUS + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress)
            .stroke({ color: 0x66efff, width: 2.5, alpha: 0.72 });
        } else {
          playerCooldown.circle(0, 0, PLAYER_RADIUS + 9).stroke({
            color: 0xa6fbff,
            width: 1.5,
            alpha: 0.34,
          });
        }

        trailTimer -= dt;
        const moving = Math.hypot(player.vx, player.vy) > 40;
        if (moving && trailTimer <= 0) {
          trailTimer = reducedMotion ? 0.11 : 0.045;
          spawnParticle(
            player.x - Math.cos(player.angle) * 12,
            player.y - Math.sin(player.angle) * 12,
            playerTrail,
            18,
            reducedMotion ? 0.16 : 0.3,
            2.5 + fxRng() * 2,
            player.angle + Math.PI + (fxRng() - 0.5) * 0.7,
          );
        }
      };

      const updateEchoes = (dt: number) => {
        for (const echo of echoes) {
          const previousAge = echo.age;
          echo.age += dt;
          const localTime = echo.age % ECHO_SECONDS;
          const frame = sampleRecording(echo.frames, localTime);
          echo.graphic.position.set(frame.x, frame.y);
          echo.graphic.rotation = frame.angle;
          if (!reducedMotion) {
            echo.graphic.alpha = 0.58 + Math.sin(echo.age * 5.5) * 0.12;
          } else {
            echo.graphic.alpha = 0.68;
          }

          const firstLoop = Math.floor(previousAge / ECHO_SECONDS);
          const finalLoop = Math.floor(echo.age / ECHO_SECONDS);
          for (let loop = firstLoop; loop <= finalLoop; loop += 1) {
            const low = loop === firstLoop ? (style==="reverse" && previousAge===0 ? -0.001:previousAge-loop*ECHO_SECONDS) : -0.001;
            const high = loop === finalLoop ? echo.age - loop * ECHO_SECONDS : ECHO_SECONDS;
            for (const attack of echo.attacks) {
              if (attack.t > low && attack.t <= high) {
                doPulse(attack.x, attack.y, true,echo);
              }
            }
          }
        }
      };

      const updateEnemies = (dt: number) => {
        for (let index = enemies.length - 1; index >= 0; index -= 1) {
          const enemy = enemies[index];
          enemy.attackTimer -= dt;
          enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
          const dx = player.x - enemy.x;
          const dy = player.y - enemy.y;
          const distance = Math.max(1, Math.hypot(dx, dy));
          let moveX = 0;
          let moveY = 0;

          if (enemy.kind === "charger") {
            if (enemy.state === "pursuit") {
              moveX = dx / distance;
              moveY = dy / distance;
              if (enemy.attackTimer <= 0 && distance < 520) {
                enemy.state = "telegraph";
                enemy.stateTimer = 0.72;
                enemy.targetX = player.x;
                enemy.targetY = player.y;
              }
            } else if (enemy.state === "telegraph") {
              enemy.stateTimer -= dt;
              enemy.telegraph.clear();
              enemy.telegraph
                .moveTo(enemy.x, enemy.y)
                .lineTo(enemy.targetX, enemy.targetY)
                .stroke({
                  color: settingsRef.current.highContrast ? 0xffff65 : 0xff4054,
                  width: 4,
                  alpha: clamp(1 - enemy.stateTimer * 0.55, 0.28, 0.9),
                });
              enemy.telegraph.circle(enemy.targetX, enemy.targetY, 11).stroke({
                color: 0xffd05b,
                width: 2,
                alpha: 0.85,
              });
              if (enemy.stateTimer <= 0) {
                enemy.state = "dash";
                enemy.stateTimer = 0.44;
                const dashX = enemy.targetX - enemy.x;
                const dashY = enemy.targetY - enemy.y;
                const dashLength = Math.max(1, Math.hypot(dashX, dashY));
                enemy.knockX = (dashX / dashLength) * 430;
                enemy.knockY = (dashY / dashLength) * 430;
                enemy.telegraph.clear();
              }
            } else {
              enemy.stateTimer -= dt;
              if (enemy.stateTimer <= 0) {
                enemy.state = "pursuit";
                enemy.attackTimer = 1.65 + gameRng() * 0.8;
              }
            }
          } else {
            moveX = dx / distance;
            moveY = dy / distance;
          }

          if (enemy.kind === "boss" && enemy.attackTimer <= 0 && legacy) {
            const predictedX = clamp(player.x + player.vx * 0.42, 65, WORLD_WIDTH - 65);
            const predictedY = clamp(player.y + player.vy * 0.42, 65, WORLD_HEIGHT - 65);
            spawnHazard(predictedX, predictedY, 66, 0.95);
            if (elapsed > 53) {
              spawnHazard(
                clamp(predictedX + (gameRng() - 0.5) * 230, 58, WORLD_WIDTH - 58),
                clamp(predictedY + (gameRng() - 0.5) * 190, 58, WORLD_HEIGHT - 58),
                52,
                1.12,
              );
            }
            const baseAngle = Math.atan2(dy, dx);
            for (let shot = -2; shot <= 2; shot += 1) {
              spawnProjectile(enemy.x, enemy.y, baseAngle + shot * 0.18, 152 + elapsed * 0.7);
            }
            enemy.attackTimer = Math.max(1.45, 2.5 - elapsed * 0.014);
          } else if(enemy.kind==="boss"&&enemy.attackTimer<=0){
            const plan=bossActions(enemy.bossId??"collector",{x:enemy.x,y:enemy.y,playerX:player.x,playerY:player.y,vx:player.vx,vy:player.vy,elapsed,attackIndex:enemy.attackIndex++});
            for(const h of plan.hazards)spawnHazard(h.x,h.y,h.radius,h.warmup);
            for(const shot of plan.shots)spawnProjectile(enemy.x,enemy.y,shot.angle,shot.speed);
            if(plan.drainEcho&&plan.hazards[0]){const h=plan.hazards[0];enemy.drain={x:h.x,y:h.y,radius:h.radius,at:elapsed+h.warmup};}
            enemy.attackTimer=plan.next;
          }
          if(enemy.drain&&elapsed>=enemy.drain.at){
            const zone=enemy.drain;enemy.drain=undefined;
            const index=echoes.findIndex(e=>lengthSquared(e.graphic.position.x-zone.x,e.graphic.position.y-zone.y)<=zone.radius**2);
            if(index>=0){const removed=echoes.splice(index,1)[0];burst(removed.graphic.position.x,removed.graphic.position.y,0xff758c,20,110);removeGraphic(removed.graphic);removeGraphic(removed.trace);}
          }

          const pursuitScale = enemy.kind === "boss" ? 1 : enemy.state === "pursuit" ? 1 : 0;
          enemy.x += (moveX * enemy.speed * pursuitScale + enemy.knockX) * dt;
          enemy.y += (moveY * enemy.speed * pursuitScale + enemy.knockY) * dt;
          enemy.knockX *= Math.max(0, 1 - dt * (enemy.state === "dash" ? 1.2 : 7));
          enemy.knockY *= Math.max(0, 1 - dt * (enemy.state === "dash" ? 1.2 : 7));
          enemy.x = clamp(enemy.x, enemy.radius + 10, WORLD_WIDTH - enemy.radius - 10);
          enemy.y = clamp(enemy.y, enemy.radius + 10, WORLD_HEIGHT - enemy.radius - 10);

          enemy.graphic.position.set(enemy.x, enemy.y);
          enemy.graphic.rotation = Math.atan2(dy, dx) + Math.PI / 2;
          enemy.graphic.alpha = enemy.hitFlash > 0 ? 0.48 : 1;
          if (enemy.kind === "boss") {
            const hpRatio = clamp(enemy.hp / enemy.maxHp, 0, 1);
            enemy.telegraph.clear();
            enemy.telegraph
              .rect(enemy.x - 40, enemy.y - enemy.radius - 17, 80, 6)
              .fill({ color: 0x25050b, alpha: 0.9 })
              .rect(enemy.x - 39, enemy.y - enemy.radius - 16, 78 * hpRatio, 4)
              .fill({ color: 0xff3b55 });
          }

          if (lengthSquared(player.x - enemy.x, player.y - enemy.y) <= (PLAYER_RADIUS + enemy.radius) ** 2) {
            damagePlayer(enemy.kind === "boss" ? 22 : enemy.kind === "charger" ? 18 : 12, "Поглощён красным роем");
            const repel = Math.max(1, Math.hypot(player.x - enemy.x, player.y - enemy.y));
            player.vx += ((player.x - enemy.x) / repel) * 180;
            player.vy += ((player.y - enemy.y) / repel) * 180;
          }
        }
      };

      const updateHazards = (dt: number) => {
        for (let index = hazards.length - 1; index >= 0; index -= 1) {
          const hazard = hazards[index];
          hazard.age += dt;
          const active = hazard.age >= hazard.warmup;
          const progress = clamp(hazard.age / hazard.warmup, 0, 1);
          hazard.graphic.clear();
          if (!active) {
            hazard.graphic
              .circle(0, 0, hazard.radius)
              .fill({ color: 0xff253f, alpha: 0.045 + progress * 0.12 })
              .stroke({
                color: settingsRef.current.highContrast ? 0xffff5c : 0xff3b50,
                width: 2 + progress * 3,
                alpha: 0.35 + progress * 0.58,
              })
              .circle(0, 0, hazard.radius * progress)
              .stroke({ color: 0xffd75a, width: 2, alpha: 0.74 });
          } else {
            const fade = 1 - (hazard.age - hazard.warmup) / hazard.activeFor;
            hazard.graphic
              .circle(0, 0, hazard.radius)
              .fill({ color: 0xff2746, alpha: 0.42 * fade })
              .stroke({ color: 0xffffff, width: 4, alpha: 0.8 * fade });
            if (!hazard.hit && lengthSquared(player.x - hazard.x, player.y - hazard.y) <= hazard.radius ** 2) {
              hazard.hit = true;
              damagePlayer(17, "Не успел покинуть зону разрыва");
            }
          }
          if (hazard.age >= hazard.warmup + hazard.activeFor) {
            removeGraphic(hazard.graphic);
            hazards.splice(index, 1);
          }
        }
      };

      const updateProjectiles = (dt: number) => {
        for (let index = projectiles.length - 1; index >= 0; index -= 1) {
          const projectile = projectiles[index];
          projectile.age += dt;
          projectile.x += projectile.vx * dt;
          projectile.y += projectile.vy * dt;
          projectile.graphic.position.set(projectile.x, projectile.y);
          if (!reducedMotion && Math.floor(projectile.age * 30) % 2 === 0) {
            spawnParticle(projectile.x, projectile.y, 0xff4058, 8, 0.16, 1.7, fxRng() * Math.PI * 2);
          }
          if (
            lengthSquared(projectile.x - player.x, projectile.y - player.y) <=
            (projectile.radius + PLAYER_RADIUS) ** 2
          ) {
            damagePlayer(11, "Пронзён импульсом мини-босса");
            removeProjectile(index);
            continue;
          }
          if (
            projectile.age >= projectile.life ||
            projectile.x < -20 ||
            projectile.x > WORLD_WIDTH + 20 ||
            projectile.y < -20 ||
            projectile.y > WORLD_HEIGHT + 20
          ) {
            removeProjectile(index);
          }
        }
      };

      const updatePickups = (dt: number) => {
        for (let index = pickups.length - 1; index >= 0; index -= 1) {
          const pickup = pickups[index];
          pickup.age += dt;
          pickup.life -= dt;
          pickup.graphic.rotation += dt * 1.8;
          const scale = reducedMotion ? 1 : 1 + Math.sin(pickup.age * 5) * 0.08;
          pickup.graphic.scale.set(scale);
          pickup.graphic.alpha = pickup.life < 2 ? 0.4 + (Math.floor(pickup.age * 10) % 2) * 0.5 : 1;
          if (lengthSquared(player.x - pickup.x, player.y - pickup.y) <= 29 ** 2) {
            if (pickup.kind === "repair") player.health = Math.min(rules.initialHealth, player.health + 18);
            else player.cooldown = 0;
            score += pickup.kind === "repair" ? 120 : 170;
            burst(pickup.x, pickup.y, pickup.kind === "repair" ? 0x74ff9a : 0xffdc63, 16, 150);
            sfx("pickup");
            vibrate(18);
            removeGraphic(pickup.graphic);
            pickups.splice(index, 1);
            continue;
          }
          if (pickup.life <= 0) {
            removeGraphic(pickup.graphic);
            pickups.splice(index, 1);
          }
        }
      };

      const updateEffects = (dt: number) => {
        for (let index = particles.length - 1; index >= 0; index -= 1) {
          const particle = particles[index];
          particle.life -= dt;
          particle.x += particle.vx * dt;
          particle.y += particle.vy * dt;
          particle.vx *= Math.max(0, 1 - dt * 4.2);
          particle.vy *= Math.max(0, 1 - dt * 4.2);
          particle.graphic.position.set(particle.x, particle.y);
          particle.graphic.alpha = clamp(particle.life / particle.maxLife, 0, 1);
          if (particle.life <= 0) {
            removeGraphic(particle.graphic);
            particles.splice(index, 1);
          }
        }

        for (let index = pulses.length - 1; index >= 0; index -= 1) {
          const pulse = pulses[index];
          pulse.age += dt;
          const progress = clamp(pulse.age / pulse.duration, 0, 1);
          const radius = pulse.maxRadius * (1 - (1 - progress) ** 3);
          pulse.graphic.clear();
          pulse.graphic.circle(0, 0, radius).stroke({
            color: pulse.fromEcho ? echoStyleColor : 0x72f4ff,
            width: 5 - progress * 3.5,
            alpha: (1 - progress) * 0.8,
          });
          if (pulse.age >= pulse.duration) {
            removeGraphic(pulse.graphic);
            pulses.splice(index, 1);
          }
        }
      };

      const tick = (ticker: Ticker) => {
        if (destroyed) return;
        const rawDt = Math.min(0.05, Math.max(0, ticker.deltaMS / 1000));
        if (rawDt <= 0) return;
        if (isPaused()) return;

        if (hitStop > 0) {
          hitStop = Math.max(0, hitStop - rawDt);
          return;
        }

        if (!ended) {
          elapsed += rawDt;
          updatePlayer(rawDt);
          // Optional moving solid barriers in the city; never used in Classic,
          // puzzle or Zen. Resolve overlaps by the nearest side.
          terrainGraphic.clear();
          if(rules.arena==="city"&&!rules.noEnemies){
            for(const box of [{x:300+Math.sin(elapsed*.55)*65,y:210,w:90,h:34},{x:600+Math.cos(elapsed*.52)*65,y:365,w:90,h:34}]){
              terrainGraphic.roundRect(box.x,box.y,box.w,box.h,6).fill({color:0x34264f,alpha:.8}).stroke({color:0xa78df4,width:2});
              const left=box.x-PLAYER_RADIUS,right=box.x+box.w+PLAYER_RADIUS,top=box.y-PLAYER_RADIUS,bottom=box.y+box.h+PLAYER_RADIUS;
              if(player.x>left&&player.x<right&&player.y>top&&player.y<bottom){
                const distances=[player.x-left,right-player.x,player.y-top,bottom-player.y];const side=distances.indexOf(Math.min(...distances));
                if(side===0){player.x=left;player.vx=0;}else if(side===1){player.x=right;player.vx=0;}else if(side===2){player.y=top;player.vy=0;}else{player.y=bottom;player.vy=0;}
                playerGraphic.position.set(player.x,player.y);playerCooldown.position.set(player.x,player.y);
              }
            }
          }
          if(rules.arena==="void"&&!rules.noEnemies){const inset=Math.min(76,elapsed*.8);terrainGraphic.roundRect(15+inset,15+inset,WORLD_WIDTH-30-inset*2,WORLD_HEIGHT-30-inset*2,16).stroke({color:0xca5ded,width:2,alpha:.7});}
          if(rules.arena==="space"&&!rules.noEnemies&&Math.floor(elapsed/8)%2===1)terrainGraphic.circle(WORLD_WIDTH/2,WORLD_HEIGHT/2,125).stroke({color:0x8e84f7,width:3,alpha:.8});

          recorder.sample(elapsed,player.x,player.y);
          historyTimer -= rawDt;
          if (historyTimer <= 0) {
            historyTimer += 0.05;
            movementHistory.push({
              t: elapsed,
              x: player.x,
              y: player.y,
              angle: player.angle,
            });
          }
          while (movementHistory.length > 0 && movementHistory[0].t < elapsed - ECHO_SECONDS - 0.2) {
            movementHistory.shift();
          }
          while (attackHistory.length > 0 && attackHistory[0].t < elapsed - ECHO_SECONDS - 0.2) {
            attackHistory.shift();
          }

          while (elapsed >= nextEchoAt && (roundSeconds===null||nextEchoAt<=roundSeconds)) {
            createEcho();
            nextEchoAt += ECHO_SECONDS;
          }

          enemySpawnTimer -= rawDt;
          const enemyCap = Math.min(rules.enemyCap,20 + Math.floor(elapsed * 0.42));
          if (rules.spawnScale>0 && enemySpawnTimer <= 0 && enemies.length < enemyCap) {
            spawnEnemy();
            const difficulty = legacy ? elapsed/60 : difficultyAt(elapsed,rules);
            enemySpawnTimer = Math.max(0.34, 1.08 - difficulty * 0.7) * (0.82 + gameRng() * 0.35) / rules.spawnScale;
            if (elapsed > 40 && gameRng() < 0.17 && enemies.length < enemyCap - 1) spawnEnemy();
          }
          const bossAlive=enemies.some(enemy=>enemy.kind==="boss");
          const nextBoss=rules.bosses[bossIndex];
          if(!bossAlive&&nextBoss&&elapsed>=nextBoss.at){spawnEnemy("boss",nextBoss.id);bossIndex++;}
          else if(!bossAlive&&rules.mode==="survival"&&!nextBoss&&elapsed>=nextSurvivalBossAt){
            const ids:BossId[]=["collector","chronos","devourer","paradox"];spawnEnemy("boss",ids[bossIndex++%ids.length]);nextSurvivalBossAt=elapsed+70;
          }

          hazardSpawnTimer -= rawDt;
          if (rules.hazardScale>0 && elapsed > 8 && hazardSpawnTimer <= 0) {
            const radius = 44 + gameRng() * 28;
            spawnHazard(
              radius + 22 + gameRng() * (WORLD_WIDTH - radius * 2 - 44),
              radius + 22 + gameRng() * (WORLD_HEIGHT - radius * 2 - 44),
              radius,
              Math.max(0.78, 1.28 - elapsed * 0.006),
            );
            hazardSpawnTimer = Math.max(1.7, 3.9 - elapsed * 0.038) * (0.85 + gameRng() * 0.3) / rules.hazardScale;
          }

          pickupSpawnTimer -= rawDt;
          if (!rules.noEnemies && pickupSpawnTimer <= 0) {
            spawnPickup(80 + gameRng() * (WORLD_WIDTH - 160), 70 + gameRng() * (WORLD_HEIGHT - 140));
            pickupSpawnTimer = 7.5 + gameRng() * 4.5;
          }

          if (comboTimer > 0) {
            comboTimer -= rawDt;
            if (comboTimer <= 0) combo = 0;
          }

          updateEchoes(rawDt);
          for(let index=pendingTraps.length-1;index>=0;index--){
            const trap=pendingTraps[index];
            if(elapsed>=trap.at){pendingTraps.splice(index,1);removeGraphic(trap.marker);doPulse(trap.x,trap.y,true,undefined,true);}
          }
          if(!ended)updateEnemies(rawDt);
          updateHazards(rawDt);
          updateProjectiles(rawDt);
          updatePickups(rawDt);
          updateEffects(rawDt);

          if(!ended&&rules.bossGoal>0&&bossKills>=rules.bossGoal)finish(true,"Все боссы повержены");
          if(!ended&&roundSeconds!==null&&elapsed>=roundSeconds){
            const success=!rules.puzzle&&bossKills>=rules.bossGoal&&kills>=rules.killGoal;
            finish(success,success?"Выдержал полный цикл арены":rules.puzzle?"Не все плиты активированы":"Цель забега не достигнута");
          }
          if(!ended&&rules.upgrades&&elapsed>=nextUpgradeAt){
            const offer=upgradeOffer(rules.seed,upgradeLevel++,build);nextUpgradeAt+=18;
            if(offer){awaitingOffer=offer;keys.clear();pointerActive=false;pointerId=-1;if(audioContext?.state==="running")void audioContext.suspend();offerRef.current?.(offer);}
          }

          hudTimer -= rawDt;
          if (hudTimer <= 0) {
            hudTimer = 0.1;
            emitHud();
          }
        } else {
          updateEffects(rawDt);
        }

        if (lastHighContrast !== settingsRef.current.highContrast) {
          lastHighContrast = settingsRef.current.highContrast;
          drawBackground();
          for (const enemy of enemies) drawEnemy(enemy);
        }

        shakeAmount = Math.max(0, shakeAmount - rawDt * 28);
        const allowShake = settingsRef.current.screenShake && !reducedMotion;
        updateCamera(rawDt);
        if (allowShake && shakeAmount > 0) {
          let shakenX = cameraBaseX + (fxRng() - 0.5) * shakeAmount * 2;
          let shakenY = cameraBaseY + (fxRng() - 0.5) * shakeAmount * 2;
          if (portraitCamera) {
            shakenX = clamp(
              shakenX,
              Math.min(0, pixi.screen.width - WORLD_WIDTH * world.scale.x),
              0,
            );
            shakenY = clamp(
              shakenY,
              Math.min(0, pixi.screen.height - WORLD_HEIGHT * world.scale.y),
              0,
            );
          }
          world.position.set(shakenX, shakenY);
        } else {
          world.position.set(cameraBaseX, cameraBaseY);
        }

        flashAmount = Math.max(0, flashAmount - rawDt * 3.7);
        flashGraphic.clear();
        if (flashAmount > 0) {
          const intensity = normalizeSetting(settingsRef.current.flash) * (reducedMotion ? 0.35 : 1);
          if (intensity > 0) {
            flashGraphic.rect(0, 0, WORLD_WIDTH, WORLD_HEIGHT).fill({
              color: player.health > 0 ? 0xb8fbff : 0xff3150,
              alpha: flashAmount * intensity * 0.22,
            });
          }
        }
      };

      pixi.ticker.add(tick);
      emitHud();

      const cleanupRuntime = () => {
        pixi.ticker.remove(tick);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onWindowBlur);
        window.removeEventListener("focus", onWindowFocus);
        window.removeEventListener("echo-arena-upgrade",onUpgrade);
        window.removeEventListener("echo-arena-end",onEnd);
        window.removeEventListener(ECHO_ARENA_ACTION_EVENT, onExternalAction);
        window.removeEventListener(ECHO_ARENA_PAUSE_EVENT, onExternalPause);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("pointercancel", onPointerUp);
        mediaQuery?.removeEventListener("change", onMotionPreference);
      };

      // Kept on the app instance so the effect cleanup can run even after async init.
      (pixi as Application & { __echoArenaCleanup?: () => void }).__echoArenaCleanup = cleanupRuntime;
    };

    void initialize().catch((error) => {
      if (!destroyed) console.error("Echo Arena failed to initialize", error);
    });

    return () => {
      destroyed = true;
      resizeObserver?.disconnect();
      const initializedApp = app as (Application & { __echoArenaCleanup?: () => void }) | null;
      initializedApp?.__echoArenaCleanup?.();
      if (audioContext && audioContext.state !== "closed") void audioContext.close();
      if (initializedApp) {
        initializedApp.destroy(true, { children: true });
        app = null;
      }
      host.replaceChildren();
    };
  }, [seed,mode,arena,stage,echoStyle,trailColor]);

  return (
    <div
      ref={mountRef}
      role="application"
      tabIndex={0}
      aria-label="Echo Arena Paradox. Двигайтесь WASD, стрелками, геймпадом или перетаскиванием. Пробел либо касание создаёт импульс. Каждые шесть секунд появляется эхо ваших действий."
      style={{
        width: "100%",
        height: "100%",
        minHeight: 360,
        overflow: "hidden",
        position: "relative",
        background: "#05060b",
        borderRadius: "inherit",
        touchAction: "none",
        userSelect: "none",
      }}
    />
  );
}
