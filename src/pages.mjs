/**
 * pages.mjs — page bodies for EVSolarThai (v3).
 * All numeric values come from the shared calc engine at build time.
 */
import {
  calcEvVsIce,
  calcChargingCost,
  calcSolarRoi,
  buildVerdict,
  formatNumber,
  calculateDcNetworks,
  calculateUsedEvTco,
  DC_PERIODS,
  USED_EV_DEFAULTS,
  FUEL_PRICES,
  TARIFFS,
  HOME_CHARGE_EFFICIENCY,
  DC_CHARGE_EFFICIENCY,
  SOLAR,
  FINANCE,
  RESALE,
  LIFESTYLES,
  isIndexablePair,
  pairRelevance,
  isSameBudgetPair,
  SAME_BUDGET_THRESHOLD,
} from './calc.mjs';
import { esc, THB, km, truncate, jsonLd, createLinker, EDITORIAL_IMAGES } from './ui.mjs';
import { guideCards, HOME_GUIDE_SLUGS, GUIDE_SLUGS } from './guides.mjs';
import {
  savingsPhrase,
  breakEvenText,
  pct,
  mobileVerdictBar,
  assumptionsInner,
  dcVerdictInner,
  dcKpis,
  dcTable,
  dcWhy,
  usedEvVerdictInner,
  usedEvKpis,
  usedEvTable,
} from './view.mjs';

const BASE = { annualKm: 15000, years: 10 };

