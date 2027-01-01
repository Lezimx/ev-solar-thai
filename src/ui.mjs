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
  lifestyleStandardRate,
  resalePctAt,
  pairRelevance,
  isSameBudgetPair,
  hevSwitchSuggestion,
  closestOtherEv,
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

/**
 * Editorial 16:9 photography shipped in `assets/images/`. One object per shot so
 * a page can never render a file whose alt text belongs to another picture, and
 * `og:image` always points at the same file the reader sees.
 */
export const EDITORIAL_IMAGES = Object.freeze({
  home: Object.freeze({
    file: 'hero-ev-home.jpg',
    alt: 'รถ EV สีเงินจอดชาร์จด้วย wallbox ใต้คาร์พอร์ตไม้ของบ้านสองชั้นที่ติดแผงโซลาร์บนหลังคา',
  }),
  dcCharge: Object.freeze({
    file: 'hero-dc-charge.jpg',
    alt: 'รถ EV สีขาวเสียบหัวชาร์จ DC ที่สถานีชาร์จสาธารณะใต้หลังคาในช่วงเย็น',
  }),
  usedEv: Object.freeze({
    file: 'hero-used-ev.jpg',
    alt: 'รถ EV มือสองสีขาวจอดบนทางปูหินหน้าบ้านสมัยใหม่',
  }),
  solarEv: Object.freeze({
    file: 'hero-solar-ev.jpg',
    alt: 'บ้านสองชั้นที่ติดแผงโซลาร์เต็มหลังคา พร้อมรถ EV จอดชาร์จในคาร์พอร์ต',
  }),
  touMeter: Object.freeze({
    file: 'hero-tou-meter.jpg',
    alt: 'ตู้ชาร์จไฟที่บ้านติดผนังคอนกรีตต่อสายเข้าชาร์จรถ EV สีเทาในช่วงหัวค่ำ',
  }),
  compareRoad: Object.freeze({
    file: 'hero-compare-road.jpg',
    alt: 'รถ EV สีขาวกับรถไฮบริดสีเงินวิ่งคู่กันบนถนนภูเขาที่มีป่าไม้สองข้างทาง',
  }),
  evInsurance: Object.freeze({
    file: 'hero-compare-road.jpg',
    alt: 'รถ EV สีขาวกับรถไฮบริดสีเงินวิ่งคู่กันบนถนนภูเขา — เบี้ยประกัน EV ในไทยคิดจากราคารถและเงื่อนไขแบตเตอรี่',
  }),
});

/** Intrinsic size of every editorial JPG — declared so the hero never shifts. */
export const EDITORIAL_SIZE = Object.freeze({ width: 1344, height: 756 });

/**
 * Cache-busting token on `/assets/style.css` and `/assets/app.js`.
 * A returning browser or a CDN edge that cached the pre-6.0 stylesheet is the
 * only historic cause of "the fix is not there" bug reports, so every deploy
 * bumps one string here instead of asking readers to hard-reload.
 */
export const ASSET_VERSION = '6.2';

const FAVICON =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='none'><rect x='2' y='2' width='60' height='60' rx='16' fill='%230B4F4A'/><circle cx='43' cy='20' r='11' fill='%23F59E0B' fill-opacity='0.2'/><circle cx='43' cy='20' r='5.8' fill='%23FBBF24'/><path d='M12 45.5C18.5 38.8 29.5 35.8 42.5 36.6C47.8 36.9 51.8 38.2 54 39.6' stroke='%232DD4BF' stroke-width='3' stroke-linecap='round'/><path d='M33.2 12.5L16.8 34.4H28.4L25.2 51.5L43.6 28.4H31.8L33.2 12.5Z' fill='white'/></svg>";

const FONT_LINK =
  'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';

const NAV = [
  { href: '/', label: 'หน้าแรก' },
  { href: '/dc-charge/', label: 'ตู้ DC' },
  { href: '/ev-charging-tou/', label: 'ค่าไฟชาร์จ' },
  { href: '/used-ev/', label: 'EV มือสอง' },
  { href: '/solar-roi/', label: 'โซลาร์ + EV' },
  { href: '/compare/', label: 'เทียบรถทั้งหมด' },
  { href: '/guides/', label: 'คู่มือ' },
];

function brandLogoImg(link) {
  return `<img src="${link('/assets/images/logo-mark.svg')}" alt="โลโก้ EVSolarThai" width="40" height="40" decoding="async">`;
}

function brandWordmark(siteName) {
  if (siteName === 'EVSolarThai') {
    return '<span class="brand-ev">EV</span><span class="brand-solar">Solar</span><span class="brand-thai">Thai</span>';
  }
  return esc(siteName);
}

