/** Ephemeral run upgrades. Nothing in this module touches player storage or daily scoring. */
export const UPGRADES = {
  speed: { title: "Импульс движения", description: "+10% к базовой скорости", icon: "↗", cap: 3 },
  damage: { title: "Резонанс", description: "+15% к базовому урону импульса", icon: "✦", cap: 3 },
  radius: { title: "Расширение волны", description: "+8% к базовому радиусу импульса", icon: "◎", cap: 3 },
  cooldown: { title: "Быстрый цикл", description: "−8% от базовой перезарядки", icon: "↻", cap: 3 },
  echo: { title: "Мощь отражения", description: "+15% к базовому урону эха", icon: "◇", cap: 3 },
  heal: { title: "Восстановление", description: "Восстановить 18 HP сейчас, до максимума", icon: "+", cap: 3 },
  shield: { title: "Стабилизация", description: "−7% от базового входящего урона", icon: "⬡", cap: 3 },
} as const;

export type UpgradeId = keyof typeof UPGRADES;
const IDS = Object.keys(UPGRADES) as UpgradeId[];
export type Build = Readonly<Record<UpgradeId, number>>;
export type UpgradeOffer = { level: number; choices: UpgradeId[] };

export function initialBuild(): Build {
  return { speed: 0, damage: 0, radius: 0, cooldown: 0, echo: 0, heal: 0, shield: 0 };
}

function isUpgradeId(id: unknown): id is UpgradeId {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(UPGRADES, id);
}

function count(build: Build, id: UpgradeId): number {
  const value = build[id];
  return Number.isInteger(value) ? Math.min(UPGRADES[id].cap, Math.max(0, value)) : 0;
}

/** Integer-only generator, independent of the arena's gameplay RNG. */
function nextRandom(state: number): number {
  state = (state + 0x9e3779b9) >>> 0;
  let u = state;
  u = Math.imul(u ^ (u >>> 16), 0x21f0aaad);
  u = Math.imul(u ^ (u >>> 15), 0x735a2d97);
  return (u ^ (u >>> 15)) >>> 0;
}

/** A level presents three distinct uncapped choices, or fewer when almost exhausted. */
export function upgradeOffer(seed: number, level: number, build: Build): UpgradeOffer | null {
  if (!Number.isFinite(seed) || !Number.isSafeInteger(level) || level < 1) return null;
  let state = ((seed >>> 0) ^ Math.imul(level, 0x85ebca6b)) >>> 0;
  const eligible = IDS.filter(id => count(build, id) < UPGRADES[id].cap);
  if (!eligible.length) return null;
  for (let i = eligible.length - 1; i > 0; i--) {
    state = nextRandom(state);
    const j = state % (i + 1);
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }
  return { level, choices: eligible.slice(0, 3) };
}

/** Return a new build for a valid choice; never mutate the original or exceed caps. */
export function applyUpgrade(build: Build, id: UpgradeId): Build {
  if (!isUpgradeId(id) || count(build, id) >= UPGRADES[id].cap) return build;
  return { ...build, [id]: count(build, id) + 1 };
}

export function buildStats(build: Build) {
  return {
    speedScale: 1 + .10 * count(build, "speed"),
    damageScale: 1 + .15 * count(build, "damage"),
    radiusScale: 1 + .08 * count(build, "radius"),
    cooldownScale: 1 - .08 * count(build, "cooldown"),
    echoDamageScale: 1 + .15 * count(build, "echo"),
    /** Cumulative earned healing, NOT a per-frame stat: apply only the difference once per choice. */
    healthHeal: 18 * count(build, "heal"),
    /** Incoming damage multiplier; lower means better protection. */
    shieldScale: 1 - .07 * count(build, "shield"),
  };
}
