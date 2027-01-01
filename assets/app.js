/**
 * app.js — progressive enhancement for EVSolarThai (v3).
 * Reads vehicle data embedded by build.mjs, uses the shared calc + view modules.
 */
import {
  calcEvVsIce,
  calcEvVsEv,
  verdictFor,
  closestOtherEv,
  calcChargingCost,
  calcSolarRoi,
  calculateDcNetworks,
  calculateUsedEvTco,
  formatNumber,
  formatThb,
  DEFAULTS,
  FINANCE,
  LIFESTYLES,
  RESALE,
  FUEL_PRICES,
  THAI_ROAD_TRIPS,
  ROAD_TRIP_CUSTOM_MIN,
  ROAD_TRIP_CUSTOM_MAX,
  EV_EV_TIE_THRESHOLD,
  hevSwitchSuggestion,
  lifestyleFor,
  lifestyleStandardRate,
  resalePctAt,
  toBool,
} from './calc.mjs';
import {
  verdictInner,
  compareSummary,
  tcoTable,
  rangeCard,
  roadTripInner,
  roadTripEvVsEvInner,
  lineSummary,
  mobileVerdictInner,
  assumptionsInner,
  dcVerdictInner,
  dcKpis,
  dcTable,
  dcWhy,
  usedEvVerdictInner,
  usedEvKpis,
  usedEvTable,
  carLabels,
  esc,
} from './view.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const THB = (n) => formatThb(n);
const BAHT = (n) => `฿${formatNumber(n)}`;
const pct = (n, digits = 0) => `${formatNumber(n, digits)}%`;

function readJson(id) {
  const node = document.getElementById(id);
  if (!node) return null;
  try {
    return JSON.parse(node.textContent || 'null');
  } catch {
    return null;
  }
}

const DATA = readJson('vehicle-data');

/** Deployment prefix written into <body data-base-path> by build.mjs ("" or "/ev-solar-thai"). */
const BASE = document.body.dataset.basePath || '';

const OVERRIDE_KEYS = [
  'evPrice',
  'icePrice',
  'evCashDiscount',
  'iceCashDiscount',
  'evInsurance',
  'iceInsurance',
  'fuelPrice',
  'homeSetupCost',
  'electricityRate',
  'evResale',
  'iceResale',
];

const URL_KEY = {
  evPrice: 'evp',
  icePrice: 'icep',
  evCashDiscount: 'evdisc',
  iceCashDiscount: 'icedisc',
  evInsurance: 'evins',
  iceInsurance: 'iceins',
  fuelPrice: 'fuel',
  homeSetupCost: 'setup',
  electricityRate: 'elec',
  evResale: 'evr',
  iceResale: 'icer',
};

/* ------------------------------------------------------------------ */
/* shared UI utilities                                                */
/* ------------------------------------------------------------------ */

let toastTimer = 0;
function toast(message) {
  let el = $('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('is-visible'), 2400);
}

function paintRange(input) {
  if (!input || input.type !== 'range') return;
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const value = Number(input.value || 0);
  const ratio = max > min ? (value - min) / (max - min) : 0;
  input.style.setProperty('--pct', `${Math.round(ratio * 100)}%`);
}

function syncOutput(input, output) {
  if (!input || !output) return;
  output.textContent = input.dataset.suffix
    ? `${formatNumber(input.value)} ${input.dataset.suffix}`
    : formatNumber(input.value);
}

/** Debounce that always keeps the latest args. */
function debounce(fn, wait = 120) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), wait);
  };
}

function pageUrl(params) {
  const url = new URL(window.location.href);
  url.search = '';
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  });
  return url.toString();
}

function applyUrlState(search) {
  const params = new URLSearchParams(search || window.location.search);
  const state = {};
  params.forEach((value, key) => {
    state[key] = value;
  });
  return state;
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy copy */
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', 'readonly');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

function wireGlobalActions(buildParams, getSummary) {
  const shareBtn = $('[data-share]');
  if (shareBtn) {
    shareBtn.addEventListener('click', async () => {
      if (typeof buildParams === 'function') buildParams();
      const ok = await copyText(window.location.href);
      toast(ok ? 'คัดลอกลิงก์ผลคำนวณแล้ว' : 'คัดลอกไม่สำเร็จ — คัดลอกจากแถบที่อยู่แทน');
      shareBtn.blur();
    });
  }
  const lineBtn = $('[data-share-line]');
  if (lineBtn) {
    const note = $('[data-share-line-note]');
    let noteTimer = 0;
    const showNote = (text, sticky = false) => {
      if (!note) return;
      note.textContent = text;
      note.hidden = false;
      clearTimeout(noteTimer);
      if (!sticky) noteTimer = window.setTimeout(() => {
        note.hidden = true;
      }, 5000);
    };
    lineBtn.addEventListener('click', async () => {
      if (typeof buildParams === 'function') buildParams();
      const summary = typeof getSummary === 'function' ? getSummary() : '';
      if (!summary) return;
      const ok = await copyText(summary);
      if (ok) {
        showNote('คัดลอกสรุปแล้ว วางใน LINE ได้เลย');
        toast('คัดลอกสรุปแล้ว วางใน LINE ได้เลย');
      } else {
        showNote('คัดลอกไม่สำเร็จ — ลองใหม่หรือคัดลอกด้วยมือ', true);
        toast('คัดลอกไม่สำเร็จ');
      }
      lineBtn.blur();
    });
  }
  $$('[data-print]').forEach((btn) => {
    btn.addEventListener('click', () => window.print());
  });
}

/* ------------------------------------------------------------------ */
/* result tabs                                                        */
/* ------------------------------------------------------------------ */

/**
 * Three ARIA tabs above the pre-rendered result panels. Panels are never
 * removed from the DOM — switching only toggles hidden/.is-hidden — so the
 * static HTML stays complete for Googlebot and for print.
 */
function initTabs() {
  const root = $('[data-result-tabs]');
  if (!root) return;
  const tabs = $$('[role="tab"]', root);
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
  if (!tabs.length || panels.some((panel) => !panel)) return;

  const select = (index, focus = false) => {
    tabs.forEach((tab, i) => {
      const active = i === index;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      panels[i].hidden = !active;
      panels[i].classList.toggle('is-hidden', !active);
    });
    if (focus) tabs[index].focus();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', (event) => {
      const last = tabs.length - 1;
      let next = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = index === last ? 0 : index + 1;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = index === 0 ? last : index - 1;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = last;
      if (next === null) return;
      event.preventDefault();
      select(next, true);
    });
  });

  select(0);
}

/* ------------------------------------------------------------------ */
/* SVG line chart                                                     */
/* ------------------------------------------------------------------ */

function niceMax(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  const n = value / base;
  const mult = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return mult * base;
}

function axisLabel(value) {
  const abs = Math.abs(value);
  if (abs >= 1e6) return `${formatNumber(value / 1e6, 1)} ล.`;
  if (abs >= 1e3) return `${formatNumber(value / 1e3, 0)}k`;
  return formatNumber(value, 0);
}

/**
 * Rough advance width of a Thai/Latin label in SVG user units.
 *
 * There is no text measuring in a string builder, so the pill around the
 * break-even callout is sized from this estimate: Thai base characters are full
 * width, Thai combining marks (vowel and tone signs) are zero width, and
 * Latin/digits are ~0.58 em. Overestimating is safe — the pill is centred on the
 * text and clamped inside the plot box.
 */
function estimateTextWidth(text, fontSize) {
  let units = 0;
  for (const char of String(text ?? '')) {
    const code = char.codePointAt(0) || 0;
    if (code >= 0x0e31 && code <= 0x0e3a) units += 0;
    else if (code >= 0x0e47 && code <= 0x0e4e) units += 0;
    else if (code >= 0x0e00 && code <= 0x0e7f) units += 0.64;
    else units += 0.58;
  }
  return units * fontSize;
}


/**
 * Render a responsive cumulative line chart.
 *
 * Every x-axis tick is ONE `<text>` reading `10 ปี` on a single baseline — never
 * the old `10` / `ปี` pair stacked on two lines (which read as a wrapped label
 * and pushed `ปี` against the SVG bottom edge). The last tick is anchored `end`
 * inside the plot and the bottom padding is 48 px, so the label clears both the
 * right edge and the bottom edge on a 1280 px desktop and on a 375 px phone.
 *
 * @param {HTMLElement|null} host
 * @param {Object} options
 */
function renderLineChart(host, options) {
  if (!host) return;
  const { series, xMax, marker, title, height } = options;
  const compact = options.compact ?? window.innerWidth < 700;
  const W = compact ? 420 : 760;
  const H = height ?? (compact ? 250 : 336);
  const pad = compact ? { l: 54, r: 44, t: 22, b: 46 } : { l: 76, r: 50, t: 26, b: 48 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;

  const values = series.flatMap((s) => s.values);
  const rawMax = Math.max(...values, 0);
  const rawMin = Math.min(...values, 0);
  const yMax = niceMax(rawMax);
  const yMin = rawMin < 0 ? -niceMax(-rawMin) : 0;
  const span = yMax - yMin || 1;

  const sx = (v) => pad.l + (v / (xMax || 1)) * pw;
  const sy = (v) => pad.t + (1 - (v - yMin) / span) * ph;

  const ticks = compact ? 3 : 4;
  let grid = '';
  for (let i = 0; i <= ticks; i += 1) {
    const value = yMin + (span * i) / ticks;
    const y = sy(value);
    grid += `<line class="${value === 0 && yMin < 0 ? 'axis-line' : 'grid-line'}" x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" />`;
    grid += `<text class="axis-text" x="${pad.l - 10}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${esc(axisLabel(value))}</text>`;
  }

  /* x-axis: one line per tick, unit included, density fitted to the plot width
     so the widest label ("10 ปี") can never touch its neighbour or the edge. */
  const yearFont = compact ? 13 : 11;
  const unitLabel = (year) => `${year} ปี`;
  const widestTick = estimateTextWidth(unitLabel(xMax), yearFont);
  const maxLabels = Math.max(3, Math.floor(pw / (widestTick + 16)));
  let step = 10;
  for (const candidate of [1, 2, 5, 10]) {
    if (Math.ceil((xMax || 10) / candidate) + 1 <= maxLabels) {
      step = candidate;
      break;
    }
  }
  let xAxis = '';
  const yearTicks = [];
  for (let year = 0; year <= xMax; year += step) yearTicks.push(year);
  if (yearTicks[yearTicks.length - 1] !== xMax) yearTicks.push(xMax);
  const labelY = H - pad.b + 20;
  yearTicks.forEach((year, index) => {
    const x = sx(year);
    const anchor = index === 0 ? 'start' : index === yearTicks.length - 1 ? 'end' : 'middle';
    const offset = anchor === 'start' ? 2 : anchor === 'end' ? -2 : 0;
    xAxis += `<line class="grid-line" x1="${x.toFixed(1)}" y1="${pad.t}" x2="${x.toFixed(1)}" y2="${H - pad.b}" />`;
    xAxis += `<text class="axis-text" x="${(x + offset).toFixed(1)}" y="${labelY}" text-anchor="${anchor}">${esc(unitLabel(year))}</text>`;
  });

  const paths = series
    .map((s) => {
      const points = s.values
        .map((value, index) => `${index === 0 ? 'M' : 'L'}${sx(index).toFixed(1)},${sy(value).toFixed(1)}`)
        .join(' ');
      const area =
        s.area && yMin >= 0
          ? `<path d="${points} L${sx(s.values.length - 1).toFixed(1)},${sy(0).toFixed(1)} L${sx(0).toFixed(1)},${sy(0).toFixed(1)} Z" fill="${s.color}" opacity="0.06" />`
          : '';
      return `${area}<path d="${points}" class="${s.className}" />`;
    })
    .join('');

  /* Break-even callout: a white rounded pill behind the label, centred on the
     crossing and clamped inside the plot box both vertically and horizontally,
     so "จ่ายเท่ากัน 3 เดือน" or a 9.5-year crossing never lands on a curve or on
     the chart border. */
  let markerMarkup = '';
  if (marker && Number.isFinite(marker.x) && marker.x >= 0 && marker.x <= xMax) {
    const mx = sx(marker.x);
    const my = sy(marker.y);
    const label = String(marker.label || '');
    const fontSize = compact ? 12 : 10;
    const pillW = Math.min(pw, Math.ceil(estimateTextWidth(label, fontSize)) + 16);
    const pillH = Math.round(fontSize + 10);
    const minX = pad.l + 2;
    const maxX = W - pad.r - pillW - 2;
    const pillX = Math.min(Math.max(mx - pillW / 2, minX), Math.max(minX, maxX));
    const minY = pad.t + 2;
    const maxY = H - pad.b - pillH - 2;
    let pillY = my - pillH - 9;
    if (pillY < minY) pillY = my + 11;
    pillY = Math.min(Math.max(pillY, minY), Math.max(minY, maxY));
    const textY = pillY + pillH / 2 + fontSize * 0.35;
    markerMarkup = `
      <line x1="${mx.toFixed(1)}" y1="${pad.t}" x2="${mx.toFixed(1)}" y2="${H - pad.b}" stroke="#111827" stroke-width="1" stroke-dasharray="3 4" opacity="0.3" />
      <circle class="marker-dot" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4.5" />
      <g class="marker-callout">
        <rect class="marker-pill" x="${pillX.toFixed(1)}" y="${pillY.toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH.toFixed(1)}" rx="${(pillH / 2).toFixed(1)}" />
        <text class="marker-label" x="${(pillX + pillW / 2).toFixed(1)}" y="${textY.toFixed(1)}" text-anchor="middle">${esc(label)}</text>
      </g>`;
  }

  host.innerHTML = `
    <figure class="chart-figure">
      <svg class="chart-svg${compact ? ' is-compact' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title || 'กราฟเส้น')}" preserveAspectRatio="xMidYMid meet">
        <desc>${esc(title || '')}</desc>
        ${grid}
        ${xAxis}
        <line class="axis-line" x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" />
        ${paths}
        ${markerMarkup}
      </svg>
    </figure>`;
}

/* ------------------------------------------------------------------ */
/* TCO calculator (home + comparison pages)                           */
/* ------------------------------------------------------------------ */

function findVehicle(list, slug) {
  return (list || []).find((v) => v.slug === slug) || (list || [])[0] || null;
}

function numeric(value, min = -Infinity, max = Infinity) {
  if (value === undefined || value === null || String(value).trim() === '') return undefined;
  const n = Number.parseFloat(String(value).replace(/,/g, ''));
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, n));
}

