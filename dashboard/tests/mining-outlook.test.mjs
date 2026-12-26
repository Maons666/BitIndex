import test from 'node:test';
import assert from 'node:assert/strict';
import { miningOutlook } from '../mining-outlook.mjs';
import { DAY } from '../public/core.mjs';

const rows=Array.from({length:15},(_,i)=>({
  date:new Date(Date.UTC(2026,11,1)+i*DAY).toISOString().slice(0,10),
  hashrate:i===14 ? 10e9 : 900e6, issuance:400
}));
const asOf=rows[13].date;
test('短期调难和中期算力情景分开，截止日之后的输入无效',()=>{
  const out=miningOutlook(rows,asOf,{retargetPct:-5});
  assert.deepEqual(out,miningOutlook(rows.slice(0,14),asOf,{retargetPct:-5}));
  assert.ok(Math.abs(out.current-74250)<1e-6);
  assert.ok(Math.abs(out.afterNextRetarget-70537.5)<1e-6);
  assert.ok(Math.abs(out.projected-66000)<1e-6);
  assert.equal(out.projected,miningOutlook(rows,asOf).projected);
});
test('加息仅改变浮息开支，零浮息敞口时成本保持不变',()=>{
  const equipment={capexPerTH:10,years:3,uptime:0.95,floatingDebtPerTH:5,annualRate:0.08,hikeBps:25};
  const {projectedFlat:a,projectedHike:b}=miningOutlook(rows,asOf,{equipment}).equipment;
  assert.equal(a.power,b.power);
  assert.equal(a.depreciation,b.depreciation);
  assert.ok(Math.abs(b.subtotal-a.subtotal-2e6*5*0.0025/(365*0.95))<1e-6);
  const unlevered=miningOutlook(rows,asOf,{equipment:{...equipment,floatingDebtPerTH:0}}).equipment;
  assert.deepEqual(unlevered.projectedFlat,unlevered.projectedHike);
});
test('缺少发行量、算力或有效开机率时拒绝估算',()=>{
  assert.throws(()=>miningOutlook(rows.slice(1),asOf),/连续/);
  for(const key of ['issuance','hashrate']) {
    assert.throws(()=>miningOutlook(rows.map(r=>r.date===asOf?{...r,[key]:null}:r),asOf),/连续/);
  }
  assert.throws(()=>miningOutlook(rows,asOf,{equipment:{uptime:0}}),/融资/);
});
