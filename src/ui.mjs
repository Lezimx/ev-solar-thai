/**
 * ui.mjs — shared chrome, fragments and form builders for the SSG.
 * Pure functions of the data injected by build.mjs; no I/O.
 */
import {
  calcEvVsIce,
  formatNumber,
  FUEL_PRICES,
  TARIFFS,
  FINANCE,
  RESALE,
  LIFESTYLES,
  DEFAULT_LIFESTYLE_KEY,
  lifestyleFor,
  hevSuggestion,
} from './calc.mjs';
import {
  esc,
  THB,
  km,
  pct,
  toneFor,
  savingsPhrase,
  verdictInner,
  compareSummary,
  tcoTable,
  rangeCard,
  roadTripCard,
} from './view.mjs';

export { esc, THB, km };

export function truncate(text, limit = 158) {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1)}…`;
}

/**
 * Route path -> href with the deployment base path applied.
 * `""` (root .com domain) and `"/ev-solar-thai"` (GitHub Pages) both work and
 * the result never carries a trailing slash on the base itself.
 */
export function createLinker(basePath = '') {
  const base = String(basePath ?? '').replace(/\/+$/, '');
  return (path = '/') => {
    const clean = `/${String(path).replace(/^\/+/, '')}`;
    return clean === '/' ? `${base}/` : `${base}${clean}`;
  };
}

export function jsonScript(id, data) {
  return `<script type="application/json" id="${id}">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

export function jsonLd(...blocks) {
  return blocks
    .map((block) => {
      const payload = JSON.stringify({ '@context': 'https://schema.org', ...block }).replace(/</g, '\\u003c');
      return `<script type="application/ld+json">${payload}</script>`;
    })
    .join('\n');
}

const FAVICON =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%230F766E'/><path d='M18 4 8.5 18.2H14l-1.6 9.4L25.5 12h-6.2z' fill='white'/></svg>";

const FONT_LINK =
  'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';

const NAV = [
  { href: '/', label: 'หน้าแรก' },
  { href: '/ev-charging-tou/', label: 'ค่าไฟชาร์จ' },
  { href: '/solar-roi/', label: 'โซลาร์ + EV' },
  { href: '/compare/', label: 'เทียบรถทั้งหมด' },
];

const BOLT_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2.5 5 13.5h5.2l-1.2 8 8-11.4h-5.4z"/></svg>';

/** Internal fallback links used when no affiliate URL is configured. */
const TOOL_LINKS = [
  {
    href: '/ev-charging-tou/',
    title: 'ค่าไฟชาร์จ EV ต่อเดือน',
    copy: 'TOU กับมิเตอร์ปกติต่างกันเท่าไร และติดมิเตอร์ TOU คุ้มไหม',
  },
  {
    href: '/solar-roi/',
    title: 'โซลาร์รูฟ + EV คืนทุนกี่ปี',
    copy: 'คำนวณส่วนลดค่าไฟรายเดือนและกระแสเงินสดสะสม 25 ปี',
  },
  {
    href: '/compare/',
    title: 'เทียบรถ EV กับน้ำมันทุกคู่',
    copy: 'ค้นหาและกรองตามแบรนด์/เซกเมนต์ พร้อมผลคำนวณสรุป',
  },
];

/**
 * Build the site UI factory.
 * @param {{EVS:Array, ICES:Array, SITE:string, SITE_NAME:string, ADSENSE:string, META:object, YEAR:number}} config
 */
