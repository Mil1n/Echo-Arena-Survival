import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteRecorder,normalizeReplay,sampleRoute,routeStats,routeHeatmap,REPLAY_MAX_FRAMES} from '../app/paradox-replay.ts';
test('samples actual points and accepted pulse markers, final pending tick included',()=>{
 const r=createRouteRecorder();
 r.sample(0,480,300);r.sample(.05,485,300);r.sample(.1,490,300);r.sample(.12,491,300,true);r.sample(.12,491,300);r.sample(.13,492,300);
 const data=r.finish();assert.deepEqual(data.frames,[{t:0,x:480,y:300},{t:.1,x:490,y:300},{t:.12,x:491,y:300,pulse:true},{t:.13,x:492,y:300}]);
 assert.equal(routeStats(data).pulses,1);assert.equal(routeStats(data).distance,12);assert.ok(normalizeReplay(data));assert.deepEqual(r.finish(),data);
});
test('strict rolling 90 seconds and frame limit, no fake start',()=>{
 const r=createRouteRecorder();
 for(let i=0;i<=2000;i++)r.sample(i/10,480,300,i%9===0);
 const d=r.finish();assert.ok(d.frames.length<=REPLAY_MAX_FRAMES);assert.ok(d.frames.at(-1).t-d.frames[0].t<=90);
 assert.equal(d.frames.at(-1).t,200);assert.equal(routeStats(d).partial,true);assert.ok(normalizeReplay(d));
 const burst=createRouteRecorder();
 for(let i=0;i<1400;i++)burst.sample(i/100,0,0,true);
 assert.equal(burst.finish().frames.length,REPLAY_MAX_FRAMES);
});
test('invalid inputs and malformed replays rejected; unknown fields stripped',()=>{
 const r=createRouteRecorder();
 assert.equal(r.sample(-1,0,0),false);assert.equal(r.sample(0,961,0),false);assert.equal(r.sample(0,0,NaN),false);
 assert.equal(r.sample(1,0,0),true);assert.equal(r.sample(0,0,0),false);
 const d=r.finish();assert.deepEqual(normalizeReplay({...d,private:'secret',frames:[{...d.frames[0],secret:'ignored'}]}),d);
 for(const bad of [{...d,version:2},{...d,frames:[{t:0,x:0,y:0,pulse:'yes'}]},{...d,frames:[d.frames[0],d.frames[0]]},{...d,frames:[{t:0,x:0,y:0},{t:100,x:0,y:0}]},{...d,frames:[]},{...d,frames:Array(1201).fill(d.frames[0])}])assert.equal(normalizeReplay(bad),null);
});
test('interpolation and heatmap preserve recorded duration and bounded world',()=>{
 const r=createRouteRecorder();r.sample(0,0,0);r.sample(4,960,600,true);const d=r.finish();
 assert.deepEqual(sampleRoute(d,2),{t:2,x:480,y:300});assert.deepEqual(sampleRoute(d,5),{t:4,x:960,y:600,pulse:true});
 assert.equal(sampleRoute(d,NaN),null);
 const heat=routeHeatmap(d);assert.equal(heat.seconds.length,96);assert.ok(Math.abs(heat.seconds.reduce((a,b)=>a+b,0)-4)<1e-9);
 assert.equal(routeStats(d).distance,Math.hypot(960,600));assert.equal(routeStats(d).pulses,1);
});
