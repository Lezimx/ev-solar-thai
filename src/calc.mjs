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
  // A PHEV that has drained its pack burns the same benzine as any other car.
  'PHEV (เบนซิน + ไฟฟ้า)': 36.55,
});

export const TARIFFS = Object.freeze({
  offPeak: 2.64, // TOU 22:00–09:00 (รวม Ft + VAT โดยประมาณ)
  onPeak: 5.8, // TOU 09:00–22:00 (รวม Ft + VAT โดยประมาณ)
  normal: 4.18, // มิเตอร์ปกติ บ้านอยู่อาศัย
  publicDc: 7.5, // สถานีชาร์จ DC สาธารณะ
  condoAc: 5.5, // ไฟ AC ส่วนกลางในคอนโด/หอพัก (บวกกำไรนิติบุคคล)
});

/** Fallback mix when the caller passes nothing at all. */
export const CHARGING_MIX = Object.freeze({
  offPeak: 0.85,
  normal: 0,
  publicDc: 0.15,
});

export const HOME_CHARGE_EFFICIENCY = 0.9; // สูญเสีย ~10% ตอนชาร์จ AC
export const DC_CHARGE_EFFICIENCY = 0.92; // สูญเสีย ~8% ตอนชาร์จ DC (ตรงกับ DC_CHARGE_LOSS)

/** Flat-rate hire-purchase defaults for the Thai market. */
export const FINANCE = Object.freeze({
  downPaymentPct: 15,
  loanYears: 5,
  evInterestRate: 2.49, // % ต่อปี (flat rate)
  iceInterestRate: 2.79,
});

/**
 * Resale (depreciation) defaults — percentage of sticker price kept.
 *
 * `evPctAt5Yr` / `icePctAt5Yr` are only the FALLBACK for a vehicle that carries
 * no `resale5Yr` / `resale10Yr` of its own. Every car in data/vehicles.json now
 * declares its brand-tier curve, because a Toyota Hilux and a NETA V-II do not
 * lose value at anywhere near the same rate.
 */
export const RESALE = Object.freeze({
  evPctAt5Yr: 42,
  icePctAt5Yr: 55,
  evPctAt10Yr: 20,
  icePctAt10Yr: 32,
  evFloorPct: 15,
  iceFloorPct: 20,
  evFloorYear: 10,
  iceFloorYear: 10,
});

/** Thai brand resale tiers — the source of every `resale5Yr`/`resale10Yr`. */
export const RESALE_TIERS = Object.freeze({
  japaneseMainstream: Object.freeze({ label: 'Toyota / Honda / Isuzu', pct5: 0.6, pct10: 0.35 }),
  japaneseSecond: Object.freeze({ label: 'Mazda / Mitsubishi / Nissan / Ford / BYD PHEV', pct5: 0.5, pct10: 0.27 }),
  premiumEv: Object.freeze({ label: 'Tesla / BYD EV', pct5: 0.47, pct10: 0.21 }),
  chineseMain: Object.freeze({ label: 'MG / Deepal / GWM / AION / Geely / Zeekr', pct5: 0.42, pct10: 0.18 }),
  chineseBudget: Object.freeze({ label: 'NETA / Wuling / Omoda / Jaecoo', pct5: 0.37, pct10: 0.15 }),
});

/**
 * Realistic Thai charging lifestyles. The mix and the one-off home setup cost
 * travel together because they are the same real-world decision.
 *
 * `primaryRate` names the ONE tariff the buyer actually pays most of the time,
 * so the single "อัตราค่าไฟหลัก" override edits the right number and the hint
 * can quote the standard rate for the preset that is selected.
 * `rates` carries preset-specific tariffs (a condo's shared AC meter is not
 * billed at the same ฿4.18 as a house meter).
 */
