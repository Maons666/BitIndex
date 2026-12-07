import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildMissingFiveDayReplay} from '../five-day-gap-replay.mjs';
import {readFiveDayData,updateFiveDayComparisons} from '../five-day-store.mjs';
function fixture(){return {kind:'missing-origin-replay',id:'gap-test',reconstructedAt:'2026-12-07T01:00:00Z',originDates:['2026-11-23','2026-12-03'],liveOriginDates:['2026-11-24'],cases:[],
  market:{version:1,source:'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics',fetchedAt:'2026-12-07T00:45:00Z',rows:Array.from({length:180},(_,i)=>({date:new Date(Date.parse('2026-12-06')-(179-i)*86400000).toISOString().slice(0,10),price:60000*Math.exp(.001*i+Math.sin(i)*.01)}))},
  analyses:[{id:'nov22',author:'agent',issuedAt:'2026-11-22T18:00:00Z',analysisCutoffAt:'2026-11-22T18:00:00Z',events:[{id:'flow',category:'flows',kind:'fund-outflow',publishedAt:'2026-11-22T17:00:00Z',verifiedAt:'2026-11-22T18:00:00Z',title:'flow',fact:'known then',inference:'limited demand',rationale:'test',url:'https://example.com',direction:-1,similarity:.5,confidence:.5,novelty:.5}]}]};}
test('缺日回放保留稀疏起点，过期分析只回放价格；不填未来实际',()=>{
 const x=fixture(),r=buildMissingFiveDayReplay(x);assert.equal(r.issues.length,2);assert.equal(r.issues[0].events.length,1);assert.equal(r.issues[1].events.length,0);assert.equal(r.issues[1].agentSource.status,'expired-price-only');
 assert.equal(r.issues[1].anchor.date,'2026-12-01');assert.deepEqual(r.issues[1].targets.map(h=>h.targetDate),['2026-12-04','2026-12-05','2026-12-06','2026-12-07','2026-12-08']);assert.ok(r.issues.every(i=>i.targets.every(h=>h.actualPrice===null)));
 for(const dates of [['2026-11-24'],['2026-12-07'],['2026-11-23','2026-11-23'],['2026-12-03','2026-11-23'],['2026-02-30']])assert.throws(()=>buildMissingFiveDayReplay({...x,originDates:dates}),/不能重复/);
});
test('事后行情和事后签发的agent判断不进入模拟预测',()=>{
 const a=fixture(),b=structuredClone(a),before=buildMissingFiveDayReplay(a);
 b.market.rows.filter(r=>r.date>'2026-12-01').forEach(r=>r.price*=20);
 b.analyses.push({...b.analyses[0],id:'future',issuedAt:'2026-12-04T01:00:00Z',analysisCutoffAt:'2026-12-04T01:00:00Z'});
 const after=buildMissingFiveDayReplay(b);assert.deepEqual(after.issues,before.issues);
});
test('缺日预测原件不变，实际独立补入且首次结算不被修订行情覆盖',async()=>{
 const root=await mkdtemp(join(tmpdir(),'five-gap-replay-')),archiveRoot=join(root,'archive'),input=fixture(),report=buildMissingFiveDayReplay(input);
 await mkdir(join(archiveRoot,'replays'),{recursive:true});await mkdir(join(root,'actuals'));
 const path=join(archiveRoot,'replays','gap.report.json'),raw=JSON.stringify(report);
 await writeFile(join(archiveRoot,'replays','gap.input.json'),JSON.stringify(input));await writeFile(path,raw);
 await writeFile(join(root,'actuals','2026-12-04.json'),JSON.stringify({date:'2026-12-04',price:45000,observedAt:'2026-12-05T01:00:00Z',sourceFetchedAt:'2026-12-05T00:55:00Z'}));
 await updateFiveDayComparisons(root,{archiveRoot});let data=await readFiveDayData(root,{archiveRoot});assert.equal(data.issues.length,0);assert.equal(data.replays[0].issues[1].targets[0].actualPrice,45000);assert.equal(data.replays[0].issues[1].targets[1].actualPrice,null);
 await writeFile(join(root,'actuals','2026-12-04.json'),JSON.stringify({date:'2026-12-04',price:99999}));await updateFiveDayComparisons(root,{archiveRoot});data=await readFiveDayData(root,{archiveRoot});assert.equal(data.replays[0].issues[1].targets[0].actualPrice,45000);assert.equal(await readFile(path,'utf8'),raw);
 report.issues[1].targets[0].base=1;await writeFile(path,JSON.stringify(report));await assert.rejects(readFiveDayData(root,{archiveRoot}),/不能复算/);
});
