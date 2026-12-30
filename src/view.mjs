/**
 * view.mjs — shared HTML fragments for EVSolarThai.
 *
 * Imported by the SSG (src/ui.mjs, src/pages.mjs) and by the browser
 * (assets/app.js) so the pre-rendered verdict and the interactive one are
 * byte-identical. Pure string builders: no DOM, no I/O, no side effects.
 */
import {
  formatNumber,
  formatThb,
  formatPct,
  buildVerdict,
  describeSaving,
  calcRoadTrip,
  roadTripFor,
  THAI_ROAD_TRIPS,
} from './calc.mjs';

export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);

/** ฿1,234 */
export const THB = (value, digits = 0) => formatThb(value, digits);

/** 15,000 */
export const km = (value) => formatNumber(value);

export const pct = (value, digits = 0) => formatPct(value, digits);

/** Never renders a negative saving: "EV ถูกกว่า ฿X" / "รถน้ำมันถูกกว่า ฿X". */
export const savingsPhrase = (value) => describeSaving(value);

export function breakEvenText(result) {
  if (!result) return 'ไม่ทราบ';
  if (result.breakEven) return result.breakEven.label;
  if (result.breakEvenReason === 'ev-cheaper-day-0') return 'ถูกกว่าตั้งแต่วันแรก';
  if (result.breakEvenReason === 'never') return 'ไม่มีจุดคุ้มทุน';
  return `เกิน ${result.years} ปี`;
}

/** Tone key for pills and cards: never green when the EV does not win. */
export function toneFor(result) {
  if (!result) return 'neutral';
  if (result.cheaper === 'ev') return 'ev';
  if (result.cheaper === 'ice') return 'ice';
  return 'tie';
}

/* ------------------------------------------------------------------ */
/* hero metrics — the three answer numbers                            */
/* ------------------------------------------------------------------ */

/**
 * The three numbers a Thai buyer needs inside three seconds:
 * payback, monthly out-of-pocket gap, net gap over the horizon.
 * No other number is repeated here; the bar and the table carry the rest.
 */
export function heroMetrics(result) {
  if (!result) return '';
  const years = Number(result.years) || 10;
  const monthlyGap =
    Math.round(Number(result.monthlyTotalIce) || 0) - Math.round(Number(result.monthlyTotalEv) || 0);
  const netGap = Math.round(Number(result.difference) || 0);
  const includedResale = result.resale?.included !== false;

  /* 1 — payback */
  let paybackValue;
  let paybackNote;
  let paybackTone = '';
  if (result.breakEven) {
    paybackValue = result.breakEven.label;
    paybackNote = 'นับจากวันออกรถ';
  } else if (result.breakEvenReason === 'ev-cheaper-day-0') {
    paybackValue = 'EV ถูกกว่าตั้งแต่ต้น';
    paybackNote = 'ไม่ต้องรอจุดคุ้มทุน';
    paybackTone = 'ev';
  } else {
    paybackValue = `ยังไม่คุ้มใน ${years} ปี`;
    paybackNote =
      result.breakEvenReason === 'never' ? 'EV จ่ายมากกว่าทุกเดือน' : `ต้องใช้เกิน ${years} ปี`;
    paybackTone = 'ice';
  }

  /* 2 — monthly out-of-pocket */
  const monthlyValue =
    monthlyGap > 0
      ? `EV ถูกกว่า ${THB(monthlyGap)}`
      : monthlyGap < 0
        ? `น้ำมันถูกกว่า ${THB(-monthlyGap)}`
        : 'ใกล้เคียงกัน';

  /* 3 — net gap over the horizon */
  const netValue =
    netGap > 0
      ? `EV ถูกกว่า ${THB(netGap)}`
      : netGap < 0
        ? `น้ำมันถูกกว่า ${THB(-netGap)}`
        : 'ใกล้เคียงกัน';

  const metrics = [
    {
      label: 'จุดคุ้มทุน',
      value: paybackValue,
      note: paybackNote,
      tone: paybackTone,
    },
    {
      label: 'รายจ่ายต่อเดือน',
      value: monthlyValue,
      note: 'เฉลี่ยรวมทุกค่าใช้จ่าย',
      tone: monthlyGap > 0 ? 'ev' : monthlyGap < 0 ? 'ice' : 'tie',
    },
    {
      label: includedResale ? `ต่างกันสุทธิ ${years} ปี` : `ต่างกันรวม ${years} ปี`,
      value: netValue,
      note: includedResale ? 'หลังหักราคาขายต่อ' : 'ไม่รวมราคาขายต่อ',
      tone: netGap > 0 ? 'ev' : netGap < 0 ? 'ice' : 'tie',
    },
  ];

  return `<dl class="hero-metrics">
          ${metrics
            .map(
              (metric) => `<div class="hero-metric">
            <dt>${esc(metric.label)}</dt>
            <dd><span class="hero-value${metric.tone ? ` ${metric.tone}` : ''}">${esc(metric.value)}</span><span class="hero-note">${esc(metric.note)}</span></dd>
          </div>`,
            )
            .join('\n          ')}
        </dl>`;
}

/* ------------------------------------------------------------------ */
/* monthly cashflow bar                                               */
/* ------------------------------------------------------------------ */

/**
 * Horizontal comparison bar: the number a buyer feels every month.
 * Always shows both sides, never a negative saving. The caption follows the
 * payment mode: cash mode must never mention ค่างวด.
 */