/** Internal fallback links used when no affiliate URL is configured. */
const TOOL_LINKS = [
  {
    href: '/dc-charge/',
    title: 'เทียบค่าชาร์จ DC ทุกค่าย',
    copy: 'เลือก SoC เริ่ม–สิ้นสุด แล้วดูว่าค่ายไหนถูกที่สุดในรอบนั้น พร้อมเวลาและค่าไฟต่อ กม.',
  },
  {
    href: '/used-ev/',
    title: 'EV มือสองกับแบตเหลือกี่ %',
    copy: 'ใส่ราคาที่ประกาศขายกับ SoH จริง แล้วเทียบต้นทุน 5 ปีกับป้ายแดงและรถน้ำมัน',
  },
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

/** Route -> editorial shot, so a tool card and its hero page share one visual. */
const TOOL_IMAGES = Object.freeze({
  '/dc-charge/': EDITORIAL_IMAGES.dcCharge,
  '/used-ev/': EDITORIAL_IMAGES.usedEv,
  '/ev-charging-tou/': EDITORIAL_IMAGES.touMeter,
  '/solar-roi/': EDITORIAL_IMAGES.solarEv,
  '/compare/': EDITORIAL_IMAGES.compareRoad,
});

/** The five tool cards on the home and charging pages. */
const QUICK_TOOLS = [
  {
    href: '/dc-charge/',
    title: 'เทียบค่าชาร์จ DC ทุกค่าย',
    copy: 'เลือก SoC เริ่ม–สิ้นสุดและช่วง Peak/Off-Peak แล้วดูว่าค่ายไหนถูกที่สุด ค่าไฟต่อครั้ง ต่อ กม. และเวลาชาร์จจริง',
  },
  {
    href: '/used-ev/',
    title: 'EV มือสอง + สุขภาพแบต (SoH)',
    copy: 'ใส่ราคาที่ประกาศขายกับ SoH จริง เทียบต้นทุน 5 ปีกับป้ายแดงและรถน้ำมัน พร้อมเผื่อความเสี่ยงแบต',
  },
  {
    href: '/ev-charging-tou/',
    title: 'ค่าไฟชาร์จ TOU vs มิเตอร์ปกติ',
    copy: 'ชาร์จเต็ม 0–100% กี่บาท, 20–80% กี่บาท, เปลี่ยนมิเตอร์ TOU คุ้มไหม และค่าไฟต่อเดือนของคุณ',
  },
  {
    href: '/solar-roi/',
    title: 'โซลาร์รูฟ + EV คืนทุนกี่ปี',
    copy: 'ส่วนลดค่าไฟรายเดือน กระแสเงินสดสะสม 25 ปี และจุดคืนทุนเมื่อชาร์จ EV กลางวันด้วยพลังงานแสงอาทิตย์',
  },
  {
    href: '/compare/',
    title: 'เทียบรถ EV vs น้ำมันทุกคู่',
    copy: 'ค้นหาและกรองตามแบรนด์/เซกเมนต์ พร้อมผลคำนวณสรุปทุกคู่ ไม่ต้องกรอกข้อมูลเอง',
  },
];

/** The four calculators the home page shows as a balanced 2×2 grid. */
const HOME_CALCULATORS = Object.freeze([
  '/dc-charge/',
  '/ev-charging-tou/',
  '/used-ev/',
  '/solar-roi/',
]);

/**
 * Build the site UI factory.
 * @param {{EVS:Array, ICES:Array, SITE:string, SITE_NAME:string, ADSENSE:string, META:object, YEAR:number}} config
 */
export function createUi(config) {
  const { EVS, ICES, SITE_BASE, SITE_NAME, ADSENSE, META, YEAR } = config;
  const BASE_PATH = String(config.BASE_PATH || '').replace(/\/+$/, '');
  const link = createLinker(BASE_PATH);
  /** Owners paste these in data/monetization.json — empty means "render nothing". */
  const GOOGLE_VERIFICATION = String(config.googleSiteVerification || '').trim();
  const GA_ID = String(config.gaMeasurementId || '').trim();
  const analyticsTags = GA_ID
    ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(GA_ID)}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${esc(GA_ID)}');</script>`
    : '';
  const adsenseTag = ADSENSE
    ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(ADSENSE)}" crossorigin="anonymous"></script>`
    : '';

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

  /** Absolute URL for one of the editorial JPEGs — always carries the base path. */
  function imageUrl(file) {
    return `${SITE_BASE.replace(/\/+$/, '')}/assets/images/${file}`;
  }

  /** 16:9 card thumbnail: lazy, intrinsically sized, cropped by CSS. */
  function thumb(image, className = 'tool-thumb') {
    return `<span class="${className}"><img src="${link(`/assets/images/${image.file}`)}" alt="${esc(image.alt)}" width="${EDITORIAL_SIZE.width}" height="${EDITORIAL_SIZE.height}" loading="lazy" decoding="async"></span>`;
  }

  /** Hero photograph for the editorial split (text left, image right). */
  function heroImage(image) {
    if (!image) return '';
    return `<figure class="hero-visual">
        <img class="hero-image" src="${link(`/assets/images/${image.file}`)}" alt="${esc(image.alt)}" width="${EDITORIAL_SIZE.width}" height="${EDITORIAL_SIZE.height}" fetchpriority="high" decoding="async">
      </figure>`;
  }

  function layout({
    title,
    description,
    path,
    body,
    page,
    bodyAttrs = '',
    scripts = '',
    jsonld = '',
    image = null,
    robots = 'index,follow,max-image-preview:large',
  }) {
    const canonical = `${SITE_BASE}${path === '/' ? '/' : path}`;
    const ogImage = image ? imageUrl(image.file) : `${SITE_BASE}/assets/og-default.svg`;
    return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(truncate(description))}">
