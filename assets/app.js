/**
 * app.js — progressive enhancement for EVSolarThai (v3).
 * Reads vehicle data embedded by build.mjs, uses the shared calc + view modules.
 */
import {
  calcEvVsIce,
  calcChargingCost,
  calcSolarRoi,
  calculateDcNetworks,
  calculateUsedEvTco,
  formatNumber,
  formatThb,
  DEFAULTS,
  FINANCE,
  LIFESTYLES,
  THAI_ROAD_TRIPS,
  hevSuggestion,
  toBool,
} from './calc.mjs';
import {
  verdictInner,
  compareSummary,
  tcoTable,
  rangeCard,
  roadTripInner,
  lineSummary,
  dcVerdictInner,
  dcKpis,
  dcTable,
  dcWhy,
  usedEvVerdictInner,
  usedEvKpis,
  usedEvTable,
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
  'evInsurance',
  'iceInsurance',
  'fuelPrice',
  'homeSetupCost',
  'evResale',
  'iceResale',
];

const URL_KEY = {
  evPrice: 'evp',
  icePrice: 'icep',
  evInsurance: 'evins',
  iceInsurance: 'iceins',
  fuelPrice: 'fuel',
  homeSetupCost: 'setup',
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
 * Render a responsive cumulative line chart.
 * @param {HTMLElement|null} host
 * @param {Object} options
 */
function renderLineChart(host, options) {
  if (!host) return;
  const { series, xMax, marker, title } = options;
  const W = 760;
  const H = 336;
  const pad = { l: 76, r: 20, t: 26, b: 44 };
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

  const ticks = 4;
  let grid = '';
  for (let i = 0; i <= ticks; i += 1) {
    const value = yMin + (span * i) / ticks;
    const y = sy(value);
    grid += `<line class="${value === 0 && yMin < 0 ? 'axis-line' : 'grid-line'}" x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" />`;
    grid += `<text class="axis-text" x="${pad.l - 10}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${esc(axisLabel(value))}</text>`;
  }

  let xAxis = '';
  const step = xMax <= 10 ? 1 : xMax <= 15 ? 2 : 5;
  for (let year = 0; year <= xMax; year += step) {
    const x = sx(year);
    xAxis += `<line class="grid-line" x1="${x.toFixed(1)}" y1="${pad.t}" x2="${x.toFixed(1)}" y2="${H - pad.b}" />`;
    xAxis += `<text class="axis-text" x="${x.toFixed(1)}" y="${H - pad.b + 18}" text-anchor="middle">${year}</text>`;
  }
  if (xMax % step !== 0) {
    const x = sx(xMax);
    xAxis += `<text class="axis-text" x="${x.toFixed(1)}" y="${H - pad.b + 18}" text-anchor="middle">${xMax}</text>`;
  }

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

  let markerMarkup = '';
  if (marker && Number.isFinite(marker.x) && marker.x >= 0 && marker.x <= xMax) {
    const mx = sx(marker.x);
    const my = sy(marker.y);
    const anchor = mx > W - pad.r - 70 ? 'end' : mx < pad.l + 50 ? 'start' : 'middle';
    const labelX = anchor === 'end' ? mx - 6 : anchor === 'start' ? mx + 6 : mx;
    markerMarkup = `
      <line x1="${mx.toFixed(1)}" y1="${pad.t}" x2="${mx.toFixed(1)}" y2="${H - pad.b}" stroke="#111827" stroke-width="1" stroke-dasharray="3 4" opacity="0.3" />
      <circle class="marker-dot" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4.5" />
      <text class="marker-label" x="${labelX.toFixed(1)}" y="${(my - 12).toFixed(1)}" text-anchor="${anchor}">${esc(marker.label)}</text>`;
  }

  host.innerHTML = `
    <figure class="chart-figure">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title || 'กราฟเส้น')}" preserveAspectRatio="xMidYMid meet">
        <desc>${esc(title || '')}</desc>
        ${grid}
        ${xAxis}
        <line class="axis-line" x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" />
        <text class="axis-text" x="${W - pad.r}" y="${H - pad.b + 32}" text-anchor="end">ปี</text>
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

function tcoInitialState() {
  const state = applyUrlState();
  const evDefault = state.ev || document.body.dataset.defaultEv || 'byd-dolphin';
  const iceDefault = state.ice || document.body.dataset.defaultIce || 'toyota-yaris-ativ';
  const lifestyleKey = LIFESTYLES.some((item) => item.key === state.life) ? state.life : 'house-tou';
  const loanYears = [3, 4, 5, 6, 7].includes(Number(state.lt)) ? Number(state.lt) : FINANCE.loanYears;
  const overrides = {};
  OVERRIDE_KEYS.forEach((key) => {
    const value = numeric(state[URL_KEY[key]], 0, key.includes('Resale') ? 100 : 900000);
    if (value !== undefined) overrides[key] = value;
  });
  return {
    ev: evDefault,
    ice: iceDefault,
    km: Number(state.km) > 0 ? Number(state.km) : DEFAULTS.annualKm,
    years: [5, 7, 10].includes(Number(state.years)) ? Number(state.years) : 10,
    lifestyle: lifestyleKey,
    paymentMode: state.pay === 'loan' ? 'loan' : 'cash',
    downPaymentPct: numeric(state.dp, 0, 40) ?? FINANCE.downPaymentPct,
    loanYears,
    includeResale: state.resale === undefined ? true : toBool(state.resale, true),
    trip: state.trip || '',
    overrides,
  };
}

function initTco() {
  if (!DATA?.evs?.length || !DATA?.ices?.length) return;
  const isFixedPair = document.body.dataset.page === 'compare-detail';
  const evSelect = $('#ev-select');
  const iceSelect = $('#ice-select');
  const kmInput = $('#annual-km');
  const kmOut = $('#annual-km-out');
  const yearsGroup = $('[data-years-group]');
  const lifestyleGroup = $('[data-lifestyle-group]');
  const paymentGroup = $('[data-payment-group]');
  const downInput = $('#down-payment-pct');
  const downOut = $('#down-payment-out');
  const loanYearsSelect = $('#loan-years');
  const resaleToggle = $('#include-resale');
  const loanFields = $('[data-loan-fields]');
  const advanced = $('[data-advanced]');
  const overrideInputs = $$('[data-override]');
  const hevBtn = $('[data-switch-hev]');
  const tripHost = $('#tco-roadtrip');
  const state = tcoInitialState();
  const isKnownTrip = (id) => THAI_ROAD_TRIPS.some((route) => route.id === id);
  let routeId = isKnownTrip(state.trip)
    ? state.trip
    : isKnownTrip(tripHost?.dataset.route)
      ? tripHost.dataset.route
      : 'chiangmai';
  let lastResult = null;

  if (evSelect && state.ev) evSelect.value = state.ev;
  if (iceSelect && state.ice) iceSelect.value = state.ice;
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
    const baseEv = isFixedPair
      ? findVehicle(DATA.evs, document.body.dataset.evSlug)
      : findVehicle(DATA.evs, evSelect?.value || state.ev);
    const baseIce = isFixedPair
      ? findVehicle(DATA.ices, document.body.dataset.iceSlug)
      : findVehicle(DATA.ices, iceSelect?.value || state.ice);

    const ev = { ...baseEv };
    const ice = { ...baseIce };
    if (overrides.evPrice !== undefined) ev.price = overrides.evPrice;
    if (overrides.evInsurance !== undefined) ev.insuranceYear = overrides.evInsurance;
    if (overrides.icePrice !== undefined) ice.price = overrides.icePrice;
    if (overrides.iceInsurance !== undefined) ice.insuranceYear = overrides.iceInsurance;

    return {
      ev,
      ice,
      km: Number(kmInput?.value || state.km),
      years,
      lifestyleKey,
      paymentMode,
      downPaymentPct: Number(downInput?.value || state.downPaymentPct),
      loanYears: Number(loanYearsSelect?.value || state.loanYears),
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

  function syncHevSwitch(ice) {
    if (!hevBtn) return;
    const suggestion = hevSuggestion(DATA.ices, ice);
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

  function render() {
    const pick = current();
    if (!pick.ev || !pick.ice) return;
    state.years = pick.years;
    state.lifestyle = pick.lifestyleKey;
    state.paymentMode = pick.paymentMode;

    const result = calcEvVsIce({
      ev: pick.ev,
      ice: pick.ice,
      annualKm: pick.km,
      years: pick.years,
      lifestyle: pick.lifestyleKey,
      paymentMode: pick.paymentMode,
      downPaymentPct: pick.downPaymentPct,
      loanYears: pick.loanYears,
      includeResale: pick.includeResale,
      homeSetupCost: pick.overrides.homeSetupCost,
      fuelPrice: pick.overrides.fuelPrice,
      evResalePctAt5Yr: pick.overrides.evResale,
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
    if (tripHost) tripHost.innerHTML = roadTripInner(result, { routeId, fuelPrice: pick.overrides.fuelPrice });
    syncHevSwitch(pick.ice);

    const chart = $('#tco-chart');
    if (chart) {
      renderLineChart(chart, {
        title: `ต้นทุนสะสม ${result.ev.name} เทียบ ${result.ice.name} ${result.years} ปี`,
        xMax: result.years,
        marker: chartMarker(result),
        series: [
          { name: result.ev.name, values: result.ev.cumulative, color: '#0F766E', className: 'series-ev', area: true },
          { name: result.ice.name, values: result.ice.cumulative, color: '#B45309', className: 'series-ice', area: false },
        ],
      });
    }

    const caption = $('#tco-chart-caption');
    if (caption) {
      caption.textContent = result.breakEven
        ? `จุดตัดของเส้นคือเดือนที่จ่ายสะสมเท่ากัน (${result.breakEven.label}) — หลังจากนั้น EV จ่ายน้อยกว่าและสะสมห่างขึ้นเรื่อย ๆ`
        : `ใน ${result.years} ปี เส้นยังไม่ตัดกัน — ผลลัพธ์ตอนนี้คือ ${result.cheaper === 'ice' ? 'รถน้ำมันถูกกว่า' : 'EV ถูกกว่า'}`;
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
      resale: pick.includeResale ? '' : '0',
      trip: tripHost ? routeId : '',
    };
    if (!isFixedPair) {
      params.ev = pick.ev.slug;
      params.ice = pick.ice.slug;
    }
    OVERRIDE_KEYS.forEach((key) => {
      const value = pick.overrides[key];
      params[URL_KEY[key]] = value === undefined ? '' : value;
    });
    window.history.replaceState(null, '', pageUrl(params));
  }

  const rerender = debounce(render, 40);
  const bind = (el) => {
    if (!el) return;
    el.addEventListener('change', rerender);
    el.addEventListener('input', () => rerender());
  };
  [evSelect, iceSelect, yearsGroup, lifestyleGroup, paymentGroup, loanYearsSelect, resaleToggle].forEach(bind);

  if (kmInput) {
    kmInput.addEventListener('input', () => {
      syncOutput(kmInput, kmOut);
      paintRange(kmInput);
      rerender();
    });
  }
  if (downInput) {
    downInput.addEventListener('input', () => {
      syncOutput(downInput, downOut);
      paintRange(downInput);
      rerender();
    });
  }
  if (paymentGroup) paymentGroup.addEventListener('change', syncLoanVisibility);
  overrideInputs.forEach((input) => input.addEventListener('input', rerender));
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
      render();
    });
  }

  wireGlobalActions(render, () => (lastResult ? lineSummary(lastResult, window.location.href) : ''));
  render();

  window.__evSolarThai = { ...(window.__evSolarThai || {}), renderTco: render };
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
  const select = $('#compare-segment');
  const count = $('#compare-count');
  const empty = $('#compare-empty');
  const cards = $$('.compare-card');

  function apply() {
    const term = input.value.trim().toLowerCase();
    const segment = select?.value || '';
    let visible = 0;
    cards.forEach((card) => {
      const haystack = (card.dataset.search || '').toLowerCase();
      const matchTerm = !term || haystack.includes(term);
      const matchSegment = !segment || haystack.includes(segment.toLowerCase());
      const show = matchTerm && matchSegment;
      card.classList.toggle('is-hidden', !show);
      if (show) visible += 1;
    });
    if (count) count.textContent = String(visible);
    if (empty) empty.hidden = visible !== 0;
  }

  input.addEventListener('input', apply);
  if (select) select.addEventListener('change', apply);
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