/** Upper bound per dealer-quote override — a 999 % resale must never parse. */
const OVERRIDE_MAX = {
  evResale: 100,
  iceResale: 100,
  fuelPrice: 200,
  electricityRate: 10,
};

function tcoInitialState() {
  const state = applyUrlState();
  const evDefault = state.ev || document.body.dataset.defaultEv || 'byd-dolphin';
  const iceDefault = state.ice || document.body.dataset.defaultIce || 'toyota-yaris-ativ';
  const lifestyleKey = LIFESTYLES.some((item) => item.key === state.life) ? state.life : 'house-tou';
  const loanYears = [3, 4, 5, 6, 7].includes(Number(state.lt)) ? Number(state.lt) : FINANCE.loanYears;
  const overrides = {};
  OVERRIDE_KEYS.forEach((key) => {
    const value = numeric(state[URL_KEY[key]], 0, OVERRIDE_MAX[key] ?? 900000);
    if (value !== undefined) overrides[key] = value;
  });
  return {
    ev: evDefault,
    ice: iceDefault,
    /* `?mode=ev2` is the EV-vs-EV state; a link without it stays EV-vs-ICE, so
       every v6.1 URL that people already shared keeps working byte-for-byte. */
    compareMode: state.mode === 'ev2' ? 'ev-ev' : 'ev-ice',
    ev2: state.ev2 || '',
    km: Number(state.km) > 0 ? Number(state.km) : DEFAULTS.annualKm,
    years: [5, 7, 10].includes(Number(state.years)) ? Number(state.years) : 10,
    lifestyle: lifestyleKey,
    paymentMode: state.pay === 'loan' ? 'loan' : 'cash',
    downPaymentPct: numeric(state.dp, 0, 40) ?? FINANCE.downPaymentPct,
    loanYears,
    evRate: numeric(state.evr, 0, 10) ?? FINANCE.evInterestRate,
    iceRate: numeric(state.icer, 0, 10) ?? FINANCE.iceInterestRate,
    freeEvIns1: state.fins === undefined ? false : toBool(state.fins, false),
    freeEv2Ins1: state.fins2 === undefined ? false : toBool(state.fins2, false),
    freeWallbox: state.fwall === undefined ? false : toBool(state.fwall, false),
    includeResale: state.resale === undefined ? true : toBool(state.resale, true),
    trip: state.trip || '',
    roundTrip: state.rt !== 'one',
    customKm: numeric(state.tkm, ROAD_TRIP_CUSTOM_MIN, ROAD_TRIP_CUSTOM_MAX) ?? 0,
    overrides,
  };
}