export function cashflowBar(result) {
  const evMonthly = Math.max(0, Math.round(Number(result?.monthlyTotalEv) || 0));
  const iceMonthly = Math.max(0, Math.round(Number(result?.monthlyTotalIce) || 0));
  const max = Math.max(evMonthly, iceMonthly, 1);
  const evWidth = Math.max(6, Math.round((evMonthly / max) * 100));
  const iceWidth = Math.max(6, Math.round((iceMonthly / max) * 100));
  const iceName = result?.ice?.name || 'น้ำมัน';
  const isLoan = result?.paymentMode === 'loan';
  const loanYears = formatNumber(result?.finance?.loanYears ?? 5, 0);
  const caption = isLoan
    ? `รวมค่างวดผ่อน (${loanYears} ปี) ค่าไฟหรือค่าน้ำมัน ประกัน และค่าบำรุงรักษาเฉลี่ยต่อเดือน`
    : 'รวมค่าไฟหรือค่าน้ำมัน ประกัน และค่าบำรุงรักษาเฉลี่ยต่อเดือน (ไม่รวมราคารถ)';
  return `<div class="cashflow" role="group" aria-label="รายจ่ายต่อเดือน">
        <div class="cashflow-row">
          <span class="cashflow-label">EV</span>
          <span class="cashflow-track"><span class="cashflow-fill ev" style="width:${evWidth}%"></span></span>
          <span class="cashflow-value">${THB(evMonthly)}</span>
        </div>
        <div class="cashflow-row">
          <span class="cashflow-label">${esc(iceName)}</span>
          <span class="cashflow-track"><span class="cashflow-fill ice" style="width:${iceWidth}%"></span></span>
          <span class="cashflow-value">${THB(iceMonthly)}</span>
        </div>
        <p class="cashflow-note">${esc(caption)}</p>
      </div>`;
}

/* ------------------------------------------------------------------ */
/* takeaways — two or three short lines, never a repeated number      */
/* ------------------------------------------------------------------ */

export function takeaways(result) {
  if (!result) return [];
  const ev = result.ev || {};
  const ice = result.ice || {};
  const iceName = ice.name || 'รถน้ำมัน';
  const years = Number(result.years) || 10;
  const items = [];

  /* 1 — energy bill, the only place the yearly energy numbers appear */
  const evEnergy = Math.round(Number(ev.energyPerYear) || 0);
  const iceEnergy = Math.round(Number(ice.energyPerYear) || 0);
  const energyGap = iceEnergy - evEnergy;
  items.push(
    energyGap > 0
      ? `ค่าไฟ ${THB(evEnergy)}/ปี vs น้ำมัน ${THB(iceEnergy)}/ปี — ประหยัดพลังงานปีละ ${THB(energyGap)}`
      : energyGap < 0
        ? `ค่าไฟ ${THB(evEnergy)}/ปี vs น้ำมัน ${THB(iceEnergy)}/ปี — จ่ายแพงกว่าปีละ ${THB(-energyGap)}`
        : `ค่าไฟ ${THB(evEnergy)}/ปี เท่ากับค่าน้ำมันพอดี`,
  );

  /* 2 — resale impact, only when depreciation is part of the answer */
  if (result.resale?.included !== false) {
    const evLoss = Math.round((Number(ev.price) || 0) - (Number(ev.resaleValue) || 0));
    const iceLoss = Math.round((Number(ice.price) || 0) - (Number(ice.resaleValue) || 0));
    items.push(`ค่าเสื่อม ${years} ปี: EV ${THB(evLoss)} · ${iceName} ${THB(iceLoss)}`);
  }

  /* 3 — real-world usability */
  const range = Math.round(Number(ev.realWorldRangeKm) || 0);
  const dcMin = Math.round(Number(ev.dc20to80Min) || 0);
  items.push(
    `วิ่งจริง ~${formatNumber(range)} กม./ชาร์จ · ชาร์จ DC 20→80% ราว ${formatNumber(dcMin)} นาที`,
  );

  return items;
}

/* ------------------------------------------------------------------ */
/* verdict card (inner markup, injected into .verdict)                */
/* ------------------------------------------------------------------ */

export function verdictInner(result) {
  const verdict = buildVerdict(result);
  const years = Number(result?.years) || 10;
  const annualKm = Number(result?.annualKm) || 0;
  const modeLabel = result?.paymentMode === 'loan' ? `ซื้อผ่อน ${formatNumber(result?.finance?.loanYears ?? 5, 0)} ปี` : 'ซื้อสด';
  const resaleLabel = result?.resale?.included === false ? 'ไม่หักมูลค่าขายต่อ' : 'หักมูลค่าขายต่อแล้ว';
  return `<p class="verdict-kicker">ผลวิเคราะห์ ${years} ปี · ${formatNumber(annualKm)} กม./ปี · ${esc(modeLabel)} · ${esc(resaleLabel)}</p>
        <span class="verdict-pill ${verdict.tone}">${esc(verdict.label)}</span>
        <h2>${esc(verdict.title)}</h2>
        <p class="verdict-summary">${esc(verdict.summary)}</p>
        ${heroMetrics(result)}
        ${cashflowBar(result)}
        <ul class="verdict-reasons">
          ${takeaways(result)
            .map((line) => `<li>${esc(line)}</li>`)
            .join('\n          ')}
        </ul>`;
}

/** Full verdict element — used by the pre-rendered shell and by app.js. */
export function verdictCard(result) {
  const tone = buildVerdict(result).tone;
  return `<div class="verdict ${tone}">${verdictInner(result)}</div>`;
}

/* ------------------------------------------------------------------ */
/* side-by-side comparison table (#tco-kpis)                          */
/* ------------------------------------------------------------------ */

/**
 * Five or six scannable rows instead of eight scattered KPI cards.
 * Every number appears once: price, instalment, energy, insurance+service,
 * resale, then the bold net-cost line that names the winner.
 */