function staticSummary(ctx, ev, ice) {
  /* Column 1 is the calculator default (15,000 km/yr) so the hero badge, the
     pre-computed table and the interactive result can never disagree. */
  const scenarios = [
    { annual: 15000, days: 365 },
    { annual: 30000, days: 365 },
  ].map((s) => ({
    ...s,
    label: `${km(s.annual)} กม./ปี (~${km(Math.round(s.annual / s.days))} กม./วัน)`,
    result: calcEvVsIce({ ev, ice, annualKm: s.annual, years: 10 }),
  }));

  const cell = (fmt) => scenarios.map((s) => `<td>${esc(fmt(s.result, s))}</td>`).join('');
  const rows = [
    ['ระยะทางต่อปี', (r, s) => `${km(s.annual)} กม.`],
    ['ค่าไฟฟ้า EV ต่อปี', (r) => THB(r.ev.energyPerYear)],
    ['ค่าน้ำมัน ICE ต่อปี', (r) => THB(r.ice.energyPerYear)],
    ['ค่าใช้จ่าย EV รวมต่อปี', (r) => THB(r.ev.yearlyCost)],
    ['ค่าใช้จ่าย ICE รวมต่อปี', (r) => THB(r.ice.yearlyCost)],
    ['รายจ่ายจริง EV ต่อเดือน', (r) => THB(r.monthlyTotalEv)],
    ['รายจ่ายจริง ICE ต่อเดือน', (r) => THB(r.monthlyTotalIce)],
    ['ต้นทุนสะสม 10 ปี — EV (ก่อนขายต่อ)', (r) => THB(r.grossTco.ev)],
    ['ต้นทุนสะสม 10 ปี — ICE (ก่อนขายต่อ)', (r) => THB(r.grossTco.ice)],
    ['มูลค่าขายต่อปีที่ 10 — EV', (r) => THB(r.ev.resaleValue)],
    ['มูลค่าขายต่อปีที่ 10 — ICE', (r) => THB(r.ice.resaleValue)],
    ['ต้นทุนสุทธิหลังหักขายต่อ — EV', (r) => THB(r.netCostEv)],
    ['ต้นทุนสุทธิหลังหักขายต่อ — ICE', (r) => THB(r.netCostIce)],
    ['ส่วนต่างหลังหักทุกอย่าง', (r) => savingsPhrase(r.difference)],
    ['จุดคุ้มทุน', (r) => breakEvenText(r)],
    ['ต้นทุนต่อ กม. EV / ICE', (r) => `${THB(r.ev.costPerKm, 2)} / ${THB(r.ice.costPerKm, 2)}`],
  ];

  const homeShare = scenarios[0].result.lifestyle.shortLabel;

  return `<div class="card">
      <div class="card-head">
        <div>
          <h2 class="card-title">สรุปผลสำเร็จรูป: ${esc(ev.name)} vs ${esc(ice.name)}</h2>
          <p class="card-sub">คำนวณล่วงหน้าด้วยสมมติฐานมาตรฐาน — ${esc(homeShare)}, ซื้อสด, หักมูลค่าขายต่อตามค่าเสื่อมจริง</p>
        </div>
      </div>
      <p class="table-note">สรุปตัวเลขเบื้องต้น — ปรับระยะทาง การชาร์จ และการผ่อนได้จากเครื่องคำนวณด้านล่าง</p>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">ตัวชี้วัด (10 ปี)</th>
              ${scenarios.map((s) => `<th scope="col">${esc(s.label)}</th>`).join('\n              ')}
            </tr>
          </thead>
          <tbody>
            ${rows.map(([label, fmt]) => `<tr><th scope="row" class="row-label">${esc(label)}</th>${cell(fmt)}</tr>`).join('\n            ')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function faqBreakEvenAnswer(ev, ice, result) {
  if (result.breakEven) {
    return `จุดคุ้มทุนอยู่ที่ ${result.breakEven.label} นับจากวันที่ออกรถที่ ${formatNumber(result.annualKm)} กม./ปี — ตัวเลขนี้คือเดือนที่เงินที่จ่ายออกไปสะสมของทั้งสองคันเท่ากัน หลังจากนั้นส่วนต่างจะเพิ่มขึ้นเรื่อย ๆ`;
  }
  if (result.breakEvenReason === 'ev-cheaper-day-0') {
    return `${ev.name} มีต้นทุนเริ่มต้นต่ำกว่า ${ice.name} ตั้งแต่วันแรก จึงไม่ต้องรอจุดคุ้มทุน และประหยัดต่อเนื่องตั้งแต่เดือนแรกที่ใช้งาน`;
  }
  if (result.breakEvenReason === 'never') {
    return `ที่ ${formatNumber(result.annualKm)} กม./ปี ${ev.name} ยังไม่ถึงจุดคุ้มทุนเมื่อเทียบกับ ${ice.name} เพราะค่าใช้จ่ายต่อปียังไม่ต่ำกว่าพอที่จะชดเชยส่วนต่างราคารถได้`;
  }
  return `ที่ ${formatNumber(result.annualKm)} กม./ปี จุดคุ้มทุนของ ${ev.name} ต้องใช้เวลานานกว่า ${result.years} ปี จึงยังไม่คืนทุนภายในกรอบ ${result.years} ปีนี้`;
}

function faqHeavyBreakEvenClause(ev, ice, heavy) {
  if (heavy.breakEven) return `และคุ้มทุนใน ${heavy.breakEven.label}`;
  if (heavy.breakEvenReason === 'ev-cheaper-day-0') return `โดย ${ev.name} ถูกกว่าตั้งแต่วันแรกอยู่แล้ว`;
  if (heavy.breakEvenReason === 'never') return `แต่ยังไม่ถึงจุดคุ้มทุนเมื่อเทียบกับ ${ice.name}`;
  return `แต่จุดคุ้มทุนยังต้องใช้เวลานานกว่า ${heavy.years} ปี`;
}

function faqFor(ev, ice) {
  const base = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10 });
  const heavy = calcEvVsIce({ ev, ice, annualKm: 29200, years: 10 });
  const condo = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10, lifestyle: 'condo' });
  const loan = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10, paymentMode: 'loan' });
  const fuelPrice = FUEL_PRICES[ice.fuelType] ?? FUEL_PRICES['Gasohol 91'];

  return [
    {
      q: `${ev.name} กับ ${ice.name} ใน 10 ปี คันไหนประหยัดกว่ากัน?`,
      a: `ที่ 15,000 กม./ปี ${ev.name} มีค่าใช้จ่ายในการใช้ ${THB(base.ev.yearlyCost)} ต่อปี ขณะที่ ${ice.name} อยู่ที่ ${THB(base.ice.yearlyCost)} ต่อปี ต่างกัน ${savingsPhrase(base.annualSaving)} ต่อปี เมื่อรวมราคารถ ดอกเบี้ย และหักมูลค่าขายต่อปีที่ 10 แล้ว ส่วนต่างอยู่ที่ ${savingsPhrase(base.difference)}`,
    },
    {
      q: `จุดคุ้มทุนของ ${ev.name} อยู่ที่เท่าไหร่?`,
      a: faqBreakEvenAnswer(ev, ice, base),
    },
    {
      q: `${ev.name} ค่าไฟต่อปีเท่าไหร่ และ ${ice.name} ค่าน้ำมันเท่าไหร่?`,
      a: `${ev.name} ใช้ไฟประมาณ ${formatNumber(base.ev.kwhPerYear)} kWh ต่อปี คิดเป็น ${THB(base.ev.energyPerYear)} ส่วน ${ice.name} ใช้น้ำมัน ${formatNumber(base.ice.litersPerYear)} ลิตรต่อปี คิดเป็น ${THB(base.ice.energyPerYear)} โดยใช้ราคา ${ice.fuelType} ${formatNumber(fuelPrice, 2)} บาท/ลิตร`,
    },
    {
      q: `ถ้าต้องผ่อน ${ev.name} ค่างวดเดือนละเท่าไหร่?`,
      a: `ที่เงินดาวน์ ${FINANCE.downPaymentPct}% ผ่อน ${FINANCE.loanYears} ปี ดอกเบี้ย flat rate ${formatNumber(FINANCE.evInterestRate, 2)}% ต่อปี ค่างวดของ ${ev.name} อยู่ที่ ${THB(loan.monthlyPaymentEv)} ต่อเดือน และ ${ice.name} อยู่ที่ ${THB(loan.monthlyPaymentIce)} ต่อเดือน โดยดอกเบี้ยรวมตลอดสัญญาของ EV คือ ${THB(loan.ev.interestPaid)}`,
    },
    {
      q: `ถ้าอยู่คอนโดและต้องชาร์จตู้สาธารณะอย่างเดียว ยังคุ้มไหม?`,
      a: `ชาร์จตู้ DC สาธารณะ 100% ทำให้ค่าไฟของ ${ev.name} อยู่ที่ ${THB(condo.ev.energyPerYear)} ต่อปี แพงกว่าการชาร์จที่บ้านช่วง TOU อยู่ ${THB(condo.publicChargePremium)} ต่อปี ในกรณีนี้ผลลัพธ์ 10 ปี คือ ${savingsPhrase(condo.difference)} — ต้องเทียบกับการขับจริงของคุณ`,
    },
    {
      q: 'มูลค่าขายต่อของ EV ตกเร็วกว่ารถน้ำมันจริงไหม?',
      a: `แบบจำลองนี้ใช้ค่าเสื่อม EV เหลือ ${pct(RESALE.evPctAt5Yr)} ที่ปีที่ 5 และเหลือประมาณ ${pct(base.ev.resalePct)} ที่ปีที่ 10 ส่วน ${ice.name} เหลือ ${pct(RESALE.icePctAt5Yr)} ที่ปีที่ 5 และ ${pct(base.ice.resalePct)} ที่ปีที่ 10 ตัวเลขนี้เป็นค่าประมาณจากตลาดมือสองไทย ปรับเองได้ในช่องมูลค่าขายต่อ`,
    },
    {
      q: 'ถ้าขับ 80 กม./วัน คุ้มกว่าเดิมไหม?',
      a: `ยิ่งขับมากยิ่งคุ้ม ถ้าเพิ่มเป็น 80 กม./วัน (ประมาณ 29,200 กม./ปี) ${ev.name} จะประหยัดค่าใช้จ่ายในการใช้ได้ ${savingsPhrase(heavy.annualSaving)} ต่อปี ${faqHeavyBreakEvenClause(ev, ice, heavy)}`,
    },
    {
      q: `ค่าบำรุงรักษา ${ev.name} ถูกกว่าจริงไหม?`,
      a: `ประมาณการค่าบำรุงรักษาของ ${ev.name} อยู่ที่ ${THB(ev.maintenanceYear)} ต่อปี เทียบกับ ${THB(ice.maintenanceYear)} ต่อปีของ ${ice.name} เพราะ EV ไม่มีน้ำมันเครื่อง หัวเทียน หรือสายพาน แต่ยังต้องเปลี่ยนยาง กรองแอร์ และตรวจระบบแบตเตอรี่ตามระยะ`,
    },
  ];
}

function faqSection(ev, ice, faqs) {
  return `<div class="card faq">
      <h2 class="card-title">คำถามที่พบบ่อย: ${esc(ev.name)} vs ${esc(ice.name)}</h2>
      ${faqs
        .map(
          (item, index) => `<details${index === 0 ? ' open' : ''}>
        <summary>${esc(item.q)}</summary>
        <p>${esc(item.a)}</p>
      </details>`,
        )
        .join('\n      ')}
    </div>`;
}

function relatedLinks(ctx, ui, evIndex, iceIndex) {
  const link = createLinker(ctx.BASE_PATH);
  const pairs = [];
  for (let i = 1; i <= 3; i += 1) {
    pairs.push({ ev: ctx.EVS[(evIndex + i) % ctx.EVS.length], ice: ctx.ICES[iceIndex] });
  }
  for (let i = 1; i <= 3; i += 1) {
    pairs.push({ ev: ctx.EVS[evIndex], ice: ctx.ICES[(iceIndex + i) % ctx.ICES.length] });
  }
  const seen = new Set();
  const unique = [];
  for (const pair of pairs) {
    const id = `${pair.ev.slug}-vs-${pair.ice.slug}`;
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(pair);
  }
  return `<div class="section-head">
      <h2>คู่เปรียบเทียบที่เกี่ยวข้อง</h2>
      <a href="${link('/compare/')}">ดูทั้งหมด ${ctx.EVS.length * ctx.ICES.length} คู่</a>
    </div>
    <div class="compare-grid">
      ${unique.map((pair) => ui.compareCard(pair.ev, pair.ice)).join('\n      ')}
    </div>`;
}

/**
 * Tab 2 "สมมติฐานที่ใช้". The numbers come from the same `result` the chart and
 * the table are built from, so a 0% EV loan, a brand-tier resale percentage, a
 * condo ฿5.50/unit rate or an open showroom promo can never be contradicted by a
 * hard-coded line here. app.js re-renders `#tco-assumptions` on every input.
 */
function assumptionsCard(result) {
  return `<div class="card" id="tco-assumptions">
        <h3 class="card-title">สมมติฐานที่ใช้</h3>
        ${assumptionsInner(result)}
      </div>`;
}

function howToReadCard() {
  return `<div class="card">
        <h3 class="card-title">อ่านตัวเลขอย่างไรไม่ให้หลง</h3>
        <ul class="assumption-list">
          <li><strong>ต้นทุนสะสม</strong> คือเงินที่จ่ายออกไปจริงถึงปีนั้น รวมราคารถ ดอกเบี้ย ค่าไฟหรือน้ำมัน ประกัน และค่าบำรุงรักษา</li>
          <li><strong>ต้นทุนสุทธิ</strong> คือต้นทุนสะสมลบมูลค่าขายต่อโดยประมาณ — ตัวเลขนี้คือเงินที่หายไปจริง ๆ</li>
          <li><strong>รายจ่ายจริงต่อเดือน</strong> คือค่างวดบวกค่าไฟหรือค่าน้ำมัน บวกประกันและค่าบำรุงรักษาเฉลี่ย</li>
          <li><strong>จุดคุ้มทุน</strong> คือเดือนที่จ่ายสะสมเท่ากัน ไม่ใช่กำไร และไม่คิดโอกาสของการนำเงินไปลงทุนอื่น</li>
        </ul>
      </div>`;
}

function limitsCard() {
  return `<div class="card">
        <h3 class="card-title">ข้อจำกัดที่เราบอกตรง ๆ</h3>
        <ul class="assumption-list">
          <li>ราคารถเป็นราคาป้าย ไม่รวมโปรโมชันรายเดือนหรือของแถมที่เปลี่ยนทุกไตรมาส</li>
          <li>ค่าเสื่อมเป็นแบบจำลอง ไม่ใช่ราคารับซื้อจริงของเต็นท์แต่ละราย</li>
          <li>ไม่คิดค่าโอกาสของเงินดาวน์ ค่าที่จอด ค่าทางด่วน และค่าประกันชั้นพิเศษ</li>
          <li>ค่าไฟคิดจากอัตราเฉลี่ยทั้งปี ถ้าคุณใช้ไฟกลางวันมาก ค่าไฟจริงจะสูงกว่านี้</li>
        </ul>
      </div>`;
}

export function createPages(ctx, ui) {
  const { EVS, ICES, SITE_BASE, BASE_PATH, SITE_NAME, META } = ctx;
  const link = createLinker(BASE_PATH);

  function home() {
    const ev = EVS[0];
    const ice = ICES[0];
    const result = calcEvVsIce({ ev, ice, ...BASE });
    const verdict = buildVerdict(result);
    const tabs = ui.resultTabs({
      summary: ui.tcoResultShell(result),
      yearly: [ui.tcoChartCard(result), ui.tcoTableShell(result), assumptionsCard(result)].join('\n        '),
      trips: [ui.roadTripCard(result, 'chiangmai'), ui.rangeCard(result)].join('\n        '),
    });

    const body = `
<section class="hero">
  <div class="container">
    <div class="hero-split">
      <div class="hero-copy">
        <p class="eyebrow">ข้อมูลตลาดไทย ${esc(META.updated)} · คำนวณในเบราว์เซอร์ 100%</p>
        <h1>EV คุ้มจริงไหม? ดูต้นทุนรวม 5–10 ปี <span>แบบเห็นทุกบาท</span></h1>
        <p class="lead">เปรียบเทียบรถ EV กับรถน้ำมันหรือไฮบริดด้วยเงินที่ต้องจ่ายจริง: ราคารถ ค่างวด ดอกเบี้ย ค่าไฟตามมิเตอร์ที่คุณมี ค่าประกัน ค่าบำรุงรักษา และมูลค่าขายต่อเมื่อถึงวันขาย — พร้อมบอกตรง ๆ ว่าคันไหนควรเลือก</p>
        <div class="hero-meta">
          <span class="pill">${EVS.length} รถ EV</span>
          <span class="pill">${ICES.length} รถน้ำมัน / ไฮบริด</span>
          <span class="pill">${EVS.length * ICES.length} คู่เปรียบเทียบ</span>
          <span class="pill">${esc(LIFESTYLES.length)} รูปแบบที่ชาร์จ</span>
        </div>
      </div>
      ${ui.heroImage(EDITORIAL_IMAGES.home)}
    </div>
  </div>
</section>

<section class="section" id="calculator">
  <div class="container">
    <div class="calc-layout">
      <aside class="calc-form-col">
        <div class="card calc-panel">
          <div class="card-head">
            <div>
              <h2 class="card-title">เครื่องคำนวณ EV vs ICE · EV ชน EV</h2>
              <p class="card-sub">สลับโหมดได้ทั้ง EV vs น้ำมัน/ไฮบริด และ EV ชน EV แล้วปรับระยะทาง ที่จอด และวิธีจ่ายเงิน</p>
            </div>
          </div>
          ${ui.tcoForm({ fixed: false, ev, ice })}
        </div>
      </aside>
      <div class="stack calc-result-col">
        ${tabs}
        ${ui.adSlot()}
      </div>
    </div>
  </div>
</section>

${mobileVerdictBar(result)}

<section class="section tight">
  <div class="container">
    <div class="section-head">
      <h2>เครื่องคำนวณอื่นที่ใช้คู่กัน</h2>
      <a href="${link('/compare/')}">ดูคู่เปรียบเทียบทั้งหมด</a>
    </div>
    ${ui.calculatorCards()}
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="section-head">
      <h2>คู่ยอดนิยมที่คนไทยค้นหา</h2>
      <a href="${link('/compare/')}">ทั้งหมด ${EVS.length * ICES.length} คู่</a>
    </div>
    ${ui.popularComparisonLinks()}
    <p class="compare-more"><a class="btn btn-ghost" href="${link('/compare/')}">ดูครบทั้ง ${EVS.length * ICES.length} คู่เทียบ →</a></p>
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="section-head">
      <h2>คู่มือที่ควรอ่านก่อนตัดสินใจ</h2>
      <a href="${link('/guides/')}">ดูคู่มือทั้งหมด ${GUIDE_SLUGS.length} เรื่อง →</a>
    </div>
    ${guideCards(ctx, { slugs: HOME_GUIDE_SLUGS })}
  </div>
</section>

<section class="section">
  <div class="container">
    <div class="grid two">
      <div>
        <h2>ทำไมต้องคิดต้นทุนรวม ไม่ใช่แค่ราคารถ</h2>
        <p class="muted">ราคาป้ายของ EV สูงกว่ารถน้ำมันในระดับเดียวกัน แต่ค่าใช้จ่ายต่อกิโลเมตรต่ำกว่ามาก — รถน้ำมันจ่ายค่าน้ำมัน 2–3 บาทต่อกิโลเมตร ขณะที่ EV ชาร์จบ้านช่วง TOU จ่ายเพียง 0.5–0.8 บาทต่อกิโลเมตร แต่ถ้าคุณขับน้อยหรือชาร์จตู้สาธารณะอย่างเดียว ส่วนต่างนี้จะหดจนไม่พอชดเชยราคารถ</p>
        <p class="muted">เครื่องคำนวณนี้จึงแยกทุกก้อนให้เห็น พร้อมหักมูลค่าขายต่อและดอกเบี้ย เพื่อไม่ให้ตัวเลขสวยเกินจริง</p>
      </div>
      ${howToReadCard()}
    </div>
    <div class="grid two" style="margin-top:1rem">
      ${limitsCard()}
      <div>
        <h2>ผลสรุปของคู่ตัวอย่าง</h2>
        <p class="muted">${esc(ev.name)} เทียบ ${esc(ice.name)} ที่ ${formatNumber(BASE.annualKm)} กม./ปี ใน 10 ปี: ${esc(savingsPhrase(result.difference))} หลังหักมูลค่าขายต่อแล้ว — ${esc(verdict.label)}</p>
        <h2 style="margin-top:1.2rem">ขั้นต่อไป</h2>
        ${ui.decisionTextLinks(['evInsurance', 'carLoan', 'wallboxAffiliate', 'solarQuote'], [
          { href: '/guides/ev-insurance-guide/', title: 'คู่มือประกันรถ EV' },
          { href: '/guides/used-ev-buying-guide/', title: 'เช็กลิสต์ซื้อ EV มือสอง' },
          { href: '/dc-charge/', title: 'เทียบค่าชาร์จ DC ทุกค่าย' },
          { href: '/compare/', title: 'คู่เปรียบเทียบทั้งหมด' },
        ])}
      </div>
    </div>
  </div>
</section>`;

    return ui.layout({
      title: `EV vs ICE คุ้มไหม? คำนวณต้นทุนรวม 5–10 ปี รถ EV ไทย | ${SITE_NAME}`,
      description: `เครื่องคำนวณ EV vs รถน้ำมัน/ไฮบริด ฟรี: ต้นทุนรวม 5–10 ปี ค่างวด ดอกเบี้ย ค่าไฟ TOU มูลค่าขายต่อ และจุดคุ้มทุนรายเดือน พร้อมเปรียบเทียบ ${EVS.length * ICES.length} คู่จากราคาตลาดไทย`,
      path: '/',
      page: 'tco',
      image: EDITORIAL_IMAGES.home,
      bodyAttrs: ` data-default-ev="${esc(ev.slug)}" data-default-ice="${esc(ice.slug)}"`,
      scripts: ui.PAGE_SCRIPTS,
      jsonld: jsonLd(
        {
          '@type': 'WebApplication',
          name: `${SITE_NAME} — เครื่องคำนวณ EV vs ICE 5–10 ปี`,
          url: `${SITE_BASE}/`,
          applicationCategory: 'FinanceApplication',
          operatingSystem: 'Web',
          inLanguage: 'th',
          description:
            'คำนวณต้นทุนรวมการเป็นเจ้าของรถ EV เทียบรถน้ำมัน/ไฮบริด พร้อมค่างวด ดอกเบี้ย มูลค่าขายต่อ และจุดคุ้มทุนรายเดือน',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'THB' },
          publisher: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_BASE}/` },
        },
        {
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: 'EV คุ้มจริงไหมในประเทศไทย?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'ขึ้นกับระยะทาง ที่จอด และวิธีจ่ายเงิน ที่ 15,000 กม./ปี และชาร์จบ้านช่วง TOU EV ส่วนใหญ่ถูกกว่าเมื่อครบ 5–10 ปี แต่ถ้าขับน้อยหรือชาร์จตู้สาธารณะอย่างเดียว รถน้ำมันหรือไฮบริดอาจถูกกว่า',
              },
            },
            {
              '@type': 'Question',
              name: 'จุดคุ้มทุนคำนวณจากอะไร?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'จากเงินที่จ่ายออกไปจริงสะสม ทั้งเงินดาวน์ ค่างวด ค่าไฟหรือค่าน้ำมัน ค่าประกัน และค่าบำรุงรักษา แล้วหาจุดที่ตัวเลขสองคันเท่ากันเป็นรายเดือน',
              },
            },
            {
              '@type': 'Question',
              name: 'ต้องคิดมูลค่าขายต่อด้วยไหม?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'ควรคิด เพราะ EV มีค่าเสื่อมเร็วกว่ารถน้ำมันในปัจจุบัน ต้นทุนสุทธิหลังหักมูลค่าขายต่อคือตัวเลขที่สะท้อนเงินที่หายไปจริง',
              },
            },
          ],
        },
      ),
      body,
    });
  }

  function charging() {
    const ev = EVS[0];
    const result = calcChargingCost({
      batteryKwh: ev.batteryKwh,
      efficiencyKwhPer100km: ev.efficiencyKwhPer100km,
      monthlyKm: 1200,
    });
    const offPeak = result.options.find((o) => o.key === 'offPeak');
    const normal = result.options.find((o) => o.key === 'normal');

    const body = `
<section class="hero">
  <div class="container">
    <div class="hero-split">
      <div class="hero-copy">
        <p class="eyebrow">เครื่องมือ 2 · ค่าไฟชาร์จ EV</p>
        <h1>ชาร์จ EV ราคาเท่าไหร่? <span>เทียบ TOU มิเตอร์ปกติ และ DC สาธารณะ</span></h1>
        <p class="lead">คำนวณค่าไฟชาร์จเต็ม 0–100% และ 20–80% ต่อเดือน ต่อกิโลเมตร พร้อมวิเคราะห์ว่าเปลี่ยนมิเตอร์ TOU คุ้มหรือไม่ จากอัตราค่าไฟจริงของไทยช่วง ${esc(META.updated)}</p>
        <div class="hero-meta">
          <span class="pill">TOU off-peak ${formatNumber(TARIFFS.offPeak, 2)} ฿/kWh</span>
          <span class="pill">มิเตอร์ปกติ ${formatNumber(TARIFFS.normal, 2)} ฿/kWh</span>
          <span class="pill">DC ${formatNumber(TARIFFS.publicDc, 2)} ฿/kWh</span>
        </div>
      </div>
      ${ui.heroImage(EDITORIAL_IMAGES.touMeter)}
    </div>
  </div>
</section>

<section class="section">
  <div class="container">
    <div class="calc-layout">
      <aside class="calc-form-col">
        <div class="card calc-panel">
          <div class="card-head">
            <div>
              <h2 class="card-title">ตั้งค่าการชาร์จของคุณ</h2>
              <p class="card-sub">ค่าเริ่มต้นอ้างอิง ${esc(ev.name)} (${formatNumber(ev.batteryKwh, 1)} kWh)</p>
            </div>
          </div>
          <form class="stack">
            <div class="field">
              <label class="label" for="charge-ev">รุ่นรถ EV</label>
              <select id="charge-ev">
                ${EVS.map((v) => `<option value="${esc(v.slug)}"${v.slug === ev.slug ? ' selected' : ''}>${esc(v.name)} — ${formatNumber(v.batteryKwh, 1)} kWh</option>`).join('\n                ')}
              </select>
            </div>
            <div class="field">
              <label class="label" for="charge-km">ระยะทางต่อเดือน <output id="charge-km-out" for="charge-km">1,200 กม./เดือน</output></label>
              <input type="range" id="charge-km" min="300" max="4000" step="100" value="1200" data-suffix="กม./เดือน">
              <span class="field-hint">คนไทยขับเฉลี่ยประมาณ 1,200 กม./เดือน</span>
            </div>
            <div class="field">
              <label class="label" for="tou-cost">ค่าติดตั้งหรือเปลี่ยนมิเตอร์ TOU (บาท)</label>
              <input type="number" id="tou-cost" min="0" max="20000" step="500" value="3500" inputmode="numeric">
              <span class="field-hint">โดยทั่วไป 2,000–5,000 บาท ขึ้นกับการไฟฟ้าและระยะสาย</span>
            </div>
          </form>
          <div class="card inset" id="charge-tou">
            <p class="verdict-kicker">วิเคราะห์มิเตอร์ TOU</p>
            <h3>เปลี่ยนมิเตอร์ TOU คืนทุนใน ${esc(result.tou.paybackLabel)}</h3>
            <p class="small muted">ประหยัดค่าไฟเดือนละ ${THB(result.tou.monthlySaving)} ที่ 1,200 กม./เดือน เมื่อชาร์จบ้านช่วง off-peak</p>
          </div>
        </div>
      </aside>
      <div class="stack">
        <div class="card">
          <div class="kpi-grid" id="charge-kpis" style="margin-top:0"></div>
        </div>
        <div class="grid two" id="charge-options"></div>
        <div id="charge-table"></div>
        ${ui.adSlot()}
      </div>
    </div>

    <div class="grid two" style="margin-top:1.4rem">
      <div class="card">
        <h2 class="card-title">ทำไม TOU ถึงถูกกว่า และใครไม่ควรเปลี่ยน</h2>
        <div class="grid two">
          <div>
            <h3>ควรเปลี่ยนเป็น TOU เมื่อ</h3>
            <ul class="assumption-list">
              <li>ชาร์จ EV ที่บ้านเป็นหลัก และชาร์จช่วงกลางคืน (22:00–09:00)</li>
              <li>ใช้เครื่องใช้ไฟฟ้าหนักกลางวันไม่มาก เช่น ไม่ได้เปิดแอร์ทั้งวัน</li>
              <li>ใช้ไฟมากกว่า 350–400 หน่วยต่อเดือนเป็นประจำ</li>
            </ul>
          </div>
          <div>
            <h3>ควรใช้มิเตอร์ปกติเมื่อ</h3>
            <ul class="assumption-list">
              <li>ส่วนใหญ่ชาร์จที่ออฟฟิศหรือสถานีสาธารณะ</li>
              <li>ใช้ไฟกลางวันเยอะ เช่น บ้านทำงานหรือมีคนอยู่บ้าน</li>
              <li>ใช้ไฟน้อยกว่า 300 หน่วยต่อเดือน</li>
            </ul>
          </div>
        </div>
        <p class="panel-note">ที่ 1,200 กม./เดือน ${esc(ev.name)} ใช้ไฟประมาณ ${formatNumber(result.kwhPerMonth)} kWh — ชาร์จ off-peak จ่าย ${THB(offPeak.fullChargeCost)} ต่อการชาร์จเต็มถัง เทียบกับมิเตอร์ปกติ ${THB(normal.fullChargeCost)}</p>
      </div>
      <div class="card">
        <h2 class="card-title">ตัวเลขที่ควรถามก่อนติดตั้ง</h2>
        <ul class="assumption-list">
          <li>ค่าไฟที่การไฟฟ้าคิดจริงต่อหน่วยในเดือนล่าสุดของคุณ</li>
          <li>โหลดรวมของบ้านตอนชาร์จพร้อมเครื่องใช้ไฟฟ้าอื่น</li>
          <li>ระยะสายจากตู้ไฟถึงจุดจอด กระทบราคาค่าติดตั้งโดยตรง</li>
          <li>ค่าเปลี่ยนมิเตอร์ TOU และค่าธรรมเนียมรายเดือนถ้ามี</li>
        </ul>
        ${ui.decisionLinks(['wallboxAffiliate', 'solarQuote', 'evInsurance'])}
      </div>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    ${ui.quickToolCards()}
  </div>
</section>`;

    return ui.layout({
      title: `ค่าไฟชาร์จ EV กี่บาท? คำนวณ TOU, มิเตอร์ปกติ, DC | ${SITE_NAME}`,
      description:
        'คำนวณค่าไฟชาร์จรถ EV: เต็ม 0–100%, 20–80%, ต่อเดือน และต่อกิโลเมตร พร้อมวิเคราะห์จุดคืนทุนการเปลี่ยนมิเตอร์ TOU เทียบมิเตอร์ปกติและสถานี DC',
      path: '/ev-charging-tou/',
      page: 'charging',
      image: EDITORIAL_IMAGES.touMeter,
      scripts: ui.PAGE_SCRIPTS,
      jsonld: jsonLd({
        '@type': 'WebApplication',
        name: `เครื่องคำนวณค่าไฟชาร์จ EV | ${SITE_NAME}`,
        url: `${SITE_BASE}/ev-charging-tou/`,
        applicationCategory: 'FinanceApplication',
        operatingSystem: 'Web',
        inLanguage: 'th',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'THB' },
        description: 'คำนวณค่าไฟฟ้าจากการชาร์จ EV ตามอัตรามิเตอร์ TOU และ DC สาธารณะ',
      }),
      body,
    });
  }

  function solar() {
    const ev = EVS[0];
    const result = calcSolarRoi({
      monthlyBill: 4500,
      systemSizeKw: 5,
      evKwhPerDay: 8,
      installCost: SOLAR.installCostBySize['5'],
    });

    const body = `
<section class="hero">
  <div class="container">
    <div class="hero-split">
      <div class="hero-copy">
        <p class="eyebrow">เครื่องมือ 3 · โซลาร์รูฟ + EV</p>
        <h1>ติดโซลาร์บ้านพร้อมชาร์จ EV <span>คืนทุนกี่ปี?</span></h1>
        <p class="lead">คำนวณค่าไฟที่ประหยัดได้จริงจากระบบ 3 / 5 / 10 kW รวมการชาร์จ EV กลางวัน พร้อมกระแสเงินสดสะสม 25 ปี และจุดคืนทุนเป็นรายเดือน</p>
        <div class="hero-meta">
          <span class="pill">คืนทุน ${esc(result.paybackLabel)}</span>
          <span class="pill">ประหยัด ${THB(result.monthlySaving)}/เดือน</span>
          <span class="pill">กำไรสุทธิ 25 ปี ${THB(result.netProfit25)}</span>
        </div>
      </div>
      ${ui.heroImage(EDITORIAL_IMAGES.solarEv)}
    </div>
  </div>
</section>

<section class="section">
  <div class="container">
    <div class="calc-layout">
      <aside class="calc-form-col">
        <div class="card calc-panel">
          <div class="card-head">
            <div>
              <h2 class="card-title">ตั้งค่าบ้านและระบบโซลาร์</h2>
              <p class="card-sub">ปรับให้ตรงกับบิลค่าไฟจริงของคุณ</p>
            </div>
          </div>
          <form class="stack">
            <div class="field">
              <label class="label" for="solar-bill">ค่าไฟเฉลี่ยต่อเดือน (บาท)</label>
              <input type="number" id="solar-bill" min="500" max="20000" step="100" value="4500" inputmode="numeric">
              <span class="field-hint">ดูจากบิลค่าไฟเดือนล่าสุด หรือเฉลี่ย 3 เดือน</span>
            </div>
            <div class="field">
              <span class="label">ขนาดระบบที่สนใจ</span>
              <div class="segmented" data-solar-size role="radiogroup" aria-label="ขนาดระบบโซลาร์">
                <label><input type="radio" name="solar-size" value="3"><span>3 kW</span></label>
                <label><input type="radio" name="solar-size" value="5" checked><span>5 kW</span></label>
                <label><input type="radio" name="solar-size" value="10"><span>10 kW</span></label>
              </div>
            </div>
            <div class="field">
              <label class="label" for="solar-day-share">สัดส่วนการใช้ไฟช่วงกลางวัน <output id="solar-day-share-out" for="solar-day-share">35%</output></label>
              <input type="range" id="solar-day-share" min="0" max="80" step="5" value="35" data-suffix="%">
              <span class="field-hint">บ้านที่มีคนอยู่กลางวันหรือทำงานที่บ้านจะสูงกว่า</span>
            </div>
            <div class="field">
              <label class="label" for="solar-ev-kwh">ชาร์จ EV ที่บ้าน (kWh/วัน) <output id="solar-ev-kwh-out" for="solar-ev-kwh">8 kWh</output></label>
              <input type="range" id="solar-ev-kwh" min="0" max="40" step="1" value="8" data-suffix=" kWh/วัน">
              <span class="field-hint">8 kWh/วัน ประมาณวิ่ง 50 กม./วัน · ใส่ 0 ถ้าไม่มี EV</span>
            </div>
            <div class="field">
              <label class="label" for="solar-install">ค่าติดตั้งระบบ (บาท)</label>
              <input type="number" id="solar-install" min="50000" max="900000" step="1000" value="229000" inputmode="numeric">
              <span class="field-hint">ระบบ 5 kW รวมอินเวอร์เตอร์และติดตั้งอยู่ที่ประมาณ 200,000–260,000 บาท</span>
            </div>
          </form>
        </div>
      </aside>
      <div class="stack">
        <div class="card">
          <div class="kpi-grid" id="solar-kpis" style="margin-top:0"></div>
        </div>
        <div class="chart-card">
          <div class="chart-head">
            <h3>กระแสเงินสดสะสม 25 ปี</h3>
            <div class="chart-legend">
              <span class="legend-item"><span class="legend-dot solar"></span>กำไรสะสม</span>
            </div>
          </div>
          <div id="solar-chart"></div>
          <p class="chart-caption" id="solar-chart-caption">เส้นตัดแกน 0 คือจุดคืนทุน</p>
        </div>
        <div id="solar-table"></div>
        ${ui.adSlot()}
      </div>
    </div>

    <div class="grid two" style="margin-top:1.4rem">
      <div class="card">
        <h2 class="card-title">ทำไมโซลาร์กับ EV ถึงเข้าคู่กัน</h2>
        <p class="muted">แผงโซลาร์ผลิตไฟช่วง 9:00–16:00 ซึ่งเป็นช่วงที่รถจอดอยู่บ้านพอดี ถ้าติดตั้ง wallbox และตั้งเวลาชาร์จกลางวัน ระบบ 5 kW จะผลิตได้ประมาณ ${formatNumber(5 * SOLAR.yieldPerKwpPerDay, 0)} kWh/วัน เพียงพอชาร์จ EV วิ่ง 150–200 กม. โดยไม่ต้องซื้อไฟจากการไฟฟ้า</p>
        <p class="muted">จุดที่ต้องระวังคือถ้าชาร์จกลางคืนเป็นหลัก ไฟจากโซลาร์จะถูกใช้ในบ้านก่อน ส่วนที่เหลือจะไหลคืนการไฟฟ้าในราคาที่ต่ำกว่าค่าไฟที่ซื้อ จึงควรชาร์จ EV กลางวันเมื่อทำได้</p>
      </div>
      <div class="card">
        <h2 class="card-title">ตัวเลขที่ควรถามผู้ติดตั้ง</h2>
        <ul class="assumption-list">
          <li>อินเวอร์เตอร์เป็นไฮบริดหรือไม่ (เผื่อแบตเตอรี่ในอนาคต)</li>
          <li>รับประกันแผงและอินเวอร์เตอร์กี่ปี ใครรับผิดชอบค่าถอดซ่อม</li>
          <li>มีค่าขออนุมัติขนานไฟกับการไฟฟ้าหรือไม่</li>
          <li>ผลผลิตที่รับประกัน (kWh/ปี) ไม่ใช่แค่ขนาดระบบ</li>
        </ul>
        ${ui.decisionLinks(['solarQuote', 'wallboxAffiliate', 'evInsurance'])}
      </div>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    ${ui.quickToolCards()}
  </div>
</section>`;

    return ui.layout({
      title: `โซลาร์รูฟ + EV คืนทุนกี่ปี? คำนวณ ROI 25 ปี | ${SITE_NAME}`,
      description:
        'คำนวณโซลาร์รูฟสำหรับบ้านที่มี EV: ประหยัดค่าไฟต่อเดือน จุดคืนทุนรายเดือน กระแสเงินสดสะสม 25 ปี และกำไรสุทธิ จากระบบ 3/5/10 kW ในประเทศไทย',
      path: '/solar-roi/',
      page: 'solar',
      image: EDITORIAL_IMAGES.solarEv,
      scripts: ui.PAGE_SCRIPTS,
      jsonld: jsonLd({
        '@type': 'WebApplication',
        name: `เครื่องคำนวณโซลาร์รูฟ + EV ROI | ${SITE_NAME}`,
        url: `${SITE_BASE}/solar-roi/`,
        applicationCategory: 'FinanceApplication',
        operatingSystem: 'Web',
        inLanguage: 'th',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'THB' },
        description: 'คำนวณผลตอบแทนระบบโซลาร์รูฟพร้อมการชาร์จ EV ในประเทศไทย',
      }),
      body,
    });
  }

  function compareIndex() {
    const brands = Array.from(
      new Set([...EVS.map((v) => v.brand), ...ICES.map((v) => v.brand)].filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b));
    const segments = Array.from(
      new Set([...EVS.map((v) => v.segment), ...ICES.map((v) => v.segment)]),
    ).sort();

    const pairs = [];
    for (const ev of EVS) {
      for (const ice of ICES) {
        pairs.push({
          ev,
          ice,
          relevance: pairRelevance(ev, ice),
          sameBudget: isSameBudgetPair(ev, ice),
          score: (ev.popularity || 0) + (ice.popularity || 0),
        });
      }
    }
    // Relevance first: same-budget + high combined popularity, extreme price
    // gaps last. A buyer landing on /compare/ sees real cross-shops at the top.
    pairs.sort(
      (a, b) =>
        b.relevance - a.relevance ||
        b.score - a.score ||
        a.ev.slug.localeCompare(b.ev.slug) ||
        a.ice.slug.localeCompare(b.ice.slug),
    );
    const sameBudgetCount = pairs.filter((pair) => pair.sameBudget).length;

    const body = `
<section class="hero">
  <div class="container">
    <div class="hero-split">
      <div class="hero-copy">
        <p class="eyebrow">${pairs.length} คู่เปรียบเทียบ · ${sameBudgetCount} คู่งบใกล้กัน</p>
        <h1>เทียบรถ EV กับรถน้ำมันและไฮบริด <span>ทุกคู่ในที่เดียว</span></h1>
        <p class="lead">เลือกคู่ที่สนใจเพื่อดูจุดคุ้มทุน ค่าไฟต่อปี และต้นทุนสุทธิหลังหักมูลค่าขายต่อที่คำนวณไว้ล่วงหน้าแล้ว — เรียงคู่ที่คนไทยเทียบกันจริงไว้บนสุด กรองตามแบรนด์ เซกเมนต์ หรือเฉพาะคู่งบใกล้กัน</p>
      </div>
      ${ui.heroImage(EDITORIAL_IMAGES.compareRoad)}
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="filter-bar" data-compare-filters>
      <div>
        <label class="sr-only" for="compare-search">ค้นหารถ</label>
        <input type="search" id="compare-search" placeholder="ค้นหา เช่น Dolphin, Yaris, Fortuner" autocomplete="off">
      </div>
      <div>
        <label class="sr-only" for="compare-brand">กรองตามแบรนด์</label>
        <select id="compare-brand">
          <option value="">ทุกแบรนด์</option>
          ${brands.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('\n          ')}
        </select>
      </div>
      <div>
        <label class="sr-only" for="compare-segment">กรองตามเซกเมนต์</label>
        <select id="compare-segment">
          <option value="">ทุกเซกเมนต์</option>
          ${segments.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('\n          ')}
        </select>
      </div>
      <label class="filter-toggle" for="compare-same-budget">
        <input type="checkbox" id="compare-same-budget">
        <span>เฉพาะคู่งบใกล้กัน (±${THB(SAME_BUDGET_THRESHOLD)})</span>
      </label>
    </div>
    <p class="filter-count">แสดง <strong id="compare-count">${pairs.length}</strong> จาก ${pairs.length} คู่ · เรียงคู่ที่งบใกล้กันและมีคนค้นหามากที่สุดก่อน · อัปเดตราคา ${esc(META.updated)}</p>
    <div class="compare-grid">
      ${pairs.map((pair) => ui.compareCard(pair.ev, pair.ice)).join('\n      ')}
    </div>
    <div class="empty-state" id="compare-empty" hidden>
      <p>ไม่พบคู่ที่ตรงกับเงื่อนไข — ลองพิมพ์ชื่อรุ่นให้สั้นลง หรือเปิดให้กว้างขึ้น</p>
      <button class="btn btn-ghost btn-sm" type="button" data-reset-filters>ล้างตัวกรองทั้งหมด</button>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="callout">ทุกคู่คำนวณจากสมมติฐานเดียวกัน: 15,000 กม./ปี, ชาร์จที่บ้านช่วง TOU, ซื้อสด, 10 ปี และหักมูลค่าขายต่อตามค่าเสื่อมของแต่ละแบรนด์ — กดเข้าไปในแต่ละคู่เพื่อปรับระยะทาง การผ่อน ดอกเบี้ย ราคาและโปรจากใบเสนอราคาจริงของคุณ</div>
    <div style="margin-top:1rem">${ui.decisionLinks(['evInsurance', 'carLoan'])}</div>
  </div>
</section>`;

    return ui.layout({
      title: `เทียบรถ EV vs น้ำมัน ${pairs.length} คู่ พร้อมจุดคุ้มทุน | ${SITE_NAME}`,
      description: `รวม ${pairs.length} คู่เปรียบเทียบรถ EV กับรถน้ำมัน/ไฮบริดในไทย พร้อมจุดคุ้มทุน ค่าไฟต่อปี และต้นทุนสุทธิหลังหักมูลค่าขายต่อ ค้นหาและกรองตามแบรนด์ได้ทันที`,
      path: '/compare/',
      page: 'directory',
      image: EDITORIAL_IMAGES.compareRoad,
      scripts: ui.PAGE_SCRIPTS,
      jsonld: jsonLd({
        '@type': 'CollectionPage',
        name: `เทียบรถ EV vs น้ำมัน ${pairs.length} คู่`,
        url: `${SITE_BASE}/compare/`,
        inLanguage: 'th',
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_BASE}/` },
      }),
      body,
    });
  }

  function compareDetail(ev, ice, evIndex, iceIndex) {
    const base = calcEvVsIce({ ev, ice, ...BASE });
    const verdict = buildVerdict(base);
    const faqs = faqFor(ev, ice);
    const path = `/compare/${ev.slug}-vs-${ice.slug}/`;
    const beLabel = breakEvenText(base);
    const diffPhrase = savingsPhrase(base.difference);
    const tone = base.cheaper === 'ev' ? 'ev' : base.cheaper === 'ice' ? 'ice' : 'tie';

    const verdictLine = base.cheaper === 'ev'
      ? `${ev.name} ถูกกว่าเมื่อคิดครบ 10 ปี`
      : base.cheaper === 'ice'
        ? `${ice.name} ถูกกว่าเมื่อคิดครบ 10 ปี`
        : 'ทั้งสองคันใกล้เคียงกันมาก';

    const indexable = isIndexablePair(ev, ice);
    const beDesc = base.breakEven
      ? `จุดคุ้มทุน ${base.breakEven.label}`
      : base.breakEvenReason === 'ev-cheaper-day-0'
        ? 'EV ถูกกว่าตั้งแต่วันแรก'
        : base.breakEvenReason === 'never'
          ? 'ไม่คุ้มทุนใน 10 ปี'
          : 'คุ้มทุนเกิน 10 ปี';

    const title = `${ev.name} vs ${ice.name} — คุ้มไหม? จุดคุ้มทุน ${beLabel} | ${SITE_NAME}`;
    const description = `เทียบ ${ev.name} vs ${ice.name} ใน 10 ปี: ${diffPhrase} · ${beDesc} (คิดค่าไฟ TOU ดอกเบี้ย และค่าเสื่อมแล้ว)`;

    const summaryCard = `<div class="card">
          <h3 class="card-title">${esc(ev.name)} vs ${esc(ice.name)} โดยสรุป</h3>
          <dl class="stat-row">
            <div class="stat"><dt>EV ต่อปี</dt><dd>${THB(base.ev.yearlyCost)}</dd></div>
            <div class="stat"><dt>${esc(ice.name)} ต่อปี</dt><dd>${THB(base.ice.yearlyCost)}</dd></div>
            <div class="stat"><dt>EV ต่อ กม.</dt><dd>${THB(base.ev.costPerKm, 2)}</dd></div>
            <div class="stat"><dt>${esc(ice.name)} ต่อ กม.</dt><dd>${THB(base.ice.costPerKm, 2)}</dd></div>
          </dl>
          <p class="panel-note">${esc(ev.name)} ใช้ไฟ ${formatNumber(base.ev.kwhPerYear)} kWh/ปี · ${esc(ice.name)} ใช้น้ำมัน ${formatNumber(base.ice.litersPerYear)} ลิตร/ปี · ${esc(verdict.label)}</p>
        </div>`;

    const tabs = ui.resultTabs({
      summary: ui.tcoResultShell(base),
      yearly: [ui.tcoChartCard(base), ui.tcoTableShell(base), summaryCard, assumptionsCard(base)].join(
        '\n        ',
      ),
      trips: [ui.roadTripCard(base, 'huahin'), ui.rangeCard(base)].join('\n        '),
    });

    const body = `
<div class="container">
  <nav class="breadcrumbs" aria-label="เส้นทางนำทาง">
    <ol>
      <li><a href="${link('/')}">หน้าแรก</a></li>
      <li><a href="${link('/compare/')}">เทียบรถทั้งหมด</a></li>
      <li aria-current="page">${esc(ev.name)} vs ${esc(ice.name)}</li>
    </ol>
  </nav>
</div>

<section class="section tight">
  <div class="container">
    <div class="hero-split is-compact">
      <div class="hero-copy">
        <p class="eyebrow">เปรียบเทียบเฉพาะรุ่น</p>
        <h1>${esc(ev.name)} vs ${esc(ice.name)}: คุ้มไหมใน 5–10 ปี?</h1>
        <p class="lead">${esc(verdictLine)} — วิเคราะห์จากราคารถ ค่างวดและดอกเบี้ยจริง ค่าไฟตามมิเตอร์ที่คุณใช้ ค่าน้ำมัน ${esc(ice.fuelType)} เบี้ยประกัน ค่าบำรุงรักษา และมูลค่าขายต่อของตลาดไทย ${esc(META.updated)}</p>
        <div class="hero-meta">
          <span class="pill">EV ${THB(ev.price)}</span>
          <span class="pill">${esc(ice.name)} ${THB(ice.price)}</span>
          <span class="pill">จุดคุ้มทุน ${esc(beLabel)}</span>
          <span class="pill ${tone}">${esc(diffPhrase)} ใน 10 ปี</span>
        </div>
      </div>
      ${ui.heroImage(EDITORIAL_IMAGES.compareRoad)}
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    ${staticSummary(ctx, ev, ice)}
  </div>
</section>

<section class="section tight" id="calculator">
  <div class="container">
    <div class="calc-layout">
      <aside class="calc-form-col">
        <div class="card calc-panel">
          <div class="card-head">
            <div>
              <h2 class="card-title">ปรับตัวเลขให้ตรงกับคุณ</h2>
              <p class="card-sub">${esc(ev.name)} เทียบ ${esc(ice.name)} — เปลี่ยนระยะทาง ที่จอด วิธีจ่ายเงิน และราคาจริงได้</p>
            </div>
          </div>
          ${ui.tcoForm({ fixed: true, ev, ice, years: 10, kmValue: 15000 })}
        </div>
      </aside>
      <div class="stack calc-result-col">
        ${tabs}
        ${ui.adSlot()}
      </div>
    </div>
  </div>
</section>

${mobileVerdictBar(base)}

<section class="section tight">
  <div class="container">
    ${faqSection(ev, ice, faqs)}
    <div class="grid two" style="margin-top:1rem">
      ${limitsCard()}
      <div class="card">
        <h2 class="card-title">ขั้นต่อไปก่อนตัดสินใจ</h2>
        <p class="small muted">เทียบเบี้ยประกัน ขอสินเชื่อ หรือขอใบเสนอราคาติดตั้งที่บ้าน — และถ้าอยากรู้ว่าค่าไฟจะเปลี่ยนแค่ไหน ดูเครื่องมือที่เหลือได้เลย</p>
        ${ui.decisionLinks(['evInsurance', 'carLoan', 'wallboxAffiliate', 'solarQuote'])}
      </div>
    </div>
    ${relatedLinks(ctx, ui, evIndex, iceIndex)}
  </div>
</section>`;

    return ui.layout({
      title,
      description,
      path,
      page: 'compare-detail',
      image: EDITORIAL_IMAGES.compareRoad,
      robots: indexable ? 'index,follow,max-image-preview:large' : 'noindex,follow',
      bodyAttrs: ` data-ev-slug="${esc(ev.slug)}" data-ice-slug="${esc(ice.slug)}"`,
      scripts: ui.PAGE_SCRIPTS,
      jsonld: jsonLd(
        {
          '@type': 'FAQPage',
          mainEntity: faqs.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        },
        {
          '@type': 'WebApplication',
          name: `คำนวณ ${ev.name} vs ${ice.name}`,
          url: `${SITE_BASE}${path}`,
          applicationCategory: 'FinanceApplication',
          operatingSystem: 'Web',
          inLanguage: 'th',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'THB' },
          description,
          about: [
            { '@type': 'Car', name: ev.name, brand: ev.brand, vehicleConfiguration: ev.segment },
            { '@type': 'Car', name: ice.name, brand: ice.brand, vehicleConfiguration: ice.segment },
          ],
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'หน้าแรก', item: `${SITE_BASE}/` },
            { '@type': 'ListItem', position: 2, name: 'เทียบรถทั้งหมด', item: `${SITE_BASE}/compare/` },
            { '@type': 'ListItem', position: 3, name: `${ev.name} vs ${ice.name}`, item: `${SITE_BASE}${path}` },
          ],
        },
      ),
      body,
    });
  }

  function dcCharge() {
    const ev = EVS.find((v) => v.slug === 'byd-dolphin') || EVS[0];
    const spec = {
      batteryKwh: ev.batteryKwh,
      dcChargingKw: ev.dcChargingKw,
      efficiencyKwhPer100km: ev.efficiencyKwhPer100km,
      startSoc: 20,
      targetSoc: 80,
    };
    const peak = calculateDcNetworks({ ...spec, period: 'peak' });
    const offpeak = calculateDcNetworks({ ...spec, period: 'offpeak' });
    const cheap = peak.cheapest;
    const dear = peak.priciest;
    const offCheap = offpeak.cheapest;
    const diffPeakOff = Math.max(0, cheap.cost - offCheap.cost);

    const faqs = [
      {
        q: 'ตู้ DC ค่ายไหนถูกที่สุดในประเทศไทย?',
        a: `ที่การชาร์จ ${formatNumber(peak.startSoc)}→${formatNumber(peak.targetSoc)}% ของ ${ev.name} ช่วง Peak ค่ายที่ถูกที่สุดคือ ${cheap.name} อยู่ที่ ${THB(cheap.rate, 2)} บาท/หน่วย หรือประมาณ ${THB(cheap.cost)} ต่อครั้ง ขณะที่ ${dear.name} อยู่ที่ ${THB(dear.rate, 2)} บาท/หน่วย หรือ ${THB(dear.cost)} ต่อครั้ง — เรตจริงขึ้นกับพื้นที่ โปรสมาชิก และเวลาที่ชาร์จ`,
      },
      {
        q: 'Peak กับ Off-Peak ต่างกันแค่ไหนสำหรับตู้ DC?',
        a: `หลายค่ายคิดเรตกลางวันจันทร์–ศุกร์ 09:00–22:00 สูงกว่ากลางคืนและวันหยุด ตัวอย่างนี้ ${ev.name} จ่าย ${THB(cheap.cost)} ช่วง Peak และ ${THB(offCheap.cost)} ช่วง Off-Peak ที่ ${offCheap.name} — ต่างกัน ${THB(diffPeakOff)} ต่อการชาร์จหนึ่งครั้ง`,
      },
      {
        q: 'ทำไมชาร์จ 20–80% ใช้ไฟมากกว่าความจุแบตที่เพิ่มขึ้น?',
        a: `เพราะมีการสูญเสียประมาณ ${formatNumber(peak.lossPct)}% ระหว่างตู้กับแบตเตอรี่ ตัวอย่างนี้ได้ไฟเข้าแบต ${formatNumber(peak.energyToBatteryKwh, 1)} kWh แต่ถูกคิดเงินที่มิเตอร์ ${formatNumber(peak.energyFromGridKwh, 1)} kWh ตัวเลขที่จ่ายจริงจึงเป็นตัวหลัง`,
      },
      {
        q: 'ทำไมตู้ 250 kW ไม่ได้ทำให้ชาร์จเร็วขึ้นสำหรับรถทุกรุ่น?',
        a: `เวลาชาร์จคิดจากกำลัง DC ที่รถรับได้เป็นเพดาน ไม่ใช่กำลังของตู้ ${ev.name} รับได้ ${formatNumber(ev.dcChargingKw)} kW ดังนั้นเวลาในตารางจึงใกล้เคียงกันทุกค่าย — รถที่รับไฟได้ 170 kW อย่าง Tesla Model 3 จึงได้เปรียบเฉพาะตู้ที่จ่ายไฟได้สูงจริง`,
      },
      {
        q: 'ราคาในตารางนี้ใช้ได้จริงแค่ไหน?',
        a: 'เป็นค่าประมาณปลายปี 2026 จากราคาหน้าตู้และในแอปของแต่ละค่าย แต่ละสถานีคิดต่างกันตามพื้นที่ ค่าไฟของการไฟฟ้า และโปรโมชันรายไตรมาส บางแห่งมีค่าจอดเมื่อชาร์จเต็มแล้วไม่ถอดสาย ควรตรวจราคาในแอปก่อนชาร์จทุกครั้ง',
      },
    ];

    const relatedTools = [
      {
        href: '/guides/dc-charging-networks-thailand/',
        title: 'คู่มือเทียบค่าชาร์จ DC ทุกค่าย',
        copy: 'ตารางราคาต่อหน่วย ค่าชาร์จต่อ 100 กม. และวิธีเลือกค่ายให้จ่ายน้อยที่สุด',
      },
      {
        href: '/',
        title: 'เครื่องคำนวณ EV vs ICE 5–10 ปี',
        copy: 'ดูว่าค่าไฟ DC ทั้งปีของรถคันนี้หนักแค่ไหนเมื่อเทียบกับค่าน้ำมัน',
      },
    ];

    const body = `
<section class="hero">
  <div class="container">
    <div class="hero-split">
      <div class="hero-copy">
        <p class="eyebrow">เครื่องมือ 4 · ค่าชาร์จ DC สาธารณะ</p>
        <h1>ตู้ DC ค่ายไหนถูกที่สุด? <span>เทียบ 6 เครือข่ายในไทยก่อนออกทริป</span></h1>
        <p class="lead">เลือก SoC เริ่ม–สิ้นสุด และช่วงเวลาที่ชาร์จ แล้วดูอันดับค่าชาร์จของ PTT EV Station PluZ, PEA VOLTA, Elexa, ReverSharger, Tesla Supercharger และ EA Anywhere — คิดไฟที่จ่ายจริงเมื่อสูญเสีย ${formatNumber(peak.lossPct)}% พร้อมเวลาและค่าไฟต่อกิโลเมตร</p>
        <div class="hero-meta">
          <span class="pill">${formatNumber(peak.networkCount)} เครือข่าย</span>
          <span class="pill">Peak / Off-Peak</span>
          <span class="pill">สูญเสีย ${formatNumber(peak.lossPct)}%</span>
          <span class="pill">อ้างอิง ${esc(META.updated)}</span>
        </div>
      </div>
      ${ui.heroImage(EDITORIAL_IMAGES.dcCharge)}
    </div>
  </div>
</section>

<section class="section" id="calculator">
  <div class="container">
    <div class="calc-layout">
      <aside class="calc-form-col">
        <div class="card calc-panel">
          <div class="card-head">
            <div>
              <h2 class="card-title">ตั้งค่าการชาร์จหนึ่งครั้ง</h2>
              <p class="card-sub">ค่าเริ่มต้นอ้างอิง ${esc(ev.name)} (${formatNumber(ev.batteryKwh, 1)} kWh · DC ${formatNumber(ev.dcChargingKw)} kW)</p>
            </div>
          </div>
          <form class="stack" data-dc-form>
            <div class="field">
              <label class="label" for="dc-ev">รุ่นรถ EV</label>
              <select id="dc-ev">
                ${EVS.map((v) => `<option value="${esc(v.slug)}"${v.slug === ev.slug ? ' selected' : ''}>${esc(v.name)} — ${formatNumber(v.batteryKwh, 1)} kWh · DC ${formatNumber(v.dcChargingKw)} kW</option>`).join('\n                ')}
              </select>
              <span class="field-hint">เวลาในตารางคิดจากกำลัง DC ของรถ ไม่ใช่กำลังสูงสุดของตู้</span>
            </div>
            <details class="advanced-panel" data-dc-custom>
              <summary>
                <span class="advanced-title">กำหนดแบตและกำลังชาร์จเอง</span>
                <span class="advanced-tag">ไม่บังคับ</span>
              </summary>
              <div class="advanced-body">
                <div class="field-grid">
                  <div class="field">
                    <label class="label" for="dc-battery">ความจุแบต (kWh)</label>
                    <input type="number" id="dc-battery" min="10" max="180" step="0.1" inputmode="decimal" placeholder="${formatNumber(ev.batteryKwh, 1)}">
                    <span class="field-hint">เว้นว่าง = ใช้ค่าของรุ่นที่เลือก</span>
                  </div>
                  <div class="field">
                    <label class="label" for="dc-kw">กำลังชาร์จ DC สูงสุด (kW)</label>
                    <input type="number" id="dc-kw" min="10" max="350" step="1" inputmode="numeric" placeholder="${formatNumber(ev.dcChargingKw)}">
                    <span class="field-hint">เว้นว่าง = ใช้ค่าของรุ่นที่เลือก</span>
                  </div>
                </div>
              </div>
            </details>
            <div class="field">
              <label class="label" for="dc-start">SoC เริ่มต้น <output id="dc-start-out" for="dc-start">${formatNumber(peak.startSoc)}%</output></label>
              <input type="range" id="dc-start" min="0" max="100" step="5" value="${formatNumber(peak.startSoc)}" data-suffix="%">
            </div>
            <div class="field">
              <label class="label" for="dc-target">SoC เป้าหมาย <output id="dc-target-out" for="dc-target">${formatNumber(peak.targetSoc)}%</output></label>
              <input type="range" id="dc-target" min="0" max="100" step="5" value="${formatNumber(peak.targetSoc)}" data-suffix="%">
              <span class="field-hint">ช่วง 20–80% คือช่วงที่ได้ไฟเร็วที่สุดต่อนาที · 80–100% ช้าและแพงต่อหน่วยมากกว่า</span>
            </div>
            <div class="field">
              <span class="label">ช่วงเวลาที่ชาร์จ</span>
              <div class="segmented" data-dc-period role="radiogroup" aria-label="ช่วงเวลาที่ชาร์จ">
                ${DC_PERIODS.map((period, index) => `<label><input type="radio" name="dc-period" value="${period.key}"${index === 0 ? ' checked' : ''}><span>${esc(period.label)}</span></label>`).join('\n                ')}
              </div>
              <span class="field-hint">Peak = ${esc(DC_PERIODS[0].detail)} · Off-Peak = ${esc(DC_PERIODS[1].detail)}</span>
            </div>
            <div class="btn-row">
              <button class="btn btn-primary" type="button" data-share>คัดลอกลิงก์ผลคำนวณ</button>
              <button class="btn btn-ghost" type="button" data-print>พิมพ์ / บันทึก PDF</button>
            </div>
          </form>
        </div>
      </aside>
      <div class="stack calc-result-col">
        <div class="verdict ev" id="dc-verdict">${dcVerdictInner(peak)}</div>
        <div class="card">
          <div class="kpi-grid" id="dc-kpis" style="margin-top:0">${dcKpis(peak)}</div>
        </div>
        <div class="card" id="dc-table">${dcTable(peak)}</div>
        ${ui.adSlot()}
      </div>
    </div>

    <div class="grid two" style="margin-top:1.4rem">
      <div class="card">
        <h2 class="card-title">ทำไมค่าไฟต่อครั้งไม่เท่ากันทั้งที่ราคาใกล้กัน</h2>
        <div id="dc-why">${dcWhy(peak, offpeak)}</div>
      </div>
      <div class="card">
        <h2 class="card-title">ข้อจำกัดที่บอกตรง ๆ</h2>
        <ul class="assumption-list">
          <li>ราคาเป็นค่าประมาณปลายปี 2026 จากราคาหน้าตู้และในแอป แต่ละสถานีคิดต่างกันตามพื้นที่และการไฟฟ้าเจ้าของตู้</li>
          <li>ไม่คิดโปรสมาชิก ส่วนลดแอป และค่าธรรมเนียมรายนาที ซึ่งอาจทำให้ถูกหรือแพงกว่าตาราง 10–20%</li>
          <li>เวลาชาร์จเป็นค่าประมาณรวมการลดกำลังช่วงท้ายแบตแล้ว สภาพอากาศและอุณหภูมิแบตเปลี่ยนได้หลายนาที</li>
          <li>ถ้าชาร์จตู้เดียวกันร่วมกับรถคันอื่น กำลังไฟอาจถูกแบ่งครึ่งและเวลานานขึ้น</li>
        </ul>
        ${ui.decisionLinks(['evInsurance', 'carLoan'], relatedTools)}
      </div>
    </div>

    <div class="card faq" style="margin-top:1.4rem">
      <h2 class="card-title">คำถามที่พบบ่อย: ค่าชาร์จ DC ในไทย</h2>
      ${faqs
        .map(
          (item, index) => `<details${index === 0 ? ' open' : ''}>
        <summary>${esc(item.q)}</summary>
        <p>${esc(item.a)}</p>
      </details>`,
        )
        .join('\n      ')}
      <p class="panel-note">อ่านต่อ: <a href="${link('/guides/dc-charging-networks-thailand/')}">คู่มือเทียบค่าชาร์จ DC ทุกค่ายในไทย</a> · <a href="${link('/')}">เครื่องคำนวณต้นทุนรวม EV vs น้ำมัน</a></p>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="section-head">
      <h2>เครื่องมือที่ใช้คู่กัน</h2>
      <a href="${link('/guides/')}">คู่มือทั้งหมด</a>
    </div>
    ${ui.toolLinks(relatedTools)}
  </div>
</section>`;

    return ui.layout({
      title: `ตู้ DC ค่ายไหนถูกที่สุด? เทียบค่าชาร์จ 6 เครือข่ายในไทย | ${SITE_NAME}`,
      description: truncate(
        `เทียบค่าชาร์จ DC 6 เครือข่ายในไทยแบบ Peak/Off-Peak เลือก SoC เริ่ม–สิ้นสุด ดูไฟที่จ่ายจริงเมื่อสูญเสีย ${formatNumber(peak.lossPct)}% ค่าไฟต่อครั้ง ต่อ กม. และเวลาชาร์จจากกำลัง DC ของรถคุณ`,
      ),
      path: '/dc-charge/',
      page: 'dc-charge',
      image: EDITORIAL_IMAGES.dcCharge,
      bodyAttrs: ` data-default-ev="${esc(ev.slug)}"`,
      scripts: ui.PAGE_SCRIPTS,
      jsonld: jsonLd(
        {
          '@type': 'WebApplication',
          name: `เครื่องคำนวณเทียบค่าชาร์จ DC 6 เครือข่ายในไทย | ${SITE_NAME}`,
          url: `${SITE_BASE}/dc-charge/`,
          applicationCategory: 'FinanceApplication',
          operatingSystem: 'Web',
          inLanguage: 'th',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'THB' },
          description:
            'เปรียบเทียบค่าชาร์จ DC ของ PTT EV Station PluZ, PEA VOLTA, Elexa, ReverSharger, Tesla Supercharger และ EA Anywhere ตาม SoC และช่วงเวลา Peak/Off-Peak',
        },
        {
          '@type': 'FAQPage',
          mainEntity: faqs.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'หน้าแรก', item: `${SITE_BASE}/` },
            { '@type': 'ListItem', position: 2, name: 'เทียบค่าชาร์จ DC', item: `${SITE_BASE}/dc-charge/` },
          ],
        },
      ),
      body,
    });
  }

  function usedEv() {
    const ev = EVS.find((v) => v.slug === 'byd-atto-3') || EVS[0];
    const ice = ICES.find((v) => v.slug === 'toyota-yaris-cross-hev') || ICES[0];
    const base = {
      soh: USED_EV_DEFAULTS.soh,
      ageYears: USED_EV_DEFAULTS.ageYears,
      warrantyYears: USED_EV_DEFAULTS.warrantyYears,
      annualKm: USED_EV_DEFAULTS.annualKm,
    };
    const result = calculateUsedEvTco({ ev, ice, ...base });
    const risky = calculateUsedEvTco({
      ev,
      ice,
      soh: 78,
      ageYears: 6,
      warrantyYears: 1,
      annualKm: USED_EV_DEFAULTS.annualKm,
    });
    const cheapRun = calculateUsedEvTco({ ev, ice, ...base, lifestyle: 'condo' });

    const faqs = [
      {
        q: 'EV มือสองที่ SoH 92% ยังน่าใช้ไหม?',
        a: `SoH ${formatNumber(result.soh)}% หมายถึงระยะทางที่ใช้ได้จริงเหลือประมาณ ${formatNumber(result.realRangeKm)} กม. จาก ${formatNumber(result.newRangeKm)} กม. ตอนใหม่ หรือหายไป ${formatNumber(result.rangeLossKm)} กม. ซึ่งยังเพียงพอกับการใช้งานประจำวัน ที่ ${formatNumber(result.annualKm)} กม./ปี ต้นทุนสุทธิ ${result.years} ปีอยู่ที่ ${THB(result.used.total)}`,
      },
      {
        q: 'EV มือสองคุ้มกว่าป้ายแดงจริงไหม?',
        a: `ในตัวอย่างนี้ ${ev.name} มือสองที่ ${formatNumber(result.soh)}% ราคา ${THB(result.askingPrice)} มีต้นทุนสุทธิ ${result.years} ปี ${THB(result.used.total)} เทียบป้ายแดงรุ่นเดียวกัน ${THB(result.new.total)} ต่างกัน ${THB(Math.max(0, result.differenceVsNew))} ตัวเลขนี้เปลี่ยนตามราคาที่ต่อรองได้และสภาพแบตจริง`,
      },
      {
        q: 'วารันตีแบตเหลือไม่ครบ 5 ปี อันตรายแค่ไหน?',
        a: `ถ้าวารันตีเหลือ ${formatNumber(risky.warrantyYears, 0)} ปีและ SoH ${formatNumber(risky.soh)}% แบบจำลองนี้เผื่อความเสี่ยงแบตไว้ ${THB(risky.battery.buffer)} จากค่าเปลี่ยนแพ็คประมาณ ${THB(risky.battery.replacementCost)} เพราะความเสี่ยงตกอยู่กับคุณหลังวารันตีหมด`,
      },
      {
        q: 'ทำไมค่าเสื่อมของ EV มือสองถึงคิดจากราคาที่จ่าย ไม่ใช่ราคาป้ายแดง?',
        a: `เพราะเงินที่คุณจะหายไปจริงคือ ${THB(result.askingPrice)} ที่จ่ายวันนี้ ลบมูลค่าขายต่อของรถอายุ ${formatNumber(result.ageYears + result.years, 0)} ปี ซึ่งประเมินไว้ที่ ${THB(result.used.resaleValue)} — ไม่ใช่ราคาป้ายแดงที่คนแรกจ่ายไปแล้ว`,
      },
      {
        q: 'ชาร์จที่คอนโดแพงกว่าชาร์จที่บ้านแค่ไหน?',
        a: `ที่ ${formatNumber(result.annualKm)} กม./ปี ค่าไฟแบบชาร์จบ้านช่วง TOU อยู่ที่ ${THB(result.energyYear)} ต่อปี แต่ถ้าพึ่งตู้สาธารณะ 100% จะอยู่ที่ ${THB(cheapRun.energyYear)} ต่อปี ต่างกัน ${THB(Math.max(0, cheapRun.energyYear - result.energyYear))} ต่อปี ซึ่งกดผลตอบแทนของ EV มือสองลง`,
      },
    ];

    const relatedTools = [
      {
        href: '/guides/used-ev-buying-guide/',
        title: 'เช็กลิสต์ 10 ข้อก่อนซื้อ EV มือสอง',
        copy: 'วิธีวัด SoH จริงด้วย OBD วารันตีแบตโอนได้ไหม และราคาที่ควรจ่ายตามค่าเสื่อม',
      },
      {
        href: '/dc-charge/',
        title: 'เทียบค่าชาร์จ DC 6 เครือข่าย',
        copy: 'ถ้าต้องพึ่งตู้สาธารณะ ดูว่าค่ายไหนถูกที่สุดและจ่ายต่อครั้งเท่าไร',
      },
    ];

    const body = `
<section class="hero">
  <div class="container">
    <div class="hero-split">
      <div class="hero-copy">
        <p class="eyebrow">เครื่องมือ 5 · EV มือสองและสุขภาพแบต</p>
        <h1>EV มือสองคุ้มไหม? <span>คำนวณจาก SoH ราคาที่ขอ และวารันตีที่เหลือ</span></h1>
        <p class="lead">ใส่ราคาที่ประกาศขายกับ SoH จริงของรถ แล้วเทียบต้นทุนสุทธิ ${result.years} ปีกับป้ายแดงรุ่นเดียวกันและรถน้ำมัน/ไฮบริดที่คุณกำลังดูอยู่ — คิดค่าเสื่อม ค่าไฟ ประกัน ภาษี และเผื่อความเสี่ยงแบตเมื่อพ้นวารันตี</p>
        <div class="hero-meta">
          <span class="pill">SoH ${formatNumber(result.soh)}% = ${formatNumber(result.realRangeKm)} กม.</span>
          <span class="pill">ต้นทุนสุทธิ ${result.years} ปี ${THB(result.used.total)}</span>
          <span class="pill">เทียบ ${esc(ice.name)}</span>
          <span class="pill">อ้างอิง ${esc(META.updated)}</span>
        </div>
      </div>
      ${ui.heroImage(EDITORIAL_IMAGES.usedEv)}
    </div>
  </div>
</section>

<section class="section" id="calculator">
  <div class="container">
    <div class="calc-layout">
      <aside class="calc-form-col">
        <div class="card calc-panel">
          <div class="card-head">
            <div>
              <h2 class="card-title">ข้อมูลรถคันที่คุณกำลังดู</h2>
              <p class="card-sub">ตัวเลขทุกช่องเปลี่ยนผลลัพธ์ทันที — ไม่ต้องกดคำนวณ</p>
            </div>
          </div>
          <form class="stack" data-used-form>
            <div class="field">
              <label class="label" for="used-ev">รุ่น EV มือสอง</label>
              <select id="used-ev">
                ${EVS.map((v) => `<option value="${esc(v.slug)}"${v.slug === ev.slug ? ' selected' : ''}>${esc(v.name)} — ป้ายแดง ${THB(v.price)}</option>`).join('\n                ')}
              </select>
            </div>
            <div class="field">
              <label class="label" for="used-price">ราคาที่ประกาศขาย (บาท)</label>
              <input type="number" id="used-price" min="0" step="1000" inputmode="numeric" value="${formatNumber(result.askingPrice)}">
              <span class="field-hint">ค่าเริ่มต้น ${USED_EV_DEFAULTS.askingPricePct}% ของราคาป้ายแดง (${THB(result.newPrice)}) — ปรับตามประกาศจริง</span>
            </div>
            <div class="field">
              <label class="label" for="used-soh">สุขภาพแบต SoH <output id="used-soh-out" for="used-soh">${formatNumber(result.soh)}%</output></label>
              <input type="range" id="used-soh" min="50" max="100" step="1" value="${formatNumber(result.soh)}" data-suffix="%">
              <span class="field-hint">ต่ำกว่า 85% ถือว่าเริ่มเสี่ยง · 80% ลงไปควรต่อรองราคาหรือเดินหนี</span>
            </div>
            <div class="field-grid">
              <div class="field">
                <label class="label" for="used-age">อายุรถ (ปี)</label>
                <input type="number" id="used-age" min="0" max="15" step="1" inputmode="numeric" value="${formatNumber(result.ageYears)}">
              </div>
              <div class="field">
                <label class="label" for="used-warranty">วารันตีแบตที่เหลือ (ปี)</label>
                <input type="number" id="used-warranty" min="0" max="12" step="1" inputmode="numeric" value="${formatNumber(result.warrantyYears)}">
              </div>
            </div>
            <div class="field">
              <label class="label" for="used-km">ระยะทางที่ใช้ต่อปี <output id="used-km-out" for="used-km">${km(result.annualKm)} กม./ปี</output></label>
              <input type="range" id="used-km" min="5000" max="60000" step="1000" value="${formatNumber(result.annualKm)}" data-suffix="กม./ปี">
            </div>
            <div class="field">
              <label class="label" for="used-ice">เทียบกับรถน้ำมัน / ไฮบริด</label>
              <select id="used-ice">
                ${ICES.map((v) => `<option value="${esc(v.slug)}"${v.slug === ice.slug ? ' selected' : ''}>${esc(v.name)} — ${THB(v.price)}</option>`).join('\n                ')}
              </select>
            </div>
            <div class="field">
              <span class="label">การชาร์จที่ทำได้จริง</span>
              <div class="segmented" data-used-lifestyle role="radiogroup" aria-label="รูปแบบการชาร์จ">
                <label><input type="radio" name="used-lifestyle" value="house-tou" checked><span>บ้าน + TOU</span></label>
                <label><input type="radio" name="used-lifestyle" value="house-normal"><span>บ้าน มิเตอร์ปกติ</span></label>
                <label><input type="radio" name="used-lifestyle" value="condo"><span>คอนโด / DC</span></label>
              </div>
              <span class="field-hint">ชาร์จที่บ้านช่วง TOU ถูกที่สุด · คอนโดที่พึ่ง DC 100% จะกดผลตอบแทนลงมาก</span>
            </div>
            <div class="btn-row">
              <button class="btn btn-primary" type="button" data-share>คัดลอกลิงก์ผลคำนวณ</button>
              <button class="btn btn-ghost" type="button" data-print>พิมพ์ / บันทึก PDF</button>
            </div>
          </form>
        </div>
      </aside>
      <div class="stack calc-result-col">
        <div class="verdict ${result.verdict.tone}" id="used-verdict">${usedEvVerdictInner(result)}</div>
        <div class="card">
          <div class="kpi-grid" id="used-kpis" style="margin-top:0">${usedEvKpis(result)}</div>
        </div>
        <div class="card" id="used-table">${usedEvTable(result)}</div>
        ${ui.adSlot()}
      </div>
    </div>

    <div class="grid two" style="margin-top:1.4rem">
      <div class="card">
        <h2 class="card-title">อ่านผลลัพธ์อย่างไรไม่ให้หลง</h2>
        <ul class="assumption-list">
          <li><strong>ระยะจริง</strong> คือระยะทางที่ใช้ได้จริงคูณ SoH — แบตเหลือ ${formatNumber(result.soh)}% ก็วิ่งได้ประมาณ ${formatNumber(result.realRangeKm)} กม. จาก ${formatNumber(result.newRangeKm)} กม.</li>
          <li><strong>ค่าเสื่อม</strong> คิดจากเงินที่จ่ายวันนี้ลบมูลค่าขายต่อของรถอายุ ${formatNumber(result.ageYears + result.years, 0)} ปี ไม่ใช่ราคาป้ายแดง</li>
          <li><strong>ความเสี่ยงแบต</strong> จะถูกเผื่อเป็นเงินเฉพาะเมื่อ SoH ต่ำกว่า 85% หรือวารันตีเหลือไม่ครบ ${result.years} ปี</li>
          <li><strong>ต้นทุนสุทธิ</strong> คือผลรวมทุกก้อน รวมค่า wallbox และเงินเผื่อความเสี่ยง — ตัวเลขนี้เทียบกับป้ายแดงและรถน้ำมันได้ตรง ๆ</li>
        </ul>
      </div>
      <div class="card">
        <h2 class="card-title">เช็กลิสต์ก่อนจ่ายเงิน</h2>
        <ul class="assumption-list">
          <li>ขอดูรายงาน SoH จากศูนย์หรือ OBD2 ไม่ใช่ภาพหน้าจอจากแอปเจ้าของ</li>
          <li>ทดลองชาร์จ DC จริง 20→80% แล้วจับเวลาเทียบกับ ${formatNumber(result.dcChargingKw)} kW ของรุ่นนี้</li>
          <li>ตรวจว่าเล่มทะเบียนโอนแล้วและใบรับประกันแบตเดิมยังอยู่</li>
          <li>ถามราคาเปลี่ยนแพ็คแบตที่ศูนย์ และตรวจว่าเหลือวารันตีกี่ปีจริง</li>
        </ul>
        <p class="panel-note"><a href="${link('/guides/used-ev-buying-guide/')}">อ่านเช็กลิสต์ 10 ข้อฉบับเต็มก่อนซื้อ EV มือสอง</a></p>
        ${ui.decisionLinks(['evInsurance', 'carLoan', 'wallboxAffiliate'], relatedTools)}
      </div>
    </div>

    <div class="card faq" style="margin-top:1.4rem">
      <h2 class="card-title">คำถามที่พบบ่อย: EV มือสองและสุขภาพแบต</h2>
      ${faqs
        .map(
          (item, index) => `<details${index === 0 ? ' open' : ''}>
        <summary>${esc(item.q)}</summary>
        <p>${esc(item.a)}</p>
      </details>`,
        )
        .join('\n      ')}
      <p class="panel-note">อ่านต่อ: <a href="${link('/guides/used-ev-buying-guide/')}">คู่มือซื้อ EV มือสอง ตรวจ SoH และวารันตี</a> · <a href="${link('/')}">เครื่องคำนวณต้นทุนรวม EV vs น้ำมัน</a></p>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="section-head">
      <h2>เครื่องมือที่ใช้คู่กัน</h2>
      <a href="${link('/guides/')}">คู่มือทั้งหมด</a>
    </div>
    ${ui.toolLinks(relatedTools)}
  </div>
</section>`;

    return ui.layout({
      title: `EV มือสองคุ้มไหม? คำนวณ SoH แบตและราคาที่ควรจ่าย | ${SITE_NAME}`,
      description: truncate(
        `คำนวณ EV มือสองเทียบป้ายแดงและรถน้ำมัน 5 ปี จากราคาที่ประกาศขาย SoH จริง อายุรถ และวารันตีแบตที่เหลือ พร้อมเผื่อความเสี่ยงแบตและเช็กลิสต์ก่อนซื้อ`,
      ),
      path: '/used-ev/',
      page: 'used-ev',
      image: EDITORIAL_IMAGES.usedEv,
      bodyAttrs: ` data-default-ev="${esc(ev.slug)}" data-default-ice="${esc(ice.slug)}"`,
      scripts: ui.PAGE_SCRIPTS,
      jsonld: jsonLd(
        {
          '@type': 'WebApplication',
          name: `เครื่องคำนวณ EV มือสองและสุขภาพแบต (SoH) | ${SITE_NAME}`,
          url: `${SITE_BASE}/used-ev/`,
          applicationCategory: 'FinanceApplication',
          operatingSystem: 'Web',
          inLanguage: 'th',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'THB' },
          description:
            'เปรียบเทียบต้นทุน EV มือสองกับรถใหม่และรถน้ำมัน/ไฮบริด โดยปรับ SoH อายุรถ วารันตีแบตที่เหลือ และระยะทางต่อปี',
        },
        {
          '@type': 'FAQPage',
          mainEntity: faqs.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'หน้าแรก', item: `${SITE_BASE}/` },
            { '@type': 'ListItem', position: 2, name: 'EV มือสอง + SoH', item: `${SITE_BASE}/used-ev/` },
          ],
        },
      ),
      body,
    });
  }

  function about() {
    const acLossPct = formatNumber((1 - HOME_CHARGE_EFFICIENCY) * 100, 0);
    const dcLossPct = formatNumber((1 - DC_CHARGE_EFFICIENCY) * 100, 0);
    const officialSources = [
      {
        name: 'การไฟฟ้านครหลวง (MEA)',
        url: 'https://www.mea.or.th/',
        note: 'อัตราค่าไฟฟ้า TOU, มิเตอร์บ้านอยู่อาศัย และเงื่อนไขการขอมิเตอร์ในเขตกรุงเทพฯ นนทบุรี สมุทรปราการ',
      },
      {
        name: 'การไฟฟ้าส่วนภูมิภาค (PEA)',
        url: 'https://www.pea.co.th/',
        note: 'อัตราค่าไฟฟ้า TOU, ขั้นตอนขอขนานไฟโซลาร์รูฟ และข้อมูลเครือข่ายชาร์จ PEA VOLTA',
      },
      {
        name: 'การไฟฟ้าฝ่ายผลิตแห่งประเทศไทย (กฟผ. / EGAT)',
        url: 'https://www.egat.co.th/',
        note: 'ข้อมูลสถานีชาร์จ EleX by EGAT และข้อมูลพลังงานไฟฟ้าในประเทศ',
      },
      {
        name: 'สำนักงานนโยบายและแผนพลังงาน (สนพ. / EPPO)',
        url: 'https://www.eppo.go.th/',
        note: 'โครงสร้างราคาขายปลีกน้ำมันเชื้อเพลิงและข้อมูลนโยบายพลังงานไทย',
      },
      {
        name: 'สำนักงาน คปภ. (OIC)',
        url: 'https://www.oic.or.th/',
        note: 'หลักเกณฑ์และเงื่อนไขกรมธรรม์ประกันภัยรถยนต์ไฟฟ้าและการคุ้มครองผู้เอาประกันภัย',
      },
      {
        name: 'กรมการขนส่งทางบก (DLT)',
        url: 'https://www.dlt.go.th/',
        note: 'อัตราภาษีรถประจำปี (ป้ายภาษี) และการจดทะเบียนรถยนต์ไฟฟ้าในประเทศไทย',
      },
    ];

    const body = `
<div class="container">
  <nav class="breadcrumbs" aria-label="เส้นทางนำทาง">
    <ol>
      <li><a href="${link('/')}">หน้าแรก</a></li>
      <li aria-current="page">เกี่ยวกับเรา</li>
    </ol>
  </nav>
</div>

<section class="hero">
  <div class="container">
    <p class="eyebrow">เกี่ยวกับ ${esc(SITE_NAME)} · อัปเดตข้อมูล ${esc(META.updated)}</p>
    <h1>เกี่ยวกับเรา วิธีคำนวณ <span>และแหล่งข้อมูลอ้างอิง</span></h1>
    <p class="lead">${esc(SITE_NAME)} คือเว็บเครื่องมือคำนวณอิสระสำหรับคนไทยที่กำลังเทียบรถ EV กับรถน้ำมัน/ไฮบริด ค่าไฟชาร์จ และโซลาร์รูฟ — ไม่มีสปอนเซอร์จากค่ายรถหรือดีลเลอร์ และคำนวณทั้งหมดในเบราว์เซอร์ของคุณโดยไม่เก็บข้อมูลส่วนบุคคล</p>
    <div class="hero-meta">
      <span class="pill">${EVS.length} รถ EV</span>
      <span class="pill">${ICES.length} รถน้ำมัน / ไฮบริด</span>
      <span class="pill">${EVS.length * ICES.length} คู่เปรียบเทียบ</span>
      <span class="pill">อัปเดต ${esc(META.updated)}</span>
    </div>
  </div>
</section>

<section class="section">
  <div class="container stack">
    <div class="card">
      <h2 class="card-title">EVSolarThai คืออะไร</h2>
      <p class="muted">${esc(SITE_NAME)} สร้างขึ้นเพื่อให้คนซื้อรถในไทยเห็นต้นทุนรวมตลอดการถือครองจริง 5–10 ปี แทนที่จะดูแค่ราคาป้ายหรือค่าน้ำมันต่อกิโลเมตร เครื่องคำนวณทุกตัวและคู่มือทุกบทความใช้ชุดสมมติฐานเดียวกันจากฐานข้อมูลกลางของเว็บ ไม่ได้รับค่าจ้างรีวิวหรือสปอนเซอร์จากค่ายรถ ดีลเลอร์ หรือบริษัทไฟแนนซ์</p>
      <p class="muted">ตัวเลขทุกช่องสามารถปรับให้ตรงกับใบเสนอราคาและบิลค่าไฟจริงของคุณได้ทันที โดยโค้ดคำนวณทำงานฝั่งเบราว์เซอร์ 100% ไม่มีการส่งข้อมูลส่วนตัวไปยังเซิร์ฟเวอร์</p>
    </div>

    <div class="card">
      <h2 class="card-title">วิธีคำนวณและสมมติฐานหลัก (Methodology)</h2>
      <p class="muted">ทุกหน้าในเว็บดึงตัวเลขจากเครื่องยนต์คำนวณชุดเดียวกัน (อัปเดตฐานข้อมูลล่าสุด <strong>${esc(META.updated)}</strong>):</p>
      <ul class="assumption-list">
        <li><strong>อัตราค่าไฟฟ้า:</strong> TOU Off-Peak ${THB(TARIFFS.offPeak, 2)}/หน่วย · TOU On-Peak ${THB(TARIFFS.onPeak, 2)}/หน่วย · มิเตอร์ปกติ ${THB(TARIFFS.normal, 2)}/หน่วย · ตู้ DC สาธารณะเฉลี่ย ${THB(TARIFFS.publicDc, 2)}/หน่วย (รวมค่า Ft และ VAT โดยประมาณ)</li>
        <li><strong>ค่าสูญเสียพลังงานตอนชาร์จ:</strong> ชาร์จ AC ที่บ้านสูญเสียประมาณ ${acLossPct}% (ประสิทธิภาพ ${formatNumber(HOME_CHARGE_EFFICIENCY * 100, 0)}%) · ชาร์จ DC สาธารณะสูญเสียประมาณ ${dcLossPct}% (ประสิทธิภาพ ${formatNumber(DC_CHARGE_EFFICIENCY * 100, 0)}%)</li>
        <li><strong>ราคาน้ำมันอ้างอิง:</strong> Gasohol 95 ${THB(FUEL_PRICES['Gasohol 95'], 2)} · Gasohol 91 ${THB(FUEL_PRICES['Gasohol 91'], 2)} · E20 ${THB(FUEL_PRICES.E20, 2)} · ดีเซล ${THB(FUEL_PRICES.Diesel, 2)} บาท/ลิตร</li>
        <li><strong>ไฟแนนซ์และดอกเบี้ย (flat rate):</strong> เงินดาวน์ ${FINANCE.downPaymentPct}% ผ่อน ${FINANCE.loanYears} ปี ดอกเบี้ย EV ${formatNumber(FINANCE.evInterestRate, 2)}%/ปี · รถน้ำมัน/ไฮบริด ${formatNumber(FINANCE.iceInterestRate, 2)}%/ปี</li>
        <li><strong>อัตราค่าเสื่อมราคา (มูลค่าขายต่อ):</strong> แยกตามกลุ่มแบรนด์และสภาพคล่องตลาดมือสองไทย — รถน้ำมัน/ไฮบริดเจ้าตลาด (Toyota/Honda/Isuzu) ปีที่ 5 เหลือ ~58–60% (ปีที่ 10 ~33–35%), กลุ่มกลาง/PHEV (Mazda/Ford/BYD PHEV) ~50–52%, EV เจ้าตลาด (Tesla/BYD) ~46–48%, EV กลุ่มกลาง (MG/Deepal/GWM/AION/Geely) ~41–43% และ EV แบรนด์รอง ~36–38% (ค่าฐานกลาง ${RESALE.evPctAt5Yr}% / ${RESALE.icePctAt5Yr}% — ปรับแก้เองได้ในใบเสนอราคา)</li>
        <li><strong>โซลาร์รูฟ:</strong> ผลผลิตเฉลี่ย ${formatNumber(SOLAR.yieldPerKwpPerDay, 1)} หน่วย/kWp/วัน ค่าเสื่อมแผง ${formatNumber(SOLAR.degradation * 100, 1)}%/ปี ค่าบำรุงรักษา ${THB(SOLAR.annualMaintenance)}/ปี และค่าไฟบ้านอ้างอิง ${THB(SOLAR.retailRate, 2)}/หน่วย</li>
        <li><strong>รอบอัปเดตข้อมูล:</strong> ปรับปรุงราคารถ ค่าไฟ ราคาน้ำมัน และค่าเบี้ยประกันตามตลาดไทย (รอบล่าสุด ${esc(META.updated)} · ${EVS.length} รุ่น EV และ ${ICES.length} รุ่นน้ำมัน/ไฮบริด)</li>
      </ul>
    </div>

    <div class="card">
      <h2 class="card-title">แหล่งข้อมูลอ้างอิงทางการ</h2>
      <p class="muted">ข้อมูลโครงสร้างอัตราค่าไฟ ราคาน้ำมัน กฎเกณฑ์ภาษีรถ และหลักเกณฑ์ประกันภัยอ้างอิงจากหน่วยงานทางการในประเทศไทย:</p>
      <ul class="assumption-list">
        ${officialSources
          .map(
            (src) =>
              `<li><a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(src.name)}</a> — ${esc(src.note)}</li>`,
          )
          .join('\n        ')}
      </ul>
    </div>

    <div class="grid two">
      <div class="card">
        <h2 class="card-title">นโยบายลิงก์แนะนำ (Affiliate Disclosure)</h2>
        <p class="muted">บางหน้าของเว็บมีการ์ดหรือปุ่มที่มีป้ายกำกับชัดเจนว่า <strong>ลิงก์แนะนำ (Affiliate)</strong> เพื่อพาออกไปยังเว็บไซต์ผู้ให้บริการภายนอกผ่านเครือข่าย Affiliate (เช่น ACCESSTRADE, Shopee Affiliate สำหรับประกันรถยนต์ สินเชื่อทะเบียนรถยนต์ เครื่องชาร์จ Wallbox หรือโซลาร์รูฟ) หากคุณคลิกและสมัครหรือสั่งซื้อผ่านลิงก์ดังกล่าว เราอาจได้รับค่าแนะนำเล็กน้อยเพื่อช่วยดูแลค่าเซิร์ฟเวอร์และพัฒนาเครื่องมือให้ใช้งานฟรีต่อไป</p>
        <p class="muted">${esc(SITE_NAME)} เป็นเว็บไซต์ให้ข้อมูลและเครื่องคำนวณอิสระ <strong>ไม่ใช่นายหน้าประกันภัย ตัวแทนจำหน่าย หรือผู้ให้บริการสินเชื่อ</strong> ลิงก์แนะนำไม่บวกราคาเพิ่มกับผู้ใช้ และไม่มีผลต่อสูตรคำนวณ การจัดอันดับรถ หรือคำแนะนำใด ๆ บนเว็บนี้</p>
      </div>
      <div class="card">
        <h2 class="card-title">ข้อจำกัดความรับผิดชอบ (Disclaimer)</h2>
        <p class="muted">ตัวเลขและผลคำนวณทั้งหมดใน ${esc(SITE_NAME)} เป็นการประมาณการเพื่อประกอบการตัดสินใจและเปรียบเทียบเชิงสัมพันธ์เท่านั้น ไม่ใช่ใบเสนอราคา คำแนะนำทางการเงิน หรือข้อผูกพันทางกฎหมาย</p>
        <p class="muted">ราคารถ โปรโมชัน ดอกเบี้ยไฟแนนซ์ อัตราค่าไฟ Ft ราคาน้ำมัน และเงื่อนไขกรมธรรม์เปลี่ยนแปลงได้ตลอดเวลา กรุณาตรวจสอบเงื่อนไขจริงกับผู้จำหน่าย ธนาคาร การไฟฟ้า หรือบริษัทประกันภัยก่อนทำสัญญาทุกครั้ง</p>
      </div>
    </div>

    <div class="card">
      <h2 class="card-title">เริ่มใช้งานเครื่องคำนวณ</h2>
      ${ui.linkList()}
    </div>
  </div>
</section>`;

    return ui.layout({
      title: `เกี่ยวกับ ${SITE_NAME} วิธีคำนวณ และแหล่งข้อมูลอ้างอิง`,
      description: `รู้จัก ${SITE_NAME} เว็บคำนวณต้นทุนรถ EV ค่าไฟ TOU และโซลาร์รูฟอิสระ พร้อมสมมติฐานการคำนวณ แหล่งข้อมูลอ้างอิงทางการ และนโยบายลิงก์แนะนำ (Affiliate)`,
      path: '/about/',
      page: 'about',
      jsonld: jsonLd(
        {
          '@type': 'AboutPage',
          name: `เกี่ยวกับ ${SITE_NAME} วิธีคำนวณ และแหล่งข้อมูลอ้างอิง`,
          url: `${SITE_BASE}/about/`,
          inLanguage: 'th',
          description:
            'เว็บเครื่องมือคำนวณต้นทุนรถ EV ค่าไฟชาร์จ และโซลาร์รูฟอิสระสำหรับคนไทย พร้อมสมมติฐานการคำนวณ แหล่งข้อมูลทางการ และนโยบายลิงก์แนะนำ (Affiliate)',
          isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_BASE}/` },
          about: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_BASE}/` },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'หน้าแรก', item: `${SITE_BASE}/` },
            { '@type': 'ListItem', position: 2, name: 'เกี่ยวกับเรา', item: `${SITE_BASE}/about/` },
          ],
        },
      ),
      body,
    });
  }

  function privacy() {
    const body = `
<div class="container">
  <nav class="breadcrumbs" aria-label="เส้นทางนำทาง">
    <ol>
      <li><a href="${link('/')}">หน้าแรก</a></li>
      <li aria-current="page">นโยบายความเป็นส่วนตัว</li>
    </ol>
  </nav>
</div>

<section class="hero">
  <div class="container">
    <p class="eyebrow">นโยบายความเป็นส่วนตัว · อัปเดตล่าสุด ${esc(META.updated)}</p>
    <h1>นโยบายความเป็นส่วนตัว <span>(Privacy Policy)</span></h1>
    <p class="lead">${esc(SITE_NAME)} ให้ความสำคัญกับความเป็นส่วนตัวของผู้ใช้งานตามแนวทาง พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล (PDPA) หน้านี้สรุปชัดเจนว่าเว็บเก็บหรือไม่เก็บข้อมูลอะไร ใช้คุกกี้จากบริการใด และคุณสามารถจัดการการตั้งค่าได้อย่างไร</p>
    <div class="hero-meta">
      <span class="pill">คำนวณในเบราว์เซอร์ 100%</span>
      <span class="pill">ไม่ต้องสมัครสมาชิก</span>
      <span class="pill">อัปเดต ${esc(META.updated)}</span>
    </div>
  </div>
</section>

<section class="section">
  <div class="container stack">
    <div class="card">
      <h2 class="card-title">1. ข้อมูลที่เว็บเก็บและไม่เก็บ</h2>
      <p class="muted">เครื่องคำนวณทั้งหมดบน ${esc(SITE_NAME)} ทำงานฝั่งเบราว์เซอร์ของผู้ใช้งาน (client-side) โดยตรง ตัวเลขที่คุณกรอก เช่น ราคารถ ระยะทางต่อปี ค่าไฟ หรือเงื่อนไขไฟแนนซ์ จะถูกประมวลผลบนอุปกรณ์ของคุณเท่านั้น</p>
      <ul class="assumption-list">
        <li><strong>ข้อมูลที่เราไม่เก็บ:</strong> เราไม่เก็บชื่อ-นามสกุล เบอร์โทรศัพท์ อีเมล ทะเบียนรถ เลขบัตร หรือข้อมูลส่วนบุคคลใด ๆ ที่คุณกรอกในเครื่องคำนวณไว้บนเซิร์ฟเวอร์ และไม่มีระบบสมัครสมาชิกหรือล็อกอิน</li>
        <li><strong>การแชร์ลิงก์ผลคำนวณ:</strong> เมื่อคุณกดคัดลอกลิงก์ผลคำนวณ ค่าพารามิเตอร์จะถูกแนบไว้ใน URL ของเบราว์เซอร์เพื่อให้คุณส่งต่อหรือเปิดดูซ้ำได้เอง โดยไม่ได้บันทึกลงฐานข้อมูลของเว็บ</li>
      </ul>
    </div>

    <div class="card">
      <h2 class="card-title">2. คุกกี้และการวิเคราะห์ผู้เข้าชม (Google Analytics 4)</h2>
      <p class="muted">เว็บไซต์นี้ใช้บริการ <strong>Google Analytics 4 (GA4)</strong> เพื่อรวบรวมสถิติการเข้าชมแบบไม่ระบุตัวตน เช่น หน้าที่ได้รับความนิยม ประเภทอุปกรณ์ และภาพรวมการใช้งาน เพื่อนำมาปรับปรุงเนื้อหาและเครื่องคำนวณให้ตรงความต้องการของผู้ใช้มากขึ้น</p>
      <ul class="assumption-list">
        <li>GA4 อาจวางคุกกี้หรือใช้ตัวระบุแบบไม่ระบุตัวตนบนเบราว์เซอร์ของคุณตามนโยบายความเป็นส่วนตัวของ Google</li>
        <li><strong>วิธีปิดหรือปฏิเสธคุกกี้:</strong> คุณสามารถปิดการรับคุกกี้ได้จากการตั้งค่าในเบราว์เซอร์ของคุณ (Chrome, Safari, Edge, Firefox) หรือติดตั้งส่วนเสริม <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener noreferrer">Google Analytics Opt-out Browser Add-on</a> เพื่อหยุดการส่งข้อมูลไปยัง Google Analytics</li>
      </ul>
    </div>

    <div class="card">
      <h2 class="card-title">3. โฆษณา (Google AdSense)</h2>
      <p class="muted">เพื่อสนับสนุนค่าใช้จ่ายในการดูแลเว็บไซต์และให้บริการเครื่องคำนวณฟรี เว็บไซต์นี้อาจแสดงโฆษณาผ่าน <strong>Google AdSense</strong> และเครือข่ายพันธมิตรโฆษณาของ Google</p>
      <ul class="assumption-list">
        <li>Google และผู้ให้บริการโฆษณาบุคคลที่สามอาจใช้คุกกี้ (รวมถึงคุกกี้ DoubleClick) เพื่อแสดงโฆษณาที่สอดคล้องกับความสนใจของผู้เข้าชม (personalized ads) จากประวัติการเข้าชมเว็บไซต์นี้หรือเว็บไซต์อื่น</li>
        <li><strong>การจัดการการตั้งค่าโฆษณา:</strong> คุณสามารถตรวจสอบหรือปิดโฆษณาตามความสนใจได้ตลอดเวลาที่ <a href="https://adssettings.google.com/" target="_blank" rel="noopener noreferrer">Google Ads Settings (adssettings.google.com)</a></li>
      </ul>
    </div>

    <div class="card">
      <h2 class="card-title">4. ลิงก์แนะนำ (Affiliate Links)</h2>
      <p class="muted">บางหน้าของเว็บอาจมีลิงก์แนะนำสินค้าและบริการที่ติดป้ายกำกับชัดเจนว่า <strong>ลิงก์แนะนำ (Affiliate)</strong> เพื่อพาออกไปยังเว็บไซต์ผู้ให้บริการภายนอก (เช่น ผ่านเครือข่าย ACCESSTRADE หรือ Shopee Affiliate สำหรับประกันรถยนต์ สินเชื่อทะเบียนรถยนต์ เครื่องชาร์จ Wallbox หรือโซลาร์รูฟ)</p>
      <ul class="assumption-list">
        <li>เมื่อคุณคลิกลิงก์แนะนำ (Affiliate) แพลตฟอร์มปลายทางอาจเก็บคุกกี้ตามนโยบายความเป็นส่วนตัวของแพลตฟอร์มนั้น ๆ เพื่อบันทึกการอ้างอิงและคำนวณค่าแนะนำให้เว็บไซต์</li>
        <li>${esc(SITE_NAME)} เป็นเว็บข้อมูลอิสระ ไม่ใช่นายหน้าประกันภัยหรือผู้ให้สินเชื่อ การสมัครหรือสั่งซื้อผ่านลิงก์แนะนำไม่มีการบวกราคาเพิ่ม และไม่มีผลต่อสูตรคำนวณหรือคำแนะนำบนเว็บไซต์</li>
      </ul>
    </div>

    <div class="card">
      <h2 class="card-title">5. การติดต่อและการอัปเดตนโยบาย</h2>
      <p class="muted">นโยบายความเป็นส่วนตัวนี้อาจมีการปรับปรุงให้สอดคล้องกับการเปลี่ยนแปลงของบริการหรือกฎหมายที่เกี่ยวข้อง โดยจะแสดงวันที่อัปเดตล่าสุดไว้ที่ด้านบนของหน้านี้ (อัปเดตล่าสุด: <strong>${esc(META.updated)}</strong>)</p>
      <p class="muted">ดูรายละเอียดเกี่ยวกับทีมจัดทำ วิธีคำนวณ และแหล่งข้อมูลอ้างอิงเพิ่มเติมได้ที่หน้า <a href="${link('/about/')}">เกี่ยวกับเรา · วิธีคำนวณ</a></p>
    </div>

    <div class="card">
      <h2 class="card-title">กลับไปใช้งานเครื่องคำนวณ</h2>
      ${ui.linkList()}
    </div>
  </div>
</section>`;

    return ui.layout({
      title: `นโยบายความเป็นส่วนตัว (Privacy Policy) | ${SITE_NAME}`,
      description: `นโยบายความเป็นส่วนตัวของ ${SITE_NAME}: การทำงานฝั่งเบราว์เซอร์ การใช้คุกกี้ Google Analytics 4 (GA4), Google AdSense และลิงก์แนะนำ (Affiliate) ตามแนวทาง PDPA`,
      path: '/privacy/',
      page: 'privacy',
      jsonld: jsonLd(
        {
          '@type': 'WebPage',
          name: `นโยบายความเป็นส่วนตัว (Privacy Policy) | ${SITE_NAME}`,
          url: `${SITE_BASE}/privacy/`,
          inLanguage: 'th',
          description:
            'นโยบายความเป็นส่วนตัวของ EVSolarThai ครอบคลุมการทำงานฝั่งเบราว์เซอร์ การใช้คุกกี้ Google Analytics 4 (GA4), Google AdSense และลิงก์แนะนำ (Affiliate) ตามแนวทาง PDPA',
          isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_BASE}/` },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'หน้าแรก', item: `${SITE_BASE}/` },
            { '@type': 'ListItem', position: 2, name: 'นโยบายความเป็นส่วนตัว', item: `${SITE_BASE}/privacy/` },
          ],
        },
      ),
      body,
    });
  }

  return { home, charging, solar, dcCharge, usedEv, about, privacy, compareIndex, compareDetail };
}
