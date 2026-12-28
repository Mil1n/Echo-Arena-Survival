"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { GameResult, GameSettings } from "./components/EchoArenaGame";
import { emptyProgress, normalizeProgress, recordRun, dayKey } from "./progress";
import type { Progress } from "./progress";
import { MODE_INFO, ARENA_INFO, CAMPAIGN_ARENAS, resolveRules, type RunConfig, type ModeId, type ArenaId } from "./paradox-rules";
import { ECHO_STYLES, type EchoStyle } from "./paradox-echo";
import type { UpgradeOffer, UpgradeId } from "./paradox-upgrades";
import UpgradeChoice from "./components/UpgradeChoice";
import { emptyParadoxProgress, normalizeParadoxProgress, recordParadoxRun, trailColor, type ParadoxProgress } from "./paradox-progress";
import ParadoxCollection from "./components/ParadoxCollection";
import RouteReplay from "./components/RouteReplay";
import { ArenaArtwork, ModeArtwork, MODE_ART } from "./components/MenuArtwork";


const EchoArenaGame = dynamic(() => import("./components/EchoArenaGame"), {
  ssr: false,
  loading: () => (
    <div className="game-loading" role="status">
      <i />
      <span>Подготовка арены…</span>
    </div>
  ),
});

type Screen = "intro" | "playing" | "result";

type HudState = {
  score: number;
  timeLeft: number;
  health: number;
  combo: number;
  echoes: number;
  echoCountdown: number;
  boss: boolean;
  elapsed: number;
  bossName?: string;
  bossKills?: number;
  objective?: string;
  echoCap?: number;
};

const DEFAULT_SETTINGS: GameSettings = {
  volume: 0.65,
  screenShake: true,
  flash: 0.7,
  haptics: true,
  highContrast: false,
  quality: "high",
  gamepad: true,
};

const EMPTY_HUD: HudState = {
  score: 0,
  timeLeft: 60,
  health: 100,
  combo: 1,
  echoes: 0,
  echoCountdown: 6,
  boss: false,
  elapsed: 0,
  echoCap: 10,
};

const EMPTY_PROGRESS = emptyProgress();
const PARADOX_KEY = "echo-arena-paradox-v1";
const fixedClassic = (mode: ModeId) => mode === "classic" || mode === "daily";
function safelyStore(key:string, value:unknown) { try { localStorage.setItem(key,JSON.stringify(value)); } catch { /* session-only */ } }
function restoreSettings(raw:unknown):GameSettings {
  const data = raw && typeof raw === "object" ? raw as Partial<GameSettings> : {};
  const clamp=(n:unknown,fallback:number)=>typeof n==="number"&&Number.isFinite(n)?Math.min(1,Math.max(0,n)):fallback;
  return {volume:clamp(data.volume,DEFAULT_SETTINGS.volume), flash:clamp(data.flash,DEFAULT_SETTINGS.flash), screenShake:typeof data.screenShake==="boolean"?data.screenShake:DEFAULT_SETTINGS.screenShake,haptics:typeof data.haptics==="boolean"?data.haptics:DEFAULT_SETTINGS.haptics,highContrast:typeof data.highContrast==="boolean"?data.highContrast:DEFAULT_SETTINGS.highContrast,quality:data.quality==="low"?"low":"high",gamepad:typeof data.gamepad==="boolean"?data.gamepad:true};
}
function freshSeed() { return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] || 1; }


