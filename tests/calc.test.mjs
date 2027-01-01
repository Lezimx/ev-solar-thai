import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcEvVsIce,
  calcEvVsEv,
  calcEvVsEvRoadTrip,
  buildEvVsEvVerdict,
  verdictFor,
  closestOtherEv,
  EV_EV_TIE_THRESHOLD,
  calcChargingCost,
  calcSolarRoi,
  buildVerdict,
  describeSaving,
  resaleCurve,
  resalePctAt,
  resalePct,
  evRealWorldRangeKm,
  evDc20to80Min,
  calcRoadTrip,
  THAI_ROAD_TRIPS,
  roadTripFor,
  isHybridVehicle,
  hevSuggestion,
  closestHevToPrice,
  hevSwitchSuggestion,
  lifestyleFor,
  lifestyleStandardRate,
  pairRelevance,
  isSameBudgetPair,
  SAME_BUDGET_THRESHOLD,
  ROAD_TRIP_CUSTOM_MIN,
  ROAD_TRIP_CUSTOM_MAX,
  calculateDcNetworks,
  calculateUsedEvTco,
  DC_NETWORKS,
  DC_PERIODS,
  USED_EV_DEFAULTS,
  BATTERY,
  USED_EV_VERDICTS,
  formatNumber,
  formatThb,
  formatMonths,
  splitMonths,
  round,
  num,
  toBool,
  FINANCE,
  RESALE,
  LIFESTYLES,
  TARIFFS,
  DC_CHARGE_EFFICIENCY,
  DC_CHARGE_LOSS,
  isIndexablePair,
} from '../src/calc.mjs';

/* ------------------------------------------------------------------ */
/* fixtures                                                           */
/* ------------------------------------------------------------------ */

const freeTariffs = { offPeak: 0, normal: 0, publicDc: 0, onPeak: 0 };

const evSpec = {
  name: 'Test EV',
  slug: 'test-ev',
  price: 600000,
  efficiencyKwhPer100km: 15,
  insuranceYear: 20000,
  maintenanceYear: 5000,
  batteryKwh: 50,
  dcChargingKw: 60,
};

const iceSpec = {
  name: 'Test ICE',
  slug: 'test-ice',
  price: 500000,
  kmPerL: 20,
  fuelType: 'Gasohol 91',
  insuranceYear: 18000,
  maintenanceYear: 12000,
};

/** Walk any result and fail on NaN / Infinity / undefined in numbers. */
function assertCleanNumbers(value, path = 'result') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} must be finite, got ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertCleanNumbers(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assertCleanNumbers(item, `${path}.${key}`);
    }
    return;
  }
  assert.notEqual(value, undefined, `${path} must not be undefined`);
  if (typeof value === 'string') {
    assert.ok(!value.includes('NaN'), `${path} must not contain "NaN"`);
    assert.ok(!value.includes('undefined'), `${path} must not contain "undefined"`);
  }
}

/* ------------------------------------------------------------------ */
/* calcEvVsIce — core shape and arithmetic                            */
/* ------------------------------------------------------------------ */

test('calcEvVsIce returns years+1 cumulative points starting at price + home setup', () => {
  const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10 });
  assert.equal(r.years, 10);
  assert.equal(r.annualKm, 15000);
  assert.equal(r.ev.cumulative.length, 11);
  assert.equal(r.ice.cumulative.length, 11);
  assert.equal(r.ev.cumulative[0], 600000 + 25000);
  assert.equal(r.ice.cumulative[0], 500000);
  assert.equal(r.yearly.length, 11);

  // cumulative[1] = upfront + one year of running costs
  assert.equal(r.ev.cumulative[1], round(600000 + 25000 + r.ev.yearlyCost, 0));
  assert.equal(r.ice.cumulative[1], round(500000 + r.ice.yearlyCost, 0));

  // running = energy + insurance + maintenance
  assert.equal(r.ev.yearlyCost, round(r.ev.energyPerYear + 25000));
  assert.equal(r.ice.yearlyCost, round(r.ice.energyPerYear + 30000));
  assert.equal(r.savingsByYear[10], r.ice.cumulative[10] - r.ev.cumulative[10]);
  assert.equal(r.grossTco.difference, r.savingsByYear[10]);
  assertCleanNumbers(r);
});

test('calcEvVsIce computes EV energy from a weighted TOU / normal / public mix', () => {
  const r = calcEvVsIce({
    ev: { price: 600000, efficiencyKwhPer100km: 10, insuranceYear: 0, maintenanceYear: 0 },
    ice: { price: 500000, kmPerL: 100, fuelType: 'Gasohol 91', insuranceYear: 0, maintenanceYear: 0 },
    annualKm: 10000,
    years: 5,
    homeSetupCost: 0,
    mix: { offPeak: 1, normal: 0, publicDc: 0 },
    tariffs: { offPeak: 2.6, normal: 4.2, publicDc: 7.5 },
  });
  assert.equal(r.ev.kwhPerYear, 1000);
  assert.equal(r.ev.energyPerYear, round((1000 / 0.9) * 2.6));
  assert.equal(r.ice.litersPerYear, 100);
  assert.equal(r.ice.energyPerYear, round(100 * 36.55));

  const publicMix = calcEvVsIce({
    ev: { price: 600000, efficiencyKwhPer100km: 10, insuranceYear: 0, maintenanceYear: 0 },
    ice: { price: 500000, kmPerL: 100, fuelType: 'Gasohol 91' },
    annualKm: 10000,
    years: 5,
    mix: { offPeak: 0, normal: 0, publicDc: 1 },
  });
  assert.equal(publicMix.ev.energyPerYear, round((1000 / 0.92) * 7.5));
  assert.ok(publicMix.publicChargePremium > 0, 'public DC must be pricier than home TOU');
  assertCleanNumbers(publicMix);
});

test('calcEvVsIce finds an interpolated monthly break-even', () => {
  const r = calcEvVsIce({
    ev: { price: 600000, efficiencyKwhPer100km: 15, insuranceYear: 0, maintenanceYear: 0 },
    ice: { price: 500000, kmPerL: 20, fuelType: 'Gasohol 91', insuranceYear: 0, maintenanceYear: 12000 },
    annualKm: 15000,
    years: 10,
    homeSetupCost: 0,
    tariffs: freeTariffs,
    fuelPrice: 0,
  });
  // EV running cost 0/yr, ICE 12,000/yr => 1,000 THB/month, gap 100,000 => 100 months
  assert.equal(r.ev.yearlyCost, 0);
  assert.equal(r.ice.yearlyCost, 12000);
  assert.ok(r.breakEven, 'expected a break-even point');
  assert.equal(r.breakEven.totalMonths, 100);
  assert.equal(r.breakEven.years, 8);
  assert.equal(r.breakEven.months, 4);
  assert.equal(r.breakEven.label, '8 ปี 4 เดือน');
  assert.equal(r.breakEvenReason, null);
  assertCleanNumbers(r);
});

test('calcEvVsIce reports EV cheaper on day 0 when the EV price is lower', () => {
  const r = calcEvVsIce({
    ev: { price: 400000, efficiencyKwhPer100km: 10, insuranceYear: 0, maintenanceYear: 0 },
    ice: { price: 500000, kmPerL: 15, insuranceYear: 0, maintenanceYear: 0 },
    annualKm: 15000,
    years: 10,
    homeSetupCost: 0,
  });
  assert.equal(r.breakEven, null);
  assert.equal(r.breakEvenReason, 'ev-cheaper-day-0');
  assert.equal(r.cheaper, 'ev');
  assert.ok(r.difference > 0);
  assertCleanNumbers(r);
});

test('calcEvVsIce reports the ICE winning and never shows a negative saving', () => {
  const r = calcEvVsIce({
    ev: { price: 2000000, efficiencyKwhPer100km: 40, insuranceYear: 60000, maintenanceYear: 30000 },
    ice: { price: 300000, kmPerL: 40, insuranceYear: 10000, maintenanceYear: 5000 },
    annualKm: 10000,
    years: 10,
  });
  assert.equal(r.breakEven, null);
  assert.ok(['never', 'beyond-horizon'].includes(r.breakEvenReason));
  assert.equal(r.cheaper, 'ice');
  assert.ok(r.difference < 0);
  assert.ok(!describeSaving(r.difference).includes('−'));
  assert.ok(describeSaving(r.difference).startsWith('รถน้ำมันถูกกว่า'));
  assertCleanNumbers(r);
});

test('calcEvVsIce flags a break-even that falls beyond the horizon', () => {
  const r = calcEvVsIce({
    ev: { price: 600000, efficiencyKwhPer100km: 15, insuranceYear: 0, maintenanceYear: 0 },
    ice: { price: 500000, kmPerL: 20, insuranceYear: 0, maintenanceYear: 12000 },
    annualKm: 15000,
    years: 5,
    homeSetupCost: 0,
    tariffs: freeTariffs,
    fuelPrice: 0,
  });
  assert.equal(r.breakEven, null);
  assert.equal(r.breakEvenReason, 'beyond-horizon');
  assert.equal(r.netSavings.year5, round(12000 * 5 - 100000, 0));
  assert.equal(r.netSavings.year7, null);
  assert.equal(r.netSavings.year10, null);
  assertCleanNumbers(r);
});

test('calcEvVsIce handles zero kilometres without NaN or zero-division', () => {
  const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 0, years: 10, homeSetupCost: 0 });
  assert.equal(r.ev.energyPerYear, 0);
  assert.equal(r.ice.energyPerYear, 0);
  assert.equal(r.ev.costPerKm, 0);
  assert.equal(r.ice.costPerKm, 0);
  assert.equal(r.ev.totalPerKm, 0);
  assert.equal(r.ev.yearlyCost, 25000);
  assert.equal(r.ice.yearlyCost, 30000);
  assert.equal(r.ev.cumulative[10], round(600000 + 25000 * 10, 0));
  assert.equal(r.breakEven, null);
  assert.equal(r.breakEvenReason, 'beyond-horizon');
  assertCleanNumbers(r);
});

test('calcEvVsIce clamps the horizon and applies defaults', () => {
  const defaults = calcEvVsIce({ ev: evSpec, ice: iceSpec });
  assert.equal(defaults.years, 10);
  assert.equal(defaults.annualKm, 15000);
  assert.equal(defaults.yearly.length, 11);

  const clamped = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: -500, years: 99 });
  assert.equal(clamped.years, 20);
  assert.equal(clamped.annualKm, 0);
  assert.equal(clamped.yearly.length, 21);
  assertCleanNumbers(clamped);
});

test('calcEvVsIce emits 5/7/10 year savings and per-km metrics', () => {
  const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 20000, years: 10 });
  assert.equal(typeof r.netSavings.year5, 'number');
  assert.equal(typeof r.netSavings.year7, 'number');
  assert.equal(typeof r.netSavings.year10, 'number');
  assert.equal(r.netSavings.year5, r.ice.cumulative[5] - r.ev.cumulative[5]);
  assert.equal(r.ev.costPerKm, round(r.ev.yearlyCost / 20000, 2));
  assert.equal(r.ice.costPerKm, round(r.ice.yearlyCost / 20000, 2));
  assert.ok(r.ev.costPerKm < r.ice.costPerKm);
  assertCleanNumbers(r);
});

/* ------------------------------------------------------------------ */
/* v2.1 — cash vs financing                                           */
/* ------------------------------------------------------------------ */

test('calcEvVsIce cash mode keeps the full price in year 0 and no interest', () => {
  const r = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    annualKm: 15000,
    years: 10,
    homeSetupCost: 0,
    includeResale: false,
  });
  assert.equal(r.paymentMode, 'cash');
  assert.equal(r.monthlyPaymentEv, 0);
  assert.equal(r.monthlyPaymentIce, 0);
  assert.equal(r.loan.ev.interestPaid, 0);
  assert.equal(r.loan.ice.interestPaid, 0);
  assert.equal(r.ev.cumulative[0], 600000);
  assert.equal(r.difference, r.differenceGross);
  assertCleanNumbers(r);
});

test('calcEvVsIce loan mode uses Thai flat-rate maths for both cars', () => {
  const r = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    annualKm: 15000,
    years: 10,
    paymentMode: 'loan',
    homeSetupCost: 0,
    includeResale: false,
  });
  // EV: 15% down of 600,000 => 90,000 down, 510,000 financed, 2.49% flat for 5 years
  assert.equal(r.loan.ev.downPayment, 90000);
  assert.equal(r.loan.ev.financed, 510000);
  assert.equal(r.loan.ev.interestAllTerm, round(510000 * (2.49 / 100) * 5));
  assert.equal(r.monthlyPaymentEv, round((510000 + 63495) / 60, 2));
  // ICE: 15% down of 500,000 => 425,000 financed, 2.79% flat for 5 years
  assert.equal(r.loan.ice.downPayment, 75000);
  assert.equal(r.loan.ice.financed, 425000);
  assert.equal(r.monthlyPaymentIce, round((425000 + 425000 * (2.79 / 100) * 5) / 60, 2));
  assert.equal(r.loan.loanMonths, 60);
  assertCleanNumbers(r);
});

