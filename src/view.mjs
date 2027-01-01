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
  verdictFor,
  describeSaving,
  calcRoadTrip,
  calcEvVsEvRoadTrip,
  roadTripFor,
  THAI_ROAD_TRIPS,
  FUEL_PRICES,
  FINANCE,
  HOME_CHARGE_EFFICIENCY,
  DC_CHARGE_EFFICIENCY,
  EV_EV_TIE_THRESHOLD,
} from './calc.mjs';

export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);

/**
 * Wordbook for a result.
 *
 * EV-vs-EV comparisons reuse the whole EV-vs-ICE render pipeline (same tables,
 * same chart, same share card), so every label that used to say "EV" / "น้ำมัน"
 * is read from here instead of being typed into the markup. That is what keeps
 * the EV-vs-EV mode free of leaked "น้ำมัน" wording without a second renderer.
 */
export function carLabels(result) {
  const evEv = result?.mode === 'ev-ev';
  const aName = result?.ev?.name || 'รถ EV';
  const bName = result?.ice?.name || (evEv ? 'EV คันที่ 2' : 'รถน้ำมัน / ไฮบริด');
  return {
    evEv,
    aName,
    bName,
    aTag: evEv ? 'EV 1' : 'EV',
    bTag: evEv ? 'EV 2' : 'น้ำมัน',
    aWord: evEv ? 'EV คันที่ 1' : 'EV',
    bWord: evEv ? 'EV คันที่ 2' : 'รถน้ำมัน',
    energyWord: evEv ? 'ค่าไฟ' : 'ค่าน้ำมัน',
    energyShort: evEv ? 'ค่าไฟ' : 'ค่าไฟ/น้ำมัน',
  };
}

/** True when this result compares two electric cars. */
export const isEvEv = (result) => result?.mode === 'ev-ev';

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

