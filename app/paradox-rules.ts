/** Deterministic gameplay configuration for the fictional 960×600 arena.
 * The original classic loop is preserved by the calling simulator.
 */
export type ModeId = "classic"|"roguelike"|"campaign"|"survival"|"puzzle"|"bossrush"|"hardcore"|"zen"|"daily";
export type ArenaId = "core"|"city"|"ice"|"volcano"|"space"|"void";
export type BossId = "collector"|"paradox"|"devourer"|"chronos";
export type RunConfig = { mode:ModeId; arena:ArenaId; seed:number; stage?:number };
type Info={title:string;description:string};
type ArenaInfo=Info & {background:number;grid:number;ring:number;border:number;friction:number;speedScale:number;hazardScale:number};
export const MODE_INFO:Record<ModeId,Info> = {
  classic:{title:"Классика",description:"Оригинальное испытание: продержись 60 секунд в Ядре."},
  roguelike:{title:"Рогалик",description:"90 секунд, нарастающий рой и выбор улучшений между этапами."},
  campaign:{title:"Кампания",description:"Пять последовательных арен с растущей сложностью и боссами."},
  survival:{title:"Выживание",description:"Бесконечный цикл с возрастающей, но ограниченной нагрузкой."},
  puzzle:{title:"Головоломка",description:"Без врагов: используй импульсы и эхо на плитах. Лимит 90 секунд."},
  bossrush:{title:"Битва с боссами",description:"Три разных босса по очереди. Победи всех за 120 секунд."},
  hardcore:{title:"Хардкор",description:"60 секунд: меньше здоровья, больше урона и давления."},
  zen:{title:"Дзен",description:"Свободное движение и эхо без врагов, опасностей и таймера."},
  daily:{title:"Ежедневный цикл",description:"Одна и та же арена и сид дня для равного локального испытания."},
};

export const ARENA_INFO:Record<ArenaId,ArenaInfo> = {
  core:{title:"Ядро",description:"Сбалансированная классическая арена.",background:0x070710,grid:0x111a2a,ring:0x1b3152,border:0x264361,friction:1,speedScale:1,hazardScale:1},
  city:{title:"Неоновый город",description:"Быстрое движение и две подвижные преграды.",background:0x101020,grid:0x39274d,ring:0x7d306d,border:0xb34b9b,friction:1.04,speedScale:1.12,hazardScale:1.06},
  ice:{title:"Ледяной архив",description:"Сохраняется инерция, скользящие повороты.",background:0x071c2a,grid:0x214959,ring:0x286980,border:0x5ca8ce,friction:0.35,speedScale:1.04,hazardScale:0.9},
  volcano:{title:"Вулканический разлом",description:"Замедленное движение и учащённые опасные зоны.",background:0x24100c,grid:0x522c23,ring:0x923b2a,border:0xeb7851,friction:1.14,speedScale:0.91,hazardScale:1.42},
  space:{title:"Орбитальная станция",description:"Низкое сопротивление, периодическое притяжение к центру.",background:0x080c22,grid:0x272b57,ring:0x544d9c,border:0x8e84f7,friction:0.63,speedScale:1.16,hazardScale:0.82},
  void:{title:"Пустота",description:"Быстрые циклы опасностей и постепенно сужающееся поле.",background:0x100816,grid:0x39213e,ring:0x6a2a7c,border:0xca5ded,friction:0.75,speedScale:0.96,hazardScale:1.24},
};

export type RunRules={
  mode:ModeId;arena:ArenaId;seed:number;stage:number;duration:number|null;
  initialHealth:number;damageScale:number;speedScale:number;spawnScale:number;hazardScale:number;
  enemyCap:number;echoCap:number;bosses:{at:number;id:BossId}[];killGoal:number;bossGoal:number;
  upgrades:boolean;noEnemies:boolean;puzzle:boolean;fixed:boolean;
};
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const finite=(value:unknown,fallback:number)=>typeof value==="number"&&Number.isFinite(value)?value:fallback;
const has=<T extends string>(obj:Record<T,unknown>,value:unknown):value is T=>typeof value==="string"&&Object.hasOwn(obj,value);
export const DEFAULT_SEED=314159265;
export const CAMPAIGN_ARENAS:readonly ArenaId[]=["core","city","ice","volcano","void"];

