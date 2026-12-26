import { DAY, miningCost, validateSettings, positive } from './public/core.mjs';

// Indicative cost per newly issued BTC, before fee revenue. Scope: the 3.125 BTC
// subsidy era. An unchanged network hashrate after retargeting implies about
// 144 blocks/day. Do not also apply the upcoming retarget to that estimate.
export function miningOutlook(rows, asOf, { settings, retargetPct, equipment } = {}) {
  const { electricity, efficiency, pue } = validateSettings(settings);
  const profile = { electricity, efficiency, pue };
  const sample = rows.filter(r => r.date <= asOf).slice(-14);
  const today = sample.at(-1);
  if (sample.length !== 14 || today.date !== asOf || !positive(today.issuance) ||
      sample.some((r,i) => !positive(r.hashrate) || r.date < '2024-04-21' ||
        Date.parse(asOf) - Date.parse(r.date) !== (13-i)*DAY)) {
    throw new Error('需要本轮减半后连续 14 天算力和当日新增发行量');
  }
  if (retargetPct != null && (!Number.isFinite(retargetPct) || retargetPct <= -100)) {
    throw new Error('无效的调难比例');
  }
  const meanHashTH = sample.reduce((sum,r) => sum + r.hashrate, 0) / sample.length;
  const targetIssuance = 144 * 3.125;
  const current = miningCost(today.hashrate, today.issuance, profile);
  const projected = miningCost(meanHashTH, targetIssuance, profile);
  const result = {
    asOf, profile, currentHashTH:today.hashrate, currentIssuance:today.issuance, current,
    afterNextRetarget: retargetPct == null ? null : current * (1+retargetPct/100),
    days:sample.length, meanHashTH, targetIssuance, projected,
    sensitivity:[-10,0,10].map(changePct => ({ changePct, usdPerBTC:projected*(1+changePct/100) }))
  };
  if (equipment) {
    const { capexPerTH, years, uptime, floatingDebtPerTH, annualRate, hikeBps } = equipment;
    if (![capexPerTH,years,uptime].every(positive) || uptime > 1 ||
        ![floatingDebtPerTH,annualRate,hikeBps].every(n => Number.isFinite(n) && n>=0)) {
      throw new Error('无效的设备或融资假设');
    }
    // Costs per installed TH/s. Only non-power overhead is spread over uptime.
    const breakdown = (hash, issuance, power, bps) => {
      const capacityYears = hash / issuance / (365*uptime);
      const depreciation = capacityYears * capexPerTH / years;
      const interest = capacityYears * floatingDebtPerTH * (annualRate + bps/10000);
      return { power, depreciation, interest, subtotal:power+depreciation+interest };
    };
    result.equipment = { assumptions:equipment,
      current:breakdown(today.hashrate,today.issuance,current,0),
      projectedFlat:breakdown(meanHashTH,targetIssuance,projected,0),
      projectedHike:breakdown(meanHashTH,targetIssuance,projected,hikeBps) };
  }
  return result;
}
