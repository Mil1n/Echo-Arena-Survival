import test from 'node:test';
import assert from 'node:assert/strict';
import {MODE_INFO,ARENA_INFO,CAMPAIGN_ARENAS,DEFAULT_SEED,resolveRules,difficultyAt,bossInfo,bossActions} from '../app/paradox-rules.ts';
const rules=(mode,arena='core',stage=0,seed=123)=>resolveRules({mode,arena,stage,seed});

test('legacy classic and daily use exactly 60s, 47s collector and ten echoes',()=>{
 for(const mode of ['classic','daily']){
  const r=rules(mode,'void',4,0);
  assert.equal(r.arena,'core');
  assert.equal(r.stage,0);assert.equal(r.seed,0);
  assert.equal(r.duration,60);assert.equal(r.echoCap,10);
  assert.equal(r.initialHealth,100);assert.equal(r.damageScale,1);
  assert.deepEqual(r.bosses,[{at:47,id:'collector'}]);assert.equal(r.fixed,true);
  for(const time of [0,6,30,47,60])assert.equal(difficultyAt(time,r),time/60);
 }
});
test('all modes have meaningful distinct bounded rules',()=>{
 assert.equal(Object.keys(MODE_INFO).length,9);
 assert.equal(Object.keys(ARENA_INFO).length,6);
 for(const mode of Object.keys(MODE_INFO)){
  const r=rules(mode);
  assert.ok(r.duration===null||r.duration>0&&r.duration<=120);
  assert.ok(Number.isInteger(r.enemyCap)&&r.enemyCap>=0&&r.enemyCap<=64);
  assert.ok(r.echoCap>=4&&r.echoCap<=(mode==='daily'||mode==='classic'?10:6));
  assert.ok(r.bosses.every((b,i)=>b.at>=0&&(!i||b.at>r.bosses[i-1].at)&&(!r.duration||b.at<r.duration)&&bossInfo[b.id]));
  for(const elapsed of [-100,0,10,1e15,Infinity,NaN])assert.ok(difficultyAt(elapsed,r)>=0&&difficultyAt(elapsed,r)<=3);
 }
 assert.equal(rules('roguelike').upgrades,true);
 assert.equal(rules('survival').duration,null);
 assert.equal(rules('puzzle').puzzle,true);
 assert.equal(rules('puzzle').noEnemies,true);
 assert.equal(rules('zen').duration,null);assert.equal(rules('zen').noEnemies,true);assert.equal(rules('zen','volcano').hazardScale,0);
 assert.equal(rules('bossrush').bossGoal,3);assert.equal(rules('bossrush').spawnScale,0);
 assert.equal(new Set(rules('bossrush').bosses.map(b=>b.id)).size,3);
 assert.ok(rules('hardcore').initialHealth<rules('classic').initialHealth);
 assert.ok(rules('hardcore').damageScale>rules('classic').damageScale);
 assert.ok(difficultyAt(180,rules('survival'))>difficultyAt(60,rules('survival')));
});
test('campaign stages fix biome and monotonically increase difficulty',()=>{
 let previous=null;
 for(let stage=0;stage<5;stage++){
  const r=rules('campaign','space',stage);
  assert.equal(r.arena,CAMPAIGN_ARENAS[stage]);assert.equal(r.stage,stage);
  if(previous){
   assert.ok(r.duration>previous.duration&&r.damageScale>previous.damageScale&&r.speedScale>previous.speedScale&&r.spawnScale>previous.spawnScale);
   assert.ok(difficultyAt(20,r)>=difficultyAt(20,previous));
  }
  previous=r;
 }
 assert.equal(rules('campaign','space',100).stage,4);
 assert.equal(rules('campaign','space',-5).stage,0);
});
test('arena palettes differ and invalid input normalizes deterministically',()=>{
 assert.equal(new Set(Object.values(ARENA_INFO).map(a=>a.background)).size,6);
 assert.ok(ARENA_INFO.ice.friction<ARENA_INFO.core.friction);
 assert.ok(rules('roguelike','volcano').hazardScale>rules('roguelike','core').hazardScale);
 assert.deepEqual(resolveRules(null),rules('classic','core',0,DEFAULT_SEED));
 assert.equal(resolveRules({mode:'__proto__',arena:'x',seed:Infinity}).mode,'classic');
 assert.equal(rules('survival','__proto__',0,-1).arena,'core');
 assert.equal(rules('classic','core',0,-1).seed,DEFAULT_SEED);
 assert.equal(rules('classic','core',0,4294967295).seed,4294967295);
 assert.equal(rules('classic','core',0,4294967296).seed,DEFAULT_SEED);
});
test('every boss has finite, bounded, deterministic telegraphed game patterns',()=>{
 for(const id of Object.keys(bossInfo)){
  assert.ok(bossInfo[id].hp>0&&bossInfo[id].speed>0);
  for(const attackIndex of [0,1,2,3,7,23,1e9]){
   for(const playerX of [0,480,960]){
    const context={x:480,y:300,playerX,playerY:0,vx:1000,vy:-1000,elapsed:100000,attackIndex};
    const a=bossActions(id,context);
    assert.deepEqual(a,bossActions(id,context));
    assert.ok(a.hazards.length>=1&&a.hazards.length<=3);
    assert.ok(a.shots.length>0&&a.shots.length<=8);
    assert.ok(a.next>=1.95&&a.next<=3);
    for(const h of a.hazards){
     assert.ok(h.x-h.radius>=0&&h.x+h.radius<=960&&h.y-h.radius>=0&&h.y+h.radius<=600);
     assert.ok(h.warmup>=.95&&h.warmup<=2);
    }
    for(const s of a.shots)assert.ok(Number.isFinite(s.angle)&&s.speed>0&&s.speed<=190);
   }
  }
 }
 const context={x:400,y:300,playerX:700,playerY:450,vx:10,vy:0,elapsed:1,attackIndex:0};
 assert.notDeepEqual(bossActions('paradox',context),bossActions('paradox',{...context,attackIndex:1}));
 assert.equal(bossActions('devourer',{...context,attackIndex:3}).drainEcho,true);
 assert.equal(bossActions('devourer',context).drainEcho,undefined);
 assert.ok(!bossActions('collector',{...context,attackIndex:3}).drainEcho);
});