test('loan mode adds exactly the interest paid on top of the cash TCO', () => {
  const cash = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10, homeSetupCost: 0, includeResale: false });
  const loan = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    annualKm: 15000,
    years: 10,
    paymentMode: 'loan',
    homeSetupCost: 0,
    includeResale: false,
  });
  assert.ok(Math.abs(loan.grossTco.ev - cash.grossTco.ev - loan.loan.ev.interestPaid) <= 1);
  assert.ok(Math.abs(loan.grossTco.ice - cash.grossTco.ice - loan.loan.ice.interestPaid) <= 1);
  assert.ok(loan.grossTco.ev > cash.grossTco.ev);
  assertCleanNumbers(loan);
});

test('loan mode reports the true monthly out-of-pocket cashflow', () => {
  const r = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    annualKm: 15000,
    years: 10,
    paymentMode: 'loan',
    homeSetupCost: 0,
  });
  const expectedEv = r.monthlyPaymentEv + r.ev.energyPerYear / 12 + (20000 + 5000) / 12;
  const expectedIce = r.monthlyPaymentIce + r.ice.energyPerYear / 12 + (18000 + 12000) / 12;
  assert.ok(Math.abs(r.monthlyTotalEv - expectedEv) < 1, `${r.monthlyTotalEv} vs ${expectedEv}`);
  assert.ok(Math.abs(r.monthlyTotalIce - expectedIce) < 1);
  assert.ok(Math.abs(r.monthlyGap - (r.monthlyTotalIce - r.monthlyTotalEv)) < 0.01);
  assert.ok(r.monthlyTotalEv > r.monthlyPaymentEv);
  assertCleanNumbers(r);
});

test('loan mode settles the remaining principal when the term outruns the horizon', () => {
  const r = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    annualKm: 15000,
    years: 5,
    paymentMode: 'loan',
    loanYears: 7,
    homeSetupCost: 0,
    includeResale: false,
  });
  assert.equal(r.loan.loanMonths, 84);
  assert.equal(r.loan.monthsElapsed, 60);
  assert.ok(r.loan.ev.balloon > 0, 'expected an outstanding balance after 5 years');
  // Spent = price + interest for the 60 months actually elapsed + 5 years of running costs
  const interestForHorizon = (r.loan.ev.interestAllTerm * 60) / 84;
  const expected = 600000 + interestForHorizon + r.ev.yearlyCost * 5;
  assert.ok(Math.abs(r.grossTco.ev - expected) <= 2, `${r.grossTco.ev} vs ${expected}`);
  assertCleanNumbers(r);
});

test('down payment percentage moves the year-0 cash and the interest bill', () => {
  const low = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, paymentMode: 'loan', downPaymentPct: 0, homeSetupCost: 0 });
  const high = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, paymentMode: 'loan', downPaymentPct: 30, homeSetupCost: 0 });
  assert.equal(low.loan.ev.downPayment, 0);
  assert.equal(high.loan.ev.downPayment, 180000);
  assert.equal(low.ev.cumulative[0], 0);
  assert.equal(high.ev.cumulative[0], 180000);
  assert.ok(high.monthlyPaymentEv < low.monthlyPaymentEv);
  // A bigger down payment finances less, so the flat-rate interest bill shrinks.
  assert.ok(high.loan.ev.interestAllTerm < low.loan.ev.interestAllTerm);
  assert.ok(high.grossTco.ev < low.grossTco.ev);
  assertCleanNumbers(high);
});

/* ------------------------------------------------------------------ */
/* v2.2 — resale value and net cost of ownership                      */
/* ------------------------------------------------------------------ */

test('resaleCurve anchors on year 5, decays smoothly and respects the floor', () => {
  const ev = resaleCurve(42, 15);
  const ice = resaleCurve(55, 20);
  assert.equal(round(ev(0), 4), 100);
  assert.equal(round(ev(5), 4), 42);
  assert.equal(round(ice(5), 4), 55);
  assert.ok(ev(7) < ev(5) && ev(10) < ev(7), 'EV value must keep falling');
  assert.ok(ice(7) < ice(5) && ice(10) < ice(7), 'ICE value must keep falling');
  assert.ok(ev(7) > ev(10));
  assert.equal(ev(40), 15, 'EV floor');
  assert.equal(ice(40), 20, 'ICE floor');
});

test('calcEvVsIce nets resale value out of the cost of ownership', () => {
  const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10 });
  assert.equal(r.resale.included, true);
  assert.equal(r.ev.resalePct, round(resaleCurve(RESALE.evPctAt5Yr, RESALE.evFloorPct)(10), 1));
  assert.equal(r.ev.resaleValue, round((600000 * r.ev.resalePct) / 100));
  assert.equal(r.netCostEv, r.grossTco.ev - r.evResaleValue);
  assert.equal(r.netCostIce, r.grossTco.ice - r.iceResaleValue);
  assert.equal(r.difference, r.netCostIce - r.netCostEv);
  assert.equal(r.difference, r.netSavingsByYear[10]);
  assert.ok(r.evResaleValue < r.iceResaleValue, 'fixture EV loses more value');
  assertCleanNumbers(r);
});

test('includeResale false compares gross totals only', () => {
  const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10, includeResale: false });
  assert.equal(r.resale.included, false);
  assert.equal(r.netCostEv, r.grossTco.ev);
  assert.equal(r.netCostIce, r.grossTco.ice);
  assert.equal(r.difference, r.differenceGross);
  assert.equal(r.netSavingsByYear[10], r.savingsByYear[10]);
  // resale value is still reported for reference, just not subtracted
  assert.ok(r.evResaleValue > 0);
  assertCleanNumbers(r);
});

test('resale percentages are overridable per car', () => {
  const r = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    annualKm: 15000,
    years: 5,
    evResalePctAt5Yr: 60,
    iceResalePctAt5Yr: 40,
  });
  assert.equal(r.ev.resalePct, 60);
  assert.equal(r.ice.resalePct, 40);
  assert.equal(r.ev.resaleValue, 360000);
  assert.equal(r.ice.resaleValue, 200000);
  assert.ok(r.differenceGross < r.difference, 'better resale must improve the EV net position');
  assertCleanNumbers(r);
});

/* ------------------------------------------------------------------ */
/* v2.3 — home setup cost and lifestyle presets                       */
/* ------------------------------------------------------------------ */

test('lifestyle presets carry a realistic Thai mix and setup cost', () => {
  assert.equal(LIFESTYLES.length, 4);
  assert.deepEqual(
    LIFESTYLES.map((l) => l.key),
    ['house-tou', 'house-normal', 'condo-ac', 'condo'],
  );
  LIFESTYLES.forEach((l) => {
    assert.ok(l.label.length > 8);
    assert.ok(Number.isFinite(l.homeSetupCost));
    const sum = l.mix.offPeak + l.mix.normal + l.mix.publicDc;
    assert.ok(Math.abs(sum - 1) < 1e-9, `${l.key} mix must sum to 1`);
    assert.ok(['offPeak', 'normal', 'publicDc'].includes(l.primaryRate), `${l.key} needs a primaryRate`);
  });
  assert.equal(lifestyleFor('condo').homeSetupCost, 0);
  assert.equal(lifestyleFor('house-tou').homeSetupCost, 25000);
  assert.equal(lifestyleFor('house-normal').homeSetupCost, 15000);
  assert.equal(lifestyleFor('nope').key, 'house-tou', 'unknown key falls back to the default');

  /* The 4th preset: condo shared AC meter at ฿5.50/หน่วย, no install cost. */
  const condoAc = lifestyleFor('condo-ac');
  assert.equal(condoAc.label, 'คอนโด / หอพัก (ชาร์จ AC ส่วนกลาง)');
  assert.equal(condoAc.homeSetupCost, 0);
  assert.equal(condoAc.mix.normal, 0.85);
  assert.equal(condoAc.mix.publicDc, 0.15);
  assert.equal(lifestyleStandardRate(condoAc).value, 5.5);
  assert.equal(lifestyleStandardRate(condoAc).key, 'normal');
  assert.equal(lifestyleStandardRate(lifestyleFor('house-tou')).value, 2.64);
  assert.equal(lifestyleStandardRate(lifestyleFor('house-normal')).value, 4.18);
  assert.equal(lifestyleStandardRate(lifestyleFor('condo')).value, 7.5);
});

test('homeSetupCost lands in year 0 and follows the lifestyle default', () => {
  const house = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10 });
  assert.equal(house.homeSetupCost, 25000);
  assert.equal(house.ev.cumulative[0], 625000);

  const condo = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10, lifestyle: 'condo' });
  assert.equal(condo.homeSetupCost, 0);
  assert.equal(condo.ev.cumulative[0], 600000);
  assert.equal(condo.lifestyle.mix.publicDc, 1);
  assert.ok(condo.ev.energyPerYear > house.ev.energyPerYear);

  const overridden = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, homeSetupCost: 12345 });
  assert.equal(overridden.homeSetupCost, 12345);
  assert.equal(overridden.ev.cumulative[0], 612345);
  assertCleanNumbers(overridden);
});

test('house normal meter sits between TOU and public DC on running cost', () => {
  const toug = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, lifestyle: 'house-tou' });
  const normal = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, lifestyle: 'house-normal' });
  const condo = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, lifestyle: 'condo' });
  assert.ok(toug.ev.energyPerYear < normal.ev.energyPerYear);
  assert.ok(normal.ev.energyPerYear < condo.ev.energyPerYear);
  // The premium measures how much more you pay than pure home off-peak charging.
  assert.ok(condo.publicChargePremium > normal.publicChargePremium);
  assert.ok(normal.publicChargePremium > toug.publicChargePremium);
  assertCleanNumbers(condo);
});

/* ------------------------------------------------------------------ */
/* v2.5 — real-world range and DC charge time                         */
/* ------------------------------------------------------------------ */

test('real-world range and 20-80% DC time are sane and never negative', () => {
  assert.equal(evRealWorldRangeKm({ batteryKwh: 44.9, efficiencyKwhPer100km: 14.8 }), 258);
  assert.equal(evDc20to80Min({ batteryKwh: 44.9, dcChargingKw: 60 }), 36);
  assert.equal(evRealWorldRangeKm({}), 0);
  assert.equal(evDc20to80Min({}), 0);
  const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10 });
  assert.equal(r.ev.realWorldRangeKm, 283); // 50 kWh * 0.85 / 15 * 100
  assert.equal(r.ev.dc20to80Min, 40); // 30 kWh / 45 kW * 60
  assert.ok(evRealWorldRangeKm({ batteryKwh: 100, efficiencyKwhPer100km: 1 }) <= 10000);
});

/* ------------------------------------------------------------------ */
/* v2.5 — honest neutral verdict                                      */
/* ------------------------------------------------------------------ */

test('verdict recommends the EV when the numbers really favour it', () => {
  const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 20000, years: 10 });
  const v = buildVerdict(r);
  assert.equal(v.recommendation, 'ev');
  assert.equal(v.label, 'แนะนำ EV');
  assert.match(v.title, /Test EV/);
  assert.equal(v.reasons.length, 3);
  v.reasons.forEach((reason) => {
    assert.ok(reason.length > 20, `reason too short: ${reason}`);
    assert.ok(!reason.includes('−'), `no negative saving sign: ${reason}`);
    assert.ok(!/NaN|undefined/.test(reason));
  });
  assert.ok(v.summary.includes('฿'));
  assertCleanNumbers(v);
});

test('verdict honestly recommends the ICE when the EV cannot catch up', () => {
  const r = calcEvVsIce({
    ev: { ...evSpec, price: 2400000, insuranceYear: 60000, maintenanceYear: 30000 },
    ice: iceSpec,
    annualKm: 8000,
    years: 10,
  });
  const v = buildVerdict(r);
  assert.equal(v.recommendation, 'ice');
  assert.equal(v.label, 'แนะนำ ICE / HEV');
  assert.match(v.title, /Test ICE/);
  assert.ok(!v.summary.includes('−฿'), 'summary must never print a negative saving');
  assert.equal(v.reasons.length, 3);
});

test('verdict says สูสีกัน when the two cars are effectively level', () => {
  const r = calcEvVsIce({
    ev: { ...evSpec, price: 500000 },
    ice: { ...iceSpec, price: 500000 },
    annualKm: 15000,
    years: 10,
    homeSetupCost: 0,
    tariffs: freeTariffs,
    fuelPrice: 0,
  });
  const v = buildVerdict(r);
  assert.equal(v.recommendation, 'tie');
  assert.equal(v.label, 'สูสีกัน (ขึ้นอยู่กับการใช้งาน)');
  assert.equal(v.tone, 'tie');
  assert.equal(v.reasons.length, 3);
  assertCleanNumbers(v);
});

test('verdict is input-driven: condo plus low mileage can flip to ICE', () => {
  const r = calcEvVsIce({
    ev: { ...evSpec, price: 1299900, insuranceYear: 38000, maintenanceYear: 9000 },
    ice: iceSpec,
    annualKm: 5000,
    years: 5,
    lifestyle: 'condo',
  });
  const v = buildVerdict(r);
  assert.equal(v.recommendation, 'ice');
  assert.match(v.summary, /ชาร์จสาธารณะ|ราคารถ|ขับเพียง/);
  assert.ok(v.reasons.some((reason) => reason.includes('ตู้สาธารณะ')), 'must explain the public-charging penalty');
  assertCleanNumbers(v);
});

test('describeSaving never renders a negative amount', () => {
  assert.equal(describeSaving(178472), 'EV ถูกกว่า ฿178,472');
  assert.equal(describeSaving(-178472), 'รถน้ำมันถูกกว่า ฿178,472');
  assert.equal(describeSaving(0), 'ต้นทุนพอ ๆ กัน');
  assert.ok(!describeSaving(-1).includes('−'));
});

