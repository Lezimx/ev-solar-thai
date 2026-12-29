import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcEvVsIce,
  calcChargingCost,
  calcSolarRoi,
  buildVerdict,
  describeSaving,
  resaleCurve,
  evRealWorldRangeKm,
  evDc20to80Min,
  calcRoadTrip,
  THAI_ROAD_TRIPS,
  roadTripFor,
  isHybridVehicle,
  hevSuggestion,
  lifestyleFor,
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
  assert.equal(publicMix.ev.energyPerYear, round((1000 / 0.95) * 7.5));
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
  assert.equal(LIFESTYLES.length, 3);
  assert.deepEqual(
    LIFESTYLES.map((l) => l.key),
    ['house-tou', 'house-normal', 'condo'],
  );
  LIFESTYLES.forEach((l) => {
    assert.ok(l.label.length > 8);
    assert.ok(Number.isFinite(l.homeSetupCost));
    const sum = l.mix.offPeak + l.mix.normal + l.mix.publicDc;
    assert.ok(Math.abs(sum - 1) < 1e-9, `${l.key} mix must sum to 1`);
  });
  assert.equal(lifestyleFor('condo').homeSetupCost, 0);
  assert.equal(lifestyleFor('house-tou').homeSetupCost, 25000);
  assert.equal(lifestyleFor('house-normal').homeSetupCost, 15000);
  assert.equal(lifestyleFor('nope').key, 'house-tou', 'unknown key falls back to the default');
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
  assert.equal(offPeak.fullChargeCost, round((50 / 0.9) * 2.6));
  assert.equal(offPeak.partialChargeCost, round((30 / 0.9) * 2.6));
  assert.equal(normal.fullChargeCost, round((50 / 0.9) * 4.2));
  assert.equal(dc.fullChargeCost, round((50 / 0.95) * 7.5));
  assert.equal(offPeak.monthlyCost, round((180 / 0.9) * 2.6));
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
  // home kWh = 180 * 0.85 = 153, saving = 153 / 0.9 * 1.6 = 272
  assert.equal(r.tou.monthlySaving, round((153 / 0.9) * 1.6));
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

test('THAI_ROAD_TRIPS exposes the five buyer routes with real distances', () => {
  assert.equal(THAI_ROAD_TRIPS.length, 5);
  const byId = Object.fromEntries(THAI_ROAD_TRIPS.map((route) => [route.id, route]));
  assert.deepEqual(Object.keys(byId).sort(), ['chiangmai', 'huahin', 'khaoyai', 'pattaya', 'phuket']);
  assert.equal(byId.pattaya.distanceKm, 300);
  assert.equal(byId.khaoyai.distanceKm, 360);
  assert.equal(byId.huahin.distanceKm, 400);
  assert.equal(byId.chiangmai.distanceKm, 700);
  assert.equal(byId.phuket.distanceKm, 850);
  assert.equal(byId.pattaya.label, 'กทม. – พัทยา (ไป-กลับ)');
  assert.equal(byId.chiangmai.label, 'กทม. – เชียงใหม่ (เที่ยวเดียว)');
  assert.equal(roadTripFor('nowhere').id, 'chiangmai', 'unknown route falls back to the default');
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
  assert.equal(cma.stops, Math.ceil((700 - 258 * 0.85) / (258 * 0.65)));
  assert.equal(cma.stops, 3);
  assert.equal(phuket.stops, 4);
  assert.ok(phuket.stops > cma.stops);
  assert.equal(cma.chargeMinutes, cma.stops * cma.dc20to80Min);
  assert.equal(cma.chargeMinutes, 108);
  assert.equal(cma.needsStops, true);
  assertCleanNumbers(cma);
  assertCleanNumbers(phuket);
});

test('the trip cost splits home charging from public DC and keeps the EV cheaper', () => {
  const ev = { name: 'BYD Dolphin', batteryKwh: 44.9, efficiencyKwhPer100km: 14.8, dcChargingKw: 60 };
  const ice = { name: 'Toyota Yaris Ativ', kmPerL: 16.5, fuelType: 'Gasohol 91' };
  const r = calcRoadTrip({ ev, ice, routeId: 'chiangmai', energyRates: { home: 2.6, publicDc: 7.5 } });

  assert.equal(r.kwhUsed, round((700 * 14.8) / 100, 1));
  assert.equal(round(r.homeKwh + r.publicKwh, 1), r.kwhUsed);
  assert.ok(r.publicKwh > r.homeKwh, 'most of a 700 km trip is public DC');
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
  assert.equal(bare.distanceKm, 850);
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
  assert.equal(hevSuggestion(data.ices, yaris).slug, 'honda-city-ehev');
  assert.equal(hevSuggestion(data.ices, city), null, 'a hybrid must not suggest itself');

  for (const ice of data.ices) {
    if (isHybridVehicle(ice)) continue;
    const suggestion = hevSuggestion(data.ices, ice);
    assert.ok(suggestion && suggestion.slug !== ice.slug, `${ice.slug} needs a hybrid suggestion`);
  }
});