export function compareSummary(result) {
  if (!result) return '';
  const ev = result.ev || {};
  const ice = result.ice || {};
  const evName = ev.name || 'รถ EV';
  const iceName = ice.name || 'รถน้ำมัน';
  const isLoan = result.paymentMode === 'loan';
  const years = Number(result.years) || 10;
  const includedResale = result.resale?.included !== false;
  const setupCost = Math.max(0, Math.round(Number(result.homeSetupCost) || 0));
  const rows = [];

  rows.push({
    label: 'ราคารถ',
    ev: `${THB(ev.price)}${setupCost > 0 ? `<span class="cell-note">+ติดตั้งที่บ้าน ${THB(setupCost)}</span>` : ''}`,
    ice: THB(ice.price),
  });

  if (isLoan) {
    rows.push({
      label: 'ค่างวดผ่อน / เดือน',
      labelNote: `ดาวน์ ${pct(result.finance?.downPaymentPct)} · ${formatNumber(result.finance?.loanYears ?? 5, 0)} ปี`,
      ev: THB(result.monthlyPaymentEv),
      ice: THB(result.monthlyPaymentIce),
      evValue: result.monthlyPaymentEv,
      iceValue: result.monthlyPaymentIce,
      better: 'lower',
    });
  }

  const annualKm = Number(result.annualKm) || 0;
  const evEnergyPerKm = annualKm > 0 ? (Number(ev.energyPerYear) || 0) / annualKm : 0;
  const iceEnergyPerKm = annualKm > 0 ? (Number(ice.energyPerYear) || 0) / annualKm : 0;

  rows.push({
    label: 'พลังงานต่อปี (ต่อ กม.)',
    ev: `${THB(ev.energyPerYear)}<span class="cell-note">${THB(evEnergyPerKm, 2)}/กม.</span>`,
    ice: `${THB(ice.energyPerYear)}<span class="cell-note">${THB(iceEnergyPerKm, 2)}/กม.</span>`,
    evValue: ev.energyPerYear,
    iceValue: ice.energyPerYear,
    better: 'lower',
  });

  const evCare =
    Math.round(Number(ev.insurancePerYear) || 0) +
    Math.round(Number(ev.maintenancePerYear) || 0) +
    Math.round(Number(ev.roadTaxPerYear) || 0);
  const iceCare =
    Math.round(Number(ice.insurancePerYear) || 0) +
    Math.round(Number(ice.maintenancePerYear) || 0) +
    Math.round(Number(ice.roadTaxPerYear) || 0);
  rows.push({
    label: 'ประกัน + บำรุง + ภาษีป้าย/ปี',
    ev: THB(evCare),
    ice: THB(iceCare),
    evValue: evCare,
    iceValue: iceCare,
    better: 'lower',
  });

  if (includedResale) {
    rows.push({
      label: `ประมาณการขายต่อปีที่ ${years}`,
      ev: `${THB(result.evResaleValue)}<span class="cell-note">${pct(ev.resalePct)}</span>`,
      ice: `${THB(result.iceResaleValue)}<span class="cell-note">${pct(ice.resalePct)}</span>`,
      evValue: result.evResaleValue,
      iceValue: result.iceResaleValue,
      better: 'higher',
    });
  }

  rows.push({
    label: includedResale ? `ต้นทุนสุทธิ ${years} ปี` : `ต้นทุนจ่ายรวม ${years} ปี`,
    ev: THB(result.netCostEv),
    ice: THB(result.netCostIce),
    evValue: result.netCostEv,
    iceValue: result.netCostIce,
    better: 'lower',
    summary: true,
  });

  const cells = rows
    .map((row) => {
      let evWin = false;
      let iceWin = false;
      if (row.better) {
        const evNum = Number(row.evValue) || 0;
        const iceNum = Number(row.iceValue) || 0;
        if (row.better === 'lower') {
          evWin = evNum < iceNum;
          iceWin = iceNum < evNum;
        } else {
          evWin = evNum > iceNum;
          iceWin = iceNum > evNum;
        }
      }
      const labelNote = row.labelNote ? `<span class="cell-note">${esc(row.labelNote)}</span>` : '';
      return `<tr${row.summary ? ' class="summary-row"' : ''}>
            <th scope="row">${esc(row.label)}${labelNote}</th>
            <td${evWin ? ' class="is-win"' : ''}>${row.ev}</td>
            <td${iceWin ? ' class="is-win"' : ''}>${row.ice}</td>
          </tr>`;
    })
    .join('\n          ');

  return `<table class="compare-summary-table">
          <caption class="sr-only">${esc(evName)} เทียบ ${esc(iceName)} · ${formatNumber(result.annualKm)} กม./ปี · ${years} ปี</caption>
          <thead>
            <tr>
              <th scope="col">รายการ</th>
              <th scope="col">${esc(evName)}</th>
              <th scope="col">${esc(iceName)}</th>
            </tr>
          </thead>
          <tbody>
          ${cells}
          </tbody>
        </table>`;
}

/* ------------------------------------------------------------------ */
/* comparison table                                                   */
/* ------------------------------------------------------------------ */

function row(label, evValue, iceValue, { format = THB, cls = '', better = 'none' } = {}) {
  const evNum = Number(evValue) || 0;
  const iceNum = Number(iceValue) || 0;
  let evClass = '';
  let iceClass = '';
  if (better === 'lower') {
    if (evNum < iceNum) evClass = 'win';
    else if (iceNum < evNum) iceClass = 'win';
  } else if (better === 'higher') {
    if (evNum > iceNum) evClass = 'win';
    else if (iceNum > evNum) iceClass = 'win';
  }
  return `<tr class="${cls}">
          <th scope="row" class="row-label">${esc(label)}</th>
          <td class="${evClass}">${esc(format(evNum))}</td>
          <td class="${iceClass}">${esc(format(iceNum))}</td>
          <td>${esc(format(Math.abs(iceNum - evNum)))}</td>
        </tr>`;
}