/* ------------------------------------------------------------------ */
/* calcChargingCost                                                   */
/* ------------------------------------------------------------------ */

test('calcChargingCost prices full, partial and monthly charging', () => {
  const r = calcChargingCost({ batteryKwh: 50, efficiencyKwhPer100km: 15, monthlyKm: 1200 });
  const offPeak = r.options.find((o) => o.key === 'offPeak');
  const normal = r.options.find((o) => o.key === 'normal');
  const dc = r.options.find((o) => o.key === 'publicDc');

  assert.equal(r.kwhPerMonth, 180);
  /* v6.0: the home tariffs now carry Ft + VAT (TOU 2.64, normal 4.18). */
  assert.equal(offPeak.fullChargeCost, round((50 / 0.9) * 2.64));
  assert.equal(offPeak.partialChargeCost, round((30 / 0.9) * 2.64));
  assert.equal(normal.fullChargeCost, round((50 / 0.9) * 4.18));
  assert.equal(dc.fullChargeCost, round((50 / 0.92) * 7.5));
  assert.equal(offPeak.monthlyCost, round((180 / 0.9) * 2.64));
  assert.equal(offPeak.bahtPerKwh, 2.64);
  assert.equal(normal.bahtPerKwh, 4.18);
  assert.equal(r.cheapest, 'offPeak');
  assert.equal(r.mixCost.perKm, round(r.mixCost.monthly / 1200, 2));
  assert.ok(r.realWorldRangeKm > 0);
  assertCleanNumbers(r);
});

test('calcChargingCost computes TOU meter payback against the normal meter', () => {
  const r = calcChargingCost({
    batteryKwh: 50,
    efficiencyKwhPer100km: 15,
    monthlyKm: 1200,
    touUpgradeCost: 3500,
  });
  // home kWh = 180 * 0.85 = 153, saving = 153 / 0.9 * (4.18 - 2.64) = 262
  assert.equal(r.tou.monthlySaving, round((153 / 0.9) * 1.54));
  assert.equal(r.tou.paybackMonths, round(3500 / r.tou.monthlySaving, 1));
  assert.equal(r.tou.paybackLabel, formatMonths(r.tou.monthlySaving > 0 ? 3500 / r.tou.monthlySaving : 0));
  assert.ok(r.tou.fiveYearSaving > 0);
  assertCleanNumbers(r);
});

test('calcChargingCost handles zero distance and zero TOU upgrade cost', () => {
  const zero = calcChargingCost({ batteryKwh: 40, monthlyKm: 0 });
  assert.equal(zero.kwhPerMonth, 0);
  assert.equal(zero.mixCost.monthly, 0);
  assert.equal(zero.mixCost.perKm, 0);
  zero.options.forEach((o) => assert.equal(o.monthlyCost, 0));
  assert.equal(zero.tou.paybackMonths, null);
  assertCleanNumbers(zero);

  const free = calcChargingCost({ batteryKwh: 40, monthlyKm: 1000, touUpgradeCost: 0 });
  assert.equal(free.tou.paybackMonths, 0);
  assert.equal(free.tou.paybackLabel, 'ทันที');
  assertCleanNumbers(free);
});

/* ------------------------------------------------------------------ */
/* calcSolarRoi                                                       */
/* ------------------------------------------------------------------ */

test('calcSolarRoi computes monthly savings, payback and 25-year cashflow', () => {
  const r = calcSolarRoi({
    monthlyBill: 4500,
    daytimeUsageShare: 0.35,
    systemSizeKw: 5,
    evKwhPerDay: 0,
    installCost: 229000,
  });
  assert.equal(r.monthlyHomeKwh, round(4500 / 4.2, 0));
  assert.equal(r.monthlyGenerationKwh, round(5 * 4 * (365 / 12), 0));
  assert.equal(r.selfConsumedKwh, r.monthlyDaytimeKwh);
  assert.equal(r.monthlySaving, round(r.selfConsumedKwh * 4.2));
  assert.equal(r.annualSaving, round(r.monthlySaving * 12));
  assert.equal(r.paybackYears, round(229000 / r.annualSaving, 2));
  assert.ok(r.payback, 'expected a payback object');
  assert.equal(r.cashflow.length, 26);
  assert.equal(r.cashflow[0].cumulative, -229000);
  assert.equal(r.cashflow[25].cumulative, r.netProfit25);
  assert.ok(r.netProfit25 > 0);
  assert.equal(r.roiPercent25, round((r.netProfit25 / 229000) * 100, 1));
  assertCleanNumbers(r);
});

test('calcSolarRoi applies degradation and maintenance year over year', () => {
  const r = calcSolarRoi({ monthlyBill: 6000, systemSizeKw: 5, evKwhPerDay: 5, installCost: 200000 });
  assert.ok(r.cashflow[1].saving > r.cashflow[25].saving, 'savings should degrade');
  assert.equal(r.cashflow[2].saving, round(r.cashflow[1].saving * 0.995));
  assert.equal(r.cashflow[1].maintenance, 1500);
  assert.equal(r.cashflow[1].cumulative, round(-200000 + r.cashflow[1].saving - 1500));
  assertCleanNumbers(r);
});

test('calcSolarRoi caps self-consumption at the system generation', () => {
  const r = calcSolarRoi({
    monthlyBill: 100000,
    daytimeUsageShare: 1,
    systemSizeKw: 3,
    evKwhPerDay: 0,
    installCost: 149000,
  });
  assert.equal(r.selfConsumedKwh, r.monthlyGenerationKwh);
  assert.equal(r.selfConsumptionRate, 1);
  assert.equal(r.monthlySaving, round(r.monthlyGenerationKwh * 4.2));
  assertCleanNumbers(r);
});

test('calcSolarRoi returns no payback when there is nothing to offset', () => {
  const r = calcSolarRoi({ monthlyBill: 0, daytimeUsageShare: 0.35, systemSizeKw: 5, evKwhPerDay: 0, installCost: 229000 });
  assert.equal(r.monthlySaving, 0);
  assert.equal(r.annualSaving, 0);
  assert.equal(r.payback, null);
  assert.equal(r.paybackYears, null);
  assert.equal(r.paybackLabel, 'เกิน 25 ปี');
  assert.equal(r.netProfit25, round(-229000 - 1500 * 25));
  assertCleanNumbers(r);
});

test('calcSolarRoi defaults the install cost from the system size', () => {
  const three = calcSolarRoi({ monthlyBill: 3000, systemSizeKw: 3, evKwhPerDay: 0 });
  assert.equal(three.installCost, 149000);
  const five = calcSolarRoi({ monthlyBill: 3000, systemSizeKw: 5, evKwhPerDay: 0 });
  assert.equal(five.installCost, 229000);
  const ten = calcSolarRoi({ monthlyBill: 3000, systemSizeKw: 10, evKwhPerDay: 0 });
  assert.equal(ten.installCost, 399000);
  const odd = calcSolarRoi({ monthlyBill: 3000, systemSizeKw: 7, evKwhPerDay: 0 });
  assert.equal(odd.installCost, 7 * 36000);
  assertCleanNumbers(odd);
});

/* ------------------------------------------------------------------ */
/* formatting / numeric helpers                                       */
/* ------------------------------------------------------------------ */

test('formatNumber and formatThb use Thai-market grouping', () => {
  assert.equal(formatNumber(1234567), '1,234,567');
  assert.equal(formatNumber(-1234.567, 2), '-1,234.57');
  assert.equal(formatNumber(0), '0');
  assert.equal(formatNumber('not-a-number'), '0');
  assert.equal(formatNumber(999.999), '1,000');
  assert.equal(formatNumber(1234.5, 2), '1,234.50');
  assert.equal(formatThb(599900), '฿599,900');
  assert.equal(formatThb(2.5, 2), '฿2.50');
});

test('formatMonths and splitMonths convert months to Thai labels', () => {
  assert.equal(formatMonths(0), 'ทันที');
  assert.equal(formatMonths(12), '1 ปี');
  assert.equal(formatMonths(14.4), '1 ปี 2 เดือน');
  assert.equal(formatMonths(30), '2 ปี 6 เดือน');
  assert.equal(formatMonths(1), '1 เดือน');
  assert.equal(splitMonths(24.2).years, 2);
  assert.equal(splitMonths(24.2).months, 0);
  assert.equal(splitMonths(100).label, '8 ปี 4 เดือน');
  assert.equal(splitMonths(11.6).years, 1);
});

test('num, round and toBool guard against bad input', () => {
  assert.equal(num('12.5'), 12.5);
  assert.equal(num(undefined, 7), 7);
  assert.equal(num(NaN, 3), 3);
  assert.equal(round(0.1 + 0.2, 2), 0.3);
  assert.equal(round(144.444), 144.44);
  assert.equal(round(144.444, 0), 144);
  assert.equal(toBool(undefined, true), true);
  assert.equal(toBool(false, true), false);
  assert.equal(toBool('0', true), false);
  assert.equal(toBool('1', false), true);
});

/* ------------------------------------------------------------------ */
/* cross-cutting safety net                                           */
/* ------------------------------------------------------------------ */

test('every calculator output is JSON-safe for a matrix of realistic inputs', async () => {
  const { readFile } = await import('node:fs/promises');
  const dataPath = new URL('../data/vehicles.json', import.meta.url);
  const data = JSON.parse(await readFile(dataPath, 'utf8'));

  for (const ev of data.evs.slice(0, 4)) {
    for (const ice of data.ices.slice(0, 3)) {
      for (const annualKm of [0, 5000, 15000, 40000]) {
        for (const paymentMode of ['cash', 'loan']) {
          for (const includeResale of [true, false]) {
            const r = calcEvVsIce({ ev, ice, annualKm, years: 10, paymentMode, includeResale });
            assertCleanNumbers(r);
            const json = JSON.stringify(r);
            assert.ok(!/\bNaN\b/.test(json));
            assert.ok(!/undefined/.test(json));
            const v = buildVerdict(r);
            assertCleanNumbers(v);
            assert.equal(v.reasons.length, 3);
            v.reasons.forEach((reason) => assert.ok(!reason.includes('−฿')));
          }
        }
      }
    }
  }

  for (const lifestyle of LIFESTYLES) {
    const r = calcEvVsIce({ ev: data.evs[0], ice: data.ices[0], lifestyle: lifestyle.key, years: 7, paymentMode: 'loan' });
    assertCleanNumbers(r);
  }

  for (const ev of data.evs.slice(0, 4)) {
    for (const monthlyKm of [0, 400, 1200, 3000]) {
      const r = calcChargingCost({
        batteryKwh: ev.batteryKwh,
        efficiencyKwhPer100km: ev.efficiencyKwhPer100km,
        monthlyKm,
      });
      assertCleanNumbers(r);
      assert.ok(!/NaN|undefined/.test(JSON.stringify(r)));
    }
  }

  for (const systemSizeKw of [3, 5, 10, 7]) {
    for (const monthlyBill of [0, 1500, 4500, 12000]) {
      for (const evKwhPerDay of [0, 8, 30]) {
        const r = calcSolarRoi({ systemSizeKw, monthlyBill, evKwhPerDay, daytimeUsageShare: 0.35 });
        assertCleanNumbers(r);
        assert.ok(!/NaN|undefined/.test(JSON.stringify(r)));
      }
    }
  }
});

test('a realistic 12 x 10 matrix produces a mix of EV and ICE wins', async () => {
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(new URL('../data/vehicles.json', import.meta.url), 'utf8'));
  const labels = new Set();
  for (const ev of data.evs) {
    for (const ice of data.ices) {
      const r = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10 });
      labels.add(buildVerdict(r).recommendation);
      assertCleanNumbers(r);
    }
  }
  assert.ok(labels.has('ev'), 'expected at least one EV recommendation');
  assert.ok(labels.has('ice'), 'expected at least one honest ICE recommendation');
});

test('FINANCE defaults match the Thai market brief', () => {
  assert.equal(FINANCE.downPaymentPct, 15);
  assert.equal(FINANCE.loanYears, 5);
  assert.equal(FINANCE.evInterestRate, 2.49);
  assert.equal(FINANCE.iceInterestRate, 2.79);
  assert.equal(RESALE.evPctAt5Yr, 42);
  assert.equal(RESALE.icePctAt5Yr, 55);
  assert.equal(RESALE.evFloorPct, 15);
  assert.equal(RESALE.iceFloorPct, 20);
});

/* ------------------------------------------------------------------ */
/* v3 — Thai annual road tax                                          */
/* ------------------------------------------------------------------ */

test('every vehicle carries a realistic Thai annual road tax', async () => {
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(new URL('../data/vehicles.json', import.meta.url), 'utf8'));

  for (const ev of data.evs) {
    assert.equal(typeof ev.roadTaxYear, 'number', `${ev.slug} is missing roadTaxYear`);
    assert.ok(ev.roadTaxYear >= 250 && ev.roadTaxYear <= 600, `${ev.slug} EV tax out of range: ${ev.roadTaxYear}`);
  }
  for (const ice of data.ices) {
    assert.equal(typeof ice.roadTaxYear, 'number', `${ice.slug} is missing roadTaxYear`);
    assert.ok(
      ice.roadTaxYear >= 1200 && ice.roadTaxYear <= 4500,
      `${ice.slug} ICE tax out of range: ${ice.roadTaxYear}`,
    );
  }
});

