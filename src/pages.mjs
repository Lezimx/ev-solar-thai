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
  FUEL_PRICES,
  TARIFFS,
  SOLAR,
  FINANCE,
  RESALE,
  LIFESTYLES,
} from './calc.mjs';
import { esc, THB, km, truncate, jsonLd, createLinker } from './ui.mjs';
import { savingsPhrase, breakEvenText, pct } from './view.mjs';

const BASE = { annualKm: 15000, years: 10 };

function staticSummary(ctx, ev, ice) {
  const scenarios = [
    { perDay: 40, annual: 40 * 365 },
    { perDay: 80, annual: 80 * 365 },
  ].map((s) => ({ ...s, result: calcEvVsIce({ ev, ice, annualKm: s.annual, years: 10 }) }));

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
      <div class="table-wrap">
        <table class="data-table">
          <caption>ตัวเลขคงที่สำหรับผู้อ่านและ Googlebot — ปรับระยะทาง การชาร์จ และการผ่อนได้จากเครื่องคำนวณด้านล่าง</caption>
          <thead>
            <tr>
              <th scope="col">ตัวชี้วัด (10 ปี)</th>
              <th scope="col">40 กม./วัน</th>
              <th scope="col">80 กม./วัน</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(([label, fmt]) => `<tr><th scope="row" class="row-label">${esc(label)}</th>${cell(fmt)}</tr>`).join('\n            ')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function faqFor(ev, ice) {
  const base = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10 });
  const heavy = calcEvVsIce({ ev, ice, annualKm: 29200, years: 10 });
  const condo = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10, lifestyle: 'condo' });
  const loan = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10, paymentMode: 'loan' });
  const be = breakEvenText(base);
  const fuelPrice = FUEL_PRICES[ice.fuelType] ?? FUEL_PRICES['Gasohol 91'];

  return [
    {
      q: `${ev.name} กับ ${ice.name} ใน 10 ปี คันไหนประหยัดกว่ากัน?`,
      a: `ที่ 15,000 กม./ปี ${ev.name} มีค่าใช้จ่ายในการใช้ ${THB(base.ev.yearlyCost)} ต่อปี ขณะที่ ${ice.name} อยู่ที่ ${THB(base.ice.yearlyCost)} ต่อปี ต่างกัน ${savingsPhrase(base.annualSaving)} ต่อปี เมื่อรวมราคารถ ดอกเบี้ย และหักมูลค่าขายต่อปีที่ 10 แล้ว ส่วนต่างอยู่ที่ ${savingsPhrase(base.difference)}`,
    },
    {
      q: `จุดคุ้มทุนของ ${ev.name} อยู่ที่เท่าไหร่?`,
      a: `จุดคุ้มทุนอยู่ที่ ${be} โดยนับจากวันที่ออกรถที่ 15,000 กม./ปี — ตัวเลขนี้คือเดือนที่เงินที่จ่ายออกไปสะสมของทั้งสองคันเท่ากัน หลังจากนั้นส่วนต่างจะเพิ่มขึ้นเรื่อย ๆ`,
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
      a: `ยิ่งขับมากยิ่งคุ้ม ถ้าเพิ่มเป็น 80 กม./วัน (ประมาณ 29,200 กม./ปี) ${ev.name} จะประหยัดค่าใช้จ่ายในการใช้ได้ ${savingsPhrase(heavy.annualSaving)} ต่อปี และมีจุดคุ้มทุนที่ ${breakEvenText(heavy)}`,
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

function assumptionsCard() {
  return `<div class="card">
        <h3 class="card-title">สมมติฐานที่ใช้</h3>
        <ul class="assumption-list">
          <li>ค่าไฟ TOU off-peak ${formatNumber(TARIFFS.offPeak, 2)} บาท/kWh · มิเตอร์ปกติ ${formatNumber(TARIFFS.normal, 2)} บาท/kWh · DC สาธารณะ ${formatNumber(TARIFFS.publicDc, 2)} บาท/kWh</li>
          <li>Gasohol 91 ${formatNumber(FUEL_PRICES['Gasohol 91'], 2)} · Gasohol 95 ${formatNumber(FUEL_PRICES['Gasohol 95'], 2)} · ดีเซล ${formatNumber(FUEL_PRICES.Diesel, 2)} บาท/ลิตร</li>
          <li>สูญเสียตอนชาร์จบ้าน ~10% · DC ~5%</li>
          <li>ดอกเบี้ย flat rate: EV ${formatNumber(FINANCE.evInterestRate, 2)}% · น้ำมัน ${formatNumber(FINANCE.iceInterestRate, 2)}% ต่อปี เงินดาวน์ ${FINANCE.downPaymentPct}% ผ่อน ${FINANCE.loanYears} ปี</li>
          <li>มูลค่าขายต่อปีที่ 5: EV ${RESALE.evPctAt5Yr}% · น้ำมัน ${RESALE.icePctAt5Yr}% แล้วค่อย ๆ ลดลงตามอายุ</li>
          <li>ค่า wallbox + มิเตอร์ TOU 25,000 บาท (บ้านมิเตอร์ปกติ 15,000 บาท · คอนโด 0 บาท)</li>
          <li>ภาษีรถประจำปี (ป้ายภาษี) คิดตามขนาดมอเตอร์หรือเครื่องยนต์จริง: EV 250–600 บาท · รถน้ำมัน/ไฮบริด 1,200–4,500 บาท และถูกรวมในค่าใช้จ่ายต่อปีแล้ว</li>
          <li>ยาง EV เปลี่ยนทุก ~40,000–50,000 กม. และราคาสูงกว่ายางรถน้ำมันประมาณ 20–30% — ตารางนี้ยังไม่คิดค่ายาง ควรเผื่อไว้ชุดละ 20,000–30,000 บาท</li>
        </ul>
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
      yearly: [ui.tcoChartCard(), ui.tcoTableShell(result), assumptionsCard()].join('\n        '),
      trips: [ui.roadTripCard(result, 'chiangmai'), ui.rangeCard(result)].join('\n        '),
    });

    const body = `
<section class="hero">
  <div class="container">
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
</section>

<section class="section" id="calculator">
  <div class="container">
    <div class="calc-layout">
      <aside class="calc-form-col">
        <div class="card calc-panel">
          <div class="card-head">
            <div>
              <h2 class="card-title">เครื่องคำนวณ EV vs ICE</h2>
              <p class="card-sub">เลือก 2 รุ่น แล้วปรับระยะทาง ที่จอด และวิธีจ่ายเงิน</p>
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

<section class="section tight">
  <div class="container">
    <div class="section-head">
      <h2>เครื่องมืออื่นที่ใช้คู่กัน</h2>
      <a href="${link('/compare/')}">ดูคู่เปรียบเทียบทั้งหมด</a>
    </div>
    ${ui.quickToolCards()}
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="section-head">
      <h2>คู่ยอดนิยมที่คนไทยค้นหา</h2>
      <a href="${link('/compare/')}">ทั้งหมด ${EVS.length * ICES.length} คู่</a>
    </div>
    ${ui.popularComparisons()}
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
        ${ui.decisionLinks(['evInsurance', 'carLoan', 'wallboxAffiliate', 'solarQuote'])}
      </div>
    </div>
  </div>
</section>`;

    return ui.layout({
      title: `EV vs ICE คุ้มไหม? คำนวณต้นทุนรวม 5–10 ปี รถ EV ไทย | ${SITE_NAME}`,
      description:
        'เครื่องคำนวณ EV vs รถน้ำมัน/ไฮบริด ฟรี: ต้นทุนรวม 5–10 ปี ค่างวด ดอกเบี้ย ค่าไฟ TOU มูลค่าขายต่อ และจุดคุ้มทุนรายเดือน พร้อมเปรียบเทียบ 120 คู่จากราคาตลาดไทย',
      path: '/',
      page: 'tco',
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
    <p class="eyebrow">เครื่องมือ 2 · ค่าไฟชาร์จ EV</p>
    <h1>ชาร์จ EV ราคาเท่าไหร่? <span>เทียบ TOU มิเตอร์ปกติ และ DC สาธารณะ</span></h1>
    <p class="lead">คำนวณค่าไฟชาร์จเต็ม 0–100% และ 20–80% ต่อเดือน ต่อกิโลเมตร พร้อมวิเคราะห์ว่าเปลี่ยนมิเตอร์ TOU คุ้มหรือไม่ จากอัตราค่าไฟจริงของไทยช่วง ${esc(META.updated)}</p>
    <div class="hero-meta">
      <span class="pill">TOU off-peak ${formatNumber(TARIFFS.offPeak, 2)} ฿/kWh</span>
      <span class="pill">มิเตอร์ปกติ ${formatNumber(TARIFFS.normal, 2)} ฿/kWh</span>
      <span class="pill">DC ${formatNumber(TARIFFS.publicDc, 2)} ฿/kWh</span>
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
    <p class="eyebrow">เครื่องมือ 3 · โซลาร์รูฟ + EV</p>
    <h1>ติดโซลาร์บ้านพร้อมชาร์จ EV <span>คืนทุนกี่ปี?</span></h1>
    <p class="lead">คำนวณค่าไฟที่ประหยัดได้จริงจากระบบ 3 / 5 / 10 kW รวมการชาร์จ EV กลางวัน พร้อมกระแสเงินสดสะสม 25 ปี และจุดคืนทุนเป็นรายเดือน</p>
    <div class="hero-meta">
      <span class="pill">คืนทุน ${esc(result.paybackLabel)}</span>
      <span class="pill">ประหยัด ${THB(result.monthlySaving)}/เดือน</span>
      <span class="pill">กำไรสุทธิ 25 ปี ${THB(result.netProfit25)}</span>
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
    const segments = Array.from(
      new Set([...EVS.map((v) => v.segment), ...ICES.map((v) => v.segment)]),
    ).sort();

    const pairs = [];
    for (const ev of EVS) {
      for (const ice of ICES) {
        pairs.push({ ev, ice, score: (ev.popularity || 0) + (ice.popularity || 0) });
      }
    }
    pairs.sort((a, b) => b.score - a.score || a.ev.slug.localeCompare(b.ev.slug));

    const body = `
<section class="hero">
  <div class="container">
    <p class="eyebrow">${pairs.length} คู่เปรียบเทียบ</p>
    <h1>เทียบรถ EV กับรถน้ำมันและไฮบริด <span>ทุกคู่ในที่เดียว</span></h1>
    <p class="lead">เลือกคู่ที่สนใจเพื่อดูจุดคุ้มทุน ค่าไฟต่อปี และต้นทุนสุทธิหลังหักมูลค่าขายต่อที่คำนวณไว้ล่วงหน้าแล้ว หรือค้นหาชื่อรถที่คุณกำลังตัดสินใจอยู่</p>
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="filter-bar">
      <div>
        <label class="sr-only" for="compare-search">ค้นหารถ</label>
        <input type="search" id="compare-search" placeholder="ค้นหา เช่น Dolphin, Yaris, SUV" autocomplete="off">
      </div>
      <div>
        <label class="sr-only" for="compare-segment">กรองตามเซกเมนต์</label>
        <select id="compare-segment">
          <option value="">ทุกเซกเมนต์</option>
          ${segments.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('\n          ')}
        </select>
      </div>
    </div>
    <p class="filter-count">แสดง <strong id="compare-count">${pairs.length}</strong> จาก ${pairs.length} คู่ · อัปเดตราคา ${esc(META.updated)}</p>
    <div class="compare-grid">
      ${pairs.map((pair) => ui.compareCard(pair.ev, pair.ice)).join('\n      ')}
    </div>
    <div class="empty-state" id="compare-empty" hidden>ไม่พบคู่ที่ตรงกับคำค้น — ลองพิมพ์ชื่อรุ่นให้สั้นลง หรือเลือก “ทุกเซกเมนต์”</div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="callout">ทุกคู่คำนวณจากสมมติฐานเดียวกัน: 15,000 กม./ปี, ชาร์จที่บ้านช่วง TOU, ซื้อสด, 10 ปี และหักมูลค่าขายต่อตามค่าเสื่อม — กดเข้าไปในแต่ละคู่เพื่อปรับระยะทาง การผ่อน และราคาจากใบเสนอราคาจริงของคุณ</div>
    <div style="margin-top:1rem">${ui.decisionLinks(['evInsurance', 'carLoan'])}</div>
  </div>
</section>`;

    return ui.layout({
      title: `เทียบรถ EV vs น้ำมัน ${pairs.length} คู่ พร้อมจุดคุ้มทุน | ${SITE_NAME}`,
      description: `รวม ${pairs.length} คู่เปรียบเทียบรถ EV กับรถน้ำมัน/ไฮบริดในไทย พร้อมจุดคุ้มทุน ค่าไฟต่อปี และต้นทุนสุทธิหลังหักมูลค่าขายต่อ ค้นหาและกรองตามแบรนด์ได้ทันที`,
      path: '/compare/',
      page: 'directory',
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

    const title = `${ev.name} vs ${ice.name} — คุ้มไหม? จุดคุ้มทุน ${beLabel} | ${SITE_NAME}`;
    const description = truncate(
      `เทียบ ${ev.name} (${THB(ev.price)}) กับ ${ice.name} (${THB(ice.price)}): ${diffPhrase} ใน 10 ปี จุดคุ้มทุน ${beLabel} — คิดดอกเบี้ย ค่าไฟ TOU และค่าเสื่อมแล้ว`,
    );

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
      yearly: [ui.tcoChartCard(), ui.tcoTableShell(base), summaryCard, assumptionsCard()].join(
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

  return { home, charging, solar, compareIndex, compareDetail };
}