export function tcoTable(result) {
  if (!result) return '';
  const ev = result.ev || {};
  const ice = result.ice || {};
  const isLoan = result.paymentMode === 'loan';
  const name = ice.name || 'รถน้ำมัน';
  const rows = [];

  if (isLoan) {
    rows.push(row('เงินดาวน์', ev.downPayment, ice.downPayment));
    rows.push(row('ยอดจัดไฟแนนซ์', ev.financed, ice.financed));
    rows.push(row('ค่างวดต่อเดือน', ev.monthlyPayment, ice.monthlyPayment, { better: 'lower' }));
    rows.push(row(`ดอกเบี้ยรวมที่จ่ายใน ${result.years} ปี`, ev.interestPaid, ice.interestPaid, { better: 'lower' }));
  } else {
    rows.push(row('ราคารถ (ซื้อสด)', ev.price, ice.price, { cls: 'highlight', better: 'lower' }));
  }
  rows.push(row('ค่าไฟ / ค่าน้ำมัน ต่อปี', ev.energyPerYear, ice.energyPerYear, { better: 'lower' }));
  rows.push(row('เบี้ยประกัน ต่อปี', ev.insurancePerYear, ice.insurancePerYear, { better: 'lower' }));
  rows.push(row('ค่าบำรุงรักษา ต่อปี', ev.maintenancePerYear, ice.maintenancePerYear, { better: 'lower' }));
  rows.push(row('ภาษีรถประจำปี (ป้ายภาษี)', ev.roadTaxPerYear, ice.roadTaxPerYear, { better: 'lower' }));
  rows.push(row('จ่ายจริงต่อเดือน (รวมค่างวด)', result.monthlyTotalEv, result.monthlyTotalIce, { cls: 'highlight', better: 'lower' }));
  rows.push(row('ต้นทุนสะสมก่อนหักมูลค่าขายต่อ', result.grossTco?.ev, result.grossTco?.ice, { better: 'lower' }));
  if (result.resale?.included !== false) {
    rows.push(row('มูลค่าขายต่อโดยประมาณ', ev.resaleValue, ice.resaleValue, { better: 'higher' }));
    rows.push(row(`ต้นทุนสุทธิหลังหักมูลค่าขายต่อ (${result.years} ปี)`, result.netCostEv, result.netCostIce, { cls: 'highlight', better: 'lower' }));
  }
  rows.push(row('ต้นทุนต่อ กม. (ไม่รวมราคารถ)', ev.costPerKm, ice.costPerKm, { format: (v) => THB(v, 2), better: 'lower' }));
  rows.push(row('ต้นทุนรวมต่อ กม.', ev.totalPerKm, ice.totalPerKm, { format: (v) => THB(v, 2), better: 'lower' }));

  const homeNote =
    result.resale?.included === false
      ? 'ตารางนี้ยังไม่หักมูลค่าขายต่อ'
      : `หักมูลค่าขายต่อปีที่ ${result.years} แล้ว (EV ${pct(ev.resalePct)} · ${name} ${pct(ice.resalePct)})`;

  return `<div class="table-wrap">
        <table class="data-table">
          <caption>${esc(ev.name)} เทียบ ${esc(name)} · ${formatNumber(result.annualKm)} กม./ปี · ${result.years} ปี · ${esc(homeNote)}</caption>
          <thead>
            <tr>
              <th scope="col">รายการ</th>
              <th scope="col">${esc(ev.name)}</th>
              <th scope="col">${esc(name)}</th>
              <th scope="col">ต่างกัน</th>
            </tr>
          </thead>
          <tbody>
            ${rows.join('\n            ')}
          </tbody>
        </table>
      </div>`;
}

/* ------------------------------------------------------------------ */
/* EV real-world usability card                                       */
/* ------------------------------------------------------------------ */

export function rangeCard(result) {
  const ev = result?.ev || {};
  const monthlyKm = (Number(result?.annualKm) || 0) / 12;
  const perKm = monthlyKm > 0 && Number(ev.energyPerMonth) > 0 ? ev.energyPerMonth / monthlyKm : 0;
  const range = Math.round(Number(ev.realWorldRangeKm) || 0);
  const dcMin = Math.round(Number(ev.dc20to80Min) || 0);
  return `<div class="card usability" id="tco-usability">
        <div class="card-head">
          <div>
            <h3 class="card-title">ใช้จริงได้ไกลแค่ไหน</h3>
            <p class="card-sub">${esc(ev.name)} · ${formatNumber(ev.batteryKwh, 1)} kWh · DC ${formatNumber(ev.dcChargingKw, 0)} kW</p>
          </div>
        </div>
        <dl class="stat-row">
          <div class="stat"><dt>ระยะทางใช้จริง (80% ทางหลวง)</dt><dd>${formatNumber(range)} กม.</dd></div>
          <div class="stat"><dt>ชาร์จ DC 20→80%</dt><dd>${formatNumber(dcMin)} นาที</dd></div>
          <div class="stat"><dt>ค่าไฟต่อ กม.</dt><dd>${THB(perKm, 2)}</dd></div>
        </dl>
        <p class="panel-note">ระยะทางคิดจาก 85% ของอัตราสิ้นเปลืองในห้องทดลอง — วิ่งทางหลวง 110 กม./ชม. จริงจะได้น้อยกว่านี้อีก และเวลา DC คิดเผื่อการลดกำลังไฟช่วงท้ายแบตเตอรี่แล้ว</p>
      </div>`;
}

/* ------------------------------------------------------------------ */
/* road trip simulator                                                */
/* ------------------------------------------------------------------ */

/** "ไม่ต้องแวะชาร์จ" / "แวะชาร์จ 3 ครั้ง" */
function stopsLabel(stops) {
  const n = Math.round(Number(stops) || 0);
  return n <= 0 ? 'ไม่ต้องแวะชาร์จ' : `แวะชาร์จ ${formatNumber(n)} ครั้ง`;
}

/**
 * Inner markup of the road-trip card. Shared by the pre-rendered pages and
 * the browser so both always show the same trip numbers.
 */