test('road tax is folded into the annual fixed cost and the monthly cashflow', () => {
  const r = calcEvVsIce({
    ev: { price: 600000, efficiencyKwhPer100km: 15, insuranceYear: 24000, maintenanceYear: 0, roadTaxYear: 2400 },
    ice: { price: 600000, kmPerL: 15, fuelType: 'Gasohol 91', insuranceYear: 24000, maintenanceYear: 12000, roadTaxYear: 2400 },
    annualKm: 0,
    years: 5,
    homeSetupCost: 0,
    tariffs: freeTariffs,
  });
  assert.equal(r.ev.roadTaxPerYear, 2400);
  assert.equal(r.ice.roadTaxPerYear, 2400);
  assert.equal(r.ev.energyPerYear, 0);
  assert.equal(r.ice.energyPerYear, 0);
  assert.equal(r.ev.yearlyCost, 24000 + 0 + 2400);
  assert.equal(r.ice.yearlyCost, 24000 + 12000 + 2400);
  assert.equal(r.monthlyTotalEv, 2200);
  assert.equal(r.monthlyTotalIce, 3200);
  assertCleanNumbers(r);
});

test('a vehicle without roadTaxYear still costs what it did in v2', () => {
  const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10 });
  assert.equal(r.ev.roadTaxPerYear, 0);
  assert.equal(r.ice.roadTaxPerYear, 0);
  assert.equal(r.ev.yearlyCost, round(r.ev.energyPerYear + 25000));
  assert.equal(r.ice.yearlyCost, round(r.ice.energyPerYear + 30000));
});

/* ------------------------------------------------------------------ */
/* v3 — road trip simulator                                           */
/* ------------------------------------------------------------------ */

test('THAI_ROAD_TRIPS stores the true ONE-WAY distance for every route', () => {
  assert.equal(THAI_ROAD_TRIPS.length, 5);
  const byId = Object.fromEntries(THAI_ROAD_TRIPS.map((route) => [route.id, route]));
  assert.deepEqual(Object.keys(byId).sort(), ['chiangmai', 'huahin', 'khaoyai', 'pattaya', 'phuket']);
  /* One-way highway distances — the roundtrip multiplier lives in calcRoadTrip. */
  assert.equal(byId.pattaya.distanceKm, 150);
  assert.equal(byId.khaoyai.distanceKm, 180);
  assert.equal(byId.huahin.distanceKm, 200);
  assert.equal(byId.chiangmai.distanceKm, 700);
  assert.equal(byId.phuket.distanceKm, 850);
  assert.equal(byId.pattaya.label, 'กทม. – พัทยา');
  assert.equal(byId.chiangmai.label, 'กทม. – เชียงใหม่');
  THAI_ROAD_TRIPS.forEach((route) => {
    assert.ok(!/ไป-กลับ|เที่ยวเดียว/.test(route.label), `${route.id} label must stay direction-free`);
  });
  assert.equal(roadTripFor('nowhere').id, 'chiangmai', 'unknown route falls back to the default');
});

test('roundTrip defaults to ไป-กลับ and the ขาเดียว switch halves the distance', () => {
  const ev = { name: 'BYD Dolphin', batteryKwh: 44.9, efficiencyKwhPer100km: 14.8, dcChargingKw: 60 };
  const ice = { name: 'Toyota Yaris Ativ', kmPerL: 16.5, fuelType: 'Gasohol 91' };

  const round = calcRoadTrip({ ev, ice, routeId: 'chiangmai' });
  assert.equal(round.roundTrip, true);
  assert.equal(round.oneWayKm, 700);
  assert.equal(round.distanceKm, 1400);
  assert.equal(round.tripLabel, 'ไป-กลับ');

  const one = calcRoadTrip({ ev, ice, routeId: 'chiangmai', roundTrip: false });
  assert.equal(one.roundTrip, false);
  assert.equal(one.oneWayKm, 700);
  assert.equal(one.distanceKm, 700);
  assert.equal(one.tripLabel, 'ขาเดียว');
  assert.ok(one.iceTripCost < round.iceTripCost, 'a one-way trip must cost less fuel');

  /* Pattaya: 150 km one way → 300 km by default, exactly as the card claims. */
  const pattaya = calcRoadTrip({ ev, ice, routeId: 'pattaya' });
  assert.equal(pattaya.distanceKm, 300);
  assert.equal(calcRoadTrip({ ev, ice, routeId: 'pattaya', roundTrip: false }).distanceKm, 150);
});

test('a typed distance overrides the preset and obeys the trip mode', () => {
  const ev = { name: 'BYD Dolphin', batteryKwh: 44.9, efficiencyKwhPer100km: 14.8, dcChargingKw: 60 };
  const ice = { name: 'Toyota Yaris Ativ', kmPerL: 16.5, fuelType: 'Gasohol 91' };

  const custom = calcRoadTrip({ ev, ice, routeId: 'pattaya', customKm: 400 });
  assert.equal(custom.customKm, true);
  assert.equal(custom.oneWayKm, 400);
  assert.equal(custom.distanceKm, 800);

  const customOne = calcRoadTrip({ ev, ice, routeId: 'pattaya', customKm: 400, roundTrip: false });
  assert.equal(customOne.distanceKm, 400);

  /* Out-of-range typing falls back to the preset instead of inventing a trip. */
  const tooSmall = calcRoadTrip({ ev, ice, routeId: 'pattaya', customKm: ROAD_TRIP_CUSTOM_MIN - 1 });
  assert.equal(tooSmall.customKm, false);
  assert.equal(tooSmall.distanceKm, 300);
  const tooBig = calcRoadTrip({ ev, ice, routeId: 'pattaya', customKm: ROAD_TRIP_CUSTOM_MAX + 1 });
  assert.equal(tooBig.customKm, false);
  const atMax = calcRoadTrip({ ev, ice, routeId: 'pattaya', customKm: ROAD_TRIP_CUSTOM_MAX, roundTrip: false });
  assert.equal(atMax.customKm, true);
  assert.equal(atMax.distanceKm, 2000);
});

test('a long-range EV reaches Pattaya round trip without a single stop', () => {
  const ev = { name: 'Tesla Model 3', batteryKwh: 60, efficiencyKwhPer100km: 14, dcChargingKw: 170 };
  const ice = { name: 'Toyota Yaris Ativ', kmPerL: 16.5, fuelType: 'Gasohol 91' };
  const r = calcRoadTrip({ ev, ice, routeId: 'pattaya' });

  assert.equal(r.distanceKm, 300);
  assert.equal(r.realWorldRangeKm, 364);
  assert.equal(r.firstLegKm, 309); // 85% of the real-world range
  assert.equal(r.stops, 0);
  assert.equal(r.chargeMinutes, 0);
  assert.equal(r.publicKwh, 0, 'a 0-stop trip is charged entirely at home');
  assert.ok(r.evTripCost > 0);
  assert.ok(r.iceTripCost > r.evTripCost);
  assertCleanNumbers(r);
});

test('Chiang Mai and Phuket need multiple DC stops with real charging minutes', () => {
  const ev = { name: 'BYD Dolphin', batteryKwh: 44.9, efficiencyKwhPer100km: 14.8, dcChargingKw: 60 };
  const ice = { name: 'Toyota Yaris Ativ', kmPerL: 16.5, fuelType: 'Gasohol 91' };
  const cma = calcRoadTrip({ ev, ice, routeId: 'chiangmai' });
  const phuket = calcRoadTrip({ ev, ice, routeId: 'phuket' });

  // 258 km real-world range -> 219 km on the home charge, then 168 km per DC stop
  assert.equal(cma.realWorldRangeKm, 258);
  assert.equal(cma.firstLegKm, 219);
  assert.equal(cma.nextLegKm, 168);
  assert.equal(cma.distanceKm, 1400, 'Chiang Mai is 1,400 km round trip');
  assert.equal(cma.stops, Math.ceil((1400 - 258 * 0.85) / (258 * 0.65)));
  assert.equal(cma.stops, 8);
  assert.equal(phuket.distanceKm, 1700);
  assert.equal(phuket.stops, 9);
  assert.ok(phuket.stops > cma.stops);
  assert.equal(cma.chargeMinutes, cma.stops * cma.dc20to80Min);
  assert.equal(cma.chargeMinutes, 288);
  assert.equal(cma.needsStops, true);

  /* The same trip on a one-way basis needs three stops, not eight. */
  const oneWay = calcRoadTrip({ ev, ice, routeId: 'chiangmai', roundTrip: false });
  assert.equal(oneWay.stops, 3);
  assert.equal(oneWay.chargeMinutes, 108);
  assertCleanNumbers(cma);
  assertCleanNumbers(phuket);
});

test('the trip cost splits home charging from public DC and keeps the EV cheaper', () => {
  const ev = { name: 'BYD Dolphin', batteryKwh: 44.9, efficiencyKwhPer100km: 14.8, dcChargingKw: 60 };
  const ice = { name: 'Toyota Yaris Ativ', kmPerL: 16.5, fuelType: 'Gasohol 91' };
  const r = calcRoadTrip({ ev, ice, routeId: 'chiangmai', energyRates: { home: 2.6, publicDc: 7.5 } });

  assert.equal(r.kwhUsed, round((1400 * 14.8) / 100, 1));
  assert.equal(round(r.homeKwh + r.publicKwh, 1), r.kwhUsed);
  assert.ok(r.publicKwh > r.homeKwh, 'most of a 1,400 km trip is public DC');
  assert.ok(r.evTripCost > r.evHomeCost && r.evTripCost > r.evPublicCost);
  assert.ok(Math.abs(r.evTripCost - (r.evHomeCost + r.evPublicCost)) <= 1);
  assert.ok(r.iceTripCost > 0);
  assert.ok(Math.abs(r.tripSaving - (r.iceTripCost - r.evTripCost)) <= 1);
  assert.ok(r.tripSaving > 0, 'the EV must be cheaper on a long highway trip');
  assert.ok(r.evCostPerKm < r.iceCostPerKm);
  assert.equal(r.homeRate, 2.6);
  assert.equal(r.publicRate, 7.5);
  assertCleanNumbers(r);
});

test('calcRoadTrip survives missing specs and a zero-range EV', () => {
  const bare = calcRoadTrip({ routeId: 'phuket' });
  assert.equal(bare.distanceKm, 1700);
  assert.equal(bare.realWorldRangeKm, 0);
  assert.equal(bare.stops, 0, 'an unknown range must not invent stops');
  assert.equal(bare.chargeMinutes, 0);
  assertCleanNumbers(bare);

  const noFuel = calcRoadTrip({ ev: { batteryKwh: 44.9, efficiencyKwhPer100km: 14.8 }, routeId: 'huahin', fuelPrice: 0 });
  assert.equal(noFuel.iceTripCost, 0);
  assert.ok(noFuel.tripSaving <= 0);
  assert.equal(noFuel.costRatio, 0);
  assertCleanNumbers(noFuel);
});

/* ------------------------------------------------------------------ */
/* v3 — hybrid shortcut helpers                                       */
/* ------------------------------------------------------------------ */

test('hevSuggestion points at the closest-priced hybrid, never at the car itself', async () => {
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(new URL('../data/vehicles.json', import.meta.url), 'utf8'));
  const yaris = data.ices.find((v) => v.slug === 'toyota-yaris-ativ');
  const city = data.ices.find((v) => v.slug === 'honda-city-ehev');

  assert.equal(isHybridVehicle(yaris), false);
  assert.equal(isHybridVehicle(city), true);
  /* v6.0: the ฿719,000 Yaris Ativ HEV is now the nearest hybrid to a ฿549,000
     Yaris Ativ, so the shortcut got sharper — not just wider. */
  assert.equal(hevSuggestion(data.ices, yaris).slug, 'toyota-yaris-ativ-hev');
  assert.equal(hevSuggestion(data.ices, city), null, 'a hybrid must not suggest itself');

  /* Every new Phase-2 hybrid and PHEV is recognised as a hybrid target. */
  for (const slug of ['toyota-yaris-ativ-hev', 'honda-accord-ehev', 'byd-sealion-6-dmi']) {
    const car = data.ices.find((v) => v.slug === slug);
    assert.ok(car, `missing ${slug}`);
    assert.equal(isHybridVehicle(car), true, `${slug} must count as a hybrid`);
    assert.equal(hevSuggestion(data.ices, car), null, `${slug} must not suggest itself`);
  }

  for (const ice of data.ices) {
    if (isHybridVehicle(ice)) continue;
    const suggestion = hevSuggestion(data.ices, ice);
    assert.ok(suggestion && suggestion.slug !== ice.slug, `${ice.slug} needs a hybrid suggestion`);
  }
});