export function resolveRules(config:RunConfig):RunRules {
  const mode=has(MODE_INFO,config?.mode)?config.mode:"classic";
  let arena=has(ARENA_INFO,config?.arena)?config.arena:"core";
  const seed=typeof config?.seed==="number"&&Number.isSafeInteger(config.seed)&&config.seed>=0&&config.seed<=0xffffffff?config.seed:DEFAULT_SEED;
  const stage=mode==="campaign"?clamp(Math.trunc(finite(config?.stage,0)),0,4):0;
  if(mode==="campaign")arena=CAMPAIGN_ARENAS[stage];
  if(mode==="classic"||mode==="daily")arena="core";
  const base:RunRules={mode,arena,seed,stage,duration:60,initialHealth:100,damageScale:1,speedScale:1,spawnScale:1,hazardScale:1,
    enemyCap:45,echoCap:10,bosses:[{at:47,id:"collector"}],killGoal:0,bossGoal:0,upgrades:false,noEnemies:false,puzzle:false,fixed:mode==="classic"||mode==="daily"||mode==="campaign"};
  switch(mode){
    case "roguelike": Object.assign(base,{duration:90,spawnScale:1.12,enemyCap:55,echoCap:6,
      bosses:[{at:39,id:"collector"},{at:68,id:"paradox"}],upgrades:true});break;
    case "campaign": {
      const ids:BossId[]=["collector","chronos","paradox","devourer","paradox"];
      const durations=[45,50,55,60,65], times=[27,30,34,38,42];
      Object.assign(base,{duration:durations[stage],bosses:[{at:times[stage],id:ids[stage]}],
        damageScale:0.82+0.12*stage,speedScale:0.9+0.08*stage,spawnScale:0.8+0.13*stage,
        hazardScale:0.85+0.1*stage,enemyCap:28+stage*5,echoCap:Math.min(6,4+stage),bossGoal:0});
      // Stage victory is surviving the full cycle; bosses are challenging threats, not forced DPS checks.
      break;
    }
    case "survival": Object.assign(base,{duration:null,spawnScale:1.13,enemyCap:64,echoCap:6,
      bosses:[{at:47,id:"collector"},{at:95,id:"chronos"},{at:155,id:"devourer"},{at:230,id:"paradox"}]});break;
    case "puzzle": Object.assign(base,{duration:90,damageScale:0,spawnScale:0,hazardScale:0,enemyCap:0,echoCap:6,bosses:[],noEnemies:true,puzzle:true});break;
    case "bossrush": Object.assign(base,{duration:120,damageScale:0.9,speedScale:0.92,spawnScale:0,hazardScale:0.35,enemyCap:3,echoCap:6,
      bosses:[{at:4,id:"collector"},{at:30,id:"devourer"},{at:58,id:"paradox"}],bossGoal:3});break;
    case "hardcore": Object.assign(base,{initialHealth:65,damageScale:1.45,speedScale:1.18,spawnScale:1.38,hazardScale:1.28,enemyCap:55,echoCap:4,
      bosses:[{at:35,id:"chronos"}]});break;
    case "zen": Object.assign(base,{duration:null,damageScale:0,spawnScale:0,hazardScale:0,enemyCap:0,echoCap:4,bosses:[],noEnemies:true});break;
  }
  // Arena hazard scale applies only to ambient hazards, and never enables a disabled source.
  base.hazardScale *= ARENA_INFO[arena].hazardScale;
  return base;
}