export function createUi(config) {
  const { EVS, ICES, SITE_BASE, SITE_NAME, ADSENSE, META, YEAR } = config;
  const BASE_PATH = String(config.BASE_PATH || '').replace(/\/+$/, '');
  const link = createLinker(BASE_PATH);

  const POPULAR = [
    ['byd-dolphin', 'toyota-yaris-ativ'],
    ['byd-atto-3', 'honda-hrv-ehev'],
    ['byd-seal', 'toyota-camry-hev'],
    ['mg4-electric', 'honda-city-turbo'],
    ['neta-v-ii', 'nissan-almera'],
    ['tesla-model-3', 'toyota-camry-hev'],
  ]
    .map(([evSlug, iceSlug]) => ({
      ev: EVS.find((v) => v.slug === evSlug),
      ice: ICES.find((v) => v.slug === iceSlug),
    }))
    .filter((pair) => pair.ev && pair.ice);

  function layout({ title, description, path, body, page, bodyAttrs = '', scripts = '', jsonld = '' }) {
    const canonical = `${SITE_BASE}${path === '/' ? '/' : path}`;
    return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(truncate(description))}">
<link rel="canonical" href="${esc(canonical)}">
<meta name="robots" content="index,follow,max-image-preview:large">
<meta name="theme-color" content="#0F766E">
<meta name="author" content="${esc(SITE_NAME)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE_NAME)}">
<meta property="og:locale" content="th_TH">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(truncate(description))}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(`${SITE_BASE}/assets/og-default.svg`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(truncate(description))}">
<link rel="icon" href="${FAVICON}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${FONT_LINK}" rel="stylesheet">
<link rel="stylesheet" href="${link('/assets/style.css')}">
${scripts}
${jsonld}
</head>
<body data-page="${page}" data-base-path="${esc(BASE_PATH)}"${bodyAttrs}>
<a class="sr-only" href="#main">ข้ามไปที่เนื้อหาหลัก</a>
<header class="site-header">
  <div class="container">
    <a class="brand" href="${link('/')}">
      <span class="brand-mark" aria-hidden="true">${BOLT_SVG}</span>
      <span class="brand-name">${esc(SITE_NAME)}<small>คำนวณ EV · ไฟ · โซลาร์</small></span>
    </a>
    <nav class="nav" aria-label="เมนูหลัก">
      ${NAV.map((item) => {
        const active = item.href === '/' ? path === '/' : path.startsWith(item.href);
        return `<a href="${link(item.href)}"${active ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`;
      }).join('\n      ')}
    </nav>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="footer">
  <div class="container">
    <div class="footer-grid">
      <div>
        <a class="brand" href="${link('/')}">
          <span class="brand-mark" aria-hidden="true">${BOLT_SVG}</span>
          <span class="brand-name">${esc(SITE_NAME)}<small>ข้อมูลเพื่อการตัดสินใจ ไม่ใช่ใบเสนอราคา</small></span>
        </a>
        <p class="small muted">เครื่องมือคำนวณต้นทุนรถ EV ค่าไฟชาร์จ และโซลาร์รูฟสำหรับคนไทย — คำนวณในเบราว์เซอร์ของคุณ ไม่มีการเก็บข้อมูล</p>
      </div>
      <div>
        <h4>เครื่องมือ</h4>
        <ul>
          <li><a href="${link('/')}">EV vs ICE 5–10 ปี</a></li>
          <li><a href="${link('/ev-charging-tou/')}">ค่าไฟชาร์จ TOU</a></li>
          <li><a href="${link('/solar-roi/')}">โซลาร์ + EV ROI</a></li>
          <li><a href="${link('/compare/')}">เทียบรถทุกคู่</a></li>
        </ul>
      </div>
      <div>
        <h4>คู่ยอดนิยม</h4>
        <ul>
          ${POPULAR.map((pair) => `<li><a href="${link(`/compare/${pair.ev.slug}-vs-${pair.ice.slug}/`)}">${esc(pair.ev.name)} vs ${esc(pair.ice.name)}</a></li>`).join('\n          ')}
        </ul>
      </div>
    </div>
    <p class="disclaimer">© ${YEAR} ${esc(SITE_NAME)} · ราคารถ ค่าไฟ และเงื่อนไขไฟแนนซ์เป็นค่าประมาณจากตลาดไทย ${esc(META.updated)} เพื่อการเปรียบเทียบเชิงสัมพันธ์ ผลจริงขึ้นกับพฤติกรรมการขับ พิกัดที่ชาร์จ และเงื่อนไขสินเชื่อของแต่ละราย · หน้าเว็บอาจมีลิงก์พันธมิตรที่ทำให้เราได้รับค่าตอบแทนโดยไม่มีค่าใช้จ่ายเพิ่มสำหรับคุณ</p>
  </div>