function initTco() {
  if (!DATA?.evs?.length || !DATA?.ices?.length) return;
  const isFixedPair = document.body.dataset.page === 'compare-detail';
  const evSelect = $('#ev-select');
  const iceSelect = $('#ice-select');
  const ev2Select = $('#ev2-select');
  const iceField = $('[data-ice-field]');
  const ev2Field = $('[data-ev2-field]');
  const fuelField = $('[data-fuel-field]');
  const modeButtons = $$('[data-compare-mode]');
  const modeLabels = $$('[data-label-ev-ev]');
  const kmInput = $('#annual-km');
  const kmOut = $('#annual-km-out');
  const yearsGroup = $('[data-years-group]');
  const lifestyleGroup = $('[data-lifestyle-group]');
  const paymentGroup = $('[data-payment-group]');
  const downInput = $('#down-payment-pct');
  const downOut = $('#down-payment-out');
  const downBaht = $('[data-down-baht]');
  const loanYearsSelect = $('#loan-years');
  const evRateInput = $('#ev-loan-rate');
  const iceRateInput = $('#ice-loan-rate');
  const freeEvInsInput = $('#free-ev-ins1');
  const freeEv2InsInput = $('#free-ev2-ins1');
  const freeWallboxInput = $('#free-wallbox');
  const resaleNote = $('[data-resale-note]');
  const resaleToggle = $('#include-resale');
  const loanFields = $('[data-loan-fields]');
  const advanced = $('[data-advanced]');
  const overrideInputs = $$('[data-override]');
  const hevBtn = $('[data-switch-hev]');
  const tripHost = $('#tco-roadtrip');
  const state = tcoInitialState();
  const isKnownTrip = (id) => THAI_ROAD_TRIPS.some((route) => route.id === id);
  let compareMode = isFixedPair ? 'ev-ice' : state.compareMode;
  /** A rate the switcher rewrote must not stick when the buyer switches back. */
  let rateAutoSet = false;
  let lastPair = { ev: state.ev, ev2: state.ev2 };
  let routeId = isKnownTrip(state.trip)
    ? state.trip
    : isKnownTrip(tripHost?.dataset.route)
      ? tripHost.dataset.route
      : 'chiangmai';
  let lastResult = null;

  if (evSelect && state.ev) evSelect.value = state.ev;
  if (iceSelect && state.ice) iceSelect.value = state.ice;
  if (ev2Select) {
    const wanted =
      state.ev2 || closestOtherEv(DATA.evs, evSelect?.value || state.ev)?.slug || '';
    if (wanted && DATA.evs.some((v) => v.slug === wanted)) ev2Select.value = wanted;
  }
  if (kmInput) {
    kmInput.value = String(state.km);
    syncOutput(kmInput, kmOut);
    paintRange(kmInput);
  }
  if (yearsGroup) {
    const radio = $(`input[value="${state.years}"]`, yearsGroup);
    if (radio) radio.checked = true;
  }
  if (lifestyleGroup) {
    const radio = $(`input[value="${state.lifestyle}"]`, lifestyleGroup);
    if (radio) radio.checked = true;
  }
  if (paymentGroup) {
    const radio = $(`input[value="${state.paymentMode}"]`, paymentGroup);
    if (radio) radio.checked = true;
  }
  if (downInput) {
    downInput.value = String(state.downPaymentPct);
    syncOutput(downInput, downOut);
    paintRange(downInput);
  }
  if (loanYearsSelect) loanYearsSelect.value = String(state.loanYears);
  if (evRateInput) evRateInput.value = String(state.evRate);
  if (iceRateInput) iceRateInput.value = String(state.iceRate);
  if (freeEvInsInput) freeEvInsInput.checked = state.freeEvIns1;
  if (freeEv2InsInput) freeEv2InsInput.checked = state.freeEv2Ins1;
  if (freeWallboxInput) freeWallboxInput.checked = state.freeWallbox;
  if (resaleToggle) resaleToggle.checked = state.includeResale;
  overrideInputs.forEach((input) => {
    const value = state.overrides[input.dataset.override];
    if (value !== undefined) input.value = String(value);
  });

  const syncLoanVisibility = () => {
    const isLoan = (paymentGroup?.querySelector('input:checked')?.value || state.paymentMode) === 'loan';
    if (loanFields) loanFields.hidden = !isLoan;
  };
  syncLoanVisibility();

  /** EV-vs-EV is only ever active on `/`, never on a fixed comparison page. */
  const isEvEvMode = () => compareMode === 'ev-ev' && !isFixedPair;

  /**
   * Push the active calculator mode into the DOM.
   *
   * One loop over `[data-label-ev-ev]` rewrites every button label, field label
   * and hint that changes wording, so the EV-vs-EV mode cannot leak a
   * "น้ำมัน"/"ไฮบริด" label from a hard-coded string. ICE-only controls (the HEV
   * shortcut chip, the fuel-price override, the ICE selector) are hidden rather
   * than deleted, so switching back restores the form exactly.
   */
  function syncCompareMode() {
    const evEv = isEvEvMode();
    /* `data-calc-mode` is the STATE; `data-compare-mode` on the two buttons is the
       CONTROL value, so the two can never be confused by a selector. */
    document.body.dataset.calcMode = compareMode;

    modeButtons.forEach((btn) => {
      const active = btn.dataset.compareMode === compareMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });

    modeLabels.forEach((node) => {
      node.textContent = evEv ? node.dataset.labelEvEv : node.dataset.labelEvIce;
    });

    if (ev2Field) ev2Field.hidden = !evEv;
    if (iceField) iceField.hidden = evEv;
    if (freeEv2InsInput?.closest('label')) freeEv2InsInput.closest('label').hidden = !evEv;
    if (freeEv2InsInput && !evEv) freeEv2InsInput.checked = false;
    if (fuelField) fuelField.hidden = evEv;

    /* Two EVs share one wallbox and one charging preset, and the ICE tariff
       default (2.79%) has no meaning for the second electric car, so it starts
       at the EV standard and is restored when the buyer switches back. */
    if (iceRateInput) {
      const rate = Number(iceRateInput.value);
      if (evEv && !rateAutoSet && Math.abs(rate - FINANCE.iceInterestRate) < 0.0001) {
        iceRateInput.value = formatNumber(FINANCE.evInterestRate, 2);
        rateAutoSet = true;
      } else if (!evEv && rateAutoSet) {
        iceRateInput.value = formatNumber(FINANCE.iceInterestRate, 2);
        rateAutoSet = false;
      }
    }

    if (evEv) ensureDistinctEv2('ev');
    if (hevBtn && evEv) hevBtn.hidden = true;
  }

  /**
   * A car can never be compared with itself.
   *
   * `prefer: 'ev'` keeps the car the buyer just chose in the first dropdown and
   * moves the second to the closest-priced other EV; `prefer: 'ev2'` keeps the
   * pick in the second dropdown and swaps the first one away.
   */
  function ensureDistinctEv2(prefer = 'ev') {
    if (!ev2Select || !evSelect || ev2Select.value !== evSelect.value) return;
    if (prefer === 'ev2') {
      const previous = lastPair.ev2 && lastPair.ev2 !== ev2Select.value ? lastPair.ev2 : '';
      evSelect.value =
        previous || closestOtherEv(DATA.evs, ev2Select.value)?.slug || ev2Select.value;
    } else {
      const other = closestOtherEv(DATA.evs, evSelect.value);
      if (other) ev2Select.value = other.slug;
    }
    lastPair = { ev: evSelect.value, ev2: ev2Select.value };
  }

  function readOverrides() {
    const values = {};
    overrideInputs.forEach((input) => {
      const key = input.dataset.override;
      const max = key === 'evResale' || key === 'iceResale' ? 100 : key === 'fuelPrice' ? 200 : 900000;
      const value = numeric(input.value, 0, max);
      if (value !== undefined) values[key] = value;
    });
    return values;
  }

  function current() {
    const years = Number(yearsGroup?.querySelector('input:checked')?.value || state.years);
    const lifestyleKey = lifestyleGroup?.querySelector('input:checked')?.value || state.lifestyle;
    const paymentMode = paymentGroup?.querySelector('input:checked')?.value || state.paymentMode;
    const overrides = readOverrides();
    const evEv = isEvEvMode();
    /* The second column is always the same slot in the engine: an ICE/HEV in the
       default mode, the second EV in `EV ชน EV`. Keeping one slot is what lets
       the whole result renderer stay mode-agnostic. */
    const secondList = evEv ? DATA.evs : DATA.ices;
    const secondSlug = evEv ? ev2Select?.value || state.ev2 : iceSelect?.value || state.ice;
    const baseEv = isFixedPair
      ? findVehicle(DATA.evs, document.body.dataset.evSlug)
      : findVehicle(DATA.evs, evSelect?.value || state.ev);
    let baseIce = isFixedPair
      ? findVehicle(DATA.ices, document.body.dataset.iceSlug)
      : findVehicle(secondList, secondSlug);
    /* Belt and braces: an EV must never be priced against itself, even if a
       stale select value somehow survived a re-render. */
    if (evEv && baseEv && baseIce && baseIce.slug === baseEv.slug) {
      const other = closestOtherEv(DATA.evs, baseEv.slug);
      if (other) {
        baseIce = other;
        if (ev2Select) ev2Select.value = other.slug;
      }
    }

    const ev = { ...baseEv };
    const ice = { ...baseIce };
    if (overrides.evPrice !== undefined) ev.price = overrides.evPrice;
    if (overrides.evInsurance !== undefined) ev.insuranceYear = overrides.evInsurance;
    if (overrides.icePrice !== undefined) ice.price = overrides.icePrice;
    if (overrides.iceInsurance !== undefined) ice.insuranceYear = overrides.iceInsurance;

    return {
      baseEv,
      baseIce,
      ev,
      ice,
      evEv,
      km: Number(kmInput?.value || state.km),
      years,
      lifestyleKey,
      paymentMode,
      downPaymentPct: Number(downInput?.value || state.downPaymentPct),
      loanYears: Number(loanYearsSelect?.value || state.loanYears),
      evRate: numeric(evRateInput?.value, 0, 10) ?? state.evRate,
      iceRate: numeric(iceRateInput?.value, 0, 10) ?? state.iceRate,
      freeEvIns1: freeEvInsInput ? freeEvInsInput.checked : state.freeEvIns1,
      freeWallbox: freeWallboxInput ? freeWallboxInput.checked : state.freeWallbox,
      includeResale: resaleToggle ? resaleToggle.checked : state.includeResale,
      overrides,
    };
  }

  function chartMarker(result) {
    if (!result.breakEven) return null;
    const months = result.breakEven.totalMonths;
    const x = months / 12;
    const idx = Math.min(result.ev.cumulative.length - 1, Math.floor(x));
    const next = Math.min(result.ev.cumulative.length - 1, idx + 1);
    const frac = x - idx;
    const y = result.ev.cumulative[idx] + (result.ev.cumulative[next] - result.ev.cumulative[idx]) * frac;
    return { x, y, label: `จ่ายเท่ากัน ${result.breakEven.label}` };
  }

  /**
   * Rewrite every dealer-quote label, placeholder and standard-value hint for
   * the current pair. Without this, switching to a BYD Atto 3 left
   * "ราคา Toyota Yaris Ativ" sitting under an ฿899,900 car.
   */
  function syncOverrideMeta(ev, ice, evEv = false) {
    const lifestyleKey = lifestyleGroup?.querySelector('input:checked')?.value || state.lifestyle;
    const lifestyle = lifestyleFor(lifestyleKey);
    const setupDefault = Math.max(0, Number(lifestyle.homeSetupCost ?? 0));
    const standardRate = lifestyleStandardRate(lifestyle).value;
    const fuelPrice = FUEL_PRICES[ice.fuelType] ?? FUEL_PRICES['Gasohol 91'];
    const evResaleDefault = resalePctAt(ev, 5, RESALE.evPctAt5Yr);
    const iceResaleDefault = resalePctAt(ice, 5, evEv ? RESALE.evPctAt5Yr : RESALE.icePctAt5Yr);
    const defaults = {
      evPrice: String(ev.price),
      icePrice: String(ice.price),
      evCashDiscount: '0',
      iceCashDiscount: '0',
      evInsurance: String(ev.insuranceYear),
      iceInsurance: String(ice.insuranceYear),
      fuelPrice: formatNumber(fuelPrice, 2),
      homeSetupCost: String(setupDefault),
      electricityRate: formatNumber(standardRate, 2),
      evResale: String(evResaleDefault),
      iceResale: String(iceResaleDefault),
    };
    /* Every label names the car it prices. In `EV ชน EV` the two cars are told
       apart by position ("EV 1 ·", "EV 2 ·") as well as by model name, because
       both sides are EVs and the old "EV" / "น้ำมัน" prefixes would lie. */
    const first = evEv ? 'EV 1 · ' : '';
    const second = evEv ? 'EV 2 · ' : '';
    const labels = {
      evPrice: `ราคา ${first}${ev.name} (บาท)`,
      icePrice: `ราคา ${second}${ice.name} (บาท)`,
      evCashDiscount: `ส่วนลดเงินสด ${first}${ev.name} (บาท)`,
      iceCashDiscount: `ส่วนลดเงินสด ${second}${ice.name} (บาท)`,
      evInsurance: `ประกัน ${first}${ev.name} / ปี`,
      iceInsurance: `ประกัน ${second}${ice.name} / ปี`,
      fuelPrice: 'ราคาน้ำมัน (บาท/ลิตร)',
      homeSetupCost: 'ค่า wallbox / TOU ที่บ้าน',
      electricityRate: 'อัตราค่าไฟหลัก (บาท/หน่วย)',
      evResale: `มูลค่าขายต่อ ${first}${ev.name} ปีที่ 5 (%)`,
      iceResale: `มูลค่าขายต่อ ${second}${ice.name} ปีที่ 5 (%)`,
    };
    const hints = {
      evPrice: `ค่ามาตรฐาน ${THB(ev.price)} บาท`,
      icePrice: `ค่ามาตรฐาน ${THB(ice.price)} บาท`,
      evCashDiscount: `หักจากป้าย ${THB(ev.price)} ก่อนคิดดาวน์ ค่างวด และ TCO`,
      iceCashDiscount: `หักจากป้าย ${THB(ice.price)} ก่อนคิดดาวน์ ค่างวด และ TCO`,
      evInsurance: `ค่ามาตรฐาน ${THB(ev.insuranceYear)} บาท`,
      iceInsurance: `ค่ามาตรฐาน ${THB(ice.insuranceYear)} บาท`,
      fuelPrice: `ค่ามาตรฐาน ${formatNumber(fuelPrice, 2)} บาท`,
      homeSetupCost: `ค่ามาตรฐาน ${THB(setupDefault)} บาท (คอนโด = 0)`,
      electricityRate: `ค่ามาตรฐาน ฿${formatNumber(standardRate, 2)}/หน่วย (${lifestyle.shortLabel})`,
      evResale: `ค่ามาตรฐาน ${formatNumber(evResaleDefault, 0)}% ของราคาป้าย (ตามแบรนด์)`,
      iceResale: `ค่ามาตรฐาน ${formatNumber(iceResaleDefault, 0)}% ของราคาป้าย (ตามแบรนด์)`,
    };

    $$('[data-override-label]').forEach((node) => {
      const key = node.dataset.overrideLabel;
      if (labels[key]) node.textContent = labels[key];
    });
    $$('[data-override-hint]').forEach((node) => {
      const key = node.dataset.overrideHint;
      if (hints[key]) node.textContent = hints[key];
    });
    overrideInputs.forEach((input) => {
      const key = input.dataset.override;
      const value = defaults[key];
      if (value === undefined) return;
      input.dataset.defaultValue = value;
      input.placeholder = key === 'fuelPrice' || key === 'electricityRate' ? value : formatNumber(Number(value));
    });

    /* The resale switch states the pair's real 5-year percentages. */
    if (resaleNote) {
      resaleNote.textContent = evEv
        ? `EV 1 ${formatNumber(evResaleDefault, 0)}% · EV 2 ${formatNumber(iceResaleDefault, 0)}% ที่ปีที่ 5 (ตามแบรนด์)`
        : `EV ขายต่อ ${formatNumber(evResaleDefault, 0)}% · น้ำมัน ${formatNumber(iceResaleDefault, 0)}% ที่ปีที่ 5 (ตามแบรนด์)`;
    }

    /* Live Baht down-payment beside the % slider. */
    const downPct = Number(downInput?.value || state.downPaymentPct);
    const evDown = Math.round((Number(ev.price) || 0) * downPct) / 100;
    const iceDown = Math.round((Number(ice.price) || 0) * downPct) / 100;
    if (downBaht) {
      downBaht.textContent = evEv
        ? `เงินดาวน์เป็นบาท: EV 1 ${THB(evDown)} · EV 2 ${THB(iceDown)}`
        : `เงินดาวน์เป็นบาท: EV ${THB(evDown)} · ${ice.name} ${THB(iceDown)}`;
    }
    if (downOut && downInput) {
      downOut.textContent = evEv
        ? `${formatNumber(downPct)}% (${ev.name} ${THB(evDown)} · ${ice.name} ${THB(iceDown)})`
        : `${formatNumber(downPct)}% (EV ${THB(evDown)} · น้ำมัน ${THB(iceDown)})`;
    }

    /* Each promo switch names the premium it removes, per car. */
    const noteEv1 = $('[data-promo-note="ev1"]');
    if (noteEv1) {
      noteEv1.textContent = evEv
        ? `หักเบี้ยปีแรกของ EV คันที่ 1 — ประมาณ ${THB(ev.insuranceYear)}`
        : `หักเบี้ยปีแรกออกจากต้นทุนสะสม — ประมาณ ${THB(ev.insuranceYear)}`;
    }
    const noteEv2 = $('[data-promo-note="ev2"]');
    if (noteEv2) {
      noteEv2.textContent = `หักเบี้ยปีแรกของ EV คันที่ 2 — ประมาณ ${THB(ice.insuranceYear)}`;
    }
  }

  /** Drop typed overrides that belonged to a car the buyer just left. */
  function clearOverrides(keys) {
    overrideInputs.forEach((input) => {
      const key = input.dataset.override;
      if (!keys.includes(key)) return;
      input.value = '';
      delete state.overrides[key];
    });
  }

  function syncHevSwitch(ev, ice) {
    if (!hevBtn) return;
    /* The HEV shortcut compares against a hybrid — meaningless between two EVs. */
    if (isEvEvMode()) {
      hevBtn.hidden = true;
      return;
    }
    const suggestion = hevSwitchSuggestion(DATA.ices, { ev, ice });
    if (!suggestion) {
      hevBtn.hidden = true;
      return;
    }
    hevBtn.hidden = false;
    hevBtn.dataset.hevTarget = suggestion.slug;
    const label = hevBtn.querySelector('[data-hev-name]');
    if (label) label.textContent = suggestion.name;
    if (hevBtn.tagName === 'A') {
      const evSlug = isFixedPair ? document.body.dataset.evSlug : evSelect?.value;
      if (evSlug) hevBtn.href = `${BASE}/compare/${evSlug}-vs-${suggestion.slug}/`;
    }
  }

  /**
   * Sticky phone verdict bar. Visible only under 960 px and only while the real
   * verdict card is off-screen.
   *
   * Geometry decides, on every scroll frame: `IntersectionObserver` is kept as an
   * accelerator but it is NOT the only signal, because on /compare/<slug>/ the
   * card lives inside a tab panel and the observer can report a stale rectangle
   * after a tab switch — which is how the bar used to stay put with the verdict
   * already on screen. The rAF re-measure always runs, so the bar hides whenever
   * `#tco-verdict` is inside the viewport on both / and /compare/<slug>/.
   */
  function initMobileVerdictBar() {
    const bar = $('#mobile-verdict-bar');
    const inner = $('#mobile-verdict-inner');
    const card = $('#tco-verdict');
    if (!bar || !inner || !card) return { update: () => {} };
    const query = window.matchMedia('(max-width: 960px)');
    let inView = false;
    let shown = false;

    const apply = () => {
      const shouldShow = query.matches && !inView;
      if (shouldShow === shown) return;
      shown = shouldShow;
      bar.hidden = !shouldShow;
      bar.classList.toggle('is-visible', shouldShow);
    };

    const measure = () => {
      const rect = card.getBoundingClientRect();
      const viewport = window.innerHeight || document.documentElement.clientHeight || 0;
      /* A card inside a `hidden` tab panel reports height 0 — treat that as "not
         in view" so the bar still offers the jump button. */
      inView = rect.height > 0 && rect.bottom > 0 && rect.top < viewport;
      apply();
    };

    let frame = 0;
    const queueMeasure = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    window.addEventListener('scroll', queueMeasure, { passive: true });
    window.addEventListener('resize', queueMeasure, { passive: true });
    document.addEventListener('visibilitychange', queueMeasure);

    if (typeof window.IntersectionObserver === 'function') {
      const observer = new window.IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          inView = !!entry?.isIntersecting;
          apply();
        },
        { threshold: 0, rootMargin: '0px 0px -10% 0px' },
      );
      observer.observe(card);
    }
    measure();

    const onModeChange = () => {
      if (!query.matches) {
        inView = true;
        apply();
        return;
      }
      measure();
    };
    if (typeof query.addEventListener === 'function') query.addEventListener('change', onModeChange);
    else if (typeof query.addListener === 'function') query.addListener(onModeChange);

    /** Smooth-scroll to the verdict, compensated for the sticky header. */
    const jumpToVerdict = () => {
      const header = $('.site-header');
      const headerOffset = header ? Math.round(header.getBoundingClientRect().height) + 12 : 12;
      const laidOut = card.getClientRects().length > 0;
      const target = laidOut ? card : $('#tco-result') || card;
      const rect = target.getBoundingClientRect();
      if (!rect.height && !rect.width) return;
      const startY = window.scrollY || window.pageYOffset || 0;
      const top = Math.max(0, Math.round(rect.top + startY - headerOffset));
      if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top, behavior: 'smooth' });
      }
      /* The smooth scroll may be long; keep measuring until it lands. */
      queueMeasure();
      window.setTimeout(() => {
        /* Some embedded webviews ignore the smooth `scrollTo` object form —
           fall back to `scrollIntoView` if we truly have not moved. */
        const now = window.scrollY || window.pageYOffset || 0;
        if (Math.abs(now - top) > 24 && Math.abs(now - startY) < 24) {
          target.scrollIntoView({ block: 'start', inline: 'nearest' });
        }
        measure();
      }, 420);
      window.setTimeout(measure, 760);
    };

    bar.addEventListener('click', (event) => {
      const btn = event.target instanceof Element ? event.target.closest('[data-mobile-verdict-cta]') : null;
      if (!btn) return;
      event.preventDefault();
      const summaryTab = $('#tco-tab-summary');
      const wasSelected = summaryTab?.getAttribute('aria-selected') === 'true';
      if (summaryTab && !wasSelected) summaryTab.click();
      /* A tab switch changes layout; wait for the frame where #tco-verdict has a
         real box before measuring the scroll destination. */
      window.requestAnimationFrame(() => window.requestAnimationFrame(jumpToVerdict));
    });

    return {
      update(result) {
        inner.innerHTML = mobileVerdictInner(result);
        /* Fresh content can change the bar's height; re-measure so the next
           scroll frame uses the current geometry. */
        queueMeasure();
      },
    };
  }

  function render() {
    const pick = current();
    if (!pick.ev || !pick.ice) return;
    state.years = pick.years;
    state.lifestyle = pick.lifestyleKey;
    state.paymentMode = pick.paymentMode;

    const options = {
      annualKm: pick.km,
      years: pick.years,
      lifestyle: pick.lifestyleKey,
      paymentMode: pick.paymentMode,
      downPaymentPct: pick.downPaymentPct,
      loanYears: pick.loanYears,
      includeResale: pick.includeResale,
      freeEvIns1: pick.freeEvIns1,
      freeWallbox: pick.freeWallbox,
      homeSetupCost: pick.overrides.homeSetupCost,
      electricityRate: pick.overrides.electricityRate,
      evCashDiscount: pick.overrides.evCashDiscount,
      evResalePctAt5Yr: pick.overrides.evResale,
    };
    const result = pick.evEv
      ? calcEvVsEv(pick.ev, pick.ice, {
          ...options,
          evInterestRate: pick.evRate,
          ev2InterestRate: pick.iceRate,
          freeEv2Ins1: pick.freeEv2Ins1,
          ev2CashDiscount: pick.overrides.iceCashDiscount,
          ev2ResalePctAt5Yr: pick.overrides.iceResale,
        })
      : calcEvVsIce({
          ev: pick.ev,
          ice: pick.ice,
          ...options,
          fuelPrice: pick.overrides.fuelPrice,
          evInterestRate: pick.evRate,
          iceInterestRate: pick.iceRate,
          iceCashDiscount: pick.overrides.iceCashDiscount,
          iceResalePctAt5Yr: pick.overrides.iceResale,
        });

    const verdictHost = $('#tco-verdict');
    if (verdictHost) {
      const tone = result.cheaper === 'ev' ? 'ev' : result.cheaper === 'ice' ? 'ice' : 'tie';
      verdictHost.className = `verdict ${tone}`;
      verdictHost.innerHTML = verdictInner(result);
    }
    const kpiHost = $('#tco-kpis');
    if (kpiHost) kpiHost.innerHTML = compareSummary(result);
    const host = $('#tco-table');
    if (host) host.innerHTML = tcoTable(result);

    const usability = $('#tco-usability');
    if (usability) usability.outerHTML = rangeCard(result);

    lastResult = result;
    if (tripHost) {
      /* innerHTML replaces the custom-km field on every keystroke, so keep the
         caret where the reader left it. */
      const active = document.activeElement;
      const restore =
        active && tripHost.contains(active) && active.matches('[data-trip-km]')
          ? { start: active.selectionStart, end: active.selectionEnd }
          : null;
      tripHost.innerHTML = pick.evEv
        ? roadTripEvVsEvInner(result, {
            routeId,
            roundTrip: state.roundTrip,
            customKm: state.customKm,
          })
        : roadTripInner(result, {
            routeId,
            fuelPrice: pick.overrides.fuelPrice,
            roundTrip: state.roundTrip,
            customKm: state.customKm,
          });
      if (restore) {
        const again = tripHost.querySelector('[data-trip-km]');
        if (again) {
          again.focus();
          if (restore.start !== null) again.setSelectionRange(restore.start, restore.end);
        }
      }
    }
    syncOverrideMeta(pick.baseEv, pick.baseIce, pick.evEv);
    syncHevSwitch(pick.baseEv, pick.baseIce);
    mobileBar.update(result);

    /* Both chart legends name the two cars actually on screen — in `EV ชน EV`
       that is two model names, never a generic "รถน้ำมัน" swatch. */
    $$('[data-legend-a]').forEach((node) => {
      node.textContent = result.ev.name;
    });
    $$('[data-legend-b]').forEach((node) => {
      node.textContent = result.ice.name;
    });

    /* Tab 2 "สมมติฐานที่ใช้" is derived from the live result — the resale tiers,
       the active loan rates (0% campaigns included), the electricity rate and the
       showroom promos all move with the buyer's inputs. */
    const assumptions = $('#tco-assumptions');
    if (assumptions) assumptions.innerHTML = assumptionsInner(result);

    const chartSeries = [
      { name: result.ev.name, values: result.ev.cumulative, color: '#0F766E', className: 'series-ev', area: true },
      { name: result.ice.name, values: result.ice.cumulative, color: '#B45309', className: 'series-ice', area: false },
    ];
    const mini = $('#tco-chart-mini');
    if (mini) {
      renderLineChart(mini, {
        title: `จุดคุ้มทุน ${result.ev.name} เทียบ ${result.ice.name}`,
        xMax: result.years,
        height: 230,
        marker: chartMarker(result),
        series: chartSeries,
      });
    }

    const chart = $('#tco-chart');
    if (chart) {
      renderLineChart(chart, {
        title: `ต้นทุนสะสม ${result.ev.name} เทียบ ${result.ice.name} ${result.years} ปี`,
        xMax: result.years,
        marker: chartMarker(result),
        series: chartSeries,
      });
    }

    const caption = $('#tco-chart-caption');
    if (caption) {
      const winnerName = result.cheaper === 'ev' ? result.ev.name : result.ice.name;
      caption.textContent = result.breakEven
        ? `จุดตัดของเส้นคือเดือนที่จ่ายสะสมเท่ากัน (${result.breakEven.label}) — หลังจากนั้น ${winnerName} จ่ายน้อยกว่าและสะสมห่างขึ้นเรื่อย ๆ`
        : `ใน ${result.years} ปี เส้นยังไม่ตัดกัน — ผลลัพธ์ตอนนี้คือ ${winnerName} ถูกกว่า`;
    }

    const note = $('#tco-break-note');
    if (note) {
      if (result.breakEven) {
        note.textContent = `${result.ev.name} จ่ายสะสมเท่ากับ ${result.ice.name} ที่เดือนที่ ${formatNumber(result.breakEven.totalMonths, 1)} (ประมาณ ${result.breakEven.label})`;
      } else if (result.breakEvenReason === 'ev-cheaper-day-0') {
        note.textContent = `${result.ev.name} ถูกกว่าตั้งแต่วันออกรถ — ไม่ต้องรอจุดคุ้มทุน`;
      } else if (result.breakEvenReason === 'never') {
        note.textContent = `ในเงื่อนไขนี้ไม่มีจุดคุ้มทุน: ${result.ice.name} มีค่าใช้จ่ายต่อเดือนต่ำกว่าอยู่ตลอด`;
      } else {
        note.textContent = `ต้องใช้เวลาเกิน ${result.years} ปีกว่าจะจ่ายสะสมเท่ากัน — ${result.ice.name} ถูกกว่าในกรอบนี้`;
      }
    }

    syncLoanVisibility();

    const params = {
      km: pick.km,
      years: pick.years,
      life: pick.lifestyleKey,
      pay: pick.paymentMode === 'loan' ? 'loan' : '',
      dp: pick.paymentMode === 'loan' ? pick.downPaymentPct : '',
      lt: pick.paymentMode === 'loan' ? pick.loanYears : '',
      /* Loan rates are serialised so a 0% campaign link reproduces exactly;
         old links without `evr`/`icer` still fall back to the FINANCE defaults. */
      evr: pick.paymentMode === 'loan' ? pick.evRate : '',
      icer: pick.paymentMode === 'loan' ? pick.iceRate : '',
      fins: pick.freeEvIns1 ? '1' : '',
      fins2: pick.evEv && pick.freeEv2Ins1 ? '1' : '',
      fwall: pick.freeWallbox ? '1' : '',
      resale: pick.includeResale ? '' : '0',
      /* `?mode=ev2` + `?ev2=<slug>` carry the EV-vs-EV state. Links without them
         stay the default EV-vs-ICE calculator, so old shares keep working. */
      mode: pick.evEv ? 'ev2' : '',
      ev2: pick.evEv ? pick.ice.slug : '',
      trip: tripHost ? routeId : '',
      rt: tripHost && !state.roundTrip ? 'one' : '',
      tkm: tripHost && state.customKm > 0 ? state.customKm : '',
    };
    if (!isFixedPair) {
      params.ev = pick.ev.slug;
      params.ice = pick.evEv ? '' : pick.ice.slug;
    }
    OVERRIDE_KEYS.forEach((key) => {
      const value = pick.overrides[key];
      params[URL_KEY[key]] = value === undefined ? '' : value;
    });
    window.history.replaceState(null, '', pageUrl(params));
  }

  const mobileBar = initMobileVerdictBar();
  const rerender = debounce(render, 40);
  const bind = (el) => {
    if (!el) return;
    el.addEventListener('change', rerender);
    el.addEventListener('input', () => rerender());
  };
  /* A baht figure typed for the previous car must never silently price the new
     one: leaving the EV clears the EV-only fields, leaving the ICE clears the
     ICE-only fields. Cash discounts follow the same rule as price overrides. */
  const EV_ONLY = ['evPrice', 'evCashDiscount', 'evInsurance', 'evResale'];
  const ICE_ONLY = ['icePrice', 'iceCashDiscount', 'iceInsurance', 'iceResale'];
  if (evSelect) evSelect.addEventListener('change', () => clearOverrides(EV_ONLY));
  if (iceSelect) iceSelect.addEventListener('change', () => clearOverrides(ICE_ONLY));

  /* Mode switch: flip the form, keep the two cars distinct, re-render at once. */
  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.compareMode === 'ev-ev' ? 'ev-ev' : 'ev-ice';
      if (next === compareMode || isFixedPair) return;
      compareMode = next;
      syncCompareMode();
      lastPair = { ev: evSelect?.value || state.ev, ev2: ev2Select?.value || state.ev2 };
      render();
    });
  });

  if (ev2Select) {
    ev2Select.addEventListener('change', () => {
      clearOverrides(ICE_ONLY);
      ensureDistinctEv2('ev2');
      lastPair = { ev: evSelect?.value, ev2: ev2Select.value };
      render();
    });
  }

  if (evSelect) {
    evSelect.addEventListener('change', () => {
      if (isEvEvMode()) ensureDistinctEv2('ev');
      lastPair = { ev: evSelect.value, ev2: ev2Select?.value };
    });
  }

  /* A rate the buyer typed by hand is theirs: the mode switch must never restore
     the ICE default over it. */
  if (iceRateInput) {
    iceRateInput.addEventListener('input', () => {
      rateAutoSet = false;
    });
  }

  /* The HEV chip names the nearest hybrid to the EV's price and its click target
     is that hybrid's slug. `render()` is debounced 40 ms, so waiting for it made
     the chip read as one tick behind the select — this rewrites it in the same
     event tick as the `change` that moved the select. */
  if (evSelect) {
    evSelect.addEventListener('change', () => {
      const nextEv = findVehicle(DATA.evs, evSelect.value || state.ev);
      const nextIce = isFixedPair
        ? findVehicle(DATA.ices, document.body.dataset.iceSlug)
        : findVehicle(DATA.ices, iceSelect?.value || state.ice);
      if (nextEv && nextIce) syncHevSwitch(nextEv, nextIce);
    });
  }
  [
    evSelect,
    iceSelect,
    yearsGroup,
    lifestyleGroup,
    paymentGroup,
    loanYearsSelect,
    resaleToggle,
    freeEvInsInput,
    freeEv2InsInput,
    freeWallboxInput,
  ].forEach(bind);

  if (kmInput) {
    kmInput.addEventListener('input', () => {
      syncOutput(kmInput, kmOut);
      paintRange(kmInput);
      rerender();
    });
  }
  if (downInput) {
    downInput.addEventListener('input', () => {
      // render() rewrites the "15% (EV ฿89,985 · น้ำมัน ฿82,350)" preview.
      paintRange(downInput);
      rerender();
    });
  }
  if (paymentGroup) paymentGroup.addEventListener('change', syncLoanVisibility);

  /* Every numeric field recalculates on `input` (each keystroke: a typed `0`,
     `50000` or `6.5` moves the verdict without leaving the box) and on `change`
     (stepper arrows, paste, autofill). One debounced render serves both, and the
     override list is covered by `[data-override]` so nothing is bound twice. */
  const liveNumberFields = $$(
    '#ev-loan-rate, #ice-loan-rate, #ov-electricity, #ov-ev-discount, #ov-ice-discount, [data-override]',
  );
  liveNumberFields.forEach((input) => {
    input.addEventListener('input', () => rerender());
    input.addEventListener('change', () => rerender());
  });
  const resetBtn = $('[data-reset-overrides]');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      overrideInputs.forEach((input) => {
        input.value = '';
      });
      render();
      if (advanced) advanced.open = true;
    });
  }

  if (hevBtn && hevBtn.tagName === 'BUTTON') {
    hevBtn.addEventListener('click', () => {
      const target = hevBtn.dataset.hevTarget;
      if (!target || !iceSelect) return;
      iceSelect.value = target;
      render();
      const picked = findVehicle(DATA.ices, target);
      if (picked) toast(`สลับไปเทียบ ${picked.name} แล้ว`);
    });
  }
  if (tripHost) {
    tripHost.addEventListener('click', (event) => {
      const btn = event.target instanceof Element ? event.target.closest('[data-route-btn]') : null;
      if (!btn) return;
      const next = btn.dataset.routeBtn;
      if (!next || next === routeId || !isKnownTrip(next)) return;
      routeId = next;
      // Picking a preset clears a typed distance, so the pill the buyer just
      // pressed is the distance they actually see.
      state.customKm = 0;
      render();
    });
    tripHost.addEventListener('change', (event) => {
      const mode = event.target instanceof Element ? event.target.closest('[data-trip-mode]') : null;
      if (!mode) return;
      state.roundTrip = mode.value !== 'one';
      render();
    });
    tripHost.addEventListener('input', (event) => {
      const field = event.target instanceof Element ? event.target.closest('[data-trip-km]') : null;
      if (!field) return;
      state.customKm = numeric(field.value, ROAD_TRIP_CUSTOM_MIN, ROAD_TRIP_CUSTOM_MAX) ?? 0;
      rerender();
    });
  }

  syncCompareMode();
  wireGlobalActions(render, () => (lastResult ? lineSummary(lastResult, window.location.href) : ''));
  initShareCard(() => lastResult);
  render();

  window.__evSolarThai = {
    ...(window.__evSolarThai || {}),
    renderTco: render,
    renderShareCard: renderShareCardCanvas,
  };
}