test('hevSwitchSuggestion anchors the chip to the EV price, not the ICE', async () => {
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(new URL('../data/vehicles.json', import.meta.url), 'utf8'));
  const ices = data.ices;
  const dolphin = data.evs.find((v) => v.slug === 'byd-dolphin');
  const atto = data.evs.find((v) => v.slug === 'byd-atto-3');
  const yaris = ices.find((v) => v.slug === 'toyota-yaris-ativ');
  const city = ices.find((v) => v.slug === 'honda-city-ehev');
  const yarisCross = ices.find((v) => v.slug === 'toyota-yaris-cross-hev');

  /* ฿599,900 EV → the new ฿719,000 Yaris Ativ HEV is the nearest hybrid … */
  assert.equal(hevSwitchSuggestion(ices, { ev: dolphin, ice: yaris }).slug, 'toyota-yaris-ativ-hev');
  /* … but ฿899,900 EV → the ฿899,000 Yaris Cross HEV is nearer, so it must move. */
  assert.equal(hevSwitchSuggestion(ices, { ev: atto, ice: yaris }).slug, 'toyota-yaris-cross-hev');
  assert.equal(hevSwitchSuggestion(ices, { ev: atto, ice: city }).slug, 'toyota-yaris-cross-hev');
  /* Already comparing that hybrid → no chip at all. */
  assert.equal(hevSwitchSuggestion(ices, { ev: atto, ice: yarisCross }), null);
  assert.equal(
    hevSwitchSuggestion(ices, { ev: dolphin, ice: ices.find((v) => v.slug === 'toyota-yaris-ativ-hev') }),
    null,
  );
  /* The old City e:HEV pair is no longer the closest hybrid, so it now shows one. */
  assert.equal(hevSwitchSuggestion(ices, { ev: dolphin, ice: city }).slug, 'toyota-yaris-ativ-hev');

  /* Brute force: every EV gets the genuinely closest hybrid. */
  const hybrids = ices.filter((v) => isHybridVehicle(v));
  for (const ev of data.evs) {
    const target = hevSwitchSuggestion(ices, { ev, ice: yaris });
    assert.ok(target, `${ev.slug} needs a hybrid chip`);
    const best = Math.min(...hybrids.map((v) => Math.abs(v.price - ev.price)));
    assert.equal(
      Math.abs(target.price - ev.price),
      best,
      `${ev.slug} must get the closest-priced hybrid (${target.name})`,
    );
  }

  /* The price helper never offers the car already selected, even as a fallback. */
  const excluded = closestHevToPrice(ices, city.price, city.slug);
  assert.ok(excluded && excluded.slug !== city.slug);
  assert.equal(closestHevToPrice([], 800000), null, 'no hybrids → no suggestion');
});

/* ------------------------------------------------------------------ */
/* v4 Wave 2 — DC charging network comparator                         */
/* ------------------------------------------------------------------ */

const dcSpec = { batteryKwh: 50, dcChargingKw: 50, efficiencyKwhPer100km: 16, startSoc: 20, targetSoc: 80 };

test('DC_NETWORKS lists the six Thai networks with peak and off-peak rates', () => {
  assert.equal(DC_NETWORKS.length, 6);
  const names = DC_NETWORKS.map((network) => network.name);
  for (const expected of [
    'PTT EV Station PluZ',
    'PEA VOLTA',
    'Elexa',
    'ReverSharger',
    'Tesla Supercharger',
    'EA Anywhere',
  ]) {
    assert.ok(names.includes(expected), `missing network ${expected}`);
  }
  const keys = DC_NETWORKS.map((network) => network.key);
  assert.equal(new Set(keys).size, keys.length, 'network keys must be unique');
  DC_NETWORKS.forEach((network) => {
    assert.ok(network.peakRate > 0, `${network.name} needs a peak rate`);
    assert.ok(network.offPeakRate > 0, `${network.name} needs an off-peak rate`);
    assert.ok(
      network.peakRate >= network.offPeakRate,
      `${network.name} must not be cheaper at peak`,
    );
    assert.ok(network.maxKw > 0 && network.note.length > 10);
  });
  assert.deepEqual(
    DC_PERIODS.map((period) => period.key),
    ['peak', 'offpeak'],
  );
});

test('calculateDcNetworks ranks every network cheapest first with one winner', () => {
  const r = calculateDcNetworks({ ...dcSpec, period: 'peak' });
  assert.equal(r.networks.length, DC_NETWORKS.length);
  assert.equal(r.networkCount, DC_NETWORKS.length);
  r.networks.forEach((network, index) => {
    assert.equal(network.rank, index + 1);
    assert.ok(network.name.length > 0);
    assert.ok(network.operator.length > 0);
    assert.ok(network.power.length > 0);
  });
  for (let i = 1; i < r.networks.length; i += 1) {
    assert.ok(
      r.networks[i].cost >= r.networks[i - 1].cost,
      'networks must be sorted from cheapest to most expensive',
    );
  }
  assert.equal(r.networks.filter((network) => network.isCheapest).length, 1);
  assert.equal(r.networks[0].isCheapest, true);
  assert.equal(r.cheapest.key, r.networks[0].key);
  assert.equal(r.priciest.key, r.networks[r.networks.length - 1].key);
  assert.equal(r.cheapestName, r.cheapest.name);
  assert.ok(r.spread >= 0);
  assert.equal(r.spread, r.priciest.cost - r.cheapest.cost);
});

test('DC energy adds the ~8% charging loss on top of what reaches the battery', () => {
  const r = calculateDcNetworks(dcSpec);
  assert.equal(r.energyToBatteryKwh, 30, '50 kWh x 60% = 30 kWh into the battery');
  assert.ok(Math.abs(r.energyFromGridKwh - 30 / 0.92) < 0.1, 'billed energy must include the loss');
  assert.ok(Math.abs(r.lossKwh - (r.energyFromGridKwh - r.energyToBatteryKwh)) < 0.2);
  assert.equal(r.lossPct, 8);
  r.networks.forEach((network) => {
    assert.ok(
      Math.abs(network.cost - r.energyFromGridKwh * network.rate) <= 1,
      `${network.name} must be billed on the metered kWh`,
    );
    assert.ok(network.cost > 0 && network.costPerKm > 0);
  });
  assert.ok(r.chargeKm > 0);
});

test('DC peak rates cost more than off-peak for every network', () => {
  const peak = calculateDcNetworks({ ...dcSpec, period: 'peak' });
  const off = calculateDcNetworks({ ...dcSpec, period: 'offpeak' });
  assert.equal(peak.period, 'peak');
  assert.equal(off.period, 'offpeak');
  assert.ok(peak.periodLabel !== off.periodLabel);

  DC_NETWORKS.forEach((definition) => {
    const p = peak.networks.find((network) => network.key === definition.key);
    const o = off.networks.find((network) => network.key === definition.key);
    assert.ok(p.rate >= o.rate, `${definition.name} peak rate must not be lower`);
    assert.ok(p.cost >= o.cost, `${definition.name} peak session must not be cheaper`);
    assert.equal(p.peakRate, definition.peakRate);
    assert.equal(p.offPeakRate, definition.offPeakRate);
  });
  assert.ok(off.cheapest.cost <= peak.cheapest.cost);
  assert.ok(off.priciest.cost <= peak.priciest.cost);
});

test("DC charging time is capped by the car's own DC rating, not the stall", () => {
  const slow = calculateDcNetworks({ ...dcSpec, dcChargingKw: 50 });
  const fast = calculateDcNetworks({ ...dcSpec, dcChargingKw: 250 });
  assert.equal(new Set(slow.networks.map((network) => network.minutes)).size, 1);
  const teslaSlow = slow.networks.find((network) => network.key === 'tesla');
  const teslaFast = fast.networks.find((network) => network.key === 'tesla');
  assert.ok(teslaFast.minutes < teslaSlow.minutes, 'a 250 kW car charges faster at a 250 kW stall');
  assert.ok(teslaFast.minutes >= 5);
  assert.ok(slow.networks.every((network) => network.minutes >= 5));
});

test('calculateDcNetworks normalises reversed SoC values and survives empty inputs', () => {
  const reversed = calculateDcNetworks({ ...dcSpec, startSoc: 90, targetSoc: 10 });
  assert.equal(reversed.startSoc, 10);
  assert.equal(reversed.targetSoc, 90);
  assert.equal(reversed.socDelta, 80);
  assertCleanNumbers(reversed, 'dc-reversed');

  const zero = calculateDcNetworks({ batteryKwh: 0, dcChargingKw: 0, startSoc: 20, targetSoc: 80 });
  assert.equal(zero.energyToBatteryKwh, 0);
  assert.equal(zero.energyFromGridKwh, 0);
  assert.equal(zero.chargeKm, 0);
  zero.networks.forEach((network) => {
    assert.equal(network.cost, 0);
    assert.equal(network.costPerKm, 0);
    assert.equal(network.minutes, 0);
  });
  assertCleanNumbers(zero, 'dc-zero');
});

test('calculateDcNetworks accepts a custom network list', () => {
  const custom = calculateDcNetworks({
    ...dcSpec,
    networks: [
      { key: 'cheap', name: 'Cheap Co', operator: 'A', power: '50 kW', maxKw: 50, peakRate: 5, offPeakRate: 4 },
      { key: 'dear', name: 'Dear Co', operator: 'B', power: '100 kW', maxKw: 100, peakRate: 9, offPeakRate: 8 },
    ],
  });
  assert.equal(custom.networks.length, 2);
  assert.equal(custom.cheapest.key, 'cheap');
  assert.equal(custom.priciest.key, 'dear');
  assert.ok(
    custom.networks[1].cost > custom.networks[0].cost,
    'the dearer network must cost more',
  );
});

/* ------------------------------------------------------------------ */
/* v4 Wave 2 — used EV & battery SoH calculator                       */
/* ------------------------------------------------------------------ */

test('calculateUsedEvTco defaults to a 68% asking price and a 5-year horizon', () => {
  const r = calculateUsedEvTco({ ev: evSpec, ice: iceSpec });
  assert.equal(r.years, 5);
  assert.equal(r.years, USED_EV_DEFAULTS.years);
  assert.equal(r.soh, USED_EV_DEFAULTS.soh);
  assert.equal(r.askingPrice, Math.round((evSpec.price * 68) / 100));
  assert.equal(r.askingPricePct, 68);
  assert.equal(r.newPrice, evSpec.price);
  assert.equal(r.annualKm, 15000);
});

test('the used asking price is clamped to the new-car price', () => {
  const r = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, askingPrice: evSpec.price * 3 });
  assert.equal(r.askingPrice, evSpec.price);
  const cheap = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, askingPrice: 250000 });
  assert.equal(cheap.askingPrice, 250000);
});

test('SoH scales the real-world range down from the new-car figure', () => {
  const baseRange = evRealWorldRangeKm(evSpec);
  const r = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, soh: 80 });
  assert.equal(r.newRangeKm, baseRange);
  assert.equal(r.realRangeKm, Math.round((baseRange * 80) / 100));
  assert.equal(r.rangeLossKm, baseRange - r.realRangeKm);
  assert.ok(r.rangeLossKm > 0);

  const healthy = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, soh: 100 });
  assert.equal(healthy.realRangeKm, baseRange);
  assert.equal(healthy.rangeLossKm, 0);
});

test('battery risk is priced only when out of warranty or below 85% SoH', () => {
  const covered = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, soh: 92, warrantyYears: 6 });
  assert.equal(covered.battery.covered, true);
  assert.equal(covered.battery.applies, false);
  assert.equal(covered.battery.buffer, 0);
  assert.equal(covered.battery.riskProbabilityPct, 0);

  const lowSoh = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, soh: 80, warrantyYears: 6 });
  assert.equal(lowSoh.battery.lowSoh, true);
  assert.equal(lowSoh.battery.applies, true);
  assert.ok(lowSoh.battery.buffer > 0);
  assert.equal(lowSoh.battery.exposureYears, 0);

  const shortWarranty = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, soh: 92, warrantyYears: 2 });
  assert.equal(shortWarranty.battery.outOfWarranty, true);
  assert.equal(shortWarranty.battery.exposureYears, 3);
  assert.ok(shortWarranty.battery.buffer > 0);

  const worst = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, soh: 75, warrantyYears: 1 });
  assert.ok(worst.battery.buffer > shortWarranty.battery.buffer);
  assert.equal(worst.battery.replacementCost, evSpec.batteryKwh * BATTERY.costPerKwh);
  assert.ok(worst.battery.riskProbabilityPct <= 70);
  assert.equal(worst.verdict.code, 'risk');
  assert.equal(worst.verdict.label, USED_EV_VERDICTS.risk);
});

test('the battery buffer lands inside the five-year used-car total', () => {
  const r = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, soh: 78, warrantyYears: 1 });
  const parts =
    r.used.depreciation +
    r.used.energy +
    r.used.maintenance +
    r.used.insurance +
    r.used.roadTax +
    r.used.install +
    r.used.batteryBuffer;
  assert.equal(r.used.total, parts);
  assert.equal(r.used.batteryBuffer, r.battery.buffer);
  assert.ok(r.used.batteryBuffer > 0);
  assert.ok(r.used.total > r.used.depreciation);
});

test('used, brand new and ICE columns all add up and answer the comparison', () => {
  const r = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, soh: 92, warrantyYears: 6 });
  ['used', 'new', 'ice'].forEach((key) => {
    const column = r[key];
    const parts =
      column.depreciation +
      column.energy +
      column.maintenance +
      column.insurance +
      column.roadTax +
      column.install +
      column.batteryBuffer;
    assert.equal(column.total, parts, `${key} total must equal its parts`);
    assert.ok(column.total > 0);
    assert.ok(column.perMonth > 0);
    assert.ok(column.costPerKm > 0);
  });
  assert.equal(r.differenceVsNew, r.new.total - r.used.total);
  assert.equal(r.differenceVsIce, r.ice.total - r.used.total);
  assert.equal(r.cheapestKey, 'used');
  assert.equal(r.verdict.code, 'used');
  assert.equal(r.verdict.label, USED_EV_VERDICTS.used);
  assert.equal(r.verdict.reasons.length, 3);
  r.verdict.reasons.forEach((reason) => assert.ok(reason.length > 20));
});

