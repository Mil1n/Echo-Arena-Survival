"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { GameResult, GameSettings } from "./components/EchoArenaGame";
import { emptyProgress, normalizeProgress, recordRun, dayKey, encodeSeed, decodeSeed } from "./progress";
import type { Progress } from "./progress";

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
};

const DEFAULT_SETTINGS: GameSettings = {
  volume: 0.65,
  screenShake: true,
  flash: 0.7,
  haptics: true,
  highContrast: false,
};

const EMPTY_HUD: HudState = {
  score: 0,
  timeLeft: 60,
  health: 100,
  combo: 1,
  echoes: 0,
  echoCountdown: 6,
  boss: false,
};

const EMPTY_PROGRESS = emptyProgress();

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
  const [gameKey, setGameKey] = useState(0);
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);
  const [result, setResult] = useState<GameResult | null>(null);
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [progress, setProgress] = useState<Progress>(EMPTY_PROGRESS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [ready, setReady] = useState(false);
  const [challengeScore, setChallengeScore] = useState(0);
  const [arenaCode,setArenaCode]=useState("");
  const [codeError,setCodeError]=useState("");
  const selectArena=(value:number,score=0)=>{setSeed(value);setChallengeScore(score);setArenaCode(encodeSeed(value));setCodeError("");};

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedSeed = Number(params.get("seed"));
    const sharedScore = Number(params.get("beat"));
    let restoredProgress: Progress | null = null;
    let restoredSettings: GameSettings | null = null;

    try {
      const savedProgress = window.localStorage.getItem("echo-arena-progress-v1");
      const savedSettings = window.localStorage.getItem("echo-arena-settings-v1");
      if (savedProgress) {
        restoredProgress = normalizeProgress(JSON.parse(savedProgress));
      }
      if (savedSettings) {
        restoredSettings = { ...DEFAULT_SETTINGS, ...JSON.parse(savedSettings) };
      }
    } catch {
      // Storage may be unavailable in strict private browsing; the run still works.
    }

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (Number.isFinite(sharedSeed) && sharedSeed > 0) setSeed(sharedSeed >>> 0);
      if (Number.isFinite(sharedScore) && sharedScore > 0) setChallengeScore(sharedScore);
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
      new CustomEvent("echo-arena-pause", { detail: settingsOpen }),
    );
  }, [settingsOpen]);

  const startRun = useCallback(() => {
    setHud(EMPTY_HUD);
    setResult(null);
    setSettingsOpen(false);
    setGameKey((value) => value + 1);
    setScreen("playing");
  }, []);

  const finishRun = useCallback(
    (nextResult: GameResult) => {
      setResult(nextResult);
      setScreen("result");

      setProgress((current) => {
        const next = recordRun(current, nextResult, seed === dailySeed(),new Date(),seed);
        try {
          window.localStorage.setItem(
            "echo-arena-progress-v1",
            JSON.stringify(next),
          );
        } catch {
          // Local progress is optional, never a blocker for a rematch.
        }
        return next;
      });
    },
    [seed],
  );

  const shareResult = useCallback(async () => {
    if (!result) return;
    const shareUrl = new URL(window.location.href);
    shareUrl.search = "";
    shareUrl.searchParams.set("seed", String(seed));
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
  }, [result, seed]);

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
      if (settingsOpen) return;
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
  }, [screen, settingsOpen, startRun]);

  const tutorialText =
    hud.timeLeft > 56
      ? "Двигайся — WASD или веди пальцем"
      : hud.timeLeft > 51
        ? "Импульс — SPACE или кнопка справа"
        : hud.echoes === 0
          ? `Через ${Math.ceil(hud.echoCountdown)} сек тебя повторит эхо`
          : "Синее эхо повторяет путь и удары — веди врагов к нему";

  const isDaily = seed === dailySeed();
  const justUnlocked = result && progress.attempts === 1;

  return (
    <main
      className={`echo-app ${settings.highContrast ? "is-high-contrast" : ""}`}
    >
      <div className="noise" aria-hidden="true" />
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />

      {screen === "intro" ? (
        <section className="intro-screen" aria-labelledby="game-title">
          <header className="intro-header">
            <div className="brand-mark" aria-label="Эхо-Арена">
              <span className="brand-signal" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>ЭХО//АРЕНА</span>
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
                {isDaily ? "АРЕНА ДНЯ" : challengeScore>0 ? "ВЫЗОВ" : "ВЫБРАННАЯ АРЕНА"} · SEED {seed % 10000}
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

              <details className="recent-runs arena-picker">
                <summary>ПРОЦЕДУРНЫЙ КОНСТРУКТОР · {encodeSeed(seed || 1)}</summary>
                <p>Один код воспроизводит тот же seed арены. Действия игрока не записываются.</p>
                <label>Код арены<input value={arenaCode} onChange={event=>setArenaCode(event.target.value)} placeholder="ECHO/1:..." maxLength={14}/></label>
                <div className="arena-code-actions">
                  <button type="button" className="secondary-button" onClick={()=>{try{selectArena(decodeSeed(arenaCode.trim()));}catch(error){setCodeError((error as Error).message);}}}>ЗАГРУЗИТЬ</button>
                  <button type="button" className="secondary-button" onClick={()=>{const number=crypto.getRandomValues(new Uint32Array(1))[0]||1;selectArena(number);}}>НОВАЯ СЛУЧАЙНАЯ</button>
                  <button type="button" className="secondary-button" onClick={()=>setArenaCode(encodeSeed(seed||1))}>ПОКАЗАТЬ КОД</button>
                </div>
                {codeError?<p role="alert">{codeError}</p>:null}
              </details>
              <div className="intro-actions">
                {!isDaily ? <button className="secondary-button" type="button" onClick={() => {setSeed(dailySeed()); setChallengeScore(0);}}>АРЕНА ДНЯ</button> : null}
                <button className="primary-button" type="button" onClick={startRun}>
                  <span>ВОЙТИ В ЭХО</span>
                  <kbd>SPACE</kbd>
                </button>
                <div className="micro-copy">
                  <span>60 СЕК</span>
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

          <footer className="intro-footer">
            <span>WASD / СТРЕЛКИ / ПАЛЕЦ — ДВИЖЕНИЕ</span>
            <span>SPACE / КНОПКА — ИМПУЛЬС</span>
            <span className="best-score">ЛИЧНЫЙ РЕКОРД · {formatScore(progress.best)}</span>
            <span className="best-score">СЕГОДНЯ · {formatScore(progress.dailyDay === dayKey() ? progress.dailyBest : 0)}</span>
          </footer>
          {progress.recent.length ? <details className="recent-runs"><summary>ПОСЛЕДНИЕ ЗАБЕГИ · {progress.attempts}</summary><ol>{[...progress.recent].reverse().map((run, index) => <li key={index}><span>{run.day} · {run.daily ? "Арена дня" : "Вызов"}</span><strong>{formatScore(run.score)} · {run.won ? "победа" : `${run.survived}с`}</strong>{run.seed?<button type="button" className="secondary-button" onClick={()=>selectArena(run.seed!,run.score)}>ПОВТОРИТЬ</button>:null}</li>)}</ol></details> : null}
        </section>
      ) : (
        <section className={`game-screen ${screen === "result" ? "is-ended" : ""}`}>
          <header className="game-hud">
            <div className="hud-brand">ЭХО//АРЕНА</div>
            <div className="hud-score">
              <span>СЧЁТ</span>
              <strong>{formatScore(hud.score)}</strong>
            </div>
            <div className={`hud-time ${hud.timeLeft <= 10 ? "is-danger" : ""}`}>
              <span>ОСТАЛОСЬ</span>
              <strong>{Math.max(0, Math.ceil(hud.timeLeft))}</strong>
              <small>SEC</small>
            </div>
            <button
              className="hud-settings"
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Настройки"
            >
              ◎
            </button>
          </header>

          <div className="arena-shell">
            <EchoArenaGame
              key={gameKey}
              seed={seed}
              settings={settings}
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
              {Array.from({ length: 4 }, (_, index) => (
                <i key={index} className={index < hud.echoes ? "is-active" : ""} />
              ))}
              <span>
                ЭХО {hud.echoes < 4 ? `ЧЕРЕЗ ${Math.ceil(hud.echoCountdown)}` : "МАКС"}
              </span>
            </div>

            {hud.boss ? <div className="boss-alert">В АРЕНУ ВОШЁЛ СБОРЩИК ЭХА</div> : null}
            {screen === "playing" && hud.timeLeft > 46 ? (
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
              aria-label="Выпустить импульс"
              disabled={screen === "result"}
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
                  <span className="live-dot" /> РАУНД ЗАВЕРШЁН · SEED {seed % 10000}
                </div>
                <div className="result-layout">
                  <div className="result-main">
                    <p className="result-title-label">ТВОЙ ТИТУЛ</p>
                    <h2 id="result-title">{result.title}</h2>
                    <p className="result-cause">{result.cause}</p>
                    <div className="result-score">
                      <span>СЧЁТ</span>
                      <strong>{formatScore(result.score)}</strong>
                      {result.score >= progress.best ? <em>НОВЫЙ РЕКОРД</em> : null}
                    </div>
                  </div>

                  <div className="result-side">
                    <div className="replay-card" aria-label="Автоповтор последних шести секунд">
                      <div className="replay-head">
                        <span><i /> АВТОРЕПЛЕЙ</span>
                        <small>ПОСЛЕДНИЕ 6 СЕК</small>
                      </div>
                      <div className="replay-stage">
                        <i className="replay-trail trail-one" />
                        <i className="replay-trail trail-two" />
                        <i className="replay-dot replay-player" />
                        <i className="replay-dot replay-echo" />
                        <i className="replay-dot replay-enemy" />
                      </div>
                    </div>
                    <div className="stat-grid">
                      <div><span>ВРЕМЯ</span><strong>{result.survived.toFixed(1)}с</strong></div>
                      <div><span>УНИЧТОЖЕНО</span><strong>{result.enemies}</strong></div>
                      <div><span>МАКС. ЦЕПЬ</span><strong>×{Math.max(1, result.maxCombo).toFixed(1)}</strong></div>
                      <div><span>СОЗДАНО ЭХО</span><strong>{result.echoes}</strong></div>
                    </div>
                  </div>
                </div>

                {justUnlocked ? (
                  <div className="unlock-banner">
                    <span className="unlock-swatch" />
                    <div><small>ОТКРЫТО ПОСЛЕ ПЕРВОГО РАУНДА</small><strong>ПРИЗМАТИЧЕСКИЙ СЛЕД</strong></div>
                  </div>
                ) : null}

                <div className="result-actions">
                  <button className="primary-button" type="button" onClick={startRun}>
                    <span>РЕВАНШ</span><kbd>R</kbd>
                  </button>
                  <button className="secondary-button" type="button" onClick={shareResult}>
                    <span aria-hidden="true">↗</span> БРОСИТЬ ВЫЗОВ
                  </button>
                </div>
                <button className="secondary-button" type="button" onClick={() => setScreen("intro")}>В МЕНЮ · АРХИВ</button>
                <p className="result-footnote">
                  Арена и seed сохранятся — друг сыграет в тех же условиях.
                </p>
              </div>
            </div>
          ) : null}
        </section>
      )}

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
            <Toggle checked={settings.highContrast} onChange={(highContrast) => setSettings((current) => ({ ...current, highContrast }))} label="Высокая контрастность" hint="Усиливает контуры угроз" />
            <button className="settings-done" type="button" onClick={() => setSettingsOpen(false)}>ГОТОВО</button>
          </section>
        </div>
      ) : null}

      <div className={`toast ${toast ? "is-visible" : ""}`} role="status" aria-live="polite">
        {toast}
      </div>
    </main>
  );
}