/* ------------------------------------------------------------------ */
/* 1-click share card — 1080 × 1350 PNG, pure Canvas 2D               */
/* ------------------------------------------------------------------ */

/**
 * The card is drawn entirely with Canvas 2D vector and text primitives: no
 * external image is ever loaded, so the canvas is never tainted and
 * `toBlob('image/png')` always works — including offline.
 */
const SHARE_CARD = Object.freeze({ width: 1080, height: 1350, pad: 64 });

const CARD_INK = '#111827';
const CARD_MUTED = '#4B5563';
const CARD_PAPER = '#F8FAF9';
const CARD_HAIR = '#E2E8F0';
const CARD_WHITE = '#FFFFFF';
const CARD_TEAL = '#0F766E';
const CARD_TEAL_SOFT = '#DCF2EE';
const CARD_AMBER = '#B45309';
const CARD_AMBER_SOFT = '#FBEBD6';
const CARD_FONT = '"IBM Plex Sans Thai", "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';

const cardFont = (weight, size) => `${weight} ${size}px ${CARD_FONT}`;

function cardRoundRect(ctx, x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function cardFill(ctx, x, y, w, h, radius, fill, stroke = CARD_HAIR, lineWidth = 2) {
  cardRoundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function cardText(ctx, text, x, y, { font = cardFont(400, 24), color = CARD_INK, align = 'left' } = {}) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(text ?? ''), x, y);
}

