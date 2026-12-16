// Supplemental scenarios only. They do not change previously issued forecasts.
import { DAY } from './public/core.mjs';
const iso = time => new Date(time).toISOString().slice(0, 10);
const positive = n => Number.isFinite(n) && n > 0;
const mean = a => a.reduce((s, n) => s + n, 0) / a.length;
const pct = (a,b) => 100 * (a/b - 1);
function quartiles(a) {
  const sorted = [...a].sort((a,b) => a-b);
  return [0.25,0.5,0.75].map(p => {
    const index = (sorted.length - 1) * p, i = Math.floor(index);
    return sorted[i] + (sorted[Math.ceil(index)] - sorted[i]) * (index-i);
  });
}

// Federal Reserve open market table uses effective dates. These increases
// were announced on the preceding day. Keep subsequent rate changes separate.
export const hikeEffectiveDates = [
  '2015-12-17','2016-12-15','2017-03-16','2017-06-15','2017-12-14',
  '2018-03-22','2018-06-14','2018-09-27','2018-12-20','2022-03-17',
  '2023-02-02','2023-03-23','2023-05-04','2023-07-27','2026-09-17','2026-12-10'
];
export function hikeWindows(rows, asOf, effectiveDates = hikeEffectiveDates) {
  const prices = new Map(rows.filter(r => r.date <= asOf && positive(r.price)).map(r => [r.date,r.price]));
  const referencePrice = prices.get(asOf);
  if (!referencePrice) throw new Error('加息情景缺少基准价格');
  const samples = effectiveDates.filter(d => d <= asOf).map(d => {
    const decision = iso(Date.parse(d) - DAY), before = iso(Date.parse(d) - 2*DAY);
    const from = prices.get(before), to = prices.get(d);
    if (!from || !to) throw new Error('加息窗口价格缺失 ' + decision);
    return {decision, before, after:d, from, to, returnPct:pct(to,from)};
  });
  if (samples.length < 4) throw new Error('加息窗口样本不足');
  const returnQuartilesPct = quartiles(samples.map(s=>s.returnPct));
  return {source:'https://www.federalreserve.gov/monetarypolicy/openmarket.htm',asOf,referencePrice,
    window:'UTC close D-1 to D+1, where D is announcement day', samples, returnQuartilesPct,
    priceQuartiles:returnQuartilesPct.map(r=>referencePrice*(1+r/100))};
}

// Compare the most recent sell-off with earlier declines. Rank using only
// prices through each candidate date, then inspect the following seven closes.
export function lowScenarios(rows, asOf, count = 20) {
  const history = rows.filter(r=>r.date<=asOf);
  if(history.at(-1)?.date!==asOf || history.some((r,i)=>!positive(r.price) || (i && Date.parse(r.date)-Date.parse(history[i-1].date)!==DAY))) throw new Error('低点情景要求连续收盘价');
  const prices = history.map(r=>r.price);
  const features = i => {
    const p = prices[i], returns = prices.slice(i-27,i+1).map((v,k)=>Math.log(v/prices[i-28+k]));
    const avg = mean(returns);
    return [Math.log(p/prices[i-7]), Math.log(p/prices[i-28]),
      Math.sqrt(returns.reduce((s,r)=>s+(r-avg)**2,0)/27), Math.log(p/Math.max(...prices.slice(i-59,i+1)))];
  };
  const end=prices.length-1, first = Math.max(59,end-3652), pool=[];
  // Observe seven closes and three follow-up days. Leave the entire current
  // 60-day input window out of the analogue outcomes.
  for(let i=first;i<=end-70;i++) {
    if(prices[i]<prices[i-28]) pool.push({i,features:features(i)});
  }
  if(pool.length<count || count<4 || !Number.isInteger(count)) throw new Error('相似行情不足');
  const now=features(end), scale=now.map((_,j)=>{
    const xs=pool.map(x=>x.features[j]), m=mean(xs);
    return Math.sqrt(mean(xs.map(x=>(x-m)**2))) || 1;
  });
  for(const c of pool) c.distance=Math.hypot(...now.map((x,j)=>(x-c.features[j])/scale[j]));
  pool.sort((a,b)=>a.distance-b.distance || a.i-b.i);
  const samples=[];
  for(const {i,distance,features} of pool) {
    if(samples.some(s=>Math.abs(Date.parse(s.date)-Date.parse(history[i].date))<14*DAY))continue;
    const future=prices.slice(i+1,i+8), low=Math.min(...future), offset=future.indexOf(low)+1;
    const after=prices.slice(i+offset+1,i+offset+4);
    samples.push({date:history[i].date,distance,features,price:prices[i],low,offset,lowReturnPct:pct(low,prices[i]),
      rebound:Math.min(...after)>=low && Math.max(...after)>=low*1.05});
    if(samples.length===count)break;
  }
  if(samples.length<count)throw new Error('可用观察窗口不足');
  const lowQuartiles=quartiles(samples.map(s=>prices[end]*s.low/s.price));
  return {asOf,referencePrice:prices[end],start:iso(Date.parse(asOf)+DAY),end:iso(Date.parse(asOf)+7*DAY),
    featureOrder:['7d log return','28d log return','28d daily log volatility','log price / 60d high'],
    features:now,scale,lowQuartiles,lowDayQuartiles:quartiles(samples.map(s=>s.offset)),reboundCount:samples.filter(s=>s.rebound).length,samples};
}
