export type RunRecord = { day: string; score: number; won: boolean; survived: number; daily: boolean; seed?: number };
export type Progress = {
  best: number; dailyBest: number; dailyDay: string; attempts: number; unlocked: string[]; recent: RunRecord[];
};
export const dayKey = (date = new Date()) => date.toISOString().slice(0, 10);
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
const validSeed = (v:unknown): v is number => Number.isInteger(v) && Number(v)>0 && Number(v)<=0xffffffff;
export function encodeSeed(seed:number){if(!validSeed(seed))throw Error('Недопустимый seed');return 'ECHO/1:'+seed.toString(36).toUpperCase();}
export function decodeSeed(raw:string){if(typeof raw!=='string'||!/^ECHO\/1:[0-9A-Z]{1,7}$/i.test(raw))throw Error('Неверный код арены');const seed=parseInt(raw.slice(7),36);if(!validSeed(seed))throw Error('Seed вне диапазона');return seed;}
const day = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
export const emptyProgress = (): Progress => ({best:0,dailyBest:0,dailyDay:"",attempts:0,unlocked:[],recent:[]});
export function normalizeProgress(value: unknown, date = new Date()): Progress {
  if (!value || typeof value !== "object" || Array.isArray(value)) return emptyProgress();
  const raw = value as Partial<Progress>;
  const dailyDay = dayKey(date);
  const recent = Array.isArray(raw.recent) ? raw.recent.filter(entry => entry && day(entry.day) && typeof entry.score === "number" && Number.isFinite(entry.score) && typeof entry.won === "boolean" && typeof entry.daily === "boolean").slice(-8).map(entry => ({
    day:entry.day, score:number(entry.score), won:entry.won, survived:Math.min(60, number(entry.survived)), daily:entry.daily, ...(validSeed(entry.seed)?{seed:entry.seed}:{}),
  })) : [];
  return {best:number(raw.best), dailyBest:raw.dailyDay === dailyDay ? number(raw.dailyBest) : 0, dailyDay, attempts:number(raw.attempts),
    unlocked:Array.isArray(raw.unlocked)?[...new Set(raw.unlocked.filter(entry=>typeof entry === "string"))]:[], recent};
}
export function recordRun(previous: Progress, run: {score:number; won:boolean; survived:number}, daily: boolean, date = new Date(), seed?:number): Progress {
  const current=normalizeProgress(previous,date);
  const score=number(run.score), attempts=current.attempts+1;
  const unlocked=[...current.unlocked];
  if (!unlocked.includes("prism-trail")) unlocked.push("prism-trail");
  return {...current, best:Math.max(current.best,score), dailyBest:daily?Math.max(current.dailyBest,score):current.dailyBest, attempts, unlocked,
    recent:[...current.recent,{day:dayKey(date),score,won:run.won,survived:Math.min(60,number(run.survived)),daily,...(validSeed(seed)?{seed}:{})}].slice(-8)};
}