test('a used EV can lose to the cheaper benchmark, flipping the verdict', () => {
  const r = calculateUsedEvTco({
    ev: evSpec,
    ice: iceSpec,
    askingPrice: evSpec.price,
    soh: 95,
    warrantyYears: 8,
    annualKm: 5000,
    lifestyle: 'condo',
  });
  assert.equal(r.cheapestKey, 'ice');
  assert.equal(r.verdict.code, 'new');
  assert.equal(r.verdict.label, USED_EV_VERDICTS.new);
  assert.ok(r.differenceVsNew < 0, 'the used car is dearer than a brand new one here');
  assert.ok(r.verdict.summary.includes(iceSpec.name));
});

test('charging lifestyle moves the used EV energy bill and setup cost', () => {
  const home = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, lifestyle: 'house-tou' });
  const normal = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, lifestyle: 'house-normal' });
  const condo = calculateUsedEvTco({ ev: evSpec, ice: iceSpec, lifestyle: 'condo' });
  assert.ok(home.energyYear < normal.energyYear, 'TOU must beat the normal meter');
  assert.ok(normal.energyYear < condo.energyYear, 'public DC must be the dearest');
  assert.ok(condo.used.total > home.used.total);
  assert.equal(home.homeSetupCost, lifestyleFor('house-tou').homeSetupCost);
  assert.equal(condo.homeSetupCost, 0);
  assert.equal(condo.lifestyle.key, 'condo');
});

test('used EV insurance scales with the price actually paid', () => {
  const r = calculateUsedEvTco({ ev: evSpec, ice: iceSpec });
  assert.ok(r.used.insurancePerYear < r.new.insurancePerYear);
  assert.ok(r.used.insurancePerYear > 0);
  assert.ok(r.used.maintenancePerYear >= evSpec.maintenanceYear, 'older cars cost a little more to keep');
});

test('both new calculators stay JSON-safe across a realistic input matrix', () => {
  for (const soh of [60, 75, 85, 92, 100]) {
    for (const warranty of [0, 2, 6]) {
      const r = calculateUsedEvTco({
        ev: evSpec,
        ice: iceSpec,
        soh,
        warrantyYears: warranty,
        annualKm: 20000,
        ageYears: 4,
      });
      assertCleanNumbers(r, `used-${soh}-${warranty}`);
      assert.ok(r.used.total > 0);
      assert.ok(['used', 'new', 'risk'].includes(r.verdict.code));
    }
  }
  for (const [from, to] of [
    [0, 100],
    [20, 80],
    [80, 20],
    [50, 50],
  ]) {
    const r = calculateDcNetworks({
      batteryKwh: 77,
      dcChargingKw: 150,
      startSoc: from,
      targetSoc: to,
      period: to > from ? 'offpeak' : 'peak',
    });
    assertCleanNumbers(r, `dc-${from}-${to}`);
    assert.equal(r.networks.length, DC_NETWORKS.length);
  }
});

/* ------------------------------------------------------------------ */
/* P0 Quality-First regression tests                                  */
/* ------------------------------------------------------------------ */

test('P0 factual accuracy: TOU on-peak is 5.80, DC efficiency is 0.92 (8% loss), Elexa is EGAT', () => {
  assert.equal(TARIFFS.onPeak, 5.8);
  assert.equal(DC_CHARGE_EFFICIENCY, 0.92);
  assert.equal(DC_CHARGE_LOSS, 0.08);
  assert.equal(round(1 - DC_CHARGE_EFFICIENCY, 2), DC_CHARGE_LOSS);

  const elexa = DC_NETWORKS.find((n) => n.key === 'elexa');
  assert.ok(elexa, 'Elexa must exist in DC_NETWORKS');
  assert.equal(elexa.operator, 'กฟผ. (EGAT)');
  assert.ok(!elexa.operator.includes('การไฟฟ้านครหลวง'));
});

test('isIndexablePair filters pickups, extreme price gaps (>1.75x), and hatchback-vs-7-seat-MPV', async () => {
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(new URL('../data/vehicles.json', import.meta.url), 'utf8'));
  const ev = (slug) => data.evs.find((v) => v.slug === slug);
  const ice = (slug) => data.ices.find((v) => v.slug === slug);

  // Sensible pairs: indexable
  assert.equal(isIndexablePair(ev('byd-dolphin'), ice('toyota-yaris-ativ')), true);
  assert.equal(isIndexablePair(ev('byd-atto-3'), ice('honda-hrv-ehev')), true);
  assert.equal(isIndexablePair(ev('byd-atto-3'), ice('mitsubishi-xpander')), true);
  assert.equal(isIndexablePair(ev('tesla-model-y'), ice('honda-crv-ehev')), true);
  assert.equal(isIndexablePair(ev('byd-m6'), ice('mitsubishi-xpander')), true);
  assert.equal(isIndexablePair(ev('byd-m6'), ice('toyota-veloz')), true);
  assert.equal(isIndexablePair(ev('byd-seal'), ice('honda-civic-ehev')), true);
  assert.equal(isIndexablePair(ev('tesla-model-3'), ice('honda-civic-ehev')), true);

  // Pickups: excluded
  assert.equal(isIndexablePair(ev('neta-v-ii'), ice('mitsubishi-triton')), false);
  assert.equal(isIndexablePair(ev('byd-atto-3'), ice('isuzu-dmax')), false);

  // Extreme price gap (> 1.75x): excluded
  assert.equal(isIndexablePair(ev('tesla-model-3'), ice('toyota-yaris-ativ')), false);
  assert.equal(isIndexablePair(ev('tesla-model-y'), ice('nissan-almera')), false);
  assert.equal(isIndexablePair(ev('neta-v-ii'), ice('toyota-camry-hev')), false);

  // 7-seat MPV with small hatchback/eco EV: excluded
  assert.equal(isIndexablePair(ev('byd-dolphin'), ice('mitsubishi-xpander')), false);
  assert.equal(isIndexablePair(ev('byd-dolphin'), ice('toyota-veloz')), false);
  assert.equal(isIndexablePair(ev('neta-v-ii'), ice('mitsubishi-xpander')), false);
});

/* ------------------------------------------------------------------ */
/* v6.0 Phase 2 — showroom loans, promos, tiers, filters, road trips  */
/* ------------------------------------------------------------------ */

test('editable loan rates: a 0% campaign and a custom rate both price correctly', () => {
  const zero = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    years: 5,
    paymentMode: 'loan',
    evInterestRate: 0,
    iceInterestRate: 0,
  });
  assert.equal(zero.loan.ev.interestAllTerm, 0, '0% means zero interest on the EV');
  assert.equal(zero.loan.ice.interestAllTerm, 0, '0% means zero interest on the ICE');
  assert.equal(zero.loan.ev.financed, 510000);
  assert.equal(zero.loan.ev.monthlyPayment, round(510000 / 60));
  assert.equal(zero.loan.ev.monthlyPayment, 8500);

  const custom = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    years: 5,
    paymentMode: 'loan',
    evInterestRate: 1.99,
    iceInterestRate: 3.5,
  });
  assert.equal(custom.finance.evInterestRate, 1.99);
  assert.equal(custom.finance.iceInterestRate, 3.5);
  assert.equal(custom.loan.ev.interestAllTerm, round((510000 * 1.99 * 5) / 100, 2));
  assert.equal(custom.loan.ice.interestAllTerm, round((425000 * 3.5 * 5) / 100, 2));

  /* A higher rate must cost more, and the two rates stay independent. */
  const dearer = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5, paymentMode: 'loan', evInterestRate: 5 });
  assert.ok(dearer.loan.ev.interestAllTerm > custom.loan.ev.interestAllTerm);
  assert.equal(dearer.loan.ice.interestAllTerm, round((425000 * FINANCE.iceInterestRate * 5) / 100));
  assertCleanNumbers(dearer);
  assertCleanNumbers(zero);
});

test('the down payment percentage produces the baht figure the preview shows', () => {
  for (const pct of [0, 15, 20, 40]) {
    const r = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5, paymentMode: 'loan', downPaymentPct: pct });
    assert.equal(r.loan.ev.downPayment, round((600000 * pct) / 100));
    assert.equal(r.loan.ice.downPayment, round((500000 * pct) / 100));
    assert.equal(r.loan.ev.downPayment + r.loan.ev.financed, 600000);
    assert.equal(r.loan.ice.downPayment + r.loan.ice.financed, 500000);
  }
  const def = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5, paymentMode: 'loan' });
  assert.equal(def.loan.ev.downPayment, round((600000 * FINANCE.downPaymentPct) / 100));
  assert.equal(def.loan.ice.downPayment, round((500000 * FINANCE.downPaymentPct) / 100));
});

test('free 1st-year EV insurance removes exactly one year of premium', () => {
  const base = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10 });
  const free = calcEvVsIce({ ev: evSpec, ice: iceSpec, annualKm: 15000, years: 10, freeEvIns1: true });

  assert.equal(free.promos.freeEvIns1, true);
  assert.equal(free.promos.freeEvInsValue, evSpec.insuranceYear);
  assert.equal(free.ev.insuranceYear1, 0);
  assert.equal(free.ev.insurancePerYear, evSpec.insuranceYear, 'year 2 onward still pays the premium');

  /* Every year sits exactly one premium below the no-promo run. */
  for (const year of [1, 2, 5, 10]) {
    assert.equal(
      base.ev.cumulative[year] - free.ev.cumulative[year],
      evSpec.insuranceYear,
      'year ' + year + ' must drop by one premium',
    );
  }
  assert.equal(
    base.netCostIce - base.netCostEv - (free.netCostIce - free.netCostEv),
    -evSpec.insuranceYear,
  );
  assert.ok(free.monthlyTotalEv < base.monthlyTotalEv, 'the year-1 monthly cashflow must drop');
  assert.equal(base.monthlyTotalIce, free.monthlyTotalIce, 'the ICE has no such promo');
  assert.equal(free.promos.freeWallbox, false);
  assertCleanNumbers(free);
});

test('free Wallbox zeroes the home setup cost and nothing else', () => {
  const base = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10 });
  const free = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, freeWallbox: true });

  assert.equal(base.homeSetupCost, 25000);
  assert.equal(free.homeSetupCost, 0);
  assert.equal(free.homeSetupCostStandard, 25000, 'the standard price is still reported');
  assert.equal(free.promos.freeWallboxValue, 25000);
  assert.equal(free.ev.cumulative[0], 600000);
  assert.equal(base.ev.cumulative[0], 625000);
  /* A condo already has no install cost, so the promo is worth nothing there. */
  const condo = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, lifestyle: 'condo', freeWallbox: true });
  assert.equal(condo.promos.freeWallboxValue, 0);
  assertCleanNumbers(free);
});

test('cash discounts come off the sticker price before down payment, loan and TCO', () => {
  const r = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    years: 5,
    paymentMode: 'loan',
    evCashDiscount: 50000,
    iceCashDiscount: 20000,
  });
  assert.equal(r.ev.listPrice, 600000);
  assert.equal(r.ev.cashDiscount, 50000);
  assert.equal(r.ev.price, 550000);
  assert.equal(r.ice.price, 480000);
  assert.equal(r.cashDiscount.ev, 50000);
  assert.equal(r.cashDiscount.ice, 20000);
  assert.equal(r.loan.ev.downPayment, round((550000 * FINANCE.downPaymentPct) / 100));
  assert.equal(r.loan.ev.financed, 550000 - r.loan.ev.downPayment);
  assert.equal(r.evResaleValue, round((550000 * r.ev.resalePct) / 100));

  /* A discount can never exceed the sticker price. */
  const silly = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5, evCashDiscount: 9999999 });
  assert.equal(silly.ev.price, 0);
  assert.equal(silly.ev.cashDiscount, 600000);

  /* An explicit zero discount is identical to passing nothing at all. */
  const plain = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5 });
  const zero = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5, evCashDiscount: 0 });
  assert.equal(plain.netCostEv, zero.netCostEv);
  assert.equal(plain.promos.any, false);
  assertCleanNumbers(r);
});

test('promos report one combined baht total the reader can verify', () => {
  const r = calcEvVsIce({
    ev: evSpec,
    ice: iceSpec,
    years: 5,
    freeEvIns1: true,
    freeWallbox: true,
    evCashDiscount: 30000,
    iceCashDiscount: 10000,
  });
  assert.equal(r.promos.any, true);
  assert.equal(r.promos.totalValue, evSpec.insuranceYear + 25000 + 30000 + 10000);
  assert.equal(r.promos.evCashDiscount, 30000);
  assert.equal(r.promos.iceCashDiscount, 10000);
  assertCleanNumbers(r);
});