<link rel="canonical" href="${esc(canonical)}">
<meta name="robots" content="${esc(robots)}">
${GOOGLE_VERIFICATION ? `<meta name="google-site-verification" content="${esc(GOOGLE_VERIFICATION)}">\n` : ''}<meta name="theme-color" content="#0F766E">
<meta name="author" content="${esc(SITE_NAME)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE_NAME)}">
<meta property="og:locale" content="th_TH">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(truncate(description))}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(ogImage)}">
${image ? `<meta property="og:image:width" content="${EDITORIAL_SIZE.width}">\n<meta property="og:image:height" content="${EDITORIAL_SIZE.height}">\n<meta property="og:image:alt" content="${esc(image.alt)}">\n` : ''}<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(ogImage)}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(truncate(description))}">
<link rel="icon" href="${FAVICON}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${FONT_LINK}" rel="stylesheet">
<link rel="stylesheet" href="${link('/assets/style.css')}?v=${ASSET_VERSION}">
${scripts}
${jsonld}
${analyticsTags ? `${analyticsTags}\n` : ''}${adsenseTag ? `${adsenseTag}\n` : ''}</head>
<body data-page="${page}" data-base-path="${esc(BASE_PATH)}"${bodyAttrs}>
<a class="sr-only" href="#main">ข้ามไปที่เนื้อหาหลัก</a>
<header class="site-header">
  <div class="container">
    <a class="brand" href="${link('/')}">
      <span class="brand-mark" aria-hidden="true">${brandLogoImg(link)}</span>
      <span class="brand-name">${brandWordmark(SITE_NAME)}<small>คำนวณ EV · ไฟ · โซลาร์</small></span>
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
          <span class="brand-mark" aria-hidden="true">${brandLogoImg(link)}</span>
          <span class="brand-name">${brandWordmark(SITE_NAME)}<small>ข้อมูลเพื่อการตัดสินใจ ไม่ใช่ใบเสนอราคา</small></span>
        </a>
        <p class="small muted">เครื่องมือคำนวณต้นทุนรถ EV ค่าไฟชาร์จ และโซลาร์รูฟสำหรับคนไทย — คำนวณในเบราว์เซอร์ของคุณ ไม่มีการเก็บข้อมูล</p>
        <p class="small"><a href="${link('/about/')}">เกี่ยวกับเรา · วิธีคำนวณ</a> · <a href="${link('/privacy/')}">นโยบายความเป็นส่วนตัว</a></p>
      </div>
      <div>
        <h4>เครื่องมือ</h4>
        <ul>
          <li><a href="${link('/')}">EV vs ICE 5–10 ปี</a></li>
          <li><a href="${link('/dc-charge/')}">เทียบค่าชาร์จ DC</a></li>
          <li><a href="${link('/ev-charging-tou/')}">ค่าไฟชาร์จ TOU</a></li>
          <li><a href="${link('/used-ev/')}">EV มือสอง + SoH</a></li>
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
    <p class="disclaimer">© ${YEAR} ${esc(SITE_NAME)} · ราคารถ ค่าไฟ และเงื่อนไขไฟแนนซ์เป็นค่าประมาณจากตลาดไทย ${esc(META.updated)} เพื่อการเปรียบเทียบเชิงสัมพันธ์ ผลจริงขึ้นกับพฤติกรรมการขับ พิกัดที่ชาร์จ และเงื่อนไขสินเชื่อของแต่ละราย · หน้าเว็บอาจมีลิงก์แนะนำ (Affiliate) พาไปยังผู้ให้บริการภายนอกซึ่งเราอาจได้รับค่าแนะนำโดยไม่มีค่าใช้จ่ายเพิ่มสำหรับคุณ (${esc(SITE_NAME)} เป็นเว็บข้อมูลอิสระ ไม่ใช่นายหน้าประกันภัยหรือผู้ให้สินเชื่อ)</p>
  </div>
