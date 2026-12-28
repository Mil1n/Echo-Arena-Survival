/** Deterministic, gameplay-only echo modifiers. All scales are relative to the
 * legacy echo pulse; classic remains an exact multiplier of one. */
export type EchoStyle = 'classic' | 'guardian' | 'sniper' | 'reverse' | 'trap';
export type EchoPoint = { x: number; y: number };
export type EchoFrame = EchoPoint & { t: number; angle: number };
export type EchoAttack = EchoPoint & { t: number };
type StyleDefinition = Readonly<{
  title: string; description: string; color: number;
  radiusScale: number; damageScale: number; shieldScale: number; trapDelay: number;
}>;

export const ECHO_STYLES: Readonly<Record<EchoStyle, StyleDefinition>> = Object.freeze({
  classic: Object.freeze({
    title: 'Классика', description: 'Исходная механика эхо без модификаторов.',
    color: 0x9185ff, radiusScale: 1, damageScale: 1, shieldScale: 1, trapDelay: 0,
  }),
  guardian: Object.freeze({
    title: 'Хранитель', description: 'Эхо немного слабее, но рядом с ним входящий урон снижается на 25%.',
    color: 0x62dfac, radiusScale: 0.9, damageScale: 0.75, shieldScale: 0.75, trapDelay: 0,
  }),
  sniper: Object.freeze({
    title: 'Снайпер', description: 'Меньше область импульса, выше урон в точке удара.',
    color: 0xffc66d, radiusScale: 0.66, damageScale: 1.75, shieldScale: 1, trapDelay: 0,
  }),
  reverse: Object.freeze({
    title: 'Реверс', description: 'Путь и импульсы эхо воспроизводятся в обратном порядке.',
    color: 0x63d9ff, radiusScale: 0.94, damageScale: 1.05, shieldScale: 1, trapDelay: 0,
  }),
  trap: Object.freeze({
    title: 'Ловушка', description: 'Ослабленный импульс повторяется один раз с задержкой.',
    color: 0xff80b5, radiusScale: 0.82, damageScale: 0.64, shieldScale: 1, trapDelay: 0.65,
  }),
});

const TAU = Math.PI * 2;
const SHIELD_RANGE = 94;
const SYNERGY_RANGE = 100;
export const ECHO_SYNERGY_RADIUS_SCALE = 1.12;

function boundedDuration(duration: number): number {
  return Number.isFinite(duration) && duration > 0 ? duration : 6;
}
function reverseTime(t: number, duration: number): number {
  return Math.max(0, Math.min(duration, duration - t));
}
function near(a: EchoPoint, b: EchoPoint, range: number): boolean {
  const dx = a.x - b.x, dy = a.y - b.y;
  return Number.isFinite(dx) && Number.isFinite(dy) && dx * dx + dy * dy <= range * range;
}
function angleNear(angle: number, reference: number): number {
  // Choose the equivalent heading nearest the last heading so interpolation
  // through the +/-pi discontinuity cannot rotate a full circle.
  const delta = angle - reference;
  return reference + (((delta + Math.PI) % TAU + TAU) % TAU - Math.PI);
}

/**
 * Recordings passed by the arena already contain chronological frames and
 * timestamps in [0,duration]. Non-reverse styles copy them exactly to avoid
 * changing legacy interpolation/attack timing. Reverse keeps stable tie order,
 * mirrors timestamps including 0 and duration, and turns facing by half a turn.
 */
export function prepareEcho(
  style: EchoStyle, frames: readonly EchoFrame[], attacks: readonly EchoAttack[], duration = 6,
): { frames: EchoFrame[]; attacks: EchoAttack[] } {
  if (style !== 'reverse') return {
    frames: frames.map(frame => ({ ...frame })),
    attacks: attacks.map(attack => ({ ...attack })),
  };
  duration = boundedDuration(duration);
  const reversedFrames = frames.map(frame => ({
    ...frame, t: reverseTime(frame.t, duration), angle: frame.angle + Math.PI,
  })).sort((a, b) => a.t - b.t);
  const reversedAttacks = attacks.map(attack => ({
    ...attack, t: reverseTime(attack.t, duration),
  })).sort((a, b) => a.t - b.t);
  if (reversedFrames.length) {
    // At most two endpoint copies. The reverse route starts/ends at the same
    // positions as the corresponding original endpoints.
    const first = reversedFrames[0];
    if (first.t > 0) reversedFrames.unshift({ ...first, t: 0 });
    for (let i = 1; i < reversedFrames.length; i++) {
      reversedFrames[i].angle = angleNear(reversedFrames[i].angle, reversedFrames[i - 1].angle);
    }
    const last = reversedFrames[reversedFrames.length - 1];
    if (last.t < duration) reversedFrames.push({ ...last, t: duration });
  }
  return { frames: reversedFrames, attacks: reversedAttacks };
}

/** Incoming damage multiplier. Multiple guardians never stack the protection. */
export function echoShield(style: EchoStyle, player: EchoPoint, echoPoints: readonly EchoPoint[]): number {
  return style === 'guardian' && echoPoints.some(point => near(player, point, SHIELD_RANGE))
    ? ECHO_STYLES.guardian.shieldScale : 1;
}

/** Pass OTHER active echoes, not the echo emitting the pulse. A nearby second
 * echo grants a single bounded radius bonus, regardless of how many overlap. */
export function echoSynergy(point: EchoPoint, others: readonly EchoPoint[]): number {
  return others.some(other => near(point, other, SYNERGY_RANGE)) ? ECHO_SYNERGY_RADIUS_SCALE : 1;
}

export function echoHit(style: EchoStyle, synergy: boolean): {
  radiusScale: number; damageScale: number; trapDelay: number;
} {
  const def = ECHO_STYLES[style] || ECHO_STYLES.classic;
  return {
    radiusScale: def.radiusScale * (style !== 'classic' && synergy ? ECHO_SYNERGY_RADIUS_SCALE : 1),
    damageScale: def.damageScale,
    trapDelay: def.trapDelay,
  };
}