export function roadTripInner(result, { routeId, fuelPrice } = {}) {
  const trip = calcRoadTrip({ ev: result?.ev, ice: result?.ice, routeId, fuelPrice });
  const activeId = trip.routeId;
  const saving = Math.round(Number(trip.tripSaving) || 0);
  const tone = saving > 0 ? 'ev' : saving < 0 ? 'ice' : 'tie';
  const pills = THAI_ROAD_TRIPS.map(
    (route) =>
      `<button type="button" class="route-pill${route.id === activeId ? ' is-active' : ''}" data-route-btn="${esc(route.id)}" aria-pressed="${route.id === activeId ? 'true' : 'false'}">${esc(route.shortLabel)} <span>${formatNumber(route.distanceKm)} กม.</span></button>`,
  ).join('\n          ');
  const stopCell =
    trip.stops <= 0
      ? 'ไม่ต้องแวะ'
      : `${formatNumber(trip.stops)} ครั้ง · ${formatNumber(trip.chargeMinutes)} นาที`;
  return `<div class="card-head">
          <div>
            <h3 class="card-title">จำลองทริปออกต่างจังหวัดจริง</h3>
            <p class="card-sub">${esc(trip.route.label)} · ${formatNumber(trip.distanceKm)} กม. · ${esc(trip.ev.name)}</p>
          </div>
          <span class="pill ${tone}">${esc(stopsLabel(trip.stops))}</span>
        </div>
        <div class="route-pills" role="group" aria-label="เลือกเส้นทางทริป">
          ${pills}
        </div>
        <dl class="stat-row">
          <div class="stat"><dt>จุดแวะชาร์จ DC</dt><dd>${esc(stopCell)}</dd></div>
          <div class="stat"><dt>ค่าไฟทริปนี้ (EV)</dt><dd>${THB(trip.evTripCost)}</dd></div>
          <div class="stat"><dt>ค่าน้ำมันทริปนี้</dt><dd>${THB(trip.iceTripCost)}</dd></div>
          <div class="stat"><dt>${saving >= 0 ? 'EV ประหยัด' : 'EV แพงกว่า'}</dt><dd>${THB(Math.abs(saving))}</dd></div>
        </dl>
        <p class="panel-note">วิ่งจริง ~${formatNumber(trip.realWorldRangeKm)} กม./ชาร์จ — ออกบ้านเต็มแบตไปได้ ${formatNumber(trip.firstLegKm)} กม. แล้วแวะ DC ทุก ~${formatNumber(trip.nextLegKm)} กม. (ชาร์จ 20→80% ครั้งละ ${formatNumber(trip.dc20to80Min)} นาที) · คิดค่าไฟบ้าน ${formatNumber(trip.homeRate, 2)} และ DC ${formatNumber(trip.publicRate, 2)} บาท/kWh</p>`;
}

/** Full card element, replaceable in place by the browser. */
export function roadTripCard(result, routeId) {
  const active = roadTripFor(routeId).id;
  return `<div class="card road-trip" id="tco-roadtrip" data-route="${esc(active)}">${roadTripInner(result, {
    routeId: active,
  })}</div>`;
}

/* ------------------------------------------------------------------ */
/* v4 Wave 2 — DC charging network comparator                         */
/* ------------------------------------------------------------------ */

/** Shared KPI strip markup (`#dc-kpis`, `#used-kpis`, …). */
export function kpiGrid(items) {
  return (items || [])
    .map(
      (item) => `<div class="kpi">
          <span class="kpi-label">${esc(item.label)}</span>
          <span class="kpi-value${item.tone ? ` ${item.tone}` : ''}">${esc(item.value)}</span>
          <span class="kpi-note">${esc(item.note)}</span>
        </div>`,
    )
    .join('');
}

/** Small metric strip reusing the `.hero-metrics` design. */
export function metricStrip(metrics) {
  return `<dl class="hero-metrics">
          ${(metrics || [])
            .map(
              (metric) => `<div class="hero-metric">
            <dt>${esc(metric.label)}</dt>
            <dd><span class="hero-value${metric.tone ? ` ${metric.tone}` : ''}">${esc(metric.value)}</span><span class="hero-note">${esc(metric.note)}</span></dd>
          </div>`,
            )
            .join('\n          ')}
        </dl>`;
}

/** The three-line answer above the ranked table. */
export function dcVerdictInner(result) {
  if (!result) return '';
  const cheapest = result.cheapest || {};
  const priciest = result.priciest || {};
  const spread = Math.max(0, Math.round(Number(result.spread) || 0));
  const sameTime = Number(cheapest.minutes) === Number(priciest.minutes);
  const reasons = [
    `เรตช่วงนี้ ${THB(cheapest.rate, 2)}/kWh (${cheapest.name}) ถึง ${THB(priciest.rate, 2)}/kWh (${priciest.name}) — ต่างกัน ${THB(spread)} ต่อการชาร์จครั้งนี้`,
    sameTime
      ? `ชาร์จ ${formatNumber(result.startSoc)}→${formatNumber(result.targetSoc)}% ใช้เวลา ${formatNumber(cheapest.minutes)} นาทีเท่ากันทุกค่าย เพราะกำลัง DC ของรถ (${formatNumber(result.dcChargingKw)} kW) เป็นตัวจำกัด ไม่ใช่กำลังของตู้`
      : `ชาร์จ ${formatNumber(result.startSoc)}→${formatNumber(result.targetSoc)}% ใช้เวลา ${formatNumber(cheapest.minutes)} นาทีที่ ${cheapest.name} และ ${formatNumber(priciest.minutes)} นาทีที่ ${priciest.name} จากกำลัง DC ${formatNumber(result.dcChargingKw)} kW ของรถ`,
    `จ่ายที่มิเตอร์ ${formatNumber(result.energyFromGridKwh, 1)} kWh แต่เข้าแบตจริง ${formatNumber(result.energyToBatteryKwh, 1)} kWh (สูญเสีย ${formatNumber(result.lossPct)}%) — ตัวเลขนี้คือที่จ่ายเงินจริง`,
  ];
  return `<p class="verdict-kicker">ผลเปรียบเทียบ · ${esc(result.periodLabel)} (${esc(result.periodDetail)}) · ${formatNumber(result.batteryKwh, 1)} kWh · ${formatNumber(result.startSoc)}→${formatNumber(result.targetSoc)}%</p>
        <span class="verdict-pill ev">คุ้มสุดช่วงนี้: ${esc(cheapest.name)}</span>
        <h2>จ่าย ${THB(cheapest.cost)} ต่อครั้ง · ${THB(cheapest.costPerKm, 2)}/กม.</h2>
        <p class="verdict-summary">${formatNumber(result.socDelta)}% ของแบต ${formatNumber(result.batteryKwh, 1)} kWh วิ่งได้ประมาณ ${formatNumber(result.chargeKm)} กม. ที่อัตราสิ้นเปลือง ${formatNumber(result.efficiencyKwhPer100km, 1)} kWh/100 กม. — แพงสุดในรอบเดียวกันคือ ${esc(priciest.name)} ${THB(priciest.cost)}</p>
        <ul class="verdict-reasons">
          ${reasons.map((line) => `<li>${esc(line)}</li>`).join('\n          ')}
        </ul>`;
}