// Continuous, bounded pressure. Classic/daily use the original elapsed/60 curve.
export function difficultyAt(elapsed:number,rules:RunRules):number {
  const seconds=Math.max(0,finite(elapsed,0));
  switch(rules.mode){
    case "survival": return Math.min(3,seconds/60);
    case "roguelike": return Math.min(1.7,seconds/60);
    case "campaign": return Math.min(1.7,seconds/Math.max(1,rules.duration??60)+rules.stage*0.12);
    case "bossrush": return Math.min(1.5,seconds/80);
    case "hardcore": return Math.min(1.5,0.3+seconds/60);
    case "zen": case "puzzle": return 0;
    default: return Math.min(1,seconds/60);
  }
}
type BossInfo={name:string;color:number;hp:number;speed:number};
export const bossInfo:Record<BossId,BossInfo>={
  collector:{name:"Сборщик эха",color:0xffd35a,hp:42,speed:42},
  paradox:{name:"Парадокс",color:0xb56dff,hp:45,speed:44},
  devourer:{name:"Поглотитель эха",color:0xff758c,hp:38,speed:48},
  chronos:{name:"Хронос",color:0x5dd8f2,hp:36,speed:55},
};
export type BossContext={x:number;y:number;playerX:number;playerY:number;vx:number;vy:number;elapsed:number;attackIndex:number};
type Hazard={x:number;y:number;radius:number;warmup:number};
type Shot={angle:number;speed:number};
export type BossAction={hazards:Hazard[];shots:Shot[];next:number;drainEcho?:boolean};
/** Game-only visual patterns, entirely deterministic. Each attack is telegraphed with >=.95s warning.
 * 'next' is the delay in seconds until the next pattern, not an absolute timestamp.
 */
export function bossActions(id:BossId,context:BossContext):BossAction{
  const x=clamp(finite(context.x,480),0,960),y=clamp(finite(context.y,300),0,600);
  const px=clamp(finite(context.playerX,480),0,960),py=clamp(finite(context.playerY,300),0,600);
  const vx=clamp(finite(context.vx,0),-500,500),vy=clamp(finite(context.vy,0),-500,500);
  const index=Math.max(0,Math.trunc(finite(context.attackIndex,0)))%24;
  const age=clamp(finite(context.elapsed,0),0,180);
  const angle=Math.atan2(py-y,px-x);
  const hazards:Hazard[]=[],shots:Shot[]=[];
  const h=(hx:number,hy:number,radius:number,warmup:number)=>hazards.push({x:clamp(hx,radius+12,960-radius-12),y:clamp(hy,radius+12,600-radius-12),radius,warmup});
  const fan=(count:number,gap:number,speed:number,base=angle)=>{for(let i=0;i<count;i++)shots.push({angle:base+(i-(count-1)/2)*gap,speed});};
  let next:number,drainEcho=false;
  switch(id){
    case "paradox":
      // Alternating wave shapes: a broad rotating ring, then paired mirrored circles.
      if(index%2===0){fan(8,Math.PI/4,132,index*Math.PI/12);h(px,py,55,1.15);}
      else{h(px-115,py,51,1.25);h(px+115,py,51,1.25);fan(3,0.45,155);}
      next=2.65;break;
    case "devourer":
      // Every fourth echo-consuming pulse is announced by the caller; never drains all echoes.
      drainEcho=index%4===3;
      h(x,y,78,1.35);h(px,py,49,1.1);fan(4,0.26,140);
      next=2.9;break;
    case "chronos":
      // A sequence of staggered rhythm circles at alternating axes.
      if(index%2===0){h(px-92,py,45,1.0);h(px,py,48,1.35);h(px+92,py,45,1.7);}
      else{h(px,py-92,45,1.0);h(px,py,48,1.35);h(px,py+92,45,1.7);}
      fan(3,.3,145);next=2.55;break;
    default:
      h(px+vx*.25,py+vy*.25,62,1.05);
      fan(5,.18,Math.min(190,152+age*.25));
      next=Math.max(1.95,2.65-age*.006);break;
  }
  return {hazards,shots,next,...(drainEcho?{drainEcho:true}:{})};
}
