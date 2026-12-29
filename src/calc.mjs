/**
 * calc.mjs — pure ESM calculation engine for EVSolarThai (v3).
 *
 * Runs unchanged in Node (build-time pre-rendering) and in the browser
 * (live interactivity). No dependencies, no DOM access, no side effects.
 *
 * All monetary values are Thai Baht (THB).
 * Defaults reflect the Thai market in 2025–2026.
 *
 * v2 additions:
 *   - cash vs flat-rate auto loan (ค่างวด + ดอกเบี้ยรวม) and true monthly cashflow
 *   - resale value (depreciation curve) with gross vs net cost of ownership
 *   - home charging setup cost (wallbox + TOU meter) per lifestyle preset
 *   - realistic Thai housing / charging lifestyle presets
 *   - real-world range and 20→80% DC charge time
 *   - honest, input-driven verdict (EV / ICE / สูสีกัน)
 *
 * v3 additions:
 *   - THAI_ROAD_TRIPS + calcRoadTrip: five real highway trips with stop and
 *     charge-time maths, home + public DC energy split, fuel comparison
 *   - roadTaxYear: Thai annual road tax inside the fixed running cost
 *   - isHybridVehicle / closestHev / hevSuggestion: the 1-click HEV shortcut
 */

export const FUEL_PRICES = Object.freeze({
  'Gasohol 95': 36.95,
  'Gasohol 91': 36.55,
  'E20': 33.6,
  'Diesel': 32.95,
});

export const TARIFFS = Object.freeze({
  offPeak: 2.6, // TOU 22:00–09:00 (รวม Ft + VAT โดยประมาณ)
  onPeak: 4.55, // TOU 09:00–22:00
  normal: 4.2, // มิเตอร์ปกติ บ้านอยู่อาศัย
  publicDc: 7.5, // สถานีชาร์จ DC สาธารณะ
});

/** Fallback mix when the caller passes nothing at all. */
export const CHARGING_MIX = Object.freeze({
  offPeak: 0.85,
  normal: 0,
  publicDc: 0.15,
});

export const HOME_CHARGE_EFFICIENCY = 0.9; // สูญเสีย ~10% ตอนชาร์จ AC
export const DC_CHARGE_EFFICIENCY = 0.95;

/** Flat-rate hire-purchase defaults for the Thai market. */
export const FINANCE = Object.freeze({
  downPaymentPct: 15,
  loanYears: 5,
  evInterestRate: 2.49, // % ต่อปี (flat rate)
  iceInterestRate: 2.79,
});

/** Resale (depreciation) defaults — percentage of sticker price kept. */
export const RESALE = Object.freeze({
  evPctAt5Yr: 42,
  icePctAt5Yr: 55,
  evFloorPct: 15,
  iceFloorPct: 20,
  evFloorYear: 10,
  iceFloorYear: 10,
});

/**
 * Realistic Thai charging lifestyles. The mix and the one-off home setup cost
 * travel together because they are the same real-world decision.
 */
export const LIFESTYLES = Object.freeze([
  Object.freeze({
    key: 'house-tou',
    label: 'บ้านเดี่ยว/ทาวน์โฮม (ชาร์จ TOU กลางคืน)',
    shortLabel: 'บ้าน + TOU',
    mix: Object.freeze({ offPeak: 0.85, normal: 0, publicDc: 0.15 }),
    homeSetupCost: 25000,
    note: 'ชาร์จข้ามคืนที่บ้าน 85% + ตู้ DC สาธารณะ 15% · งบ wallbox + มิเตอร์ TOU ประมาณ 25,000 บาท',
  }),
  Object.freeze({
    key: 'house-normal',
    label: 'บ้าน (มิเตอร์ปกติ)',
    shortLabel: 'บ้าน มิเตอร์ปกติ',
    mix: Object.freeze({ offPeak: 0, normal: 0.85, publicDc: 0.15 }),
    homeSetupCost: 15000,
    note: 'ชาร์จที่บ้านด้วยมิเตอร์เดิม 85% + ตู้ DC 15% · ค่า wallbox ประมาณ 15,000 บาท ไม่ต้องเปลี่ยนมิเตอร์',
  }),
  Object.freeze({
    key: 'condo',
    label: 'คอนโด / ชาร์จตู้สาธารณะเป็นหลัก',
    shortLabel: 'คอนโด / DC สาธารณะ',
    mix: Object.freeze({ offPeak: 0, normal: 0, publicDc: 1 }),
    homeSetupCost: 0,
    note: 'ไม่มีที่ชาร์จที่บ้าน พึ่งตู้ DC สาธารณะ 100% · ไม่มีค่าติดตั้ง',
  }),
]);

export const DEFAULT_LIFESTYLE_KEY = 'house-tou';

export const SOLAR = Object.freeze({
  retailRate: 4.2,
  yieldPerKwpPerDay: 4.0, // ไทย ~3.8–4.3 kWh/kWp/วัน
  degradation: 0.005,
  annualMaintenance: 1500,
  installCostBySize: Object.freeze({ 3: 149000, 5: 229000, 10: 399000 }),
  costPerKwpFallback: 36000,
  co2KgPerKwh: 0.5,
});

export const DEFAULTS = Object.freeze({
  annualKm: 15000,
  years: 10,
  monthlyKm: 1200,
  touUpgradeCost: 3500,
  monthlyBill: 4500,
  daytimeUsageShare: 0.35,
  systemSizeKw: 5,
  evKwhPerDay: 8,
});

const DAYS_PER_MONTH = 365 / 12;

/* ------------------------------------------------------------------ */
/* small numeric helpers                                              */
/* ------------------------------------------------------------------ */