/**
 * Character-level wrapping. Thai has no word spaces, so a word-based wrapper
 * renders one endless line; measuring per glyph also keeps a Latin model name
 * (`MG4 Electric`) from splitting mid-word.
 */
function cardWrap(ctx, text, maxWidth, maxLines = 2) {
  const lines = [];
  let line = '';
  for (const char of Array.from(String(text ?? ''))) {
    const next = `${line}${char}`;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line.trimEnd());
      line = char === ' ' ? '' : char;
      if (lines.length >= maxLines) break;
    } else {
      line = next;
    }
  }
  if (lines.length < maxLines && line.trim()) lines.push(line.trimEnd());
  return lines;
}

/** Rounded label; returns the width so callers can lay out side by side. */
function cardPill(ctx, text, x, y, { font = cardFont(600, 20), bg = CARD_TEAL_SOFT, color = CARD_TEAL, padX = 18, height = 38 } = {}) {
  ctx.font = font;
  const width = Math.ceil(ctx.measureText(String(text)).width) + padX * 2;
  cardFill(ctx, x, y, width, height, height / 2, bg, null);
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(text ?? ''), x + width / 2, y + height / 2 + 7);
  return width;
}

/** The cumulative-cost mini chart, drawn on the card itself. */
function cardChart(ctx, result, box) {
  const { x, y, w, h } = box;
  cardFill(ctx, x, y, w, h, 24, CARD_WHITE);
  cardText(ctx, 'ต้นทุนสะสมก่อนหักมูลค่าขายต่อ', x + 32, y + 42, {
    font: cardFont(600, 21),
    color: CARD_INK,
  });

  const plot = { x: x + 104, y: y + 64, w: w - 148, h: h - 104 };
  const years = Math.max(1, Number(result.years) || 10);
  const values = [...(result.ev?.cumulative || []), ...(result.ice?.cumulative || [])];
  const max = Math.max(1, ...values) * 1.06;
  const px = (year) => plot.x + (year / years) * plot.w;
  const py = (value) => plot.y + plot.h - (Math.max(0, value) / max) * plot.h;

  ctx.strokeStyle = CARD_HAIR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(plot.x, plot.y + plot.h);
  ctx.lineTo(plot.x + plot.w, plot.y + plot.h);
  ctx.stroke();

  const series = [
    { values: result.ev?.cumulative || [], color: CARD_TEAL },
    { values: result.ice?.cumulative || [], color: CARD_AMBER },
  ];
  series.forEach(({ values: points, color }) => {
    if (!points.length) return;
    ctx.beginPath();
    points.forEach((value, index) => {
      const X = px(index);
      const Y = py(value);
      if (index === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  });

  if (result.breakEven) {
    const bx = px(Number(result.breakEven.totalMonths) / 12);
    ctx.beginPath();
    ctx.arc(bx, py(0), 7, 0, Math.PI * 2);
    ctx.fillStyle = CARD_INK;
    ctx.globalAlpha = 0.75;
    ctx.fill();
    ctx.globalAlpha = 1;
    const label = `คุ้มทุน ${result.breakEven.label}`;
    ctx.font = cardFont(600, 17);
    const width = Math.ceil(ctx.measureText(label).width) + 22;
    const left = Math.min(Math.max(bx - width / 2, plot.x + 2), plot.x + plot.w - width - 2);
    cardFill(ctx, left, plot.y + 4, width, 30, 15, CARD_WHITE, CARD_HAIR, 1.5);
    cardText(ctx, label, left + width / 2, plot.y + 25, {
      font: cardFont(600, 17),
      color: CARD_INK,
      align: 'center',
    });
  }

  cardText(ctx, '0 ปี', plot.x, plot.y + plot.h + 28, {
    font: cardFont(500, 17),
    color: CARD_MUTED,
  });
  cardText(ctx, `${formatNumber(years)} ปี`, plot.x + plot.w, plot.y + plot.h + 28, {
    font: cardFont(500, 17),
    color: CARD_MUTED,
    align: 'right',
  });

  /* Legend inside the card: two short names, teal = first car, amber = second. */
  const legend = [
    { name: result.ev?.name || 'EV', color: CARD_TEAL },
    { name: result.ice?.name || 'รถน้ำมัน', color: CARD_AMBER },
  ];
  let legendRight = x + w - 32;
  [...legend].reverse().forEach(({ name, color }) => {
    ctx.font = cardFont(500, 17);
    const textWidth = Math.ceil(ctx.measureText(name).width);
    cardText(ctx, name, legendRight, y + 42, {
      font: cardFont(500, 17),
      color: CARD_MUTED,
      align: 'right',
    });
    legendRight -= textWidth + 12;
    cardRoundRect(ctx, legendRight - 14, y + 30, 14, 14, 7);
    ctx.fillStyle = color;
    ctx.fill();
    legendRight -= 26;
  });
}

/** One of the two comparison cards: teal for car 1, amber for car 2. */
function cardCarPanel(ctx, car, box, accent) {
  const { x, y, w, h } = box;
  const soft = accent === CARD_AMBER ? CARD_AMBER_SOFT : CARD_TEAL_SOFT;
  cardFill(ctx, x, y, w, h, 24, CARD_WHITE);

  ctx.fillStyle = accent;
  cardRoundRect(ctx, x + 28, y + 22, 58, 6, 3);
  ctx.fill();

  cardPill(ctx, car.tag, x + 28, y + 40, {
    font: cardFont(600, 18),
    bg: soft,
    color: accent,
    padX: 14,
    height: 32,
  });

  ctx.font = cardFont(700, 25);
  const nameLines = cardWrap(ctx, car.name, w - 56, 1);
  cardText(ctx, nameLines[0] || car.name, x + 28, y + 104, {
    font: cardFont(700, 25),
    color: CARD_INK,
  });

  car.rows.forEach((row, index) => {
    const rowY = y + 144 + index * 40;
    cardText(ctx, row.label, x + 28, rowY, { font: cardFont(400, 17), color: CARD_MUTED });
    cardText(ctx, row.value, x + w - 28, rowY, {
      font: cardFont(600, 20),
      color: CARD_INK,
      align: 'right',
    });
  });

  const boxY = y + h - 122;
  cardFill(ctx, x + 20, boxY, w - 40, 100, 18, soft, null);
  cardText(ctx, car.totalLabel, x + 40, boxY + 30, { font: cardFont(500, 17), color: accent });
  cardText(ctx, car.total, x + 40, boxY + 72, { font: cardFont(700, 33), color: CARD_INK });
}

/**
 * Render the share card and hand back the canvas.
 *
 * The webfont wait is bounded (1.2 s): a slow Google Fonts request must never
 * block the download, and the font stack in `CARD_FONT` still renders Thai.
 */
async function renderShareCardCanvas(result) {
  if (!result) throw new Error('share card needs a result');
  if (document.fonts && document.fonts.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => window.setTimeout(resolve, 1200)),
      ]);
    } catch {
      /* fall back to the next font in the stack */
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = SHARE_CARD.width;
  canvas.height = SHARE_CARD.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');

  const W = SHARE_CARD.width;
  const PAD = SHARE_CARD.pad;
  const inner = W - PAD * 2;
  const labels = carLabels(result);
  const verdict = verdictFor(result);
  const years = Math.max(1, Number(result.years) || 10);
  const annualKm = Math.max(0, Number(result.annualKm) || 0);
  const modeLabel = result.paymentMode === 'loan' ? `ผ่อน ${formatNumber(result.finance?.loanYears ?? 5, 0)} ปี` : 'ซื้อสด';
  const lifestyle = result.lifestyle?.shortLabel || '';
  const includedResale = result.resale?.included !== false;
  const toneColor = verdict.tone === 'ice' ? CARD_AMBER : verdict.tone === 'tie' ? CARD_MUTED : CARD_TEAL;
  const toneSoft = verdict.tone === 'ice' ? CARD_AMBER_SOFT : verdict.tone === 'tie' ? '#EEF2F6' : CARD_TEAL_SOFT;

  ctx.fillStyle = CARD_PAPER;
  ctx.fillRect(0, 0, W, SHARE_CARD.height);
  ctx.fillStyle = CARD_TEAL;
  ctx.fillRect(0, 0, W, 12);

  /* ---- header: brand + scenario ---- */
  cardText(ctx, 'EVSolarThai', PAD, 92, { font: cardFont(700, 34), color: CARD_TEAL });
  cardText(ctx, 'evsolarthai.com', PAD, 122, { font: cardFont(400, 20), color: CARD_MUTED });
  const scenario = `${formatNumber(years)} ปี · ${formatNumber(annualKm)} กม./ปี · ${modeLabel}${lifestyle ? ` · ${lifestyle}` : ''}`;
  ctx.font = cardFont(500, 18);
  const scenarioText = cardWrap(ctx, scenario, 560, 1)[0] || scenario;
  const scenarioWidth = Math.ceil(ctx.measureText(scenarioText).width) + 36;
  cardPill(ctx, scenarioText, W - PAD - scenarioWidth, 62, {
    font: cardFont(500, 18),
    bg: CARD_WHITE,
    color: CARD_MUTED,
    padX: 18,
    height: 40,
  });

  /* ---- verdict hero ---- */
  cardFill(ctx, PAD, 160, inner, 302, 28, CARD_WHITE);
  ctx.fillStyle = toneColor;
  cardRoundRect(ctx, PAD + 28, 184, 6, 44, 3);
  ctx.fill();
  cardPill(ctx, verdict.label, PAD + 48, 186, {
    font: cardFont(600, 21),
    bg: toneSoft,
    color: toneColor,
    height: 40,
  });

  const titleLines = cardWrap(ctx, verdict.title, inner - 96, 1);
  cardText(ctx, titleLines[0] || verdict.title, PAD + 32, 300, {
    font: cardFont(700, 43),
    color: CARD_INK,
  });

  const gap = Math.abs(Math.round(Number(result.difference) || 0));
  const winnerName = result.cheaper === 'ev' ? result.ev?.name : result.ice?.name;
  const payback = result.breakEven
    ? ` · คุ้มทุน ${result.breakEven.label}`
    : result.breakEvenReason === 'ev-cheaper-day-0'
      ? ' · ถูกกว่าตั้งแต่วันแรก'
      : '';
  const headline =
    result.cheaper === 'tie'
      ? `ต่างกันเพียง ${THB(gap)} ใน ${formatNumber(years)} ปี — สูสีจนต้องลองขับ`
      : `${winnerName || 'คันแรก'} ประหยัดกว่า ${THB(gap)} ใน ${formatNumber(years)} ปี${payback}`;
  cardWrap(ctx, headline, inner - 96, 2).forEach((line, index) => {
    cardText(ctx, line, PAD + 32, 348 + index * 36, { font: cardFont(500, 24), color: CARD_MUTED });
  });

  /* ---- two comparison panels ---- */
  const panelW = (inner - 32) / 2;
  const panelTop = 484;
  const panelH = 470;
  const carPanel = (car, index, accent) => ({
    tag: labels.evEv ? `EV ${index}` : index === 1 ? 'EV' : car.fuelType || 'ICE',
    name: car.name,
    rows: [
      { label: 'ราคาสุทธิ', value: THB(car.price) },
      { label: 'รายจ่าย/เดือน', value: THB(car.monthlyTotal) },
      { label: labels.evEv ? 'ค่าไฟ/ปี' : index === 1 ? 'ค่าไฟ/ปี' : 'ค่าน้ำมัน/ปี', value: THB(car.energyPerYear) },
      { label: 'ประกัน/ปี', value: THB(car.insurancePerYear) },
      {
        label: includedResale ? `ขายต่อปีที่ ${formatNumber(years)}` : 'ไม่หักมูลค่าขายต่อ',
        value: includedResale ? THB(car.resaleValue) : '—',
      },
      car.efficiencyKwhPer100km !== undefined
        ? { label: 'วิ่งจริง · DC 20→80%', value: `${formatNumber(car.realWorldRangeKm)} กม. · ${formatNumber(car.dc20to80Min)} น.` }
        : { label: 'อัตราสิ้นเปลือง', value: `${formatNumber(car.kmPerL, 1)} กม./ลิตร` },
    ],
    totalLabel: includedResale ? `ต้นทุนสุทธิรวม ${formatNumber(years)} ปี` : `ต้นทุนจ่ายรวม ${formatNumber(years)} ปี`,
    total: THB(car.netCost),
    accent,
  });

  cardCarPanel(ctx, carPanel(result.ev || {}, 1, CARD_TEAL), { x: PAD, y: panelTop, w: panelW, h: panelH }, CARD_TEAL);
  cardCarPanel(
    ctx,
    carPanel(result.ice || {}, 2, CARD_AMBER),
    { x: PAD + panelW + 32, y: panelTop, w: panelW, h: panelH },
    CARD_AMBER,
  );

  /* ---- cumulative-cost chart ---- */
  cardChart(ctx, result, { x: PAD, y: 974, w: inner, h: 196 });

  /* ---- assumptions + footer ---- */
  const rates = `ค่าไฟ ${formatNumber(result.electricityRate?.effective, 2)} บาท/หน่วย`;
  const resaleTiers = `ขายต่อปีที่ 5: ${formatNumber(result.resale?.evPctAt5Yr, 0)}% · ${formatNumber(result.resale?.icePctAt5Yr, 0)}%`;
  const promoNames = [];
  if (result.promos?.freeEvIns1) promoNames.push(labels.evEv ? 'ฟรีประกันปีแรก (คันที่ 1)' : 'ฟรีประกันชั้น 1 ปีแรก');
  if (result.promos?.freeEv2Ins1) promoNames.push('ฟรีประกันปีแรก (คันที่ 2)');
  if (result.promos?.freeWallbox) promoNames.push('ฟรี Wallbox + ติดตั้ง');
  const assumptions = [
    `${rates} · ${resaleTiers}${promoNames.length ? ` · ${promoNames.join(' + ')}` : ''} · ดอกเบี้ย ${formatNumber(result.finance?.evInterestRate, 2)}%${result.paymentMode === 'loan' ? ' (ผ่อน)' : ' (ถ้าผ่อน)'}`,
    `${formatNumber(annualKm)} กม./ปี · ${formatNumber(years)} ปี · ภาษีรถและค่าบำรุงรักษารวมแล้ว · ตัวเลขเป็นค่าประมาณเพื่อการเปรียบเทียบ`,
  ];
  assumptions.forEach((line, index) => {
    cardWrap(ctx, line, inner, 1).forEach((wrapped) => {
      cardText(ctx, wrapped, PAD, 1218 + index * 30, { font: cardFont(400, 17), color: CARD_MUTED });
    });
  });

  ctx.strokeStyle = CARD_HAIR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, 1290);
  ctx.lineTo(W - PAD, 1290);
  ctx.stroke();
  cardText(ctx, 'คำนวณฟรีไม่มีโฆษณาที่ evsolarthai.com', PAD, 1322, {
    font: cardFont(600, 18),
    color: CARD_TEAL,
  });
  cardText(ctx, 'ข้อมูลตลาดไทย 2026-12', W - PAD, 1322, {
    font: cardFont(400, 18),
    color: CARD_MUTED,
    align: 'right',
  });

  return canvas;
}