test('the 4th preset charges a condo AC meter at 5.50 and installs nothing', () => {
  const tou = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, lifestyle: 'house-tou' });
  const normal = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, lifestyle: 'house-normal' });
  const condoAc = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, lifestyle: 'condo-ac' });
  const condoDc = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 10, lifestyle: 'condo' });

  assert.equal(condoAc.lifestyle.key, 'condo-ac');
  assert.equal(condoAc.lifestyle.primaryRate, 'normal');
  assert.equal(condoAc.electricityRate.standard, 5.5);
  assert.equal(condoAc.electricityRate.effective, 5.5);
  assert.equal(condoAc.electricityRate.overridden, false);
  assert.equal(condoAc.homeSetupCost, 0);
  assert.equal(condoAc.lifestyle.mix.normal, 0.85);
  assert.equal(condoAc.lifestyle.mix.publicDc, 0.15);

  /* Cheap to expensive home charging: TOU < normal meter < condo AC < pure DC. */
  assert.ok(tou.ev.energyPerYear < normal.ev.energyPerYear);
  assert.ok(normal.ev.energyPerYear < condoAc.ev.energyPerYear);
  assert.ok(condoAc.ev.energyPerYear < condoDc.ev.energyPerYear);
  assertCleanNumbers(condoAc);
});

test('the electricity rate override edits whichever tariff the preset pays', () => {
  const cases = [
    ['house-tou', 'offPeak', 2.64],
    ['house-normal', 'normal', 4.18],
    ['condo-ac', 'normal', 5.5],
    ['condo', 'publicDc', 7.5],
  ];
  for (const [key, rateKey, standard] of cases) {
    const base = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5, lifestyle: key });
    assert.equal(base.electricityRate.key, rateKey, key + ' must edit ' + rateKey);
    assert.equal(base.electricityRate.standard, standard);
    assert.equal(base.electricityRate.overridden, false);

    const cheap = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5, lifestyle: key, electricityRate: 1 });
    assert.equal(cheap.electricityRate.effective, 1);
    assert.equal(cheap.electricityRate.overridden, true);
    assert.equal(cheap.tariffs[rateKey], 1);
    assert.ok(cheap.ev.energyPerYear < base.ev.energyPerYear, key + ' must get cheaper');
  }

  /* Free home electricity is a legitimate (if unreal) override, not a
     divide-by-zero — the 15% public-DC share is still billed. */
  const base5 = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5 });
  const free = calcEvVsIce({ ev: evSpec, ice: iceSpec, years: 5, electricityRate: 0 });
  assert.equal(free.tariffs.offPeak, 0);
  assert.ok(free.ev.energyPerYear > 0, 'public DC still costs money');
  assert.ok(free.ev.energyPerYear < base5.ev.energyPerYear);
  assertCleanNumbers(free);
});

test('brand-tier resale: Toyota keeps far more than NETA at 5 and 10 years', () => {
  const toyota = { ...iceSpec, name: 'Toyota Hilux Revo', resale5Yr: 0.6, resale10Yr: 0.35 };
  const neta = { ...evSpec, name: 'NETA V-II', resale5Yr: 0.37, resale10Yr: 0.15 };
  const byd = { ...evSpec, name: 'BYD Dolphin', resale5Yr: 0.46, resale10Yr: 0.2 };
  const tesla = { ...evSpec, name: 'Tesla Model 3', resale5Yr: 0.48, resale10Yr: 0.22 };

  assert.equal(resalePctAt(toyota, 5), 60);
  assert.equal(resalePctAt(toyota, 10), 35);
  assert.equal(resalePctAt(neta, 5), 37);
  assert.equal(resalePctAt(neta, 10), 15);
  assert.equal(resalePctAt(byd, 5), 46);
  assert.equal(resalePctAt(byd, 10), 20);
  assert.equal(resalePctAt(tesla, 10), 22);

  const five = calcEvVsIce({ ev: byd, ice: toyota, years: 5 });
  assert.equal(five.resale.evPctAt5Yr, 46);
  assert.equal(five.resale.icePctAt5Yr, 60);
  assert.equal(five.ev.resalePct, 46);
  assert.equal(five.ice.resalePct, 60);

  const ten = calcEvVsIce({ ev: neta, ice: toyota, years: 10 });
  assert.equal(ten.resale.evPctAt10Yr, 15);
  assert.equal(ten.ev.resalePct, 15);
  assert.equal(ten.ice.resalePct, 35);

  /* A copier-friendly ratio (0.6) and a percentage (60) must agree. */
  assert.equal(resalePct(0.6, 42), 60);
  assert.equal(resalePct(60, 42), 60);
  assert.equal(resalePct(undefined, 42), 42);

  /* The reader's own year-5 override still wins over the car's tier. */
  const overridden = calcEvVsIce({ ev: byd, ice: toyota, years: 5, evResalePctAt5Yr: 55 });
  assert.equal(overridden.ev.resalePct, 55);
  assert.equal(overridden.ice.resalePct, 60);
});

test('compare-directory relevance floats same-budget popular pairs to the top', () => {
  assert.equal(SAME_BUDGET_THRESHOLD, 200000);
  assert.equal(isSameBudgetPair({ price: 600000 }, { price: 760000 }), true);
  assert.equal(isSameBudgetPair({ price: 600000 }, { price: 800001 }), false);
  assert.equal(isSameBudgetPair({ price: 900000 }, { price: 700000 }), true);

  const close = { price: 600000, popularity: 90 };
  const far = { price: 1600000, popularity: 90 };
  const ice = { price: 620000, popularity: 90 };
  assert.ok(pairRelevance(close, ice) > pairRelevance(far, ice), 'same-budget must outrank an extreme gap');
  assert.ok(pairRelevance(close, ice) > 0);
  assert.ok(pairRelevance(far, ice) > 0);

  /* Popularity breaks ties inside the same budget band. */
  const popular = { price: 600000, popularity: 99 };
  const quiet = { price: 600000, popularity: 50 };
  assert.ok(pairRelevance(popular, ice) > pairRelevance(quiet, ice));
});

/* ------------------------------------------------------------------ */
/* v6.1 QA polish — the live values Tab 2 "สมมติฐานที่ใช้" quotes      */
/* ------------------------------------------------------------------ */

test('the TCO result carries every live value the Tab 2 assumptions quote', async () => {
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(new URL('../data/vehicles.json', import.meta.url), 'utf8'));
  const dolphin = data.evs.find((v) => v.slug === 'byd-dolphin');
  const atto = data.evs.find((v) => v.slug === 'byd-atto-3');
  const yaris = data.ices.find((v) => v.slug === 'toyota-yaris-ativ');
  const sealion = data.ices.find((v) => v.slug === 'byd-sealion-6-dmi');

  /* A 0% EV campaign: the flat rate the page prints is the one the engine used,
     and the ICE rate is untouched. */
  const zero = calcEvVsIce({ ev: dolphin, ice: yaris, paymentMode: 'loan', evInterestRate: 0 });
  assert.equal(zero.finance.evInterestRate, 0);
  assert.equal(zero.finance.iceInterestRate, 2.79);
  assert.equal(zero.ev.interestRate, 0);
  assert.equal(zero.ev.interestPaid, 0);

  /* Brand tiers, not the old global 42% / 55% defaults. */
  assert.equal(zero.resale.evPctAt5Yr, 46);
  assert.equal(zero.resale.icePctAt5Yr, 60);
  const brand = calcEvVsIce({ ev: atto, ice: sealion, years: 5 });
  assert.equal(brand.resale.evPctAt5Yr, 46);
  assert.equal(brand.resale.icePctAt5Yr, 50);
  assert.ok(brand.resale.evPctAt10Yr < brand.resale.evPctAt5Yr, '10-year resale is lower than year 5');

  /* A percentage typed by the buyer wins over the car's tier. */
  const typedResale = calcEvVsIce({ ev: atto, ice: sealion, years: 5, evResalePctAt5Yr: 33 });
  assert.equal(typedResale.resale.evPctAt5Yr, 33);

  /* Electricity: TOU default, condo AC 5.50, and a typed 6.50 override. */
  const tou = calcEvVsIce({ ev: dolphin, ice: yaris });
  assert.equal(tou.electricityRate.effective, 2.64);
  assert.equal(tou.electricityRate.overridden, false);
  const condo = calcEvVsIce({ ev: dolphin, ice: yaris, lifestyle: 'condo-ac' });
  assert.equal(condo.electricityRate.effective, 5.5);
  assert.equal(condo.electricityRate.overridden, false);
  const typedRate = calcEvVsIce({ ev: dolphin, ice: yaris, lifestyle: 'condo-ac', electricityRate: 6.5 });
  assert.equal(typedRate.electricityRate.effective, 6.5);
  assert.equal(typedRate.electricityRate.overridden, true);
  assert.equal(typedRate.tariffs.normal, 6.5);

  /* Promos report the money they remove, so the assumption line can name it. */
  const promos = calcEvVsIce({
    ev: dolphin,
    ice: yaris,
    freeEvIns1: true,
    freeWallbox: true,
    evCashDiscount: 30000,
  });
  assert.equal(promos.promos.freeEvIns1, true);
  assert.equal(promos.promos.freeWallbox, true);
  assert.equal(promos.promos.evCashDiscount, 30000);
  assert.equal(promos.promos.any, true);
  assert.equal(promos.homeSetupCost, 0);
  assert.ok(promos.promos.totalValue > 0);
  assert.equal(promos.homeSetupCostStandard > 0, true, 'the standard setup cost stays visible');

  /* With resale switched off the result says so instead of quoting a percentage. */
  const noResale = calcEvVsIce({ ev: dolphin, ice: yaris, includeResale: false });
  assert.equal(noResale.resale.included, false);
});

/* ------------------------------------------------------------------ */
/* Milestone 6D (v6.2) — EV vs EV                                     */
/* ------------------------------------------------------------------ */

/** The real Thai dataset, read fresh for every Phase-3 test. */
async function evEvFixture() {
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(
    await readFile(new URL('../data/vehicles.json', import.meta.url), 'utf8'),
  );
  return {
    data,
    bySlug: (slug) => data.evs.find((v) => v.slug === slug),
  };
}

test('EV vs EV: calcEvVsEv prices both cars on one set of assumptions', async () => {
  const { bySlug } = await evEvFixture();
  const dolphin = bySlug('byd-dolphin');
  const mg4 = bySlug('mg4-electric');
  const r = calcEvVsEv(dolphin, mg4, { annualKm: 15000, years: 10 });

  assert.equal(r.mode, 'ev-ev');
  assert.equal(r.ev.slug, 'byd-dolphin');
  assert.equal(r.ice.slug, 'mg4-electric');
  assert.equal(r.ev1.slug, 'byd-dolphin', 'the first car is also exposed as ev1');
  assert.equal(r.ev2.slug, 'mg4-electric', 'the second EV is exposed as ev2');
  assert.equal(r.months, 120);
  assert.equal(r.paymentMode, 'cash');
  assert.equal(r.cheaper, r.difference > 0 ? 'ev' : r.difference < 0 ? 'ice' : 'tie');

  /* Annual electricity is the exact EV-vs-ICE formula: each car's own
     kWh/100 km, 85 % TOU + 15 % DC, AC 10 % / DC 8 % losses. */
  const expectedEnergy = (spec) => {
    const kwh = (15000 * spec.efficiencyKwhPer100km) / 100;
    return (
      ((kwh * 0.85) / 0.9) * TARIFFS.offPeak + ((kwh * 0.15) / 0.92) * TARIFFS.publicDc
    );
  };
  assert.ok(Math.abs(r.ev.energyPerYear - expectedEnergy(dolphin)) <= 1);
  assert.ok(Math.abs(r.ice.energyPerYear - expectedEnergy(mg4)) <= 1);
  assert.ok(r.ice.energyPerYear > r.ev.energyPerYear, 'the thirstier EV costs more to run');

  /* Real-world range and DC speed come from each car's own pack and rating. */
  assert.equal(r.ev.realWorldRangeKm, evRealWorldRangeKm(dolphin));
  assert.equal(r.ice.realWorldRangeKm, evRealWorldRangeKm(mg4));
  assert.equal(r.ev.dc20to80Min, evDc20to80Min(dolphin));
  assert.equal(r.ice.dc20to80Min, evDc20to80Min(mg4));
  assertCleanNumbers(r);

  assert.ok(
    Math.abs(r.grossTco.ev - (r.netCostEv + r.ev.resaleValue)) <= 1,
    'gross cost = net cost + resale value',
  );
  assert.equal(r.yearly.length, 11);
});

test('EV vs EV: the first column is identical to the EV-vs-ICE engine', async () => {
  const { bySlug } = await evEvFixture();
  const ev = bySlug('byd-dolphin');
  const lease = {
    annualKm: 15000,
    years: 10,
    paymentMode: 'loan',
    downPaymentPct: 15,
    loanYears: 5,
    evInterestRate: 2.49,
    freeEvIns1: true,
    evCashDiscount: 10000,
    includeResale: true,
  };
  const evEv = calcEvVsEv(ev, bySlug('mg4-electric'), lease);
  const evIce = calcEvVsIce({
    ev,
    ice: { name: 'Dummy ICE', price: 600000, kmPerL: 15, fuelType: 'Gasohol 91' },
    ...lease,
    iceInterestRate: 2.79,
  });
  assert.deepEqual(evEv.ev, evIce.ev, 'the EV column must be the same engine, not a copy');
});