export function dcKpis(result) {
  if (!result) return '';
  const cheapest = result.cheapest || {};
  const priciest = result.priciest || {};
  return kpiGrid([
    {
      label: 'คุ้มสุดช่วงนี้',
      value: `${cheapest.name || ''} ${THB(cheapest.cost)}`,
      note: `${THB(cheapest.rate, 2)}/kWh · ${result.periodLabel}`,
      tone: 'ev',
    },
    {
      label: 'ไฟที่จ่ายที่มิเตอร์',
      value: `${formatNumber(result.energyFromGridKwh, 1)} kWh`,
      note: `เข้าแบต ${formatNumber(result.energyToBatteryKwh, 1)} kWh · สูญเสีย ${formatNumber(result.lossKwh, 1)} kWh`,
      tone: '',
    },
    {
      label: 'วิ่งได้',
      value: `${formatNumber(result.chargeKm)} กม.`,
      note: `จาก ${formatNumber(result.socDelta)}% ของแบต`,
      tone: '',
    },
    {
      label: 'ค่าไฟต่อ กม.',
      value: `${THB(cheapest.costPerKm, 2)}/กม.`,
      note: `แพงสุด ${THB(priciest.costPerKm, 2)}/กม.`,
      tone: '',
    },
    {
      label: 'เวลาชาร์จ',
      value: `${formatNumber(cheapest.minutes)} นาที`,
      note: `กำลัง DC ${formatNumber(result.dcChargingKw)} kW`,
      tone: '',
    },
  ]);
}

/**
 * Why the per-session price differs — built from the live calculation so the
 * bullets follow the selected car, the SoC window and the Peak/Off-Peak switch.
 */
export function dcWhy(active, alternate) {
  if (!active) return '';
  const priciest = active.priciest || {};
  const periods = [active, alternate].filter(
    (result) => result && result.cheapest && Number.isFinite(Number(result.cheapest.rate)),
  );
  const ranked = [...periods].sort((a, b) => Number(a.cheapest.rate) - Number(b.cheapest.rate));
  const low = ranked[0] || null;
  const high = ranked[ranked.length - 1] || null;
  const rateGap = low && high ? Math.max(0, Number(high.cheapest.rate) - Number(low.cheapest.rate)) : 0;
  const points = [
    `พลังงานที่จ่ายเงินคือ ${formatNumber(active.energyFromGridKwh, 1)} kWh ไม่ใช่ ${formatNumber(active.energyToBatteryKwh, 1)} kWh ที่เข้าแบต เพราะสูญเสียราว ${formatNumber(active.lossPct)}%`,
    rateGap > 0
      ? `เรต ${esc(low.periodLabel)} ถูกกว่า ${esc(high.periodLabel)} ${formatNumber(rateGap, 2)} บาท/หน่วยในรอบนี้ — ชาร์จข้ามคืนหรือวันหยุดประหยัดจริง`
      : 'เรตทั้งสองช่วงต่างกันไม่ถึง 0.01 บาท/หน่วยในรอบนี้ จะชาร์จช่วงไหนก็จ่ายใกล้กัน',
    `เวลาชาร์จถูกจำกัดด้วยกำลัง DC ของรถ ${formatNumber(active.dcChargingKw)} kW ไม่ใช่กำลังตู้ ${formatNumber(priciest.maxKw)} kW ของ ${esc(priciest.name)}`,
    'บางค่ายคิดค่าจอดเมื่อชาร์จเต็มแล้วไม่ถอดสาย (idle fee) ซึ่งไม่ถูกรวมในตารางนี้',
  ];
  const note =
    rateGap > 0
      ? `ช่วง ${esc(low.periodLabel)} ถูกสุดคือ ${esc(low.cheapest.name)} ${THB(low.cheapest.rate, 2)} บาท/หน่วย (${THB(low.cheapest.cost)} ต่อครั้ง) เทียบกับ ${THB(high.cheapest.cost)} ของช่วง ${esc(high.periodLabel)}`
      : `ช่วงนี้ถูกสุดคือ ${esc(active.cheapest.name)} ${THB(active.cheapest.rate, 2)} บาท/หน่วย (${THB(active.cheapest.cost)} ต่อครั้ง)`;
  return `<ul class="assumption-list">
          ${points.map((line) => `<li>${line}</li>`).join('\n          ')}
        </ul>
        <p class="panel-note">${note}</p>`;
}