export const LIFESTYLES = Object.freeze([
  Object.freeze({
    key: 'house-tou',
    label: 'บ้านเดี่ยว/ทาวน์โฮม (ชาร์จ TOU กลางคืน)',
    shortLabel: 'บ้าน + TOU',
    mix: Object.freeze({ offPeak: 0.85, normal: 0, publicDc: 0.15 }),
    primaryRate: 'offPeak',
    homeSetupCost: 25000,
    note: 'ชาร์จข้ามคืนที่บ้าน 85% + ตู้ DC สาธารณะ 15% · งบ wallbox + มิเตอร์ TOU ประมาณ 25,000 บาท',
  }),
  Object.freeze({
    key: 'house-normal',
    label: 'บ้าน (มิเตอร์ปกติ)',
    shortLabel: 'บ้าน มิเตอร์ปกติ',
    mix: Object.freeze({ offPeak: 0, normal: 0.85, publicDc: 0.15 }),
    primaryRate: 'normal',
    homeSetupCost: 15000,
    note: 'ชาร์จที่บ้านด้วยมิเตอร์เดิม 85% + ตู้ DC 15% · ค่า wallbox ประมาณ 15,000 บาท ไม่ต้องเปลี่ยนมิเตอร์',
  }),
  Object.freeze({
    key: 'condo-ac',
    label: 'คอนโด / หอพัก (ชาร์จ AC ส่วนกลาง)',
    shortLabel: 'คอนโด AC',
    mix: Object.freeze({ offPeak: 0, normal: 0.85, publicDc: 0.15 }),
    primaryRate: 'normal',
    rates: Object.freeze({ normal: TARIFFS.condoAc }),
    homeSetupCost: 0,
    note: 'ชาร์จตู้ AC ส่วนกลางของคอนโด 85% ที่ ฿5.50/หน่วย + ตู้ DC 15% · ไม่มีค่าติดตั้ง แต่ค่าไฟแพงกว่าบ้าน',
  }),
  Object.freeze({
    key: 'condo',
    label: 'คอนโด / ชาร์จตู้สาธารณะเป็นหลัก',
    shortLabel: 'คอนโด / DC สาธารณะ',
    mix: Object.freeze({ offPeak: 0, normal: 0, publicDc: 1 }),
    primaryRate: 'publicDc',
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
 * The one tariff a preset actually pays most of the time.
 * Drives both the "อัตราค่าไฟหลัก" override and its live `ค่ามาตรฐาน …` hint,
 * so the hint can never quote a rate the engine is not using.
 */
export function lifestyleStandardRate(lifestyle = LIFESTYLES[0]) {
  const key = ['offPeak', 'normal', 'publicDc'].includes(lifestyle?.primaryRate)
    ? lifestyle.primaryRate
    : 'offPeak';
  return { key, value: round(num(lifestyle?.rates?.[key], TARIFFS[key]), 2) };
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
 * data/vehicles.json stores `resale5Yr` / `resale10Yr` as ratios (0.60, 0.35)
 * because that is how a factor reads; the engine works in percentages (60, 35).
 * Anything ≤ 1 is a ratio, anything above is already a percentage.
 */
export function resalePct(value, fallback) {
  const n = num(value, NaN);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n <= 1 ? round(n * 100, 2) : n;
}

/**
 * Resale percentage at any year, anchored on the 5-year retention and
 * decaying smoothly further out, floored per fuel type.
 *
 * Passing `pctAt10Yr` turns the curve into two straight-line-in-log segments
 * (100% -> year-5 anchor -> year-10 anchor) so a brand-tier pair such as
 * Toyota 60/35 and NETA 37/15 both land on their published numbers instead of
 * a single made-up blanket rate. Without it the legacy one-segment curve runs
 * unchanged, so old callers and fixtures keep their exact numbers.
 */
export function resaleCurve(
  pctAt5Yr = RESALE.evPctAt5Yr,
  floorPct = RESALE.evFloorPct,
  pctAt10Yr = null,
) {
  const base = clamp(num(pctAt5Yr, RESALE.evPctAt5Yr), 1, 100);
  const keepPerYear = (base / 100) ** (1 / 5);
  const floor = clamp(num(floorPct, RESALE.evFloorPct), 0, 100);
  const anchor10 = clamp(num(pctAt10Yr, 0), 0, 100);
  const hasAnchor = anchor10 > 0 && anchor10 <= base;
  const keepAfter5 = hasAnchor ? (anchor10 / base) ** (1 / 5) : keepPerYear;
  return (year) => {
    const y = Math.max(0, num(year, 0));
    const raw = y <= 5 ? 100 * keepPerYear ** y : base * keepAfter5 ** (y - 5);
    return clamp(Math.max(raw, floor), 0, 100);
  };
}

/** Percentage a vehicle keeps at year N from its own declared resale pair. */
export function resalePctAt(spec = {}, year = 5, fallbackPct = RESALE.evPctAt5Yr) {
  const pct5 = clamp(resalePct(spec?.resale5Yr, fallbackPct), 1, 100);
  const pct10 = clamp(resalePct(spec?.resale10Yr, 0), 0, 100);
  return round(resaleCurve(pct5, RESALE.evFloorPct, pct10 || null)(year), 1);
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

/** Closest-priced hybrid to an arbitrary price (used to anchor the chip to the EV). */
export function closestHevToPrice(list = [], price = 0, excludeSlug = '') {
  const candidates = (list || []).filter(
    (item) => item && item.slug !== excludeSlug && isHybridVehicle(item),
  );
  if (!candidates.length) return null;
  const target = Math.max(0, num(price, 0));
  return candidates.reduce((best, item) =>
    Math.abs(num(item.price, 0) - target) < Math.abs(num(best.price, 0) - target) ? item : best,
  );
}

/**
 * The 1-click HEV chip for a pair: the hybrid closest in price to the EV the
 * buyer is looking at, so an ฿899,900 EV never offers a ฿599,900 hybrid.
 * Returns null when the pair already compares that very hybrid.
 */
export function hevSwitchSuggestion(list = [], { ev, ice } = {}) {
  const target = closestHevToPrice(list, ev?.price);
  if (!target) return null;
  if (ice?.slug && target.slug === ice.slug) return null;
  return target;
}

/**
 * Price gap under which two cars are genuinely cross-shopped in Thailand.
 * Used by the /compare/ "เฉพาะคู่งบใกล้กัน" toggle and by the relevance sort,
 * so the build order and the live filter can never disagree.
 */
export const SAME_BUDGET_THRESHOLD = 200000;

/**
 * Relevance of one EV-vs-ICE pair for a real buyer, largest first.
 *
 * A ฿1.75M Tesla against a ฿529k Almera is a page Google will never rank and no
 * buyer will ever read, so it sinks; a same-budget, high-popularity pair such as
 * BYD Atto 3 vs Honda HR-V e:HEV floats to the top.
 */
export function pairRelevance(ev, ice) {
  const gap = Math.abs(num(ev?.price, 0) - num(ice?.price, 0));
  const popularity = num(ev?.popularity, 0) + num(ice?.popularity, 0);
  const sameBudget = gap <= SAME_BUDGET_THRESHOLD ? 1 : 0;
  return round(sameBudget * 1000 + popularity - gap / 10000, 2);
}

/** True when the two cars sit inside the same Thai shopping budget band. */
export function isSameBudgetPair(ev, ice) {
  return Math.abs(num(ev?.price, 0) - num(ice?.price, 0)) <= SAME_BUDGET_THRESHOLD;
}

/**
 * Determine whether an EV vs ICE comparison pair is realistic enough to index
 * in search engines (sitemap.xml + index,follow). Non-indexable pairs are
 * still built so existing links and calculator selections keep working, but
 * they carry `<meta name="robots" content="noindex,follow">`.
 */
export function isIndexablePair(ev, ice) {
  if (!ev || !ice) return false;
  const evSeg = String(ev.segment || '');
  const iceSeg = String(ice.segment || '');

  // 1) Exclude pickup trucks (no EV in the dataset is a pickup truck).
  if (/กระบะ|pickup/i.test(iceSeg) || /กระบะ|pickup/i.test(evSeg)) return false;

  // 2) Exclude extreme price gaps (> 1.75x).
  const evPrice = num(ev.price, 0);
  const icePrice = num(ice.price, 0);
  if (evPrice <= 0 || icePrice <= 0) return false;
  if (Math.max(evPrice, icePrice) / Math.min(evPrice, icePrice) > 1.75) return false;

  // 3) Exclude 7-seat MPV paired with non-SUV/non-MPV EVs (small hatchbacks, eco, sedans).
  const isSevenSeatMpv = num(ice.seats, 0) >= 7 || (/MPV/i.test(iceSeg) && /7/.test(iceSeg));
  const isFamilyEv = /SUV|MPV/i.test(evSeg);
  if (isSevenSeatMpv && !isFamilyEv) return false;

  return true;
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
 * @param {number} [params.dcEfficiency=0.92]
 */
export function calcEvVsIce(params = {}) {
  const evSpec = params.ev || {};
  const iceSpec = params.ice || {};

  const annualKm = Math.max(0, num(params.annualKm, DEFAULTS.annualKm));
  const years = clamp(Math.round(num(params.years, DEFAULTS.years)), 1, 20);
  const months = years * 12;

  const lifestyle = lifestyleFor(params.lifestyle);
  const primaryRate = ['offPeak', 'normal', 'publicDc'].includes(lifestyle.primaryRate)
    ? lifestyle.primaryRate
    : 'offPeak';
  const lifestyleRate = (key) =>
    num(lifestyle.rates?.[key], num(TARIFFS[key], TARIFFS.offPeak));
  const standardRate = round(lifestyleRate(primaryRate), 2);
  const tariffs = {
    offPeak: num(params.tariffs?.offPeak, lifestyleRate('offPeak')),
    normal: num(params.tariffs?.normal, lifestyleRate('normal')),
    publicDc: num(params.tariffs?.publicDc, lifestyleRate('publicDc')),
  };
  /* The single "อัตราค่าไฟหลัก" override edits whichever tariff this preset
     actually pays, so one field covers TOU / house meter / condo AC / DC. */
  const electricityOverride =
    params.electricityRate === undefined || params.electricityRate === null || params.electricityRate === ''
      ? null
      : clamp(num(params.electricityRate, standardRate), 0, 30);
  if (electricityOverride !== null) tariffs[primaryRate] = electricityOverride;
  const electricityRate = {
    key: primaryRate,
    standard: standardRate,
    effective: round(tariffs[primaryRate], 2),
    overridden: electricityOverride !== null && round(tariffs[primaryRate], 2) !== standardRate,
  };
  const mix = normalizeMix(params.mix ?? lifestyle.mix);
  const homeEfficiency = clamp(num(params.homeEfficiency, HOME_CHARGE_EFFICIENCY), 0.5, 1);
  const dcEfficiency = clamp(num(params.dcEfficiency, DC_CHARGE_EFFICIENCY), 0.5, 1);

  /* ---- showroom promos: cash discount already taken off the sticker ---- */
  const evListPrice = Math.max(0, num(evSpec.price, 0));
  const iceListPrice = Math.max(0, num(iceSpec.price, 0));
  const evCashDiscount = clamp(num(params.evCashDiscount, 0), 0, evListPrice);
  const iceCashDiscount = clamp(num(params.iceCashDiscount, 0), 0, iceListPrice);
  const evPrice = Math.max(0, evListPrice - evCashDiscount);
  const icePrice = Math.max(0, iceListPrice - iceCashDiscount);
  const freeEvIns1 = toBool(params.freeEvIns1, false);
  const freeWallbox = toBool(params.freeWallbox, false);
  const evEfficiency = num(evSpec.efficiencyKwhPer100km, 16) > 0 ? num(evSpec.efficiencyKwhPer100km, 16) : 16;
  const iceKmPerL = num(iceSpec.kmPerL, 15) > 0 ? num(iceSpec.kmPerL, 15) : 15;
  const homeSetupStandard = clamp(num(params.homeSetupCost, lifestyle.homeSetupCost), 0, 900000);
  const homeSetupCost = freeWallbox ? 0 : homeSetupStandard;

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

  /* Year-1 EV insurance is the single biggest line a Thai showroom throws in
     for free; when the promo is on, that year is simply not paid — the annual
     running cost stays honest and the credit lands in year-1 cashflow. */
  const evInsuranceCredit = freeEvIns1 ? evInsurance : 0;
  const evInsurancePaid = Math.max(0, evInsurance - evInsuranceCredit);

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
  const monthlyFixedEv = (evInsurancePaid + evMaintenance + evRoadTax) / 12;
  const monthlyFixedIce = (iceInsurance + iceMaintenance + iceRoadTax) / 12;
  const monthlyEnergyEv = evEnergyYear / 12;
  const monthlyEnergyIce = iceEnergyYear / 12;
  const monthlyTotalEv = monthlyPaymentEv + monthlyEnergyEv + monthlyFixedEv;
  const monthlyTotalIce = monthlyPaymentIce + monthlyEnergyIce + monthlyFixedIce;

  /* ---- resale value: each car keeps its own brand-tier curve ---- */
  const includeResale = toBool(params.includeResale, true);
  // Explicit param wins, then the car's own declared tier, then the legacy blanket rate.
  const evResalePctAt5Yr = clamp(
    num(params.evResalePctAt5Yr, resalePct(evSpec.resale5Yr, RESALE.evPctAt5Yr)),
    1,
    100,
  );
  const iceResalePctAt5Yr = clamp(
    num(params.iceResalePctAt5Yr, resalePct(iceSpec.resale5Yr, RESALE.icePctAt5Yr)),
    1,
    100,
  );
  const evResalePctAt10Yr = clamp(
    num(params.evResalePctAt10Yr, resalePct(evSpec.resale10Yr, 0)),
    0,
    100,
  );
  const iceResalePctAt10Yr = clamp(
    num(params.iceResalePctAt10Yr, resalePct(iceSpec.resale10Yr, 0)),
    0,
    100,
  );
  const evCurve = resaleCurve(evResalePctAt5Yr, RESALE.evFloorPct, evResalePctAt10Yr || null);
  const iceCurve = resaleCurve(iceResalePctAt5Yr, RESALE.iceFloorPct, iceResalePctAt10Yr || null);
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
    // The free-insurance promo only ever removes 12 months of premium.
    const evRunningTotal = evMonthlyRunning * m - evInsuranceCredit * Math.min(1, m / 12);
    const evValue =
      evUpfront + evRunningTotal + evMonthlyPay * (m < evPayMonths ? m : evPayMonths) + settle * evBalloon;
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
    listPrice: round(evListPrice),
    cashDiscount: round(evCashDiscount),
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
    insuranceYear1: round(evInsurancePaid),
    freeInsuranceYear1: round(evInsuranceCredit),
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
    listPrice: round(iceListPrice),
    cashDiscount: round(iceCashDiscount),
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
      primaryRate,
    },
    electricityRate,
    tariffs: { ...tariffs },
    homeSetupCost: round(homeSetupCost),
    homeSetupCostStandard: round(homeSetupStandard),
    promos: {
      freeEvIns1,
      freeWallbox,
      freeEvInsValue: round(evInsuranceCredit),
      freeWallboxValue: round(homeSetupStandard - homeSetupCost),
      evCashDiscount: round(evCashDiscount),
      iceCashDiscount: round(iceCashDiscount),
      totalValue: round(evInsuranceCredit + (homeSetupStandard - homeSetupCost) + evCashDiscount + iceCashDiscount),
      any: freeEvIns1 || freeWallbox || evCashDiscount > 0 || iceCashDiscount > 0,
    },
    cashDiscount: { ev: round(evCashDiscount), ice: round(iceCashDiscount) },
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
      evPctAt10Yr: round(evResalePctAt10Yr, 0),
      icePctAt10Yr: round(iceResalePctAt10Yr, 0),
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

/* ------------------------------------------------------------------ */
/* 1c) EV vs EV — the same rigour, two electric cars                  */
/* ------------------------------------------------------------------ */

/**
 * Net gap under which two EVs are honestly a tie.
 * A ฿10,000 difference over ten years is noise next to the test drive, so the
 * verdict says `สูสีมาก` instead of pretending one car won.
 */
export const EV_EV_TIE_THRESHOLD = 15000;

/**
 * The closest-priced OTHER EV, for the moment the buyer flips into EV-vs-EV
 * mode with one car already picked.
 *
 * Rule (deterministic and testable): among the other EVs, keep the ones whose
 * sticker sits inside ±5 % of the selected car (a genuine cross-shop); the most
 * popular of those wins, and the plain closest price decides the rest. With the
 * current Thai dataset a ฿599,900 BYD Dolphin pairs with the ฿599,900 MG4
 * Electric, and a ฿899,900 BYD Atto 3 with the ฿899,000 Chery Omoda C5 EV.
 *
 * @param {Array} list  every EV in data/vehicles.json
 * @param {string|Object} slugOrSpec  the EV already selected (slug or spec)
 */
export function closestOtherEv(list = [], slugOrSpec = '') {
  const slug = typeof slugOrSpec === 'string' ? slugOrSpec : String(slugOrSpec?.slug || '');
  const selfSpec = (list || []).find((item) => item && item.slug === slug) || null;
  const price = Math.max(
    0,
    num(selfSpec?.price, num(typeof slugOrSpec === 'object' ? slugOrSpec?.price : 0, 0)),
  );
  const candidates = (list || []).filter((item) => item && item.slug && item.slug !== slug);
  if (!candidates.length) return null;
  const band = Math.max(20000, price * 0.05);
  const near = candidates.filter((item) => Math.abs(num(item.price, 0) - price) <= band);
  const pool = near.length ? near : candidates;
  return pool.reduce((best, item) => {
    const gap = Math.abs(num(item.price, 0) - price);
    const bestGap = Math.abs(num(best.price, 0) - price);
    if (near.length) {
      const pop = num(item.popularity, 0);
      const bestPop = num(best.popularity, 0);
      if (pop !== bestPop) return pop > bestPop ? item : best;
    }
    return gap < bestGap ? item : best;
  }, pool[0]);
}

/**
 * Compare two EVs over N years with exactly the maths the EV-vs-ICE page uses:
 * effective prices after cash discounts, flat-rate financing, annual electricity
 * from each car's own `efficiencyKwhPer100km` at the active charging preset
 * (AC/DC losses included), insurance with the year-1 promo, maintenance, road
 * tax, one shared Wallbox setup, per-brand resale tiers, real-world range and
 * the 20→80 % DC time.
 *
 * The returned object carries the same keys as `calcEvVsIce()` — the second EV
 * lives under the legacy `ice` key (and is also exposed as `ev2`) so every
 * table, chart, LINE summary and share card keeps working unchanged.
 *
 * @param {EvSpec} evA  รถ EV คันที่ 1
 * @param {EvSpec} evB  รถ EV คันที่ 2
 * @param {Object} [opts] same options as calcEvVsIce(), plus `ev2InterestRate`,
 *   `ev2ResalePctAt5Yr`, `ev2CashDiscount`, `freeEv2Ins1`
 */
export function calcEvVsEv(evA = {}, evB = {}, opts = {}) {
  const first = evA || {};
  const second = evB || {};

  const annualKm = Math.max(0, num(opts.annualKm, DEFAULTS.annualKm));
  const years = clamp(Math.round(num(opts.years, DEFAULTS.years)), 1, 20);
  const months = years * 12;

  /* ---- one charging preset, one electricity rate, both cars ---- */
  const lifestyle = lifestyleFor(opts.lifestyle);
  const primaryRate = ['offPeak', 'normal', 'publicDc'].includes(lifestyle.primaryRate)
    ? lifestyle.primaryRate
    : 'offPeak';
  const lifestyleRate = (key) => num(lifestyle.rates?.[key], num(TARIFFS[key], TARIFFS.offPeak));
  const standardRate = round(lifestyleRate(primaryRate), 2);
  const tariffs = {
    offPeak: num(opts.tariffs?.offPeak, lifestyleRate('offPeak')),
    normal: num(opts.tariffs?.normal, lifestyleRate('normal')),
    publicDc: num(opts.tariffs?.publicDc, lifestyleRate('publicDc')),
  };
  const electricityOverride =
    opts.electricityRate === undefined || opts.electricityRate === null || opts.electricityRate === ''
      ? null
      : clamp(num(opts.electricityRate, standardRate), 0, 30);
  if (electricityOverride !== null) tariffs[primaryRate] = electricityOverride;
  const electricityRate = {
    key: primaryRate,
    standard: standardRate,
    effective: round(tariffs[primaryRate], 2),
    overridden: electricityOverride !== null && round(tariffs[primaryRate], 2) !== standardRate,
  };
  const mix = normalizeMix(opts.mix ?? lifestyle.mix);
  const homeEfficiency = clamp(num(opts.homeEfficiency, HOME_CHARGE_EFFICIENCY), 0.5, 1);
  const dcEfficiency = clamp(num(opts.dcEfficiency, DC_CHARGE_EFFICIENCY), 0.5, 1);
  const homeWeight = mix.offPeak + mix.normal;
  const homeBlend =
    homeWeight > 0 ? (tariffs.offPeak * mix.offPeak + tariffs.normal * mix.normal) / homeWeight : 0;

  /** Annual electricity for one EV — identical formula to calcEvVsIce(). */
  const energyFor = (spec) => {
    const efficiency =
      num(spec.efficiencyKwhPer100km, 16) > 0 ? num(spec.efficiencyKwhPer100km, 16) : 16;
    const kwhPerYear = (annualKm * efficiency) / 100;
    const publicKwh = kwhPerYear * mix.publicDc;
    const homeKwh = kwhPerYear - publicKwh;
    const cost =
      (homeKwh / homeEfficiency) * homeBlend + (publicKwh / dcEfficiency) * tariffs.publicDc;
    return { efficiency, kwhPerYear, publicKwh, homeKwh, cost };
  };

  /* ---- showroom promos, per car ---- */
  const aListPrice = Math.max(0, num(first.price, 0));
  const bListPrice = Math.max(0, num(second.price, 0));
  const aCashDiscount = clamp(num(opts.evCashDiscount, 0), 0, aListPrice);
  const bCashDiscount = clamp(num(opts.ev2CashDiscount, 0), 0, bListPrice);
  const aPrice = Math.max(0, aListPrice - aCashDiscount);
  const bPrice = Math.max(0, bListPrice - bCashDiscount);
  const freeInsA = toBool(opts.freeEvIns1, false);
  const freeInsB = toBool(opts.freeEv2Ins1, false);
  const freeWallbox = toBool(opts.freeWallbox, false);
  const homeSetupStandard = clamp(num(opts.homeSetupCost, lifestyle.homeSetupCost), 0, 900000);
  const homeSetupCost = freeWallbox ? 0 : homeSetupStandard;

  const energyA = energyFor(first);
  const energyB = energyFor(second);
  const publicChargePremium = round(
    Math.max(0, energyA.cost - (energyA.kwhPerYear / homeEfficiency) * tariffs.offPeak),
  );

  /* ---- financing ---- */
  const paymentMode = opts.paymentMode === 'loan' ? 'loan' : 'cash';
  const downPaymentPct = clamp(num(opts.downPaymentPct, FINANCE.downPaymentPct), 0, 90);
  const loanYears = clamp(num(opts.loanYears, FINANCE.loanYears), 0.5, 10);
  const loanMonths = Math.max(1, Math.round(loanYears * 12));
  const aInterestRate = clamp(num(opts.evInterestRate, FINANCE.evInterestRate), 0, 30);
  const bInterestRate = clamp(num(opts.ev2InterestRate, FINANCE.evInterestRate), 0, 30);
  const aPlan = loanPlan({
    price: aPrice,
    ratePct: aInterestRate,
    mode: paymentMode,
    downPct: downPaymentPct,
    loanMonths,
    horizonMonths: months,
  });
  const bPlan = loanPlan({
    price: bPrice,
    ratePct: bInterestRate,
    mode: paymentMode,
    downPct: downPaymentPct,
    loanMonths,
    horizonMonths: months,
  });

  /* ---- fixed yearly costs, per car ---- */
  const aInsurance = Math.max(0, num(first.insuranceYear, 0));
  const aMaintenance = Math.max(0, num(first.maintenanceYear, 0));
  const aRoadTax = Math.max(0, num(first.roadTaxYear, 0));
  const bInsurance = Math.max(0, num(second.insuranceYear, 0));
  const bMaintenance = Math.max(0, num(second.maintenanceYear, 0));
  const bRoadTax = Math.max(0, num(second.roadTaxYear, 0));
  const aInsCredit = freeInsA ? aInsurance : 0;
  const bInsCredit = freeInsB ? bInsurance : 0;
  const aInsPaid = Math.max(0, aInsurance - aInsCredit);
  const bInsPaid = Math.max(0, bInsurance - bInsCredit);
  const aRunning = energyA.cost + aInsurance + aMaintenance + aRoadTax;
  const bRunning = energyB.cost + bInsurance + bMaintenance + bRoadTax;
  const aMonthlyRunning = aRunning / 12;
  const bMonthlyRunning = bRunning / 12;
  const aMonthlyTotal =
    aPlan.monthlyPayment + energyA.cost / 12 + (aInsPaid + aMaintenance + aRoadTax) / 12;
  const bMonthlyTotal =
    bPlan.monthlyPayment + energyB.cost / 12 + (bInsPaid + bMaintenance + bRoadTax) / 12;

  /* ---- resale: each EV keeps its own brand-tier curve ---- */
  const includeResale = toBool(opts.includeResale, true);
  const aPct5 = clamp(num(opts.evResalePctAt5Yr, resalePct(first.resale5Yr, RESALE.evPctAt5Yr)), 1, 100);
  const bPct5 = clamp(
    num(opts.ev2ResalePctAt5Yr, resalePct(second.resale5Yr, RESALE.evPctAt5Yr)),
    1,
    100,
  );
  const aPct10 = clamp(num(opts.evResalePctAt10Yr, resalePct(first.resale10Yr, 0)), 0, 100);
  const bPct10 = clamp(num(opts.ev2ResalePctAt10Yr, resalePct(second.resale10Yr, 0)), 0, 100);
  const aCurve = resaleCurve(aPct5, RESALE.evFloorPct, aPct10 || null);
  const bCurve = resaleCurve(bPct5, RESALE.evFloorPct, bPct10 || null);
  const aResaleAt = (year) => round((aPrice * round(aCurve(year), 1)) / 100);
  const bResaleAt = (year) => round((bPrice * round(bCurve(year), 1)) / 100);

  /* ---- cumulative cost, sampled once per year ---- */
  const aUpfront = aPlan.upfront + homeSetupCost;
  const bUpfront = bPlan.upfront;
  const aCumulative = [round(aUpfront, 0)];
  const bCumulative = [round(bUpfront, 0)];
  const savingsByYear = [round(bUpfront - aUpfront, 0)];
  const netSavingsByYear = [
    includeResale
      ? round(bUpfront - bResaleAt(0) - (aUpfront - aResaleAt(0)), 0)
      : round(bUpfront - aUpfront, 0),
  ];

  let crossing = -1;
  let crossingFrac = 0;
  let gapBefore = bUpfront - aUpfront;
  let prevGap = gapBefore;
  let aLast = aUpfront;
  let bLast = bUpfront;

  for (let m = 1; m <= months; m += 1) {
    const settle = m === months ? 1 : 0;
    const aRunningTotal = aMonthlyRunning * m - aInsCredit * Math.min(1, m / 12);
    const bRunningTotal = bMonthlyRunning * m - bInsCredit * Math.min(1, m / 12);
    const aValue =
      aUpfront + aRunningTotal + aPlan.monthlyPayment * (m < aPlan.payMonths ? m : aPlan.payMonths) + settle * aPlan.balloon;
    const bValue =
      bUpfront + bRunningTotal + bPlan.monthlyPayment * (m < bPlan.payMonths ? m : bPlan.payMonths) + settle * bPlan.balloon;
    const gap = bValue - aValue;
    if (crossing === -1 && gap >= 0) {
      crossing = m;
      crossingFrac = gap === prevGap ? 0 : prevGap / (prevGap - gap);
    }
    gapBefore = prevGap;
    prevGap = gap;
    aLast = aValue;
    bLast = bValue;
    if (m % 12 === 0) {
      const y = m / 12;
      aCumulative.push(round(aValue, 0));
      bCumulative.push(round(bValue, 0));
      savingsByYear.push(round(gap, 0));
      netSavingsByYear.push(
        includeResale
          ? round(bValue - bResaleAt(y) - (aValue - aResaleAt(y)), 0)
          : round(gap, 0),
      );
    }
  }

  const grossA = round(aLast, 0);
  const grossB = round(bLast, 0);
  const aResaleValue = aResaleAt(years);
  const bResaleValue = bResaleAt(years);
  const netA = includeResale ? round(grossA - aResaleValue, 0) : grossA;
  const netB = includeResale ? round(grossB - bResaleValue, 0) : grossB;

  /* ---- break-even, monthly granularity ---- */
  let breakEven = null;
  let breakEvenReason = null;
  if (aCumulative[0] < bCumulative[0]) {
    breakEvenReason = 'ev-cheaper-day-0';
  } else if (crossing !== -1) {
    const exactMonths = crossing - 1 + clamp(crossingFrac, 0, 1);
    const parts = splitMonths(exactMonths);
    breakEven = { ...parts, monthsToBreakEven: round(exactMonths, 1) };
  } else {
    breakEvenReason = prevGap - gapBefore > 0 ? 'beyond-horizon' : 'never';
  }

  const difference = round(netB - netA);
  const differenceGross = round(grossB - grossA);
  const cheaper = difference > 0 ? 'ev' : difference < 0 ? 'ice' : 'tie';
  const horizonKm = annualKm * years;
  const pick = (array, y) => (y <= years ? round(array[y]) : null);

  const sideOut = (spec, ctx) => ({
    name: spec.name || 'รถ EV',
    slug: spec.slug || '',
    segment: spec.segment || '',
    price: round(ctx.price),
    listPrice: round(ctx.listPrice),
    cashDiscount: round(ctx.cashDiscount),
    upfront: round(ctx.plan.upfront + ctx.setup),
    downPayment: round(ctx.plan.downPayment),
    financed: round(ctx.plan.financed),
    monthlyPayment: round(ctx.plan.monthlyPayment),
    interestRate: round(ctx.interestRate, 2),
    interestPaid: round(ctx.plan.interestPaid),
    interestAllTerm: round(ctx.plan.interestAllTerm),
    balloon: round(ctx.plan.balloon),
    energyPerYear: round(ctx.energy.cost),
    energyPerMonth: round(ctx.energy.cost / 12),
    insurancePerYear: round(ctx.insurance),
    insuranceYear1: round(ctx.insurancePaid),
    freeInsuranceYear1: round(ctx.insuranceCredit),
    maintenancePerYear: round(ctx.maintenance),
    roadTaxPerYear: round(ctx.roadTax),
    yearlyCost: round(ctx.running),
    monthlyCost: round(ctx.running / 12),
    monthlyTotal: round(ctx.monthlyTotal),
    kwhPerYear: round(ctx.energy.kwhPerYear, 1),
    kwhPerMonth: round(ctx.energy.kwhPerYear / 12, 1),
    costPerKm: annualKm > 0 ? round(ctx.running / annualKm, 2) : 0,
    totalPerKm: horizonKm > 0 ? round(ctx.gross / horizonKm, 2) : 0,
    totalSpent: ctx.gross,
    resalePct: round(ctx.curve(years), 1),
    resaleValue: ctx.resaleValue,
    netCost: ctx.net,
    realWorldRangeKm: evRealWorldRangeKm(spec),
    dc20to80Min: evDc20to80Min(spec),
    batteryKwh: round(num(spec.batteryKwh, 0), 1),
    efficiencyKwhPer100km: round(ctx.energy.efficiency, 1),
    dcChargingKw: round(num(spec.dcChargingKw, 0), 0),
    cumulative: ctx.cumulative,
  });

  const aOut = sideOut(first, {
    price: aPrice,
    listPrice: aListPrice,
    cashDiscount: aCashDiscount,
    plan: aPlan,
    setup: homeSetupCost,
    energy: energyA,
    insurance: aInsurance,
    insurancePaid: aInsPaid,
    insuranceCredit: aInsCredit,
    maintenance: aMaintenance,
    roadTax: aRoadTax,
    running: aRunning,
    monthlyTotal: aMonthlyTotal,
    interestRate: aInterestRate,
    curve: aCurve,
    gross: grossA,
    resaleValue: aResaleValue,
    net: netA,
    cumulative: aCumulative,
  });
  const bOut = sideOut(second, {
    price: bPrice,
    listPrice: bListPrice,
    cashDiscount: bCashDiscount,
    plan: bPlan,
    setup: 0,
    energy: energyB,
    insurance: bInsurance,
    insurancePaid: bInsPaid,
    insuranceCredit: bInsCredit,
    maintenance: bMaintenance,
    roadTax: bRoadTax,
    running: bRunning,
    monthlyTotal: bMonthlyTotal,
    interestRate: bInterestRate,
    curve: bCurve,
    gross: grossB,
    resaleValue: bResaleValue,
    net: netB,
    cumulative: bCumulative,
  });

  return {
    mode: 'ev-ev',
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
      primaryRate,
    },
    electricityRate,
    tariffs: { ...tariffs },
    homeSetupCost: round(homeSetupCost),
    homeSetupCostStandard: round(homeSetupStandard),
    promos: {
      freeEvIns1: freeInsA,
      freeEv2Ins1: freeInsB,
      freeWallbox,
      freeEvInsValue: round(aInsCredit),
      freeEv2InsValue: round(bInsCredit),
      freeWallboxValue: round(homeSetupStandard - homeSetupCost),
      evCashDiscount: round(aCashDiscount),
      ev2CashDiscount: round(bCashDiscount),
      iceCashDiscount: round(bCashDiscount),
      totalValue: round(
        aInsCredit + bInsCredit + (homeSetupStandard - homeSetupCost) + aCashDiscount + bCashDiscount,
      ),
      any:
        freeInsA ||
        freeInsB ||
        freeWallbox ||
        aCashDiscount > 0 ||
        bCashDiscount > 0,
    },
    cashDiscount: { ev: round(aCashDiscount), ice: round(bCashDiscount), ev2: round(bCashDiscount) },
    paymentMode,
    finance: {
      downPaymentPct: round(downPaymentPct, 0),
      loanYears: round(loanMonths / 12, 1),
      loanMonths,
      evInterestRate: round(aInterestRate, 2),
      ev2InterestRate: round(bInterestRate, 2),
      iceInterestRate: round(bInterestRate, 2),
    },
    loan: {
      mode: paymentMode,
      downPaymentPct: round(downPaymentPct, 0),
      loanMonths,
      monthsElapsed: Math.min(loanMonths, months),
      ev: {
        downPayment: round(aPlan.downPayment),
        financed: round(aPlan.financed),
        monthlyPayment: round(aPlan.monthlyPayment),
        interestPaid: round(aPlan.interestPaid),
        interestAllTerm: round(aPlan.interestAllTerm),
        balloon: round(aPlan.balloon),
      },
      ice: {
        downPayment: round(bPlan.downPayment),
        financed: round(bPlan.financed),
        monthlyPayment: round(bPlan.monthlyPayment),
        interestPaid: round(bPlan.interestPaid),
        interestAllTerm: round(bPlan.interestAllTerm),
        balloon: round(bPlan.balloon),
      },
    },
    resale: {
      included: includeResale,
      evPctAt5Yr: round(aPct5, 0),
      icePctAt5Yr: round(bPct5, 0),
      evPctAt10Yr: round(aPct10, 0),
      icePctAt10Yr: round(bPct10, 0),
      evFloorPct: RESALE.evFloorPct,
      iceFloorPct: RESALE.evFloorPct,
      evValue: aResaleValue,
      iceValue: bResaleValue,
    },
    monthlyPaymentEv: round(aPlan.monthlyPayment),
    monthlyPaymentIce: round(bPlan.monthlyPayment),
    monthlyTotalEv: round(aMonthlyTotal),
    monthlyTotalIce: round(bMonthlyTotal),
    monthlyGap: round(bMonthlyTotal - aMonthlyTotal),
    ev: aOut,
    ev1: aOut,
    ev2: bOut,
    ice: bOut,
    grossTco: { ev: grossA, ice: grossB, difference: differenceGross },
    netTco: { ev: netA, ice: netB, difference, includeResale },
    evResaleValue: aResaleValue,
    iceResaleValue: bResaleValue,
    netCostEv: netA,
    netCostIce: netB,
    yearly: Array.from({ length: years + 1 }, (_, y) => ({
      year: y,
      evCumulative: aCumulative[y],
      iceCumulative: bCumulative[y],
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
    annualSaving: round(bRunning - aRunning),
    publicChargePremium,
    difference,
    differenceGross,
    cheaper,
    cheaperOverHorizon: round(Math.abs(difference)),
    breakEven,
    breakEvenReason,
  };
}

/**
 * Both EVs on the same Thai highway trip: DC stops, charging minutes and trip
 * electricity cost side by side, so a 150 kW car visibly beats a 60 kW car on
 * the Chiang Mai run and the winner flips when the trip is short.
 *
 * `roundTrip` / `customKm` behave exactly like `calcRoadTrip()`.
 */
export function calcEvVsEvRoadTrip(evA = {}, evB = {}, opts = {}) {
  const shared = {
    routeId: opts.routeId,
    customKm: opts.customKm,
    roundTrip: opts.roundTrip,
    energyRates: opts.energyRates,
  };
  const a = calcRoadTrip({ ...shared, ev: evA || {} });
  const b = calcRoadTrip({ ...shared, ev: evB || {} });
  const minutesDiff = round(a.chargeMinutes - b.chargeMinutes, 0);
  const costDiff = round(a.evTripCost - b.evTripCost, 0);
  const rangeDiff = round(b.realWorldRangeKm - a.realWorldRangeKm, 0);
  return {
    mode: 'ev-ev',
    routeId: a.routeId,
    route: a.route,
    oneWayKm: a.oneWayKm,
    roundTrip: a.roundTrip,
    customKm: a.customKm,
    tripLabel: a.tripLabel,
    distanceKm: a.distanceKm,
    stops: a.stops,
    a,
    b,
    ev1: a,
    ev2: b,
    steps: { a: a.chargeMinutes, b: b.chargeMinutes },
    chargeMinutesDiff: minutesDiff,
    tripCostDiff: costDiff,
    rangeDiff,
    faster: minutesDiff > 0 ? 'b' : minutesDiff < 0 ? 'a' : 'tie',
    cheaper: costDiff > 0 ? 'b' : costDiff < 0 ? 'a' : 'tie',
    fasterBy: Math.abs(minutesDiff),
    cheaperBy: Math.abs(costDiff),
  };
}

/**
 * Verdict for an EV-vs-EV result: which electric car to buy, why, and the three
 * numbers that decide it — energy, resale tier, and range / DC speed.
 * A net gap under `EV_EV_TIE_THRESHOLD` is reported as a genuine tie.
 */
export function buildEvVsEvVerdict(result = {}) {
  const a = result.ev || {};
  const b = result.ice || {};
  const aName = a.name || 'EV คันที่ 1';
  const bName = b.name || 'EV คันที่ 2';
  const years = Math.max(1, Math.round(num(result.years, DEFAULTS.years)));
  const annualKm = Math.max(0, num(result.annualKm, 0));
  const difference = num(result.difference, 0); // > 0 => EV 1 cheaper net
  const recommendation =
    difference > EV_EV_TIE_THRESHOLD ? 'a' : difference < -EV_EV_TIE_THRESHOLD ? 'b' : 'tie';
  const includedResale = result.resale?.included !== false;
  const winner = recommendation === 'a' ? aName : bName;

  const label =
    recommendation === 'a'
      ? `แนะนำ ${aName}`
      : recommendation === 'b'
        ? `แนะนำ ${bName}`
        : 'สูสีมาก — เลือกจากระยะทางวิ่งจริงและศูนย์บริการ';

  const energyGap = Math.round(num(b.energyPerYear, 0) - num(a.energyPerYear, 0));
  const monthlyGap = Math.round(num(result.monthlyTotalIce, 0) - num(result.monthlyTotalEv, 0));
  const resaleGap = Math.round(num(a.resaleValue, 0) - num(b.resaleValue, 0));
  const rangeGap = Math.round(num(b.realWorldRangeKm, 0) - num(a.realWorldRangeKm, 0));
  const dcGap = Math.round(num(a.dc20to80Min, 0) - num(b.dc20to80Min, 0));

  const energyReason =
    energyGap === 0
      ? `ค่าไฟต่อปีเท่ากันที่ ${formatThb(a.energyPerYear)} (${formatNumber(annualKm)} กม./ปี)`
      : `ค่าไฟ ${formatThb(a.energyPerYear)}/ปี ของ ${aName} เทียบ ${formatThb(
          b.energyPerYear,
        )}/ปี ของ ${bName} — ต่าง ${formatThb(Math.abs(energyGap))} ต่อปี`;
  const resaleReason = includedResale
    ? `มูลค่าขายต่อปีที่ ${years}: ${aName} ${formatPct(a.resalePct)} (${formatThb(
        a.resaleValue,
      )}) · ${bName} ${formatPct(b.resalePct)} (${formatThb(b.resaleValue)}) — ${
        resaleGap === 0
          ? 'ขายต่อได้พอ ๆ กัน'
          : resaleGap > 0
            ? `${aName} ขายต่อได้มากกว่า ${formatThb(resaleGap)}`
            : `${bName} ขายต่อได้มากกว่า ${formatThb(-resaleGap)}`
      }`
    : `โหมดซื้อสดไม่หักมูลค่าขายต่อ — ต้นทุนรวม ${formatThb(result.grossTco?.ev)} เทียบ ${formatThb(
        result.grossTco?.ice,
      )}`;
  const rangeReason = `วิ่งจริง ${formatNumber(a.realWorldRangeKm)} กม. (${aName}) เทียบ ${formatNumber(
    b.realWorldRangeKm,
  )} กม. (${bName}) · ชาร์จ DC 20→80% ${formatNumber(a.dc20to80Min)} เทียบ ${formatNumber(
    b.dc20to80Min,
  )} นาที — ${
    rangeGap === 0 && dcGap === 0
      ? 'ระยะและความเร็วชาร์จพอ ๆ กัน'
      : rangeGap > 0
        ? `${bName} วิ่งได้ไกลกว่า ${formatNumber(Math.abs(rangeGap))} กม.`
        : `${aName} วิ่งได้ไกลกว่า ${formatNumber(Math.abs(rangeGap))} กม.`
  }`;

  let title;
  let summary;
  if (recommendation === 'tie') {
    title = `${aName} กับ ${bName} สูสีกัน`;
    summary = `ต่างกันเพียง ${formatThb(Math.abs(difference))} ใน ${years} ปี — ต่ำกว่าเกณฑ์ ${formatThb(
      EV_EV_TIE_THRESHOLD,
    )} จึงเลือกจากระยะทางวิ่งจริง ศูนย์บริการ และความชอบส่วนตัว`;
  } else {
    title = `ควรเลือก ${winner}`;
    const gapText = includedResale
      ? `ต้นทุนสุทธิถูกกว่า ${formatThb(Math.abs(difference))} ใน ${years} ปี`
      : `ต้นทุนจ่ายรวมถูกกว่า ${formatThb(Math.abs(difference))} ใน ${years} ปี`;
    const payback = result.breakEven
      ? ` · คุ้มทุน ${result.breakEven.label}`
      : result.breakEvenReason === 'ev-cheaper-day-0'
        ? ' · ถูกกว่าตั้งแต่วันแรก'
        : '';
    summary = `${gapText} ที่ ${formatNumber(annualKm)} กม./ปี${payback}`;
  }

  const monthlyReason =
    monthlyGap === 0
      ? `รายจ่ายจริงต่อเดือนเท่ากันที่ ${formatThb(result.monthlyTotalEv)}`
      : monthlyGap > 0
        ? `รายจ่ายจริงต่อเดือน: ${aName} ${formatThb(result.monthlyTotalEv)} ถูกกว่า ${bName} ${formatThb(
            result.monthlyTotalIce,
          )} อยู่ ${formatThb(monthlyGap)}`
        : `รายจ่ายจริงต่อเดือน: ${bName} ${formatThb(result.monthlyTotalIce)} ถูกกว่า ${aName} ${formatThb(
            result.monthlyTotalEv,
          )} อยู่ ${formatThb(-monthlyGap)}`;

  return {
    recommendation,
    tone: recommendation === 'a' ? 'ev' : recommendation === 'b' ? 'ice' : 'tie',
    label,
    title,
    summary,
    reasons: [monthlyReason, energyReason, resaleReason, rangeReason],
    threshold: EV_EV_TIE_THRESHOLD,
  };
}

/**
 * The one verdict builder every renderer should call: it routes an EV-vs-EV
 * result to its own verdict and everything else to the EV-vs-ICE one, so no
 * surface can accidentally print "แนะนำ ICE / HEV" on an EV-vs-EV comparison.
 */
export function verdictFor(result = {}) {
  return result?.mode === 'ev-ev' ? buildEvVsEvVerdict(result) : buildVerdict(result);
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
 * Five highway trips a Thai buyer actually asks about.
 *
 * `distanceKm` is always the true ONE-WAY highway distance. The round-trip
 * multiplier lives in `calcRoadTrip({ roundTrip })` instead of being baked into
 * some routes and not others, which is what made the old card impossible to
 * read (Pattaya showed 300 "round trip" next to Chiang Mai's 700 one way).
 */
export const THAI_ROAD_TRIPS = Object.freeze([
  Object.freeze({ id: 'pattaya', label: 'กทม. – พัทยา', shortLabel: 'พัทยา', distanceKm: 150 }),
  Object.freeze({ id: 'khaoyai', label: 'กทม. – เขาใหญ่', shortLabel: 'เขาใหญ่', distanceKm: 180 }),
  Object.freeze({ id: 'huahin', label: 'กทม. – หัวหิน', shortLabel: 'หัวหิน', distanceKm: 200 }),
  Object.freeze({ id: 'chiangmai', label: 'กทม. – เชียงใหม่', shortLabel: 'เชียงใหม่', distanceKm: 700 }),
  Object.freeze({ id: 'phuket', label: 'กทม. – ภูเก็ต', shortLabel: 'ภูเก็ต', distanceKm: 850 }),
]);

/** One-way distance the buyer may type instead of picking a preset. */
export const ROAD_TRIP_CUSTOM_MIN = 50;
export const ROAD_TRIP_CUSTOM_MAX = 2000;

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
 * @param {number} [params.customKm]   one-way km typed by the buyer (50–2000), overrides the preset
 * @param {boolean} [params.roundTrip=true] count the trip twice (ไป-กลับ) or once (ขาเดียว)
 * @param {number} [params.fuelPrice]
 * @param {{home?:number, publicDc?:number, offPeak?:number, homeEfficiency?:number, dcEfficiency?:number}} [params.energyRates]
 */
export function calcRoadTrip(params = {}) {
  const evSpec = params.ev || {};
  const iceSpec = params.ice || {};
  const route = roadTripFor(params.routeId);
  const roundTrip = toBool(params.roundTrip, true);
  const typedKm = clamp(num(params.customKm, 0), 0, 100000);
  const customKm = typedKm >= ROAD_TRIP_CUSTOM_MIN && typedKm <= ROAD_TRIP_CUSTOM_MAX
    ? round(typedKm, 0)
    : 0;
  const oneWayKm = customKm > 0 ? customKm : route.distanceKm;
  const distanceKm = oneWayKm * (roundTrip ? 2 : 1);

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
    route: { id: route.id, label: route.label, shortLabel: route.shortLabel, oneWayKm: route.distanceKm },
    oneWayKm,
    roundTrip,
    customKm: customKm > 0,
    tripLabel: roundTrip ? 'ไป-กลับ' : 'ขาเดียว',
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

/* ------------------------------------------------------------------ */
/* 5) DC charging network comparator                                  */
/* ------------------------------------------------------------------ */

/**
 * Thai DC fast-charging networks (v4 Wave 2).
 *
 * Rates are the sticker / in-app range at the end of 2026, in baht per kWh,
 * split the way operators actually price them: weekday 09:00–22:00 (peak,
 * the same window the utility charges on-peak) and everything else
 * (off-peak nights plus weekends). Every figure is an approximation for
 * comparison — promos move every quarter, some stations add an idle fee, and
 * membership discounts are not modelled.
 */
export const DC_NETWORKS = Object.freeze([
  Object.freeze({
    key: 'pluz',
    name: 'PTT EV Station PluZ',
    operator: 'OR (ปตท.)',
    power: '50–200 kW',
    maxKw: 200,
    peakRate: 7.5,
    offPeakRate: 7.0,
    note: 'จุดชาร์จมากที่สุดตามปั๊มน้ำมัน เหมาะกับทริปต่างจังหวัด',
  }),
  Object.freeze({
    key: 'volta',
    name: 'PEA VOLTA',
    operator: 'การไฟฟ้าส่วนภูมิภาค (PEA)',
    power: '50–150 kW',
    maxKw: 150,
    peakRate: 7.5,
    offPeakRate: 6.5,
    note: 'ครอบคลุมหัวเมืองใหญ่และทางหลวงสายหลัก ราคากลางคืนถูกที่สุด',
  }),
  Object.freeze({
    key: 'elexa',
    name: 'Elexa',
    operator: 'กฟผ. (EGAT)',
    power: '50–120 kW',
    maxKw: 120,
    peakRate: 7.5,
    offPeakRate: 6.5,
    note: 'เน้นกรุงเทพฯ ปริมณฑล และมีเรตกลางคืนถูกกว่าเวลากลางวัน',
  }),
  Object.freeze({
    key: 'rever',
    name: 'ReverSharger',
    operator: 'Rever Automotive (BYD)',
    power: '60–120 kW',
    maxKw: 120,
    peakRate: 7.5,
    offPeakRate: 7.0,
    note: 'รถยี่ห้ออื่นชาร์จได้ แต่มักมีโปรเฉพาะเจ้าของ BYD',
  }),
  Object.freeze({
    key: 'tesla',
    name: 'Tesla Supercharger',
    operator: 'Tesla',
    power: '120–250 kW',
    maxKw: 250,
    peakRate: 9.0,
    offPeakRate: 8.5,
    note: 'กำลังไฟสูงที่สุดและค่าไฟแพงที่สุด จำนวนจุดยังน้อย',
  }),
  Object.freeze({
    key: 'ea',
    name: 'EA Anywhere',
    operator: 'Energy Absolute',
    power: '50–120 kW',
    maxKw: 120,
    peakRate: 8.5,
    offPeakRate: 7.5,
    note: 'หัวชาร์จต่อสถานีเยอะ ช่วยลดคิวช่วงวันหยุดยาว',
  }),
]);

/** ~8% is lost between the charger and the battery on a DC session. */
export const DC_CHARGE_LOSS = 0.08;
/** A 20→80% window rarely delivers the stall's full rating: taper + thermal. */
export const DC_TAPER_FACTOR = 0.75;

export const DC_PERIODS = Object.freeze([
  Object.freeze({
    key: 'peak',
    label: 'Peak',
    detail: 'จ.–ศ. 09:00–22:00',
    note: 'ตรงกับช่วง On-Peak ของการไฟฟ้า ตู้ตามห้างและสถานีในเมืองคิดเรตนี้',
  }),
  Object.freeze({
    key: 'offpeak',
    label: 'Off-Peak',
    detail: 'จ.–ศ. 22:00–09:00 + เสาร์–อาทิตย์ทั้งวัน',
    note: 'ชาร์จข้ามคืนหรือวันหยุด หลายค่ายลดเรตลง 0.50–1.00 บาท/หน่วย',
  }),
]);

/** Resolve a network by key, falling back to the first entry. */
export function dcNetworkFor(key) {
  return DC_NETWORKS.find((network) => network.key === key) || DC_NETWORKS[0];
}

/** Resolve a tariff period by key, falling back to peak. */
export function dcPeriodFor(key) {
  return DC_PERIODS.find((period) => period.key === key) || DC_PERIODS[0];
}

/**
 * Price one DC charging session (start SoC → target SoC) across every Thai
 * network, ranked cheapest first.
 *
 * Energy is billed at the meter, so the ~8% loss is added on top of what
 * reaches the battery: `energyFromGrid = energyToBattery / (1 - loss)`.
 * Charging minutes use the car's own DC rating capped by the stall, times the
 * taper factor, so a 50 kW car never "charges faster" at a 250 kW stall.
 *
 * @param {Object} params
 * @param {number} [params.batteryKwh=45]              ความจุแบต (kWh)
 * @param {number} [params.dcChargingKw=60]            กำลังชาร์จ DC สูงสุดของรถ
 * @param {number} [params.efficiencyKwhPer100km=16]   อัตราสิ้นเปลืองจริง
 * @param {number} [params.startSoc=20]                SoC เริ่มต้น (%)
 * @param {number} [params.targetSoc=80]               SoC เป้าหมาย (%)
 * @param {"peak"|"offpeak"} [params.period="peak"]
 * @param {number} [params.loss=0.08]                  สูญเสียตอนชาร์จ DC (สัดส่วน)
 * @param {Array} [params.networks]                    override the network list
 */
export function calculateDcNetworks(params = {}) {
  const batteryKwh = clamp(num(params.batteryKwh, 45), 0, 250);
  const dcChargingKw = clamp(num(params.dcChargingKw, 60), 0, 500);
  const efficiency =
    num(params.efficiencyKwhPer100km, 16) > 0 ? num(params.efficiencyKwhPer100km, 16) : 16;
  const startSoc = clamp(num(params.startSoc, 20), 0, 100);
  const targetSoc = clamp(num(params.targetSoc, 80), 0, 100);
  const fromSoc = Math.min(startSoc, targetSoc);
  const toSoc = Math.max(startSoc, targetSoc);
  const socDelta = toSoc - fromSoc;
  const period = dcPeriodFor(params.period).key;
  const loss = clamp(num(params.loss, DC_CHARGE_LOSS), 0, 0.5);

  const energyToBatteryKwh = round((batteryKwh * socDelta) / 100, 1);
  const energyFromGridKwh = round(energyToBatteryKwh / (1 - loss), 1);
  const lossKwh = round(energyFromGridKwh - energyToBatteryKwh, 1);
  const chargeKm = round((energyToBatteryKwh / efficiency) * 100, 0);

  const list = Array.isArray(params.networks) && params.networks.length
    ? params.networks
    : DC_NETWORKS;

  const networks = list
    .map((network) => {
      const rate = round(
        period === 'offpeak'
          ? num(network.offPeakRate, TARIFFS.publicDc)
          : num(network.peakRate, TARIFFS.publicDc),
        2,
      );
      const stallKw = clamp(num(network.maxKw, dcChargingKw), 1, 500);
      const effectiveKw = Math.min(dcChargingKw, stallKw) * DC_TAPER_FACTOR;
      const minutes =
        energyToBatteryKwh <= 0 || effectiveKw <= 0
          ? 0
          : Math.max(5, Math.round((energyToBatteryKwh / effectiveKw) * 60));
      const cost = round(energyFromGridKwh * rate, 0);
      return {
        key: String(network.key || network.name || ''),
        name: String(network.name || ''),
        operator: String(network.operator || ''),
        power: String(network.power || ''),
        maxKw: round(stallKw, 0),
        peakRate: round(num(network.peakRate, TARIFFS.publicDc), 2),
        offPeakRate: round(num(network.offPeakRate, TARIFFS.publicDc), 2),
        rate,
        cost,
        costPerKm: chargeKm > 0 ? round(cost / chargeKm, 2) : 0,
        minutes,
        note: String(network.note || ''),
      };
    })
    .sort((a, b) => a.cost - b.cost || a.rate - b.rate || a.name.localeCompare(b.name))
    .map((network, index) => ({
      ...network,
      rank: index + 1,
      isCheapest: index === 0,
    }));

  const cheapest = networks[0] || null;
  const priciest = networks[networks.length - 1] || null;
  const spread = cheapest && priciest ? round(priciest.cost - cheapest.cost, 0) : 0;
  const periodDef = dcPeriodFor(period);

  return {
    batteryKwh: round(batteryKwh, 1),
    dcChargingKw: round(dcChargingKw, 0),
    efficiencyKwhPer100km: round(efficiency, 1),
    startSoc: round(fromSoc, 0),
    targetSoc: round(toSoc, 0),
    socDelta: round(socDelta, 0),
    period,
    periodLabel: periodDef.label,
    periodDetail: periodDef.detail,
    periodNote: periodDef.note,
    lossPct: round(loss * 100, 0),
    energyToBatteryKwh,
    energyFromGridKwh,
    lossKwh,
    chargeKm,
    networks,
    networkCount: networks.length,
    cheapest,
    priciest,
    spread,
    cheapestName: cheapest?.name || '',
    priciestName: priciest?.name || '',
    tariffNote:
      'ราคาต่อหน่วยเป็นค่าประมาณปลายปี 2026 จากราคาหน้าตู้และในแอป — แต่ละค่ายปรับตามพื้นที่ โปรสมาชิก และช่วงเวลา ตรวจในแอปก่อนชาร์จทุกครั้ง',
  };
}

/* ------------------------------------------------------------------ */
/* 6) Used EV & battery SoH value calculator                          */
/* ------------------------------------------------------------------ */

export const USED_EV_DEFAULTS = Object.freeze({
  askingPricePct: 68, // % ของราคาป้ายแดง
  soh: 92,
  ageYears: 2,
  warrantyYears: 6,
  annualKm: 15000,
  years: 5,
});

/** Battery replacement economics used for the out-of-warranty risk buffer. */
export const BATTERY = Object.freeze({
  costPerKwh: 6000, // ฿/kWh เมื่อเปลี่ยนแพ็คที่ศูนย์บริการในไทย
  lowSohPct: 85,
  baseRisk: 0.06,
  exposureRiskPerYear: 0.06,
  sohRiskStep: 0.02,
  sohRiskAnchorPct: 88,
  maxRisk: 0.7,
});

export const USED_EV_VERDICTS = Object.freeze({
  used: 'มือสองคุ้มกว่า',
  new: 'ป้ายแดงคุ้มกว่า',
  risk: 'ระวังความเสี่ยงแบต',
});

/**
 * Used EV vs new EV vs ICE/HEV over a 5-year horizon.
 *
 * Everything is derived from the inputs: the used car's resale is projected
 * from the same depreciation curve the rest of the site uses, its insurance
 * scales with the price actually paid, and a battery-risk buffer is added
 * only when the pack is out of warranty inside the horizon or already below
 * 85% SoH.
 *
 * @param {Object} params
 * @param {EvSpec} [params.ev]                     รถ EV รุ่นเดียวกับที่ซื้อมือสอง
 * @param {IceSpec} [params.ice]                   รถน้ำมัน/ไฮบริดที่ใช้เทียบ
 * @param {number} [params.askingPrice]            ราคาที่ประกาศขาย (บาท)
 * @param {number} [params.soh=92]                 สุขภาพแบต (%)
 * @param {number} [params.ageYears=2]             อายุรถ (ปี)
 * @param {number} [params.warrantyYears=6]        วารันตีแบตที่เหลือ (ปี)
 * @param {number} [params.annualKm=15000]
 * @param {string} [params.lifestyle="house-tou"]  "house-tou" | "house-normal" | "condo"
 * @param {number} [params.years=5]
 */
export function calculateUsedEvTco(params = {}) {
  const evSpec = params.ev || {};
  const iceSpec = params.ice || {};
  const years = clamp(Math.round(num(params.years, USED_EV_DEFAULTS.years)), 1, 10);
  const annualKm = Math.max(0, num(params.annualKm, DEFAULTS.annualKm));
  const soh = clamp(num(params.soh, USED_EV_DEFAULTS.soh), 50, 100);
  const ageYears = clamp(num(params.ageYears, USED_EV_DEFAULTS.ageYears), 0, 20);
  const warrantyYears = clamp(num(params.warrantyYears, USED_EV_DEFAULTS.warrantyYears), 0, 12);
  const newPrice = Math.max(0, num(evSpec.price, 0));
  const askingDefault = round((newPrice * USED_EV_DEFAULTS.askingPricePct) / 100, 0);
  const askingRaw = Math.max(0, num(params.askingPrice, askingDefault));
  const askingPrice = newPrice > 0 ? clamp(askingRaw, 0, newPrice) : round(askingRaw, 0);

  const lifestyle = lifestyleFor(params.lifestyle);
  const mix = normalizeMix(params.mix ?? lifestyle.mix);
  const homeSetupCost = clamp(num(params.homeSetupCost, lifestyle.homeSetupCost), 0, 900000);
  const homeWeight = mix.offPeak + mix.normal;
  const homeBlend =
    homeWeight > 0
      ? (TARIFFS.offPeak * mix.offPeak + TARIFFS.normal * mix.normal) / homeWeight
      : 0;

  const efficiency =
    num(evSpec.efficiencyKwhPer100km, 16) > 0 ? num(evSpec.efficiencyKwhPer100km, 16) : 16;
  const kwhPerYear = (annualKm * efficiency) / 100;
  const homeKwh = kwhPerYear * homeWeight;
  const publicKwh = kwhPerYear * mix.publicDc;
  const energyYear =
    (homeKwh / HOME_CHARGE_EFFICIENCY) * homeBlend +
    (publicKwh / DC_CHARGE_EFFICIENCY) * TARIFFS.publicDc;

  const iceKmPerL = num(iceSpec.kmPerL, 15) > 0 ? num(iceSpec.kmPerL, 15) : 15;
  const fuelPrice = num(
    params.fuelPrice,
    FUEL_PRICES[iceSpec.fuelType] ?? FUEL_PRICES['Gasohol 91'],
  );
  const iceEnergyYear = (annualKm / iceKmPerL) * fuelPrice;

  /* ---- depreciation: the same brand-tier curve the rest of the site uses ---- */
  const evCurve = resaleCurve(
    resalePct(evSpec.resale5Yr, RESALE.evPctAt5Yr),
    RESALE.evFloorPct,
    resalePct(evSpec.resale10Yr, RESALE.evPctAt10Yr) || null,
  );
  const iceCurve = resaleCurve(
    resalePct(iceSpec.resale5Yr, RESALE.icePctAt5Yr),
    RESALE.iceFloorPct,
    resalePct(iceSpec.resale10Yr, RESALE.icePctAt10Yr) || null,
  );
  const valueAtAge = (age) => round((newPrice * round(evCurve(age), 1)) / 100, 0);
  const usedResale = valueAtAge(ageYears + years);
  const usedDepreciation = Math.max(0, round(askingPrice - usedResale, 0));
  const newResale = valueAtAge(years);
  const newDepreciation = Math.max(0, round(newPrice - newResale, 0));
  const icePrice = Math.max(0, num(iceSpec.price, 0));
  const iceResale = round((icePrice * round(iceCurve(years), 1)) / 100, 0);
  const iceDepreciation = Math.max(0, round(icePrice - iceResale, 0));

  /* ---- running costs ---- */
  const usedInsurance = round(
    Math.max(0, num(evSpec.insuranceYear, 0)) * (newPrice > 0 ? clamp(askingPrice / newPrice, 0.5, 1) : 1),
    0,
  );
  const newInsurance = round(Math.max(0, num(evSpec.insuranceYear, 0)), 0);
  const usedMaintenance = round(
    Math.max(0, num(evSpec.maintenanceYear, 0)) * (1 + clamp(ageYears, 0, 15) * 0.05),
    0,
  );
  const newMaintenance = round(Math.max(0, num(evSpec.maintenanceYear, 0)), 0);
  const evRoadTax = round(Math.max(0, num(evSpec.roadTaxYear, 0)), 0);
  const iceInsurance = round(Math.max(0, num(iceSpec.insuranceYear, 0)), 0);
  const iceMaintenance = round(Math.max(0, num(iceSpec.maintenanceYear, 0)), 0);
  const iceRoadTax = round(Math.max(0, num(iceSpec.roadTaxYear, 0)), 0);

  /* ---- battery risk ---- */
  const replacementCost = round(Math.max(0, num(evSpec.batteryKwh, 0)) * BATTERY.costPerKwh, 0);
  const exposureYears = Math.max(0, years - warrantyYears);
  const lowSoh = soh < BATTERY.lowSohPct;
  const outOfWarranty = warrantyYears < years;
  const covered = !outOfWarranty && !lowSoh;
  const riskProbability = covered
    ? 0
    : clamp(
        BATTERY.baseRisk +
          exposureYears * BATTERY.exposureRiskPerYear +
          Math.max(0, BATTERY.sohRiskAnchorPct - soh) * BATTERY.sohRiskStep,
        0,
        BATTERY.maxRisk,
      );
  const batteryBuffer = round(replacementCost * riskProbability, 0);

  /* ---- real-world range ---- */
  const newRangeKm = evRealWorldRangeKm(evSpec);
  const realRangeKm = round((newRangeKm * soh) / 100, 0);
  const rangeLossKm = round(newRangeKm - realRangeKm, 0);

  /* ---- five-year net cost of each option ---- */
  const column = (rows) => {
    const total = round(
      rows.depreciation +
        rows.energy +
        rows.maintenance +
        rows.insurance +
        rows.roadTax +
        rows.install +
        rows.batteryBuffer,
      0,
    );
    return {
      ...rows,
      total,
      perMonth: round(total / (years * 12), 0),
      costPerKm: annualKm * years > 0 ? round(total / (annualKm * years), 2) : 0,
    };
  };

  const used = column({
    price: round(askingPrice, 0),
    resaleValue: usedResale,
    depreciation: usedDepreciation,
    energy: round(energyYear * years, 0),
    energyPerYear: round(energyYear, 0),
    maintenance: round(usedMaintenance * years, 0),
    maintenancePerYear: usedMaintenance,
    insurance: round(usedInsurance * years, 0),
    insurancePerYear: usedInsurance,
    roadTax: round(evRoadTax * years, 0),
    install: round(homeSetupCost, 0),
    batteryBuffer,
  });

  const brandNew = column({
    price: round(newPrice, 0),
    resaleValue: newResale,
    depreciation: newDepreciation,
    energy: round(energyYear * years, 0),
    energyPerYear: round(energyYear, 0),
    maintenance: round(newMaintenance * years, 0),
    maintenancePerYear: newMaintenance,
    insurance: round(newInsurance * years, 0),
    insurancePerYear: newInsurance,
    roadTax: round(evRoadTax * years, 0),
    install: round(homeSetupCost, 0),
    batteryBuffer: 0,
  });

  const ice = column({
    price: round(icePrice, 0),
    resaleValue: iceResale,
    depreciation: iceDepreciation,
    energy: round(iceEnergyYear * years, 0),
    energyPerYear: round(iceEnergyYear, 0),
    maintenance: round(iceMaintenance * years, 0),
    maintenancePerYear: iceMaintenance,
    insurance: round(iceInsurance * years, 0),
    insurancePerYear: iceInsurance,
    roadTax: round(iceRoadTax * years, 0),
    install: 0,
    batteryBuffer: 0,
  });

  const cheapestKey =
    used.total <= brandNew.total && used.total <= ice.total
      ? 'used'
      : brandNew.total <= ice.total
        ? 'new'
        : 'ice';
  const cheapestTotal = Math.min(used.total, brandNew.total, ice.total);
  const savingVsNew = round(brandNew.total - used.total, 0);
  const savingVsIce = round(ice.total - used.total, 0);

  /* ---- honest neutral verdict, three input-derived reasons ---- */
  const batteryRisk = lowSoh || outOfWarranty;
  const code = batteryRisk ? 'risk' : used.total <= cheapestTotal ? 'used' : 'new';
  const evName = evSpec.name || 'รถ EV';
  const iceName = iceSpec.name || 'รถน้ำมัน / ไฮบริด';
  const label = USED_EV_VERDICTS[code];

  const reasonRange = `SoH ${formatPct(soh)} ทำให้วิ่งได้จริงประมาณ ${formatNumber(realRangeKm)} กม. ต่อการชาร์จ (หายไป ${formatNumber(rangeLossKm)} กม. จากตอนใหม่ ${formatNumber(newRangeKm)} กม.) และเหลือวารันตีแบต ${formatNumber(warrantyYears, 0)} ปี`;
  const reasonMoney = `ใน ${years} ปี รถคันนี้จะเสื่อมอีก ${formatThb(usedDepreciation)} (เหลือมูลค่า ${formatThb(usedResale)}) เทียบกับป้ายแดงที่เสื่อม ${formatThb(newDepreciation)} — ต่างกัน ${formatThb(Math.abs(newDepreciation - usedDepreciation))}`;
  const reasonRiskOrEnergy = batteryRisk
    ? `นอกรับประกัน ${formatNumber(exposureYears, 0)} ปี แพ็คแบตเปลี่ยนใหม่ประมาณ ${formatThb(replacementCost)} จึงเผื่อความเสี่ยงไว้ ${formatThb(batteryBuffer)} (โอกาส ${formatPct(riskProbability * 100, 0)})`
    : `ค่าไฟ ${formatThb(energyYear)} ต่อปี (${formatNumber(kwhPerYear, 0)} kWh) — ประหยัดกว่าค่าน้ำมันของ ${iceName} ${formatThb(Math.max(0, iceEnergyYear - energyYear))} ต่อปี`;

  let summary;
  if (code === 'used') {
    summary = `ซื้อมือสองที่ ${formatThb(askingPrice)} ถูกกว่าป้ายแดง ${formatThb(Math.max(0, savingVsNew))} และถูกกว่า ${iceName} ${formatThb(Math.max(0, savingVsIce))} ใน ${years} ปี — โดยคิดค่าเสื่อม ค่าไฟ ประกัน ภาษี และค่าบำรุงรักษาครบแล้ว`;
  } else if (code === 'risk') {
    summary = `ราคานี้ยังเทียบได้ แต่ความเสี่ยงแบตถูกคิดเป็นเงิน ${formatThb(batteryBuffer)} — ต้องตรวจ SoH จริง ต่อรองราคา หรือเลือกคันที่ยังเหลือวารันตีให้ครบ ${years} ปีก่อนจ่ายเงิน`;
  } else {
    const winner = brandNew.total <= ice.total ? `ป้ายแดง ${evName}` : iceName;
    summary = `ที่ ${formatNumber(annualKm)} กม./ปี ใน ${years} ปี ${winner} มีต้นทุนสุทธิน้อยกว่าคันมือสอง ${formatThb(Math.abs(used.total - cheapestTotal))} — ราคาที่ขอไว้ยังไม่ชดเชยค่าเสื่อมและค่าใช้จ่ายที่ตามมา`;
  }

  return {
    years,
    annualKm,
    soh: round(soh, 0),
    ageYears: round(ageYears, 1),
    warrantyYears: round(warrantyYears, 1),
    askingPrice: round(askingPrice, 0),
    askingPricePct: newPrice > 0 ? round((askingPrice / newPrice) * 100, 0) : 0,
    newPrice: round(newPrice, 0),
    batteryKwh: round(Math.max(0, num(evSpec.batteryKwh, 0)), 1),
    dcChargingKw: round(Math.max(0, num(evSpec.dcChargingKw, 0)), 0),
    efficiencyKwhPer100km: round(efficiency, 1),
    newRangeKm,
    realRangeKm,
    rangeLossKm,
    kwhPerYear: round(kwhPerYear, 0),
    energyYear: round(energyYear, 0),
    iceEnergyYear: round(iceEnergyYear, 0),
    lifestyle: {
      key: lifestyle.key,
      label: lifestyle.label,
      shortLabel: lifestyle.shortLabel,
      mix: { ...mix },
    },
    homeSetupCost: round(homeSetupCost, 0),
    battery: {
      replacementCost,
      riskProbability: round(riskProbability, 3),
      riskProbabilityPct: round(riskProbability * 100, 0),
      buffer: batteryBuffer,
      applies: batteryBuffer > 0,
      lowSoh,
      outOfWarranty,
      covered,
      exposureYears: round(exposureYears, 0),
    },
    used,
    new: brandNew,
    ice,
    cheapestKey,
    savingVsNew,
    savingVsIce,
    differenceVsNew: round(brandNew.total - used.total, 0),
    differenceVsIce: round(ice.total - used.total, 0),
    verdict: {
      code,
      tone: code === 'used' ? 'ev' : 'ice',
      label,
      summary,
      reasons: [reasonRange, reasonMoney, reasonRiskOrEnergy],
    },
    evName,
    iceName,
    evModel: { name: evName, slug: evSpec.slug || '', price: round(newPrice, 0) },
    iceModel: { name: iceName, slug: iceSpec.slug || '', price: round(icePrice, 0) },
    fuelPrice: round(fuelPrice, 2),
  };
}