test('EV vs EV: a 0 % campaign prices both EVs at exactly financed ÷ งวด', async () => {
  const { bySlug } = await evEvFixture();
  const r = calcEvVsEv(bySlug('byd-dolphin'), bySlug('mg4-electric'), {
    annualKm: 15000,
    years: 10,
    paymentMode: 'loan',
    downPaymentPct: 15,
    loanYears: 5,
    evInterestRate: 0,
    ev2InterestRate: 0,
  });
  for (const side of [r.ev, r.ice]) {
    assert.equal(side.interestAllTerm, 0, 'zero interest must cost literally nothing');
    /* The engine keeps the instalment at two decimals (same as calcEvVsIce), so a
       0 % plan is exactly financed ÷ 60 with no interest dust. */
    assert.equal(side.monthlyPayment, round(side.financed / 60, 2));
    assert.equal(Math.round(side.monthlyPayment * 60), side.financed);
  }
  assert.equal(r.finance.evInterestRate, 0);
  assert.equal(r.finance.ev2InterestRate, 0);
  assert.equal(r.ev.downPayment, round((r.ev.price * 15) / 100, 0));
  assertCleanNumbers(r);
});

test('EV vs EV: resale follows each brand tier and its 10-year anchor', async () => {
  const { bySlug } = await evEvFixture();
  const dolphinVsMg = calcEvVsEv(bySlug('byd-dolphin'), bySlug('mg4-electric'), { years: 10 });
  assert.equal(dolphinVsMg.resale.evPctAt5Yr, 46, 'BYD EV tier is 46 %');
  assert.equal(dolphinVsMg.resale.icePctAt5Yr, 42, 'MG tier is 42 %');
  assert.equal(dolphinVsMg.resale.evPctAt10Yr, 20);
  assert.equal(dolphinVsMg.resale.icePctAt10Yr, 18);
  assert.equal(dolphinVsMg.ev.resalePct, 20, 'the year-10 anchor lands on the printed tier');
  assert.equal(dolphinVsMg.ice.resalePct, 18);

  const netaVsByd = calcEvVsEv(bySlug('neta-v-ii'), bySlug('byd-dolphin'), { years: 5 });
  assert.equal(netaVsByd.ev.resalePct, 37, 'NETA tier is 37 %');
  assert.equal(netaVsByd.ice.resalePct, 46);
  assert.ok(netaVsByd.ev.resaleValue > 0 && netaVsByd.ice.resaleValue > 0);

  /* A typed override still wins over the brand tier, per car. */
  const typed = calcEvVsEv(bySlug('byd-dolphin'), bySlug('mg4-electric'), {
    years: 5,
    evResalePctAt5Yr: 30,
    ev2ResalePctAt5Yr: 60,
  });
  assert.equal(typed.ev.resalePct, 30);
  assert.equal(typed.ice.resalePct, 60);
});

test('EV vs EV: year-1 insurance promos apply per car and the Wallbox is shared once', async () => {
  const { bySlug } = await evEvFixture();
  const a = bySlug('byd-dolphin');
  const b = bySlug('mg4-electric');
  const base = calcEvVsEv(a, b, { years: 10 });
  const freeA = calcEvVsEv(a, b, { years: 10, freeEvIns1: true });
  const freeB = calcEvVsEv(a, b, { years: 10, freeEv2Ins1: true });

  assert.equal(freeA.ev.insuranceYear1, 0);
  assert.equal(freeA.ice.insuranceYear1, base.ice.insuranceYear1, 'the second car keeps paying');
  assert.equal(freeB.ice.insuranceYear1, 0);
  assert.equal(freeB.ev.insuranceYear1, base.ev.insuranceYear1, 'the first car keeps paying');
  for (const year of [1, 5, 10]) {
    assert.equal(base.ev.cumulative[year] - freeA.ev.cumulative[year], a.insuranceYear);
    assert.equal(base.ice.cumulative[year] - freeB.ice.cumulative[year], b.insuranceYear);
  }
  assert.equal(freeA.promos.freeEvInsValue, a.insuranceYear);
  assert.equal(freeB.promos.freeEv2InsValue, b.insuranceYear);
  assert.equal(freeB.promos.freeEvInsValue, 0, 'the two promos are independent');
  assert.equal(freeA.promos.any, true);

  const wallbox = calcEvVsEv(a, b, { years: 10, freeWallbox: true });
  assert.equal(wallbox.homeSetupCost, 0);
  assert.ok(wallbox.homeSetupCostStandard > 0);
  assert.equal(base.ev.upfront - wallbox.ev.upfront, wallbox.homeSetupCostStandard);
  assert.equal(base.ice.upfront, wallbox.ice.upfront, 'only the first column carries the charger');

  assertCleanNumbers(freeA);
  assertCleanNumbers(freeB);
  assertCleanNumbers(wallbox);
});

test('EV vs EV: cash discounts and the electricity override move both cars correctly', async () => {
  const { bySlug } = await evEvFixture();
  const a = bySlug('byd-dolphin');
  const b = bySlug('mg4-electric');
  const base = calcEvVsEv(a, b, { years: 10 });
  const disc = calcEvVsEv(a, b, { years: 10, evCashDiscount: 30000, ev2CashDiscount: 20000 });

  assert.equal(disc.ev.price, a.price - 30000);
  assert.equal(disc.ice.price, b.price - 20000);
  assert.equal(disc.ev.listPrice, a.price);
  assert.equal(disc.ice.listPrice, b.price);
  assert.equal(disc.promos.evCashDiscount, 30000);
  assert.equal(disc.promos.ev2CashDiscount, 20000);
  assert.equal(disc.cashDiscount.ev2, 20000);
  assert.ok(disc.ev.netCost < base.ev.netCost, 'a discount lowers the net cost');

  /* The single "อัตราค่าไฟหลัก" override edits the home tariff only; the public
     DC share is still billed at the DC rate, exactly like the EV-vs-ICE page. */
  const free = calcEvVsEv(a, b, { years: 10, electricityRate: 0 });
  const kwhB = (15000 * b.efficiencyKwhPer100km) / 100;
  assert.ok(Math.abs(free.ice.energyPerYear - ((kwhB * 0.15) / 0.92) * TARIFFS.publicDc) <= 1);
  assert.ok(free.ev.energyPerYear < base.ev.energyPerYear);
  assert.equal(free.electricityRate.overridden, true);
  assert.equal(free.electricityRate.effective, 0);

  const condo = calcEvVsEv(a, b, { lifestyle: 'condo-ac', years: 10 });
  assert.equal(condo.tariffs.normal, TARIFFS.condoAc);
  assert.equal(condo.electricityRate.effective, TARIFFS.condoAc);
  assert.equal(condo.homeSetupCost, 0);
  assert.ok(condo.ev.energyPerYear > base.ev.energyPerYear, 'condo AC power is dearer');

  const typed = calcEvVsEv(a, b, { years: 10, electricityRate: 6.5 });
  assert.equal(typed.electricityRate.effective, 6.5);
  assert.equal(typed.electricityRate.overridden, true);
});

test('EV vs EV: a sub-฿15,000 gap is a tie and a wide gap names a winner', async () => {
  const { bySlug } = await evEvFixture();
  assert.equal(EV_EV_TIE_THRESHOLD, 15000);

  const near = calcEvVsEv(bySlug('byd-dolphin'), bySlug('mg4-electric'), { years: 10 });
  assert.ok(Math.abs(near.difference) < EV_EV_TIE_THRESHOLD, 'this pair really is close');
  const nearVerdict = buildEvVsEvVerdict(near);
  assert.equal(nearVerdict.recommendation, 'tie');
  assert.equal(nearVerdict.label, 'สูสีมาก — เลือกจากระยะทางวิ่งจริงและศูนย์บริการ');
  assert.equal(nearVerdict.tone, 'tie');
  assert.equal(nearVerdict.reasons.length, 4);

  const wide = calcEvVsEv(bySlug('neta-v-ii'), bySlug('tesla-model-y'), { years: 10 });
  assert.ok(Math.abs(wide.difference) > EV_EV_TIE_THRESHOLD);
  const wideVerdict = buildEvVsEvVerdict(wide);
  assert.equal(wideVerdict.recommendation, wide.difference > 0 ? 'a' : 'b');
  assert.match(wideVerdict.label, /^แนะนำ /);
  assert.equal(wideVerdict.tone, wide.difference > 0 ? 'ev' : 'ice');
  const prose = [
    wideVerdict.label,
    wideVerdict.title,
    wideVerdict.summary,
    ...wideVerdict.reasons,
  ].join(' ');
  assert.ok(!/ICE|น้ำมัน|ไฮบริด/.test(prose), 'an EV-vs-EV verdict never mentions fuel');
});

test('EV vs EV road trip: charging speed decides a long trip, distance decides the short one', async () => {
  const { bySlug } = await evEvFixture();
  const fast = bySlug('byd-sealion-7'); // 150 kW, 82.5 kWh
  const slow = bySlug('wuling-cloud-ev'); // 50 kW, 50.6 kWh
  const round = calcEvVsEvRoadTrip(slow, fast, { routeId: 'chiangmai', roundTrip: true });

  assert.equal(round.mode, 'ev-ev');
  assert.equal(round.distanceKm, 1400);
  assert.equal(round.tripLabel, 'ไป-กลับ');
  assert.ok(round.b.stops <= round.a.stops, 'the fast car needs no more stops');
  assert.ok(round.b.chargeMinutes < round.a.chargeMinutes);
  assert.equal(round.faster, 'b');
  assert.equal(round.fasterBy, round.a.chargeMinutes - round.b.chargeMinutes);
  assert.equal(round.a.homeRate, round.b.homeRate, 'both cars pay the same rate');
  assert.equal(round.a.publicRate, round.b.publicRate);
  assert.ok(round.cheaper === 'a' || round.cheaper === 'b');

  const oneWay = calcEvVsEvRoadTrip(slow, fast, { routeId: 'chiangmai', roundTrip: false });
  assert.equal(oneWay.distanceKm, 700);
  assert.equal(oneWay.tripLabel, 'ขาเดียว');
  assert.ok(oneWay.a.stops <= round.a.stops, 'half the distance needs fewer stops');

  const custom = calcEvVsEvRoadTrip(slow, fast, {
    routeId: 'chiangmai',
    roundTrip: true,
    customKm: 400,
  });
  assert.equal(custom.customKm, true);
  assert.equal(custom.oneWayKm, 400);
  assert.equal(custom.distanceKm, 800);

  const short = calcEvVsEvRoadTrip(fast, slow, { routeId: 'huahin', roundTrip: true });
  assert.equal(short.distanceKm, 400);
  assertCleanNumbers(round);
  assertCleanNumbers(custom);
});

test('closestOtherEv always pairs a different, real car', async () => {
  const { data } = await evEvFixture();
  assert.equal(closestOtherEv(data.evs, 'byd-dolphin').slug, 'mg4-electric');
  assert.equal(closestOtherEv(data.evs, 'byd-dolphin').slug, 'mg4-electric', 'deterministic');

  for (const ev of data.evs) {
    const other = closestOtherEv(data.evs, ev.slug);
    assert.ok(other, `${ev.slug} must have a partner`);
    assert.notEqual(other.slug, ev.slug, `${ev.slug} must never be compared with itself`);
    assert.ok(Number(other.price) > 0);
  }
  assert.equal(closestOtherEv([], 'byd-dolphin'), null);
});

test('verdictFor routes an EV-vs-EV result to its own verdict', async () => {
  const { bySlug } = await evEvFixture();
  const evEv = calcEvVsEv(bySlug('byd-dolphin'), bySlug('mg4-electric'), { years: 10 });
  assert.equal(verdictFor(evEv).reasons.length, 4);
  assert.ok(!/น้ำมัน/.test(verdictFor(evEv).label));

  const evIce = calcEvVsIce({
    ev: bySlug('byd-dolphin'),
    ice: {
      name: 'Test ICE',
      price: 500000,
      kmPerL: 20,
      fuelType: 'Gasohol 91',
      insuranceYear: 18000,
      maintenanceYear: 12000,
    },
    years: 10,
  });
  assert.equal(verdictFor(evIce).reasons.length, 3);
  assert.ok(verdictFor(evIce).threshold >= 15000);
});

test('EV vs EV: the result is JSON-safe and carries every key the renderer reads', async () => {
  const { bySlug } = await evEvFixture();
  for (const paymentMode of ['cash', 'loan']) {
    for (const includeResale of [true, false]) {
      const r = calcEvVsEv(bySlug('byd-dolphin'), bySlug('mg4-electric'), {
        annualKm: 15000,
        years: 10,
        paymentMode,
        includeResale,
        freeEvIns1: true,
        freeEv2Ins1: true,
        freeWallbox: true,
        evCashDiscount: 15000,
        ev2CashDiscount: 5000,
      });
      assertCleanNumbers(r);
      const json = JSON.stringify(r);
      assert.ok(!/\bNaN\b/.test(json));
      assert.ok(!/undefined/.test(json));
      for (const key of [
        'mode',
        'ev',
        'ev1',
        'ev2',
        'ice',
        'grossTco',
        'netTco',
        'resale',
        'promos',
        'finance',
        'loan',
        'yearly',
        'breakEven',
        'difference',
        'cheaper',
        'monthlyTotalEv',
        'monthlyTotalIce',
        'netCostEv',
        'netCostIce',
        'electricityRate',
        'tariffs',
        'lifestyle',
        'homeSetupCost',
      ]) {
        assert.ok(key in r, `missing ${key}`);
      }
      assert.equal(r.yearly.length, 11);
      assert.equal(r.ev.cumulative.length, 11);
      assert.equal(r.ice.cumulative.length, 11);
    }
  }
});