function downloadShareCardBlob(blob, filename) {
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Click handler: render, download, and report the result on the button itself
 * (`data-last-card-status`, `data-last-card-size`) so an automated QA pass can
 * confirm a real PNG was produced without interfering with the download.
 */
async function saveShareCard(result, btn) {
  if (!result || !btn) return;
  const original = btn.dataset.label || btn.textContent;
  btn.dataset.label = original;
  btn.disabled = true;
  const filename = `evsolarthai-${result.ev?.slug || 'car-1'}-vs-${result.ice?.slug || 'car-2'}.png`;
  try {
    const canvas = await renderShareCardCanvas(result);
    let blob = null;
    if (typeof canvas.toBlob === 'function') {
      blob = await new Promise((resolve) => {
        canvas.toBlob((value) => resolve(value), 'image/png');
      });
    }
    if (blob) {
      downloadShareCardBlob(blob, filename);
    } else {
      /* Older WebKit without a working `toBlob` still downloads the data URL. */
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    btn.dataset.lastCardStatus = 'ok';
    btn.dataset.lastCardSize = `${SHARE_CARD.width}x${SHARE_CARD.height}`;
    btn.textContent = 'บันทึกภาพแล้ว ✓';
    toast('บันทึกภาพสรุปเป็น PNG แล้ว');
    window.setTimeout(() => {
      btn.textContent = original;
      btn.disabled = false;
    }, 2400);
  } catch (error) {
    btn.dataset.lastCardStatus = 'error';
    btn.textContent = 'บันทึกไม่สำเร็จ';
    toast('สร้างภาพไม่สำเร็จ — ลองอีกครั้ง');
    window.setTimeout(() => {
      btn.textContent = original;
      btn.disabled = false;
    }, 2400);
  }
}

function initShareCard(getResult) {
  $$('[data-save-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const result = typeof getResult === 'function' ? getResult() : null;
      if (!result) {
        toast('ยังไม่มีผลคำนวณให้บันทึก');
        return;
      }
      saveShareCard(result, btn);
      btn.blur();
    });
  });
}

/* ------------------------------------------------------------------ */
/* Charging cost calculator                                           */
/* ------------------------------------------------------------------ */