/** Coerce anything to a finite number, falling back when unusable. */
export function num(value, fallback = 0) {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Round to `digits` decimals without floating-point dust (e.g. 0.30000000004). */
export function round(value, digits = 2) {
  const n = num(value, 0);
  const factor = 10 ** digits;
  return Math.round((n + Number.EPSILON) * factor) / factor;
}

/** Treat `false`, `0`, `"0"`, `"false"`, `"off"`, `"no"` as false; everything else as true. */
export function toBool(value, fallback = true) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const text = String(value).trim().toLowerCase();
  if (['0', 'false', 'off', 'no', 'n'].includes(text)) return false;
  if (['1', 'true', 'on', 'yes', 'y'].includes(text)) return true;
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Thai display formatting (shared by SSG and browser)                */
/* ------------------------------------------------------------------ */

/**
 * 1234567 -> "1,234,567"
 * Manual grouping instead of Intl: ~100x faster across 124 pages and
 * identical output in every runtime.
 */
export function formatNumber(value, digits = 0) {
  const n = num(value, 0);
  const d = Math.max(0, Math.min(6, Math.round(num(digits, 0))));
  const fixed = Math.abs(n).toFixed(d);
  const dot = fixed.indexOf('.');
  const intPart = dot === -1 ? fixed : fixed.slice(0, dot);
  const decPart = dot === -1 ? '' : fixed.slice(dot);
  let grouped = '';
  for (let i = 0; i < intPart.length; i += 1) {
    if (i > 0 && (intPart.length - i) % 3 === 0) grouped += ',';
    grouped += intPart[i];
  }
  const negative = n < 0 && Number(fixed) !== 0;
  return `${negative ? '-' : ''}${grouped}${decPart}`;
}

/** 1234.5 -> "฿1,235" */
export function formatThb(value, digits = 0) {
  return `฿${formatNumber(value, digits)}`;
}

/** 0.823 -> "0.82" ; 12.5 -> "12.5" */
export function formatDecimal(value, digits = 2) {
  return formatNumber(value, digits);
}

/** 42 -> "42%" */
export function formatPct(value, digits = 0) {
  return `${formatNumber(value, digits)}%`;
}

/**
 * 14.4 -> "1 ปี 2 เดือน" ; 0.5 -> "15 วัน" ; 30 -> "2 ปี 6 เดือน"
 * Never returns "undefined" or "NaN".
 */
export function formatMonths(months) {
  const m = num(months, 0);
  if (m <= 0) return 'ทันที';
  if (m < 1) return `${Math.max(1, Math.round(m * 30))} วัน`;
  const total = Math.round(m);
  const years = Math.floor(total / 12);
  const rest = total % 12;
  if (years === 0) return `${rest} เดือน`;
  if (rest === 0) return `${years} ปี`;
  return `${years} ปี ${rest} เดือน`;
}

/** Split months into whole years/months for structured display. */
export function splitMonths(months) {
  const m = Math.max(0, num(months, 0));
  let years = Math.floor(m / 12);
  let rest = Math.round(m - years * 12);
  if (rest === 12) {
    years += 1;
    rest = 0;
  }
  return { years, months: rest, totalMonths: round(m, 1), label: formatMonths(m) };
}

/** Percent growth in savings between two cumulative values, guarding div-by-zero. */
export function safePercent(part, whole) {
  const w = num(whole, 0);
  if (w === 0) return 0;
  return round((num(part, 0) / w) * 100, 1);
}

/**
 * One sentence that never shows a negative saving.
 *  178472 -> "EV ถูกกว่า ฿178,472"
 * -178472 -> "รถน้ำมันถูกกว่า ฿178,472"
 *       0 -> "ต้นทุนพอ ๆ กัน"
 */
export function describeSaving(value) {
  const n = Math.round(num(value, 0));
  if (n === 0) return 'ต้นทุนพอ ๆ กัน';
  return n > 0 ? `EV ถูกกว่า ${formatThb(n)}` : `รถน้ำมันถูกกว่า ${formatThb(Math.abs(n))}`;
}

/**
 * A saving line that reads cleanly whether the EV or the ICE wins.
 *  178472 -> "EV ถูกกว่า ฿178,472"
 * -178472 -> "รถน้ำมันถูกกว่า ฿178,472"
 */
export function savingHeadline(value, { positive = 'EV ถูกกว่า', negative = 'รถน้ำมันถูกกว่า' } = {}) {
  const n = Math.round(num(value, 0));
  if (n === 0) return 'ต้นทุนพอ ๆ กัน';
  return n > 0 ? `${positive} ${formatThb(n)}` : `${negative} ${formatThb(Math.abs(n))}`;
}

/* ------------------------------------------------------------------ */
/* 1) EV vs ICE — 5–10 year TCO, monthly cashflow, break-even         */
/* ------------------------------------------------------------------ */

/** Resolve a lifestyle preset by key, falling back to the default. */
export function lifestyleFor(key) {
  return LIFESTYLES.find((item) => item.key === key) || LIFESTYLES[0];
}

/**
 * Straight-line (flat-rate) hire-purchase plan, the way Thai dealers quote it.
 * Interest is charged on the financed amount for the whole term.
 */
function loanPlan({ price, ratePct, mode, downPct, loanMonths, horizonMonths }) {
  const safePrice = Math.max(0, num(price, 0));
  if (mode !== 'loan') {
    return {
      mode: 'cash',
      downPayment: 0,
      financed: 0,
      monthlyPayment: 0,
      interestAllTerm: 0,
      interestPaid: 0,
      balloon: 0,
      payMonths: 0,
      upfront: round(safePrice),
    };
  }
  const downPayment = round((safePrice * clamp(num(downPct, FINANCE.downPaymentPct), 0, 90)) / 100);
  const financed = Math.max(0, safePrice - downPayment);
  const term = Math.max(1, Math.round(num(loanMonths, FINANCE.loanYears * 12)));
  const interestAllTerm = (financed * Math.max(0, num(ratePct, 0))) / 100 * (term / 12);
  const monthlyPayment = (financed + interestAllTerm) / term;
  const payMonths = Math.min(term, Math.max(0, horizonMonths));
  const interestPaid = (interestAllTerm * payMonths) / term;
  const balloon = financed - (financed * payMonths) / term;
  return {
    mode: 'loan',
    downPayment,
    financed: round(financed),
    monthlyPayment,
    interestAllTerm,
    interestPaid,
    balloon,
    payMonths,
    term,
    upfront: downPayment,
  };
}

/**
 * Resale percentage at any year, anchored on the 5-year retention and
 * decaying smoothly further out, floored per fuel type.
 */
export function resaleCurve(pctAt5Yr = RESALE.evPctAt5Yr, floorPct = RESALE.evFloorPct) {
  const base = clamp(num(pctAt5Yr, RESALE.evPctAt5Yr), 1, 100);
  const keepPerYear = (base / 100) ** (1 / 5);
  const floor = clamp(num(floorPct, RESALE.evFloorPct), 0, 100);
  return (year) => {
    const y = Math.max(0, num(year, 0));
    return clamp(Math.max(100 * keepPerYear ** y, floor), 0, 100);
  };
}

/** Realistic 80%-highway range in km (85% of the lab figure, never negative). */
export function evRealWorldRangeKm(evSpec = {}) {
  const battery = Math.max(0, num(evSpec.batteryKwh, 0));
  const efficiency = num(evSpec.efficiencyKwhPer100km, 16) > 0 ? num(evSpec.efficiencyKwhPer100km, 16) : 16;
  if (battery <= 0) return 0;
  return Math.max(0, Math.round(((battery * 0.85) / efficiency) * 100));
}

/** Estimated 20 -> 80 % DC minutes, allowing for taper and thermal limits. */
export function evDc20to80Min(evSpec = {}) {
  const battery = Math.max(0, num(evSpec.batteryKwh, 0));
  const dcKw = num(evSpec.dcChargingKw, 0);
  if (battery <= 0 || dcKw <= 0) return 0;
  const effectiveKw = dcKw * 0.75;
  return Math.max(8, Math.round(((battery * 0.6) / effectiveKw) * 60));
}

/** A hybrid is named or segmented as HEV / e:HEV / ไฮบริด. */
export function isHybridVehicle(spec = {}) {
  return /(hev|hybrid|ไฮบริด)/i.test(`${spec.name || ''} ${spec.model || ''} ${spec.segment || ''}`);
}

/** Closest-priced hybrid in the list to the given car (never the car itself). */
export function closestHev(list = [], spec = {}) {
  const price = Math.max(0, num(spec?.price, 0));
  const candidates = (list || []).filter((item) => item && item.slug !== spec?.slug && isHybridVehicle(item));
  if (!candidates.length) return null;
  return candidates.reduce((best, item) =>
    Math.abs(num(item.price, 0) - price) < Math.abs(num(best.price, 0) - price) ? item : best,
  );
}

/** Closest-priced hybrid to switch to; null when the car already is one. */
export function hevSuggestion(list = [], spec = {}) {
  if (!spec || isHybridVehicle(spec)) return null;
  return closestHev(list, spec);
}

/**
 * @typedef {Object} EvSpec
 * @property {number} price                  ราคารถ (บาท)
 * @property {number} efficiencyKwhPer100km  อัตราสิ้นเปลืองจริง kWh/100 กม.
 * @property {number} [insuranceYear]        ค่าเบี้ยประกัน/ปี
 * @property {number} [maintenanceYear]      ค่าบำรุงรักษา/ปี
 * @property {number} [batteryKwh]
 * @property {number} [dcChargingKw]
 * @property {string} [name]
 * @property {string} [slug]
 * @property {string} [segment]
 * @property {string} [brand]
 */

/**
 * @typedef {Object} IceSpec
 * @property {number} price                  ราคารถ (บาท)
 * @property {number} kmPerL                 อัตราสิ้นเปลือง กม./ลิตร
 * @property {string} [fuelType]             "Gasohol 95" | "Gasohol 91" | "Diesel"
 * @property {number} [insuranceYear]
 * @property {number} [maintenanceYear]
 * @property {string} [name]
 */

/**
 * Compare a single EV against a single ICE/HEV over N years.
 *
 * @param {Object} params
 * @param {EvSpec} params.ev
 * @param {IceSpec} params.ice
 * @param {number} [params.annualKm=15000]
 * @param {number} [params.years=10]
 * @param {number} [params.fuelPrice]        override ราคาน้ำมัน (บาท/ลิตร)
 * @param {{offPeak:number,normal:number,publicDc:number}} [params.tariffs]
 * @param {{offPeak:number,normal:number,publicDc:number}} [params.mix]
 * @param {string} [params.lifestyle]        "house-tou" | "house-normal" | "condo"
 * @param {number} [params.homeSetupCost]    ค่า wallbox + TOU (บาท), default from lifestyle
 * @param {"cash"|"loan"} [params.paymentMode="cash"]
 * @param {number} [params.downPaymentPct=15]
 * @param {number} [params.loanYears=5]
 * @param {number} [params.evInterestRate=2.49]
 * @param {number} [params.iceInterestRate=2.79]
 * @param {boolean} [params.includeResale=true]
 * @param {number} [params.evResalePctAt5Yr=42]
 * @param {number} [params.iceResalePctAt5Yr=55]
 * @param {number} [params.homeEfficiency=0.9]
 * @param {number} [params.dcEfficiency=0.95]
 */
export function calcEvVsIce(params = {}) {
  const evSpec = params.ev || {};
  const iceSpec = params.ice || {};

  const annualKm = Math.max(0, num(params.annualKm, DEFAULTS.annualKm));
  const years = clamp(Math.round(num(params.years, DEFAULTS.years)), 1, 20);
  const months = years * 12;

  const lifestyle = lifestyleFor(params.lifestyle);
  const tariffs = {
    offPeak: num(params.tariffs?.offPeak, TARIFFS.offPeak),
    normal: num(params.tariffs?.normal, TARIFFS.normal),
    publicDc: num(params.tariffs?.publicDc, TARIFFS.publicDc),
  };
  const mix = normalizeMix(params.mix ?? lifestyle.mix);
  const homeEfficiency = clamp(num(params.homeEfficiency, HOME_CHARGE_EFFICIENCY), 0.5, 1);
  const dcEfficiency = clamp(num(params.dcEfficiency, DC_CHARGE_EFFICIENCY), 0.5, 1);

  const evPrice = Math.max(0, num(evSpec.price, 0));
  const icePrice = Math.max(0, num(iceSpec.price, 0));
  const evEfficiency = num(evSpec.efficiencyKwhPer100km, 16) > 0 ? num(evSpec.efficiencyKwhPer100km, 16) : 16;
  const iceKmPerL = num(iceSpec.kmPerL, 15) > 0 ? num(iceSpec.kmPerL, 15) : 15;
  const homeSetupCost = clamp(num(params.homeSetupCost, lifestyle.homeSetupCost), 0, 900000);

  /* ---- EV energy cost / year ---- */
  const kwhPerYear = (annualKm * evEfficiency) / 100;
  const publicKwh = kwhPerYear * mix.publicDc;
  const homeKwh = kwhPerYear - publicKwh;
  const homeWeight = mix.offPeak + mix.normal; // > 0 unless 100% public
  const homeBlend = homeWeight > 0 ? (tariffs.offPeak * mix.offPeak + tariffs.normal * mix.normal) / homeWeight : 0;
  const evEnergyYear = (homeKwh / homeEfficiency) * homeBlend + (publicKwh / dcEfficiency) * tariffs.publicDc;
  const homeOnlyEnergyYear = (kwhPerYear / homeEfficiency) * tariffs.offPeak;
  const publicChargePremium = Math.max(0, evEnergyYear - homeOnlyEnergyYear);

  /* ---- ICE energy cost / year ---- */
  const fuelPrice = num(
    params.fuelPrice,
    FUEL_PRICES[iceSpec.fuelType] ?? FUEL_PRICES['Gasohol 91'],
  );
  const litersPerYear = annualKm / iceKmPerL;
  const iceEnergyYear = litersPerYear * fuelPrice;

  /* ---- fixed yearly costs ---- */
  const evInsurance = Math.max(0, num(evSpec.insuranceYear, 0));
  const evMaintenance = Math.max(0, num(evSpec.maintenanceYear, 0));
  const evRoadTax = Math.max(0, num(evSpec.roadTaxYear, 0));
  const iceInsurance = Math.max(0, num(iceSpec.insuranceYear, 0));
  const iceMaintenance = Math.max(0, num(iceSpec.maintenanceYear, 0));
  const iceRoadTax = Math.max(0, num(iceSpec.roadTaxYear, 0));

  const evRunning = evEnergyYear + evInsurance + evMaintenance + evRoadTax;
  const iceRunning = iceEnergyYear + iceInsurance + iceMaintenance + iceRoadTax;

  /* ---- financing ---- */
  const paymentMode = params.paymentMode === 'loan' ? 'loan' : 'cash';
  const downPaymentPct = clamp(num(params.downPaymentPct, FINANCE.downPaymentPct), 0, 90);
  const loanYears = clamp(num(params.loanYears, FINANCE.loanYears), 0.5, 10);
  const loanMonths = Math.max(1, Math.round(loanYears * 12));
  const evInterestRate = clamp(num(params.evInterestRate, FINANCE.evInterestRate), 0, 30);
  const iceInterestRate = clamp(num(params.iceInterestRate, FINANCE.iceInterestRate), 0, 30);

  const evPlan = loanPlan({
    price: evPrice,
    ratePct: evInterestRate,
    mode: paymentMode,
    downPct: downPaymentPct,
    loanMonths,
    horizonMonths: months,
  });
  const icePlan = loanPlan({
    price: icePrice,
    ratePct: iceInterestRate,
    mode: paymentMode,
    downPct: downPaymentPct,
    loanMonths,
    horizonMonths: months,
  });

  /* ---- monthly out-of-pocket (the number a buyer actually feels) ---- */
  const monthlyPaymentEv = evPlan.monthlyPayment;
  const monthlyPaymentIce = icePlan.monthlyPayment;
  const monthlyFixedEv = (evInsurance + evMaintenance + evRoadTax) / 12;
  const monthlyFixedIce = (iceInsurance + iceMaintenance + iceRoadTax) / 12;
  const monthlyEnergyEv = evEnergyYear / 12;
  const monthlyEnergyIce = iceEnergyYear / 12;
  const monthlyTotalEv = monthlyPaymentEv + monthlyEnergyEv + monthlyFixedEv;
  const monthlyTotalIce = monthlyPaymentIce + monthlyEnergyIce + monthlyFixedIce;

  /* ---- resale value ---- */
  const includeResale = toBool(params.includeResale, true);
  const evResalePctAt5Yr = clamp(num(params.evResalePctAt5Yr, RESALE.evPctAt5Yr), 1, 100);
  const iceResalePctAt5Yr = clamp(num(params.iceResalePctAt5Yr, RESALE.icePctAt5Yr), 1, 100);
  const evCurve = resaleCurve(evResalePctAt5Yr, RESALE.evFloorPct);
  const iceCurve = resaleCurve(iceResalePctAt5Yr, RESALE.iceFloorPct);
  // Value is derived from the same 1-decimal percentage we display, so a
  // reader can check the maths on paper.
  const evResaleAt = (year) => round((evPrice * round(evCurve(year), 1)) / 100);
  const iceResaleAt = (year) => round((icePrice * round(iceCurve(year), 1)) / 100);

  /* ---- monthly cumulative cost of ownership, sampled once per year ---- */
  const evUpfront = evPlan.upfront + homeSetupCost;
  const iceUpfront = icePlan.upfront;
  const evMonthlyRunning = evRunning / 12;
  const iceMonthlyRunning = iceRunning / 12;
  const evMonthlyPay = evPlan.monthlyPayment;
  const iceMonthlyPay = icePlan.monthlyPayment;
  const evPayMonths = evPlan.payMonths;
  const icePayMonths = icePlan.payMonths;
  const evBalloon = evPlan.balloon;
  const iceBalloon = icePlan.balloon;

  const evCumulative = [round(evUpfront, 0)];
  const iceCumulative = [round(iceUpfront, 0)];
  const savingsByYear = [round(iceUpfront - evUpfront, 0)];
  const netSavingsByYear = [
    includeResale
      ? round(iceUpfront - iceResaleAt(0) - (evUpfront - evResaleAt(0)), 0)
      : round(iceUpfront - evUpfront, 0),
  ];

  let crossing = -1;
  let crossingFrac = 0;
  let gapBefore = iceUpfront - evUpfront;
  let prevGap = gapBefore;
  let evLast = evUpfront;
  let iceLast = iceUpfront;

  for (let m = 1; m <= months; m += 1) {
    const settle = m === months ? 1 : 0;
    const evValue =
      evUpfront + evMonthlyRunning * m + evMonthlyPay * (m < evPayMonths ? m : evPayMonths) + settle * evBalloon;
    const iceValue =
      iceUpfront + iceMonthlyRunning * m + iceMonthlyPay * (m < icePayMonths ? m : icePayMonths) + settle * iceBalloon;
    const gap = iceValue - evValue;
    if (crossing === -1 && gap >= 0) {
      crossing = m;
      crossingFrac = gap === prevGap ? 0 : prevGap / (prevGap - gap);
    }
    gapBefore = prevGap;
    prevGap = gap;
    evLast = evValue;
    iceLast = iceValue;
    if (m % 12 === 0) {
      const y = m / 12;
      evCumulative.push(round(evValue, 0));
      iceCumulative.push(round(iceValue, 0));
      savingsByYear.push(round(gap, 0));
      netSavingsByYear.push(
        includeResale
          ? round(iceValue - iceResaleAt(y) - (evValue - evResaleAt(y)), 0)
          : round(gap, 0),
      );
    }
  }

  const grossEv = round(evLast, 0);
  const grossIce = round(iceLast, 0);
  const evResaleValue = evResaleAt(years);
  const iceResaleValue = iceResaleAt(years);
  const netEv = includeResale ? round(grossEv - evResaleValue, 0) : grossEv;
  const netIce = includeResale ? round(grossIce - iceResaleValue, 0) : grossIce;

  /* ---- break-even (monthly granularity, interpolated) ---- */
  let breakEven = null;
  let breakEvenReason = null;
  if (evCumulative[0] < iceCumulative[0]) {
    breakEvenReason = 'ev-cheaper-day-0';
  } else if (crossing !== -1) {
    const exactMonths = crossing - 1 + clamp(crossingFrac, 0, 1);
    const parts = splitMonths(exactMonths);
    breakEven = { ...parts, monthsToBreakEven: round(exactMonths, 1) };
  } else {
    breakEvenReason = prevGap - gapBefore > 0 ? 'beyond-horizon' : 'never';
  }

  const difference = round(netIce - netEv);
  const differenceGross = round(grossIce - grossEv);
  const cheaper = difference > 0 ? 'ev' : difference < 0 ? 'ice' : 'tie';
  const horizonKm = annualKm * years;
  const pick = (array, y) => (y <= years ? round(array[y]) : null);

  const evSpecOut = {
    name: evSpec.name || 'รถ EV',
    slug: evSpec.slug || '',
    segment: evSpec.segment || '',
    price: round(evPrice),
    upfront: round(evPlan.upfront + homeSetupCost),
    downPayment: round(evPlan.downPayment),
    financed: round(evPlan.financed),
    monthlyPayment: round(evPlan.monthlyPayment),
    interestRate: round(evInterestRate, 2),
    interestPaid: round(evPlan.interestPaid),
    interestAllTerm: round(evPlan.interestAllTerm),
    balloon: round(evPlan.balloon),
    energyPerYear: round(evEnergyYear),
    energyPerMonth: round(monthlyEnergyEv),
    insurancePerYear: round(evInsurance),
    maintenancePerYear: round(evMaintenance),
    roadTaxPerYear: round(evRoadTax),
    yearlyCost: round(evRunning),
    monthlyCost: round(evRunning / 12),
    monthlyTotal: round(monthlyTotalEv),
    kwhPerYear: round(kwhPerYear, 1),
    kwhPerMonth: round(kwhPerYear / 12, 1),
    costPerKm: annualKm > 0 ? round(evRunning / annualKm, 2) : 0,
    totalPerKm: horizonKm > 0 ? round(grossEv / horizonKm, 2) : 0,
    totalSpent: grossEv,
    resalePct: round(evCurve(years), 1),
    resaleValue: evResaleValue,
    netCost: netEv,
    realWorldRangeKm: evRealWorldRangeKm(evSpec),
    dc20to80Min: evDc20to80Min(evSpec),
    batteryKwh: round(num(evSpec.batteryKwh, 0), 1),
    efficiencyKwhPer100km: round(evEfficiency, 1),
    dcChargingKw: round(num(evSpec.dcChargingKw, 0), 0),
    cumulative: evCumulative,
  };

  const iceSpecOut = {
    name: iceSpec.name || 'รถน้ำมัน',
    slug: iceSpec.slug || '',
    segment: iceSpec.segment || '',
    fuelType: iceSpec.fuelType || 'Gasohol 91',
    price: round(icePrice),
    upfront: round(icePlan.upfront),
    downPayment: round(icePlan.downPayment),
    financed: round(icePlan.financed),
    monthlyPayment: round(icePlan.monthlyPayment),
    interestRate: round(iceInterestRate, 2),
    interestPaid: round(icePlan.interestPaid),
    interestAllTerm: round(icePlan.interestAllTerm),
    balloon: round(icePlan.balloon),
    energyPerYear: round(iceEnergyYear),
    energyPerMonth: round(monthlyEnergyIce),
    fuelPrice: round(fuelPrice, 2),
    insurancePerYear: round(iceInsurance),
    maintenancePerYear: round(iceMaintenance),
    roadTaxPerYear: round(iceRoadTax),
    yearlyCost: round(iceRunning),
    monthlyCost: round(iceRunning / 12),
    monthlyTotal: round(monthlyTotalIce),
    litersPerYear: round(litersPerYear, 1),
    kmPerL: round(iceKmPerL, 1),
    costPerKm: annualKm > 0 ? round(iceRunning / annualKm, 2) : 0,
    totalPerKm: horizonKm > 0 ? round(grossIce / horizonKm, 2) : 0,
    totalSpent: grossIce,
    resalePct: round(iceCurve(years), 1),
    resaleValue: iceResaleValue,
    netCost: netIce,
    cumulative: iceCumulative,
  };

  return {
    years,
    annualKm,
    months,
    lifestyle: {
      key: lifestyle.key,
      label: lifestyle.label,
      shortLabel: lifestyle.shortLabel,
      note: lifestyle.note,
      mix: { ...mix },
      mixHomeShare: round(mix.offPeak + mix.normal, 3),
    },
    homeSetupCost: round(homeSetupCost),
    paymentMode,
    finance: {
      downPaymentPct: round(downPaymentPct, 0),
      loanYears: round(loanMonths / 12, 1),
      loanMonths,
      evInterestRate: round(evInterestRate, 2),
      iceInterestRate: round(iceInterestRate, 2),
    },
    loan: {
      mode: paymentMode,
      downPaymentPct: round(downPaymentPct, 0),
      loanMonths,
      monthsElapsed: Math.min(loanMonths, months),
      ev: {
        downPayment: round(evPlan.downPayment),
        financed: round(evPlan.financed),
        monthlyPayment: round(evPlan.monthlyPayment),
        interestPaid: round(evPlan.interestPaid),
        interestAllTerm: round(evPlan.interestAllTerm),
        balloon: round(evPlan.balloon),
      },
      ice: {
        downPayment: round(icePlan.downPayment),
        financed: round(icePlan.financed),
        monthlyPayment: round(icePlan.monthlyPayment),
        interestPaid: round(icePlan.interestPaid),
        interestAllTerm: round(icePlan.interestAllTerm),
        balloon: round(icePlan.balloon),
      },
    },
    resale: {
      included: includeResale,
      evPctAt5Yr: round(evResalePctAt5Yr, 0),
      icePctAt5Yr: round(iceResalePctAt5Yr, 0),
      evFloorPct: RESALE.evFloorPct,
      iceFloorPct: RESALE.iceFloorPct,
      evValue: evResaleValue,
      iceValue: iceResaleValue,
    },
    monthlyPaymentEv: round(monthlyPaymentEv),
    monthlyPaymentIce: round(monthlyPaymentIce),
    monthlyTotalEv: round(monthlyTotalEv),
    monthlyTotalIce: round(monthlyTotalIce),
    monthlyGap: round(monthlyTotalIce - monthlyTotalEv),
    ev: evSpecOut,
    ice: iceSpecOut,
    grossTco: { ev: grossEv, ice: grossIce, difference: differenceGross },
    netTco: { ev: netEv, ice: netIce, difference, includeResale },
    evResaleValue,
    iceResaleValue,
    netCostEv: netEv,
    netCostIce: netIce,
    yearly: Array.from({ length: years + 1 }, (_, y) => ({
      year: y,
      evCumulative: evCumulative[y],
      iceCumulative: iceCumulative[y],
      saving: savingsByYear[y],
      netSaving: netSavingsByYear[y],
    })),
    savingsByYear,
    netSavingsByYear,
    netSavings: {
      year5: pick(savingsByYear, 5),
      year7: pick(savingsByYear, 7),
      year10: pick(savingsByYear, 10),
    },
    netSavingsAfterResale: {
      year5: pick(netSavingsByYear, 5),
      year7: pick(netSavingsByYear, 7),
      year10: pick(netSavingsByYear, 10),
    },
    annualSaving: round(iceRunning - evRunning),
    publicChargePremium: round(publicChargePremium),
    difference,
    differenceGross,
    cheaper,
    cheaperOverHorizon: round(Math.abs(difference)),
    breakEven,
    breakEvenReason,
  };
}

function normalizeMix(mix) {
  const raw = {
    offPeak: Math.max(0, num(mix?.offPeak, CHARGING_MIX.offPeak)),
    normal: Math.max(0, num(mix?.normal, CHARGING_MIX.normal)),
    publicDc: Math.max(0, num(mix?.publicDc, CHARGING_MIX.publicDc)),
  };
  const sum = raw.offPeak + raw.normal + raw.publicDc;
  if (sum <= 0) return { ...CHARGING_MIX };
  return {
    offPeak: raw.offPeak / sum,
    normal: raw.normal / sum,
    publicDc: raw.publicDc / sum,
  };
}

/* ------------------------------------------------------------------ */
/* 1b) Road trip simulator — ทริปต่างจังหวัดที่คนไทยถามถึงจริง          */
/* ------------------------------------------------------------------ */

/**
 * Five highway trips a Thai buyer actually asks about. The distance is the
 * real driving distance for the trip named, not a straight line.
 */
export const THAI_ROAD_TRIPS = Object.freeze([
  Object.freeze({ id: 'pattaya', label: 'กทม. – พัทยา (ไป-กลับ)', shortLabel: 'พัทยา', distanceKm: 300 }),
  Object.freeze({ id: 'khaoyai', label: 'กทม. – เขาใหญ่ (ไป-กลับ)', shortLabel: 'เขาใหญ่', distanceKm: 360 }),
  Object.freeze({ id: 'huahin', label: 'กทม. – หัวหิน (ไป-กลับ)', shortLabel: 'หัวหิน', distanceKm: 400 }),
  Object.freeze({ id: 'chiangmai', label: 'กทม. – เชียงใหม่ (เที่ยวเดียว)', shortLabel: 'เชียงใหม่', distanceKm: 700 }),
  Object.freeze({ id: 'phuket', label: 'กทม. – ภูเก็ต (เที่ยวเดียว)', shortLabel: 'ภูเก็ต', distanceKm: 850 }),
]);

export const DEFAULT_ROAD_TRIP_ID = 'chiangmai';

/** Share of the real-world range the car covers before the first DC stop. */
export const ROAD_TRIP_FIRST_LEG = 0.85;
/** Share of the real-world range gained by every further DC stop (20 -> 80%). */
export const ROAD_TRIP_NEXT_LEG = 0.65;

/** Resolve a route by id, falling back to the default route. */
export function roadTripFor(routeId) {
  return (
    THAI_ROAD_TRIPS.find((route) => route.id === routeId) ||
    THAI_ROAD_TRIPS.find((route) => route.id === DEFAULT_ROAD_TRIP_ID) ||
    THAI_ROAD_TRIPS[0]
  );
}

/**
 * Price one highway trip for both cars.
 *
 * The EV leaves home on a full battery and covers 85% of its real-world
 * highway range before the first stop; each further DC stop (20 -> 80%) adds
 * 65% of that range. Charge time is the stop count times the car's own
 * 20 -> 80% DC time. The first-leg energy is billed at the home rate, the
 * rest at the public DC rate — the mix a real trip uses.
 *
 * @param {Object} params
 * @param {EvSpec} [params.ev]
 * @param {IceSpec} [params.ice]
 * @param {string} [params.routeId]   "pattaya" | "khaoyai" | "huahin" | "chiangmai" | "phuket"
 * @param {number} [params.fuelPrice]
 * @param {{home?:number, publicDc?:number, offPeak?:number, homeEfficiency?:number, dcEfficiency?:number}} [params.energyRates]
 */
export function calcRoadTrip(params = {}) {
  const evSpec = params.ev || {};
  const iceSpec = params.ice || {};
  const route = roadTripFor(params.routeId);
  const distanceKm = route.distanceKm;

  const efficiency = num(evSpec.efficiencyKwhPer100km, 16) > 0 ? num(evSpec.efficiencyKwhPer100km, 16) : 16;
  const kmPerL = num(iceSpec.kmPerL, 15) > 0 ? num(iceSpec.kmPerL, 15) : 15;
  const rates = params.energyRates || {};
  const homeRate = Math.max(0, num(rates.home ?? rates.offPeak, TARIFFS.offPeak));
  const publicRate = Math.max(0, num(rates.publicDc, TARIFFS.publicDc));
  const homeEfficiency = clamp(num(rates.homeEfficiency, HOME_CHARGE_EFFICIENCY), 0.5, 1);
  const dcEfficiency = clamp(num(rates.dcEfficiency, DC_CHARGE_EFFICIENCY), 0.5, 1);
  const fuelPrice = Math.max(
    0,
    num(params.fuelPrice, FUEL_PRICES[iceSpec.fuelType] ?? FUEL_PRICES['Gasohol 91']),
  );

  const realWorldRangeKm = evRealWorldRangeKm(evSpec);
  const dc20to80Min = evDc20to80Min(evSpec);
  const firstLegKm = realWorldRangeKm * ROAD_TRIP_FIRST_LEG;
  const nextLegKm = realWorldRangeKm * ROAD_TRIP_NEXT_LEG;
  const stops =
    realWorldRangeKm <= 0
      ? 0
      : distanceKm <= firstLegKm
        ? 0
        : Math.ceil((distanceKm - firstLegKm) / Math.max(1, nextLegKm));
  const chargeMinutes = stops * dc20to80Min;

  /* energy split: first leg charged at home, the rest at public DC */
  const kwhUsed = (distanceKm * efficiency) / 100;
  const homeKwh = (Math.min(distanceKm, firstLegKm) * efficiency) / 100;
  const publicKwh = Math.max(0, kwhUsed - homeKwh);
  const evHomeCost = (homeKwh / homeEfficiency) * homeRate;
  const evPublicCost = (publicKwh / dcEfficiency) * publicRate;
  const evTripCost = evHomeCost + evPublicCost;

  const litersUsed = distanceKm / kmPerL;
  const iceTripCost = litersUsed * fuelPrice;
  const tripSaving = iceTripCost - evTripCost;

  return {
    routeId: route.id,
    route: { id: route.id, label: route.label, shortLabel: route.shortLabel, distanceKm },
    distanceKm,
    realWorldRangeKm,
    firstLegKm: round(firstLegKm, 0),
    nextLegKm: round(nextLegKm, 0),
    stops,
    needsStops: stops > 0,
    chargeMinutes: round(chargeMinutes, 0),
    dc20to80Min: round(dc20to80Min, 0),
    kwhUsed: round(kwhUsed, 1),
    homeKwh: round(homeKwh, 1),
    publicKwh: round(publicKwh, 1),
    evHomeCost: round(evHomeCost, 0),
    evPublicCost: round(evPublicCost, 0),
    evTripCost: round(evTripCost, 0),
    litersUsed: round(litersUsed, 1),
    iceTripCost: round(iceTripCost, 0),
    tripSaving: round(tripSaving, 0),
    evCostPerKm: distanceKm > 0 ? round(evTripCost / distanceKm, 2) : 0,
    iceCostPerKm: distanceKm > 0 ? round(iceTripCost / distanceKm, 2) : 0,
    fuelPrice: round(fuelPrice, 2),
    homeRate: round(homeRate, 2),
    publicRate: round(publicRate, 2),
    costRatio: evTripCost > 0 ? round(iceTripCost / evTripCost, 2) : 0,
    ev: { name: evSpec.name || 'รถ EV', slug: evSpec.slug || '' },
    ice: { name: iceSpec.name || 'รถน้ำมัน', slug: iceSpec.slug || '' },
  };
}

/* ------------------------------------------------------------------ */
/* 2) Honest neutral verdict                                          */
/* ------------------------------------------------------------------ */

export const RECOMMENDATIONS = Object.freeze({
  ev: 'แนะนำ EV',
  ice: 'แนะนำ ICE / HEV',
  tie: 'สูสีกัน (ขึ้นอยู่กับการใช้งาน)',
});

/**
 * Turn a calcEvVsIce() result into a neutral, input-specific recommendation:
 * EV, ICE/HEV, or "สูสีกัน" — with exactly three concrete reasons.
 *
 * @param {ReturnType<typeof calcEvVsIce>} result
 * @returns {{recommendation:string, tone:string, label:string, title:string, summary:string, reasons:string[], threshold:number}}
 */
export function buildVerdict(result = {}) {
  const ev = result.ev || {};
  const ice = result.ice || {};
  const evName = ev.name || 'รถ EV';
  const iceName = ice.name || 'รถน้ำมัน';
  const years = Math.max(1, Math.round(num(result.years, DEFAULTS.years)));
  const annualKm = Math.max(0, num(result.annualKm, 0));
  const difference = num(result.difference, 0); // > 0 => EV cheaper net
  const grossRef = Math.max(1, Math.abs(num(result.grossTco?.ice, num(ice.totalSpent, 1))));
  const threshold = Math.max(15000, round(grossRef * 0.015));

  const recommendation = difference > threshold ? 'ev' : difference < -threshold ? 'ice' : 'tie';
  const label = RECOMMENDATIONS[recommendation];
  const lifestyleKey = result.lifestyle?.key || DEFAULT_LIFESTYLE_KEY;
  const includedResale = result.resale?.included !== false;

  /* ---- reason 1: real monthly out-of-pocket ---- */
  const monthlyEv = Math.round(num(result.monthlyTotalEv, 0));
  const monthlyIce = Math.round(num(result.monthlyTotalIce, 0));
  const monthlyGap = monthlyIce - monthlyEv;
  const monthlyReason =
    monthlyGap > 0
      ? `รายจ่ายจริงต่อเดือน EV ${formatThb(monthlyEv)} น้อยกว่า ${iceName} ${formatThb(monthlyIce)} อยู่ ${formatThb(monthlyGap)}`
      : monthlyGap < 0
        ? `รายจ่ายจริงต่อเดือน EV ${formatThb(monthlyEv)} แพงกว่า ${iceName} ${formatThb(monthlyIce)} อยู่ ${formatThb(-monthlyGap)}`
        : `รายจ่ายจริงต่อเดือน EV ${formatThb(monthlyEv)} เท่ากับ ${iceName} ${formatThb(monthlyIce)} พอดี`;

  /* ---- reason 2: energy at the user's exact distance ---- */
  const energySaving = num(ice.energyPerYear, 0) - num(ev.energyPerYear, 0);
  let energyReason;
  if (lifestyleKey === 'condo') {
    energyReason = `ชาร์จตู้สาธารณะ 100% ทำให้ค่าไฟ ${formatThb(ev.energyPerYear)}/ปี แพงกว่าชาร์จบ้านช่วง TOU อยู่ ${formatThb(result.publicChargePremium)}/ปี`;
  } else if (lifestyleKey === 'house-normal') {
    energyReason = `ที่ ${formatNumber(annualKm)} กม./ปี ค่าไฟ ${formatThb(ev.energyPerYear)}/ปี (มิเตอร์ปกติ) เทียบค่าน้ำมัน ${formatThb(ice.energyPerYear)}/ปี ของ ${iceName}`;
  } else {
    energyReason = `ที่ ${formatNumber(annualKm)} กม./ปี ค่าไฟ ${formatThb(ev.energyPerYear)}/ปี (TOU กลางคืน) เทียบค่าน้ำมัน ${formatThb(ice.energyPerYear)}/ปี — ${describeSaving(energySaving)} ต่อปี`;
  }

  /* ---- reason 3: resale value or financing interest ---- */
  let resaleReason;
  if (includedResale) {
    const evRv = num(ev.resaleValue, 0);
    const iceRv = num(ice.resaleValue, 0);
    const who =
      evRv >= iceRv
        ? `EV ขายต่อได้มากกว่า ${formatThb(evRv - iceRv)}`
        : `${iceName} ขายต่อได้มากกว่า ${formatThb(iceRv - evRv)}`;
    resaleReason = `มูลค่าขายต่อปีที่ ${years}: EV เหลือ ${formatPct(ev.resalePct)} (${formatThb(evRv)}) · ${iceName} เหลือ ${formatPct(ice.resalePct)} (${formatThb(iceRv)}) — ${who}`;
  } else if (result.paymentMode === 'loan') {
    resaleReason = `ดอกเบี้ยผ่อนรวม ${Math.round(num(result.loan?.loanMonths, 60) / 12)} ปี: EV ${formatThb(result.loan?.ev?.interestPaid)} · ${iceName} ${formatThb(result.loan?.ice?.interestPaid)}`;
  } else {
    resaleReason = `โหมดซื้อสดไม่หักมูลค่าขายต่อ — ต้นทุนรวม EV ${formatThb(result.grossTco?.ev)} เทียบ ${iceName} ${formatThb(result.grossTco?.ice)}`;
  }

  /* ---- headline + one-paragraph summary ---- */
  let title;
  let summary;
  if (recommendation === 'ev') {
    title = `ควรเลือก ${evName}`;
    summary = includedResale
      ? `หลังหักมูลค่าขายต่อปีที่ ${years} แล้ว EV ยังถูกกว่า ${formatThb(difference)} ที่ ${formatNumber(annualKm)} กม./ปี`
      : `ใน ${years} ปี EV ถูกกว่า ${formatThb(difference)} ที่ ${formatNumber(annualKm)} กม./ปี (ยังไม่หักมูลค่าขายต่อ)`;
  } else if (recommendation === 'ice') {
    title = `ควรเลือก ${iceName}`;
    const gap = formatThb(-difference);
    const priceGap = Math.abs(num(ev.price, 0) - num(ice.price, 0));
    if (lifestyleKey === 'condo') {
      summary = `ชาร์จสาธารณะเป็นหลัก ค่าไฟไม่ถูกพอจะชดเชยราคารถที่ต่างกัน ${formatThb(priceGap)} — ${iceName} ประหยัดกว่า ${gap} ใน ${years} ปี`;
    } else if (annualKm < 10000) {
      summary = `ขับเพียง ${formatNumber(annualKm)} กม./ปี ค่าไฟที่ประหยัดได้ไม่พอชดเชยราคารถและค่าเสื่อม — ${iceName} ประหยัดกว่า ${gap} ใน ${years} ปี`;
    } else {
      summary = `หลังหักมูลค่าขายต่อและดอกเบี้ยแล้ว ${iceName} ถูกกว่า ${gap} ใน ${years} ปี`;
    }
  } else {
    title = 'สูสีกัน (ขึ้นอยู่กับการใช้งาน)';
    summary = `ต่างกันเพียง ${formatThb(Math.abs(difference))} ใน ${years} ปี — เลือกตามที่ชาร์จได้จริง ขนาดรถ และความชอบ`;
  }

  return {
    recommendation,
    tone: recommendation,
    label,
    title,
    summary,
    reasons: [monthlyReason, energyReason, resaleReason],
    threshold,
  };
}

/* ------------------------------------------------------------------ */
/* 3) Charging cost (TOU / normal / public DC)                        */
/* ------------------------------------------------------------------ */

/**
 * Cost of charging one EV, per session / month / km, plus TOU payback.
 *
 * @param {Object} params
 * @param {number} params.batteryKwh
 * @param {number} [params.efficiencyKwhPer100km=16]
 * @param {number} [params.monthlyKm=1200]
 * @param {number} [params.touUpgradeCost=3500]
 * @param {{offPeak:number,onPeak:number,normal:number,publicDc:number}} [params.tariffs]
 * @param {{offPeak:number,normal:number,publicDc:number}} [params.mix]
 * @param {number} [params.homeEfficiency]
 * @param {number} [params.dcEfficiency]
 */
export function calcChargingCost(params = {}) {
  const batteryKwh = Math.max(0, num(params.batteryKwh, 45));
  const efficiency = num(params.efficiencyKwhPer100km, 16) > 0 ? num(params.efficiencyKwhPer100km, 16) : 16;
  const monthlyKm = Math.max(0, num(params.monthlyKm, DEFAULTS.monthlyKm));
  const touUpgradeCost = Math.max(0, num(params.touUpgradeCost, DEFAULTS.touUpgradeCost));
  const homeEfficiency = clamp(num(params.homeEfficiency, HOME_CHARGE_EFFICIENCY), 0.5, 1);
  const dcEfficiency = clamp(num(params.dcEfficiency, DC_CHARGE_EFFICIENCY), 0.5, 1);

  const tariffs = {
    offPeak: num(params.tariffs?.offPeak, TARIFFS.offPeak),
    onPeak: num(params.tariffs?.onPeak, TARIFFS.onPeak),
    normal: num(params.tariffs?.normal, TARIFFS.normal),
    publicDc: num(params.tariffs?.publicDc, TARIFFS.publicDc),
  };
  const mix = normalizeMix(params.mix);

  const kwhPerMonth = (monthlyKm * efficiency) / 100;
  const partialKwh = batteryKwh * 0.6; // 20% -> 80%

  const definitions = [
    {
      key: 'offPeak',
      label: 'TOU ช่วง Off-Peak',
      detail: '22:00–09:00',
      bahtPerKwh: tariffs.offPeak,
      efficiency: homeEfficiency,
      note: 'ถูกที่สุดสำหรับคนชาร์จข้ามคืน',
    },
    {
      key: 'onPeak',
      label: 'TOU ช่วง On-Peak',
      detail: '09:00–22:00',
      bahtPerKwh: tariffs.onPeak,
      efficiency: homeEfficiency,
      note: 'ชาร์จกลางวันช่วง TOU แพงกว่ามิเตอร์ปกติ',
    },
    {
      key: 'normal',
      label: 'มิเตอร์ปกติ',
      detail: 'อัตราบ้านอยู่อาศัย',
      bahtPerKwh: tariffs.normal,
      efficiency: homeEfficiency,
      note: 'ไม่ต้องเปลี่ยนมิเตอร์ เหมาะกับคนชาร์จนาน ๆ ครั้ง',
    },
    {
      key: 'publicDc',
      label: 'สถานี DC สาธารณะ',
      detail: 'ชาร์จเร็ว',
      bahtPerKwh: tariffs.publicDc,
      efficiency: dcEfficiency,
      note: 'ใช้เมื่อจำเป็นระหว่างทาง ไม่ใช่ตัวเลือกหลัก',
    },
  ];

  const options = definitions.map((def) => {
    const fullKwh = batteryKwh / def.efficiency;
    const monthlyCost = (kwhPerMonth / def.efficiency) * def.bahtPerKwh;
    return {
      key: def.key,
      label: def.label,
      detail: def.detail,
      note: def.note,
      bahtPerKwh: round(def.bahtPerKwh, 2),
      fullChargeCost: round(fullKwh * def.bahtPerKwh),
      partialChargeCost: round((partialKwh / def.efficiency) * def.bahtPerKwh),
      monthlyKwh: round(kwhPerMonth, 1),
      monthlyCost: round(monthlyCost),
      costPerKm: monthlyKm > 0 ? round(monthlyCost / monthlyKm, 2) : 0,
      yearlyCost: round(monthlyCost * 12),
    };
  });

  const mixedPricePerKwh =
    tariffs.offPeak * mix.offPeak +
    tariffs.normal * mix.normal +
    tariffs.publicDc * mix.publicDc;
  // Losses apply per source; approximate with a weighted efficiency.
  const weightedEfficiency =
    (mix.offPeak + mix.normal) * homeEfficiency + mix.publicDc * dcEfficiency;
  const mixMonthlyCost = (kwhPerMonth / (weightedEfficiency || 1)) * mixedPricePerKwh;

  const homeMonthlyKwh = kwhPerMonth * (mix.offPeak + mix.normal);
  const touMonthlySaving = (homeMonthlyKwh / homeEfficiency) * (tariffs.normal - tariffs.offPeak);
  const paybackMonths =
    touMonthlySaving > 0 && touUpgradeCost > 0
      ? touUpgradeCost / touMonthlySaving
      : touMonthlySaving > 0
        ? 0
        : null;

  return {
    batteryKwh: round(batteryKwh, 1),
    efficiencyKwhPer100km: round(efficiency, 1),
    monthlyKm,
    kwhPerMonth: round(kwhPerMonth, 1),
    kwhPerFullCharge: round(batteryKwh, 1),
    options,
    mix: { ...mix },
    mixCost: {
      monthly: round(mixMonthlyCost),
      yearly: round(mixMonthlyCost * 12),
      perKm: monthlyKm > 0 ? round(mixMonthlyCost / monthlyKm, 2) : 0,
      blendedBahtPerKwh: round(mixedPricePerKwh, 2),
    },
    cheapest: options.reduce((best, opt) => (opt.monthlyCost < best.monthlyCost ? opt : best), options[0]).key,
    realWorldRangeKm: evRealWorldRangeKm({ batteryKwh, efficiencyKwhPer100km: efficiency }),
    tou: {
      upgradeCost: round(touUpgradeCost),
      monthlySaving: round(touMonthlySaving),
      annualSaving: round(touMonthlySaving * 12),
      paybackMonths: paybackMonths === null ? null : round(paybackMonths, 1),
      paybackLabel:
        paybackMonths === null
          ? 'ไม่คุ้มเมื่อเทียบกับมิเตอร์ปกติ'
          : formatMonths(paybackMonths),
      fiveYearSaving: round(touMonthlySaving * 12 * 5 - touUpgradeCost),
    },
  };
}

/* ------------------------------------------------------------------ */
/* 4) Solar + EV ROI                                                  */
/* ------------------------------------------------------------------ */

/**
 * Home solar savings, payback and 25-year cumulative cashflow.
 *
 * @param {Object} params
 * @param {number} [params.monthlyBill=4500]
 * @param {number} [params.daytimeUsageShare=0.35]
 * @param {number} [params.systemSizeKw=5]
 * @param {number} [params.evKwhPerDay=0]
 * @param {number} [params.installCost] price of the whole system
 * @param {number} [params.retailRate=4.2]
 * @param {number} [params.yieldPerKwpPerDay=4.0]
 * @param {number} [params.degradation=0.005]
 * @param {number} [params.annualMaintenance=1500]
 * @param {number} [params.years=25]
 */
export function calcSolarRoi(params = {}) {
  const monthlyBill = Math.max(0, num(params.monthlyBill, DEFAULTS.monthlyBill));
  const daytimeUsageShare = clamp(num(params.daytimeUsageShare, DEFAULTS.daytimeUsageShare), 0, 1);
  const systemSizeKw = Math.max(0, num(params.systemSizeKw, DEFAULTS.systemSizeKw));
  const evKwhPerDay = Math.max(0, num(params.evKwhPerDay, 0));
  const retailRate = num(params.retailRate, SOLAR.retailRate) > 0 ? num(params.retailRate, SOLAR.retailRate) : SOLAR.retailRate;
  const yieldPerKwpPerDay =
    num(params.yieldPerKwpPerDay, SOLAR.yieldPerKwpPerDay) > 0
      ? num(params.yieldPerKwpPerDay, SOLAR.yieldPerKwpPerDay)
      : SOLAR.yieldPerKwpPerDay;
  const degradation = clamp(num(params.degradation, SOLAR.degradation), 0, 0.1);
  const annualMaintenance = Math.max(0, num(params.annualMaintenance, SOLAR.annualMaintenance));
  const years = clamp(Math.round(num(params.years, 25)), 1, 30);

  const defaultInstall =
    SOLAR.installCostBySize[String(systemSizeKw)] ??
    systemSizeKw * SOLAR.costPerKwpFallback;
  const installCost = Math.max(0, num(params.installCost, defaultInstall));

  const monthlyHomeKwh = monthlyBill > 0 ? monthlyBill / retailRate : 0;
  const monthlyDaytimeKwh = monthlyHomeKwh * daytimeUsageShare + evKwhPerDay * DAYS_PER_MONTH;
  const monthlyGenerationKwh = systemSizeKw * yieldPerKwpPerDay * DAYS_PER_MONTH;
  const selfConsumedKwh = Math.min(monthlyGenerationKwh, monthlyDaytimeKwh);
  const monthlySaving = selfConsumedKwh * retailRate;
  const annualSaving = monthlySaving * 12;
  const paybackYears = annualSaving > 0 ? installCost / annualSaving : null;

  const cashflow = [{ year: 0, saving: 0, maintenance: 0, cumulative: -round(installCost) }];
  let cumulative = -installCost;
  for (let y = 1; y <= years; y += 1) {
    const saving = annualSaving * (1 - degradation) ** (y - 1);
    const net = saving - annualMaintenance;
    cumulative += net;
    cashflow.push({
      year: y,
      saving: round(saving),
      maintenance: round(annualMaintenance),
      cumulative: round(cumulative),
    });
  }

  const parts =
    paybackYears === null || !Number.isFinite(paybackYears) || paybackYears > years
      ? null
      : splitMonths(paybackYears * 12);

  const netProfit25 = round(
    cashflow[Math.min(years, 25)].cumulative,
  );

  return {
    systemSizeKw: round(systemSizeKw, 1),
    installCost: round(installCost),
    yieldPerKwpPerDay,
    retailRate,
    monthlyBill: round(monthlyBill),
    monthlyHomeKwh: round(monthlyHomeKwh, 0),
    monthlyDaytimeKwh: round(monthlyDaytimeKwh, 0),
    monthlyGenerationKwh: round(monthlyGenerationKwh, 0),
    selfConsumedKwh: round(selfConsumedKwh, 0),
    selfConsumptionRate: monthlyGenerationKwh > 0 ? round(selfConsumedKwh / monthlyGenerationKwh, 3) : 0,
    monthlySaving: round(monthlySaving),
    annualSaving: round(annualSaving),
    savingPercentOfBill:
      monthlyBill > 0 ? round((monthlySaving / monthlyBill) * 100, 1) : 0,
    paybackYears: paybackYears === null ? null : round(paybackYears, 2),
    payback: parts,
    paybackLabel: parts ? parts.label : 'เกิน 25 ปี',
    cashflow,
    netProfit25,
    roiPercent25: installCost > 0 ? round((netProfit25 / installCost) * 100, 1) : 0,
    co2AvoidedKgPerYear: round(selfConsumedKwh * 12 * SOLAR.co2KgPerKwh, 0),
    years,
  };
}
