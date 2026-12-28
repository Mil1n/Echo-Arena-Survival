import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyParadoxProgress,normalizeParadoxProgress,recordParadoxRun,runCosmeticXp,trailColor,isTrailUnlocked,MAX_RECENT,COSMETICS,PARADOX_PROGRESS_KEY} from '../app/paradox-progress.ts';
const date=new Date('2026-12-28T12:00:00Z');
const run=(extra={})=>({mode:'roguelike',arena:'core',score:2000,survived:60,won:false,enemies:15,echoes:5,maxCombo:4,bossKills:0,echoKills:2,...extra});
test('new key isolated; old progress and malformed schema cannot implicitly migrate or grant unlocks',()=>{
 assert.equal(PARADOX_PROGRESS_KEY,'echo-arena-paradox-v1');assert.notEqual(PARADOX_PROGRESS_KEY,'echo-arena-progress-v1');const legacy={best:99999,attempts:5,unlocked:['prism-trail'],dailyBest:10};const before=structuredClone(legacy);assert.deepEqual(normalizeParadoxProgress(legacy,date),emptyParadoxProgress(date));assert.deepEqual(legacy,before);
 const normalized=normalizeParadoxProgress({version:1,attempts:-5,wins:99,xp:NaN,bestByMode:{daily:1,evil:999,zen:999,puzzle:999},completedStages:[4,0,2,0],unlockedStage:4,unlocked:['void'],achievements:['fake'],recent:[null,{mode:'invalid',day:'2026-12-28'}]},date);
 assert.equal(normalized.attempts,0);assert.equal(normalized.wins,0);assert.equal(normalized.xp,0);assert.deepEqual(normalized.bestByMode,{daily:1});assert.deepEqual(normalized.completedStages,[0]);assert.equal(normalized.unlockedStage,1);assert.deepEqual(normalized.unlocked,['default']);assert.deepEqual(normalized.recent,[]);
});
test('campaign unlocks contiguous stages only after wins; locked stage rejected and stage records independent',()=>{
 let p=emptyParadoxProgress(date);p=recordParadoxRun(p,run({mode:'campaign',stage:4,won:true}),date);assert.equal(p.attempts,0);assert.equal(p.unlockedStage,0);
 p=recordParadoxRun(p,run({mode:'campaign',stage:0,won:false}),date);assert.equal(p.unlockedStage,0);assert.equal(p.stageBest[0],2000);
 for(let stage=0;stage<5;stage++){p=recordParadoxRun(p,run({mode:'campaign',arena:'city',stage,won:true,score:3000+stage}),date);assert.equal(p.unlockedStage,Math.min(4,stage+1));assert.equal(p.completedStages.length,stage+1);}
 assert.equal(p.stageBest[4],3004);assert.equal(p.bestByMode.campaign,3004);assert.ok(p.achievements.includes('campaign-complete'));p=recordParadoxRun(p,run({mode:'campaign',stage:0,won:true}),date);assert.equal(p.completedStages.length,5);
});
test('daily records UTC reset, no extra reward advantage; progress and cosmetic fields do not affect scoring',()=>{
 const initial=emptyParadoxProgress(date);const normal=recordParadoxRun(initial,run({mode:'classic'}),date),daily=recordParadoxRun(initial,run({mode:'daily'}),date);assert.equal(normal.xp,daily.xp);assert.equal(normal.bestByMode.classic,2000);assert.equal(daily.bestByMode.daily,2000);assert.equal(normal.dailyBest,0);assert.equal(daily.dailyBest,2000);assert.equal(runCosmeticXp(normal.recent[0]),runCosmeticXp(daily.recent[0]));
 const nextDate=new Date('2026-12-29T00:00:00Z');const later=normalizeParadoxProgress(daily,nextDate);assert.equal(later.dailyBest,0);assert.equal(later.bestByMode.daily,2000);assert.equal(later.xp,daily.xp);assert.equal(later.dailyDay,'2026-12-29');assert.equal(trailColor('missing'),COSMETICS[0].color);assert.equal(isTrailUnlocked(initial,'void'),false);
});
test('zen no progression; puzzle milestone XP awarded once, no repeated score/stat farming',()=>{
 const initial=emptyParadoxProgress(date);assert.deepEqual(recordParadoxRun(initial,run({mode:'zen',score:99999999,won:true}),date),initial);let p=recordParadoxRun(initial,run({mode:'puzzle',won:false,score:99999999}),date);assert.equal(p.xp,0);assert.equal(p.attempts,0);assert.equal(p.totalScore,0);assert.equal(p.recent.length,1);
 p=recordParadoxRun(p,run({mode:'puzzle',won:true}),date);assert.equal(p.xp,40);assert.ok(p.puzzleWon);assert.ok(p.achievements.includes('puzzle-solved'));for(let i=0;i<30;i++)p=recordParadoxRun(p,run({mode:'puzzle',won:true,score:99999999}),date);assert.equal(p.xp,40);assert.equal(p.totalScore,0);assert.equal(p.attempts,0);assert.equal(p.bestByMode.puzzle,undefined);assert.equal(p.recent.length,MAX_RECENT);
});
test('malformed records do not count, huge finite stats bounded, zero-score terminal run retained, recent and rewards bounded',()=>{
 const initial=emptyParadoxProgress(date);for(const malformed of [run({mode:'unknown'}),run({arena:'unknown'}),run({score:NaN}),run({survived:-1}),run({won:'yes'}),run({stage:5}),run({bossKills:-1})])assert.deepEqual(recordParadoxRun(initial,malformed,date),initial);
 let p=recordParadoxRun(initial,run({score:0,survived:0,enemies:0,echoes:0,maxCombo:0,echoKills:0}),date);assert.equal(p.attempts,1);assert.equal(p.recent[0].score,0);assert.equal(p.xp,0);
 for(let i=0;i<MAX_RECENT+10;i++)p=recordParadoxRun(p,run({score:1e300,enemies:1e300,echoes:1e300,maxCombo:1e300,bossKills:1e300,echoKills:1e300,survived:1e300,won:true}),date);
 assert.equal(p.recent.length,MAX_RECENT);assert.equal(p.totalScore,1e9);assert.ok(p.totalEnemies<=1e9);assert.equal(p.bestCombo,1e6);assert.ok(p.xp<=120*(MAX_RECENT+10));assert.deepEqual(p.unlocked,COSMETICS.map(item=>item.id));assert.ok(p.achievements.includes('boss-1'));assert.equal(initial.attempts,0);
});