function initCharging() {
  const evSelect = $('#charge-ev');
  const kmInput = $('#charge-km');
  const kmOut = $('#charge-km-out');
  const touInput = $('#tou-cost');
  if (!evSelect || !DATA?.evs?.length) return;

  const state = applyUrlState();
  const initialEv = findVehicle(DATA.evs, state.ev || document.body.dataset.defaultEv || 'byd-dolphin');
  if (initialEv) evSelect.value = initialEv.slug;
  if (kmInput) {
    kmInput.value = String(Number(state.km) > 0 ? Number(state.km) : 1200);
    syncOutput(kmInput, kmOut);
    paintRange(kmInput);
  }
  if (touInput) touInput.value = String(Number(state.tou) >= 0 ? Number(state.tou) : DEFAULTS.touUpgradeCost);

  function render() {
    const ev = findVehicle(DATA.evs, evSelect.value) || DATA.evs[0];
    const km = Number(kmInput?.value || 1200);
    const tou = Number(touInput?.value || DEFAULTS.touUpgradeCost);
    const r = calcChargingCost({
      batteryKwh: ev.batteryKwh,
      efficiencyKwhPer100km: ev.efficiencyKwhPer100km,
      monthlyKm: km,
      touUpgradeCost: tou,
    });
    renderChargingResults(r, ev);
    window.history.replaceState(null, '', pageUrl({ ev: ev.slug, km, tou }));
  }

  const rerender = debounce(render, 40);
  evSelect.addEventListener('change', rerender);
  if (kmInput) {
    kmInput.addEventListener('input', () => {
      syncOutput(kmInput, kmOut);
      paintRange(kmInput);
      rerender();
    });
  }
  if (touInput) touInput.addEventListener('change', rerender);
  wireGlobalActions(render);
  render();
}