/** Ranked table: cheapest first, the winner carries the highlight pill. */
export function dcTable(result) {
  if (!result) return '';
  const rows = (result.networks || [])
    .map(
      (network) => `<tr${network.isCheapest ? ' class="highlight"' : ''}>
              <th scope="row" class="row-label">${formatNumber(network.rank)}. ${esc(network.name)}<span class="cell-note">${esc(network.operator)} · ${esc(network.power)}</span></th>
              <td>${THB(network.rate, 2)}<span class="cell-note">${esc(result.periodLabel)}</span></td>
              <td>${THB(network.cost)}</td>
              <td>${THB(network.costPerKm, 2)}</td>
              <td>${formatNumber(network.minutes)} นาที</td>
              <td>${network.isCheapest ? '<span class="pill ev">คุ้มสุดช่วงนี้</span>' : '<span class="small muted">—</span>'}</td>
            </tr>`,
    )
    .join('\n            ');
  return `<p class="table-note">เรียงจากถูกไปแพง · ${esc(result.periodLabel)} · ${formatNumber(result.startSoc)}→${formatNumber(result.targetSoc)}% · ${formatNumber(result.energyFromGridKwh, 1)} kWh ที่มิเตอร์ · ราคาเป็นค่าประมาณ ตรวจในแอปอีกครั้ง</p>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">เครือข่าย</th>
              <th scope="col">บาท/หน่วย</th>
              <th scope="col">ต่อครั้ง</th>
              <th scope="col">บาท/กม.</th>
              <th scope="col">เวลา</th>
              <th scope="col">หมายเหตุ</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      </div>
      <p class="small muted">${esc(result.tariffNote)}</p>`;
}

/* ------------------------------------------------------------------ */
/* v4 Wave 2 — used EV & battery SoH calculator                       */
/* ------------------------------------------------------------------ */

/** Verdict markup above the five-year table. */
export function usedEvVerdictInner(result) {
  if (!result) return '';
  const verdict = result.verdict || {};
  const used = result.used || {};
  const brandNew = result.new || {};
  const diffNew = Math.max(0, Math.round(Number(result.differenceVsNew) || 0));
  const newWins = Number(brandNew.total) <= Number(result.ice?.total);
  const headline =
    verdict.code === 'used'
      ? `มือสอง ${THB(used.price)} ประหยัดกว่าป้ายแดง ${THB(diffNew)} ใน ${result.years} ปี`
      : verdict.code === 'risk'
        ? `SoH ${formatNumber(result.soh)}% + วารันตีเหลือ ${formatNumber(result.warrantyYears, 0)} ปี ต้องเผื่อค่าความเสี่ยง ${THB(result.battery?.buffer)}`
        : newWins
          ? `ป้ายแดง ${THB(brandNew.price)} คุ้มกว่าคันนี้ที่ราคา ${THB(used.price)}`
          : `${result.iceName} ${THB(result.ice?.price)} คุ้มกว่าคันมือสองที่ราคา ${THB(used.price)}`;
  const metrics = [
    {
      label: 'ระยะจริงตาม SoH',
      value: `${formatNumber(result.realRangeKm)} กม.`,
      note: `${formatNumber(result.soh)}% ของ ${formatNumber(result.newRangeKm)} กม.`,
      tone: result.soh >= 85 ? 'ev' : 'ice',
    },
    {
      label: `ต้นทุนสุทธิ ${result.years} ปี (มือสอง)`,
      value: THB(used.total),
      note: 'รวมค่าเสื่อมและความเสี่ยงแบต',
      tone: '',
    },
    {
      label: 'ต่างจากป้ายแดง',
      value: diffNew > 0 ? `${THB(diffNew)} ถูกกว่า` : 'ใกล้เคียงกัน',
      note: `ป้ายแดง ${THB(brandNew.total)} · ${esc(result.iceName)} ${THB(result.ice?.total)}`,
      tone: diffNew > 0 ? 'ev' : 'tie',
    },
  ];
  return `<p class="verdict-kicker">ผลวิเคราะห์ ${result.years} ปี · ${formatNumber(result.annualKm)} กม./ปี · ${esc(result.lifestyle?.shortLabel)}</p>
        <span class="verdict-pill ${verdict.tone || 'tie'}">${esc(verdict.label)}</span>
        <h2>${esc(headline)}</h2>
        <p class="verdict-summary">${esc(verdict.summary)}</p>
        ${metricStrip(metrics)}
        <ul class="verdict-reasons">
          ${(verdict.reasons || []).map((line) => `<li>${esc(line)}</li>`).join('\n          ')}
        </ul>`;
}

export function usedEvKpis(result) {
  if (!result) return '';
  const battery = result.battery || {};
  const used = result.used || {};
  const savingIce = Math.round(Number(result.savingVsIce) || 0);
  return kpiGrid([
    {
      label: 'SoH ปัจจุบัน',
      value: `${formatNumber(result.soh)}%`,
      note: `ระยะหายไป ${formatNumber(result.rangeLossKm)} กม. จากตอนใหม่`,
      tone: result.soh >= 85 ? 'ev' : 'ice',
    },
    {
      label: 'ต้นทุนสุทธิ 5 ปี',
      value: THB(used.total),
      note: `เฉลี่ย ${THB(used.perMonth)}/เดือน`,
      tone: 'ev',
    },
    {
      label: 'เทียบรถน้ำมัน/ไฮบริด',
      value: savingIce >= 0 ? `${THB(savingIce)} ถูกกว่า` : `${THB(-savingIce)} แพงกว่า`,
      note: `${esc(result.iceName)} 5 ปี ${THB(result.ice?.total)}`,
      tone: savingIce >= 0 ? 'ev' : 'ice',
    },
    {
      label: 'เผื่อความเสี่ยงแบต',
      value: battery.applies ? THB(battery.buffer) : 'ยังไม่ต้องเผื่อ',
      note: battery.applies
        ? `โอกาส ${formatNumber(battery.riskProbabilityPct)}% · เปลี่ยนแบต ${THB(battery.replacementCost)}`
        : 'วารันตีครอบคลุมและ SoH ตั้งแต่ 85%',
      tone: battery.applies ? 'ice' : '',
    },
    {
      label: 'ค่าไฟต่อปี',
      value: THB(result.energyYear),
      note: `${formatNumber(result.kwhPerYear)} kWh/ปี`,
      tone: '',
    },
  ]);
}

