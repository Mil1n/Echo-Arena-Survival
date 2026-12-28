import test from 'node:test';
import assert from 'node:assert/strict';
import { ECHO_STYLES,prepareEcho,echoShield,echoSynergy,echoHit,ECHO_SYNERGY_RADIUS_SCALE } from '../app/paradox-echo.ts';
const frames=[{x:1,y:2,t:0,angle:0},{x:2,y:4,t:2,angle:Math.PI/2},{x:5,y:8,t:6,angle:Math.PI}];
const attacks=[{x:1,y:2,t:0},{x:2,y:4,t:2},{x:5,y:8,t:6}];
const equivalentAngle=(a,b)=>Math.abs(Math.sin(a-b))<1e-10&&Math.cos(a-b)>0.999999;
test('classic and nonreverse paths copy exactly, no legacy pulse bonus',()=>{
 for(const style of ['classic','guardian','sniper','trap']){
  const p=prepareEcho(style,frames,attacks);
  assert.deepEqual(p,{frames,attacks});
  assert.notStrictEqual(p.frames,frames);assert.notStrictEqual(p.frames[0],frames[0]);assert.notStrictEqual(p.attacks[0],attacks[0]);
 }
 assert.deepEqual(echoHit('classic',false),{radiusScale:1,damageScale:1,trapDelay:0});
 assert.deepEqual(echoHit('classic',true),echoHit('classic',false));
});
test('reverse mirrors both timestamps and positions and turns heading, deterministic no mutation',()=>{
 const orig=structuredClone({frames,attacks});
 const p=prepareEcho('reverse',frames,attacks);
 assert.deepEqual(p.frames.map(({x,y,t})=>({x,y,t})),[{x:5,y:8,t:0},{x:2,y:4,t:4},{x:1,y:2,t:6}]);
 assert.deepEqual(p.attacks,[{x:5,y:8,t:0},{x:2,y:4,t:4},{x:1,y:2,t:6}]);
 for(let i=0;i<frames.length;i++)assert(equivalentAngle(p.frames[i].angle,frames[frames.length-1-i].angle+Math.PI));
 assert.deepEqual({frames,attacks},orig);assert.deepEqual(prepareEcho('reverse',frames,attacks),p);
});
test('reverse sorts stable equal timestamps and fills missing endpoint frames, bounded duration',()=>{
 const path=[{x:1,y:0,t:1,angle:3.13},{x:2,y:0,t:3,angle:-3.13},{x:3,y:0,t:3,angle:-3.12}];
 const p=prepareEcho('reverse',path,[{x:1,y:0,t:3},{x:2,y:0,t:3}],5);
 assert.deepEqual(p.frames.map(f=>f.t),[0,2,2,4,5]);
 assert.deepEqual(p.attacks.map(a=>a.x),[1,2]);
 for(let i=1;i<p.frames.length;i++)assert(Math.abs(p.frames[i].angle-p.frames[i-1].angle)<=Math.PI);
 assert.deepEqual(prepareEcho('reverse',[],[]),{frames:[],attacks:[]});
 assert.equal(prepareEcho('reverse',frames,attacks,NaN).frames.at(-1).t,6);
});
test('guardian protection is finite, inclusive, no stacking, other styles unaffected',()=>{
 const player={x:0,y:0};
 assert.equal(echoShield('guardian',player,[{x:94,y:0}]),.75);
 assert.equal(echoShield('guardian',player,[{x:94.001,y:0}]),1);
 assert.equal(echoShield('guardian',player,[{x:0,y:0},{x:1,y:1}]),.75);
 assert.equal(echoShield('guardian',player,[{x:NaN,y:0}]),1);
 assert.equal(echoShield('classic',player,[player]),1);
});
test('synergy single bounded radius-only bonus, trap delay and balanced relative mechanics',()=>{
 const p={x:0,y:0};
 assert.equal(echoSynergy(p,[]),1);
 assert.equal(echoSynergy(p,[{x:100,y:0}]),ECHO_SYNERGY_RADIUS_SCALE);
 assert.equal(echoSynergy(p,[{x:100.001,y:0}]),1);
 assert.equal(echoSynergy(p,[p,p,p]),ECHO_SYNERGY_RADIUS_SCALE);
 for(const [style,def] of Object.entries(ECHO_STYLES)){
  const normal=echoHit(style,false),bonus=echoHit(style,true);
  assert.equal(normal.damageScale,def.damageScale);assert.equal(bonus.damageScale,normal.damageScale);
  assert.equal(normal.trapDelay,style==='trap'?.65:0);
  assert.equal(bonus.radiusScale,def.radiusScale*(style==='classic'?1:ECHO_SYNERGY_RADIUS_SCALE));
 }
 assert(echoHit('sniper',false).radiusScale<1&&echoHit('sniper',false).damageScale>1);
 assert(echoHit('trap',false).damageScale*2<1.5);
});
