// Paradox progression is isolated from the classic progress key. Cosmetic rewards never modify rules or power.
export const PARADOX_PROGRESS_KEY='echo-arena-paradox-v1';
export const PARADOX_MODES=['classic','daily','roguelike','campaign','survival','puzzle','bossrush','hardcore','zen'] as const;
export const PARADOX_ARENAS=['core','city','ice','volcano','space','void'] as const;
export type ParadoxMode=typeof PARADOX_MODES[number];
export type ParadoxArena=typeof PARADOX_ARENAS[number];
export type ParadoxRunInput={mode:string;arena:string;stage?:number;score:number;survived:number;won:boolean;enemies:number;echoes:number;maxCombo:number;bossKills?:number;echoKills?:number};
export type ParadoxRunRecord=Omit<ParadoxRunInput,'mode'|'arena'|'bossKills'|'echoKills'>&{mode:ParadoxMode;arena:ParadoxArena;day:string;bossKills:number;echoKills:number};
export type ParadoxProgress={
  version:1;attempts:number;wins:number;xp:number;totalScore:number;totalEnemies:number;totalEchoes:number;bossKills:number;echoKills:number;bestCombo:number;
  unlockedStage:number;completedStages:number[];bestByMode:Partial<Record<ParadoxMode,number>>;stageBest:Partial<Record<number,number>>;
  dailyDay:string;dailyBest:number;puzzleWon:boolean;unlocked:string[];achievements:string[];recent:ParadoxRunRecord[];
};
export const MAX_RECENT=20;
const MAX_TOTAL=1_000_000_000,MAX_XP=10_000_000,MAX_RUN_COUNT=1_000_000;
export const COSMETICS=Object.freeze([
  {id:'default',title:'Кристалл',color:'#80f7ff',xp:0},
  {id:'prism',title:'Призма',color:'#c084fc',xp:50},
  {id:'emerald',title:'Изумруд',color:'#34d399',xp:150},
  {id:'solar',title:'Солнечный след',color:'#fbbf24',xp:350},
  {id:'void',title:'След пустоты',color:'#f472b6',xp:700},
]);
export const ACHIEVEMENTS=Object.freeze([
  {id:'first-run',title:'Первый шаг',description:'Завершить одну боевую попытку.'},
  {id:'first-win',title:'Победитель',description:'Одна победа в боевом режиме.'},
  {id:'ten-runs',title:'Постоянство',description:'Десять боевых попыток.'},
  {id:'echo-25',title:'Хранитель эха',description:'25 эхо за боевые попытки.'},
  {id:'combo-10',title:'Комбо ×10',description:'Комбо 10 или выше.'},
  {id:'boss-1',title:'Против босса',description:'Победить одного босса.'},
  {id:'echo-kills-25',title:'Сила эха',description:'25 устранений с помощью эха.'},
  {id:'puzzle-solved',title:'Головоломка',description:'Впервые решить головоломку.'},
  {id:'campaign-complete',title:'Парадокс преодолён',description:'Победить на всех пяти этапах кампании.'},
]);
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const numeric=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const bounded=(value:unknown,max=MAX_TOTAL)=>numeric(value)?Math.min(max,Math.round(value)):0;
const add=(a:number,b:number,max=MAX_TOTAL)=>Math.min(max,a+b);
const stageValid=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=4;
const validDay=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export const paradoxDay=(date=new Date())=>Number.isFinite(date.getTime())?date.toISOString().slice(0,10):new Date().toISOString().slice(0,10);
const modeValid=(value:unknown):value is ParadoxMode=>typeof value==='string'&&(PARADOX_MODES as readonly string[]).includes(value);
const arenaValid=(value:unknown):value is ParadoxArena=>typeof value==='string'&&(PARADOX_ARENAS as readonly string[]).includes(value);
const combatMode=(mode:ParadoxMode)=>mode!=='zen'&&mode!=='puzzle';
export const trailColor=(id:string)=>COSMETICS.find(item=>item.id===id)?.color??COSMETICS[0].color;
export function isTrailUnlocked(progress:ParadoxProgress,id:string){return COSMETICS.some(trail=>trail.id===id&&progress.xp>=trail.xp);}
function derive(progress:ParadoxProgress):ParadoxProgress{
  const flags:Record<string,boolean>={'first-run':progress.attempts>=1,'first-win':progress.wins>=1,'ten-runs':progress.attempts>=10,'echo-25':progress.totalEchoes>=25,'combo-10':progress.bestCombo>=10,'boss-1':progress.bossKills>=1,'echo-kills-25':progress.echoKills>=25,'puzzle-solved':progress.puzzleWon,'campaign-complete':progress.completedStages.length===5};
  return {...progress,unlocked:COSMETICS.filter(item=>progress.xp>=item.xp).map(item=>item.id),achievements:ACHIEVEMENTS.filter(item=>flags[item.id]).map(item=>item.id)};
}
export function emptyParadoxProgress(date=new Date()):ParadoxProgress{
  return {version:1,attempts:0,wins:0,xp:0,totalScore:0,totalEnemies:0,totalEchoes:0,bossKills:0,echoKills:0,bestCombo:0,unlockedStage:0,completedStages:[],bestByMode:{},stageBest:{},dailyDay:paradoxDay(date),dailyBest:0,puzzleWon:false,unlocked:['default'],achievements:[],recent:[]};
}
function sanitizeRun(value:unknown,day:string):ParadoxRunRecord|null{
  if(!object(value)||!modeValid(value.mode)||!arenaValid(value.arena)||typeof value.won!=='boolean'||!validDay(day))return null;
  const fields=['score','survived','enemies','echoes','maxCombo'] as const;
  if(fields.some(key=>!numeric(value[key]))||(['bossKills','echoKills'] as const).some(key=>value[key]!==undefined&&!numeric(value[key])))return null;
  if(value.stage!==undefined&&!stageValid(value.stage))return null;
  const run:ParadoxRunRecord={mode:value.mode,arena:value.arena,day,score:bounded(value.score),survived:bounded(value.survived,86400),won:value.won,enemies:bounded(value.enemies,MAX_RUN_COUNT),echoes:bounded(value.echoes,MAX_RUN_COUNT),maxCombo:bounded(value.maxCombo,MAX_RUN_COUNT),bossKills:bounded(value.bossKills,MAX_RUN_COUNT),echoKills:bounded(value.echoKills,MAX_RUN_COUNT)};
  if(value.mode==='campaign'&&stageValid(value.stage))run.stage=value.stage;
  return run;
}
export function normalizeParadoxProgress(raw:unknown,date=new Date()):ParadoxProgress{
  const base=emptyParadoxProgress(date);
  // There is no implicit migration from the old classic key or unknown schemas.
  if(!object(raw)||raw.version!==1)return base;
  const completedSet=new Set(Array.isArray(raw.completedStages)?raw.completedStages.slice(0,32).filter(stageValid):[]),completedStages:number[]=[];
  for(let stage=0;stage<=4&&completedSet.has(stage);stage++)completedStages.push(stage);
  const unlockedStage=Math.min(4,completedStages.length);
  const bestByMode:ParadoxProgress['bestByMode']={};if(object(raw.bestByMode))for(const mode of PARADOX_MODES)if(combatMode(mode)&&Object.hasOwn(raw.bestByMode,mode)&&numeric(raw.bestByMode[mode]))bestByMode[mode]=bounded(raw.bestByMode[mode]);
  const stageBest:ParadoxProgress['stageBest']={};if(object(raw.stageBest))for(let stage=0;stage<=unlockedStage;stage++)if(Object.hasOwn(raw.stageBest,String(stage))&&numeric(raw.stageBest[String(stage)]))stageBest[stage]=bounded(raw.stageBest[String(stage)]);
  const recent:ParadoxRunRecord[]=[];if(Array.isArray(raw.recent))for(const item of raw.recent.slice(-MAX_RECENT)){if(!object(item)||!validDay(item.day))continue;const run=sanitizeRun(item,item.day);if(run&&run.mode!=='zen')recent.push(run);}
  const attempts=bounded(raw.attempts);
  return derive({...base,attempts,wins:Math.min(attempts,bounded(raw.wins)),xp:bounded(raw.xp,MAX_XP),totalScore:bounded(raw.totalScore),totalEnemies:bounded(raw.totalEnemies),totalEchoes:bounded(raw.totalEchoes),bossKills:bounded(raw.bossKills),echoKills:bounded(raw.echoKills),bestCombo:bounded(raw.bestCombo,MAX_RUN_COUNT),completedStages,unlockedStage,bestByMode,stageBest,dailyBest:raw.dailyDay===base.dailyDay?bounded(raw.dailyBest):0,puzzleWon:raw.puzzleWon===true,recent});
}
export function runCosmeticXp(record:ParadoxRunRecord):number{
  if(!combatMode(record.mode))return 0;
  // Identical formula for daily/classic and other combat modes. No bonus affects gameplay.
  return Math.min(120,Math.floor(record.score/500)+Math.floor(record.survived/10)+Math.min(20,record.enemies)+Math.min(8,record.echoes)+Math.min(20,record.bossKills*5)+(record.won?20:0));
}
export function recordParadoxRun(progress:ParadoxProgress,record:ParadoxRunInput,date=new Date()):ParadoxProgress{
  const current=normalizeParadoxProgress(progress,date),run=sanitizeRun(record,paradoxDay(date));
  if(!run||run.mode==='zen')return current;
  if(run.mode==='puzzle'){
    const firstWin=run.won&&!current.puzzleWon;
    return derive({...current,puzzleWon:current.puzzleWon||run.won,xp:add(current.xp,firstWin?40:0,MAX_XP),recent:[...current.recent,run].slice(-MAX_RECENT)});
  }
  if(run.mode==='campaign'&&run.stage!==undefined&&run.stage>current.unlockedStage)return current;
  const completedStages=[...current.completedStages],stageBest={...current.stageBest};
  if(run.mode==='campaign'&&run.stage!==undefined){
    stageBest[run.stage]=Math.max(stageBest[run.stage]??0,run.score);
    if(run.won&&run.stage===completedStages.length)completedStages.push(run.stage);
  }
  return derive({...current,attempts:add(current.attempts,1),wins:add(current.wins,run.won?1:0),xp:add(current.xp,runCosmeticXp(run),MAX_XP),totalScore:add(current.totalScore,run.score),totalEnemies:add(current.totalEnemies,run.enemies),totalEchoes:add(current.totalEchoes,run.echoes),bossKills:add(current.bossKills,run.bossKills),echoKills:add(current.echoKills,run.echoKills),bestCombo:Math.max(current.bestCombo,run.maxCombo),unlockedStage:Math.min(4,completedStages.length),completedStages,bestByMode:{...current.bestByMode,[run.mode]:Math.max(current.bestByMode[run.mode]??0,run.score)},stageBest,dailyBest:run.mode==='daily'?Math.max(current.dailyBest,run.score):current.dailyBest,recent:[...current.recent,run].slice(-MAX_RECENT)});
}