</footer>
<div class="toast" role="status" aria-live="polite"></div>
<script type="module" src="${link('/assets/app.js')}"></script>
</body>
</html>
`;
  }

  /** Affiliate cards — rendered only when a real URL exists. */
  function ctaCards(keys) {
    const links = config.monetization?.ctaLinks || {};
    const cards = keys
      .map((key) => {
        const link = links[key];
        if (!link || link.enabled === false) return '';
        const url = String(link.url || '').trim();
        if (!url) return '';
        const badge = link.badge ? `<em class="cta-badge">${esc(link.badge)}</em>` : '';
        return `<a class="cta-card" href="${esc(url)}" target="_blank" rel="sponsored noopener nofollow">
          ${badge}
          <strong>${esc(link.label)}</strong>
          <span>${esc(link.sublabel)}</span>
        </a>`;
      })
      .filter(Boolean)
      .join('\n');
    if (!cards) return '';
    return `<div class="cta-grid">${cards}</div>`;
  }

  /** Internal tool links — the honest fallback when no affiliate URL is set. */
  function toolLinks(items = TOOL_LINKS) {
    return `<div class="tool-links">
      ${items
        .map(
          (item) => `<a class="tool-link" href="${link(item.href)}">
        <strong>${esc(item.title)}</strong>
        <span>${esc(item.copy)}</span>
      </a>`,
        )
        .join('\n      ')}
    </div>`;
  }

  /** Affiliate cards when configured, otherwise clean internal links. */
  function decisionLinks(keys) {
    const cards = ctaCards(keys);
    return cards || toolLinks();
  }

  function adSlot() {
    if (!ADSENSE) return '';
    return `<div class="ad-slot" data-ad-client="${esc(ADSENSE)}"><span class="small muted">โฆษณา</span></div>`;
  }

  function selectOptions(list, selected, labelFn) {
    return list
      .map(
        (item) =>
          `<option value="${esc(item.slug)}"${item.slug === selected ? ' selected' : ''}>${esc(labelFn(item))}</option>`,
      )
      .join('\n          ');
  }

  function yearsRadios(active) {
    return [5, 7, 10]
      .map(
        (y) =>
          `<label><input type="radio" name="years" value="${y}"${y === active ? ' checked' : ''}><span>${y} ปี</span></label>`,
      )
      .join('');
  }

  function lifestyleRadios(active = DEFAULT_LIFESTYLE_KEY) {
    return LIFESTYLES.map(
      (item) => `<label class="radio-card">
            <input type="radio" name="lifestyle" value="${item.key}"${item.key === active ? ' checked' : ''}>
            <span class="radio-body"><strong>${esc(item.label)}</strong><em>${esc(item.note)}</em></span>
          </label>`,
    ).join('\n          ');
  }

  function overrideField(id, key, label, placeholder, hint, { step = 'any', max = '' } = {}) {
    return `<div class="field">
              <label class="label" for="${id}">${esc(label)}</label>
              <input type="number" id="${id}" data-override="${key}" inputmode="decimal" min="0"${max ? ` max="${max}"` : ''} step="${step}" placeholder="${esc(placeholder)}">
              <span class="field-hint">${esc(hint)}</span>
            </div>`;
  }

  function advancedPanel({ ev, ice, setupDefault, fuelPrice }) {
    return `<details class="advanced-panel" data-advanced>
          <summary>
            <span class="advanced-title">ปรับตัวเลขจากใบเสนอราคา</span>
            <span class="advanced-tag">ไม่บังคับ</span>
          </summary>
          <div class="advanced-body">
            <div class="field-grid">
              ${overrideField('ov-ev-price', 'evPrice', 'ราคา EV หลังหักส่วนลด', String(ev.price), `ค่ามาตรฐาน ${THB(ev.price)} บาท`, { step: '1000' })}
              ${overrideField('ov-ice-price', 'icePrice', `ราคา ${ice.name}`, String(ice.price), `ค่ามาตรฐาน ${THB(ice.price)} บาท`, { step: '1000' })}
              ${overrideField('ov-ev-insurance', 'evInsurance', 'ประกัน EV / ปี', String(ev.insuranceYear), `ค่ามาตรฐาน ${THB(ev.insuranceYear)} บาท`, { step: '500' })}
              ${overrideField('ov-ice-insurance', 'iceInsurance', `ประกัน ${ice.name} / ปี`, String(ice.insuranceYear), `ค่ามาตรฐาน ${THB(ice.insuranceYear)} บาท`, { step: '500' })}
              ${overrideField('ov-fuel-price', 'fuelPrice', 'ราคาน้ำมัน (บาท/ลิตร)', formatNumber(fuelPrice, 2), `ค่ามาตรฐาน ${formatNumber(fuelPrice, 2)} บาท`, { step: '0.05' })}
              ${overrideField('ov-setup', 'homeSetupCost', 'ค่า wallbox / TOU ที่บ้าน', String(setupDefault), `ค่ามาตรฐาน ${THB(setupDefault)} บาท (คอนโด = 0)`, { step: '500' })}
              ${overrideField('ov-ev-resale', 'evResale', 'มูลค่าขายต่อ EV ปีที่ 5 (%)', String(RESALE.evPctAt5Yr), `ค่ามาตรฐาน ${RESALE.evPctAt5Yr}% ของราคาป้าย`, { step: '1', max: '100' })}
              ${overrideField('ov-ice-resale', 'iceResale', `มูลค่าขายต่อ ${ice.name} ปีที่ 5 (%)`, String(RESALE.icePctAt5Yr), `ค่ามาตรฐาน ${RESALE.icePctAt5Yr}% ของราคาป้าย`, { step: '1', max: '100' })}
            </div>
            <p class="field-hint">ช่องที่เว้นว่างจะใช้ค่ามาตรฐาน · กรอกแล้วผลลัพธ์ กราฟ และลิงก์ที่แชร์จะเปลี่ยนตามทันที</p>
            <button class="btn btn-ghost btn-sm" type="button" data-reset-overrides>ล้างค่าที่กรอก</button>
          </div>
        </details>`;
  }

  function tcoForm({ fixed, ev, ice, years = 10, kmValue = 15000 }) {
    const fuelPrice = FUEL_PRICES[ice.fuelType] ?? FUEL_PRICES['Gasohol 91'];
    const setupDefault = lifestyleFor(DEFAULT_LIFESTYLE_KEY).homeSetupCost;
    const picker = fixed
      ? `<div class="picked-pair">
        <div class="picked"><span class="picked-label">รถ EV</span><strong>${esc(ev.name)}</strong><span>${THB(ev.price)} · ${formatNumber(ev.batteryKwh, 1)} kWh</span></div>
        <div class="picked"><span class="picked-label">รถน้ำมัน / ไฮบริด</span><strong>${esc(ice.name)}</strong><span>${THB(ice.price)} · ${formatNumber(ice.kmPerL, 1)} กม./ลิตร</span></div>
      </div>`
      : `<div class="field">
        <label class="label" for="ev-select">รถ EV ที่สนใจ</label>
        <select id="ev-select" name="ev">
          ${selectOptions(EVS, ev.slug, (v) => `${v.name} — ${THB(v.price)}`)}
        </select>
      </div>
      <div class="field">
        <label class="label" for="ice-select">รถน้ำมัน / ไฮบริด ที่เทียบ</label>
        <select id="ice-select" name="ice">
          ${selectOptions(ICES, ice.slug, (v) => `${v.name} — ${THB(v.price)}`)}
        </select>
      </div>`;

    const hev = hevSuggestion(ICES, ice);
    const hevArrow = '<span class="hev-arrow" aria-hidden="true">→</span>';
    const hevSwitch = hev
      ? fixed
        ? `<a class="hev-switch" data-switch-hev data-hev-link href="${link(`/compare/${esc(ev.slug)}-vs-${esc(hev.slug)}/`)}">เทียบไฮบริดงบใกล้กัน: <span data-hev-name>${esc(hev.name)}</span> ${hevArrow}</a>`
        : `<button class="hev-switch" type="button" data-switch-hev data-hev-target="${esc(hev.slug)}">เทียบไฮบริดงบใกล้กัน: <span data-hev-name>${esc(hev.name)}</span> ${hevArrow}</button>`
      : '';

    return `<form class="stack tco-form" data-tco-form>
      ${picker}
      ${hevSwitch}
      <div class="field">
        <label class="label" for="annual-km">ระยะทางที่ใช้ต่อปี <output id="annual-km-out" for="annual-km">${km(kmValue)} กม./ปี</output></label>
        <input type="range" id="annual-km" name="km" min="5000" max="60000" step="1000" value="${kmValue}" data-suffix="กม./ปี">
        <span class="field-hint">15,000 กม./ปี คือค่าเฉลี่ยผู้ใช้รถในไทย · ลากแล้วผลลัพธ์เปลี่ยนทันที</span>
      </div>
      <div class="field">
        <span class="label">ระยะเวลาถือครอง</span>
        <div class="segmented" data-years-group role="radiogroup" aria-label="ระยะเวลาถือครอง">${yearsRadios(years)}</div>
      </div>
      <div class="field">
        <span class="label">ที่จอดและรูปแบบการชาร์จ</span>
        <div class="radio-list" data-lifestyle-group role="radiogroup" aria-label="รูปแบบการชาร์จ">
          ${lifestyleRadios(DEFAULT_LIFESTYLE_KEY)}
        </div>
      </div>
      <div class="field">
        <span class="label">วิธีจ่ายเงิน</span>
        <div class="segmented" data-payment-group role="radiogroup" aria-label="วิธีจ่ายเงิน">
          <label><input type="radio" name="payment-mode" value="cash" checked><span>ซื้อสด</span></label>
          <label><input type="radio" name="payment-mode" value="loan"><span>ซื้อผ่อน</span></label>
        </div>
      </div>
      <div class="loan-fields" data-loan-fields hidden>
        <div class="field">
          <label class="label" for="down-payment-pct">เงินดาวน์ <output id="down-payment-out" for="down-payment-pct">${FINANCE.downPaymentPct}%</output></label>
          <input type="range" id="down-payment-pct" min="0" max="40" step="5" value="${FINANCE.downPaymentPct}" data-suffix="%">
        </div>
        <div class="field">
          <label class="label" for="loan-years">ระยะเวลาผ่อน</label>
          <select id="loan-years">
            ${[3, 4, 5, 6, 7]
              .map((y) => `<option value="${y}"${y === FINANCE.loanYears ? ' selected' : ''}>${y} ปี (${y * 12} งวด)</option>`)
              .join('\n            ')}
          </select>
          <span class="field-hint">ดอกเบี้ยแบบ flat rate: EV ${formatNumber(FINANCE.evInterestRate, 2)}% · น้ำมัน ${formatNumber(FINANCE.iceInterestRate, 2)}% ต่อปี</span>
        </div>
      </div>
      <div class="field">
        <label class="switch" for="include-resale">
          <input type="checkbox" id="include-resale" name="include-resale" checked>
          <span class="switch-body"><strong>หักมูลค่าขายต่อ (ค่าเสื่อม) ด้วย</strong><em>EV มือสองราคาตกเร็วกว่า — ปิดสวิตช์เพื่อดูต้นทุนรวมแบบไม่ขายต่อ</em></span>
        </label>
      </div>
      ${advancedPanel({ ev, ice, setupDefault, fuelPrice })}
      <div class="btn-row">
        <button class="btn btn-primary" type="button" data-share>คัดลอกลิงก์ผลคำนวณ</button>
        <button class="btn btn-ghost" type="button" data-share-line>คัดลอกสรุปส่ง LINE</button>
        <button class="btn btn-ghost" type="button" data-print>พิมพ์ / บันทึก PDF</button>
      </div>
      <p class="inline-note" data-share-line-note role="status" aria-live="polite" hidden></p>
    </form>`;
  }

  /** Pre-rendered result card — visible without JavaScript and indexable. */
  function tcoResultShell(result) {
    const tone = result?.cheaper === 'ev' ? 'ev' : result?.cheaper === 'ice' ? 'ice' : 'tie';
    return `<div class="card result-card" id="tco-result">
        <div id="tco-verdict" class="verdict ${tone}">${verdictInner(result)}</div>
        <div class="compare-summary" id="tco-kpis">${compareSummary(result)}</div>
      </div>`;
  }

  function tcoChartCard() {
    return `<div class="chart-card">
        <div class="chart-head">
          <h3>ต้นทุนสะสมก่อนหักมูลค่าขายต่อ</h3>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-dot ev"></span>รถ EV</span>
            <span class="legend-item"><span class="legend-dot ice"></span>รถน้ำมัน</span>
          </div>
        </div>
        <div id="tco-chart"></div>
        <p class="chart-caption" id="tco-chart-caption">จุดตัดของเส้นคือจุดที่จ่ายสะสมเท่ากัน — หลังจากนั้นต้นทุนสะสมของ EV ต่ำกว่า</p>
      </div>`;
  }

  function tcoTableShell(result) {
    return `<div id="tco-table">${tcoTable(result)}</div>
      <p class="small muted" id="tco-break-note"></p>`;
  }

  /**
   * The right-hand result column as three accessible tabs.
   * Every panel stays in the static HTML — inactive ones are only marked
   * `hidden`/`.is-hidden` — so Googlebot indexes all content and printing
   * shows all three tabs.
   */
  function resultTabs({ summary = '', yearly = '', trips = '' }) {
    const tabs = [
      { key: 'summary', label: 'สรุปความคุ้มค่า', body: summary },
      { key: 'yearly', label: 'กราฟ & รายปี', body: yearly },
      { key: 'trips', label: 'ทริป ตจว.', body: trips },
    ];
    const buttons = tabs
      .map(
        (tab, index) =>
          `<button class="tab" type="button" role="tab" id="tco-tab-${tab.key}" aria-controls="tco-panel-${tab.key}" aria-selected="${index === 0}" tabindex="${index === 0 ? '0' : '-1'}">${esc(tab.label)}</button>`,
      )
      .join('\n        ');
    const panels = tabs
      .map(
        (tab, index) =>
          `<div class="tab-panel${index === 0 ? '' : ' is-hidden'}" role="tabpanel" id="tco-panel-${tab.key}" aria-labelledby="tco-tab-${tab.key}" tabindex="0"${index === 0 ? '' : ' hidden'}>${tab.body}</div>`,
      )
      .join('\n      ');
    return `<div class="result-tabs" data-result-tabs>
      <div class="tablist" role="tablist" aria-label="ผลการคำนวณ">
        ${buttons}
      </div>
      ${panels}
    </div>`;
  }

  function quickToolCards() {
    return `<div class="tool-links three">
      <a class="tool-link" href="${link('/ev-charging-tou/')}">
        <strong>ค่าไฟชาร์จ TOU vs มิเตอร์ปกติ</strong>
        <span>ชาร์จเต็ม 0–100% กี่บาท, 20–80% กี่บาท, เปลี่ยนมิเตอร์ TOU คุ้มไหม และค่าไฟต่อเดือนของคุณ</span>
      </a>
      <a class="tool-link" href="${link('/solar-roi/')}">
        <strong>โซลาร์รูฟ + EV คืนทุนกี่ปี</strong>
        <span>ส่วนลดค่าไฟรายเดือน กระแสเงินสดสะสม 25 ปี และจุดคืนทุนเมื่อชาร์จ EV กลางวันด้วยพลังงานแสงอาทิตย์</span>
      </a>
      <a class="tool-link" href="${link('/compare/')}">
        <strong>เทียบรถ EV vs น้ำมันทุกคู่</strong>
        <span>ค้นหาและกรองตามแบรนด์/เซกเมนต์ พร้อมผลคำนวณสรุปทุกคู่ ไม่ต้องกรอกข้อมูลเอง</span>
      </a>
    </div>`;
  }

  function breakEvenPill(result) {
    if (result.breakEven) return `คุ้มทุน ${result.breakEven.label}`;
    if (result.breakEvenReason === 'ev-cheaper-day-0') return 'ถูกกว่าตั้งแต่วันแรก';
    return `ไม่คุ้มใน ${result.years} ปี`;
  }

  function compareCard(ev, ice) {
    const result = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10 });
    const tone = toneFor(result);
    return `<a class="compare-card" href="${link(`/compare/${ev.slug}-vs-${ice.slug}/`)}"
      data-search="${esc([ev.name, ice.name, ev.brand, ice.brand, ev.segment, ice.segment, ev.slug, ice.slug].join(' ').toLowerCase())}">
      <span class="compare-vs">${esc(ev.name)} <em>vs</em> ${esc(ice.name)}</span>
      <span class="compare-meta"><span class="pill ${tone}">${esc(breakEvenPill(result))}</span><span>${esc(ev.segment)}</span></span>
      <span class="compare-price">EV ${THB(ev.price)} · น้ำมัน ${THB(ice.price)}</span>
      <span class="compare-delta ${tone}">${esc(savingsPhrase(result.difference))} ใน 10 ปี</span>
    </a>`;
  }

  function popularComparisons() {
    return `<div class="compare-grid">
    ${POPULAR.map((pair) => compareCard(pair.ev, pair.ice)).join('\n    ')}
    <a class="compare-card view-all" href="${link('/compare/')}">
      <span class="compare-vs">ดูทั้งหมด ${EVS.length * ICES.length} คู่</span>
      <span class="compare-meta">ค้นหา · กรองตามแบรนด์และเซกเมนต์</span>
    </a>
  </div>`;
  }

  return {
    layout,
    ctaCards,
    toolLinks,
    decisionLinks,
    adSlot,
    tcoForm,
    tcoResultShell,
    tcoChartCard,
    tcoTableShell,
    resultTabs,
    quickToolCards,
    compareCard,
    popularComparisons,
    rangeCard,
    roadTripCard,
    verdictInner,
    compareSummary,
    tcoTable,
    POPULAR,
    PAGE_SCRIPTS: jsonScript('vehicle-data', { evs: EVS, ices: ICES }),
    helpers: { THB, km, esc, truncate, jsonLd, formatNumber, FUEL_PRICES, TARIFFS, pct },
  };
}
