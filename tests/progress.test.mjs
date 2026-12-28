import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProgress, recordRun } from '../app/progress.ts';
test('legacy saves preserve all time record and unlocks without treating stale daily score as today', () => {
 const p=normalizeProgress({best:2000,dailyBest:700,attempts:3,unlocked:['prism-trail']},new Date('2026-12-27'));
 assert.equal(p.best,2000);assert.equal(p.attempts,3);assert.equal(p.dailyBest,0);assert.deepEqual(p.unlocked,['prism-trail']);
});
test('daily best rolls over by UTC and excludes challenge runs, history bounded', () => {
 const date=new Date('2026-12-27'); let p=normalizeProgress({},date);
 p=recordRun(p,{score:10,won:false,survived:11},true,date);
 p=recordRun(p,{score:90,won:true,survived:60},false,date);
 assert.equal(p.best,90);assert.equal(p.dailyBest,10);
 p=normalizeProgress(p,new Date('2026-12-28'));
 assert.equal(p.dailyBest,0);assert.equal(p.best,90);
 for(let i=0;i<10;i++)p=recordRun(p,{score:i,won:false,survived:12},true,new Date('2026-12-28'));
 assert.equal(p.recent.length,8);assert.equal(p.dailyBest,9);
});

import {encodeSeed,decodeSeed} from '../app/progress.ts';
test('seed codes round trip and recent history preserves replayable seed',()=>{for(const n of [1,123456789,4294967295])assert.equal(decodeSeed(encodeSeed(n)),n);assert.throws(()=>decodeSeed('ECHO/1:0'));assert.throws(()=>decodeSeed('invalid'));const date=new Date('2026-12-27');let p=recordRun(normalizeProgress({},date),{score:10,won:false,survived:12},false,date,900);assert.equal(normalizeProgress(p,date).recent[0].seed,900);});