/** Five-year breakdown: used vs brand new vs the ICE/HEV benchmark. */
export function usedEvTable(result) {
  if (!result) return '';
  const used = result.used || {};
  const brandNew = result.new || {};
  const ice = result.ice || {};
  const years = Number(result.years) || 5;
  const money = (value) => THB(value);
  const rows = [
    ['ราคาเริ่มต้น', money(used.price), money(brandNew.price), money(ice.price)],
    [
      `ค่าเสื่อม ${years} ปี`,
      money(used.depreciation),
      money(brandNew.depreciation),
      money(ice.depreciation),
    ],
    ['ค่าไฟ', money(used.energy), money(brandNew.energy), money(ice.energy)],
    [
      'ค่าบำรุงรักษา',
      money(used.maintenance),
      money(brandNew.maintenance),
      money(ice.maintenance),
    ],
    ['เบี้ยประกัน', money(used.insurance), money(brandNew.insurance), money(ice.insurance)],
    ['ภาษีรถประจำปี', money(used.roadTax), money(brandNew.roadTax), money(ice.roadTax)],
    ['ติดตั้ง wallbox / TOU', money(used.install), money(brandNew.install), money(ice.install)],
    ['เผื่อความเสี่ยงแบต', money(used.batteryBuffer), money(brandNew.batteryBuffer), '—'],
  ];
  const totals = [used.total, brandNew.total, ice.total];
  const best = Math.min(...totals.map((value) => Number(value) || 0));
  const totalCells = totals
    .map(
      (value) =>
        `<td class="${Number(value) === best ? 'win' : ''}">${THB(value)}</td>`,
    )
    .join('');
  return `<p class="table-note">${esc(result.evModel?.name)} · มือสอง ${formatNumber(result.soh)}% SoH อายุ ${formatNumber(result.ageYears, 1)} ปี · ${formatNumber(result.annualKm)} กม./ปี · ${years} ปี · ${esc(result.lifestyle?.shortLabel)}</p>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">รายการ (${years} ปี)</th>
              <th scope="col">EV มือสอง</th>
              <th scope="col">EV ป้ายแดง</th>
              <th scope="col">${esc(result.iceName)}</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (cells) =>
                  `<tr>${cells
                    .map((cell, index) =>
                      index === 0
                        ? `<th scope="row" class="row-label">${esc(cell)}</th>`
                        : `<td>${esc(cell)}</td>`,
                    )
                    .join('')}</tr>`,
              )
              .join('\n            ')}
            <tr class="highlight">
              <th scope="row" class="row-label">ต้นทุนสุทธิ ${years} ปี</th>
              ${totalCells}
            </tr>
            <tr>
              <th scope="row" class="row-label">เฉลี่ยต่อเดือน</th>
              <td>${THB(used.perMonth)}</td>
              <td>${THB(brandNew.perMonth)}</td>
              <td>${THB(ice.perMonth)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="small muted">ค่าเสื่อมของรถมือสองคิดจากเส้นค่าเสื่อมชุดเดียวกับทั้งเว็บ: มูลค่าที่จะขายต่อในอีก ${years} ปี ลบจากราคาที่คุณจ่ายจริงวันนี้ — ไม่ใช่ราคาป้ายแดง</p>`;
}

/* ------------------------------------------------------------------ */
/* plain-text summary for LINE                                        */
/* ------------------------------------------------------------------ */

/**
 * Ready-to-paste Thai decision summary. Plain text, no markdown, no emoji —
 * the receiver sees the same numbers as the page.
 */
export function lineSummary(result, url = '') {
  if (!result) return '';
  const verdict = buildVerdict(result);
  const ev = result.ev || {};
  const ice = result.ice || {};
  const evName = ev.name || 'รถ EV';
  const iceName = ice.name || 'รถน้ำมัน';
  const years = Number(result.years) || 10;
  const annualKm = Number(result.annualKm) || 0;
  const mode =
    result.paymentMode === 'loan'
      ? `ซื้อผ่อน ${formatNumber(result.finance?.loanYears ?? 5, 0)} ปี`
      : 'ซื้อสด';
  const lifestyle = result.lifestyle?.shortLabel || '';
  const monthlyEv = Math.round(Number(result.monthlyTotalEv) || 0);
  const monthlyIce = Math.round(Number(result.monthlyTotalIce) || 0);
  const gap = monthlyIce - monthlyEv;
  const gapText =
    gap > 0 ? `EV ถูกกว่า ${formatThb(gap)}` : gap < 0 ? `EV แพงกว่า ${formatThb(-gap)}` : 'ใกล้เคียงกัน';
  const lines = [
    `สรุปตัดสินใจ: ${evName} vs ${iceName}`,
    `${formatNumber(annualKm)} กม./ปี · ${years} ปี · ${mode}${lifestyle ? ` · ${lifestyle}` : ''}`,
    `ผลวิเคราะห์: ${verdict.label} — ${verdict.title}`,
    `รายจ่ายต่อเดือน: EV ${formatThb(monthlyEv)} · ${iceName} ${formatThb(monthlyIce)} (${gapText})`,
    `จุดคุ้มทุน: ${breakEvenText(result)}`,
    `${result.resale?.included === false ? 'ต่างกันรวม' : 'ต่างกันสุทธิ'} ${years} ปี: ${describeSaving(result.difference)}`,
    url ? `ลิงก์คำนวณ: ${url}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}