function hashSeed(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function dailySeed() {
  return hashSeed(new Date().toISOString().slice(0, 10));
}

function formatScore(value: number) {
  return Math.max(0, Math.round(value)).toLocaleString("ru-RU");
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      className="setting-toggle"
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <span>
        <strong>{label}</strong>
        {hint ? <small>{hint}</small> : null}
      </span>
      <span className={`switch ${checked ? "is-on" : ""}`} aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

export default function Home() {
  const [screen, setScreen] = useState<Screen>("intro");
  const [seed, setSeed] = useState(dailySeed);
  const [mode,setMode] = useState<ModeId>("daily");
  const [arena,setArena] = useState<ArenaId>("core");
  const [stage,setStage] = useState(0);
  const [echoStyle,setEchoStyle] = useState<EchoStyle>("classic");
  const [selectedTrail,setSelectedTrail] = useState("default");
  const [paradox,setParadox] = useState<ParadoxProgress>(()=>emptyParadoxProgress());
  const [collectionOpen,setCollectionOpen] = useState(false);
  const [statsOpen,setStatsOpen] = useState(false);
  const [userPaused,setUserPaused] = useState(false);
  const [offer,setOffer] = useState<UpgradeOffer|null>(null);
  const [run,setRun] = useState<RunConfig>({mode:"daily",arena:"core",seed:dailySeed()});
  const [runStyle,setRunStyle] = useState<EchoStyle>("classic");
  const [runTrail,setRunTrail] = useState(0x51deff);
  const [legacyRecord,setLegacyRecord] = useState(false);
  const runDay=useRef("");
  const finished=useRef(false);
  const selection=resolveRules({mode,arena,seed,stage});
  const runRules=resolveRules(run);
  const [gameKey, setGameKey] = useState(0);
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);
  const [result, setResult] = useState<GameResult | null>(null);
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [progress, setProgress] = useState<Progress>(EMPTY_PROGRESS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [ready, setReady] = useState(false);
  const [challengeScore, setChallengeScore] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedSeed = Number(params.get("seed"));
    const sharedScore = Number(params.get("beat"));
    let restoredProgress: Progress | null = null;
    let restoredSettings: GameSettings | null = null;
    let restoredParadox: ParadoxProgress | null = null;
    let restoredTrail = "default";

    try {
      const savedProgress = window.localStorage.getItem("echo-arena-progress-v1");
      const savedSettings = window.localStorage.getItem("echo-arena-settings-v1");
      if (savedProgress) {
        restoredProgress = normalizeProgress(JSON.parse(savedProgress));
      }
      if (savedSettings) {
        restoredSettings = restoreSettings(JSON.parse(savedSettings));
      }
    } catch {
      // Storage may be unavailable in strict private browsing; the run still works.
    }

    try {
      const saved=localStorage.getItem(PARADOX_KEY);
      if(saved) restoredParadox=normalizeParadoxProgress(JSON.parse(saved));
      const trail=localStorage.getItem("echo-arena-paradox-trail-v1");
      if(trail && restoredParadox?.unlocked.includes(trail)) restoredTrail=trail;
    } catch { /* no storage needed */ }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (Number.isSafeInteger(sharedSeed) && sharedSeed > 0 && sharedSeed <= 0xffffffff) {
        setMode("classic"); setSeed(sharedSeed); if (Number.isSafeInteger(sharedScore) && sharedScore > 0) setChallengeScore(sharedScore);
      }
      if(restoredParadox) setParadox(restoredParadox);
      setSelectedTrail(restoredTrail);
      if (restoredProgress) setProgress(restoredProgress);
      if (restoredSettings) setSettings(restoredSettings);
      setReady(true);
    });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(
        "echo-arena-settings-v1",
        JSON.stringify(settings),
      );
    } catch {
      // Preferences remain valid for the current session.
    }
  }, [ready, settings]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 2200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("echo-arena-pause", { detail: settingsOpen || userPaused }),
    );
  }, [settingsOpen,userPaused]);

  useEffect(()=>{
    const selector=settingsOpen?".settings-panel[aria-labelledby=settings-title]":collectionOpen?".paradox-collection-dialog":statsOpen?".paradox-statistics-dialog":userPaused&&!offer?".paradox-dialog":screen==="result"?".result-overlay":null;
    if(!selector)return;
    const dialog=document.querySelector<HTMLElement>(selector);if(!dialog)return;
    const previous=document.activeElement;
    const controls=()=>Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [tabindex='0']")).filter(el=>el.getClientRects().length>0);
    if(!dialog.contains(document.activeElement))controls()[0]?.focus({preventScroll:true});
    const trap=(e:KeyboardEvent)=>{if(e.key!=="Tab")return;const nodes=controls();if(!nodes.length){e.preventDefault();return;}const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){e.preventDefault();first.focus();}};
    document.addEventListener("keydown",trap);return()=>{document.removeEventListener("keydown",trap);if(previous instanceof HTMLElement&&previous.isConnected&&!previous.closest("[inert]"))previous.focus({preventScroll:true});};
  },[settingsOpen,collectionOpen,statsOpen,userPaused,offer,screen]);

  const selectMode = (next:ModeId) => {
    setMode(next); setChallengeScore(0);
    if(next==="daily") setSeed(dailySeed()); else setSeed(freshSeed());
  };
  const chooseTrail = (id:string) => {if(!paradox.unlocked.includes(id)&&id!=="default")return; setSelectedTrail(id); safelyStore("echo-arena-paradox-trail-v1",id);};
  const startRun = useCallback(() => {
    if(!ready)return;
    const retry=screen==="result";
    const config:RunConfig=retry?run:{mode,arena,stage,seed:mode==="daily"?dailySeed():seed};
    const rules=resolveRules(config);
    if(rules.mode==="campaign" && rules.stage>paradox.unlockedStage)return;
    // Snapshot rules and style for the run; choices can only change in the menu.
    setRun({mode:rules.mode,arena:rules.arena,seed:rules.seed,...(rules.mode==="campaign"?{stage:rules.stage}:{})});
    if(!retry){setRunStyle(fixedClassic(rules.mode)?"classic":echoStyle);setRunTrail(fixedClassic(rules.mode)?0x51deff:parseInt(trailColor(selectedTrail).slice(1),16));}
    runDay.current=dayKey(); finished.current=false;
    setHud({...EMPTY_HUD,timeLeft:rules.duration??0,health:rules.initialHealth,echoCap:rules.echoCap});
    setResult(null); setLegacyRecord(false); setOffer(null); setSettingsOpen(false); setUserPaused(false);
    setGameKey(value=>value+1);setScreen("playing");
  }, [screen,run,mode,arena,stage,seed,paradox.unlockedStage,echoStyle,selectedTrail,ready]);

  const finishRun = useCallback((nextResult:GameResult) => {
    if(finished.current)return; finished.current=true;
    setResult(nextResult);setOffer(null);setSettingsOpen(false);setUserPaused(false);setScreen("result");
    const isLegacy=fixedClassic(run.mode);
    const isToday=run.mode==="daily" && run.seed===dailySeed() && runDay.current===dayKey();
    if(run.mode==="daily"&&!isToday){setToast("День UTC сменился: этот забег не попадает в дневной рейтинг");return;}
    if(isLegacy){
      const newLegacy=recordRun(progress,nextResult,isToday);
      setLegacyRecord(nextResult.score>progress.best || progress.attempts===0);
      setProgress(newLegacy); safelyStore("echo-arena-progress-v1",newLegacy);
    }
    const next=recordParadoxRun(paradox,{...nextResult,mode:run.mode,arena:run.arena,stage:run.stage??0});
    setParadox(next); safelyStore(PARADOX_KEY,next);
  },[run,progress,paradox]);

  const leaveRun = () => {
    if(screen==="playing" && !window.confirm("Завершить текущий забег без результата?"))return;
    finished.current=true;setOffer(null);setSettingsOpen(false);setUserPaused(false);setScreen("intro");
  };
  const endRun=()=>{if(screen==="playing"&&window.confirm("Завершить забег и показать результат?")){setUserPaused(false);setSettingsOpen(false);window.dispatchEvent(new Event("echo-arena-end"));}};
  const chooseUpgrade=(id:UpgradeId)=>{if(offer?.choices.includes(id))window.dispatchEvent(new CustomEvent("echo-arena-upgrade",{detail:{level:offer.level,id}}));};

  const shareResult = useCallback(async () => {
    if (!result || !fixedClassic(run.mode)) return;
    const shareUrl = new URL(window.location.href);
    shareUrl.search = "";
    shareUrl.searchParams.set("seed", String(run.seed));
    shareUrl.searchParams.set("beat", String(result.score));
    const text = `Я набрал ${formatScore(result.score)} в ЭХО-АРЕНЕ. Побьёшь моё эхо?`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "ЭХО-АРЕНА", text, url: shareUrl.href });
        setToast("Вызов отправлен");
      } else {
        await navigator.clipboard.writeText(`${text} ${shareUrl.href}`);
        setToast("Ссылка-вызов скопирована");
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") {
        try {
          await navigator.clipboard.writeText(`${text} ${shareUrl.href}`);
          setToast("Ссылка-вызов скопирована");
        } catch {
          setToast("Не удалось скопировать ссылку");
        }
      }
    }
  }, [result, run]);

  const triggerAction = useCallback(() => {
    window.dispatchEvent(new Event("echo-arena-action"));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Escape" && settingsOpen) {
        event.preventDefault();
        setSettingsOpen(false);
        return;
      }
      if (event.code === "Escape" && collectionOpen) {event.preventDefault();setCollectionOpen(false);return;}
      if (event.code === "Escape" && statsOpen) {event.preventDefault();setStatsOpen(false);return;}
      if (offer || collectionOpen || statsOpen) return;
      if (event.code === "Escape" && screen === "playing") {event.preventDefault();setUserPaused(v=>!v);return;}
      if (settingsOpen || userPaused) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, button, textarea, select")) return;
      if (
        (screen === "intro" && event.code === "Space") ||
        (screen === "result" && ["Space", "Enter", "KeyR"].includes(event.code))
      ) {
        event.preventDefault();
        startRun();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [screen, settingsOpen, userPaused, collectionOpen, statsOpen, offer, startRun]);

  const tutorialText =
    hud.timeLeft > 56
      ? "Двигайся — WASD или веди пальцем"
      : hud.timeLeft > 51
        ? "Импульс — SPACE или кнопка справа"
        : hud.echoes === 0
          ? `Через ${Math.ceil(hud.echoCountdown)} сек тебя повторит эхо`
          : "Синее эхо повторяет путь и удары — веди врагов к нему";

  const justUnlocked = result && legacyRecord && fixedClassic(run.mode) && progress.attempts === 1;

  return (
    <main
      className={`echo-app ${settings.highContrast ? "is-high-contrast" : ""}`}
    >
      <div className="noise" aria-hidden="true" />
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />

      {screen === "intro" ? (
        <section className="intro-screen paradox-menu command-menu" aria-labelledby="game-title" inert={settingsOpen||collectionOpen||statsOpen}>
          <div className="command-shell">
            <aside className="command-sidebar">
              <div className="command-brand" aria-label="Echo Arena">
                <span className="brand-signal" aria-hidden="true"><i/><i/><i/></span>
                <div><strong>Echo Arena</strong><small>Paradox / 3.1</small></div>
              </div>
              <nav className="command-nav" aria-label="Главное меню">
                <span className="nav-caption">Главное меню</span>
                <button type="button" className={mode!=="campaign"?"is-current":""} aria-label="Раздел: играть" aria-current={mode!=="campaign"?"page":undefined} onClick={()=>{if(mode==="campaign")selectMode("daily");}}><span aria-hidden="true">▷</span>Играть</button>
                <button type="button" className={mode==="campaign"?"is-current":""} aria-current={mode==="campaign"?"page":undefined} onClick={()=>{if(mode!=="campaign")selectMode("campaign");}}><span aria-hidden="true">◇</span>Кампания</button>
                <button type="button" onClick={()=>setCollectionOpen(true)}><span aria-hidden="true">◈</span>Коллекция</button>
                <button type="button" onClick={()=>setStatsOpen(true)}><span aria-hidden="true">▥</span>Статистика</button>
                <button type="button" onClick={()=>setSettingsOpen(true)}><span aria-hidden="true">◎</span>Настройки</button>
              </nav>
              <div className="command-profile">
                <div className="profile-icon" aria-hidden="true">✦</div><div><span>Твой профиль</span><strong>{formatScore(paradox.xp)} XP</strong></div>
                <small>Достижения и прогресс хранятся на устройстве.</small>
                <div className="profile-stats"><div><span>Классика</span><strong>{formatScore(progress.best)}</strong></div><div><span>Сегодня</span><strong>{formatScore(progress.dailyDay===dayKey()?progress.dailyBest:0)}</strong></div></div>
              </div>
              <div className="command-sidebar-foot"><span className="live-dot" /> Локальная игра · без аккаунта</div>
            </aside>

            <div className="command-main">
              <header className="command-heading">
                <div><p className="command-kicker">Paradox / командный центр</p><h1 id="game-title">Echo Arena<span>.</span></h1><p>Твоё прошлое — твой союзник. Выбери режим и отправляйся на арену.</p></div>
                <div className="command-status"><span className="live-dot" />{challengeScore>0?"Вызов друга":"Готов к запуску"}<small>Seed {seed % 10000}</small></div>
              </header>
              {challengeScore>0&&<div className="challenge-banner"><span>Вызов друга принят</span><strong>Побей {formatScore(challengeScore)}</strong></div>}
              <section className="mode-section" aria-label="Режимы игры">
                <div className="command-section-title"><div><h2>Выбери режим</h2><p>Девять способов сыграть. У каждого свои правила.</p></div><span>09 режимов</span></div>
                <div className="paradox-modes command-modes">{(["daily","classic","campaign","roguelike","survival","puzzle","bossrush","hardcore","zen"] as ModeId[]).map(id=><button type="button" key={id} className="paradox-mode command-mode" style={{"--mode-accent":MODE_ART[id].accent} as React.CSSProperties} aria-pressed={id===mode} onClick={()=>selectMode(id)}><div className="mode-card-top"><span className="mode-art"><ModeArtwork mode={id}/></span><i className="mode-check" aria-hidden="true">{id===mode?"✓":""}</i></div><div className="mode-card-copy"><strong>{MODE_INFO[id].title}</strong><small>{MODE_ART[id].text}</small></div><div className="mode-card-meta"><span>{MODE_ART[id].tag}</span>{paradox.bestByMode[id]!==undefined&&<span className="mode-record">★ {formatScore(paradox.bestByMode[id]??0)}</span>}</div></button>)}</div>
              </section>
              {mode==="campaign"&&<section className="command-campaign" aria-label="Этап кампании"><div className="command-section-title"><div><h2>Кампания</h2><p>Пройдено {paradox.completedStages.length} из 5 этапов</p></div><span>Этап {stage+1}</span></div><div className="campaign-stages">{CAMPAIGN_ARENAS.map((id,index)=><button type="button" key={id} className="paradox-option" aria-pressed={stage===index} disabled={index>paradox.unlockedStage} onClick={()=>setStage(index)}><b>{String(index+1).padStart(2,"0")}</b><span>{ARENA_INFO[id].title}</span><small>{index>paradox.unlockedStage?"Закрыт":paradox.completedStages.includes(index)?"Пройден":"Доступен"}</small></button>)}</div></section>}
            </div>

            <aside className="command-loadout" aria-label="Настройка забега">
              <div className="command-section-title loadout-title"><div><p className="command-kicker">Подготовка забега</p><h2>Твоя арена</h2></div><span className="loadout-no">{selection.duration===null?"∞":selection.duration+"с"}</span></div>
              <div className="arena-card">
                <ArenaArtwork arena={selection.arena}/>
                <div className="arena-card-heading"><strong>{ARENA_INFO[selection.arena].title}</strong><span>{selection.fixed?"Фиксированная":"Выбрана"}</span></div>
                <p>{ARENA_INFO[selection.arena].description}</p>
              </div>
              <div className="loadout-section"><h3>Арена</h3><div className="paradox-options arena-options">{(Object.keys(ARENA_INFO) as ArenaId[]).map(id=><button type="button" key={id} className="paradox-option" aria-pressed={selection.arena===id} disabled={selection.fixed&&selection.arena!==id} onClick={()=>setArena(id)}><i aria-hidden="true" style={{background:`#${ARENA_INFO[id].border.toString(16).padStart(6,"0")}`}}/>{ARENA_INFO[id].title}</button>)}</div>{selection.fixed&&<p>Арена закреплена правилами режима.</p>}</div>
              <div className="loadout-section"><h3>Стиль эха</h3><div className="paradox-options echo-options">{(Object.keys(ECHO_STYLES) as EchoStyle[]).map(id=><button type="button" key={id} className="paradox-option" aria-pressed={(fixedClassic(mode)?"classic":echoStyle)===id} disabled={fixedClassic(mode)&&id!=="classic"} onClick={()=>setEchoStyle(id)}><i aria-hidden="true" style={{background:`#${ECHO_STYLES[id].color.toString(16).padStart(6,"0")}`}}/>{ECHO_STYLES[id].title}</button>)}</div><p>{ECHO_STYLES[fixedClassic(mode)?"classic":echoStyle].description}</p></div>
              <div className="loadout-details"><div><span>Здоровье</span><strong>{selection.initialHealth}</strong></div><div><span>Лимит эхо</span><strong>{selection.echoCap}</strong></div></div>
              {!fixedClassic(mode)&&<button type="button" className="paradox-small new-seed" onClick={()=>setSeed(freshSeed())}>↻ Новый seed</button>}
            </aside>

            <footer className="command-launchbar paradox-launch">
              <div className="launch-selection"><span className="launch-mode-icon" style={{color:MODE_ART[mode].accent}}><ModeArtwork mode={mode}/></span><div><small>Выбранный режим</small><strong>{MODE_INFO[mode].title}</strong></div></div>
              <div className="launch-controls"><span><kbd>WASD</kbd> движение</span><span><kbd>Space</kbd> импульс</span></div>
              <button type="button" className="primary-button launch-game" onClick={startRun} disabled={!ready} aria-label="Играть"><span>Играть</span><span aria-hidden="true">→</span></button>
            </footer>
          </div>
        </section>
      ) : (
        <section className={`game-screen ${screen === "result" ? "is-ended" : ""}`}>
          <header className="game-hud paradox-hud" inert={settingsOpen||userPaused||!!offer||screen==="result"}>
            <div className="hud-brand">{MODE_INFO[run.mode].title}</div>
            <div className="hud-score">
              <span>Счёт</span>
              <strong>{formatScore(hud.score)}</strong>
            </div>
            <div className={`hud-time ${runRules.duration!==null && hud.timeLeft <= 10 ? "is-danger" : ""}`}>
              <span>{runRules.duration===null?"Прошло":"Осталось"}</span>
              <strong>{Math.max(0, runRules.duration===null?Math.floor(hud.elapsed):Math.ceil(hud.timeLeft))}</strong>
              <small>сек</small>
            </div>
            <div className="paradox-hud-controls">
            <button type="button" className="hud-settings" aria-label="Пауза" onClick={()=>setUserPaused(true)} disabled={screen!=="playing"||!!offer}><span aria-hidden="true" className="pause-glyph"/></button>
            <button
              className="hud-settings"
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Настройки"
            >
              ◎
            </button></div>
          </header>

          <div className="arena-shell" inert={settingsOpen||userPaused||!!offer||screen==="result"}>
            <EchoArenaGame
              key={gameKey}
              seed={run.seed}
              settings={settings}
              runConfig={run}
              echoStyle={runStyle}
              trailColor={runTrail}
              paused={settingsOpen||userPaused}
              onOffer={setOffer}
              onGameOver={finishRun}
              onHud={setHud}
            />

            <div className="health-panel" aria-label={`Здоровье ${Math.ceil(hud.health)}%`}>
              <span>Здоровье</span><strong className="health-value">{Math.ceil(hud.health)}</strong>
              <div className="health-track">
                <i style={{ width: `${Math.max(0, hud.health)}%` }} />
              </div>
            </div>

            <div className={`combo-panel ${hud.combo >= 3 ? "is-hot" : ""}`}>
              <span>Комбо</span>
              <strong>×{Math.max(1, hud.combo).toFixed(1)}</strong>
            </div>

            <div className="echo-stack" aria-label={`Активных эхо: ${hud.echoes}`}>
              {Array.from({ length: Math.min(hud.echoCap??10,18) }, (_, index) => (
                <i key={index} className={index < hud.echoes ? "is-active" : ""} />
              ))}
              <span>
                Эхо {hud.echoes}/{hud.echoCap??10} {hud.echoes < (hud.echoCap??10) ? `· через ${Math.ceil(hud.echoCountdown)} с` : "· максимум"}
              </span>
            </div>

            {hud.boss ? <div className="boss-alert">Босс · {hud.bossName||"Сборщик эха"}</div> : null}
            {hud.objective && <div className="paradox-objective">{hud.objective}</div>}
            {screen === "playing" && fixedClassic(run.mode) && hud.timeLeft > 46 ? (
              <div className="tutorial-toast">{tutorialText}</div>
            ) : null}

            <div className="touch-hint" aria-hidden="true">
              <i />
              <span>ВЕДИ</span>
            </div>
            <button
              className="action-button"
              type="button"
              onPointerDown={(event) => {
                event.preventDefault();
                triggerAction();
              }}
              onClick={(event)=>{if(event.detail===0)triggerAction();}}
              aria-label="Выпустить импульс"
              disabled={screen === "result" || settingsOpen || userPaused || !!offer}
            >
              <span className="action-rings" aria-hidden="true"><i /><i /></span>
              <strong>Импульс</strong>
              <small>Space</small>
            </button>
          </div>

          {screen === "result" && result ? (
            <div className="result-overlay" role="dialog" aria-modal="true" aria-labelledby="result-title">
              <div className="result-card">
                <div className="result-kicker">
                  <span className="live-dot" /> {MODE_INFO[run.mode].title} · SEED {run.seed % 10000}
                </div>
                <div className="result-layout">
                  <div className="result-main">
                    <p className="result-title-label">Итог забега</p>
                    <h2 id="result-title">{result.title}</h2>
                    <p className="result-cause">{result.cause}</p>
                    <div className="result-score">
                      <span>Счёт</span>
                      <strong>{formatScore(result.score)}</strong>
                      {legacyRecord ? <em>Новый рекорд</em> : null}
                    </div>
                    <div className="stat-grid">
                      <div><span>Время</span><strong>{result.survived.toFixed(1)}с</strong></div>
                      <div><span>Враги</span><strong>{result.enemies}</strong></div>
                      <div><span>Макс. комбо</span><strong>×{Math.max(1, result.maxCombo).toFixed(1)}</strong></div>
                      <div><span>Создано эхо</span><strong>{result.echoes}</strong></div>
                      <div><span>Боссы</span><strong>{result.bossKills??0}</strong></div><div><span>Устранено эхо</span><strong>{result.echoKills??0}</strong></div>
                    </div>
                  </div>

                  <div className="result-side">
                    {result.replay ? <RouteReplay replay={result.replay} /> : <p className="paradox-no-replay">Запись маршрута недоступна для этого забега.</p>}

                  </div>
                </div>

                {justUnlocked ? (
                  <div className="unlock-banner">
                    <span className="unlock-swatch" />
                    <div><small>Первый раунд классики</small><strong>Архив обновлён</strong></div>
                  </div>
                ) : null}

                <div className="result-actions">
                  <button className="primary-button" type="button" onClick={startRun}>
                    <span>Ещё раз</span><kbd>R</kbd>
                  </button>
                  {fixedClassic(run.mode)&&<button className="secondary-button" type="button" onClick={shareResult}>
                    <span aria-hidden="true">↗</span> Бросить вызов
                  </button>}
                  {run.mode==="campaign"&&result.won&&(run.stage??0)<paradox.unlockedStage&&<button type="button" className="secondary-button" onClick={()=>{setMode("campaign");setStage((run.stage??0)+1);setScreen("intro");}}>Следующий этап</button>}
                </div>
                <button className="secondary-button" type="button" onClick={leaveRun}>В главное меню</button>
                <p className="result-footnote">
                  {fixedClassic(run.mode)?"Ссылка передаёт исходный seed классической арены; счёт локальный, не проверяется сервером.":"Результат сохранён локально отдельно от классического архива. Реванш повторяет выбранные правила."}
                </p>
              </div>
            </div>
          ) : null}
        </section>
      )}

      {offer && screen === "playing" && <UpgradeChoice key={offer.level} offer={offer} onChoose={chooseUpgrade}/>}
      {userPaused && !settingsOpen && !offer && screen==="playing" && <div className="settings-backdrop"><section className="settings-panel paradox-dialog" role="dialog" aria-modal="true" aria-labelledby="pause-title"><h2 id="pause-title">Пауза</h2><p>{MODE_INFO[run.mode].title} · {ARENA_INFO[runRules.arena].title}</p><button autoFocus type="button" className="primary-button" onClick={()=>setUserPaused(false)}>Продолжить</button><button type="button" className="secondary-button" onClick={()=>setSettingsOpen(true)}>Настройки</button>{runRules.duration===null&&<button type="button" className="secondary-button" onClick={endRun}>Завершить и показать результат</button>}<button type="button" className="secondary-button" onClick={leaveRun}>Завершить без результата</button></section></div>}
      {collectionOpen && screen === "intro" && <div className="settings-backdrop"><section className="settings-panel paradox-collection-dialog" role="dialog" aria-modal="true" aria-labelledby="collection-title"><div className="settings-head"><h2 id="collection-title">Коллекция Paradox</h2><button autoFocus type="button" aria-label="Закрыть коллекцию" onClick={()=>setCollectionOpen(false)}>×</button></div><ParadoxCollection progress={paradox} selectedTrail={selectedTrail} onTrailChange={chooseTrail}/></section></div>}
      {statsOpen && screen === "intro" && <div className="settings-backdrop"><section className="settings-panel paradox-statistics-dialog" role="dialog" aria-modal="true" aria-labelledby="statistics-title">
        <div className="settings-head"><div><span>Твой прогресс</span><h2 id="statistics-title">Статистика</h2></div><button autoFocus type="button" aria-label="Закрыть статистику" onClick={()=>setStatsOpen(false)}>×</button></div>
        <div className="statistics-grid">{[["Боевые попытки",paradox.attempts],["Победы",paradox.wins],["Опыт",paradox.xp],["Боссы",paradox.bossKills],["Рекорд классики",progress.best],["Рекорд дня",progress.dailyDay===dayKey()?progress.dailyBest:0]].map(([label,value])=><div key={label}><span>{label}</span><strong>{formatScore(Number(value))}</strong></div>)}</div>
        <h3>Рекорды режимов</h3><div className="statistics-records">{(Object.keys(MODE_INFO) as ModeId[]).filter(id=>id!=="zen"&&id!=="puzzle").map(id=><div key={id}><span>{MODE_INFO[id].title}</span><strong>{paradox.bestByMode[id]===undefined?"—":formatScore(paradox.bestByMode[id]??0)}</strong></div>)}</div>
        <h3>Последние забеги</h3>{paradox.recent.length?<ol className="statistics-history">{[...paradox.recent].reverse().map((entry,index)=><li key={index}><span>{MODE_INFO[entry.mode].title}<small>{entry.day} · {ARENA_INFO[entry.arena].title}</small></span><strong>{formatScore(entry.score)}<small>{entry.won?"Победа":entry.survived.toFixed(1)+" с"}</small></strong></li>)}</ol>:<p className="statistics-empty">Пока нет завершённых забегов Paradox.</p>}
        {progress.recent.length>0&&<details className="statistics-legacy"><summary>Архив классики · {progress.attempts}</summary><ol className="statistics-history">{[...progress.recent].reverse().map((entry,index)=><li key={index}><span>{entry.day}<small>{entry.daily?"Арена дня":"Вызов"}</small></span><strong>{formatScore(entry.score)}<small>{entry.won?"Победа":entry.survived+" с"}</small></strong></li>)}</ol></details>}
        <p className="statistics-footnote">Данные сохранены только в этом браузере. Глобальный рейтинг не подключён.</p>
      </section></div>}
      {settingsOpen ? (
        <div className="settings-backdrop" role="presentation" onPointerDown={() => setSettingsOpen(false)}>
          <section
            className="settings-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className="settings-head">
              <div><span>Комфорт игры</span><h2 id="settings-title">Настройки</h2></div>
              <button type="button" onClick={() => setSettingsOpen(false)} aria-label="Закрыть настройки">×</button>
            </div>
            <label className="range-setting">
              <span><strong>Громкость</strong><output>{Math.round(settings.volume * 100)}%</output></span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.volume}
                onChange={(event) => setSettings((current) => ({ ...current, volume: Number(event.target.value) }))}
              />
            </label>
            <label className="range-setting">
              <span><strong>Интенсивность вспышек</strong><output>{Math.round(settings.flash * 100)}%</output></span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={settings.flash}
                onChange={(event) => setSettings((current) => ({ ...current, flash: Number(event.target.value) }))}
              />
            </label>
            <Toggle checked={settings.screenShake} onChange={(screenShake) => setSettings((current) => ({ ...current, screenShake }))} label="Тряска экрана" hint="Отключите при укачивании" />
            <Toggle checked={settings.haptics} onChange={(haptics) => setSettings((current) => ({ ...current, haptics }))} label="Вибрация" hint="Короткий отклик на попадания" />
            <Toggle checked={settings.quality!=="low"} onChange={(high)=>setSettings(current=>({...current,quality:high?"high":"low"}))} label="Высокая детализация" hint="Низкая графика применяется со следующего забега" />
            <Toggle checked={settings.gamepad!==false} onChange={(gamepad)=>setSettings(current=>({...current,gamepad}))} label="Геймпад" hint="Первый подключённый контроллер: стик и первая кнопка" />
            <Toggle checked={settings.highContrast} onChange={(highContrast) => setSettings((current) => ({ ...current, highContrast }))} label="Высокая контрастность" hint="Усиливает контуры угроз" />
            <button className="settings-done" type="button" onClick={() => setSettingsOpen(false)}>Готово</button>
            {screen==="playing"&&<button className="secondary-button paradox-settings-exit" type="button" onClick={leaveRun}>Завершить без результата</button>}
          </section>
        </div>
      ) : null}

      <div className={`toast ${toast ? "is-visible" : ""}`} role="status" aria-live="polite">
        {toast}
      </div>
    </main>
  );
}