function renderChargingResults(r, ev) {
  const kpiHost = $('#charge-kpis');
  if (kpiHost) {
    kpiHost.innerHTML = [
      { label: 'ค่าไฟต่อเดือน (ชาร์จผสม)', value: THB(r.mixCost.monthly), note: `${formatNumber(r.kwhPerMonth)} kWh/เดือน`, tone: 'ev' },
      { label: 'ต่อกิโลเมตร', value: BAHT(formatNumber(r.mixCost.perKm, 2)), note: 'เฉลี่ยจาก mix การชาร์จ', tone: '' },
      { label: 'ชาร์จเต็ม 0–100%', value: THB(r.options[0].fullChargeCost), note: `TOU Off-Peak · ${formatNumber(r.batteryKwh, 1)} kWh`, tone: 'ev' },
      { label: 'ค่าไฟต่อปี', value: THB(r.mixCost.yearly), note: `วิ่ง ${formatNumber(r.monthlyKm)} กม./เดือน`, tone: '' },
      {
        label: 'TOU คุ้มค่าไหม',
        value: r.tou.paybackMonths === null ? 'ไม่คุ้ม' : `คืนทุน ${r.tou.paybackLabel}`,
        note: r.tou.paybackMonths === null ? 'ค่าไฟช่วง off-peak ไม่ถูกกว่าพอ' : `จากค่าติดตั้งมิเตอร์ ${THB(r.tou.upgradeCost)}`,
        tone: r.tou.paybackMonths === null ? 'ice' : 'ev',
      },
    ]
      .map(
        (c) => `<div class="kpi">
          <span class="kpi-label">${esc(c.label)}</span>
          <span class="kpi-value ${c.tone}">${esc(c.value)}</span>
          <span class="kpi-note">${esc(c.note)}</span>
        </div>`,
      )
      .join('');
  }

  const cards = $('#charge-options');
  if (cards) {
    const maxMonthly = Math.max(...r.options.map((o) => o.monthlyCost), 1);
    cards.innerHTML = r.options
      .map((o) => {
        const width = Math.max(6, Math.round((o.monthlyCost / maxMonthly) * 100));
        const best = o.key === r.cheapest;
        return `<article class="card compact">
          <div class="card-head">
            <div>
              <h3 class="card-title">${esc(o.label)}</h3>
              <p class="card-sub">${esc(o.detail)} · ${BAHT(formatNumber(o.bahtPerKwh, 2))}/kWh</p>
            </div>
            ${best ? '<span class="pill ev">ถูกที่สุด</span>' : ''}
          </div>
          <dl class="stat-row">
            <div class="stat"><dt>ชาร์จเต็ม</dt><dd>${THB(o.fullChargeCost)}</dd></div>
            <div class="stat"><dt>20–80%</dt><dd>${THB(o.partialChargeCost)}</dd></div>
            <div class="stat"><dt>ต่อเดือน</dt><dd>${THB(o.monthlyCost)}</dd></div>
          </dl>
          <div class="meter"><span class="${best ? 'is-best' : ''}" style="width:${width}%"></span></div>
          <p class="panel-note">${esc(o.note)} · ${BAHT(formatNumber(o.costPerKm, 2))}/กม.</p>
        </article>`;
      })
      .join('');
  }

  const table = $('#charge-table');
  if (table) {
    table.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <caption>${esc(ev.name)} · ${formatNumber(r.batteryKwh, 1)} kWh · ${formatNumber(r.efficiencyKwhPer100km, 1)} kWh/100 กม. · ใช้จริงประมาณ ${formatNumber(r.realWorldRangeKm)} กม.</caption>
          <thead><tr><th scope="col">ช่องทางชาร์จ</th><th scope="col">฿/kWh</th><th scope="col">เต็ม 0–100%</th><th scope="col">20–80%</th><th scope="col">ต่อเดือน</th><th scope="col">฿/กม.</th></tr></thead>
          <tbody>
            ${r.options
              .map(
                (o) => `<tr>
                  <th scope="row" class="row-label">${esc(o.label)}</th>
                  <td>${formatNumber(o.bahtPerKwh, 2)}</td>
                  <td>${BAHT(o.fullChargeCost)}</td>
                  <td>${BAHT(o.partialChargeCost)}</td>
                  <td>${BAHT(o.monthlyCost)}</td>
                  <td>${formatNumber(o.costPerKm, 2)}</td>
                </tr>`,
              )
              .join('')}
            <tr class="highlight">
              <th scope="row" class="row-label">mix ที่คุณใช้จริง</th>
              <td>${formatNumber(r.mixCost.blendedBahtPerKwh, 2)}</td>
              <td>—</td>
              <td>—</td>
              <td>${BAHT(r.mixCost.monthly)}</td>
              <td>${formatNumber(r.mixCost.perKm, 2)}</td>
            </tr>
          </tbody>
        </table>
      </div>`;
  }

  const touBox = $('#charge-tou');
  if (touBox) {
    const monthly = r.tou.monthlySaving;
    touBox.innerHTML = monthly > 0
      ? `<p class="verdict-kicker">วิเคราะห์มิเตอร์ TOU</p>
         <h3>เปลี่ยนมิเตอร์ TOU คืนทุนใน ${esc(r.tou.paybackLabel)}</h3>
         <p class="small muted">ประหยัดค่าไฟเดือนละ ${THB(monthly)} (ปีละ ${THB(r.tou.annualSaving)}) หลังหักค่าติดตั้งมิเตอร์ ${THB(r.tou.upgradeCost)} แล้ว ใน 5 ปียังประหยัดสุทธิ ${THB(Math.max(0, r.tou.fiveYearSaving))}</p>`
      : `<p class="verdict-kicker">วิเคราะห์มิเตอร์ TOU</p>
         <h3>กรณีนี้ยังไม่คุ้มเปลี่ยนมิเตอร์ TOU</h3>
         <p class="small muted">ส่วนต่างค่าไฟ off-peak กับมิเตอร์ปกติไม่มากพอจะชดเชยค่าติดตั้ง — ใช้มิเตอร์เดิมแล้วชาร์จกลางคืนได้เลย</p>`;
  }
}

/* ------------------------------------------------------------------ */
/* Solar ROI calculator                                               */
/* ------------------------------------------------------------------ */

function initSolar() {
  const billInput = $('#solar-bill');
  const sizeGroup = $('[data-solar-size]');
  const dayInput = $('#solar-day-share');
  const dayOut = $('#solar-day-share-out');
  const evInput = $('#solar-ev-kwh');
  const evOut = $('#solar-ev-kwh-out');
  const installInput = $('#solar-install');
  if (!billInput) return;

  const state = applyUrlState();
  const sizeFromUrl = [3, 5, 10].includes(Number(state.size)) ? Number(state.size) : DEFAULTS.systemSizeKw;
  let manualInstall = state.install !== undefined && Number(state.install) > 0;
  billInput.value = String(Number(state.bill) > 0 ? Number(state.bill) : DEFAULTS.monthlyBill);
  if (dayInput) {
    const share = Number(state.day);
    dayInput.value = String(Number.isFinite(share) && share >= 0 ? share : 35);
    syncOutput(dayInput, dayOut);
    paintRange(dayInput);
  }
  if (evInput) {
    const evKwh = Number(state.evkwh);
    evInput.value = String(Number.isFinite(evKwh) && evKwh >= 0 ? evKwh : DEFAULTS.evKwhPerDay);
    syncOutput(evInput, evOut);
    paintRange(evInput);
  }
  if (sizeGroup) {
    const radio = $(`input[value="${sizeFromUrl}"]`, sizeGroup);
    if (radio) radio.checked = true;
  }

  function currentSize() {
    return Number(sizeGroup?.querySelector('input:checked')?.value || sizeFromUrl);
  }

  function defaultInstall(size) {
    return { 3: 149000, 5: 229000, 10: 399000 }[size] ?? size * 36000;
  }

  if (installInput) {
    installInput.value = String(manualInstall ? Number(state.install) : defaultInstall(currentSize()));
    installInput.addEventListener('input', () => {
      manualInstall = true;
    });
  }
  if (sizeGroup) {
    sizeGroup.addEventListener('change', () => {
      if (installInput && !manualInstall) installInput.value = String(defaultInstall(currentSize()));
      render();
    });
  }

  function render() {
    const size = currentSize();
    const bill = Number(billInput.value || DEFAULTS.monthlyBill);
    const day = Number(dayInput?.value || 35) / 100;
    const evKwh = Number(evInput?.value || 0);
    const install = Number(installInput?.value || defaultInstall(size));
    const r = calcSolarRoi({
      monthlyBill: bill,
      daytimeUsageShare: day,
      systemSizeKw: size,
      evKwhPerDay: evKwh,
      installCost: install,
    });
    renderSolarResults(r);
    window.history.replaceState(null, '', pageUrl({ bill, size, day: Math.round(day * 100), evkwh: evKwh, install: manualInstall ? install : '' }));
  }

  const rerender = debounce(render, 40);
  billInput.addEventListener('input', rerender);
  if (dayInput) {
    dayInput.addEventListener('input', () => {
      syncOutput(dayInput, dayOut);
      paintRange(dayInput);
      rerender();
    });
  }
  if (evInput) {
    evInput.addEventListener('input', () => {
      syncOutput(evInput, evOut);
      paintRange(evInput);
      rerender();
    });
  }
  if (installInput) installInput.addEventListener('change', rerender);
  wireGlobalActions(render);
  render();
}

function renderSolarResults(r) {
  const kpi = $('#solar-kpis');
  if (kpi) {
    kpi.innerHTML = [
      { label: 'ประหยัดต่อเดือน', value: THB(r.monthlySaving), note: `คิดเป็น ${pct(r.savingPercentOfBill)} ของบิล`, tone: 'ev' },
      { label: 'ประหยัดต่อปี', value: THB(r.annualSaving), note: `${formatNumber(r.selfConsumedKwh)} kWh/เดือนที่ใช้เอง`, tone: '' },
      { label: 'คืนทุน', value: r.payback ? r.payback.label : 'เกิน 25 ปี', note: `ลงทุน ${THB(r.installCost)}`, tone: 'ev' },
      { label: 'กำไรสุทธิ 25 ปี', value: THB(r.netProfit25), note: `ROI ${pct(r.roiPercent25, 1)}`, tone: r.netProfit25 > 0 ? 'ev' : 'ice' },
      { label: 'ลดคาร์บอน', value: `${formatNumber(r.co2AvoidedKgPerYear)} กก.`, note: 'CO₂ ที่ลดได้ต่อปี', tone: '' },
    ]
      .map(
        (c) => `<div class="kpi">
          <span class="kpi-label">${esc(c.label)}</span>
          <span class="kpi-value ${c.tone}">${esc(c.value)}</span>
          <span class="kpi-note">${esc(c.note)}</span>
        </div>`,
      )
      .join('');
  }

  const chart = $('#solar-chart');
  if (chart) {
    const marker = r.payback
      ? { x: r.paybackYears, y: 0, label: `คืนทุน ${r.paybackLabel}` }
      : null;
    const values = r.cashflow.map((p) => p.cumulative);
    renderLineChart(chart, {
      title: 'กระแสเงินสดสะสมจากโซลาร์ 25 ปี',
      xMax: r.cashflow.length - 1,
      marker,
      series: [{ name: 'กำไรสะสม', values, color: '#4B5563', className: 'series-solar', area: false }],
    });
  }

  const caption = $('#solar-chart-caption');
  if (caption) {
    caption.textContent = r.payback
      ? `เส้นตัดแกน 0 คือจุดคืนทุน (${r.paybackLabel}) — หลังจากนั้นคือกำไรสะสม โดยหักค่าเสื่อมแผง 0.5%/ปี และค่าบำรุงรักษาแล้ว`
      : 'ยังคืนทุนภายใน 25 ปี — ลดขนาดระบบหรือเพิ่มปริมาณการใช้ไฟช่วงกลางวัน';
  }

  const table = $('#solar-table');
  if (table) {
    const picks = [1, 3, 5, 10, 15, 20, 25].filter((y) => y < r.cashflow.length);
    table.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <caption>กระแสเงินสะสม (หักค่าติดตั้งและค่าบำรุงรักษาแล้ว)</caption>
          <thead><tr><th scope="col">ปีที่</th><th scope="col">ประหยัด/ปี</th><th scope="col">กำไรสะสม</th></tr></thead>
          <tbody>
            ${picks
              .map((y) => {
                const p = r.cashflow[y];
                return `<tr><th scope="row" class="row-label">ปี ${y}</th><td>${BAHT(p.saving)}</td><td class="${p.cumulative >= 0 ? 'win' : ''}">${BAHT(p.cumulative)}</td></tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`;
  }
}

/* ------------------------------------------------------------------ */
/* DC charging network comparator                                     */
/* ------------------------------------------------------------------ */

function initDcCharge() {
  const evSelect = $('#dc-ev');
  if (!evSelect || !DATA?.evs?.length) return;
  const batteryInput = $('#dc-battery');
  const kwInput = $('#dc-kw');
  const startInput = $('#dc-start');
  const startOut = $('#dc-start-out');
  const targetInput = $('#dc-target');
  const targetOut = $('#dc-target-out');
  const periodGroup = $('[data-dc-period]');
  const state = applyUrlState();

  const initialEv = findVehicle(DATA.evs, state.ev || document.body.dataset.defaultEv || 'byd-dolphin');
  if (initialEv) evSelect.value = initialEv.slug;
  if (batteryInput && Number(state.bat) > 0) batteryInput.value = String(Number(state.bat));
  if (kwInput && Number(state.kw) > 0) kwInput.value = String(Number(state.kw));
  if (startInput) {
    startInput.value = String(numeric(state.from, 0, 100) ?? 20);
    syncOutput(startInput, startOut);
    paintRange(startInput);
  }
  if (targetInput) {
    targetInput.value = String(numeric(state.to, 0, 100) ?? 80);
    syncOutput(targetInput, targetOut);
    paintRange(targetInput);
  }
  if (periodGroup) {
    const radio = $(`input[value="${state.period === 'offpeak' ? 'offpeak' : 'peak'}"]`, periodGroup);
    if (radio) radio.checked = true;
  }

  function currentPeriod() {
    return periodGroup?.querySelector('input:checked')?.value === 'offpeak' ? 'offpeak' : 'peak';
  }

  function render() {
    const ev = findVehicle(DATA.evs, evSelect.value) || DATA.evs[0];
    const customBattery = numeric(batteryInput?.value, 5, 250);
    const customKw = numeric(kwInput?.value, 5, 500);
    const start = numeric(startInput?.value, 0, 100) ?? 20;
    const target = numeric(targetInput?.value, 0, 100) ?? 80;
    const period = currentPeriod();
    const inputs = {
      batteryKwh: customBattery ?? ev.batteryKwh,
      dcChargingKw: customKw ?? ev.dcChargingKw,
      efficiencyKwhPer100km: ev.efficiencyKwhPer100km,
      startSoc: start,
      targetSoc: target,
    };
    const result = calculateDcNetworks({ ...inputs, period });
    const alternate = calculateDcNetworks({
      ...inputs,
      period: period === 'peak' ? 'offpeak' : 'peak',
    });

    const verdictHost = $('#dc-verdict');
    if (verdictHost) {
      verdictHost.className = 'verdict ev';
      verdictHost.innerHTML = dcVerdictInner(result);
    }
    const kpiHost = $('#dc-kpis');
    if (kpiHost) kpiHost.innerHTML = dcKpis(result);
    const tableHost = $('#dc-table');
    if (tableHost) tableHost.innerHTML = dcTable(result);
    const whyHost = $('#dc-why');
    if (whyHost) whyHost.innerHTML = dcWhy(result, alternate);

    window.history.replaceState(
      null,
      '',
      pageUrl({
        ev: ev.slug,
        bat: customBattery ?? '',
        kw: customKw ?? '',
        from: result.startSoc,
        to: result.targetSoc,
        period: result.period,
      }),
    );
  }

  const rerender = debounce(render, 40);
  evSelect.addEventListener('change', rerender);
  [batteryInput, kwInput].forEach((input) => input?.addEventListener('input', rerender));
  if (periodGroup) periodGroup.addEventListener('change', rerender);
  if (startInput) {
    startInput.addEventListener('input', () => {
      syncOutput(startInput, startOut);
      paintRange(startInput);
      rerender();
    });
  }
  if (targetInput) {
    targetInput.addEventListener('input', () => {
      syncOutput(targetInput, targetOut);
      paintRange(targetInput);
      rerender();
    });
  }
  wireGlobalActions(render);
  render();
}

/* ------------------------------------------------------------------ */
/* Used EV & battery SoH calculator                                   */
/* ------------------------------------------------------------------ */

function initUsedEv() {
  const evSelect = $('#used-ev');
  const iceSelect = $('#used-ice');
  if (!evSelect || !iceSelect || !DATA?.evs?.length || !DATA?.ices?.length) return;
  const priceInput = $('#used-price');
  const sohInput = $('#used-soh');
  const sohOut = $('#used-soh-out');
  const ageInput = $('#used-age');
  const warrantyInput = $('#used-warranty');
  const kmInput = $('#used-km');
  const kmOut = $('#used-km-out');
  const lifestyleGroup = $('[data-used-lifestyle]');
  const state = applyUrlState();

  const initialEv = findVehicle(DATA.evs, state.ev || document.body.dataset.defaultEv || 'byd-atto-3');
  const initialIce = findVehicle(DATA.ices, state.ice || document.body.dataset.defaultIce || 'toyota-yaris-cross-hev');
  if (initialEv) evSelect.value = initialEv.slug;
  if (initialIce) iceSelect.value = initialIce.slug;
  let priceTouched = numeric(state.price, 0, 20000000) !== undefined;
  if (priceInput && priceTouched) priceInput.value = String(Number(state.price));
  if (sohInput) {
    sohInput.value = String(numeric(state.soh, 50, 100) ?? 92);
    syncOutput(sohInput, sohOut);
    paintRange(sohInput);
  }
  if (ageInput && numeric(state.age, 0, 15) !== undefined) ageInput.value = String(Number(state.age));
  if (warrantyInput && numeric(state.wty, 0, 12) !== undefined) warrantyInput.value = String(Number(state.wty));
  if (kmInput) {
    kmInput.value = String(numeric(state.km, 5000, 60000) ?? DEFAULTS.annualKm);
    syncOutput(kmInput, kmOut);
    paintRange(kmInput);
  }
  if (lifestyleGroup) {
    const key = LIFESTYLES.some((item) => item.key === state.life) ? state.life : 'house-tou';
    const radio = $(`input[value="${key}"]`, lifestyleGroup);
    if (radio) radio.checked = true;
  }

  function currentLifestyle() {
    const key = lifestyleGroup?.querySelector('input:checked')?.value;
    return LIFESTYLES.some((item) => item.key === key) ? key : 'house-tou';
  }

  function render() {
    const ev = findVehicle(DATA.evs, evSelect.value) || DATA.evs[0];
    const ice = findVehicle(DATA.ices, iceSelect.value) || DATA.ices[0];
    const result = calculateUsedEvTco({
      ev,
      ice,
      askingPrice: numeric(priceInput?.value, 0, 20000000),
      soh: numeric(sohInput?.value, 50, 100),
      ageYears: numeric(ageInput?.value, 0, 15),
      warrantyYears: numeric(warrantyInput?.value, 0, 12),
      annualKm: numeric(kmInput?.value, 5000, 60000),
      lifestyle: currentLifestyle(),
    });
    if (priceInput && !priceTouched) priceInput.value = String(result.askingPrice);

    const verdictHost = $('#used-verdict');
    if (verdictHost) {
      verdictHost.className = `verdict ${result.verdict.tone}`;
      verdictHost.innerHTML = usedEvVerdictInner(result);
    }
    const kpiHost = $('#used-kpis');
    if (kpiHost) kpiHost.innerHTML = usedEvKpis(result);
    const tableHost = $('#used-table');
    if (tableHost) tableHost.innerHTML = usedEvTable(result);

    window.history.replaceState(
      null,
      '',
      pageUrl({
        ev: ev.slug,
        ice: ice.slug,
        price: priceTouched ? result.askingPrice : '',
        soh: result.soh,
        age: result.ageYears,
        wty: result.warrantyYears,
        km: result.annualKm,
        life: result.lifestyle.key,
      }),
    );
  }

  const rerender = debounce(render, 40);
  evSelect.addEventListener('change', () => {
    if (!priceTouched && priceInput) priceInput.value = '';
    render();
  });
  iceSelect.addEventListener('change', rerender);
  [ageInput, warrantyInput].forEach((input) => input?.addEventListener('input', rerender));
  if (priceInput) {
    priceInput.addEventListener('input', () => {
      priceTouched = true;
      rerender();
    });
  }
  if (sohInput) {
    sohInput.addEventListener('input', () => {
      syncOutput(sohInput, sohOut);
      paintRange(sohInput);
      rerender();
    });
  }
  if (kmInput) {
    kmInput.addEventListener('input', () => {
      syncOutput(kmInput, kmOut);
      paintRange(kmInput);
      rerender();
    });
  }
  if (lifestyleGroup) lifestyleGroup.addEventListener('change', rerender);
  wireGlobalActions(render);
  render();
}

/* ------------------------------------------------------------------ */
/* Compare directory filter                                           */
/* ------------------------------------------------------------------ */

function initDirectory() {
  const input = $('#compare-search');
  if (!input) return;
  const brandSelect = $('#compare-brand');
  const segmentSelect = $('#compare-segment');
  const sameBudget = $('#compare-same-budget');
  const count = $('#compare-count');
  const empty = $('#compare-empty');
  const reset = $('[data-reset-filters]');
  const cards = $$('.compare-card');

  function apply() {
    const term = input.value.trim().toLowerCase();
    const brand = (brandSelect?.value || '').trim();
    const segment = (segmentSelect?.value || '').trim();
    const onlySameBudget = !!sameBudget?.checked;
    let visible = 0;
    cards.forEach((card) => {
      const haystack = (card.dataset.search || '').toLowerCase();
      const matchTerm = !term || haystack.includes(term);
      /* A brand matches the card when it is either the EV's or the ICE's brand,
         so "selected Toyota" keeps every pair that involves a Toyota. */
      const matchBrand =
        !brand || card.dataset.evBrand === brand || card.dataset.iceBrand === brand;
      const matchSegment = !segment || haystack.includes(segment.toLowerCase());
      const matchBudget = !onlySameBudget || card.dataset.sameBudget === '1';
      const show = matchTerm && matchBrand && matchSegment && matchBudget;
      card.classList.toggle('is-hidden', !show);
      if (show) visible += 1;
    });
    if (count) count.textContent = String(visible);
    if (empty) empty.hidden = visible !== 0;
  }

  input.addEventListener('input', apply);
  [brandSelect, segmentSelect, sameBudget].forEach((el) => el?.addEventListener('change', apply));
  if (reset) {
    reset.addEventListener('click', () => {
      input.value = '';
      if (brandSelect) brandSelect.value = '';
      if (segmentSelect) segmentSelect.value = '';
      if (sameBudget) sameBudget.checked = false;
      apply();
      input.focus();
    });
  }
  apply();
}

/* ------------------------------------------------------------------ */
/* boot                                                               */
/* ------------------------------------------------------------------ */

function boot() {
  const page = document.body.dataset.page;
  initTabs();
  if (page === 'tco' || page === 'compare-detail') initTco();
  if (page === 'charging') initCharging();
  if (page === 'solar') initSolar();
  if (page === 'dc-charge') initDcCharge();
  if (page === 'used-ev') initUsedEv();
  if (page === 'directory') initDirectory();
  $$('input[type="range"]').forEach(paintRange);
  if (!document.querySelector('.toast') && $$('[data-share]').length) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