</footer>
<div class="toast" role="status" aria-live="polite"></div>
<script type="module" src="${link('/assets/app.js')}?v=${ASSET_VERSION}"></script>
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
    return `<div class="cta-block">
      <p class="cta-disclosure">ลิงก์แนะนำ (Affiliate) · พาไปยังเว็บไซต์ผู้ให้บริการภายนอก — ${esc(SITE_NAME)} ไม่ใช่นายหน้าประกันภัยหรือผู้ให้สินเชื่อ และอาจได้รับค่าแนะนำโดยไม่มีค่าใช้จ่ายเพิ่มสำหรับคุณ</p>
      <div class="cta-grid">${cards}</div>
    </div>`;
  }

  /** One tool card: editorial thumbnail (when the route has a shot), title, copy. */
  function toolLinkCard(item) {
    const image = TOOL_IMAGES[item.href];
    return `<a class="tool-link" href="${link(item.href)}">
        ${image ? `${thumb(image)}\n        ` : ''}<strong>${esc(item.title)}</strong>
        <span>${esc(item.copy)}</span>
      </a>`;
  }

  /** Internal tool links — the honest fallback when no affiliate URL is set. */
  function toolLinks(items = TOOL_LINKS) {
    return `<div class="tool-links">
      ${items.map(toolLinkCard).join('\n      ')}
    </div>`;
  }

  /** Affiliate cards when configured, otherwise clean internal links. */
  function decisionLinks(keys, items) {
    const cards = ctaCards(keys);
    return cards || toolLinks(items);
  }

  function adSlot(slotKey = 'inArticle') {
    if (!ADSENSE) return '';
    const slotId = String(config.monetization?.adsenseSlots?.[slotKey] || '').trim();
    if (slotId) {
      return `<div class="ad-slot"><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(ADSENSE)}" data-ad-slot="${esc(slotId)}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>`;
    }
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

  /**
   * One dealer-quote override. The label and the standard-value hint carry
   * `data-override-*` hooks so app.js can rewrite them the moment the buyer
   * switches car — a stale "ราคา Toyota Yaris Ativ" under a BYD Atto 3 is a
   * trust bug, not a cosmetic one.
   */
  function overrideField({ id, key, label, defaultValue, hint, step = 'any', max = '', fieldAttrs = '' }) {
    const value = String(defaultValue);
    return `<div class="field"${fieldAttrs}>
              <label class="label" for="${id}" data-override-label="${key}">${esc(label)}</label>
              <input type="number" id="${id}" data-override="${key}" data-default-value="${esc(value)}" inputmode="decimal" min="0"${max ? ` max="${max}"` : ''} step="${step}" placeholder="${esc(value)}" aria-describedby="${id}-hint">
              <span class="field-hint" id="${id}-hint" data-override-hint="${key}">${esc(hint)}</span>
            </div>`;
  }

  function advancedPanel({ ev, ice, setupDefault, fuelPrice, evEvAvailable = false }) {
    // Each car's own brand-tier 5-year ratio is the default, so a Toyota Hilux
    // never silently inherits a NETA's depreciation.
    const evResaleDefault = Math.round(Number(ev.resale5Yr ?? RESALE.evPctAt5Yr / 100) * 100);
    const iceResaleDefault = Math.round(Number(ice.resale5Yr ?? RESALE.icePctAt5Yr / 100) * 100);
    const standardRate = lifestyleStandardRate(lifestyleFor(DEFAULT_LIFESTYLE_KEY)).value;
    return `<details class="advanced-panel" data-advanced>
          <summary>
            <span class="advanced-title">ปรับตัวเลขจากใบเสนอราคา</span>
            <span class="advanced-tag">ไม่บังคับ</span>
          </summary>
          <div class="advanced-body">
            <div class="field-grid">
              ${overrideField({ id: 'ov-electricity', key: 'electricityRate', label: 'อัตราค่าไฟหลัก (บาท/หน่วย)', defaultValue: formatNumber(standardRate, 2), hint: `ค่ามาตรฐาน ฿${formatNumber(standardRate, 2)}/หน่วย`, step: '0.01', max: '10' })}
              ${overrideField({ id: 'ov-ev-price', key: 'evPrice', label: `ราคา ${ev.name} (บาท)`, defaultValue: ev.price, hint: `ค่ามาตรฐาน ${THB(ev.price)} บาท`, step: '1000' })}
              ${overrideField({ id: 'ov-ev-discount', key: 'evCashDiscount', label: `ส่วนลดเงินสด ${ev.name} (บาท)`, defaultValue: 0, hint: 'หักจากราคาก่อนคิดดาวน์ ค่างวด และ TCO', step: '1000' })}
              ${overrideField({ id: 'ov-ice-price', key: 'icePrice', label: `ราคา ${ice.name} (บาท)`, defaultValue: ice.price, hint: `ค่ามาตรฐาน ${THB(ice.price)} บาท`, step: '1000' })}
              ${overrideField({ id: 'ov-ice-discount', key: 'iceCashDiscount', label: `ส่วนลดเงินสด ${ice.name} (บาท)`, defaultValue: 0, hint: 'หักจากราคาก่อนคิดดาวน์ ค่างวด และ TCO', step: '1000' })}
              ${overrideField({ id: 'ov-ev-insurance', key: 'evInsurance', label: `ประกัน ${ev.name} / ปี`, defaultValue: ev.insuranceYear, hint: `ค่ามาตรฐาน ${THB(ev.insuranceYear)} บาท`, step: '500' })}
              ${overrideField({ id: 'ov-ice-insurance', key: 'iceInsurance', label: `ประกัน ${ice.name} / ปี`, defaultValue: ice.insuranceYear, hint: `ค่ามาตรฐาน ${THB(ice.insuranceYear)} บาท`, step: '500' })}
              ${overrideField({ id: 'ov-fuel-price', key: 'fuelPrice', label: 'ราคาน้ำมัน (บาท/ลิตร)', defaultValue: formatNumber(fuelPrice, 2), hint: `ค่ามาตรฐาน ${formatNumber(fuelPrice, 2)} บาท`, step: '0.05', fieldAttrs: evEvAvailable ? ' data-fuel-field' : '' })}
              ${overrideField({ id: 'ov-setup', key: 'homeSetupCost', label: 'ค่า wallbox / TOU ที่บ้าน', defaultValue: setupDefault, hint: `ค่ามาตรฐาน ${THB(setupDefault)} บาท (คอนโด = 0)`, step: '500' })}
              ${overrideField({ id: 'ov-ev-resale', key: 'evResale', label: `มูลค่าขายต่อ ${ev.name} ปีที่ 5 (%)`, defaultValue: evResaleDefault, hint: `ค่ามาตรฐาน ${evResaleDefault}% ของราคาป้าย (ตามแบรนด์)`, step: '1', max: '100' })}
              ${overrideField({ id: 'ov-ice-resale', key: 'iceResale', label: `มูลค่าขายต่อ ${ice.name} ปีที่ 5 (%)`, defaultValue: iceResaleDefault, hint: `ค่ามาตรฐาน ${iceResaleDefault}% ของราคาป้าย (ตามแบรนด์)`, step: '1', max: '100' })}
            </div>
            <p class="field-hint" data-override-note>ช่องที่เว้นว่างจะใช้ค่ามาตรฐาน · กรอกแล้วผลลัพธ์ กราฟ และลิงก์ที่แชร์จะเปลี่ยนตามทันที</p>
            <button class="btn btn-ghost btn-sm" type="button" data-reset-overrides>ล้างค่าที่กรอก</button>
          </div>
        </details>`;
  }

  /**
   * Thai showroom promos: the switches a real quotation sheet actually offers.
   * All off by default, and each one names the money it removes so the buyer
   * never has to trust an invisible toggle.
   *
   * `EV ชน EV` adds a second first-year insurance switch — two cars, two
   * premiums — and rewrites the first switch to name the car it covers.
   */
  function promoPanel({ ev, secondEv, evEvAvailable = false }) {
    return `<div class="field">
        <span class="label">โปรจากโชว์รูม</span>
        <div class="promo-grid">
          <label class="switch" for="free-ev-ins1">
            <input type="checkbox" id="free-ev-ins1" name="free-ev-ins1">
            <span class="switch-body"><strong data-label-ev-ice="ฟรีประกันชั้น 1 ปีแรก (EV)" data-label-ev-ev="ฟรีประกันปีแรก (คันที่ 1)">ฟรีประกันชั้น 1 ปีแรก (EV)</strong><em data-promo-note="ev1">หักเบี้ยปีแรกออกจากต้นทุนสะสม — ประมาณ ${THB(ev.insuranceYear)}</em></span>
          </label>
          ${
            evEvAvailable
              ? `<label class="switch" for="free-ev2-ins1" data-promo-ev2 hidden>
            <input type="checkbox" id="free-ev2-ins1" name="free-ev2-ins1">
            <span class="switch-body"><strong>ฟรีประกันปีแรก (คันที่ 2)</strong><em data-promo-note="ev2">หักเบี้ยปีแรกของ EV คันที่ 2 — ประมาณ ${THB(secondEv.insuranceYear)}</em></span>
          </label>`
              : ''
          }
          <label class="switch" for="free-wallbox">
            <input type="checkbox" id="free-wallbox" name="free-wallbox">
            <span class="switch-body"><strong>ฟรี Wallbox + ติดตั้ง</strong><em>ตัดค่าติดตั้งที่บ้านเป็น 0 บาท — ประมาณ ${THB(lifestyleFor(DEFAULT_LIFESTYLE_KEY).homeSetupCost)}</em></span>
          </label>
        </div>
      </div>`;
  }

  /**
   * Calculator mode switcher: two radios in one segmented control.
   *
   * Only `/` renders it — a `/compare/<ev>-vs-<ice>/` page compares one named EV
   * against one named ICE, so a mode switch there would be a dead control.
   */
  function modeSwitcher(active = 'ev-ice') {
    const button = (mode, label) =>
      `<button type="button" class="mode-btn${mode === active ? ' is-active' : ''}" role="radio" aria-checked="${mode === active ? 'true' : 'false'}" data-compare-mode="${mode}">${esc(label)}</button>`;
    return `<div class="mode-switcher" role="radiogroup" aria-label="โหมดการเปรียบเทียบ" data-compare-switcher>
        ${button('ev-ice', 'EV vs น้ำมัน / ไฮบริด')}
        ${button('ev-ev', 'EV ชน EV')}
      </div>`;
  }

  function tcoForm({ fixed, ev, ice, years = 10, kmValue = 15000 }) {
    const fuelPrice = FUEL_PRICES[ice.fuelType] ?? FUEL_PRICES['Gasohol 91'];
    const setupDefault = lifestyleFor(DEFAULT_LIFESTYLE_KEY).homeSetupCost;
    /* `EV ชน EV` is only offered where the buyer can pick both cars, so the 506
       pre-rendered comparison pages keep a single, clean EV-vs-ICE form. */
    const evEvAvailable = !fixed;
    const secondEv = closestOtherEv(EVS, ev.slug) || EVS[1] || ev;
    const picker = fixed
      ? `<div class="picked-pair">
        <div class="picked"><span class="picked-label">รถ EV</span><strong>${esc(ev.name)}</strong><span>${THB(ev.price)} · ${formatNumber(ev.batteryKwh, 1)} kWh</span></div>
        <div class="picked"><span class="picked-label">รถน้ำมัน / ไฮบริด</span><strong>${esc(ice.name)}</strong><span>${THB(ice.price)} · ${formatNumber(ice.kmPerL, 1)} กม./ลิตร</span></div>
      </div>`
      : `<div class="field" data-ev1-field>
        <label class="label" for="ev-select" data-label-ev-ice="รถ EV ที่สนใจ" data-label-ev-ev="รถ EV คันที่ 1">รถ EV ที่สนใจ</label>
        <select id="ev-select" name="ev">
          ${selectOptions(EVS, ev.slug, (v) => `${v.name} — ${THB(v.price)}`)}
        </select>
      </div>
      <div class="field" data-ice-field>
        <label class="label" for="ice-select">รถน้ำมัน / ไฮบริด ที่เทียบ</label>
        <select id="ice-select" name="ice">
          ${selectOptions(ICES, ice.slug, (v) => `${v.name} — ${THB(v.price)}`)}
        </select>
      </div>
      <div class="field" data-ev2-field hidden>
        <label class="label" for="ev2-select">รถ EV คันที่ 2</label>
        <select id="ev2-select" name="ev2">
          ${selectOptions(EVS, secondEv.slug, (v) => `${v.name} — ${THB(v.price)}`)}
        </select>
        <span class="field-hint">ต้องเป็นคนละรุ่นกับคันที่ 1 — ถ้าเลือกซ้ำระบบจะสลับให้อัตโนมัติ</span>
      </div>`;

    // The chip follows the EV's price tag, not the ICE's, so an ฿899,900 EV is
    // never offered a ฿599,900 hybrid. app.js re-runs the same helper live.
    const hev = hevSwitchSuggestion(ICES, { ev, ice });
    const hevArrow = '<span class="hev-arrow" aria-hidden="true">→</span>';
    const hevSwitch = hev
      ? fixed
        ? `<a class="hev-switch" data-switch-hev data-hev-link href="${link(`/compare/${esc(ev.slug)}-vs-${esc(hev.slug)}/`)}">เทียบไฮบริดงบใกล้กัน: <span data-hev-name>${esc(hev.name)}</span> ${hevArrow}</a>`
        : `<button class="hev-switch" type="button" data-switch-hev data-hev-target="${esc(hev.slug)}">เทียบไฮบริดงบใกล้กัน: <span data-hev-name>${esc(hev.name)}</span> ${hevArrow}</button>`
      : '';

    return `<form class="stack tco-form" data-tco-form>
      ${evEvAvailable ? modeSwitcher('ev-ice') : ''}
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
          <label class="label" for="down-payment-pct">เงินดาวน์ <output id="down-payment-out" for="down-payment-pct">${FINANCE.downPaymentPct}% (EV ${THB((ev.price * FINANCE.downPaymentPct) / 100)} · น้ำมัน ${THB((ice.price * FINANCE.downPaymentPct) / 100)})</output></label>
          <input type="range" id="down-payment-pct" min="0" max="40" step="5" value="${FINANCE.downPaymentPct}" data-suffix="%" aria-describedby="down-payment-baht">
          <span class="field-hint" id="down-payment-baht" data-down-baht>เงินดาวน์เป็นบาท: EV ${THB((ev.price * FINANCE.downPaymentPct) / 100)} · ${esc(ice.name)} ${THB((ice.price * FINANCE.downPaymentPct) / 100)}</span>
        </div>
        <div class="field">
          <label class="label" for="loan-years">ระยะเวลาผ่อน</label>
          <select id="loan-years">
            ${[3, 4, 5, 6, 7]
              .map((y) => `<option value="${y}"${y === FINANCE.loanYears ? ' selected' : ''}>${y} ปี (${y * 12} งวด)</option>`)
              .join('\n            ')}
          </select>
        </div>
        <div class="rate-grid">
          <div class="field">
            <label class="label" for="ev-loan-rate" data-label-ev-ice="ดอกเบี้ย EV (% ต่อปี)" data-label-ev-ev="ดอกเบี้ย EV คันที่ 1 (%)">ดอกเบี้ย EV (% ต่อปี)</label>
            <input type="number" id="ev-loan-rate" name="ev-loan-rate" inputmode="decimal" min="0" max="10" step="0.01" value="${formatNumber(FINANCE.evInterestRate, 2)}" aria-describedby="ev-loan-rate-hint">
            <span class="field-hint" id="ev-loan-rate-hint" data-label-ev-ice="flat rate ต่อปี · ใส่ 0 ได้ถ้าเจอแคมเปญดอกเบี้ย 0%" data-label-ev-ev="flat rate ต่อปี ของ EV คันที่ 1 · ใส่ 0 ได้ถ้าเจอแคมเปญดอกเบี้ย 0%">flat rate ต่อปี · ใส่ 0 ได้ถ้าเจอแคมเปญดอกเบี้ย 0%</span>
          </div>
          <div class="field">
            <label class="label" for="ice-loan-rate" data-label-ev-ice="ดอกเบี้ยรถน้ำมัน / ไฮบริด (% ต่อปี)" data-label-ev-ev="ดอกเบี้ย EV คันที่ 2 (%)">ดอกเบี้ยรถน้ำมัน / ไฮบริด (% ต่อปี)</label>
            <input type="number" id="ice-loan-rate" name="ice-loan-rate" inputmode="decimal" min="0" max="10" step="0.01" value="${formatNumber(FINANCE.iceInterestRate, 2)}" aria-describedby="ice-loan-rate-hint">
            <span class="field-hint" id="ice-loan-rate-hint" data-label-ev-ice="flat rate ต่อปี ตามที่ไฟแนนซ์ไทยเสนอ" data-label-ev-ev="flat rate ต่อปี ของ EV คันที่ 2 · ปกติไฟแนนซ์ EV อยู่ที่ 2.49%">flat rate ต่อปี ตามที่ไฟแนนซ์ไทยเสนอ</span>
          </div>
        </div>
      </div>
      ${promoPanel({ ev, secondEv, evEvAvailable })}
      <div class="field">
        <label class="switch" for="include-resale">
          <input type="checkbox" id="include-resale" name="include-resale" checked>
          <span class="switch-body"><strong>หักมูลค่าขายต่อ (ค่าเสื่อม) ด้วย</strong><em data-resale-note>EV ขายต่อ ${formatNumber(resalePctAt(ev, 5), 0)}% · น้ำมัน ${formatNumber(resalePctAt(ice, 5, RESALE.icePctAt5Yr), 0)}% ที่ปีที่ 5 (ตามแบรนด์)</em></span>
        </label>
      </div>
      ${advancedPanel({ ev, ice, setupDefault, fuelPrice, evEvAvailable })}
      <div class="btn-row">
        <button class="btn btn-primary" type="button" data-share>คัดลอกลิงก์ผลคำนวณ</button>
        <button class="btn btn-ghost" type="button" data-share-line>คัดลอกสรุปส่ง LINE</button>
        <button class="btn btn-ghost" type="button" data-save-card id="btn-save-card">บันทึกภาพสรุป (PNG)</button>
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

  function tcoChartCard(result) {
    const evName = result?.ev?.name || 'รถ EV';
    const secondName = result?.ice?.name || 'รถน้ำมัน';
    return `<div class="chart-card">
        <div class="chart-head">
          <h3>ต้นทุนสะสมก่อนหักมูลค่าขายต่อ</h3>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-dot ev"></span><span data-legend-a>${esc(evName)}</span></span>
            <span class="legend-item"><span class="legend-dot ice"></span><span data-legend-b>${esc(secondName)}</span></span>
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
      ${QUICK_TOOLS.map(toolLinkCard).join('\n      ')}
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
    const gap = Math.abs(Number(ev.price) - Number(ice.price));
    const relevance = pairRelevance(ev, ice);
    return `<a class="compare-card" href="${link(`/compare/${ev.slug}-vs-${ice.slug}/`)}"
      data-search="${esc([ev.name, ice.name, ev.brand, ice.brand, ev.segment, ice.segment, ev.slug, ice.slug].join(' ').toLowerCase())}"
      data-ev-brand="${esc(ev.brand)}"
      data-ice-brand="${esc(ice.brand)}"
      data-price-gap="${gap}"
      data-relevance="${relevance}"
      data-same-budget="${isSameBudgetPair(ev, ice) ? '1' : '0'}">
      <span class="compare-vs">${esc(ev.name)} <em>vs</em> ${esc(ice.name)}</span>
      <span class="compare-meta"><span class="pill ${tone}">${esc(breakEvenPill(result))}</span><span>${esc(ev.segment)}</span></span>
      <span class="compare-price">EV ${THB(ev.price)} · น้ำมัน ${THB(ice.price)}</span>
      <span class="compare-delta ${tone}">${esc(savingsPhrase(result.difference))} ใน 10 ปี</span>
    </a>`;
  }

  /** Home "other calculators": four cards, 2×2 on desktop, one per row on a phone. */
  function calculatorCards() {
    const items = HOME_CALCULATORS.map((href) => TOOL_LINKS.find((item) => item.href === href)).filter(
      Boolean,
    );
    return `<div class="tool-links quad">
      ${items.map(toolLinkCard).join('\n      ')}
    </div>`;
  }

  /**
   * Home popular pairs as a compact text-only grid. The old version gave every
   * pair the same `hero-compare-road.jpg` thumbnail, which read as eight
   * identical images; a name plus one honest line is easier to scan.
   */
  function popularComparisonLinks() {
    return `<div class="compare-links">
      ${POPULAR.map((pair) => {
        const result = calcEvVsIce({ ev: pair.ev, ice: pair.ice, annualKm: 15000, years: 10 });
        return `<a class="compare-link" href="${link(`/compare/${pair.ev.slug}-vs-${pair.ice.slug}/`)}">
        <span class="compare-link-vs">${esc(pair.ev.name)} <em>vs</em> ${esc(pair.ice.name)}</span>
        <span class="compare-link-meta">${esc(pair.ev.segment)} · ${esc(breakEvenPill(result))}</span>
      </a>`;
      }).join('\n      ')}
    </div>`;
  }

  /** Quiet text-only link list — where a wall of thumbnails would be noise. */
  function linkList(items = TOOL_LINKS) {
    return `<div class="text-links">
      ${items.map((item) => `<a href="${link(item.href)}">${esc(item.title)}</a>`).join('\n      ')}
    </div>`;
  }

  /** Affiliate cards when configured, otherwise the quiet text link list. */
  function decisionTextLinks(keys, items = TOOL_LINKS) {
    return ctaCards(keys) || linkList(items);
  }

  return {
    layout,
    heroImage,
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
    calculatorCards,
    compareCard,
    popularComparisonLinks,
    linkList,
    decisionTextLinks,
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
