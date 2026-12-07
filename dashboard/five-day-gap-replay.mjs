import { FIVE_DAYS, FIVE_DAY_MODEL, fingerprint, replayFiveDayForecast } from './event-model.mjs';
import { shortLibrary, agentMaxAgeDays } from './five-day-model.mjs';
const DAY=86400000;
const day=t=>new Date(t).toISOString().slice(0,10);

// Separate from live issuance: reconstruct only missing origins, using analysis that
// was actually signed before each cutoff. Never infer a historical agent opinion.
export function buildMissingFiveDayReplay(input) {
  const {id,reconstructedAt,originDates,liveOriginDates,market,cases,analyses}=input;
  if(input.kind!=='missing-origin-replay'||!/^[a-z0-9-]+$/.test(id)||!Number.isFinite(Date.parse(reconstructedAt))||!originDates?.length||originDates.length>366) throw new Error('缺日回放身份无效');
  if(new Set(originDates).size!==originDates.length||originDates.some((d,i)=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||day(Date.parse(d))!==d||d>=reconstructedAt.slice(0,10)||(i&&d<=originDates[i-1])||liveOriginDates.includes(d))) throw new Error('缺日回放不能重复、覆盖真实签发或使用未来起点');
  if(market.rows.some((r,i)=>r.date>=market.fetchedAt.slice(0,10)||(i&&r.date<=market.rows[i-1].date))) throw new Error('行情日期重复、乱序或日线未结束');
  const issues=originDates.map(origin=>{
    const asOf=origin+'T16:00:00.000Z',through=day(Date.parse(origin)-2*DAY);
    const history=market.rows.filter(r=>r.date<=through);
    if(history.at(-1)?.date!==through)throw new Error('回放基准日缺失');
    const prior=analyses.filter(a=>Date.parse(a.issuedAt)<=Date.parse(asOf)&&Date.parse(a.analysisCutoffAt)<=Date.parse(a.issuedAt)).sort((a,b)=>b.issuedAt.localeCompare(a.issuedAt))[0];
    const fresh=!!prior&&Date.parse(asOf)-Date.parse(prior.analysisCutoffAt)<=agentMaxAgeDays*DAY;
    const events=fresh?prior.events.filter(e=>Date.parse(e.publishedAt)<=Date.parse(asOf)&&Date.parse(asOf)-Date.parse(e.publishedAt)<=28*DAY).map(({ageDays,classifications,...e})=>({...e,availableAt:new Date(Math.max(Date.parse(e.publishedAt),Date.parse(prior.issuedAt))).toISOString()})):[];
    const analysis={id:id+'-'+origin,cutoffAt:asOf,author:prior?.author||'价格回放',summary:'事后补算缺失日期；只使用模拟截止前已签发的事件判断',coverageGaps:['这是事后回放，不能当作当时真实发出的预测。',fresh?'沿用当时尚未过期的已签发分析。':'当时没有7天内已签发的分析，仅做价格模型回放，事件修正为零。'],events};
    const f=replayFiveDayForecast(analysis,{...market,rows:history,eventLibrary:shortLibrary(cases,history,asOf)},{asOf,reconstructedAt});
    return {id:f.id,mode:'retrospective',asOf,anchor:f.anchor,inputFingerprint:f.inputFingerprint,analysisFingerprint:f.analysisFingerprint,libraryFingerprint:f.libraryFingerprint,
      agentSource:prior?{id:prior.id,issuedAt:prior.issuedAt,analysisCutoffAt:prior.analysisCutoffAt,status:fresh?'historical-frozen-analysis':'expired-price-only'}:null,
      updateMode:fresh?'historical-frozen-agent-analysis':'price-only-no-current-agent',events:f.events,
      targets:f.horizons.map(h=>({...h,actualPrice:null,status:'pending'}))};
  });
  return {schema:1,id,kind:input.kind,mode:'retrospective-missing-days',modelVersion:FIVE_DAY_MODEL,reconstructedAt,source:market.source,sourceFetchedAt:market.fetchedAt,inputFingerprint:fingerprint(input),originStart:originDates[0],originEnd:originDates.at(-1),targetStart:issues[0].targets.at(-1).targetDate,targetEnd:issues.at(-1).targets.at(-1).targetDate,
    protocol:{horizons:FIVE_DAYS,cutoffTimeUTC:'16:00',priceLagDays:2,parameterTuning:false,agentMaxAgeDays,expiredAnalysis:'price-only-no-invented-agent',actualVintage:'first-recorded-actuals-in-separate-comparisons'},
    limitations:['事后补算，不是真实签发，也不是盲测；与真实预测分开统计。','行情使用当前下载的历史版本，保守滞后2天，仍无法还原所有数据修订。','只沿用截止前实际已签发的agent判断；过期或缺失时没有事件调整。模型与案例本身仍有事后选择偏差。'],issues};
}
