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


const EchoArenaGame = dynamic(() => import("./components/EchoArenaGame"), {
  ssr: false,
  loading: () => (
    <div className="game-loading" role="status">
      <i />
      <span>СИНХРОНИЗАЦИЯ АРЕНЫ</span>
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
    const selector=settingsOpen?".settings-panel[aria-labelledby=settings-title]":collectionOpen?".paradox-collection-dialog":userPaused&&!offer?".paradox-dialog":screen==="result"?".result-overlay":null;
    if(!selector)return;
    const dialog=document.querySelector<HTMLElement>(selector);if(!dialog)return;
    const previous=document.activeElement;
    const controls=()=>Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex='0']")).filter(el=>el.getClientRects().length>0);
    if(!dialog.contains(document.activeElement))controls()[0]?.focus({preventScroll:true});
    const trap=(e:KeyboardEvent)=>{if(e.key!=="Tab")return;const nodes=controls();if(!nodes.length){e.preventDefault();return;}const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){e.preventDefault();first.focus();}};
    document.addEventListener("keydown",trap);return()=>{document.removeEventListener("keydown",trap);if(previous instanceof HTMLElement&&previous.isConnected&&!previous.closest("[inert]"))previous.focus({preventScroll:true});};
  },[settingsOpen,collectionOpen,userPaused,offer,screen]);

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
      if (offer || collectionOpen) return;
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
  }, [screen, settingsOpen, userPaused, collectionOpen, offer, startRun]);

  const tutorialText =
    hud.timeLeft > 56
      ? "Двигайся — WASD или веди пальцем"
      : hud.timeLeft > 51
        ? "Импульс — SPACE или кнопка справа"
        : hud.echoes === 0
          ? `Через ${Math.ceil(hud.echoCountdown)} сек тебя повторит эхо`
          : "Синее эхо повторяет путь и удары — веди врагов к нему";

  const isDaily = mode === "daily";
  const justUnlocked = result && legacyRecord && fixedClassic(run.mode) && progress.attempts === 1;

  return (
    <main
      className={`echo-app ${settings.highContrast ? "is-high-contrast" : ""}`}
    >
      <div className="noise" aria-hidden="true" />
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />

      {screen === "intro" ? (
        <section className="intro-screen paradox-menu" aria-labelledby="game-title" inert={settingsOpen||collectionOpen}>
          <header className="intro-header">
            <div className="brand-mark" aria-label="Эхо-Арена">
              <span className="brand-signal" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>ЭХО//АРЕНА <small className="paradox-mark">PARADOX 3.0</small></span>
            </div>
            <button
              className="icon-button"
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Открыть настройки"
            >
              <span aria-hidden="true">◎</span>
            </button>
          </header>

          <div className="intro-grid">
            <div className="hero-copy">
              <div className="eyebrow">
                <span className="live-dot" />
                {challengeScore>0 ? "ВЫЗОВ ДРУГА" : MODE_INFO[mode].title.toUpperCase()} · SEED {seed % 10000}
              </div>
              <h1 id="game-title">
                ПЕРЕЖИВИ
                <span>СВОЁ ПРОШЛОЕ</span>
              </h1>
              <p className="hook">
                Каждые 6 секунд арена создаёт эхо твоего пути — преврати прошлые
                движения и удары в оружие.
              </p>

              {challengeScore > 0 ? (
                <div className="challenge-banner">
                  <span>Вызов принят</span>
                  <strong>Побей {formatScore(challengeScore)}</strong>
                </div>
              ) : null}

              <div className="intro-actions">
                {!isDaily ? <button className="secondary-button" type="button" onClick={() => selectMode("daily")}>АРЕНА ДНЯ</button> : null}
                <button className="primary-button" type="button" onClick={startRun} disabled={!ready}>
                  <span>ВОЙТИ В ЭХО</span>
                  <kbd>SPACE</kbd>
                </button>
                <div className="micro-copy">
                  <span>{selection.duration===null?"БЕЗ ТАЙМЕРА":`${selection.duration} СЕК`}</span>
                  <span>1 ДЕЙСТВИЕ</span>
                  <span>БЕЗ РЕГИСТРАЦИИ</span>
                </div>
              </div>
            </div>

            <div className="arena-preview" aria-hidden="true">
              <div className="preview-grid" />
              <div className="preview-ring ring-a" />
              <div className="preview-ring ring-b" />
              <div className="preview-gate gate-a" />
              <div className="preview-gate gate-b" />
              <div className="preview-orb orb-player"><i /></div>
              <div className="preview-orb orb-echo echo-one"><i /></div>
              <div className="preview-orb orb-echo echo-two"><i /></div>
              <div className="preview-orb orb-enemy enemy-one"><i /></div>
              <div className="preview-orb orb-enemy enemy-two"><i /></div>
              <div className="preview-burst" />
              <div className="preview-caption">
                <span>ЭХО СИНХРОНИЗИРОВАНО</span>
                <strong>+ ×3.4</strong>
              </div>
            </div>
          </div>

          <section className="paradox-selector" aria-label="Режимы игры">
            <div className="paradox-section-head"><div><small>01 / СИГНАЛ</small><h2>Выбери свой цикл</h2></div><button type="button" className="paradox-small" onClick={()=>setCollectionOpen(true)}>КОЛЛЕКЦИЯ · {paradox.xp} XP</button></div>
            <div className="paradox-modes">{(Object.keys(MODE_INFO) as ModeId[]).map(id=><button type="button" key={id} className="paradox-mode" aria-pressed={id===mode} onClick={()=>selectMode(id)}><strong>{MODE_INFO[id].title}</strong><small>{MODE_INFO[id].description}</small>{paradox.bestByMode[id]!==undefined&&<span>Личный счёт · {formatScore(paradox.bestByMode[id]??0)}</span>}</button>)}</div>
            {mode==="campaign"&&<div className="paradox-section"><h3>Этап кампании · {stage+1}/5</h3><div className="paradox-options">{CAMPAIGN_ARENAS.map((id,index)=><button type="button" key={id} className="paradox-option" aria-pressed={stage===index} disabled={index>paradox.unlockedStage} onClick={()=>setStage(index)}>{index+1}. {ARENA_INFO[id].title}{index>paradox.unlockedStage?" · 🔒":paradox.completedStages.includes(index)?" · ✓":""}</button>)}</div><p>Продержись до конца этапа, чтобы открыть следующий.</p></div>}
            <div className="paradox-section"><h3>02 / Арена</h3><div className="paradox-options">{(Object.keys(ARENA_INFO) as ArenaId[]).map(id=><button type="button" key={id} className="paradox-option" aria-pressed={selection.arena===id} disabled={selection.fixed&&selection.arena!==id} onClick={()=>setArena(id)}><i aria-hidden="true" style={{background:`#${ARENA_INFO[id].border.toString(16).padStart(6,"0")}`}}/>{ARENA_INFO[id].title}</button>)}</div><p>{ARENA_INFO[selection.arena].description} {selection.fixed?"Арена закреплена правилами режима.":"Арены отличаются движением и опасностями."}</p></div>
            <div className="paradox-section"><h3>03 / Стиль эха</h3><div className="paradox-options">{(Object.keys(ECHO_STYLES) as EchoStyle[]).map(id=><button type="button" key={id} className="paradox-option" aria-pressed={(fixedClassic(mode)?"classic":echoStyle)===id} disabled={fixedClassic(mode)&&id!=="classic"} onClick={()=>setEchoStyle(id)}><i aria-hidden="true" style={{background:`#${ECHO_STYLES[id].color.toString(16).padStart(6,"0")}`}}/>{ECHO_STYLES[id].title}</button>)}</div><p>{ECHO_STYLES[fixedClassic(mode)?"classic":echoStyle].description}{fixedClassic(mode)?" В классике и ежедневном цикле модификаторы выключены.":""}</p></div>
            <div className="paradox-launch"><button type="button" className="primary-button" onClick={startRun} disabled={!ready}>НАЧАТЬ · {MODE_INFO[mode].title.toUpperCase()}</button>{!fixedClassic(mode)&&<button type="button" className="paradox-small" onClick={()=>setSeed(freshSeed())}>НОВЫЙ SEED</button>}</div>
          </section>

          <footer className="intro-footer">
            <span>WASD / СТРЕЛКИ / ПАЛЕЦ — ДВИЖЕНИЕ</span>
            <span>SPACE / КНОПКА — ИМПУЛЬС</span>
            <span className="best-score">КЛАССИКА · {formatScore(progress.best)}</span>
            <span className="best-score">СЕГОДНЯ · {formatScore(progress.dailyDay === dayKey() ? progress.dailyBest : 0)}</span>
          </footer>
          {progress.recent.length ? <details className="recent-runs"><summary>АРХИВ КЛАССИКИ · {progress.attempts}</summary><ol>{[...progress.recent].reverse().map((run, index) => <li key={index}><span>{run.day} · {run.daily ? "Арена дня" : "Вызов"}</span><strong>{formatScore(run.score)} · {run.won ? "победа" : `${run.survived}с`}</strong></li>)}</ol></details> : null}
        </section>
      ) : (
        <section className={`game-screen ${screen === "result" ? "is-ended" : ""}`}>
          <header className="game-hud paradox-hud" inert={settingsOpen||userPaused||!!offer||screen==="result"}>
            <div className="hud-brand">{MODE_INFO[run.mode].title.toUpperCase()}</div>
            <div className="hud-score">
              <span>СЧЁТ</span>
              <strong>{formatScore(hud.score)}</strong>
            </div>
            <div className={`hud-time ${runRules.duration!==null && hud.timeLeft <= 10 ? "is-danger" : ""}`}>
              <span>{runRules.duration===null?"ПРОШЛО":"ОСТАЛОСЬ"}</span>
              <strong>{Math.max(0, runRules.duration===null?Math.floor(hud.elapsed):Math.ceil(hud.timeLeft))}</strong>
              <small>SEC</small>
            </div>
            <div className="paradox-hud-controls">
            <button type="button" className="hud-settings" aria-label="Пауза" onClick={()=>setUserPaused(true)} disabled={screen!=="playing"||!!offer}>Ⅱ</button>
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
              <span>CORE</span>
              <div className="health-track">
                <i style={{ width: `${Math.max(0, hud.health)}%` }} />
              </div>
            </div>

            <div className={`combo-panel ${hud.combo >= 3 ? "is-hot" : ""}`}>
              <span>ЦЕПЬ</span>
              <strong>×{Math.max(1, hud.combo).toFixed(1)}</strong>
            </div>

            <div className="echo-stack" aria-label={`Активных эхо: ${hud.echoes}`}>
              {Array.from({ length: Math.min(hud.echoCap??10,18) }, (_, index) => (
                <i key={index} className={index < hud.echoes ? "is-active" : ""} />
              ))}
              <span>
                ЭХО {hud.echoes < (hud.echoCap??10) ? `ЧЕРЕЗ ${Math.ceil(hud.echoCountdown)}` : "МАКС"}
              </span>
            </div>

            {hud.boss ? <div className="boss-alert">БОСС · {hud.bossName||"Сборщик эха"}</div> : null}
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
              <strong>ИМПУЛЬС</strong>
              <small>SPACE</small>
            </button>
          </div>

          {screen === "result" && result ? (
            <div className="result-overlay" role="dialog" aria-modal="true" aria-labelledby="result-title">
              <div className="result-card">
                <div className="result-kicker">
                  <span className="live-dot" /> {MODE_INFO[run.mode].title.toUpperCase()} · SEED {run.seed % 10000}
                </div>
                <div className="result-layout">
                  <div className="result-main">
                    <p className="result-title-label">ТВОЙ ТИТУЛ</p>
                    <h2 id="result-title">{result.title}</h2>
                    <p className="result-cause">{result.cause}</p>
                    <div className="result-score">
                      <span>СЧЁТ</span>
                      <strong>{formatScore(result.score)}</strong>
                      {legacyRecord ? <em>НОВЫЙ РЕКОРД</em> : null}
                    </div>
                  </div>

                  <div className="result-side">
                    {result.replay ? <RouteReplay replay={result.replay} /> : <p className="paradox-no-replay">Запись маршрута недоступна для этого забега.</p>}
                    <div className="stat-grid">
                      <div><span>ВРЕМЯ</span><strong>{result.survived.toFixed(1)}с</strong></div>
                      <div><span>УНИЧТОЖЕНО</span><strong>{result.enemies}</strong></div>
                      <div><span>МАКС. ЦЕПЬ</span><strong>×{Math.max(1, result.maxCombo).toFixed(1)}</strong></div>
                      <div><span>СОЗДАНО ЭХО</span><strong>{result.echoes}</strong></div>
                      <div><span>БОССЫ</span><strong>{result.bossKills??0}</strong></div><div><span>ВРАГОВ УНИЧТОЖЕНО ЭХОМ</span><strong>{result.echoKills??0}</strong></div>
                    </div>
                  </div>
                </div>

                {justUnlocked ? (
                  <div className="unlock-banner">
                    <span className="unlock-swatch" />
                    <div><small>ПЕРВЫЙ РАУНД КЛАССИКИ</small><strong>АРХИВ ОБНОВЛЁН</strong></div>
                  </div>
                ) : null}

                <div className="result-actions">
                  <button className="primary-button" type="button" onClick={startRun}>
                    <span>РЕВАНШ</span><kbd>R</kbd>
                  </button>
                  {fixedClassic(run.mode)&&<button className="secondary-button" type="button" onClick={shareResult}>
                    <span aria-hidden="true">↗</span> БРОСИТЬ ВЫЗОВ
                  </button>}
                  {run.mode==="campaign"&&result.won&&(run.stage??0)<paradox.unlockedStage&&<button type="button" className="secondary-button" onClick={()=>{setMode("campaign");setStage((run.stage??0)+1);setScreen("intro");}}>СЛЕДУЮЩИЙ ЭТАП</button>}
                </div>
                <button className="secondary-button" type="button" onClick={leaveRun}>В МЕНЮ · АРХИВ</button>
                <p className="result-footnote">
                  {fixedClassic(run.mode)?"Ссылка передаёт исходный seed классической арены; счёт локальный, не проверяется сервером.":"Результат сохранён локально отдельно от классического архива. Реванш повторяет выбранные правила."}
                </p>
              </div>
            </div>
          ) : null}
        </section>
      )}

      {offer && screen === "playing" && <UpgradeChoice key={offer.level} offer={offer} onChoose={chooseUpgrade}/>}
      {userPaused && !settingsOpen && !offer && screen==="playing" && <div className="settings-backdrop"><section className="settings-panel paradox-dialog" role="dialog" aria-modal="true" aria-labelledby="pause-title"><h2 id="pause-title">ПАУЗА</h2><p>{MODE_INFO[run.mode].title} · {ARENA_INFO[runRules.arena].title}</p><button autoFocus type="button" className="primary-button" onClick={()=>setUserPaused(false)}>ПРОДОЛЖИТЬ</button><button type="button" className="secondary-button" onClick={()=>setSettingsOpen(true)}>НАСТРОЙКИ</button>{runRules.duration===null&&<button type="button" className="secondary-button" onClick={endRun}>ЗАВЕРШИТЬ И ПОКАЗАТЬ РЕЗУЛЬТАТ</button>}<button type="button" className="secondary-button" onClick={leaveRun}>ЗАВЕРШИТЬ БЕЗ РЕЗУЛЬТАТА</button></section></div>}
      {collectionOpen && screen === "intro" && <div className="settings-backdrop"><section className="settings-panel paradox-collection-dialog" role="dialog" aria-modal="true" aria-labelledby="collection-title"><div className="settings-head"><h2 id="collection-title">КОЛЛЕКЦИЯ PARADOX</h2><button autoFocus type="button" aria-label="Закрыть коллекцию" onClick={()=>setCollectionOpen(false)}>×</button></div><ParadoxCollection progress={paradox} selectedTrail={selectedTrail} onTrailChange={chooseTrail}/></section></div>}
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
              <div><span>СИСТЕМА</span><h2 id="settings-title">НАСТРОЙКИ СИГНАЛА</h2></div>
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
            <button className="settings-done" type="button" onClick={() => setSettingsOpen(false)}>ГОТОВО</button>
            {screen==="playing"&&<button className="secondary-button paradox-settings-exit" type="button" onClick={leaveRun}>ЗАВЕРШИТЬ БЕЗ РЕЗУЛЬТАТА</button>}
          </section>
        </div>
      ) : null}

      <div className={`toast ${toast ? "is-visible" : ""}`} role="status" aria-live="polite">
        {toast}
      </div>
    </main>
  );
}
