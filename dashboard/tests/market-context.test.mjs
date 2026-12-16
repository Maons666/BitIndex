import test from 'node:test';
import assert from 'node:assert/strict';
import {lowScenarios, hikeWindows} from '../market-context.mjs';
import {DAY} from '../public/core.mjs';

const rows = Array.from({length:800}, (_,i)=>({
  date:new Date(Date.UTC(2019,0,1) + DAY*i).toISOString().slice(0,10),
  price:10000-i*7+500*Math.sin(i*0.18)
}));
test('加息窗口用公告前后各一日收盘，排除尚未结束的窗口',()=>{
  const dates=[5,9,14,20,22].map(i=>rows[i].date);
  const result=hikeWindows(rows,rows[20].date,dates);
  assert.equal(result.samples.length,4);
  assert.deepEqual(result.samples.map(s=>s.from),[3,7,12,18].map(i=>rows[i].price));
  assert.equal(result.samples[3].decision,rows[19].date);
  assert.equal(result.samples[3].to,rows[20].price);
  const sorted=result.samples.map(s=>s.to/s.from).sort((a,b)=>a-b);
  assert.ok(Math.abs(result.priceQuartiles[1]-rows[20].price*(sorted[1]+sorted[2])/2)<1e-8);
  assert.throws(()=>hikeWindows(rows.slice(4),rows[20].date,dates),/价格缺失/);
});
test('低点估算只使用截止前已走完的行情，每段取未来七个日收盘最低值',()=>{
  const date=rows[740].date, result=lowScenarios(rows,date);
  assert.deepEqual(result,lowScenarios(rows.slice(0,741),date));
  assert.equal(result.samples.length,20);
  assert.equal(result.start,rows[741].date);
  assert.equal(result.end,rows[747].date);
  for(const s of result.samples){
    const i=rows.findIndex(r=>r.date===s.date);
    assert.ok(i+10<=740-60);
    assert.ok(rows[i].price<rows[i-28].price);
    assert.ok(result.samples.every(o=>o===s || Math.abs(Date.parse(o.date)-Date.parse(s.date))>=14*DAY));
    const prices=rows.slice(i+1,i+8).map(r=>r.price);
    assert.equal(s.low,Math.min(...prices));
    assert.equal(s.offset,prices.indexOf(s.low)+1);
  }
  assert.throws(()=>lowScenarios(rows.filter((_,i)=>i!==650),date),/连续收盘价/);
  assert.throws(()=>lowScenarios(rows,rows[100].date),/不足/);
});
