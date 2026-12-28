export type ReplayFrame = { t: number; x: number; y: number; pulse?: boolean };
export type ReplayData = { version: 1; width: 960; height: 600; frames: ReplayFrame[] };
export const REPLAY_SECONDS = 90;
export const REPLAY_MAX_FRAMES = 1200;
const MIN_INTERVAL = 0.1;
const MAX_TIME = 24 * 60 * 60;

function validFrame(raw: unknown): raw is ReplayFrame {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const f = raw as ReplayFrame;
  return Number.isFinite(f.t) && f.t >= 0 && f.t <= MAX_TIME
    && Number.isFinite(f.x) && f.x >= 0 && f.x <= 960
    && Number.isFinite(f.y) && f.y >= 0 && f.y <= 600
    && (f.pulse === undefined || typeof f.pulse === "boolean");
}
function copyFrame(f: ReplayFrame): ReplayFrame {
  return f.pulse ? { t: f.t, x: f.x, y: f.y, pulse: true } : { t: f.t, x: f.x, y: f.y };
}
function pack(frames: ReplayFrame[]): ReplayData {
  return { version: 1, width: 960, height: 600, frames };
}
export function normalizeReplay(raw: unknown): ReplayData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = raw as ReplayData;
  if (data.version !== 1 || data.width !== 960 || data.height !== 600 || !Array.isArray(data.frames)
      || data.frames.length < 1 || data.frames.length > REPLAY_MAX_FRAMES) return null;
  let previous = -1;
  for (const f of data.frames) {
    if (!validFrame(f) || f.t <= previous) return null;
    previous = f.t;
  }
  if (data.frames.at(-1)!.t - data.frames[0].t > REPLAY_SECONDS + 1e-6) return null;
  return pack(data.frames.map(copyFrame));
}

export function createRouteRecorder() {
  const frames: ReplayFrame[] = []; let latest: ReplayFrame | null = null;
  function trim(reference: number) {
    while (frames.length && (frames[0].t < reference - REPLAY_SECONDS || frames.length > REPLAY_MAX_FRAMES)) frames.shift();
  }
  function sample(t: number, x: number, y: number, pulse = false): boolean {
    const next = { t, x, y, pulse };
    if (!validFrame(next) || (latest && t < latest.t)) return false;
    if (latest?.t === t) {
      // Preserve a pulse that happened at this exact game time, even if a
      // movement/final sample arrives immediately afterwards.
      if (latest.pulse && !next.pulse) return true;
      next.pulse = next.pulse || !!latest.pulse;
      latest = copyFrame(next);
      if (frames.at(-1)?.t === t) frames[frames.length - 1] = latest;
      else if (latest.pulse) frames.push(latest);
    } else {
      latest = copyFrame(next);
      if (!frames.length || next.pulse || t - frames.at(-1)!.t + 1e-9 >= MIN_INTERVAL) frames.push(latest);
    }
    trim(t);
    return true;
  }
  function finish(): ReplayData {
    if (latest && frames.at(-1)?.t !== latest.t) frames.push(latest);
    if (latest) trim(latest.t);
    return pack(frames.map(copyFrame));
  }
  return { sample, finish };
}

/** Linear approximation only between the actual recorded points. */
export function sampleRoute(replay: ReplayData, t: number): ReplayFrame | null {
  const frames = replay.frames;
  if (!frames.length || !Number.isFinite(t)) return null;
  if (t <= frames[0].t) return copyFrame(frames[0]);
  if (t >= frames.at(-1)!.t) return copyFrame(frames.at(-1)!);
  let lo=0, hi=frames.length-1;
  while (lo+1<hi) {
    const mid=(lo+hi)>>1;
    if (frames[mid].t<=t) lo=mid; else hi=mid;
  }
  const a=frames[lo], b=frames[hi];
  if (a.t===t) return copyFrame(a);
  if (b.t===t) return copyFrame(b);
  const fraction=(t-a.t)/(b.t-a.t);
  return {t,x:a.x+(b.x-a.x)*fraction,y:a.y+(b.y-a.y)*fraction};
}

export function routeStats(replay: ReplayData) {
  const frames=replay.frames, start=frames[0]?.t??0, end=frames.at(-1)?.t??0;
  let distance=0, pulses=0;
  for(let i=0;i<frames.length;i++){
    if(frames[i].pulse)pulses++;
    if(i>0)distance+=Math.hypot(frames[i].x-frames[i-1].x,frames[i].y-frames[i-1].y);
  }
  return {start,end,seconds:end-start,distance,pulses,points:frames.length,partial:start>0.001};
}

/** Approximate dwell time on a 12×8 map, distributing recorded segment time
 * over interpolated points. Does not invent heat outside the recorded interval. */
export function routeHeatmap(replay: ReplayData) {
  const cols=12, rows=8, bins=new Float64Array(cols*rows);
  for(let i=1;i<replay.frames.length;i++){
    const a=replay.frames[i-1], b=replay.frames[i], dt=b.t-a.t;
    const steps=Math.max(1,Math.min(64,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/20)));
    for(let n=0;n<steps;n++){
      const p=(n+0.5)/steps, x=a.x+(b.x-a.x)*p, y=a.y+(b.y-a.y)*p;
      const col=Math.min(cols-1,Math.floor(x/replay.width*cols));
      const row=Math.min(rows-1,Math.floor(y/replay.height*rows));
      bins[row*cols+col]+=dt/steps;
    }
  }
  return {cols,rows,seconds:Array.from(bins),maxSeconds:Math.max(0,...bins)};
}