/** Compact payback for the sticky phone bar: "2 ปี 9 ด." instead of "2 ปี 9 เดือน". */
export function shortBreakEven(result) {
  if (!result) return '';
  if (result.breakEven) {
    const months = Math.max(0, Math.round(Number(result.breakEven.totalMonths) || 0));
    const years = Math.floor(months / 12);
    const rest = months % 12;
    if (years <= 0) return `${rest} ด.`;
    return rest > 0 ? `${years} ปี ${rest} ด.` : `${years} ปี`;
  }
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
  const label = carLabels(result);
  const years = Number(result.years) || 10;
  const monthlyGap =
    Math.round(Number(result.monthlyTotalIce) || 0) - Math.round(Number(result.monthlyTotalEv) || 0);
  const netGap = Math.round(Number(result.difference) || 0);
  const includedResale = result.resale?.included !== false;
  const prefix = (tag) => (label.evEv || tag === 'EV' ? `${tag} ` : tag);

  /* 1 — payback (EV-vs-ICE) or real-world range & DC speed (EV-vs-EV) */
  let paybackValue;
  let paybackNote;
  let paybackTone = '';
  if (result.breakEven) {
    paybackValue = result.breakEven.label;
    paybackNote = 'นับจากวันออกรถ';
  } else if (result.breakEvenReason === 'ev-cheaper-day-0') {
    paybackValue = label.evEv ? `${label.aTag} ถูกกว่าตั้งแต่ต้น` : 'EV ถูกกว่าตั้งแต่ต้น';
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
      ? `${prefix(label.aTag)}ถูกกว่า ${THB(monthlyGap)}`
      : monthlyGap < 0
        ? `${prefix(label.bTag)}ถูกกว่า ${THB(-monthlyGap)}`
        : 'ใกล้เคียงกัน';

  /* 3 — net gap over the horizon */
  const netValue =
    netGap > 0
      ? `${prefix(label.aTag)}ถูกกว่า ${THB(netGap)}`
      : netGap < 0
        ? `${prefix(label.bTag)}ถูกกว่า ${THB(-netGap)}`
        : 'ใกล้เคียงกัน';

  const netMetric = {
    label: includedResale ? `ต่างกันสุทธิ ${years} ปี` : `ต่างกันรวม ${years} ปี`,
    value: netValue,
    note: includedResale ? 'หลังหักราคาขายต่อ' : 'ไม่รวมราคาขายต่อ',
    tone: netGap > 0 ? 'ev' : netGap < 0 ? 'ice' : 'tie',
  };
  const monthlyMetric = {
    label: 'รายจ่ายต่อเดือน',
    value: monthlyValue,
    note: 'เฉลี่ยรวมทุกค่าใช้จ่าย',
    tone: monthlyGap > 0 ? 'ev' : monthlyGap < 0 ? 'ice' : 'tie',
  };
  const paybackMetric = {
    label: 'จุดคุ้มทุน',
    value: paybackValue,
    note: paybackNote,
    tone: paybackTone,
  };

  /* Two EVs have no fuel bill to explain — what separates them is how far they
     actually go and how long each one blocks a DC stall. */
  const rangeMetric = {
    label: 'วิ่งจริง & ชาร์จ DC',
    value: `${formatNumber(result.ev?.realWorldRangeKm)} / ${formatNumber(result.ice?.realWorldRangeKm)} กม.`,
    note: `DC 20→80% ${formatNumber(result.ev?.dc20to80Min)} / ${formatNumber(result.ice?.dc20to80Min)} นาที`,
    tone:
      Number(result.ev?.dc20to80Min) === Number(result.ice?.dc20to80Min) &&
      Number(result.ev?.realWorldRangeKm) === Number(result.ice?.realWorldRangeKm)
        ? 'tie'
        : 'ev',
  };

  const metrics = label.evEv
    ? [netMetric, monthlyMetric, rangeMetric]
    : [paybackMetric, monthlyMetric, netMetric];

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
  const label = carLabels(result);
  const evMonthly = Math.max(0, Math.round(Number(result?.monthlyTotalEv) || 0));
  const iceMonthly = Math.max(0, Math.round(Number(result?.monthlyTotalIce) || 0));
  const max = Math.max(evMonthly, iceMonthly, 1);
  const evWidth = Math.max(6, Math.round((evMonthly / max) * 100));
  const iceWidth = Math.max(6, Math.round((iceMonthly / max) * 100));
  const aLabel = label.evEv ? `${label.aTag}` : 'EV';
  const bLabel = label.evEv ? `${label.bTag}` : label.bName;
  const isLoan = result?.paymentMode === 'loan';
  const loanYears = formatNumber(result?.finance?.loanYears ?? 5, 0);
  const energyText = label.evEv ? 'ค่าไฟ' : 'ค่าไฟหรือค่าน้ำมัน';
  const caption = isLoan
    ? `รวมค่างวดผ่อน (${loanYears} ปี) ${energyText} ประกัน และค่าบำรุงรักษาเฉลี่ยต่อเดือน`
    : `รวม${energyText} ประกัน และค่าบำรุงรักษาเฉลี่ยต่อเดือน (ไม่รวมราคารถ)`;
  return `<div class="cashflow" role="group" aria-label="รายจ่ายต่อเดือน">
        <div class="cashflow-row">
          <span class="cashflow-label">${esc(aLabel)}</span>
          <span class="cashflow-track"><span class="cashflow-fill ev" style="width:${evWidth}%"></span></span>
          <span class="cashflow-value">${THB(evMonthly)}</span>
        </div>
        <div class="cashflow-row">
          <span class="cashflow-label">${esc(bLabel)}</span>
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
  const label = carLabels(result);
  const ev = result.ev || {};
  const ice = result.ice || {};
  const iceName = label.bName;
  const years = Number(result.years) || 10;

  /* Two EVs: the three bullets a buyer actually weighs — energy, resale tier,
     and how far / how fast each one really is. Straight from the verdict. */
  if (label.evEv) {
    const verdict = verdictFor(result);
    return verdict.reasons.slice(1, 4);
  }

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

/**
 * Break-even curve host directly under the monthly bars in Tab 1, so the
 * crossing point is visible without opening Tab 2. The yearly tab keeps the
 * full-size chart under its own id — no duplicate DOM ids.
 */
export function breakEvenMini(result) {
  const label = carLabels(result);
  return `<div class="chart-mini">
          <div class="chart-mini-head">
            <p class="chart-mini-title">เส้นต้นทุนสะสม · จุดที่สองเส้นตัดกันคือจุดคุ้มทุน</p>
            <div class="chart-legend chart-legend-mini">
              <span class="legend-item"><span class="legend-dot ev"></span><span data-legend-a>${esc(label.aName)}</span></span>
              <span class="legend-item"><span class="legend-dot ice"></span><span data-legend-b>${esc(label.bName)}</span></span>
            </div>
          </div>
          <div class="chart-mini-host" id="tco-chart-mini" data-chart-mini></div>
        </div>`;
}

export function verdictInner(result) {
  const verdict = verdictFor(result);
  const label = carLabels(result);
  const years = Number(result?.years) || 10;
  const annualKm = Number(result?.annualKm) || 0;
  const modeLabel = result?.paymentMode === 'loan' ? `ซื้อผ่อน ${formatNumber(result?.finance?.loanYears ?? 5, 0)} ปี` : 'ซื้อสด';
  const resaleLabel = result?.resale?.included === false ? 'ไม่หักมูลค่าขายต่อ' : 'หักมูลค่าขายต่อแล้ว';
  const pairLabel = label.evEv ? `EV ชน EV · ${label.aName} vs ${label.bName}` : '';
  return `<p class="verdict-kicker">ผลวิเคราะห์ ${years} ปี · ${formatNumber(annualKm)} กม./ปี · ${esc(modeLabel)} · ${esc(resaleLabel)}${pairLabel ? ` · ${esc(pairLabel)}` : ''}</p>
        <span class="verdict-pill ${verdict.tone}">${esc(verdict.label)}</span>
        <h2>${esc(verdict.title)}</h2>
        <p class="verdict-summary">${esc(verdict.summary)}</p>
        ${heroMetrics(result)}
        ${cashflowBar(result)}
        ${breakEvenMini(result)}
        <ul class="verdict-reasons">
          ${takeaways(result)
            .map((line) => `<li>${esc(line)}</li>`)
            .join('\n          ')}
        </ul>`;
}

/** Full verdict element — used by the pre-rendered shell and by app.js. */
export function verdictCard(result) {
  const tone = verdictFor(result).tone;
  return `<div class="verdict ${tone}">${verdictInner(result)}</div>`;
}

/* ------------------------------------------------------------------ */
/* sticky phone verdict bar (<= 960 px, only while the card is away)   */
/* ------------------------------------------------------------------ */

/**
 * Inner markup of the sticky bar: winner, net gap over the horizon, payback,
 * and one jump button. Same numbers as the verdict card, condensed to 2 lines.
 */
export function mobileVerdictInner(result) {
  if (!result) return '';
  const verdict = verdictFor(result);
  const label = carLabels(result);
  const tone = toneFor(result);
  const cheaper = result.cheaper;
  const car =
    cheaper === 'ev' ? result.ev?.name : cheaper === 'ice' ? result.ice?.name : 'ทั้งสองคัน';
  const gap = Math.round(Number(result.difference) || 0);
  const winnerWord = label.evEv ? `${label.aTag} แพงกว่า` : 'EV แพงกว่า';
  const gapText =
    gap > 0 ? `ถูกกว่า ${THB(gap)}` : gap < 0 ? `${winnerWord} ${THB(-gap)}` : 'ใกล้เคียงกัน';
  const labelText = verdict.tone === 'tie' ? 'สูสีกัน' : verdict.label;
  const extra = label.evEv
    ? `${formatNumber(result.ev?.realWorldRangeKm)} / ${formatNumber(result.ice?.realWorldRangeKm)} กม.`
    : `คุ้มทุน ${shortBreakEven(result)}`;
  return `<p class="mv-head"><span class="mv-pill ${tone}">${esc(labelText)}</span><span class="mv-car">${esc(car)}</span></p>
        <p class="mv-numbers">${esc(gapText)} · ${esc(extra)}</p>
        <button class="mv-cta" type="button" data-mobile-verdict-cta>ดูผลเต็ม <span aria-hidden="true">↓</span></button>`;
}

/** The sticky bar shell — hidden until app.js proves the verdict is off-screen. */
export function mobileVerdictBar(result) {
  return `<div class="mobile-verdict-bar" id="mobile-verdict-bar" data-mobile-verdict role="region" aria-label="สรุปผลแบบเร็ว" hidden>
        <div class="mv-body" id="mobile-verdict-inner">${mobileVerdictInner(result)}</div>
      </div>`;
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

  const promos = result.promos || {};
  rows.push({
    label: 'ราคารถ',
    ev: `${THB(ev.price)}${setupCost > 0 ? `<span class="cell-note">+ติดตั้งที่บ้าน ${THB(setupCost)}</span>` : ''}${
      Number(promos.evCashDiscount) > 0
        ? `<span class="cell-note is-deal">หลังหักส่วนลด ${THB(promos.evCashDiscount)} จากป้าย ${THB(ev.listPrice)}</span>`
        : ''
    }`,
    ice: `${THB(ice.price)}${
      Number(promos.iceCashDiscount) > 0
        ? `<span class="cell-note is-deal">หลังหักส่วนลด ${THB(promos.iceCashDiscount)} จากป้าย ${THB(ice.listPrice)}</span>`
        : ''
    }`,
  });

  /* Showroom promos are money, so they get their own line instead of hiding
     inside the totals. Rendered only when at least one of them is switched on. */
  if (promos.any) {
    const label = carLabels(result);
    const deal = [];
    const insuranceName = label.evEv ? 'ฟรีประกันปีแรก (คันที่ 1)' : 'ฟรีประกันชั้น 1 ปีแรก';
    const insuranceNameB = label.evEv ? 'ฟรีประกันปีแรก (คันที่ 2)' : 'ฟรีประกันชั้น 1 ปีแรก';
    if (promos.freeEvIns1) deal.push(`${insuranceName} ${THB(promos.freeEvInsValue)}`);
    if (promos.freeWallbox) deal.push(`ฟรี Wallbox + ติดตั้ง ${THB(promos.freeWallboxValue)}`);
    const dealB = [];
    if (label.evEv && promos.freeEv2Ins1) dealB.push(`${insuranceNameB} ${THB(promos.freeEv2InsValue)}`);
    if (Number(promos.iceCashDiscount) > 0) {
      dealB.push(`ส่วนลดเงินสด ${label.evEv ? label.bTag : ''} ${THB(promos.iceCashDiscount)}`.replace(/\s+/g, ' '));
    }
    rows.push({
      label: 'โปรจากโชว์รูม',
      labelNote: `รวมเป็นเงิน ${THB(promos.totalValue)}`,
      ev: deal.length
        ? deal.map((line) => `<span class="cell-note is-deal">${esc(line)}</span>`).join('')
        : '<span class="small muted">—</span>',
      ice: dealB.length
        ? dealB.map((line) => `<span class="cell-note is-deal">${esc(line)}</span>`).join('')
        : '<span class="small muted">—</span>',
    });
  }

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

/**
 * The `ต่างกัน` cell. It names the winner instead of leaving the reader to
 * compare two numbers: "EV ถูกกว่า ฿15,318" / "น้ำมันถูกกว่า ฿173,100" /
 * "เท่ากัน". A resale row is won by the higher number, so its wording flips to
 * "ขายต่อสูงกว่า" — the winner always matches the net-cost advantage.
 */
function diffCell(evNum, iceNum, better, format, tags = { a: 'EV', b: 'น้ำมัน' }) {
  const gap = Math.abs(iceNum - evNum);
  if (!Number.isFinite(gap) || gap < 0.005) return { cls: 'diff-tie', text: 'เท่ากัน' };
  if (better !== 'lower' && better !== 'higher') return { cls: 'diff-tie', text: `ต่าง ${format(gap)}` };
  const evWins = better === 'higher' ? evNum > iceNum : evNum < iceNum;
  const verb = better === 'higher' ? 'ขายต่อสูงกว่า' : 'ถูกกว่า';
  const who = evWins ? tags.a : tags.b;
  return {
    cls: evWins ? 'diff-ev' : 'diff-ice',
    text: `${who}${who.startsWith('EV') ? ' ' : ''}${verb} ${format(gap)}`,
  };
}

function row(
  label,
  evValue,
  iceValue,
  { format = THB, cls = '', better = 'none', tags = { a: 'EV', b: 'น้ำมัน' } } = {},
) {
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
  const diff = diffCell(evNum, iceNum, better, format, tags);
  return `<tr class="${cls}">
          <th scope="row" class="row-label">${esc(label)}</th>
          <td class="${evClass}">${esc(format(evNum))}</td>
          <td class="${iceClass}">${esc(format(iceNum))}</td>
          <td class="diff ${diff.cls}">${esc(diff.text)}</td>
        </tr>`;
}

export function tcoTable(result) {
  if (!result) return '';
  const label = carLabels(result);
  const ev = result.ev || {};
  const ice = result.ice || {};
  const isLoan = result.paymentMode === 'loan';
  const name = label.bName;
  const tags = { a: label.aTag, b: label.bTag };
  const line = (rowLabel, a, b, opts = {}) => row(rowLabel, a, b, { ...opts, tags });
  const rows = [];

  if (isLoan) {
    rows.push(line('เงินดาวน์', ev.downPayment, ice.downPayment));
    rows.push(line('ยอดจัดไฟแนนซ์', ev.financed, ice.financed));
    rows.push(line('ค่างวดต่อเดือน', ev.monthlyPayment, ice.monthlyPayment, { better: 'lower' }));
    rows.push(line(`ดอกเบี้ยรวมที่จ่ายใน ${result.years} ปี`, ev.interestPaid, ice.interestPaid, { better: 'lower' }));
  } else {
    rows.push(line('ราคารถ (ซื้อสด)', ev.price, ice.price, { cls: 'highlight', better: 'lower' }));
  }
  rows.push(line(`ค่าไฟ${label.evEv ? '' : ' / ค่าน้ำมัน'} ต่อปี`, ev.energyPerYear, ice.energyPerYear, { better: 'lower' }));
  rows.push(line('เบี้ยประกัน ต่อปี', ev.insurancePerYear, ice.insurancePerYear, { better: 'lower' }));
  rows.push(line('ค่าบำรุงรักษา ต่อปี', ev.maintenancePerYear, ice.maintenancePerYear, { better: 'lower' }));
  rows.push(line('ภาษีรถประจำปี (ป้ายภาษี)', ev.roadTaxPerYear, ice.roadTaxPerYear, { better: 'lower' }));
  rows.push(line('จ่ายจริงต่อเดือน (รวมค่างวด)', result.monthlyTotalEv, result.monthlyTotalIce, { cls: 'highlight', better: 'lower' }));
  rows.push(line('ต้นทุนสะสมก่อนหักมูลค่าขายต่อ', result.grossTco?.ev, result.grossTco?.ice, { better: 'lower' }));
  if (result.resale?.included !== false) {
    rows.push(line('มูลค่าขายต่อโดยประมาณ', ev.resaleValue, ice.resaleValue, { better: 'higher' }));
    rows.push(line(`ต้นทุนสุทธิหลังหักมูลค่าขายต่อ (${result.years} ปี)`, result.netCostEv, result.netCostIce, { cls: 'highlight', better: 'lower' }));
  }
  rows.push(line('ต้นทุนต่อ กม. (ไม่รวมราคารถ)', ev.costPerKm, ice.costPerKm, { format: (v) => THB(v, 2), better: 'lower' }));
  rows.push(line('ต้นทุนรวมต่อ กม.', ev.totalPerKm, ice.totalPerKm, { format: (v) => THB(v, 2), better: 'lower' }));

  const homeNote =
    result.resale?.included === false
      ? 'ตารางนี้ยังไม่หักมูลค่าขายต่อ'
      : `หักมูลค่าขายต่อปีที่ ${result.years} แล้ว (${ev.name} ${pct(ev.resalePct)} · ${name} ${pct(ice.resalePct)})`;

  return `<p class="table-note">${esc(ev.name)} เทียบ ${esc(name)} · ${formatNumber(result.annualKm)} กม./ปี · ${result.years} ปี · ${esc(homeNote)}</p>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">รายการ</th>
              <th scope="col">${esc(result.mode === 'ev-ev' ? `${ev.name} (EV 1)` : ev.name)}</th>
              <th scope="col">${esc(result.mode === 'ev-ev' ? `${name} (EV 2)` : name)}</th>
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
/* Tab 2 "สมมติฐานที่ใช้" — derived from the live result               */
/* ------------------------------------------------------------------ */

/**
 * The assumption list under the 10-year chart.
 *
 * Every line that can move is read from `result`, never from a frozen constant:
 * the 5-year resale tiers of the two selected cars (brand tiers and typed
 * overrides both land in `result.resale`), the flat loan rates actually used
 * (`0%` campaign included, or the standard rates in cash mode), the electricity
 * rate actually paid (`฿5.50` for a condo, or the buyer's own `฿6.50`), and the
 * showroom promos that are switched on. The remaining lines are genuine
 * model-wide facts (charging losses, wallbox cost, road tax, tyres).
 */
export function assumptionsInner(result) {
  if (!result) return '';
  const label = carLabels(result);
  const ev = result.ev || {};
  const ice = result.ice || {};
  const evName = label.aName;
  const iceName = label.bName;
  const resale = result.resale || {};
  const finance = result.finance || {};
  const promos = result.promos || {};
  const rate = result.electricityRate || {};
  const tariffs = result.tariffs || {};
  const lifestyle = result.lifestyle || {};
  const isLoan = result.paymentMode === 'loan';
  const items = [];

  /* 1. Electricity actually paid, with the preset that produced it. */
  const effectiveRate = Number(rate.effective);
  const rateText = Number.isFinite(effectiveRate) ? THB(effectiveRate, 2) : '—';
  const rateSource = rate.overridden ? 'กรอกเองในใบเสนอราคา' : 'ค่ามาตรฐานตามรูปแบบที่เลือก';
  items.push(
    `ค่าไฟที่ใช้: <strong>${esc(lifestyle.label || 'ที่เลือก')} ${rateText}/หน่วย</strong> (${rateSource}) · TOU off-peak ${THB(tariffs.offPeak, 2)} · มิเตอร์ปกติ ${THB(tariffs.normal, 2)} · DC สาธารณะ ${THB(tariffs.publicDc, 2)} บาท/kWh`,
  );

  /* 2. The second column's energy basis: a fuel price for an ICE, a real
     consumption figure for the second EV. */
  if (label.evEv) {
    items.push(
      `อัตราสิ้นเปลืองที่ใช้: <strong>${esc(evName)} ${formatNumber(ev.efficiencyKwhPer100km, 1)} · ${esc(
        iceName,
      )} ${formatNumber(ice.efficiencyKwhPer100km, 1)} kWh/100 กม.</strong> · แบต ${formatNumber(
        ev.batteryKwh,
        1,
      )} / ${formatNumber(ice.batteryKwh, 1)} kWh · DC ${formatNumber(
        ev.dcChargingKw,
      )} / ${formatNumber(ice.dcChargingKw)} kW (ชาร์จ 20→80% ${formatNumber(
        ev.dc20to80Min,
      )} / ${formatNumber(ice.dc20to80Min)} นาที)`,
    );
  } else {
    const fuelPrice = Number(ice.fuelPrice ?? FUEL_PRICES[ice.fuelType] ?? FUEL_PRICES['Gasohol 91']);
    const fuelName = ice.fuelType || 'Gasohol 91';
    const fuelDefault = Number(FUEL_PRICES[fuelName] ?? FUEL_PRICES['Gasohol 91']);
    const fuelNote = Math.abs(fuelPrice - fuelDefault) > 0.001 ? ' (กรอกเอง)' : '';
    items.push(`ราคาน้ำมัน ${esc(fuelName)} ที่ใช้ ${THB(fuelPrice, 2)} บาท/ลิตร${fuelNote}`);
  }

  /* 3. Charging losses — a property of the model, not of the car. */
  items.push(
    `สูญเสียตอนชาร์จบ้าน ~${formatNumber((1 - HOME_CHARGE_EFFICIENCY) * 100)}% · DC ~${formatNumber(
      (1 - DC_CHARGE_EFFICIENCY) * 100,
    )}%`,
  );

  /* 4. Flat loan rates: the live ones in loan mode, the standards in cash mode. */
  const rateA = formatNumber(finance.evInterestRate, 2);
  const rateB = formatNumber(finance.iceInterestRate, 2);
  const tagA = label.evEv ? label.aTag : 'EV';
  const tagB = label.evEv ? label.bTag : 'น้ำมัน';
  if (isLoan) {
    items.push(
      `ดอกเบี้ย flat rate ที่ใช้: <strong>${esc(tagA)} ${rateA}% · ${esc(tagB)} ${rateB}% ต่อปี</strong> เงินดาวน์ ${formatNumber(finance.downPaymentPct, 0)}% ผ่อน ${formatNumber(
        finance.loanYears ?? 5,
        0,
      )} ปี`,
    );
  } else {
    items.push(
      `โหมดซื้อสด: ไม่คิดดอกเบี้ย · ถ้าเปลี่ยนเป็นซื้อผ่อน ค่ามาตรฐานคือ ${esc(tagA)} ${formatNumber(
        FINANCE.evInterestRate,
        2,
      )}% · ${esc(tagB)} ${formatNumber(
        label.evEv ? FINANCE.evInterestRate : FINANCE.iceInterestRate,
        2,
      )}% ต่อปี`,
    );
  }

  /* 5. Resale tiers of exactly these two cars. */
  if (resale.included === false) {
    items.push(
      `ยังไม่หักมูลค่าขายต่อ (ปิดสวิตช์ไว้) · ค่ามาตรฐานคือ ${esc(evName)} ${formatNumber(resale.evPctAt5Yr, 0)}% และ ${esc(
        iceName,
      )} ${formatNumber(resale.icePctAt5Yr, 0)}% ที่ปีที่ 5`,
    );
  } else {
    items.push(
      `มูลค่าขายต่อปีที่ 5: <strong>${esc(evName)} ${formatNumber(resale.evPctAt5Yr, 0)}% · ${esc(iceName)} ${formatNumber(
        resale.icePctAt5Yr,
        0,
      )}%</strong> (ปีที่ 10: ${formatNumber(resale.evPctAt10Yr, 0)}% · ${formatNumber(
        resale.icePctAt10Yr,
        0,
      )}%) ตามแบรนด์ แล้วค่อย ๆ ลดลงตามอายุ`,
    );
  }

  /* 6. Showroom promos that are actually switched on. */
  const deals = [];
  if (promos.freeEvIns1) {
    deals.push(
      `ฟรีประกัน${label.evEv ? 'ปีแรก (คันที่ 1)' : 'ชั้น 1 ปีแรก'} ${THB(promos.freeEvInsValue)}`,
    );
  }
  if (promos.freeEv2Ins1) {
    deals.push(`ฟรีประกันปีแรก (คันที่ 2) ${THB(promos.freeEv2InsValue)}`);
  }
  if (promos.freeWallbox) deals.push(`ฟรี Wallbox + ติดตั้ง ${THB(promos.freeWallboxValue)}`);
  if (Number(promos.evCashDiscount) > 0) {
    deals.push(`ส่วนลดเงินสด ${label.evEv ? label.aTag : 'EV'} ${THB(promos.evCashDiscount)}`);
  }
  if (Number(promos.iceCashDiscount) > 0) {
    deals.push(`ส่วนลดเงินสด ${esc(iceName)} ${THB(promos.iceCashDiscount)}`);
  }
  items.push(
    deals.length
      ? `โปรจากโชว์รูมที่เปิดอยู่: ${deals.map((line) => `<strong>${esc(line)}</strong>`).join(' · ')} (รวม ${THB(
          promos.totalValue,
        )})`
      : 'ยังไม่เปิดโปรจากโชว์รูม — ราคาที่ใช้คือราคาป้าย ไม่รวมของแถมรายเดือน',
  );

  /* 7. Wallbox / TOU meter, including the promo that zeroes it. */
  const setupStandard = Number(result.homeSetupCostStandard) || 0;
  const setupPaid = Number(result.homeSetupCost) || 0;
  const setupText =
    setupPaid === 0
      ? 'ค่า wallbox + มิเตอร์ TOU 0 บาท (ฟรีหรือคอนโด)'
      : setupPaid === setupStandard
        ? `ค่า wallbox + มิเตอร์ TOU ${THB(setupPaid)} (บ้านมิเตอร์ปกติ ฿15,000 · คอนโด 0 บาท)`
        : `ค่า wallbox + มิเตอร์ TOU ${THB(setupPaid)} จากมาตรฐาน ${THB(setupStandard)} (บ้านมิเตอร์ปกติ ฿15,000 · คอนโด 0 บาท)`;
  items.push(setupText);

  items.push(
    label.evEv
      ? 'ภาษีรถประจำปี (ป้ายภาษี) คิดตามขนาดมอเตอร์จริงของทั้งสองคัน: EV 250–600 บาท และถูกรวมในค่าใช้จ่ายต่อปีแล้ว'
      : 'ภาษีรถประจำปี (ป้ายภาษี) คิดตามขนาดมอเตอร์หรือเครื่องยนต์จริง: EV 250–600 บาท · รถน้ำมัน/ไฮบริด 1,200–4,500 บาท และถูกรวมในค่าใช้จ่ายต่อปีแล้ว',
  );
  items.push(
    label.evEv
      ? 'ยาง EV เปลี่ยนทุก ~40,000–50,000 กม. — ตารางนี้ยังไม่คิดค่ายาง ควรเผื่อไว้ชุดละ 20,000–30,000 บาท'
      : 'ยาง EV เปลี่ยนทุก ~40,000–50,000 กม. และราคาสูงกว่ายางรถน้ำมันประมาณ 20–30% — ตารางนี้ยังไม่คิดค่ายาง ควรเผื่อไว้ชุดละ 20,000–30,000 บาท',
  );

  return `<ul class="assumption-list">\n          ${items
    .map((line) => `<li>${line}</li>`)
    .join('\n          ')}\n        </ul>`;
}

/* ------------------------------------------------------------------ */
/* EV real-world usability card                                       */
/* ------------------------------------------------------------------ */

export function rangeCard(result) {
  const label = carLabels(result);
  const ev = result?.ev || {};
  const monthlyKm = (Number(result?.annualKm) || 0) / 12;
  const perKm = monthlyKm > 0 && Number(ev.energyPerMonth) > 0 ? ev.energyPerMonth / monthlyKm : 0;
  const range = Math.round(Number(ev.realWorldRangeKm) || 0);
  const dcMin = Math.round(Number(ev.dc20to80Min) || 0);

  /* Two EVs: the card becomes a straight range / DC speed comparison. */
  if (label.evEv) {
    const other = result?.ice || {};
    return `<div class="card usability" id="tco-usability">
        <div class="card-head">
          <div>
            <h3 class="card-title">ใช้จริงได้ไกลแค่ไหน · EV ชน EV</h3>
            <p class="card-sub">${esc(label.aName)} ${formatNumber(ev.batteryKwh, 1)} kWh · ${esc(
              label.bName,
            )} ${formatNumber(other.batteryKwh, 1)} kWh</p>
          </div>
        </div>
        <dl class="stat-row">
          <div class="stat"><dt>ระยะทางใช้จริง (80% ทางหลวง)</dt><dd>${formatNumber(range)} / ${formatNumber(
            other.realWorldRangeKm,
          )} กม.</dd></div>
          <div class="stat"><dt>ชาร์จ DC 20→80%</dt><dd>${formatNumber(dcMin)} / ${formatNumber(
            other.dc20to80Min,
          )} นาที</dd></div>
          <div class="stat"><dt>กำลังชาร์จ DC สูงสุด</dt><dd>${formatNumber(ev.dcChargingKw)} / ${formatNumber(
            other.dcChargingKw,
          )} kW</dd></div>
        </dl>
        <p class="panel-note">ระยะทางคิดจาก 85% ของอัตราสิ้นเปลืองในห้องทดลอง — วิ่งทางหลวง 110 กม./ชม. จริงจะได้น้อยกว่านี้อีก และเวลา DC คิดเผื่อการลดกำลังไฟช่วงท้ายแบตเตอรี่แล้ว</p>
      </div>`;
  }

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
 *
 * Every route stores its true ONE-WAY distance; the ไป-กลับ / ขาเดียว toggle is
 * the single place the trip is doubled, so "พัทยา 300 กม." next to "เชียงใหม่
 * 700 กม." can no longer mean two different things on the same card.
 */
export function roadTripInner(result, { routeId, fuelPrice, roundTrip = true, customKm = 0 } = {}) {
  const trip = calcRoadTrip({
    ev: result?.ev,
    ice: result?.ice,
    routeId,
    fuelPrice,
    roundTrip,
    customKm,
  });
  const activeId = trip.routeId;
  const saving = Math.round(Number(trip.tripSaving) || 0);
  const tone = saving > 0 ? 'ev' : saving < 0 ? 'ice' : 'tie';
  const pills = THAI_ROAD_TRIPS.map(
    (route) =>
      `<button type="button" class="route-pill${route.id === activeId && !trip.customKm ? ' is-active' : ''}" data-route-btn="${esc(route.id)}" aria-pressed="${route.id === activeId && !trip.customKm ? 'true' : 'false'}">${esc(route.shortLabel)} <span>${formatNumber(route.distanceKm)} กม.</span></button>`,
  ).join('\n          ');
  const stopCell =
    trip.stops <= 0
      ? 'ไม่ต้องแวะ'
      : `${formatNumber(trip.stops)} ครั้ง · ${formatNumber(trip.chargeMinutes)} นาที`;
  const modeButton = (value, label, active) =>
    `<label><input type="radio" name="trip-mode" data-trip-mode value="${value}"${active ? ' checked' : ''}><span>${esc(label)}</span></label>`;
  const customHint =
    trip.customKm > 0
      ? `ใช้ ${formatNumber(trip.oneWayKm)} กม. ขาเดียว × ${trip.roundTrip ? 2 : 1} = ${formatNumber(trip.distanceKm)} กม. (${esc(trip.tripLabel)})`
      : 'เว้นว่างเพื่อใช้ระยะทางของเส้นทางที่เลือก (นับขาเดียว)';
  return `<div class="card-head">
          <div>
            <h3 class="card-title">จำลองทริปออกต่างจังหวัดจริง</h3>
            <p class="card-sub">${esc(trip.route.label)} · ${formatNumber(trip.distanceKm)} กม. (${esc(trip.tripLabel)}) · ${esc(trip.ev.name)}</p>
          </div>
          <span class="pill ${tone}">${esc(stopsLabel(trip.stops))}</span>
        </div>
        <div class="route-pills" role="group" aria-label="เลือกเส้นทางทริป">
          ${pills}
        </div>
        <div class="trip-controls">
          <div class="field">
            <span class="label">รูปแบบการเดินทาง</span>
            <div class="segmented" data-trip-mode-group role="radiogroup" aria-label="ไป-กลับหรือขาเดียว">
              ${modeButton('round', 'ไป-กลับ (×2)', trip.roundTrip)}
              ${modeButton('one', 'ขาเดียว', !trip.roundTrip)}
            </div>
          </div>
          <div class="field">
            <label class="label" for="trip-custom-km">กำหนดระยะทางเอง (กม.)</label>
            <input type="number" id="trip-custom-km" data-trip-km inputmode="numeric" min="50" max="2000" step="10" value="${trip.customKm ? formatNumber(trip.oneWayKm) : ''}" placeholder="50–2000" aria-describedby="trip-custom-hint">
            <span class="field-hint" id="trip-custom-hint">${customHint}</span>
          </div>
        </div>
        <dl class="stat-row">
          <div class="stat"><dt>จุดแวะชาร์จ DC</dt><dd>${esc(stopCell)}</dd></div>
          <div class="stat"><dt>ค่าไฟทริปนี้ (EV)</dt><dd>${THB(trip.evTripCost)}</dd></div>
          <div class="stat"><dt>ค่าน้ำมันทริปนี้</dt><dd>${THB(trip.iceTripCost)}</dd></div>
          <div class="stat"><dt>${saving >= 0 ? 'EV ประหยัด' : 'EV แพงกว่า'}</dt><dd>${THB(Math.abs(saving))}</dd></div>
        </dl>
        <p class="panel-note">ระยะทางทริป ${formatNumber(trip.distanceKm)} กม. (${esc(trip.tripLabel)}) · วิ่งจริง ~${formatNumber(trip.realWorldRangeKm)} กม./ชาร์จ — ออกบ้านเต็มแบตไปได้ ${formatNumber(trip.firstLegKm)} กม. แล้วแวะ DC ทุก ~${formatNumber(trip.nextLegKm)} กม. (ชาร์จ 20→80% ครั้งละ ${formatNumber(trip.dc20to80Min)} นาที) · คิดค่าไฟบ้าน ${formatNumber(trip.homeRate, 2)} และ DC ${formatNumber(trip.publicRate, 2)} บาท/kWh</p>`;
}

/**
 * Tab 3 in `EV ชน EV` mode: both electric cars on the same highway route,
 * side by side — DC stops, total charging minutes, trip electricity, and which
 * car finishes first / costs less.
 *
 * Uses the same `data-route-btn` / `data-trip-mode` / `data-trip-km` hooks as the
 * EV-vs-ICE card, so app.js drives both with one set of listeners.
 */
export function roadTripEvVsEvInner(result, { routeId, roundTrip = true, customKm = 0 } = {}) {
  const trip = calcEvVsEvRoadTrip(result?.ev, result?.ice, { routeId, roundTrip, customKm });
  const a = trip.a;
  const b = trip.b;
  const activeId = trip.routeId;
  const pills = THAI_ROAD_TRIPS.map(
    (route) =>
      `<button type="button" class="route-pill${route.id === activeId && !trip.customKm ? ' is-active' : ''}" data-route-btn="${esc(route.id)}" aria-pressed="${route.id === activeId && !trip.customKm ? 'true' : 'false'}">${esc(route.shortLabel)} <span>${formatNumber(route.distanceKm)} กม.</span></button>`,
  ).join('\n          ');
  const modeButton = (value, label, active) =>
    `<label><input type="radio" name="trip-mode" data-trip-mode value="${value}"${active ? ' checked' : ''}><span>${esc(label)}</span></label>`;
  const customHint =
    trip.customKm > 0
      ? `ใช้ ${formatNumber(trip.oneWayKm)} กม. ขาเดียว × ${trip.roundTrip ? 2 : 1} = ${formatNumber(trip.distanceKm)} กม. (${esc(trip.tripLabel)})`
      : 'เว้นว่างเพื่อใช้ระยะทางของเส้นทางที่เลือก (นับขาเดียว)';
  const stopsCell = (car) =>
    car.stops <= 0 ? 'ไม่ต้องแวะ' : `${formatNumber(car.stops)} ครั้ง`;
  const winnerPill =
    trip.faster === 'tie' && trip.cheaper === 'tie'
      ? 'สองคันพอ ๆ กัน'
      : trip.faster === 'tie'
        ? `${esc(trip.cheaper === 'a' ? a.ev.name : b.ev.name)} ค่าไฟถูกกว่า ${THB(trip.cheaperBy)}`
        : `${esc(trip.faster === 'a' ? a.ev.name : b.ev.name)} ถึงก่อน ${formatNumber(trip.fasterBy)} นาที`;
  const tone = trip.faster === 'tie' ? 'tie' : trip.faster === 'a' ? 'ev' : 'ice';
  return `<div class="card-head">
          <div>
            <h3 class="card-title">จำลองทริปออกต่างจังหวัดจริง · EV ชน EV</h3>
            <p class="card-sub">${esc(trip.route.label)} · ${formatNumber(trip.distanceKm)} กม. (${esc(trip.tripLabel)}) · ${esc(a.ev.name)} vs ${esc(b.ev.name)}</p>
          </div>
          <span class="pill ${tone}">${winnerPill}</span>
        </div>
        <div class="route-pills" role="group" aria-label="เลือกเส้นทางทริป">
          ${pills}
        </div>
        <div class="trip-controls">
          <div class="field">
            <span class="label">รูปแบบการเดินทาง</span>
            <div class="segmented" data-trip-mode-group role="radiogroup" aria-label="ไป-กลับหรือขาเดียว">
              ${modeButton('round', 'ไป-กลับ (×2)', trip.roundTrip)}
              ${modeButton('one', 'ขาเดียว', !trip.roundTrip)}
            </div>
          </div>
          <div class="field">
            <label class="label" for="trip-custom-km">กำหนดระยะทางเอง (กม.)</label>
            <input type="number" id="trip-custom-km" data-trip-km inputmode="numeric" min="50" max="2000" step="10" value="${trip.customKm ? formatNumber(trip.oneWayKm) : ''}" placeholder="50–2000" aria-describedby="trip-custom-hint">
            <span class="field-hint" id="trip-custom-hint">${customHint}</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table trip-compare">
            <thead>
              <tr>
                <th scope="col">รายการ</th>
                <th scope="col">${esc(a.ev.name)}</th>
                <th scope="col">${esc(b.ev.name)}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row" class="row-label">จุดแวะชาร์จ DC</th>
                <td class="${a.stops < b.stops ? 'win' : ''}">${esc(stopsCell(a))}</td>
                <td class="${b.stops < a.stops ? 'win' : ''}">${esc(stopsCell(b))}</td>
              </tr>
              <tr>
                <th scope="row" class="row-label">เวลาชาร์จรวม</th>
                <td class="${a.chargeMinutes < b.chargeMinutes ? 'win' : ''}">${formatNumber(a.chargeMinutes)} นาที</td>
                <td class="${b.chargeMinutes < a.chargeMinutes ? 'win' : ''}">${formatNumber(b.chargeMinutes)} นาที</td>
              </tr>
              <tr>
                <th scope="row" class="row-label">ค่าไฟทริปนี้</th>
                <td class="${a.evTripCost < b.evTripCost ? 'win' : ''}">${THB(a.evTripCost)}</td>
                <td class="${b.evTripCost < a.evTripCost ? 'win' : ''}">${THB(b.evTripCost)}</td>
              </tr>
              <tr>
                <th scope="row" class="row-label">วิ่งจริงต่อการชาร์จ</th>
                <td>${formatNumber(a.realWorldRangeKm)} กม.</td>
                <td>${formatNumber(b.realWorldRangeKm)} กม.</td>
              </tr>
              <tr class="highlight">
                <th scope="row" class="row-label">ใครได้เปรียบบนทริปนี้</th>
                <td colspan="2">${
                  trip.faster === 'tie' && trip.cheaper === 'tie'
                    ? 'เวลาชาร์จและค่าไฟพอ ๆ กัน — เลือกคันที่ขับสบายกว่า'
                    : `${esc(trip.faster === 'tie' ? 'เวลาชาร์จเท่ากัน' : `${trip.faster === 'a' ? a.ev.name : b.ev.name} ถึงก่อน ${formatNumber(trip.fasterBy)} นาที`)} · ${esc(
                        trip.cheaper === 'tie'
                          ? 'ค่าไฟทริปเท่ากัน'
                          : `${trip.cheaper === 'a' ? a.ev.name : b.ev.name} ค่าไฟถูกกว่า ${THB(trip.cheaperBy)}`,
                      )}`
                }</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="panel-note">ระยะทางทริป ${formatNumber(trip.distanceKm)} กม. (${esc(trip.tripLabel)}) · ออกบ้านเต็มแบตไปได้ ${formatNumber(a.firstLegKm)} กม. (${esc(a.ev.name)}) และ ${formatNumber(b.firstLegKm)} กม. (${esc(b.ev.name)}) แล้วแวะ DC ทุก ~65% ของระยะวิ่งจริง · คิดค่าไฟบ้าน ${formatNumber(
          a.homeRate,
          2,
        )} และ DC ${formatNumber(a.publicRate, 2)} บาท/kWh เท่ากันทั้งสองคัน</p>`;
}

/** Full card element, replaceable in place by the browser. */
export function roadTripCard(result, routeId, options = {}) {
  const active = roadTripFor(routeId).id;
  const inner =
    result?.mode === 'ev-ev'
      ? roadTripEvVsEvInner(result, {
          routeId: active,
          roundTrip: options.roundTrip ?? true,
          customKm: options.customKm ?? 0,
        })
      : roadTripInner(result, {
          routeId: active,
          roundTrip: options.roundTrip ?? true,
          customKm: options.customKm ?? 0,
        });
  return `<div class="card road-trip" id="tco-roadtrip" data-route="${esc(active)}">${inner}</div>`;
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
  const label = carLabels(result);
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

  /* Two electric cars get their own summary: no fuel words, and the range /
     DC comparison a buyer actually pastes into a LINE group. */
  if (label.evEv) {
    const a = result.ev || {};
    const b = result.ice || {};
    const verdict = verdictFor(result);
    const gapText =
      gap > 0 ? `${label.aTag} ถูกกว่า ${formatThb(gap)}` : gap < 0 ? `${label.bTag} ถูกกว่า ${formatThb(-gap)}` : 'ใกล้เคียงกัน';
    const diff = Math.round(Number(result.difference) || 0);
    const diffPhrase =
      diff > 0
        ? `${a.name} ถูกกว่า ${formatThb(diff)}`
        : diff < 0
          ? `${b.name} ถูกกว่า ${formatThb(-diff)}`
          : 'ต้นทุนเท่ากัน';
    /* A tie says it once: the label already reads `สูสีมาก — …`, so repeating the
       title would just stutter in the chat preview. */
    const analysis =
      verdict.recommendation === 'tie'
        ? `ผลวิเคราะห์: ${verdict.label} (ต่างกัน ${formatThb(Math.abs(diff))} ใน ${years} ปี)`
        : `ผลวิเคราะห์: ${verdict.label} — ${verdict.title}`;
    const lines = [
      `สรุปตัดสินใจ (EV ชน EV): ${a.name} vs ${b.name}`,
      `${formatNumber(annualKm)} กม./ปี · ${years} ปี · ${mode}${lifestyle ? ` · ${lifestyle}` : ''}`,
      analysis,
      `รายจ่ายต่อเดือน: ${a.name} ${formatThb(monthlyEv)} · ${b.name} ${formatThb(monthlyIce)} (${gapText})`,
      `วิ่งจริง: ${formatNumber(a.realWorldRangeKm)} กม. vs ${formatNumber(b.realWorldRangeKm)} กม. · ชาร์จ DC 20→80% ${formatNumber(a.dc20to80Min)} vs ${formatNumber(b.dc20to80Min)} นาที`,
      `จุดคุ้มทุน: ${breakEvenText(result)}`,
      `${result.resale?.included === false ? 'ต่างกันรวม' : 'ต่างกันสุทธิ'} ${years} ปี: ${diffPhrase}`,
      url ? `ลิงก์คำนวณ: ${url}` : '',
    ];
    return lines.filter(Boolean).join('\n');
  }

  const verdict = verdictFor(result);
  const ev = result.ev || {};
  const ice = result.ice || {};
  const evName = ev.name || 'รถ EV';
  const iceName = ice.name || 'รถน้ำมัน';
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
