import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calcEvVsIce, calcEvVsEv, closestOtherEv, calculateDcNetworks, formatNumber, FUEL_PRICES, isIndexablePair, describeSaving, pairRelevance, THAI_ROAD_TRIPS } from '../src/calc.mjs';
import { createUi } from '../src/ui.mjs';
import {
  assumptionsInner,
  cashflowBar,
  compareSummary,
  roadTripInner,
  roadTripEvVsEvInner,
  rangeCard,
  verdictInner,
  mobileVerdictInner,
  lineSummary,
  breakEvenText,
  tcoTable,
} from '../src/view.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = join(ROOT, 'dist');
const monetization = JSON.parse(await readFile(join(ROOT, 'data', 'monetization.json'), 'utf8'));
const BASE = String(monetization.basePath || '').replace(/\/+$/, '');
const RAW_SITE = String(monetization.siteUrl || 'https://evsolarthai.com').replace(/\/+$/, '');
const SITE = BASE && !RAW_SITE.endsWith(BASE) ? `${RAW_SITE}${BASE}` : RAW_SITE;
const EXPECTED_EVS = 22;
const EXPECTED_ICES = 23;
const EXPECTED_PAIRS = EXPECTED_EVS * EXPECTED_ICES;
const GUIDE_SLUGS = [
  'tou-meter-guide',
  'dc-charging-networks-thailand',
  'solar-roof-ev-sizing',
  'used-ev-buying-guide',
  'ev-insurance-guide',
];
/** The three guides the home page features, in display order. */
const HOME_GUIDE_SLUGS = [
  'ev-insurance-guide',
  'tou-meter-guide',
  'dc-charging-networks-thailand',
];
/** 7 hubs (home, dc-charge, charging, used-ev, solar, compare, guides) + 5 guides + every pair. */
const EXPECTED_PAGES = 9 + GUIDE_SLUGS.length + EXPECTED_PAIRS;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{FE0F}]/u;

/** @type {Map<string,string>} relative posix path -> html */
const pages = new Map();
let buildStdout = '';
let sitemap = '';
let robots = '';
let css = '';
let appJs = '';
const vehicleData = JSON.parse(await readFile(join(ROOT, 'data', 'vehicles.json'), 'utf8'));
const EXPECTED_INDEXABLE_PAIRS = vehicleData.evs.reduce(
  (sum, ev) => sum + vehicleData.ices.filter((ice) => isIndexablePair(ev, ice)).length,
  0,
);
const EXPECTED_SITEMAP_URLS = 9 + GUIDE_SLUGS.length + EXPECTED_INDEXABLE_PAIRS;
// monetization loaded above
const allCtaUrlsEmpty = Object.values(monetization.ctaLinks || {}).every(
  (link) => !String(link?.url || '').trim(),
);

/** Deployment prefix ("/ev-solar-thai" on GitHub Pages, "" on a root domain). */
// BASE loaded above
const withBase = (path) => `${BASE}${path}`;

function toPosix(path) {
  return path.split('\\').join('/');
}

async function collectHtml(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await collectHtml(full);
    else if (entry.name.endsWith('.html')) {
      pages.set(toPosix(relative(DIST, full)), await readFile(full, 'utf8'));
    }
  }
}

function comparePages() {
  return [...pages.entries()].filter(
    ([path]) => path.startsWith('compare/') && path !== 'compare/index.html',
  );
}

before(async () => {
  buildStdout = execFileSync(process.execPath, ['build.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await collectHtml(DIST);
  sitemap = await readFile(join(DIST, 'sitemap.xml'), 'utf8');
  robots = await readFile(join(DIST, 'robots.txt'), 'utf8');
  css = (await readFile(join(DIST, 'assets', 'style.css'), 'utf8')).toLowerCase();
  appJs = await readFile(join(DIST, 'assets', 'app.js'), 'utf8');
});

/* ------------------------------------------------------------------ */
/* build shape                                                        */
/* ------------------------------------------------------------------ */

test('build exits 0 and reports every page', () => {
  assert.match(buildStdout, new RegExp(`${EXPECTED_PAGES} HTML pages`));
  assert.match(buildStdout, new RegExp(`${EXPECTED_SITEMAP_URLS} sitemap URLs`));
  const expectedBaseLabel = BASE ? BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '\\(root\\)';
  assert.match(
    buildStdout,
    new RegExp(`base path: ${expectedBaseLabel}`),
    'build must report the deployment base path',
  );
});

test('dist contains all pages: 9 hubs + 5 guides + 506 comparisons', () => {
  assert.equal(pages.size, EXPECTED_PAGES);
  assert.equal(EXPECTED_PAGES, 520);
  assert.ok(pages.has('index.html'));
  assert.ok(pages.has('dc-charge/index.html'));
  assert.ok(pages.has('ev-charging-tou/index.html'));
  assert.ok(pages.has('used-ev/index.html'));
  assert.ok(pages.has('solar-roi/index.html'));
  assert.ok(pages.has('about/index.html'));
  assert.ok(pages.has('privacy/index.html'));
  assert.ok(pages.has('compare/index.html'));
  assert.ok(pages.has('guides/index.html'));
  assert.equal(comparePages().length, EXPECTED_PAIRS);
  assert.equal(EXPECTED_PAIRS, 506);
});

test('every EV x ICE combination has exactly one page', () => {
  for (const ev of vehicleData.evs) {
    for (const ice of vehicleData.ices) {
      assert.ok(
        pages.has(`compare/${ev.slug}-vs-${ice.slug}/index.html`),
        `missing compare/${ev.slug}-vs-${ice.slug}/`,
      );
    }
  }
});

test('sitemap.xml is valid and lists only hubs, guides, and indexable pairs', () => {
  assert.ok(sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);

  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locs.length, EXPECTED_SITEMAP_URLS);
  assert.equal(new Set(locs).size, EXPECTED_SITEMAP_URLS, 'sitemap URLs must be unique');
  locs.forEach((loc) => {
    assert.ok(loc.startsWith(SITE), `non-absolute loc: ${loc}`);
    assert.ok(loc.startsWith(`${SITE}/`), `loc must live under the base path: ${loc}`);
    assert.ok(!loc.slice('https://'.length).includes('//'), `double slash in loc: ${loc}`);
  });
  assert.ok(sitemap.includes(`<loc>${SITE}/</loc>`), `sitemap must include ${SITE}/`);

  const paths = locs.map((loc) => loc.slice(SITE.length));
  for (const expected of [
    '/',
    '/dc-charge/',
    '/ev-charging-tou/',
    '/used-ev/',
    '/solar-roi/',
    '/about/',
    '/privacy/',
    '/compare/',
    '/guides/',
  ]) {
    assert.ok(paths.includes(expected), `sitemap missing ${expected}`);
  }
});

test('robots.txt allows crawling and points at the sitemap', () => {
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Allow: \//);
  assert.match(robots, new RegExp(`Sitemap: ${SITE}/sitemap\\.xml`));
  const sitemapLine = robots.match(/^Sitemap: (.+)$/m)?.[1] || '';
  assert.equal(sitemapLine, `${SITE}/sitemap.xml`);
  assert.ok(
    !sitemapLine.slice('https://'.length).includes('//'),
    'robots sitemap URL has a double slash',
  );
});

test('assets are copied verbatim, including calc and view modules', async () => {
  for (const file of ['style.css', 'app.js', 'calc.mjs', 'view.mjs', 'og-default.svg']) {
    const target = join(DIST, 'assets', file);
    assert.ok(existsSync(target), `missing dist/assets/${file}`);
    assert.ok((await stat(target)).size > 0, `empty dist/assets/${file}`);
  }
  for (const file of ['calc.mjs', 'view.mjs']) {
    const built = await readFile(join(DIST, 'assets', file), 'utf8');
    const source = await readFile(join(ROOT, 'src', file), 'utf8');
    assert.equal(built, source, `dist ${file} must equal src/${file}`);
  }
  assert.match(appJs, /from '\.\/view\.mjs'/, 'browser app must share the view module');
});

/* ------------------------------------------------------------------ */
/* SEO head / structured data                                         */
/* ------------------------------------------------------------------ */

test('comparison pages carry unique Thai metadata, canonical and Open Graph tags', () => {
  const titles = new Set();
  const descriptions = new Set();

  for (const [path, html] of comparePages()) {
    const slugPair = path.replace('compare/', '').replace('/index.html', '');
    const [evSlug, iceSlug] = slugPair.split('-vs-');
    const ev = vehicleData.evs.find((v) => v.slug === evSlug);
    const ice = vehicleData.ices.find((v) => v.slug === iceSlug);

    assert.match(html, /<html lang="th">/);

    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title && title.length > 10, `missing title in ${path}`);
    assert.ok(title.includes(ev.name) && title.includes(ice.name), `title lacks car names: ${path}`);
    assert.ok(title.includes('EVSolarThai'));
    titles.add(title);

    const desc = html.match(/<meta name="description" content="([^"]+)">/)?.[1];
    assert.ok(desc && desc.length >= 80, `weak description in ${path}`);
    assert.ok(desc.length <= 166, `description too long in ${path} (${desc.length})`);
    descriptions.add(desc);

    assert.match(
      html,
      new RegExp(`<link rel="canonical" href="${SITE}/compare/${slugPair}/">`),
      `bad canonical in ${path}`,
    );
    assert.match(html, new RegExp(`<meta property="og:url" content="${SITE}/compare/${slugPair}/">`));
    assert.ok(html.includes('<meta property="og:title"'));
    assert.ok(html.includes('<meta property="og:description"'));
    assert.ok(html.includes('og:locale" content="th_TH"'));
    assert.ok(html.includes('<h1>'));
  }

  assert.equal(titles.size, EXPECTED_PAIRS, 'titles must be unique per pair');
  assert.equal(descriptions.size, EXPECTED_PAIRS, 'descriptions must be unique per pair');
});

test('comparison pages include parseable FAQPage and WebApplication JSON-LD', () => {
  const html = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  assert.ok(html, 'sample page missing');

  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1]),
  );
  assert.ok(blocks.length >= 3);

  const faq = blocks.find((b) => b['@type'] === 'FAQPage');
  assert.ok(faq, 'FAQPage JSON-LD missing');
  assert.ok(Array.isArray(faq.mainEntity));
  assert.ok(faq.mainEntity.length >= 6, 'v2 FAQ must cover financing and resale');
  faq.mainEntity.forEach((item) => {
    assert.equal(item['@type'], 'Question');
    assert.ok(item.name.length > 8);
    assert.equal(item.acceptedAnswer['@type'], 'Answer');
    assert.ok(item.acceptedAnswer.text.length > 20);
    assert.ok(!item.acceptedAnswer.text.includes('−฿'), 'no negative saving in FAQ text');
  });

  const app = blocks.find((b) => b['@type'] === 'WebApplication');
  assert.ok(app, 'WebApplication JSON-LD missing');
  assert.equal(app.applicationCategory, 'FinanceApplication');
  assert.equal(app.offers.price, '0');
  assert.equal(app.offers.priceCurrency, 'THB');

  const breadcrumb = blocks.find((b) => b['@type'] === 'BreadcrumbList');
  assert.ok(breadcrumb);
  assert.equal(breadcrumb.itemListElement.length, 3);
});

test('every JSON-LD block on every page parses as JSON', () => {
  for (const [path, html] of pages) {
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.ok(blocks.length >= 1, `no JSON-LD in ${path}`);
    for (const [, payload] of blocks) {
      const parsed = JSON.parse(payload);
      assert.equal(parsed['@context'], 'https://schema.org');
      assert.ok(parsed['@type']);
    }
  }
});

test('embedded vehicle data is valid JSON with 22 EVs and 17 ICEs', () => {
  const html = pages.get('index.html');
  const match = html.match(/<script type="application\/json" id="vehicle-data">([\s\S]*?)<\/script>/);
  assert.ok(match, 'vehicle-data script missing on home');
  const data = JSON.parse(match[1]);
  assert.equal(data.evs.length, EXPECTED_EVS);
  assert.equal(data.ices.length, EXPECTED_ICES);
});

/* ------------------------------------------------------------------ */
/* pre-rendered content / calculators                                 */
/* ------------------------------------------------------------------ */

test('comparison pages pre-render the 15,000 and 30,000 km/yr summary table', () => {
  const sample = pages.get('compare/neta-v-ii-vs-mitsubishi-xpander/index.html');
  assert.ok(sample.includes('15,000 กม./ปี (~41 กม./วัน)'));
  assert.ok(sample.includes('30,000 กม./ปี (~82 กม./วัน)'));
  assert.ok(sample.includes('>15,000 กม.</td>'), 'column 1 distance cell');
  assert.ok(sample.includes('>30,000 กม.</td>'), 'column 2 distance cell');
  assert.ok(!sample.includes('40 กม./วัน'), 'the old 40 km/day column must be gone');
  assert.ok(!sample.includes('14,600'), 'the old 14,600 km baseline must be gone');
  assert.ok(!sample.includes('>29,200 กม.</td>'), 'the old 80 km/day column must be gone');
  assert.match(sample, /สรุปผลสำเร็จรูป: NETA V-II vs Mitsubishi Xpander/);
  assert.match(sample, /data-ev-slug="neta-v-ii"/);
  assert.match(sample, /data-ice-slug="mitsubishi-xpander"/);
});

test('the /compare/<slug>/ hero badge and the first table column share one 15,000 km/yr run', () => {
  const ev = vehicleData.evs.find((v) => v.slug === 'byd-dolphin');
  const ice = vehicleData.ices.find((v) => v.slug === 'toyota-yaris-ativ');
  const html = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  const base = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10 });
  const heavy = calcEvVsIce({ ev, ice, annualKm: 30000, years: 10 });
  const baht = (value) => `฿${formatNumber(value)}`;

  /* Hero badge numbers come from the same 15,000 km/yr run. */
  assert.ok(
    html.includes(`${describeSaving(base.difference)} ใน 10 ปี`),
    'hero badge must use the 15,000 km/yr net gap',
  );
  assert.ok(html.includes(`จุดคุ้มทุน ${breakEvenText(base)}`), 'hero payback pill');

  /* Column 1 = 15,000 km/yr, column 2 = 30,000 km/yr — identically. */
  const netRow = html.match(
    /<th scope="row" class="row-label">ต้นทุนสุทธิหลังหักขายต่อ — EV<\/th><td>([^<]+)<\/td><td>([^<]+)<\/td>/,
  );
  assert.ok(netRow, 'the static table needs the EV net-cost row');
  assert.equal(netRow[1], baht(base.netCostEv), 'column 1 must equal the 15,000 km/yr result');
  assert.equal(netRow[2], baht(heavy.netCostEv), 'column 2 must equal the 30,000 km/yr result');

  const iceRow = html.match(
    /<th scope="row" class="row-label">ต้นทุนสุทธิหลังหักขายต่อ — ICE<\/th><td>([^<]+)<\/td><td>([^<]+)<\/td>/,
  );
  assert.ok(iceRow, 'the static table needs the ICE net-cost row');
  assert.equal(iceRow[1], baht(base.netCostIce));
  assert.equal(iceRow[2], baht(heavy.netCostIce));
});

test('the static summary now shows gross TCO, resale and net cost', () => {
  const sample = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  assert.ok(sample.includes('ต้นทุนสะสม 10 ปี — EV (ก่อนขายต่อ)'));
  assert.ok(sample.includes('มูลค่าขายต่อปีที่ 10 — EV'));
  assert.ok(sample.includes('ต้นทุนสุทธิหลังหักขายต่อ — EV'));
  assert.ok(sample.includes('รายจ่ายจริง EV ต่อเดือน'));
});

test('tool pages ship the interactive calculator hooks', () => {
  const home = pages.get('index.html');
  for (const hook of [
    'id="ev-select"',
    'id="ice-select"',
    'id="annual-km"',
    'id="tco-verdict"',
    'id="tco-kpis"',
    'id="tco-table"',
    'id="tco-chart"',
    'id="tco-usability"',
    'id="tco-roadtrip"',
    'data-result-tabs',
    'data-share',
    'data-print',
  ]) {
    assert.ok(home.includes(hook), `home missing ${hook}`);
  }
  assert.ok(
    home.includes(withBase('/ev-charging-tou/')) &&
      home.includes(withBase('/solar-roi/')) &&
      home.includes(withBase('/compare/')),
    'tool links must carry the deployment base path',
  );

  const charging = pages.get('ev-charging-tou/index.html');
  for (const hook of ['id="charge-ev"', 'id="charge-km"', 'id="charge-options"', 'id="charge-tou"', 'id="charge-table"']) {
    assert.ok(charging.includes(hook), `charging missing ${hook}`);
  }

  const solar = pages.get('solar-roi/index.html');
  for (const hook of ['id="solar-bill"', 'data-solar-size', 'id="solar-ev-kwh"', 'id="solar-chart"', 'id="solar-table"']) {
    assert.ok(solar.includes(hook), `solar missing ${hook}`);
  }
});

test('compare directory lists all 506 pairs and exposes filter controls', () => {
  const html = pages.get('compare/index.html');
  const links = [
    ...html.matchAll(
      new RegExp(`class="compare-card" href="${BASE}/compare/[a-z0-9-]+-vs-[a-z0-9-]+/"`, 'g'),
    ),
  ];
  assert.equal(links.length, EXPECTED_PAIRS);
  assert.match(html, /id="compare-search"/);
  assert.match(html, /id="compare-segment"/);
  assert.match(html, /id="compare-count"/);
});

/* ------------------------------------------------------------------ */
/* v2.1 financing + payment mode UI                                   */
/* ------------------------------------------------------------------ */

test('every calculator offers cash and loan modes with down payment and term', () => {
  for (const path of ['index.html', 'compare/byd-dolphin-vs-toyota-yaris-ativ/index.html']) {
    const html = pages.get(path);
    assert.match(html, /data-payment-group/, `${path} missing payment group`);
    assert.match(html, /name="payment-mode" value="cash" checked/, `${path} must default to cash`);
    assert.match(html, /name="payment-mode" value="loan"/);
    assert.ok(html.includes('ซื้อผ่อน'));
    assert.match(html, /id="down-payment-pct"/);
    assert.match(html, /id="loan-years"/);
    /* v6.0 Phase 2: editable flat rates for each side, 0% supported. */
    assert.match(html, /id="ev-loan-rate"[^>]*min="0"[^>]*max="10"[^>]*step="0.01"[^>]*value="2.49"/);
    assert.match(html, /id="ice-loan-rate"[^>]*min="0"[^>]*max="10"[^>]*step="0.01"[^>]*value="2.79"/);
    assert.ok(html.includes('ดอกเบี้ย EV (% ต่อปี)'));
    assert.ok(html.includes('ดอกเบี้ยรถน้ำมัน / ไฮบริด (% ต่อปี)'));
    assert.ok(html.includes('ดอกเบี้ย 0%'), 'a 0% campaign must be advertised');
    /* Live baht down-payment preview next to the % control. */
    assert.match(html, /id="down-payment-baht"[^>]*data-down-baht>เงินดาวน์เป็นบาท: EV ฿/);
    assert.ok(html.includes('data-loan-fields'));
  }
});

/* ------------------------------------------------------------------ */
/* v2.3 lifestyle presets                                             */
/* ------------------------------------------------------------------ */

test('charging lifestyle presets replace the generic mix labels', () => {
  const home = pages.get('index.html');
  assert.match(home, /data-lifestyle-group/);
  for (const label of [
    'บ้านเดี่ยว/ทาวน์โฮม (ชาร์จ TOU กลางคืน)',
    'บ้าน (มิเตอร์ปกติ)',
    'คอนโด / หอพัก (ชาร์จ AC ส่วนกลาง)',
    'คอนโด / ชาร์จตู้สาธารณะเป็นหลัก',
  ]) {
    assert.ok(home.includes(label), `missing lifestyle option: ${label}`);
  }
  assert.ok(!home.includes('ผสม (แนะนำ)'), 'generic mix label must be gone');
  assert.ok(home.includes('25,000') && home.includes('15,000'), 'setup costs must be visible');
  /* Four presets, and the hero says so. */
  assert.ok(home.includes('4 รูปแบบที่ชาร์จ'), 'hero pill must say 4 รูปแบบที่ชาร์จ');
  assert.equal((home.match(/name="lifestyle" value="/g) || []).length, 4);
});

/* ------------------------------------------------------------------ */
/* v2.4 collapsible dealer-quote overrides                            */
/* ------------------------------------------------------------------ */

test('dealer-quote overrides live in a <details> panel closed by default', () => {
  for (const path of ['index.html', 'compare/mg4-electric-vs-nissan-almera/index.html']) {
    const html = pages.get(path);
    assert.match(html, /<details class="advanced-panel" data-advanced>/, `${path} panel must exist`);
    assert.ok(!/<details class="advanced-panel"[^>]*\sopen/.test(html), `${path} must be closed by default`);
    assert.ok(html.includes('ปรับตัวเลขจากใบเสนอราคา'));

    const overrides = [...html.matchAll(/data-override="([a-zA-Z]+)"/g)].map((m) => m[1]);
    for (const key of [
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
    ]) {
      assert.ok(overrides.includes(key), `${path} missing override ${key}`);
    }
    assert.ok(html.includes('data-reset-overrides'));
    /* Phase 2 electricity override names the active preset's standard rate. */
    assert.ok(
      html.includes('ค่ามาตรฐาน ฿2.64/หน่วย'),
      `${path} must quote the TOU standard rate in the electricity hint`,
    );
    /* Cash discounts say they are deducted before down-payment / loan / TCO. */
    assert.ok(html.includes('หักจากราคาก่อนคิดดาวน์ ค่างวด และ TCO'));
    assert.ok(html.includes('ส่วนลดเงินสด'));
  }
});

/* ------------------------------------------------------------------ */
/* v2.2 resale toggle                                                 */
/* ------------------------------------------------------------------ */

test('every calculator exposes the resale (depreciation) toggle, on by default', () => {
  for (const path of ['index.html', 'compare/tesla-model-3-vs-toyota-camry-hev/index.html']) {
    const html = pages.get(path);
    assert.match(html, /id="include-resale"[^>]*checked/, `${path} resale toggle must default on`);
    assert.ok(html.includes('หักมูลค่าขายต่อ (ค่าเสื่อม) ด้วย'));
  }
});

/* ------------------------------------------------------------------ */
/* v2.5 honest neutral verdict                                        */
/* ------------------------------------------------------------------ */

test('home and every comparison page pre-render an honest neutral verdict', () => {
  const targets = [['index.html', pages.get('index.html')], ...comparePages()];
  assert.equal(targets.length, EXPECTED_PAIRS + 1);

  for (const [path, html] of targets) {
    const verdict = html.match(
      /<div id="tco-verdict" class="verdict (ev|ice|tie)">([\s\S]*?)<\/div>\s*<div class="compare-summary" id="tco-kpis">/,
    );
    assert.ok(verdict, `${path} missing pre-rendered verdict`);
    const block = verdict[2];
    assert.match(
      block,
      /<span class="verdict-pill (ev|ice|tie)">(แนะนำ EV|แนะนำ ICE \/ HEV|สูสีกัน \(ขึ้นอยู่กับการใช้งาน\))<\/span>/,
      `${path} verdict must state EV / ICE / สูสีกัน`,
    );

    // v2.1 hero strip: exactly three numbers, no scattered KPI cards
    const hero = block.match(/<dl class="hero-metrics">([\s\S]*?)<\/dl>/);
    assert.ok(hero, `${path} missing hero metric strip`);
    assert.equal(
      (hero[1].match(/class="hero-metric"/g) || []).length,
      3,
      `${path} hero strip needs exactly 3 metrics`,
    );
    assert.match(hero[1], /<dt>จุดคุ้มทุน<\/dt>/, `${path} hero metric 1 must be the payback`);
    assert.match(hero[1], /<dt>รายจ่ายต่อเดือน<\/dt>/, `${path} hero metric 2 must be the monthly cashflow`);
    assert.match(hero[1], /<dt>ต่างกันสุทธิ \d+ ปี<\/dt>/, `${path} hero metric 3 must be the net gap`);

    assert.ok(block.includes('class="cashflow"'), `${path} missing monthly cashflow bar`);
    assert.match(
      block,
      /class="cashflow-note">รวมค่าไฟหรือค่าน้ำมัน ประกัน และค่าบำรุงรักษาเฉลี่ยต่อเดือน \(ไม่รวมราคารถ\)</,
      `${path} cash-mode caption must describe a cashflow without instalments`,
    );
    assert.ok(!block.includes('ค่างวด'), `${path} cash mode must never mention ค่างวด`);

    const reasons = block.match(/<ul class="verdict-reasons">([\s\S]*?)<\/ul>/);
    assert.ok(reasons, `${path} missing takeaway list`);
    const bullets = (reasons[1].match(/<li>/g) || []).length;
    assert.ok(bullets >= 2 && bullets <= 3, `${path} needs 2–3 takeaways, got ${bullets}`);
  }
});

test('the result panel uses one side-by-side table instead of the 8 KPI cards', () => {
  const html = pages.get('index.html');
  assert.ok(!html.includes('class="kpi-grid" id="tco-kpis"'), 'the KPI grid must be gone from the result panel');
  const panel = html.match(/<div class="compare-summary" id="tco-kpis"><table class="compare-summary-table">([\s\S]*?)<\/table>/);
  assert.ok(panel, 'missing the comparison table inside #tco-kpis');
  assert.equal((panel[1].match(/<tr/g) || []).length, 6, 'header plus five scannable rows');
  assert.match(panel[1], /<th scope="col">รายการ<\/th>/, 'table needs the รายการ column');
  for (const label of ['ราคารถ', 'พลังงานต่อปี (ต่อ กม.)', 'ประกัน + บำรุง + ภาษีป้าย/ปี', 'ประมาณการขายต่อปีที่ 10']) {
    assert.ok(panel[1].includes(label), `comparison table missing row: ${label}`);
  }
  assert.match(panel[1], /<tr class="summary-row">\s*<th scope="row">ต้นทุนสุทธิ 10 ปี<\/th>/, 'summary row must be bold');
});

/* ------------------------------------------------------------------ */
/* v3.1 — three result tabs + GitHub Pages base path                  */
/* ------------------------------------------------------------------ */

test('home and all 506 comparison pages ship the three accessible result tabs', () => {
  const targets = [['index.html', pages.get('index.html')], ...comparePages()];
  assert.equal(targets.length, EXPECTED_PAIRS + 1);

  const panel = (html, key) => {
    const start = html.indexOf(`id="tco-panel-${key}"`);
    assert.ok(start > -1, `missing panel ${key}`);
    const next = html.indexOf('role="tabpanel"', start + 1);
    return next > -1 ? html.slice(start, next) : html.slice(start);
  };

  for (const [path, html] of targets) {
    assert.equal((html.match(/role="tablist"/g) || []).length, 1, `${path} needs one tablist`);
    assert.equal((html.match(/role="tab"/g) || []).length, 3, `${path} needs exactly three tabs`);
    assert.equal((html.match(/role="tabpanel"/g) || []).length, 3, `${path} needs three panels`);
    for (const label of ['สรุปความคุ้มค่า', 'กราฟ &amp; รายปี', 'ทริป ตจว.']) {
      assert.ok(html.includes(label), `${path} missing tab label: ${label}`);
    }

    assert.match(
      html,
      /<button class="tab" type="button" role="tab" id="tco-tab-summary" aria-controls="tco-panel-summary" aria-selected="true" tabindex="0">/,
      `${path} must open on the summary tab`,
    );
    assert.equal(
      (html.match(/aria-selected="false"/g) || []).length,
      2,
      `${path} must keep exactly one active tab`,
    );
    assert.match(html, /role="tabpanel" id="tco-panel-yearly"[^>]* hidden>/, `${path} tab 2 starts hidden`);
    assert.match(html, /role="tabpanel" id="tco-panel-trips"[^>]* hidden>/, `${path} tab 3 starts hidden`);

    const summary = panel(html, 'summary');
    assert.ok(summary.includes('id="tco-result"'), `${path} tab 1 must hold the verdict card`);
    assert.ok(summary.includes('id="tco-kpis"'), `${path} tab 1 must hold the comparison table`);
    assert.ok(summary.includes('class="hero-metrics"'), `${path} tab 1 must hold the 3 hero metrics`);
    assert.ok(summary.includes('class="cashflow"'), `${path} tab 1 must hold the cashflow bar`);
    assert.ok(!summary.includes('id="tco-chart"'), `${path} tab 1 must not hold the chart`);

    const yearly = panel(html, 'yearly');
    assert.ok(yearly.includes('id="tco-chart"'), `${path} tab 2 must hold the 10-year chart`);
    assert.ok(yearly.includes('id="tco-table"'), `${path} tab 2 must hold the yearly table`);
    assert.ok(yearly.includes('สมมติฐานที่ใช้'), `${path} tab 2 must hold the assumptions card`);
    assert.ok(!yearly.includes('id="tco-roadtrip"'), `${path} tab 2 must not hold the road trip`);

    const trips = panel(html, 'trips');
    assert.ok(trips.includes('id="tco-roadtrip"'), `${path} tab 3 must hold the road trip simulator`);
    assert.ok(trips.includes('id="tco-usability"'), `${path} tab 3 must hold the range card`);
    assert.ok(trips.includes('data-route-btn="phuket"'), `${path} tab 3 must offer all five routes`);
  }
});

test('the tab switcher is wired for clicks and arrow keys, and print reveals every panel', () => {
  assert.ok(appJs.includes('function initTabs()'), 'app.js must define the tab switcher');
  assert.ok(appJs.includes("'ArrowRight'") && appJs.includes("'ArrowLeft'"), 'arrow keys must work');
  assert.ok(appJs.includes('aria-selected'), 'the switcher must keep aria-selected in sync');
  assert.ok(appJs.includes('dataset.basePath'), 'app.js must read the deployment base path');

  assert.ok(css.includes('.result-tabs'), 'tab shell styles missing');
  assert.ok(css.includes('.tablist'), 'tab list styles missing');
  assert.ok(css.includes('.tab-panel[hidden]'), 'hidden tab panels must stay hidden on screen');
  const printBlock = css.slice(css.indexOf('@media print'));
  assert.match(
    printBlock,
    /\.tab-panel[\s\S]{0,240}?display: block !important/,
    'print must force all three tab panels visible',
  );
});

test('canonical, Open Graph, asset and body URLs carry the configured siteUrl and base path', () => {
  assert.equal(SITE, 'https://evsolarthai.com');
  assert.equal(BASE, '');
  const home = pages.get('index.html');
  for (const expected of [
    `<link rel="canonical" href="${SITE}/">`,
    `<meta property="og:url" content="${SITE}/">`,
    `<meta property="og:image" content="${SITE}/assets/images/hero-ev-home.jpg">`,
    `<link rel="stylesheet" href="${BASE}/assets/style.css?v=6.2">`,
    `<script type="module" src="${BASE}/assets/app.js?v=6.2">`,
    `<body data-page="tco" data-base-path="${BASE}"`,
    `href="${BASE}/"`,
    `href="${BASE}/compare/"`,
  ]) {
    assert.ok(home.includes(expected), `home missing: ${expected}`);
  }

  for (const html of [home, ...comparePages()].map((entry) => (Array.isArray(entry) ? entry[1] : entry))) {
    assert.ok(!html.includes('href="//'), 'no protocol-relative links');
    assert.ok(!html.includes('src="//'), 'no protocol-relative scripts');
  }
});

test('the verdict tone never shows green when the EV does not win', () => {
  // Tesla Model 3 vs Toyota Yaris Ativ: the ICE wins clearly on this data set.
  const html = pages.get('compare/tesla-model-3-vs-toyota-yaris-ativ/index.html');
  assert.match(html, /<div id="tco-verdict" class="verdict ice">/);
  assert.match(html, /<span class="verdict-pill ice">แนะนำ ICE \/ HEV<\/span>/);
  assert.ok(html.includes('รถน้ำมันถูกกว่า'));
  assert.ok(!/class="pill ev">[^<]*ไม่คุ้ม/.test(html));
});

test('the cashflow caption follows the payment mode: never ค่างวด in cash mode', () => {
  const ev = vehicleData.evs.find((v) => v.slug === 'byd-dolphin');
  const ice = vehicleData.ices.find((v) => v.slug === 'toyota-yaris-ativ');
  const cash = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10, paymentMode: 'cash' });
  const loan = calcEvVsIce({
    ev,
    ice,
    annualKm: 15000,
    years: 10,
    paymentMode: 'loan',
    downPaymentPct: 15,
    loanYears: 5,
  });

  const cashBar = cashflowBar(cash);
  assert.match(cashBar, /รวมค่าไฟหรือค่าน้ำมัน ประกัน และค่าบำรุงรักษาเฉลี่ยต่อเดือน \(ไม่รวมราคารถ\)/);
  assert.ok(!cashBar.includes('ค่างวด'), 'cash mode must not mention ค่างวด');
  assert.ok(!compareSummary(cash).includes('ค่างวดผ่อน'), 'cash table must not list an instalment row');
  assert.ok(compareSummary(cash).includes('ต้นทุนสุทธิ 10 ปี'), 'cash summary row keeps the net cost label');

  const loanBar = cashflowBar(loan);
  assert.match(loanBar, /รวมค่างวดผ่อน \(5 ปี\) ค่าไฟหรือค่าน้ำมัน ประกัน และค่าบำรุงรักษาเฉลี่ยต่อเดือน/);
  assert.match(compareSummary(loan), /ค่างวดผ่อน \/ เดือน<span class="cell-note">ดาวน์ 15% · 5 ปี<\/span>/);

  const noResale = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10, includeResale: false });
  const noResaleTable = compareSummary(noResale);
  assert.ok(noResaleTable.includes('ต้นทุนจ่ายรวม 10 ปี'), 'resale-off summary row changes its label');
  assert.ok(!noResaleTable.includes('ประมาณการขายต่อ'), 'resale-off table drops the resale row');
});

/* ------------------------------------------------------------------ */
/* v3 — road trip simulator, road tax, HEV shortcut, LINE summary     */
/* ------------------------------------------------------------------ */

test('home and all 506 comparison pages pre-render the road trip simulator', () => {
  const targets = [['index.html', pages.get('index.html')], ...comparePages()];
  assert.equal(targets.length, EXPECTED_PAIRS + 1);

  for (const [path, html] of targets) {
    assert.match(
      html,
      /<div class="card road-trip" id="tco-roadtrip" data-route="[a-z]+">/,
      `${path} is missing the road trip card`,
    );
    assert.ok(html.includes('จำลองทริปออกต่างจังหวัดจริง'), `${path} missing road trip title`);
    const routes = [...html.matchAll(/data-route-btn="([a-z]+)"/g)].map((m) => m[1]);
    assert.deepEqual(
      routes,
      ['pattaya', 'khaoyai', 'huahin', 'chiangmai', 'phuket'],
      `${path} must offer the five routes in order`,
    );
    assert.equal(
      (html.match(/class="route-pill(?: is-active)?"/g) || []).length,
      5,
      `${path} needs five route pills`,
    );
    for (const label of ['จุดแวะชาร์จ DC', 'ค่าไฟทริปนี้ (EV)', 'ค่าน้ำมันทริปนี้', 'วิ่งจริง ~']) {
      assert.ok(html.includes(label), `${path} missing ${label}`);
    }
  }

  assert.match(pages.get('index.html'), /id="tco-roadtrip" data-route="chiangmai"/);
  assert.match(
    pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html'),
    /id="tco-roadtrip" data-route="huahin"/,
  );
});

test('the road trip card states stops and charging minutes from the shared engine', () => {
  const ev = { name: 'BYD Dolphin', batteryKwh: 44.9, efficiencyKwhPer100km: 14.8, dcChargingKw: 60 };
  const ice = { name: 'Toyota Yaris Ativ', kmPerL: 16.5, fuelType: 'Gasohol 91' };
  const result = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10 });

  const cma = roadTripInner(result, { routeId: 'chiangmai' });
  /* 700 km one way × 2 = 1,400 km → 8 DC stops of 36 minutes on a Dolphin. */
  assert.ok(cma.includes('แวะชาร์จ 8 ครั้ง'), 'Chiang Mai round trip needs eight DC stops');
  assert.ok(cma.includes('8 ครั้ง · 288 นาที'), 'stop count and total charge time must be named');
  assert.ok(cma.includes('กทม. – เชียงใหม่'));
  assert.ok(cma.includes('1,400 กม. (ไป-กลับ)'));

  /* Same route, one way: 700 km, and the card must say so. */
  const cmaOneWay = roadTripInner(result, { routeId: 'chiangmai', roundTrip: false });
  assert.ok(cmaOneWay.includes('700 กม. (ขาเดียว)'), 'one-way must read 700 กม. (ขาเดียว)');
  assert.match(cmaOneWay, /data-trip-mode value="one" checked/, 'the ขาเดียว radio must be selected');

  /* A typed distance overrides the preset and still obeys the toggle. */
  const typed = roadTripInner(result, { routeId: 'pattaya', customKm: 400 });
  assert.ok(typed.includes('800 กม. (ไป-กลับ)'), 'custom 400 km round trip must read 800 กม.');

  const pattaya = roadTripInner(result, { routeId: 'pattaya' });
  assert.ok(pattaya.includes('300 กม. (ไป-กลับ)'), 'Pattaya round trip is 300 km');
  assert.ok(pattaya.includes('แวะชาร์จ 1 ครั้ง'));

  const tesla = { name: 'Tesla Model 3', batteryKwh: 60, efficiencyKwhPer100km: 14, dcChargingKw: 170 };
  const longRange = roadTripInner(calcEvVsIce({ ev: tesla, ice, annualKm: 15000, years: 10 }), {
    routeId: 'pattaya',
  });
  assert.ok(longRange.includes('ไม่ต้องแวะชาร์จ'), 'a 0-stop trip must say so in Thai');
  assert.ok(longRange.includes('ไม่ต้องแวะ'));
});

test('the calculator ships the 1-click HEV shortcut under the ICE selector', () => {
  const home = pages.get('index.html');
  /* ฿599,900 Dolphin → the new ฿719,000 Yaris Ativ HEV is the nearest hybrid. */
  assert.match(
    home,
    /<button class="hev-switch" type="button" data-switch-hev data-hev-target="toyota-yaris-ativ-hev">/,
    'home must offer the closest-priced hybrid',
  );
  assert.ok(home.includes('เทียบไฮบริดงบใกล้กัน: <span data-hev-name>Toyota Yaris Ativ HEV</span>'));

  const compare = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  assert.match(
    compare,
    new RegExp(
      `<a class="hev-switch" data-switch-hev data-hev-link href="${BASE}/compare/byd-dolphin-vs-toyota-yaris-ativ-hev/">`,
    ),
    'a fixed pair links to the matching HEV comparison page',
  );

  const alreadyHybrid = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ-hev/index.html');
  assert.ok(!alreadyHybrid.includes('data-switch-hev'), 'a hybrid pair must not offer the shortcut');
});

test('the calculator ships the LINE summary button with inline confirmation', () => {
  for (const path of ['index.html', 'compare/mg4-electric-vs-nissan-almera/index.html']) {
    const html = pages.get(path);
    assert.match(
      html,
      /<button class="btn btn-ghost" type="button" data-share-line>คัดลอกสรุปส่ง LINE<\/button>/,
      `${path} missing the LINE button`,
    );
    assert.match(html, /<p class="inline-note" data-share-line-note[^>]*hidden>/, `${path} missing inline note`);
    assert.ok(html.includes('data-share>'), `${path} keeps the link share button`);
    assert.ok(html.includes('data-print'), `${path} keeps the print button`);
  }
});

test('the LINE summary is plain Thai text a buyer can paste into a chat', () => {
  const ev = vehicleData.evs.find((v) => v.slug === 'byd-dolphin');
  const ice = vehicleData.ices.find((v) => v.slug === 'toyota-yaris-ativ');
  const result = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10 });
  const url = `${SITE}/compare/byd-dolphin-vs-toyota-yaris-ativ/`;
  const text = lineSummary(result, url);

  assert.ok(text.startsWith('สรุปตัดสินใจ: BYD Dolphin vs Toyota Yaris Ativ'));
  assert.ok(text.includes('15,000 กม./ปี · 10 ปี · ซื้อสด'));
  assert.ok(text.includes('ผลวิเคราะห์: '));
  assert.ok(text.includes('รายจ่ายต่อเดือน: EV ฿'));
  assert.ok(text.includes('จุดคุ้มทุน: '));
  assert.ok(text.includes('ต่างกันสุทธิ 10 ปี: '));
  assert.ok(text.includes(`ลิงก์คำนวณ: ${url}`));
  assert.ok(!/\bNaN\b|\bundefined\b/.test(text));
  assert.ok(!text.includes('฿-'), 'no negative baht amount');
  assert.ok(!text.includes('−'), 'no U+2212 minus sign');
  assert.ok(!EMOJI.test(text), 'the LINE summary stays emoji-free');
});

test('the annual road tax lands in the comparison table and the assumptions', () => {
  const html = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  assert.ok(html.includes('ประกัน + บำรุง + ภาษีป้าย/ปี'));
  assert.ok(html.includes('ภาษีรถประจำปี (ป้ายภาษี)'));
  assert.match(html, /฿320<\/td>\s*<td class="[^"]*">฿1,200<\/td>/, 'Dolphin 320 vs Yaris Ativ 1,200');
  assert.ok(html.includes('ยาง EV เปลี่ยนทุก ~40,000–50,000 กม.'), 'honest EV tyre note missing');
  assert.ok(html.includes('EV 250–600 บาท'), 'EV tax bracket must be stated');
});

test('no page renders a negative saving string', () => {
  for (const [path, html] of pages) {
    assert.ok(!html.includes('−'), `${path} contains a minus sign (U+2212)`);
    assert.ok(!html.includes('&minus;'), `${path} contains an HTML minus entity`);
    assert.ok(!/ประหยัด[^<]{0,60}-\s*฿/.test(html), `${path} renders a negative saving`);
    assert.ok(!/฿-/.test(html), `${path} renders a negative baht amount`);
  }
});

test('ICE-wins cards use the warm ICE pill, never the EV pill', () => {
  const html = pages.get('compare/index.html');
  const cards = [...html.matchAll(/<a class="compare-card"[\s\S]*?<\/a>/g)].map((m) => m[0]);
  assert.equal(cards.length, EXPECTED_PAIRS);
  const iceCards = cards.filter((card) => card.includes('class="pill ice"'));
  assert.ok(iceCards.length > 0, 'at least one pair must honestly show the ICE winning');
  iceCards.forEach((card) => {
    assert.ok(!card.includes('class="pill ev"'), 'a losing EV pair must not carry the EV pill');
    assert.ok(card.includes('รถน้ำมันถูกกว่า') || card.includes('ไม่คุ้ม'));
  });
  cards
    .filter((card) => card.includes('class="pill ev"'))
    .forEach((card) => assert.ok(card.includes('EV ถูกกว่า') || card.includes('คุ้มทุน')));
});

/* ------------------------------------------------------------------ */
/* v2.5 EV usability                                                  */
/* ------------------------------------------------------------------ */

test('comparison pages show real-world range and 20-80% DC charge time', () => {
  const html = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  assert.ok(html.includes('ระยะทางใช้จริง (80% ทางหลวง)'));
  assert.ok(html.includes('ชาร์จ DC 20→80%'));
  assert.match(html, /<dd>25[0-9] กม\.<\/dd>/);
  assert.match(html, /<dd>\d{1,3} นาที<\/dd>/);
});

test('the Isuzu D-Max is modelled as a 4-door pickup with 5 seats', () => {
  const dmax = vehicleData.ices.find((v) => v.slug === 'isuzu-dmax');
  assert.equal(dmax.segment, 'กระบะ 4 ประตู');
  assert.equal(dmax.seats, 5);
  assert.ok(pages.get('compare/byd-atto-3-vs-isuzu-dmax/index.html').includes('กระบะ 4 ประตู'));
});

/* ------------------------------------------------------------------ */
/* monetization honesty                                               */
/* ------------------------------------------------------------------ */

test('no dead promo cards are rendered while affiliate URLs are empty', () => {
  const home = pages.get('index.html');
  assert.ok(!home.includes('href=""'), 'empty href must never be emitted');
  if (!monetization.adsenseClient) {
    assert.ok(!home.includes('adsbygoogle'), 'ad script must not render without a client id');
    assert.ok(!/<div class="ad-slot"/.test(home), 'ad slot must collapse when unconfigured');
  }
  if (allCtaUrlsEmpty) {
    for (const [path, html] of pages) {
      assert.equal((html.match(/class="cta-card/g) || []).length, 0, `${path} renders a dead CTA card`);
      assert.ok(!html.includes('cta-badge'), `${path} renders a dead promo badge`);
    }
    // The space is filled by clean internal tool links instead.
    assert.ok(home.includes(`class="tool-link" href="${withBase('/ev-charging-tou/')}"`));
    assert.ok(home.includes(`class="tool-link" href="${withBase('/solar-roi/')}"`));
    assert.ok(home.includes(`class="btn btn-ghost" href="${withBase('/compare/')}"`));
  }
});

/* ------------------------------------------------------------------ */
/* editorial design system                                            */
/* ------------------------------------------------------------------ */

test('the stylesheet implements the editorial palette and tabular numbers', () => {
  for (const token of ['#faf9f6', '#ffffff', '#e5e7eb', '#111827', '#4b5563', '#0f766e', '#b45309', '#be123c']) {
    assert.ok(css.includes(token), `palette token missing: ${token}`);
  }
  assert.ok(css.includes('ibm plex sans thai'), 'Thai editorial typeface missing');
  assert.ok(css.includes('plus jakarta sans'), 'numeric typeface missing');
  assert.ok(css.includes('font-variant-numeric: tabular-nums'), 'tabular numbers missing');
  assert.match(css, /font-variant-numeric: tabular-nums/);
  assert.ok(css.includes('@media print'), 'print stylesheet missing');
  assert.ok(css.includes('position: sticky'), 'sticky calculator panel missing');
  assert.ok(!css.includes('linear-gradient(135deg'), 'no glowing gradient buttons');
  assert.ok(css.includes('.hero-metrics'), 'hero metric strip styles missing');
  assert.ok(css.includes('.compare-summary-table'), 'side-by-side comparison table styles missing');
});

test('no page carries emoji in labels, headings, pills or buttons', () => {
  for (const [path, html] of pages) {
    assert.ok(!EMOJI.test(html), `${path} contains an emoji`);
  }
  assert.ok(!EMOJI.test(css), 'stylesheet contains an emoji');
  /* The PNG button confirms success with one tick (U+2713). The emoji class
     matches it, but it is a typographic check mark that never appears in page
     copy — the reader-facing rule above stays absolute. */
  assert.ok(!EMOJI.test(appJs.replace(/\u2713/g, '')), 'client script contains an emoji');
});

/* ------------------------------------------------------------------ */
/* integrity                                                          */
/* ------------------------------------------------------------------ */

test('no HTML file contains NaN or undefined', () => {
  for (const [path, html] of pages) {
    assert.ok(!/\bNaN\b/.test(html), `NaN found in ${path}`);
    assert.ok(!/\bundefined\b/.test(html), `undefined found in ${path}`);
  }
  assert.ok(!/\bNaN\b|\bundefined\b/.test(sitemap));
  assert.ok(!/\bNaN\b|\bundefined\b/.test(robots));
});

test('every internal link resolves to a generated file and respects the base path', () => {
  const missing = [];
  for (const [path, html] of pages) {
    const hrefs = [...html.matchAll(/href="(\/[^"#?]*)"/g)].map((m) => m[1]);
    for (const href of new Set(hrefs)) {
      if (BASE) {
        assert.ok(
          href === BASE || href.startsWith(`${BASE}/`),
          `${path} link escapes the base path: ${href}`,
        );
      }
      const local = BASE ? (href === BASE ? '/' : href.slice(BASE.length)) : href;
      const target = local.endsWith('/') ? join(DIST, local, 'index.html') : join(DIST, local);
      if (!existsSync(target)) missing.push(`${path} -> ${href}`);
    }
  }
  assert.deepEqual(missing, [], `broken internal links: ${missing.slice(0, 5).join(', ')}`);
});

test('each page has a single h1, a title and a description', () => {
  for (const [path, html] of pages) {
    const h1s = (html.match(/<h1[ >]/g) || []).length;
    assert.equal(h1s, 1, `${path} should have exactly one h1`);
    assert.match(html, /<title>[^<]{10,}<\/title>/, `${path} title too short`);
    assert.match(html, /<meta name="description" content="[^"]{60,}">/, `${path} description too short`);
  }
});

test('no page depends on external JavaScript or CSS packages', () => {
  const allowedScript = (src) =>
    src.startsWith(`${BASE}/assets/`) ||
    (Boolean(monetization.gaMeasurementId) && src.startsWith('https://www.googletagmanager.com/')) ||
    (Boolean(monetization.adsenseClient) &&
      src.startsWith('https://pagead2.googlesyndication.com/'));
  for (const [path, html] of pages) {
    const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    scripts.forEach((src) => {
      assert.ok(allowedScript(src), `unexpected external script in ${path}: ${src}`);
    });
    const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    styles.forEach((href) => {
      assert.ok(
        href.startsWith(`${BASE}/assets/`) || href.startsWith('https://fonts.googleapis.com/'),
        `unexpected stylesheet in ${path}: ${href}`,
      );
    });
  }
  assert.ok(!appJs.includes('import('), 'client scripts must stay static ESM imports');
});

/* ------------------------------------------------------------------ */
/* v4 Wave 1 — dataset expansion                                      */
/* ------------------------------------------------------------------ */

test('the expanded dataset keeps the existing schema and stays duplicate-free', () => {
  assert.equal(vehicleData.evs.length, EXPECTED_EVS);
  assert.equal(vehicleData.ices.length, EXPECTED_ICES);

  const slugs = [...vehicleData.evs, ...vehicleData.ices].map((vehicle) => vehicle.slug);
  const names = [...vehicleData.evs, ...vehicleData.ices].map((vehicle) => vehicle.name);
  assert.equal(new Set(slugs).size, slugs.length, 'vehicle slugs must be unique');
  assert.equal(new Set(names).size, names.length, 'vehicle names must be unique');

  const evKeys = [
    'slug',
    'brand',
    'model',
    'name',
    'segment',
    'price',
    'batteryKwh',
    'efficiencyKwhPer100km',
    'insuranceYear',
    'maintenanceYear',
    'roadTaxYear',
    'seats',
    'acChargingKw',
    'dcChargingKw',
    'popularity',
  ];
  for (const ev of vehicleData.evs) {
    for (const key of evKeys) {
      assert.ok(ev[key] !== undefined && ev[key] !== null, `${ev.slug} is missing ${key}`);
    }
    assert.match(ev.slug, /^[a-z0-9-]+$/, `bad slug: ${ev.slug}`);
    assert.ok(ev.price >= 400000 && ev.price <= 4000000, `${ev.slug} price out of Thai market range`);
    assert.ok(ev.batteryKwh >= 30 && ev.batteryKwh <= 120, `${ev.slug} battery kWh implausible`);
    assert.ok(
      ev.efficiencyKwhPer100km >= 10 && ev.efficiencyKwhPer100km <= 26,
      `${ev.slug} efficiency implausible`,
    );
    assert.ok(ev.dcChargingKw >= 40 && ev.dcChargingKw <= 300, `${ev.slug} DC power implausible`);
    assert.ok(ev.roadTaxYear >= 250 && ev.roadTaxYear <= 1000, `${ev.slug} EV road tax out of band`);
    assert.ok(ev.insuranceYear > 0 && ev.maintenanceYear > 0, `${ev.slug} running cost missing`);
  }

  const iceKeys = [
    'slug',
    'brand',
    'model',
    'name',
    'segment',
    'price',
    'kmPerL',
    'fuelType',
    'insuranceYear',
    'maintenanceYear',
    'roadTaxYear',
    'seats',
    'popularity',
  ];
  for (const ice of vehicleData.ices) {
    for (const key of iceKeys) {
      assert.ok(ice[key] !== undefined && ice[key] !== null, `${ice.slug} is missing ${key}`);
    }
    assert.match(ice.slug, /^[a-z0-9-]+$/, `bad slug: ${ice.slug}`);
    assert.ok(ice.price >= 400000 && ice.price <= 3000000, `${ice.slug} price out of Thai market range`);
    assert.ok(ice.kmPerL >= 10 && ice.kmPerL <= 30, `${ice.slug} km/L implausible`);
    assert.ok(
      Object.prototype.hasOwnProperty.call(FUEL_PRICES, ice.fuelType),
      `${ice.slug} uses an unknown fuel type: ${ice.fuelType}`,
    );
    assert.ok(ice.roadTaxYear >= 1000 && ice.roadTaxYear <= 5000, `${ice.slug} road tax out of band`);
  }

  /* v6.0 Phase 2: every car declares its own brand-tier resale pair. */
  for (const vehicle of [...vehicleData.evs, ...vehicleData.ices]) {
    assert.ok(
      Number.isFinite(vehicle.resale5Yr) && vehicle.resale5Yr > 0 && vehicle.resale5Yr <= 1,
      `${vehicle.slug} is missing a 5-year resale ratio`,
    );
    assert.ok(
      Number.isFinite(vehicle.resale10Yr) && vehicle.resale10Yr > 0 && vehicle.resale10Yr < vehicle.resale5Yr,
      `${vehicle.slug} must keep less value at year 10 than at year 5`,
    );
  }
});

test('the Wave 1 high-search models are present and render comparison pages', () => {
  const newEvs = [
    'geely-ex5',
    'deepal-s05',
    'jaecoo-j6',
    'aion-v',
    'zeekr-x',
    'chery-omoda-c5-ev',
    'wuling-cloud-ev',
    'mg-s5-ev',
  ];
  const newIces = [
    'toyota-yaris-cross-hev',
    'toyota-corolla-altis-hev',
    'mazda-cx-30',
    'honda-crv-ehev',
    'mitsubishi-triton',
  ];

  for (const slug of newEvs) {
    const ev = vehicleData.evs.find((vehicle) => vehicle.slug === slug);
    assert.ok(ev, `missing new EV: ${slug}`);
    assert.ok(ev.batteryKwh > 0 && ev.dcChargingKw > 0);
  }
  for (const slug of newIces) {
    const ice = vehicleData.ices.find((vehicle) => vehicle.slug === slug);
    assert.ok(ice, `missing new ICE/HEV: ${slug}`);
    assert.ok(ice.kmPerL > 0);
  }

  // BYD Sealion 7 was already in v3 — the expansion must not duplicate it.
  assert.equal(vehicleData.evs.filter((vehicle) => vehicle.slug === 'byd-sealion-7').length, 1);
  assert.equal(vehicleData.evs.filter((vehicle) => vehicle.slug === 'byd-atto-3').length, 1);

  assert.ok(pages.has('compare/geely-ex5-vs-toyota-yaris-cross-hev/index.html'));
  assert.ok(pages.has('compare/zeekr-x-vs-honda-crv-ehev/index.html'));
  assert.ok(pages.has('compare/mg-s5-ev-vs-mitsubishi-triton/index.html'));
});

/* ------------------------------------------------------------------ */
/* v4 Wave 1 — /guides/ hub and four Thai guides                      */
/* ------------------------------------------------------------------ */

const GUIDE_URLS = [['guides/index.html', '/guides/']].concat(
  GUIDE_SLUGS.map((slug) => [`guides/${slug}/index.html`, `/guides/${slug}/`]),
);

test('the guides hub and five Thai guides ship unique SEO metadata', () => {
  assert.equal(GUIDE_URLS.length, 6);
  const titles = new Set();
  const descriptions = new Set();

  for (const [path, url] of GUIDE_URLS) {
    const html = pages.get(path);
    assert.ok(html, `missing ${path}`);
    assert.match(html, /<html lang="th">/);

    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title && title.length > 20, `weak title in ${path}`);
    assert.ok(title.includes('EVSolarThai'), `title must name the site: ${path}`);
    titles.add(title);

    const desc = html.match(/<meta name="description" content="([^"]+)">/)?.[1];
    assert.ok(desc && desc.length >= 80, `weak description in ${path}`);
    assert.ok(desc.length <= 166, `description too long in ${path} (${desc.length})`);
    descriptions.add(desc);

    assert.ok(html.includes(`<link rel="canonical" href="${SITE}${url}">`), `bad canonical in ${path}`);
    assert.ok(html.includes(`<meta property="og:url" content="${SITE}${url}">`), `bad og:url in ${path}`);
    assert.ok(html.includes('<meta property="og:title"'));
    assert.ok(html.includes('<meta property="og:description"'));
    assert.ok(html.includes('og:locale" content="th_TH"'));
    assert.ok(html.includes('og:image"'), `missing og:image in ${path}`);
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1, `${path} needs exactly one h1`);
    assert.ok(!html.includes('href="//'), `${path} has a protocol-relative link`);
  }

  assert.equal(titles.size, GUIDE_URLS.length, 'guide titles must be unique');
  assert.equal(descriptions.size, GUIDE_URLS.length, 'guide descriptions must be unique');
});

test('every guide carries Article + FAQPage + BreadcrumbList JSON-LD', () => {
  for (const slug of GUIDE_SLUGS) {
    const html = pages.get(`guides/${slug}/index.html`);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (match) => JSON.parse(match[1]),
    );

    const article = blocks.find((block) => block['@type'] === 'Article');
    assert.ok(article, `${slug} is missing Article JSON-LD`);
    assert.ok(article.headline.length > 20, `${slug} headline too short`);
    assert.equal(article.inLanguage, 'th');
    assert.match(article.datePublished, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(article.dateModified, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(article.author['@type'], 'Organization');
    assert.equal(article.publisher.name, 'EVSolarThai');
    assert.equal(article.mainEntityOfPage['@id'], `${SITE}/guides/${slug}/`);

    const faq = blocks.find((block) => block['@type'] === 'FAQPage');
    assert.ok(faq, `${slug} is missing FAQPage JSON-LD`);
    assert.ok(faq.mainEntity.length >= 5, `${slug} needs at least five FAQs`);
    faq.mainEntity.forEach((item) => {
      assert.equal(item['@type'], 'Question');
      assert.ok(item.name.length > 8);
      assert.equal(item.acceptedAnswer['@type'], 'Answer');
      assert.ok(item.acceptedAnswer.text.length > 20);
    });

    const crumb = blocks.find((block) => block['@type'] === 'BreadcrumbList');
    assert.ok(crumb, `${slug} is missing BreadcrumbList JSON-LD`);
    assert.equal(crumb.itemListElement.length, 3);
    assert.equal(crumb.itemListElement[2].item, `${SITE}/guides/${slug}/`);
  }
});

test('guide pages link to the calculators and comparison pages behind the base path', () => {
  const expectations = {
    'tou-meter-guide': [
      '/ev-charging-tou/',
      '/compare/geely-ex5-vs-toyota-yaris-cross-hev/',
      '/guides/dc-charging-networks-thailand/',
    ],
    'dc-charging-networks-thailand': ['/ev-charging-tou/', '/compare/', '/guides/tou-meter-guide/'],
    'solar-roof-ev-sizing': [
      '/solar-roi/',
      '/compare/byd-atto-3-vs-toyota-corolla-cross-hev/',
      '/guides/tou-meter-guide/',
    ],
    'used-ev-buying-guide': [
      '/compare/',
      '/compare/mg4-electric-vs-honda-city-ehev/',
      '/guides/dc-charging-networks-thailand/',
    ],
    'ev-insurance-guide': [
      '/',
      '/used-ev/',
      '/compare/',
      '/guides/used-ev-buying-guide/',
    ],
  };

  for (const [slug, links] of Object.entries(expectations)) {
    const html = pages.get(`guides/${slug}/index.html`);
    for (const href of links) {
      assert.ok(html.includes(`href="${withBase(href)}"`), `${slug} is missing a link to ${href}`);
    }
    assert.ok(html.includes('class="tool-link"') || html.includes('class="cta-card"'), `${slug} has no CTA slot`);
  }
});

test('the main navigation and the home page link to /guides/', () => {
  const guidesHref = `href="${withBase('/guides/')}"`;
  assert.ok(pages.get('index.html').includes(guidesHref), 'home must link to /guides/');
  assert.ok(pages.get('index.html').includes('คู่มือที่ควรอ่านก่อนตัดสินใจ'), 'home needs a guides section');
  assert.ok(pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html').includes(guidesHref));
  assert.ok(pages.get('guides/tou-meter-guide/index.html').includes(guidesHref));
  assert.ok(
    pages.get('index.html').includes(`<a href="${withBase('/guides/')}">คู่มือ</a>`),
    'the header nav must carry the guides link',
  );
  const cards = [...pages.get('guides/index.html').matchAll(/class="guide-card" href="([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(cards, GUIDE_SLUGS.map((slug) => withBase(`/guides/${slug}/`)));
});

test('sitemap lists the guides hub and all five guide URLs', () => {
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  for (const [, url] of GUIDE_URLS) {
    assert.ok(locs.includes(`${SITE}${url}`), `sitemap is missing ${url}`);
  }
  assert.equal(locs.filter((loc) => loc.startsWith(`${SITE}/guides/`)).length, 6);
  assert.ok(sitemap.includes(`<loc>${SITE}/guides/</loc>`), `sitemap must include ${SITE}/guides/`);
});

/* ------------------------------------------------------------------ */
/* v4 Wave 1 — GSC / GA4 hooks                                        */
/* ------------------------------------------------------------------ */

const UI_CTX = {
  EVS: vehicleData.evs,
  ICES: vehicleData.ices,
  SITE_BASE: SITE,
  BASE_PATH: BASE,
  SITE_NAME: 'EVSolarThai',
  ADSENSE: '',
  META: vehicleData.meta,
  YEAR: 2026,
  monetization,
};

test('google-site-verification and GA4 tags render only when configured', () => {
  assert.equal(typeof monetization.googleSiteVerification, 'string', 'verification token must be a string');
  assert.equal(typeof monetization.gaMeasurementId, 'string', 'GA id must be a string');

  const layoutFor = (extra) =>
    createUi({ ...UI_CTX, googleSiteVerification: '', gaMeasurementId: '', ...extra }).layout({
      title: 'ทดสอบ meta verification',
      description: 'หน้าทดสอบการเรนเดอร์ meta tag และสคริปต์ analytics',
      path: '/',
      page: 'tco',
      body: '<p>ทดสอบ</p>',
    });

  const bare = layoutFor({});
  assert.ok(!bare.includes('google-site-verification'), 'no verification tag without a token');
  assert.ok(!bare.includes('googletagmanager'), 'no GA snippet without a measurement id');

  const verified = layoutFor({ googleSiteVerification: 'abc123XYZ789' });
  assert.ok(
    verified.includes('<meta name="google-site-verification" content="abc123XYZ789">'),
    'verification token must render verbatim',
  );
  assert.ok(!verified.includes('googletagmanager'), 'verification alone must not load GA');

  const analytics = layoutFor({ gaMeasurementId: 'G-TEST12345' });
  assert.ok(
    analytics.includes('https://www.googletagmanager.com/gtag/js?id=G-TEST12345'),
    'GA4 loader must carry the measurement id',
  );
  assert.ok(analytics.includes("gtag('config','G-TEST12345')"), 'GA4 config call missing');
  assert.ok(!analytics.includes('google-site-verification'), 'GA alone must not add verification');

  const both = layoutFor({ googleSiteVerification: 'abc123XYZ789', gaMeasurementId: 'G-TEST12345' });
  assert.ok(both.includes('google-site-verification') && both.includes('googletagmanager'));

  for (const [path, html] of pages) {
    if (monetization.googleSiteVerification) { assert.ok(html.includes(`<meta name="google-site-verification" content="${monetization.googleSiteVerification}">`), `${path} missing configured verification tag`); } else { assert.ok(!html.includes('google-site-verification'), `${path} renders an unconfigured verification tag`); }
    if (monetization.gaMeasurementId) {
      assert.ok(html.includes(`https://www.googletagmanager.com/gtag/js?id=${monetization.gaMeasurementId}`), `${path} missing configured GA4 loader`);
    } else {
      assert.ok(!html.includes('googletagmanager'), `${path} loads GA without a measurement id`);
    }
  }
});

test('AdSense loads only when a publisher id is configured', () => {
  assert.equal(monetization.adsenseClient, '', 'publisher id must stay empty in the repo');

  const bareUi = createUi(UI_CTX);
  assert.equal(bareUi.adSlot(), '', 'the slot collapses while unconfigured');
  const bareLayout = bareUi.layout({
    title: 'ทดสอบ AdSense',
    description: 'หน้าทดสอบการเรนเดอร์สคริปต์โฆษณาเมื่อยังไม่ตั้งค่า publisher id',
    path: '/',
    page: 'tco',
    body: '<p>ทดสอบ</p>',
  });
  assert.ok(!bareLayout.includes('pagead2.googlesyndication.com'));

  const placeholderUi = createUi({ ...UI_CTX, ADSENSE: 'ca-pub-1111111111111111' });
  const placeholder = placeholderUi.adSlot();
  assert.ok(placeholder.includes('data-ad-client="ca-pub-1111111111111111"'));
  assert.ok(!placeholder.includes('adsbygoogle'), 'a placeholder must not fake a real ad unit');

  const withSlotUi = createUi({
    ...UI_CTX,
    ADSENSE: 'ca-pub-1111111111111111',
    monetization: {
      ...monetization,
      adsenseSlots: { ...monetization.adsenseSlots, inArticle: '9876543210' },
    },
  });
  const unit = withSlotUi.adSlot();
  assert.ok(unit.includes('<ins class="adsbygoogle"'), 'a configured slot id must render an ad unit');
  assert.ok(unit.includes('data-ad-slot="9876543210"'));

  const adsLayout = withSlotUi.layout({
    title: 'ทดสอบ AdSense',
    description: 'หน้าทดสอบการเรนเดอร์สคริปต์โฆษณาเมื่อตั้งค่า publisher id แล้ว',
    path: '/',
    page: 'tco',
    body: '<p>ทดสอบ</p>',
  });
  assert.ok(
    adsLayout.includes(
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1111111111111111',
    ),
    'the AdSense loader must carry the publisher id',
  );

  for (const [path, html] of pages) {
    assert.ok(!html.includes('adsbygoogle'), `${path} renders an ad unit without a publisher id`);
    assert.ok(!html.includes('pagead2.googlesyndication.com'), `${path} loads AdSense unconfigured`);
  }
});

/* ------------------------------------------------------------------ */
/* v4 Wave 2 — interactive DC charging network comparator             */
/* ------------------------------------------------------------------ */

const DC_NAMES = [
  'PTT EV Station PluZ',
  'PEA VOLTA',
  'Elexa',
  'ReverSharger',
  'Tesla Supercharger',
  'EA Anywhere',
];

test('/dc-charge/ ships an interactive ranked DC comparator', () => {
  const html = pages.get('dc-charge/index.html');
  assert.ok(html, 'missing /dc-charge/');

  for (const hook of [
    'id="dc-ev"',
    'id="dc-battery"',
    'id="dc-kw"',
    'id="dc-start"',
    'id="dc-target"',
    'data-dc-period',
    'id="dc-verdict"',
    'id="dc-kpis"',
    'id="dc-table"',
    'data-share',
    'data-print',
  ]) {
    assert.ok(html.includes(hook), `dc-charge missing ${hook}`);
  }
  assert.match(html, /name="dc-period" value="peak" checked/, 'peak must be the default');
  assert.match(html, /name="dc-period" value="offpeak"/);
  assert.ok(html.includes('Peak') && html.includes('Off-Peak'));
  assert.ok(html.includes('8%'), 'the ~8% charging loss must be stated');
  assert.ok(html.includes('ตรวจในแอป'), 'tariffs must be flagged as approximate');

  for (const name of DC_NAMES) {
    assert.ok(html.includes(name), `dc-charge is missing the network ${name}`);
  }

  const table = html.slice(html.indexOf('id="dc-table"'));
  const rows = [
    ...table.matchAll(/<tr( class="highlight")?>\s*<th scope="row" class="row-label">(\d+)\. ([^<]+)/g),
  ];
  assert.equal(rows.length, DC_NAMES.length, 'one ranked row per network');
  assert.deepEqual(
    rows.map((row) => Number(row[2])),
    [1, 2, 3, 4, 5, 6],
    'the table must be ranked from cheapest to most expensive',
  );
  assert.ok(rows[0][1], 'the cheapest row must carry the highlight class');
  assert.equal(rows[5][3].trim(), 'Tesla Supercharger', 'the priciest network sits last at peak');
  assert.ok(html.includes('คุ้มสุดช่วงนี้'), 'the winner highlight must be visible');
  assert.ok(html.includes('บาท/หน่วย') && html.includes('ต่อครั้ง'));
  assert.ok(html.includes('กม.'), 'cost per km must be shown');
});

test('/dc-charge/ carries WebApplication + FAQPage JSON-LD and cross-links', () => {
  const html = pages.get('dc-charge/index.html');
  const blocks = [
    ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
  ].map((match) => JSON.parse(match[1]));

  const app = blocks.find((block) => block['@type'] === 'WebApplication');
  assert.ok(app, 'missing WebApplication JSON-LD');
  assert.equal(app.url, `${SITE}/dc-charge/`);
  assert.equal(app.inLanguage, 'th');
  assert.equal(app.offers.price, '0');

  const faq = blocks.find((block) => block['@type'] === 'FAQPage');
  assert.ok(faq, 'missing FAQPage JSON-LD');
  assert.ok(faq.mainEntity.length >= 5, 'at least five FAQs');
  faq.mainEntity.forEach((item) => {
    assert.equal(item['@type'], 'Question');
    assert.equal(item.acceptedAnswer['@type'], 'Answer');
    assert.ok(item.acceptedAnswer.text.length > 30);
  });

  assert.ok(html.includes(`<link rel="canonical" href="${SITE}/dc-charge/">`));
  assert.ok(html.includes(`<meta property="og:url" content="${SITE}/dc-charge/">`));
  assert.ok(html.includes(`href="${withBase('/guides/dc-charging-networks-thailand/')}"`));
  assert.ok(html.includes(`href="${withBase('/')}"`), 'must link back to the TCO calculator');
});

/* ------------------------------------------------------------------ */
/* v4 Wave 2 — used EV & battery SoH calculator                       */
/* ------------------------------------------------------------------ */

test('/used-ev/ ships the SoH calculator with a three-way five-year comparison', () => {
  const html = pages.get('used-ev/index.html');
  assert.ok(html, 'missing /used-ev/');

  for (const hook of [
    'id="used-ev"',
    'id="used-price"',
    'id="used-soh"',
    'id="used-age"',
    'id="used-warranty"',
    'id="used-km"',
    'data-used-lifestyle',
    'id="used-ice"',
    'id="used-verdict"',
    'id="used-kpis"',
    'id="used-table"',
    'data-share',
  ]) {
    assert.ok(html.includes(hook), `used-ev missing ${hook}`);
  }
  assert.match(html, /name="used-lifestyle" value="house-tou" checked/);
  assert.match(html, /name="used-lifestyle" value="house-normal"/);
  assert.match(html, /name="used-lifestyle" value="condo"/);
  assert.ok(html.includes('68% ของราคาป้ายแดง'), 'the asking-price default must be explained');
  assert.ok(html.includes('SoH'));

  const verdict = html.slice(html.indexOf('id="used-verdict"'), html.indexOf('id="used-kpis"'));
  assert.match(
    verdict,
    /class="verdict-pill (ev|ice)">(มือสองคุ้มกว่า|ป้ายแดงคุ้มกว่า|ระวังความเสี่ยงแบต)</,
    'the verdict must be one of the three honest labels',
  );
  assert.equal(
    (verdict.match(/<li>/g) || []).length,
    3,
    'the verdict must state exactly three input-derived reasons',
  );
  const benchmarkName = vehicleData.ices.find((vehicle) => vehicle.slug === 'toyota-yaris-cross-hev')?.name || '';
  assert.ok(benchmarkName.length > 0);
  assert.ok(
    verdict.includes(benchmarkName),
    'the verdict must name the ICE/HEV benchmark it compares against',
  );

  const tableStart = html.indexOf('id="used-table"');
  const table = html.slice(tableStart, tableStart + 9000);
  assert.ok(table.includes('EV มือสอง') && table.includes('EV ป้ายแดง'));
  assert.ok(table.includes('ต้นทุนสุทธิ 5 ปี'));
  assert.ok(table.includes('ค่าเสื่อม 5 ปี'));
  assert.ok(table.includes('เผื่อความเสี่ยงแบต'));
  assert.ok(html.includes(`href="${withBase('/guides/used-ev-buying-guide/')}"`), 'checklist link missing');
});

test('/used-ev/ carries WebApplication + FAQPage JSON-LD and collapses CTA slots', () => {
  const html = pages.get('used-ev/index.html');
  const blocks = [
    ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
  ].map((match) => JSON.parse(match[1]));

  const app = blocks.find((block) => block['@type'] === 'WebApplication');
  assert.ok(app, 'missing WebApplication JSON-LD');
  assert.equal(app.url, `${SITE}/used-ev/`);
  assert.equal(app.inLanguage, 'th');

  const faq = blocks.find((block) => block['@type'] === 'FAQPage');
  assert.ok(faq, 'missing FAQPage JSON-LD');
  assert.ok(faq.mainEntity.length >= 5);

  assert.ok(html.includes(`<link rel="canonical" href="${SITE}/used-ev/">`));
  assert.ok(html.includes('class="tool-link"'), 'the unconfigured CTA area must fall back to tool links');
  if (allCtaUrlsEmpty) {
    assert.equal((html.match(/class="cta-card/g) || []).length, 0);
  }
});

/* ------------------------------------------------------------------ */
/* v4 Wave 2 — navigation, homepage and sitemap integration            */
/* ------------------------------------------------------------------ */

test('the header nav, home page, footer and sitemap expose both new tools', () => {
  const navLink = (href, label) => new RegExp(`<a href="${href}"[^>]*>${label}</a>`);
  const dcNav = navLink(withBase('/dc-charge/'), 'ตู้ DC');
  const usedNav = navLink(withBase('/used-ev/'), 'EV มือสอง');

  for (const path of [
    'index.html',
    'dc-charge/index.html',
    'used-ev/index.html',
    'ev-charging-tou/index.html',
    'guides/index.html',
    'compare/index.html',
  ]) {
    const html = pages.get(path);
    assert.ok(dcNav.test(html), `${path} nav missing /dc-charge/`);
    assert.ok(usedNav.test(html), `${path} nav missing /used-ev/`);
  }

  const home = pages.get('index.html');
  assert.ok(home.includes('เครื่องคำนวณอื่นที่ใช้คู่กัน'), 'home needs the other-calculators section');
  assert.ok(home.includes(`class="tool-link" href="${withBase('/dc-charge/')}"`));
  assert.ok(home.includes(`class="tool-link" href="${withBase('/used-ev/')}"`));
  if (allCtaUrlsEmpty) {
    assert.ok(home.includes(`href="${withBase('/guides/used-ev-buying-guide/')}"`));
  }

  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.ok(locs.includes(`${SITE}/dc-charge/`), 'sitemap missing /dc-charge/');
  assert.ok(locs.includes(`${SITE}/used-ev/`), 'sitemap missing /used-ev/');
  assert.ok(sitemap.includes(`<loc>${SITE}/dc-charge/</loc>`), `sitemap must include ${SITE}/dc-charge/`);
  assert.ok(sitemap.includes(`<loc>${SITE}/used-ev/</loc>`), `sitemap must include ${SITE}/used-ev/`);
});

test('the two relevant guides link into the new calculators', () => {
  assert.ok(
    pages.get('guides/dc-charging-networks-thailand/index.html').includes(`href="${withBase('/dc-charge/')}"`),
    'the DC guide must link to the comparator',
  );
  assert.ok(
    pages.get('guides/used-ev-buying-guide/index.html').includes(`href="${withBase('/used-ev/')}"`),
    'the used-EV guide must link to the SoH calculator',
  );
});

test('the mobile header stacks the nav into a full-width wrapping row', () => {
  const navBlocks = css.match(/\.nav\s*\{[^}]*\}/g) || [];
  assert.ok(navBlocks.some((block) => block.includes('overflow-x: auto')), 'desktop nav must still scroll');
  assert.ok(navBlocks.some((block) => block.includes('min-width: 0')), 'nav must be allowed to shrink');

  const start = css.indexOf('@media (max-width: 768px)');
  assert.ok(start > -1, 'small-screen header tuning missing');
  const next = css.indexOf('/* ---------- desktop density', start);
  const block = css.slice(start, next > start ? next : start + 900);
  assert.ok(block.includes('flex-direction: column'), 'the header must stack on mobile');
  assert.ok(block.includes('align-items: stretch'), 'the stacked header must span the row');
  assert.ok(block.includes('flex-wrap: wrap'), 'the mobile nav must wrap instead of clipping');
  assert.ok(block.includes('width: 100%'), 'the mobile nav row must be full width');
  assert.ok(block.includes('overflow: visible'), 'the active underline must not be clipped');
});

test('the client script wires both new calculators into the shared engine', () => {
  assert.ok(appJs.includes('calculateDcNetworks'), 'app.js must import the DC calculator');
  assert.ok(appJs.includes('calculateUsedEvTco'), 'app.js must import the used-EV calculator');
  assert.ok(appJs.includes('initDcCharge') && appJs.includes('initUsedEv'));
  assert.ok(appJs.includes("page === 'dc-charge'"));
  assert.ok(appJs.includes("page === 'used-ev'"));
  assert.ok(!appJs.includes('import('), 'client scripts must stay static ESM imports');
});

/* ------------------------------------------------------------------ */
/* Milestone 4D — UI/UX audit fixes                                   */
/* ------------------------------------------------------------------ */

test('every guide table sits inside .table-wrap', () => {
  const guidePages = [...pages.entries()].filter(([path]) => path.startsWith('guides/'));
  assert.ok(guidePages.length >= 5, 'the guides hub plus four guides must exist');
  for (const [path, html] of guidePages) {
    const tables = (html.match(/<table\b/g) || []).length;
    const wraps = (html.match(/<div class="table-wrap">/g) || []).length;
    assert.equal(wraps, tables, `${path}: every <table> must be wrapped in .table-wrap`);
  }
});

test('the guide grid, the article and .table-wrap can shrink below 375 px', () => {
  const layoutBlock = css.match(/\.guide-layout\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(layoutBlock.includes('minmax(0, 1fr)'), 'the guide column must not be content-sized');
  assert.ok(css.includes('.guide-layout > *'), 'grid children need an explicit min-width: 0');
  assert.match(css, /\.guide-layout > \*\s*\{[^}]*min-width: 0/);

  const articleBlock = css.match(/\.guide-article\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(articleBlock.includes('min-width: 0'), 'the article must be allowed to shrink');

  const wrapBlock = css.match(/\.table-wrap\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(wrapBlock.includes('overflow-x: auto'), 'tables scroll inside their wrapper');
  assert.ok(wrapBlock.includes('max-width: 100%'), 'the wrapper never exceeds its column');
  assert.ok(wrapBlock.includes('min-width: 0'), 'the wrapper never forces its column wider');
});

test('every select paints exactly one chevron and no native arrow', () => {
  const chevronRules = (css.match(/select[^{}]*\{[^}]*\}/g) || []).filter((rule) =>
    rule.includes('background-image'),
  );
  assert.equal(chevronRules.length, 1, 'exactly one rule may own the select chevron');
  const block = chevronRules[0];
  assert.ok(block.includes('-webkit-appearance: none'), 'Safari needs -webkit-appearance');
  assert.ok(block.includes('-moz-appearance: none'), 'Firefox needs -moz-appearance');
  assert.ok(block.includes('appearance: none'), 'the standard property is required too');
  assert.ok(block.includes('background-repeat: no-repeat'), 'one chevron, never tiled');
  assert.ok(block.includes('background-size: 18px'), 'one chevron, fixed size');
  assert.ok(!/background\s*:/.test(block), 'a background shorthand here would wipe the chevron');

  /* A lone `appearance: none` loses to the UA sheet on some Chromium builds, so
     the reset must be forced and the select must own its white background. */
  assert.match(block, /-webkit-appearance: none !important/, '-webkit-appearance needs !important');
  assert.match(block, /-moz-appearance: none !important/, '-moz-appearance needs !important');
  assert.match(block, /(^|[\s;{])appearance: none !important/, 'appearance: none needs !important');
  assert.match(block, /background-color:\s*#fff/, 'the select must paint its own white background');

  /* The shared field rule must set the colour with the longhand, or it clears
     the chevron declared above and Chromium paints its own triangle. */
  const shared = css.match(/select,\s*input\[type="number"\][^{}]*\{[^}]*\}/);
  assert.ok(shared, 'the shared field rule must exist');
  assert.ok(shared[0].includes('background-color: #fff'), 'use background-color, not background');
  assert.ok(!/background\s*:\s*#fff/.test(shared[0]), 'no background shorthand on selects');
  assert.ok(shared[0].includes('-webkit-appearance: none'));

  /* Chromium 135+ customizable <select> paints its own picker icon beside our
     SVG chevron — that was the solid black triangle left of the gray one. */
  const picker = css.match(/select::picker-icon\s*\{[^}]*\}/);
  assert.ok(picker, 'modern Chromium picker icon must be neutralised');
  assert.match(picker[0], /display:\s*none !important/);
  assert.match(picker[0], /content:\s*none/);
  assert.match(css, /select::-webkit-details-marker\s*\{[^}]*display:\s*none !important/);

  /* Legacy Edge/IE keep a native arrow even with appearance: none. */
  assert.match(css, /select::-ms-expand\s*\{[^}]*display:\s*none !important/);
});

test('Tab 2 "สมมติฐานที่ใช้" quotes the live result, never a frozen 42% / 2.49%', () => {
  const html = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  const yearly = html.slice(html.indexOf('id="tco-panel-yearly"'), html.indexOf('id="tco-panel-trips"'));
  assert.ok(yearly.includes('id="tco-assumptions"'), 'the assumptions card needs a live-render hook');
  assert.ok(
    yearly.includes('มูลค่าขายต่อปีที่ 5: <strong>BYD Dolphin 46% · Toyota Yaris Ativ 60%</strong>'),
    'the pre-rendered card must quote the two cars brand tiers',
  );
  for (const frozen of ['ดอกเบี้ย flat rate: EV', 'EV 42% · น้ำมัน 55%']) {
    assert.ok(!html.includes(frozen), `a hard-coded "${frozen}" line must be gone`);
  }

  const dolphin = vehicleData.evs.find((v) => v.slug === 'byd-dolphin');
  const atto = vehicleData.evs.find((v) => v.slug === 'byd-atto-3');
  const yaris = vehicleData.ices.find((v) => v.slug === 'toyota-yaris-ativ');
  const sealion = vehicleData.ices.find((v) => v.slug === 'byd-sealion-6-dmi');

  /* 0% EV campaign + the real ICE rate. */
  const zero = assumptionsInner(
    calcEvVsIce({ ev: dolphin, ice: yaris, paymentMode: 'loan', evInterestRate: 0 }),
  );
  assert.ok(zero.includes('ดอกเบี้ย flat rate ที่ใช้: <strong>EV 0.00% · น้ำมัน 2.79%'), zero);
  assert.ok(!zero.includes('2.49'), 'a 0% campaign must not print the 2.49% default');
  assert.ok(zero.includes('เงินดาวน์'), 'the down payment belongs on the same line');

  /* Cash mode quotes the standards it would use, and says it charges no interest. */
  const cash = assumptionsInner(calcEvVsIce({ ev: dolphin, ice: yaris }));
  assert.ok(cash.includes('โหมดซื้อสด: ไม่คิดดอกเบี้ย'), cash);
  assert.ok(cash.includes('ค่ามาตรฐานคือ EV 2.49% · น้ำมัน 2.79%'), cash);

  /* Brand tiers travel with the pair; a typed override replaces them. */
  const brand = assumptionsInner(calcEvVsIce({ ev: atto, ice: sealion, years: 5 }));
  assert.ok(brand.includes('BYD Atto 3 46% · BYD Sealion 6 DM-i 50%'), brand);
  const typed = assumptionsInner(calcEvVsIce({ ev: atto, ice: sealion, years: 5, evResalePctAt5Yr: 33 }));
  assert.ok(typed.includes('BYD Atto 3 33%'), typed);

  /* Electricity: the condo AC meter and a typed 6.50 both move the line. */
  const condo = assumptionsInner(calcEvVsIce({ ev: dolphin, ice: yaris, lifestyle: 'condo-ac' }));
  assert.ok(condo.includes('฿5.50/หน่วย'), condo);
  const typedRate = assumptionsInner(
    calcEvVsIce({ ev: dolphin, ice: yaris, lifestyle: 'condo-ac', electricityRate: 6.5 }),
  );
  assert.ok(typedRate.includes('฿6.50/หน่วย'), typedRate);
  assert.ok(typedRate.includes('กรอกเองในใบเสนอราคา'), typedRate);

  /* Showroom promos are named with the money they remove. */
  const promos = assumptionsInner(
    calcEvVsIce({ ev: dolphin, ice: yaris, freeEvIns1: true, freeWallbox: true }),
  );
  assert.ok(promos.includes('ฟรีประกันชั้น 1 ปีแรก'), promos);
  assert.ok(promos.includes('ฟรี Wallbox + ติดตั้ง'), promos);
  assert.ok(promos.includes('ค่า wallbox + มิเตอร์ TOU 0 บาท'), promos);
  assert.ok(
    assumptionsInner(calcEvVsIce({ ev: dolphin, ice: yaris })).includes('ยังไม่เปิดโปรจากโชว์รูม'),
    'promos off must say so',
  );

  /* Resale switched off is stated instead of quoting a percentage. */
  const noResale = assumptionsInner(calcEvVsIce({ ev: dolphin, ice: yaris, includeResale: false }));
  assert.ok(noResale.includes('ยังไม่หักมูลค่าขายต่อ'), noResale);

  /* app.js re-renders the same builder on every input. */
  assert.ok(appJs.includes("const assumptions = $('#tco-assumptions');"), 'app.js must find the hook');
  assert.ok(appJs.includes('assumptions.innerHTML = assumptionsInner(result);'), 'app.js must re-render it');
});

test('the year axis prints "10 ปี" on one line above a pill break-even callout', () => {
  /* One <text> per tick, unit included — the stacked 10 / ปี pair is gone. */
  assert.ok(!appJs.includes('<tspan'), 'year labels must never be split into tspans');
  assert.ok(appJs.includes('const unitLabel = (year) => `${year} ปี`;'), 'unit rides the same text node');
  assert.ok(appJs.includes('const labelY = H - pad.b + 20;'), 'every tick shares one baseline');
  assert.match(appJs, /y="\$\{labelY\}"/, 'ticks must use that baseline');
  assert.ok(!appJs.includes('pad.b + 32'), 'the separate bottom-right ปี label must be gone');
  assert.ok(!appJs.includes('text-anchor="end">ปี</text>'), 'no second unit label');

  /* Ample bottom padding in both viewBoxes. */
  assert.ok(appJs.includes('{ l: 54, r: 44, t: 22, b: 46 }'), 'compact bottom padding');
  assert.ok(appJs.includes('{ l: 76, r: 50, t: 26, b: 48 }'), 'desktop bottom padding');

  /* Geometry: the tallest glyph box stays clear of the viewBox bottom edge for
     the desktop chart (336), the Tab 1 mini chart (230) and the 375 px chart. */
  for (const chart of [
    { name: 'desktop #tco-chart', h: 336, padB: 48, font: 11 },
    { name: '#tco-chart-mini', h: 230, padB: 48, font: 11 },
    { name: 'mobile #tco-chart', h: 250, padB: 46, font: 13 },
  ]) {
    const baseline = chart.h - chart.padB + 20;
    const descent = chart.font * 0.24;
    assert.ok(
      baseline + descent <= chart.h - 8,
      `${chart.name}: "10 ปี" baseline ${baseline} + descent ${descent} would touch the bottom edge`,
    );
  }

  /* The last tick is anchored `end`, so the label grows leftwards from the plot
     edge and can never clip on the right. */
  assert.match(appJs, /anchor = index === 0 \? 'start' : index === yearTicks\.length - 1 \? 'end' : 'middle'/);

  /* Break-even badge sits in a rounded rect pill, clamped inside the plot box. */
  assert.ok(appJs.includes('<g class="marker-callout">'), 'the callout must be a group');
  assert.ok(appJs.includes('class="marker-pill"'), 'the pill rect is missing');
  assert.ok(appJs.includes('const pillW = Math.min(pw,'), 'the pill may never be wider than the plot');
  assert.ok(
    appJs.includes('Math.min(Math.max(mx - pillW / 2, minX), Math.max(minX, maxX))'),
    'horizontal clamp missing',
  );
  assert.ok(
    appJs.includes('pillY = Math.min(Math.max(pillY, minY), Math.max(minY, maxY));'),
    'vertical clamp missing',
  );
  assert.ok(appJs.includes('if (pillY < minY) pillY = my + 11;'), 'a top-edge crossing must flip the pill');
  assert.match(css, /\.marker-pill\s*\{[^}]*fill:\s*#fff/, 'the pill needs a white fill');
  assert.match(css, /\.marker-pill\s*\{[^}]*stroke:\s*#d1d5db/, 'the pill needs a thin border');
});

test('the phone verdict bar re-measures on every scroll frame and its button jumps to the verdict', () => {
  /* Geometry is authoritative on both / and /compare/<slug>/: the rAF scroll
     listener is registered unconditionally, before (and not instead of) the
     IntersectionObserver, so the bar hides whenever the verdict is on screen. */
  assert.ok(appJs.includes('const queueMeasure = () => {'), 'a shared rAF re-measure is required');
  assert.ok(appJs.includes("window.addEventListener('scroll', queueMeasure, { passive: true })"));
  assert.ok(appJs.includes("window.addEventListener('resize', queueMeasure, { passive: true })"));
  assert.ok(
    appJs.indexOf("window.addEventListener('scroll', queueMeasure") <
      appJs.indexOf('new window.IntersectionObserver'),
    'the scroll re-measure must not live in the else branch of the observer',
  );
  assert.ok(appJs.includes('window.requestAnimationFrame'), 'measuring must ride rAF');

  /* The jump button switches to Tab 1, waits for layout, then scrolls with the
     sticky header compensated — and keeps scrollIntoView as a fallback. */
  assert.ok(appJs.includes('const jumpToVerdict = () => {'));
  assert.ok(appJs.includes("$('.site-header')"), 'the sticky header offset is required');
  assert.ok(appJs.includes("window.scrollTo({ top, behavior: 'smooth' })"));
  assert.ok(appJs.includes("target.scrollIntoView({ block: 'start', inline: 'nearest' })"));
  assert.match(appJs, /window\.requestAnimationFrame\(\(\) => window\.requestAnimationFrame\(jumpToVerdict\)\)/);
  assert.ok(appJs.includes("if (summaryTab && !wasSelected) summaryTab.click();"));
  assert.ok(css.includes('scroll-margin-top: 5.2rem'), 'the cards need a scroll-margin for the header');
  assert.match(css, /#tco-result,\s*#tco-verdict\s*\{[^}]*scroll-margin-top/);
});

test('numeric fields recalculate on input and the HEV chip updates in the same tick', () => {
  /* One explicit live list covers the loan rates and every override field. */
  assert.ok(appJs.includes('const liveNumberFields = $$('), 'a live numeric list is required');
  const list = appJs.slice(appJs.indexOf('const liveNumberFields = $$('));
  for (const selector of ['#ev-loan-rate', '#ice-loan-rate', '#ov-electricity', '#ov-ev-discount', '#ov-ice-discount', '[data-override]']) {
    assert.ok(list.slice(0, 260).includes(selector), `${selector} must recalculate while typing`);
  }
  const binder = appJs.slice(appJs.indexOf('liveNumberFields.forEach'), appJs.indexOf('liveNumberFields.forEach') + 260);
  assert.ok(binder.includes("addEventListener('input'"), 'typing must recalc without blur');
  assert.ok(binder.includes("addEventListener('change'"), 'steppers and paste must recalc too');
  assert.ok(
    !appJs.includes("overrideInputs.forEach((input) => input.addEventListener('input', rerender));"),
    'the override inputs must not be bound twice',
  );

  /* The HEV chip rewrites its text and target synchronously with the select. */
  assert.ok(appJs.includes('if (nextEv && nextIce) syncHevSwitch(nextEv, nextIce);'), 'chip sync missing');
  assert.ok(
    appJs.indexOf('syncHevSwitch(nextEv, nextIce)') < appJs.indexOf('.forEach(bind)'),
    'the chip must update before the debounced render is wired',
  );
  assert.ok(appJs.includes("if (label) label.textContent = suggestion.name;"), 'the chip text is rewritten');
  assert.ok(appJs.includes('hevBtn.dataset.hevTarget = suggestion.slug;'), 'the chip target is rewritten');
});

test('dealer-quote overrides carry hooks for the car names and standard values', () => {
  for (const path of ['index.html', 'compare/byd-atto-3-vs-toyota-corolla-cross-hev/index.html']) {
    const html = pages.get(path);
    assert.equal(
      (html.match(/data-override-label="/g) || []).length,
      11,
      `${path} needs a label hook on all 11 overrides`,
    );
    assert.equal(
      (html.match(/data-override-hint="/g) || []).length,
      11,
      `${path} needs a hint hook on all 11 overrides`,
    );
    assert.equal(
      (html.match(/data-default-value="/g) || []).length,
      11,
      `${path} needs the car default on all 11 inputs`,
    );
    assert.ok(html.includes('data-override-note'), `${path} needs the helper note`);
  }

  const home = pages.get('index.html');
  assert.ok(home.includes('data-override-label="evPrice">ราคา BYD Dolphin (บาท)'));
  assert.ok(home.includes('data-override-label="icePrice">ราคา Toyota Yaris Ativ (บาท)'));
  assert.ok(home.includes('data-override-label="evInsurance">ประกัน BYD Dolphin / ปี'));
  assert.ok(
    home.includes('data-override-label="iceResale">มูลค่าขายต่อ Toyota Yaris Ativ ปีที่ 5 (%)'),
  );
  assert.ok(home.includes('data-override-hint="evPrice">ค่ามาตรฐาน ฿599,900 บาท'));
  assert.ok(home.includes('data-override-hint="icePrice">ค่ามาตรฐาน ฿549,000 บาท'));

  /* The ฿1,094,000 pair proves the labels are per-car, not hard-coded. */
  const pair = pages.get('compare/byd-atto-3-vs-toyota-corolla-cross-hev/index.html');
  assert.ok(pair.includes('data-override-label="evPrice">ราคา BYD Atto 3 (บาท)'));
  assert.ok(
    pair.includes('data-override-label="icePrice">ราคา Toyota Corolla Cross HEV (บาท)'),
  );
  assert.ok(pair.includes('data-override-hint="icePrice">ค่ามาตรฐาน ฿1,094,000 บาท'));
});

test('the HEV chip tracks the EV price instead of a hard-coded City e:HEV', () => {
  /* ฿599,900 Dolphin → the new ฿719,000 Yaris Ativ HEV is the nearest hybrid. */
  const home = pages.get('index.html');
  assert.match(home, /<button class="hev-switch" type="button" data-switch-hev data-hev-target="toyota-yaris-ativ-hev">/);
  assert.ok(home.includes('เทียบไฮบริดงบใกล้กัน: <span data-hev-name>Toyota Yaris Ativ HEV</span>'));

  /* ฿899,900 Atto 3 → the ฿899,000 Yaris Cross HEV is nearer, so the chip and
     its click target both move. */
  const atto = pages.get('compare/byd-atto-3-vs-toyota-corolla-cross-hev/index.html');
  assert.match(
    atto,
    new RegExp(
      `<a class="hev-switch" data-switch-hev data-hev-link href="${BASE}/compare/byd-atto-3-vs-toyota-yaris-cross-hev/">`,
    ),
  );
  assert.ok(atto.includes('<span data-hev-name>Toyota Yaris Cross HEV</span>'));

  /* Already comparing that exact hybrid → the chip disappears. */
  assert.ok(!pages.get('compare/byd-atto-3-vs-toyota-yaris-cross-hev/index.html').includes('data-switch-hev'));
  assert.ok(!pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ-hev/index.html').includes('data-switch-hev'));
  /* The ฿729,000 City e:HEV is no longer the nearest hybrid to the Dolphin, so
     that pair now offers the chip instead of hiding it. */
  assert.ok(pages.get('compare/byd-dolphin-vs-honda-city-ehev/index.html').includes('data-switch-hev'));
});

test('the sticky phone verdict bar ships on / and /compare/<slug>/ only', () => {
  for (const path of ['index.html', 'compare/byd-dolphin-vs-toyota-yaris-ativ/index.html']) {
    const html = pages.get(path);
    assert.match(
      html,
      /<div class="mobile-verdict-bar" id="mobile-verdict-bar" data-mobile-verdict role="region" aria-label="สรุปผลแบบเร็ว" hidden>/,
      `${path} needs the hidden sticky bar shell`,
    );
    const inner = html.match(/<div class="mv-body" id="mobile-verdict-inner">([\s\S]*?)<\/div>\s*<\/div>/);
    assert.ok(inner, `${path} needs bar content`);
    assert.ok(inner[1].includes('class="mv-pill'), 'the bar needs a winner pill');
    assert.ok(/<p class="mv-numbers">[^<]*฿/.test(inner[1]), 'the bar needs the net gap + baht');
    assert.ok(inner[1].includes('คุ้มทุน'), 'the bar needs the payback');
    assert.ok(inner[1].includes('data-mobile-verdict-cta'), 'the bar needs the jump button');
    assert.ok(inner[1].includes('ดูผลเต็ม'), 'the button copy');
  }
  for (const path of ['dc-charge/index.html', 'used-ev/index.html', 'compare/index.html']) {
    assert.ok(!pages.get(path).includes('id="mobile-verdict-bar"'), `${path} must not carry the bar`);
  }

  assert.ok(css.includes('.mobile-verdict-bar'), 'bar styles missing');
  assert.ok(css.includes('max(10px, env(safe-area-inset-bottom'), 'safe-area padding missing');
  assert.match(css, /@media \(max-width: 960px\)\s*\{[\s\S]*?\.mobile-verdict-bar\.is-visible\s*\{[^}]*display:\s*block/);
  assert.ok(css.includes('body[data-page="tco"]'), 'body padding for the bar missing');
  assert.ok(css.includes('padding-bottom: calc(4.7rem'), 'body padding for the bar missing');
  assert.ok(appJs.includes("matchMedia('(max-width: 960px)')"), 'bar must be phone-only');
  assert.ok(appJs.includes('IntersectionObserver'), 'bar must react to the verdict card');
  assert.ok(appJs.includes('mobileVerdictInner(result)'), 'bar must update with every render');
});

test('the ต่างกัน column names the winner and colour-codes it', () => {
  const ev = vehicleData.evs.find((v) => v.slug === 'byd-dolphin');
  const ice = vehicleData.ices.find((v) => v.slug === 'toyota-yaris-ativ');
  const result = calcEvVsIce({ ev, ice, annualKm: 15000, years: 10 });
  const table = tcoTable(result);

  assert.ok(table.includes('class="diff diff-ev"'), 'EV-winning rows need the teal class');
  assert.ok(table.includes('class="diff diff-ice"'), 'ICE-winning rows need the ochre class');
  assert.ok(table.includes('EV ถูกกว่า ฿'), 'the row must name the winner and the gap');
  assert.ok(/น้ำมันถูกกว่า ฿/.test(table), 'the ICE side must read as Thai, not machine-built');

  const resale = result.ev.resaleValue >= result.ice.resaleValue;
  const row = table.match(
    /มูลค่าขายต่อโดยประมาณ<\/th>[\s\S]*?<td class="diff (diff-\w+)">([^<]+)<\/td>/,
  );
  assert.ok(row, 'the resale row needs a directional cell');
  assert.equal(row[1], resale ? 'diff-ev' : 'diff-ice', 'higher resale wins the row');
  assert.ok(
    row[2].startsWith(resale ? 'EV ขายต่อสูงกว่า' : 'น้ำมันขายต่อสูงกว่า'),
    `resale wording must follow the higher value, got ${row[2]}`,
  );

  for (const cls of ['.data-table .diff-ev', '.data-table .diff-ice', '.data-table .diff-tie']) {
    assert.ok(css.includes(cls), `missing ${cls} colour rule`);
  }
});

test('the break-even chart sits in Tab 1 without colliding with Tab 2 ids', () => {
  for (const path of ['index.html', 'compare/byd-dolphin-vs-toyota-yaris-ativ/index.html']) {
    const html = pages.get(path);
    const summary = html.slice(html.indexOf('id="tco-panel-summary"'), html.indexOf('id="tco-panel-yearly"'));
    const yearly = html.slice(html.indexOf('id="tco-panel-yearly"'), html.indexOf('id="tco-panel-trips"'));

    assert.ok(summary.includes('id="tco-chart-mini"'), `${path}: tab 1 needs the chart host`);
    assert.ok(summary.includes('class="chart-mini"'), `${path}: tab 1 needs the chart block`);
    assert.ok(!summary.includes('id="tco-chart"'), `${path}: tab 1 must not reuse tab 2's id`);
    assert.ok(summary.indexOf('class="cashflow"') < summary.indexOf('id="tco-chart-mini"'), `${path}: chart goes under the bars`);
    assert.ok(yearly.includes('id="tco-chart"'), `${path}: tab 2 keeps the full chart`);
    assert.ok(yearly.includes('id="tco-table"'), `${path}: tab 2 keeps the yearly table`);
    assert.equal((html.match(/id="tco-chart"/g) || []).length, 1, `${path}: exactly one #tco-chart`);
    assert.equal((html.match(/id="tco-chart-mini"/g) || []).length, 1, `${path}: exactly one mini host`);
  }
  assert.ok(css.includes('.chart-mini'));
  assert.ok(appJs.includes("$('#tco-chart-mini')"), 'app.js must paint the tab-1 chart');
});

test('the break-even SVG keeps a right gutter so the last year tick cannot clip', () => {
  assert.ok(appJs.includes('r: 50'), 'desktop right gutter');
  assert.ok(appJs.includes('r: 44'), 'compact right gutter');
  assert.ok(
    appJs.includes("index === yearTicks.length - 1 ? 'end' : 'middle'"),
    'the final x tick must be anchored end',
  );
  assert.ok(appJs.includes("index === 0 ? 'start'"), 'the first x tick must be anchored start');
  assert.ok(appJs.includes('is-compact'), 'a compact viewBox is required for 375 px');
  assert.ok(css.includes('.chart-figure svg.is-compact .axis-text'), 'compact type size missing');
  assert.ok(css.includes('font-size: 13px'), 'compact axis type must stay readable');
  assert.ok(css.includes('.chart-figure svg'), 'svg sizing rules missing');
});

test('the desktop calculator column scrolls with the page (no inner scrollbar)', () => {
  assert.ok(!css.includes('max-height: calc(100vh'), 'the calc panel must not cap its height');
  assert.ok(!/\.calc-panel\s*\{[^}]*overflow-y:\s*auto/.test(css), 'no nested scrollbar on the card');
  const block = css.match(/@media \(min-width: 1000px\)\s*\{[\s\S]*?\n\}/);
  assert.ok(block, 'the 1000 px layout block exists');
  assert.ok(block[0].includes('align-self: start'), 'the form column must align to the top');
  assert.ok(!block[0].includes('position: sticky'), 'the form column must not stick');
  assert.ok(!block[0].includes('overflow-y'), 'the media block must not trap the scroll');
});

test('phone-width tab panels and tables can shrink to 375 px', () => {
  const guard = css.match(/\.calc-result-col,[\s\S]*?\{[^}]*\}/);
  assert.ok(guard, 'the shrink guard block is missing');
  for (const selector of ['.calc-result-col', '.result-tabs', '.tab-panel', '.tab-panel > *', '.compare-summary']) {
    assert.ok(guard[0].includes(selector), `${selector} must be in the shrink guard`);
  }
  assert.ok(guard[0].includes('min-width: 0'), 'ancestors must be able to shrink');
  assert.ok(guard[0].includes('max-width: 100%'), 'ancestors must never exceed the viewport');
  assert.ok(css.includes('.table-wrap'), 'tables keep their own scroller');
});

test('the four actions are a clean 2 × 2 grid on a phone', () => {
  const block = css.slice(css.indexOf('@media (max-width: 640px)'));
  assert.ok(block.includes('.btn-row'), 'the phone action row needs its own layout');
  assert.ok(block.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'), '2-up grid');
  assert.ok(block.includes('min-height: 44px'), 'targets stay thumb-sized');
  /* Four buttons fill 2 × 2: no action may span both columns any more, because
     the third one is the PNG card and a full-width row would leave a gap. */
  assert.ok(!block.includes('.btn-row .btn:nth-child(3)'), 'no action spans the full row');
});

test('the precomputed comparison table uses reader copy, not developer copy', () => {
  assert.ok(
    !pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html').includes(
      'ตัวเลขคงที่สำหรับผู้อ่านและ Googlebot',
    ),
    'the developer-facing caption must be gone',
  );
  const note =
    '<p class="table-note">สรุปตัวเลขเบื้องต้น — ปรับระยะทาง การชาร์จ และการผ่อนได้จากเครื่องคำนวณด้านล่าง</p>';
  for (const [path, html] of comparePages()) {
    const at = html.indexOf(note);
    assert.ok(at > -1, `${path}: the subtitle must be a .table-note paragraph`);
    assert.ok(
      html.slice(at + note.length).trimStart().startsWith('<div class="table-wrap">'),
      `${path}: the .table-note must sit directly above .table-wrap`,
    );
    assert.ok(
      !html.includes('<caption>สรุปตัวเลขเบื้องต้น'),
      `${path}: no clipped <caption> inside the table`,
    );
  }
});

test('a phone caps the table label column so the numbers stay visible', () => {
  const start = css.indexOf('@media (max-width: 640px)');
  assert.ok(start > -1, 'the 640 px table tuning is missing');
  const block = css.slice(start, start + 420);
  assert.ok(block.includes('.data-table th:first-child'), 'the first column must be targeted');
  assert.ok(block.includes('max-width: 8.25rem'), 'the label column must be capped');
  assert.ok(block.includes('min-width: 0'), 'the 9rem floor must be lifted on mobile');
});

test('the dynamic table subtitle lives above the scroller on both new tools', () => {
  for (const [path, anchor] of [
    ['dc-charge/index.html', 'id="dc-table"'],
    ['used-ev/index.html', 'id="used-table"'],
  ]) {
    const html = pages.get(path);
    const start = html.indexOf(anchor);
    assert.ok(start > -1, `${path}: missing ${anchor}`);
    const section = html.slice(start, html.indexOf('</table>', start));
    assert.match(
      section,
      /<p class="table-note">[^<]+<\/p>\s*<div class="table-wrap">/,
      `${path}: the subtitle must be a .table-note above .table-wrap`,
    );
    assert.ok(!section.includes('<caption'), `${path}: no clipped <caption> inside the table`);
  }
  assert.ok(css.includes('.table-note'), 'the .table-note style is missing');
});

test('the explanation bullets on /dc-charge/ follow the live calculation', () => {
  const html = pages.get('dc-charge/index.html');
  assert.ok(html.includes('id="dc-why"'), 'the bullets need a live host');

  const ev = vehicleData.evs.find((vehicle) => vehicle.slug === 'byd-dolphin');
  const inputs = {
    batteryKwh: ev.batteryKwh,
    dcChargingKw: ev.dcChargingKw,
    efficiencyKwhPer100km: ev.efficiencyKwhPer100km,
    startSoc: 20,
    targetSoc: 80,
  };
  const peak = calculateDcNetworks({ ...inputs, period: 'peak' });

  const start = html.indexOf('id="dc-why"');
  const end = html.indexOf('ข้อจำกัดที่บอกตรง ๆ', start);
  const host = html.slice(start, end > start ? end : start + 2600);
  assert.equal((host.match(/<li>/g) || []).length, 4, 'the block keeps four bullets');
  assert.ok(
    host.includes(`${formatNumber(peak.energyFromGridKwh, 1)} kWh`),
    'the metered kWh must come from the engine',
  );
  assert.ok(host.includes(peak.priciest.name), 'the priciest network must be named');
  assert.ok(host.includes(`${formatNumber(peak.dcChargingKw)} kW`), 'the car DC limit must be stated');

  assert.ok(appJs.includes("$('#dc-why')"), 'app.js must re-render the bullets');
  assert.ok(appJs.includes('dcWhy(result, alternate)'), 'the renderer must receive both periods');
  assert.ok(
    appJs.includes("period === 'peak' ? 'offpeak' : 'peak'"),
    'the alternate period must be recalculated on every change',
  );
});

test('the five KPI cards share one desktop row on both new tools', () => {
  const start = css.indexOf('@media (min-width: 1024px)');
  assert.ok(start > -1, 'the desktop density block is missing');
  const block = css.slice(start, start + 700);
  assert.ok(
    block.includes('grid-template-columns: repeat(5, minmax(0, 1fr))'),
    'five equal columns are required',
  );
  assert.ok(block.includes('.kpi-grid#dc-kpis') && block.includes('.kpi-grid#used-kpis'));
  for (const path of ['dc-charge/index.html', 'used-ev/index.html']) {
    const html = pages.get(path);
    assert.equal((html.match(/<div class="kpi">/g) || []).length, 5, `${path} must render five KPIs`);
  }
});

test('the cashflow bar labels get room for long model names on desktop', () => {
  const start = css.indexOf('@media (min-width: 1024px)');
  const block = css.slice(start, start + 700);
  assert.match(
    block,
    /\.cashflow-row\s*\{[^}]*8\.6rem/,
    'the cashflow label column must be wider than the 5.6rem mobile value',
  );
});

/* ------------------------------------------------------------------ */
/* v5 Wave 1 — editorial imagery                                      */
/* ------------------------------------------------------------------ */

/** Page -> the one JPEG it leads with (hero on screen, og:image in the head). */
const HERO_PAGES = [
  ['index.html', 'hero-ev-home.jpg'],
  ['dc-charge/index.html', 'hero-dc-charge.jpg'],
  ['used-ev/index.html', 'hero-used-ev.jpg'],
  ['solar-roi/index.html', 'hero-solar-ev.jpg'],
  ['ev-charging-tou/index.html', 'hero-tou-meter.jpg'],
  ['compare/index.html', 'hero-compare-road.jpg'],
];

/** Guide slug -> the cover its card and its article share. */
const GUIDE_COVERS = [
  ['tou-meter-guide', 'hero-tou-meter.jpg'],
  ['dc-charging-networks-thailand', 'hero-dc-charge.jpg'],
  ['solar-roof-ev-sizing', 'hero-solar-ev.jpg'],
  ['used-ev-buying-guide', 'hero-used-ev.jpg'],
  /* v6.0 Phase 2: the insurance guide no longer reuses hero-used-ev.jpg, so
     all five /guides/ cards show five different photographs. */
  ['ev-insurance-guide', 'hero-compare-road.jpg'],
];

const THAI_TEXT = /[\u0E00-\u0E7F]/;

test('all six editorial JPEGs are copied byte-for-byte into dist/assets/images', async () => {
  for (const [, file] of HERO_PAGES) {
    const built = join(DIST, 'assets', 'images', file);
    const source = join(ROOT, 'assets', 'images', file);
    assert.ok(existsSync(built), `missing dist/assets/images/${file}`);
    assert.ok((await stat(built)).size > 100_000, `dist/assets/images/${file} looks truncated`);
    assert.deepEqual(
      await readFile(built),
      await readFile(source),
      `${file} must be copied verbatim`,
    );
  }
});

test('every hub renders its hero photo behind the base path with a Thai alt', () => {
  for (const [path, file] of HERO_PAGES) {
    const html = pages.get(path);
    const figure = html.match(/<figure class="hero-visual">\s*<img class="hero-image" ([^>]+)>/);
    assert.ok(figure, `${path} has no hero figure`);
    const attrs = figure[1];
    assert.ok(
      attrs.includes(`src="${withBase(`/assets/images/${file}`)}"`),
      `${path} hero must load ${file} behind ${BASE}`,
    );
    assert.ok(attrs.includes('fetchpriority="high"'), `${path} hero must load with high priority`);
    assert.ok(
      attrs.includes('width="1344"') && attrs.includes('height="756"'),
      `${path} hero needs its intrinsic size`,
    );
    const alt = attrs.match(/alt="([^"]*)"/)?.[1] || '';
    assert.ok(alt.length >= 30, `${path} hero alt is too short`);
    assert.ok(THAI_TEXT.test(alt), `${path} hero alt must be Thai`);
  }
});

test('every page emits og:image and the twitter large-image card', () => {
  for (const [path, html] of pages) {
    const og = html.match(/<meta property="og:image" content="([^"]+)">/)?.[1];
    assert.ok(og, `${path} has no og:image`);
    assert.ok(og.startsWith(`${SITE}/`), `${path} og:image must be absolute: ${og}`);
    assert.ok(!og.slice('https://'.length).includes('//'), `${path} og:image has a double slash`);
    const twitter = html.match(/<meta name="twitter:image" content="([^"]+)">/)?.[1];
    assert.equal(twitter, og, `${path} twitter:image must match og:image`);
    assert.ok(
      html.includes('<meta name="twitter:card" content="summary_large_image">'),
      `${path} needs the large twitter card`,
    );
  }
});

test('the six hubs and all 506 comparisons point og:image at their own photo', () => {
  for (const [path, file] of HERO_PAGES) {
    assert.ok(
      pages.get(path).includes(`<meta property="og:image" content="${SITE}/assets/images/${file}">`),
      `${path} og:image must be ${file}`,
    );
  }
  for (const [path, html] of comparePages()) {
    assert.ok(
      html.includes(
        `<meta property="og:image" content="${SITE}/assets/images/hero-compare-road.jpg">`,
      ),
      `${path} needs the road-trip og:image`,
    );
  }
});

test('guide cards and articles carry their 16:9 cover and the Article image', () => {
  const hub = pages.get('guides/index.html');
  assert.equal((hub.match(/class="guide-cover"/g) || []).length, 5, 'the hub needs five covers');
  assert.ok(
    (hub.match(/class="guide-cover"><img [^>]*loading="lazy"/g) || []).length === 5,
    'every hub cover must be lazy',
  );

  for (const [slug, file] of GUIDE_COVERS) {
    const html = pages.get(`guides/${slug}/index.html`);
    assert.ok(html.includes('<figure class="article-cover">'), `${slug} has no article cover`);
    assert.ok(
      /<figure class="article-cover">\s*<img [^>]*loading="lazy"/.test(html),
      `${slug} cover must stay lazy`,
    );
    assert.ok(
      html.includes(`src="${withBase(`/assets/images/${file}`)}"`),
      `${slug} cover must be ${file}`,
    );
    assert.ok(
      html.includes(`<meta property="og:image" content="${SITE}/assets/images/${file}">`),
      `${slug} og:image must be ${file}`,
    );

    const article = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map((match) => JSON.parse(match[1]))
      .find((block) => block['@type'] === 'Article');
    assert.equal(article.image, `${SITE}/assets/images/${file}`, `${slug} Article image is wrong`);
  }
});

test('the home calculator grid and guide strip carry lazy 16:9 thumbnails', () => {
  const home = pages.get('index.html');
  const thumbs = [...home.matchAll(/<span class="tool-thumb"><img ([^>]+)>/g)].map((match) => match[1]);
  assert.equal(thumbs.length, 4, `the home page shows four calculator thumbnails, found ${thumbs.length}`);
  thumbs.forEach((attrs) => {
    assert.ok(attrs.includes('loading="lazy"'), 'tool thumbnails must be lazy');
    assert.ok(attrs.includes('width="1344"') && attrs.includes('height="756"'));
  });
  for (const file of [
    'hero-dc-charge.jpg',
    'hero-tou-meter.jpg',
    'hero-used-ev.jpg',
    'hero-solar-ev.jpg',
  ]) {
    assert.ok(
      home.includes(`src="${withBase(`/assets/images/${file}`)}"`),
      `home is missing the ${file} calculator card`,
    );
  }
  /* The popular-pairs grid itself stays image-free; a guide cover elsewhere on
     the page is not a repeated pair thumbnail. */
  const pairsGrid = home.slice(home.indexOf('<div class="compare-links">'));
  assert.ok(pairsGrid.length > 0, 'the popular-pairs grid is missing');
  assert.ok(
    !/<img/.test(pairsGrid.slice(0, pairsGrid.indexOf('</div>') + 6)),
    'the popular-pairs grid must not repeat one thumbnail on every link',
  );
  assert.equal((home.match(/class="guide-cover"/g) || []).length, 3, 'home needs three guide covers');
});

test('the stylesheet turns the hero into a 58/42 split and crops photos to 16:9', () => {
  assert.ok(css.includes('.hero-split'), 'hero split styles missing');
  assert.match(css, /\.hero-image\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/, 'hero box must be 16:9');
  assert.match(css, /\.hero-image\s*\{[^}]*object-fit:\s*cover/, 'hero photo must be cropped');
  assert.match(css, /\.hero-image\s*\{[^}]*border-radius:\s*14px/, 'hero radius must be 14px');
  assert.match(css, /\.hero-image\s*\{[^}]*max-height:\s*200px/, 'phones cap the stacked hero');

  const desktop = css.indexOf('@media (min-width: 960px)');
  assert.ok(desktop > -1, 'the desktop split breakpoint is missing');
  const block = css.slice(desktop, desktop + 520);
  assert.match(
    block,
    /grid-template-columns:\s*minmax\(0,\s*1\.38fr\)\s*minmax\(0,\s*1fr\)/,
    'the 58/42 hero split is missing',
  );
  assert.ok(block.includes('max-height: none'), 'desktop must release the phone cap');
  assert.match(block, /\.hero-split\.is-compact\s*\{[^}]*288px/, 'comparison heroes stay compact');

  for (const token of ['.tool-thumb img', '.guide-cover img', '.article-cover img']) {
    assert.ok(css.includes(token), `${token} styles missing`);
  }
});

test('no hero or cover can overflow a 375px phone', () => {
  assert.ok(!/\.hero-image\s*\{[^}]*width:\s*\d+px/.test(css), 'the hero width must stay fluid');
  for (const [path, html] of pages) {
    for (const tag of [...html.matchAll(/<img [^>]+>/g)].map((match) => match[0])) {
      assert.ok(!/style="[^"]*width/.test(tag), `${path} has an inline image width`);
      assert.ok(/\salt="[^"]+"/.test(tag), `${path} has an image without alt text`);
      assert.ok(
        /\swidth="\d+"/.test(tag) && /\sheight="\d+"/.test(tag),
        `${path} has an image without an intrinsic size`,
      );
    }
  }
});


/* ------------------------------------------------------------------ */
/* Milestone 5 — fifth guide (EV insurance) + decluttered home        */
/* ------------------------------------------------------------------ */

test('the insurance guide opens with a four-point TL;DR and the five-question checklist', () => {
  const html = pages.get('guides/ev-insurance-guide/index.html');

  const tldr = html.match(/<div class="guide-tldr">([\s\S]*?)<\/div>/);
  assert.ok(tldr, 'the insurance guide needs a TL;DR box');
  assert.ok(tldr[1].includes('สรุปสั้น ๆ ก่อนอ่าน'), 'the TL;DR box needs its Thai heading');
  const bullets = [...tldr[1].matchAll(/<li>/g)];
  assert.ok(bullets.length >= 3 && bullets.length <= 4, `the TL;DR needs 3-4 bullets, found ${bullets.length}`);
  assert.ok(
    (tldr[1].match(/฿[\d,]+/g) || []).length >= 6,
    'the TL;DR must carry concrete Thai Baht figures',
  );

  const steps = html.match(/<ol class="step-list">([\s\S]*?)<\/ol>/);
  assert.ok(steps, 'the guide needs the pre-signature checklist');
  assert.equal((steps[1].match(/<li>/g) || []).length, 5, 'the checklist must have exactly five questions');
  for (const ask of [
    'กระแทกใต้ท้อง',
    'น้ำท่วม',
    'หักค่าเสื่อมแบต',
    'ซ่อมห้าง',
    'Wallbox',
    'ระบุชื่อผู้ขับ',
  ]) {
    assert.ok(html.includes(ask), `the guide must cover "${ask}"`);
  }

  for (const word of ['ทุนประกัน', 'ค่าเสียหายส่วนแรก', 'Deductible']) {
    assert.ok(html.includes(word), `the glossary must explain "${word}" in plain Thai`);
  }
});

test('every premium in the insurance comparison table comes from the vehicle data', () => {
  const html = pages.get('guides/ev-insurance-guide/index.html');
  const rows = [
    ...html.matchAll(
      /<th scope="row" class="row-label">(?:EV|ไฮบริด|น้ำมัน) · ([^<]+?) ฿([\d,]+)<\/th><td>฿([\d,]+)<\/td><td>฿([\d,]+)–฿([\d,]+)<\/td>/g,
    ),
  ];
  assert.equal(rows.length, 8, 'the table pairs four EV rows with four ICE/HEV rows');

  const all = [...vehicleData.evs, ...vehicleData.ices];
  for (const [, name, price, premium, low, high] of rows) {
    const vehicle = all.find((item) => item.name === name);
    assert.ok(vehicle, `unknown vehicle in the table: ${name}`);
    assert.equal(price, formatNumber(vehicle.price), `${name} price drifted from data/vehicles.json`);
    assert.equal(
      premium,
      formatNumber(vehicle.insuranceYear),
      `${name} premium must equal data/vehicles.json`,
    );

    const lowNum = Number(low.replace(/,/g, ''));
    const highNum = Number(high.replace(/,/g, ''));
    assert.ok(lowNum < highNum, `${name} renewal range is inverted`);
    assert.ok(
      lowNum >= vehicle.insuranceYear * 0.85 - 500 && highNum <= vehicle.insuranceYear * 0.95 + 500,
      `${name} renewal must stay within 85-95% of the first-year premium`,
    );
  }

  const ratio = (list) =>
    (list.reduce((sum, item) => sum + item.insuranceYear / item.price, 0) / list.length) * 100;
  assert.ok(
    html.includes(`${formatNumber(ratio(vehicleData.evs), 1)}% ของราคารถ`),
    'the average EV premium ratio must match the dataset',
  );
  assert.ok(
    html.includes(`${formatNumber(ratio(vehicleData.ices), 1)}%`),
    'the average ICE/HEV premium ratio must match the dataset',
  );
});

test('the home page shows four calculators in a 2x2 grid', () => {
  const home = pages.get('index.html');
  const grid = home.match(/<div class="tool-links quad">([\s\S]*?)<\/div>/);
  assert.ok(grid, 'the home page needs the four-card calculator grid');
  const hrefs = [...grid[1].matchAll(/class="tool-link" href="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(
    hrefs,
    ['/dc-charge/', '/ev-charging-tou/', '/used-ev/', '/solar-roi/'].map(withBase),
    'the grid must show exactly the four calculators a buyer uses next',
  );
  assert.equal((grid[1].match(/class="tool-thumb"/g) || []).length, 4, 'one 16:9 thumbnail per card');
  assert.match(
    css,
    /\.tool-links\.quad\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    'the 2x2 grid rules are missing',
  );
});

test('the popular pairs are a compact text-only grid with one clear CTA', () => {
  const home = pages.get('index.html');
  assert.equal(
    (home.match(/class="compare-card"/g) || []).length,
    0,
    'the home page must not stack the old compare cards',
  );

  const grid = home.match(/<div class="compare-links">([\s\S]*?)<\/div>/);
  assert.ok(grid, 'the popular-pairs grid is missing');
  const links = [...grid[1].matchAll(/<a class="compare-link" href="([^"]+)">/g)].map(
    (match) => match[1],
  );
  assert.ok(links.length >= 6 && links.length <= 8, `expected 6-8 popular pairs, found ${links.length}`);
  assert.equal(new Set(links).size, links.length, 'popular pairs must be unique');
  links.forEach((href) => assert.ok(href.startsWith(`${withBase('/compare/')}`), `bad pair link: ${href}`));
  assert.ok(!/<img/.test(grid[1]), 'the popular-pairs grid must stay image-free');

  assert.ok(home.includes(`ดูครบทั้ง ${EXPECTED_PAIRS} คู่เทียบ`), 'the CTA must name the full pair count');
  assert.ok(home.includes(`class="btn btn-ghost" href="${withBase('/compare/')}"`), 'the CTA must link to /compare/');
});

test('the home page features three guides and links to all five', () => {
  const home = pages.get('index.html');
  const cards = [...home.matchAll(/class="guide-card" href="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(
    cards,
    HOME_GUIDE_SLUGS.map((slug) => withBase(`/guides/${slug}/`)),
    'the home page must feature exactly three guides',
  );
  assert.equal((home.match(/class="guide-cover"/g) || []).length, 3);
  assert.ok(
    home.includes(`ดูคู่มือทั้งหมด ${GUIDE_SLUGS.length} เรื่อง`),
    'the home page must link to the whole guide library with its count',
  );
  assert.match(
    css,
    /@media \(min-width: 1080px\)\s*\{\s*\.guide-grid\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/,
    'the featured guides need a three-column row on desktop',
  );

  const hub = pages.get('guides/index.html');
  assert.equal((hub.match(/class="guide-card"/g) || []).length, GUIDE_SLUGS.length);
  assert.ok(hub.includes('ประกัน EV'), 'the guides hub intro must mention the insurance guide');
});

test('the decluttered home grids collapse to one column on a phone', () => {
  assert.match(
    css,
    /\.compare-links\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/,
    'the comparison links must start as one fluid column',
  );
  assert.match(
    css,
    /\.compare-link-vs\s*\{[^}]*overflow-wrap:\s*break-word/,
    'pair names must wrap, not overflow',
  );
  assert.match(
    css,
    /\.compare-link-meta\s*\{[^}]*overflow-wrap:\s*break-word/,
    'pair meta lines must wrap too',
  );
  assert.match(css, /\.compare-link\s*\{[^}]*min-width:\s*0/, 'a pair link must be allowed to shrink');
  assert.ok(!/\.compare-link\s*\{[^}]*width:\s*\d+px/.test(css), 'no fixed width on a pair link');
  assert.match(css, /\.text-links\s*\{[^}]*flex-wrap:\s*wrap/, 'the quiet link list must wrap on a phone');
});

/* ------------------------------------------------------------------ */
/* P0 Quality-First regression tests                                  */
/* ------------------------------------------------------------------ */

test('P0 factual accuracy: Elexa is EGAT (never MEA) and home description uses dynamic pair count', () => {
  for (const path of ['dc-charge/index.html', 'guides/dc-charging-networks-thailand/index.html']) {
    const html = pages.get(path);
    assert.ok(html.includes('กฟผ. (EGAT)'), `${path} must credit Elexa to กฟผ. (EGAT)`);
    assert.ok(!html.includes('การไฟฟ้านครหลวง (MEA)'), `${path} must not credit Elexa to MEA`);
  }
  const home = pages.get('index.html');
  assert.ok(!home.includes('120 คู่'), 'stale 120 คู่ text must be gone from home');
  assert.ok(home.includes(`${EXPECTED_PAIRS} คู่`), 'home must state the real pair count');
  assert.ok(pages.get('guides/tou-meter-guide/index.html').includes('฿5.80'), 'TOU On-Peak must be ฿5.80');
});

test('P0 SEO: non-sensible pairs are noindex and absent from sitemap; sensible pairs are indexed', () => {
  const locs = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));

  const nonSensible = pages.get('compare/neta-v-ii-vs-mitsubishi-triton/index.html');
  assert.ok(
    nonSensible.includes('<meta name="robots" content="noindex,follow">'),
    'neta-v-ii-vs-mitsubishi-triton must be noindex,follow',
  );
  assert.ok(
    !locs.has(`${SITE}/compare/neta-v-ii-vs-mitsubishi-triton/`),
    'neta-v-ii-vs-mitsubishi-triton must be absent from sitemap.xml',
  );

  const sensible = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  assert.ok(
    !sensible.includes('noindex'),
    'byd-dolphin-vs-toyota-yaris-ativ must NOT be noindex',
  );
  assert.ok(
    locs.has(`${SITE}/compare/byd-dolphin-vs-toyota-yaris-ativ/`),
    'byd-dolphin-vs-toyota-yaris-ativ must be in sitemap.xml',
  );

  for (const ev of vehicleData.evs) {
    for (const ice of vehicleData.ices) {
      const slugPair = `${ev.slug}-vs-${ice.slug}`;
      const html = pages.get(`compare/${slugPair}/index.html`);
      const url = `${SITE}/compare/${slugPair}/`;
      const indexable = isIndexablePair(ev, ice);
      if (indexable) {
        assert.ok(
          html.includes('<meta name="robots" content="index,follow,max-image-preview:large">'),
          `${slugPair} should be indexable`,
        );
        assert.ok(locs.has(url), `${slugPair} should be in sitemap.xml`);
      } else {
        assert.ok(
          html.includes('<meta name="robots" content="noindex,follow">'),
          `${slugPair} should be noindex,follow`,
        );
        assert.ok(!locs.has(url), `${slugPair} should NOT be in sitemap.xml`);
      }
    }
  }
});

test('P0 SEO: zero comparison pages have awkward FAQ break-even phrasing or truncated meta descriptions', () => {
  for (const [path, html] of comparePages()) {
    assert.ok(!html.includes('จุดคุ้มทุนอยู่ที่ ถูกกว่า'), `${path} has awkward day-0 FAQ phrasing`);
    assert.ok(!html.includes('จุดคุ้มทุนอยู่ที่ เกิน 10 ปี'), `${path} has awkward >10yr FAQ phrasing`);
    assert.ok(!html.includes('จุดคุ้มทุนอยู่ที่ ไม่มีจุดคุ้มทุน'), `${path} has awkward never FAQ phrasing`);
    assert.ok(!html.includes('มีจุดคุ้มทุนที่ ถูกกว่า'), `${path} has awkward heavy day-0 FAQ phrasing`);
    assert.ok(!html.includes('มีจุดคุ้มทุนที่ เกิน'), `${path} has awkward heavy >10yr FAQ phrasing`);

    const desc = html.match(/<meta name="description" content="([^"]+)">/)?.[1] || '';
    assert.ok(!desc.endsWith('…'), `${path} meta description is truncated mid-word: ${desc}`);
  }
});

test('P0 monetization: every active affiliate CTA block displays ลิงก์แนะนำ (Affiliate) disclosure', () => {
  let pagesWithCta = 0;
  for (const [path, html] of pages) {
    if (!html.includes('class="cta-card"')) continue;
    pagesWithCta += 1;
    assert.ok(html.includes('class="cta-block"'), `${path} CTA cards must sit inside .cta-block`);
    assert.ok(html.includes('ลิงก์แนะนำ (Affiliate)'), `${path} active CTA block must disclose ลิงก์แนะนำ (Affiliate)`);
    assert.ok(html.includes('ไม่ใช่นายหน้าประกันภัย'), `${path} active CTA block must clarify non-broker status`);
  }
  assert.ok(pagesWithCta > 0, 'expected active Shopee affiliate CTA blocks on built pages');
  const home = pages.get('index.html');
  assert.ok(home.includes('เช็กราคา Wallbox 7kW (ZHIDA)'), 'home should show updated ZHIDA Wallbox CTA');
  assert.ok(home.includes('ดูแพ็กเกจโซลาร์รูฟ 5kW (EVE Lighting)'), 'home should show updated EVE Lighting Solar CTA');
});

/* ------------------------------------------------------------------ */
/* P1 E-E-A-T & Transparency regression tests                         */
/* ------------------------------------------------------------------ */

test('P1 /about/ page exists, is in sitemap, carries AboutPage JSON-LD, affiliate disclosure and official links', () => {
  const html = pages.get('about/index.html');
  assert.ok(html, 'dist/about/index.html must exist');
  assert.equal(EXPECTED_SITEMAP_URLS, 309);

  const locs = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  assert.ok(locs.has(`${SITE}/about/`), 'sitemap.xml must include /about/');
  assert.ok(html.includes(`<link rel="canonical" href="${SITE}/about/">`), '/about/ canonical must match');
  assert.ok(html.includes(`<meta property="og:url" content="${SITE}/about/">`), '/about/ og:url must match');

  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1]),
  );
  const aboutLd = blocks.find((b) => b['@type'] === 'AboutPage');
  assert.ok(aboutLd, '/about/ must include AboutPage JSON-LD');
  assert.equal(aboutLd.url, `${SITE}/about/`);
  const crumbLd = blocks.find((b) => b['@type'] === 'BreadcrumbList');
  assert.ok(crumbLd, '/about/ must include BreadcrumbList JSON-LD');

  assert.ok(html.includes('ลิงก์แนะนำ (Affiliate)'), '/about/ must include affiliate disclosure');
  assert.ok(html.includes('ไม่ใช่นายหน้าประกันภัย'), '/about/ must clarify non-broker status');
  assert.ok(html.includes('ข้อจำกัดความรับผิดชอบ'), '/about/ must include disclaimer');
  for (const url of [
    'https://www.mea.or.th/',
    'https://www.pea.co.th/',
    'https://www.egat.co.th/',
    'https://www.eppo.go.th/',
    'https://www.oic.or.th/',
    'https://www.dlt.go.th/',
  ]) {
    assert.ok(html.includes(`href="${url}"`), `/about/ missing official link ${url}`);
  }
});

test('P1 footer on index.html links to /about/', () => {
  const home = pages.get('index.html');
  const footer = home.slice(home.indexOf('<footer'));
  assert.ok(footer.includes(`href="${withBase('/about/')}"`), 'footer must link to /about/');
  assert.ok(footer.includes('เกี่ยวกับเรา · วิธีคำนวณ'), 'footer must show Thai about link label');
});

test('P1 every guide includes a แหล่งข้อมูลอ้างอิง section with official links and a link to /about/', () => {
  for (const slug of GUIDE_SLUGS) {
    const html = pages.get(`guides/${slug}/index.html`);
    const refStart = html.indexOf('id="references"');
    assert.ok(refStart > -1, `${slug} missing references section`);
    const refEnd = html.indexOf('</section>', refStart);
    const refSection = html.slice(refStart, refEnd);
    assert.ok(refSection.includes('แหล่งข้อมูลอ้างอิง'), `${slug} missing แหล่งข้อมูลอ้างอิง heading`);
    assert.ok(
      refSection.includes(`href="${withBase('/about/')}"`),
      `${slug} references block must link to /about/`,
    );
    const officialLinks = [
      ...refSection.matchAll(/href="https:\/\/[^"]+\.(?:or|go|co)\.th\/?"/g),
    ];
    assert.ok(
      officialLinks.length >= 2,
      `${slug} must include at least 2 official .or.th/.go.th/.co.th links, found ${officialLinks.length}`,
    );
    assert.ok(
      refSection.includes('rel="noopener noreferrer"'),
      `${slug} external links must use rel="noopener noreferrer"`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* Custom domain (evsolarthai.com) & CNAME                            */
/* ------------------------------------------------------------------ */

test('custom domain build emits dist/CNAME and uses https://evsolarthai.com everywhere with no lezimx.github.io or double slashes', async () => {
  const cnamePath = join(DIST, 'CNAME');
  assert.ok(existsSync(cnamePath), 'dist/CNAME must exist for custom domain');
  const cnameRaw = await readFile(cnamePath, 'utf8');
  assert.equal(cnameRaw.trim(), 'evsolarthai.com', 'dist/CNAME must equal evsolarthai.com');
  assert.equal(cnameRaw, 'evsolarthai.com\n', 'dist/CNAME must end with a single newline');

  assert.ok(!sitemap.includes('lezimx.github.io'), 'dist/sitemap.xml must not reference lezimx.github.io');
  assert.ok(!robots.includes('lezimx.github.io'), 'dist/robots.txt must not reference lezimx.github.io');
  assert.ok(robots.includes('Sitemap: https://evsolarthai.com/sitemap.xml'), 'dist/robots.txt must point to custom domain sitemap');

  const home = pages.get('index.html');
  assert.ok(
    home.includes('<link rel="canonical" href="https://evsolarthai.com/">'),
    'dist/index.html canonical must use https://evsolarthai.com/',
  );
  assert.ok(!home.includes('lezimx.github.io'), 'dist/index.html must not reference lezimx.github.io');

  for (const [path, html] of pages) {
    assert.ok(!html.includes('lezimx.github.io'), `${path} must not reference lezimx.github.io`);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)">/)?.[1] || '';
    assert.ok(
      canonical.startsWith('https://evsolarthai.com/'),
      `${path} canonical must start with https://evsolarthai.com/, got ${canonical}`,
    );
    assert.ok(
      !canonical.slice('https://'.length).includes('//'),
      `${path} canonical has a double-slash path bug: ${canonical}`,
    );
  }
});

/* ------------------------------------------------------------------ */
/* AdSense readiness: /privacy/ page + automatic ads.txt              */
/* ------------------------------------------------------------------ */

test('AdSense readiness: /privacy/ page exists, is in sitemap, has canonical, JSON-LD, GA4, AdSense and Affiliate disclosures', () => {
  const html = pages.get('privacy/index.html');
  assert.ok(html, 'dist/privacy/index.html must exist');

  const locs = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  assert.ok(locs.has(`${SITE}/privacy/`), 'sitemap.xml must include /privacy/');
  assert.ok(
    html.includes('<link rel="canonical" href="https://evsolarthai.com/privacy/">'),
    '/privacy/ canonical must be https://evsolarthai.com/privacy/',
  );
  assert.ok(
    html.includes('<meta property="og:url" content="https://evsolarthai.com/privacy/">'),
    '/privacy/ og:url must match canonical',
  );
  assert.ok(html.includes('<meta property="og:title"'), '/privacy/ must include og:title');
  assert.ok(html.includes('<meta name="twitter:card"'), '/privacy/ must include twitter:card');

  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1]),
  );
  const webPageLd = blocks.find((b) => b['@type'] === 'WebPage');
  assert.ok(webPageLd, '/privacy/ must include WebPage JSON-LD');
  assert.equal(webPageLd.url, `${SITE}/privacy/`);
  const crumbLd = blocks.find((b) => b['@type'] === 'BreadcrumbList');
  assert.ok(crumbLd, '/privacy/ must include BreadcrumbList JSON-LD');

  assert.ok(html.includes('Google Analytics 4'), '/privacy/ must disclose Google Analytics 4 (GA4)');
  assert.ok(html.includes('Google AdSense'), '/privacy/ must disclose Google AdSense');
  assert.ok(
    html.includes('https://adssettings.google.com/'),
    '/privacy/ must link to https://adssettings.google.com/',
  );
  assert.ok(html.includes('ลิงก์แนะนำ (Affiliate)'), '/privacy/ must include Affiliate disclosure');
  assert.ok(html.includes(`href="${withBase('/about/')}"`), '/privacy/ must link back to /about/');
});

test('AdSense readiness: footer on index.html links to /privacy/', () => {
  const home = pages.get('index.html');
  const footer = home.slice(home.indexOf('<footer'));
  assert.ok(footer.includes(`href="${withBase('/privacy/')}"`), 'footer must link to /privacy/');
  assert.ok(footer.includes('นโยบายความเป็นส่วนตัว'), 'footer must show Thai privacy link label');
});

test('AdSense readiness: dist/ads.txt is omitted when adsenseClient is empty', () => {
  const hasClient = Boolean(String(monetization.adsenseClient || '').trim());
  assert.equal(
    existsSync(join(DIST, 'ads.txt')),
    hasClient,
    hasClient ? 'dist/ads.txt must exist when adsenseClient is set' : 'dist/ads.txt must not be emitted when adsenseClient is empty',
  );
});

test('Top-searched 4 new Thai models: key pairs are built and indexed in sitemap.xml while mismatches stay noindex', () => {
  const locs = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));

  for (const slugPair of [
    'tesla-model-y-vs-honda-crv-ehev',
    'byd-m6-vs-toyota-veloz',
    'byd-m6-vs-mitsubishi-xpander',
    'byd-seal-vs-honda-civic-ehev',
    'tesla-model-3-vs-honda-civic-ehev',
  ]) {
    const html = pages.get(`compare/${slugPair}/index.html`);
    assert.ok(html, `missing built page compare/${slugPair}/index.html`);
    assert.ok(
      html.includes('<meta name="robots" content="index,follow,max-image-preview:large">'),
      `${slugPair} must be indexable`,
    );
    assert.ok(locs.has(`${SITE}/compare/${slugPair}/`), `${slugPair} must be in sitemap.xml`);
  }

  const mismatchHtml = pages.get('compare/tesla-model-y-vs-nissan-almera/index.html');
  assert.ok(mismatchHtml, 'missing built page compare/tesla-model-y-vs-nissan-almera/index.html');
  assert.ok(
    mismatchHtml.includes('<meta name="robots" content="noindex,follow">'),
    'tesla-model-y-vs-nissan-almera must be noindex,follow',
  );
  assert.ok(
    !locs.has(`${SITE}/compare/tesla-model-y-vs-nissan-almera/`),
    'tesla-model-y-vs-nissan-almera must be absent from sitemap.xml',
  );
});

/* ------------------------------------------------------------------ */
/* v6.0 Phase 2 — showroom promos, Thai cars, filters, trip, assets    */
/* ------------------------------------------------------------------ */

test('Phase 2: the /compare/ directory ships a brand filter and a same-budget toggle', () => {
  const html = pages.get('compare/index.html');
  assert.ok(html.includes('<select id="compare-brand">'), 'missing #compare-brand');
  assert.ok(html.includes('<option value="">ทุกแบรนด์</option>'), 'the brand filter needs an all-brands option');
  assert.match(html, /<input type="checkbox" id="compare-same-budget">/);
  assert.ok(html.includes('เฉพาะคู่งบใกล้กัน (±฿200,000)'));
  assert.ok(html.includes('data-reset-filters'), 'the empty state needs a reset button');
  assert.match(html, /<div class="empty-state" id="compare-empty" hidden>/);
  assert.ok(html.includes('ล้างตัวกรองทั้งหมด'));

  /* Every brand that appears anywhere in the dataset is selectable. */
  const brands = new Set([
    ...vehicleData.evs.map((v) => v.brand),
    ...vehicleData.ices.map((v) => v.brand),
  ]);
  const options = [...html.matchAll(/<select id="compare-brand">([\s\S]*?)<\/select>/g)][0][1];
  for (const brand of brands) {
    assert.ok(options.includes(`<option value="${brand}">${brand}</option>`), `brand filter missing ${brand}`);
  }
  /* Still a segment filter, and the search box survived the upgrade. */
  assert.ok(html.includes('id="compare-segment"'));
  assert.ok(html.includes('id="compare-search"'));
});

test('Phase 2: /compare/ cards carry the data the filters read and are relevance-sorted', () => {
  const html = pages.get('compare/index.html');
  assert.ok((html.match(/data-ev-brand="/g) || []).length >= EXPECTED_PAIRS);
  assert.ok((html.match(/data-ice-brand="/g) || []).length >= EXPECTED_PAIRS);
  assert.ok((html.match(/data-price-gap="/g) || []).length >= EXPECTED_PAIRS);
  assert.ok((html.match(/data-relevance="/g) || []).length >= EXPECTED_PAIRS);

  /* Same-budget pairs must all come before the first mismatched pair. */
  const flags = [...html.matchAll(/data-same-budget="([01])"/g)].map((m) => m[1]);
  assert.equal(flags.length, EXPECTED_PAIRS, 'every card needs a same-budget flag');
  const lastSame = flags.lastIndexOf('1');
  const firstOther = flags.indexOf('0');
  assert.ok(firstOther === -1 || lastSame < firstOther, 'same-budget pairs must be listed first');

  /* And the very first card is a real cross-shop, not a 1.75x mismatch. */
  assert.equal(flags[0], '1', 'the top card must be a realistic same-budget comparison');

  const best = vehicleData.evs
    .flatMap((ev) => vehicleData.ices.map((ice) => ({ ev, ice, rel: pairRelevance(ev, ice) })))
    .sort((a, b) => b.rel - a.rel);
  assert.ok(
    html.includes(`/compare/${best[0].ev.slug}-vs-${best[0].ice.slug}/`),
    'the highest-relevance pair must be built',
  );
});

test('Phase 2: the six new Thai models are in the dataset and get real pages', () => {
  const NEW = {
    'byd-sealion-6-dmi': { price: 999900, fuelType: 'PHEV (เบนซิน + ไฟฟ้า)', phev: true, resale: [0.5, 0.26] },
    'toyota-yaris-ativ-hev': { price: 719000, fuelType: 'Gasohol 91', resale: [0.6, 0.35] },
    'toyota-fortuner': { price: 1375000, fuelType: 'Diesel', resale: [0.6, 0.35] },
    'toyota-hilux-revo': { price: 860000, fuelType: 'Diesel', resale: [0.6, 0.35] },
    'ford-ranger': { price: 899000, fuelType: 'Diesel', resale: [0.52, 0.28] },
    'honda-accord-ehev': { price: 1529000, fuelType: 'Gasohol 91', resale: [0.58, 0.33] },
  };
  for (const [slug, spec] of Object.entries(NEW)) {
    const car = vehicleData.ices.find((v) => v.slug === slug);
    assert.ok(car, `missing new Thai model ${slug}`);
    assert.equal(car.price, spec.price, `${slug} price`);
    assert.equal(car.fuelType, spec.fuelType, `${slug} fuel type`);
    assert.equal(car.resale5Yr, spec.resale[0], `${slug} resale5Yr`);
    assert.equal(car.resale10Yr, spec.resale[1], `${slug} resale10Yr`);
    if (spec.phev) assert.equal(car.isPhev, true, 'the Sealion 6 must be flagged as a PHEV');

    for (const ev of vehicleData.evs.slice(0, 3)) {
      const path = `compare/${ev.slug}-vs-${slug}/index.html`;
      assert.ok(pages.has(path), `missing page ${path}`);
      assert.ok(pages.get(path).includes(car.name), `${path} must name ${car.name}`);
    }
  }

  /* BYD Sealion 6 DM-i is a ฿999,900 SUV: realistic match-ups are indexed. */
  const locs = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  for (const pair of [
    'byd-atto-3-vs-byd-sealion-6-dmi',
    'geely-ex5-vs-toyota-yaris-ativ-hev',
    'byd-sealion-7-vs-toyota-fortuner',
    'byd-seal-vs-honda-accord-ehev',
  ]) {
    const html = pages.get(`compare/${pair}/index.html`);
    assert.ok(html, `missing ${pair}`);
    assert.ok(
      html.includes('<meta name="robots" content="index,follow,max-image-preview:large">'),
      `${pair} must be indexable`,
    );
    assert.ok(locs.has(`${SITE}/compare/${pair}/`), `${pair} must be in sitemap.xml`);
  }

  /* Pickups stay out of the index, exactly as before. */
  for (const pair of ['byd-atto-3-vs-toyota-hilux-revo', 'byd-atto-3-vs-ford-ranger']) {
    assert.ok(
      pages.get(`compare/${pair}/index.html`).includes('<meta name="robots" content="noindex,follow">'),
      `${pair} must stay noindex`,
    );
    assert.ok(!locs.has(`${SITE}/compare/${pair}/`), `${pair} must be absent from sitemap.xml`);
  }
});

test('Phase 2: every page cache-busts style.css and app.js with ?v=6.2', () => {
  for (const [path, html] of pages) {
    assert.ok(
      html.includes(`href="${withBase('/assets/style.css')}?v=6.2"`),
      `${path} must cache-bust the stylesheet`,
    );
    assert.ok(
      html.includes(`src="${withBase('/assets/app.js')}?v=6.2"`),
      `${path} must cache-bust the script`,
    );
  }
  assert.ok(appJs.includes('?v=6.2') === false, 'the token belongs to the templates, not app.js');
});

test('Phase 2: /guides/ shows five distinct cover photographs', () => {
  const hub = pages.get('guides/index.html');
  const covers = [...hub.matchAll(/class="guide-cover"><img src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(covers.length, 5, 'the hub must list five guide covers');
  assert.equal(new Set(covers).size, 5, 'no two guide cards may share a cover');
  for (const file of [
    'hero-tou-meter.jpg',
    'hero-dc-charge.jpg',
    'hero-solar-ev.jpg',
    'hero-used-ev.jpg',
    'hero-compare-road.jpg',
  ]) {
    assert.ok(
      covers.some((src) => src.endsWith(`/assets/images/${file}`)),
      `the hub covers must include ${file}`,
    );
  }
  /* used-ev kept its own shot; only the insurance card moved. */
  const insurance = pages.get('guides/ev-insurance-guide/index.html');
  assert.ok(
    insurance.includes(`src="${withBase('/assets/images/hero-compare-road.jpg')}"`),
    'the insurance guide must use hero-compare-road.jpg',
  );
  /* The article covers stay distinct (tool-card thumbnails elsewhere on the
     page are a different thing and are allowed to repeat a shot). */
  assert.ok(
    /<figure class="article-cover">\s*<img src="[^"]*hero-used-ev\.jpg"/.test(
      pages.get('guides/used-ev-buying-guide/index.html'),
    ),
    'the used-EV guide must keep its own article cover',
  );
});

test('Phase 2: showroom rate inputs, baht down-payment preview and promo toggles render', () => {
  for (const path of ['index.html', 'compare/byd-dolphin-vs-toyota-yaris-ativ/index.html']) {
    const html = pages.get(path);

    /* Editable flat rates, 0% supported on both sides. */
    assert.match(html, /id="ev-loan-rate"[^>]*min="0"[^>]*max="10"[^>]*step="0.01"/, `${path} EV rate`);
    assert.match(html, /id="ice-loan-rate"[^>]*min="0"[^>]*max="10"[^>]*step="0.01"/, `${path} ICE rate`);

    /* Live baht down-payment beside the % control. */
    assert.match(html, /id="down-payment-baht"[^>]*data-down-baht>เงินดาวน์เป็นบาท: EV ฿/);
    assert.match(html, /id="down-payment-out"[^>]*>\d+% \(EV ฿[\d,]+ · น้ำมัน ฿[\d,]+\)/);

    /* The two Phase-2 showroom promos. */
    assert.match(html, /id="free-ev-ins1"[^>]*type="checkbox"|type="checkbox" id="free-ev-ins1"/);
    assert.match(html, /<input type="checkbox" id="free-ev-ins1" name="free-ev-ins1">/);
    assert.match(html, /<input type="checkbox" id="free-wallbox" name="free-wallbox">/);
    assert.ok(html.includes('ฟรีประกันชั้น 1 ปีแรก (EV)'));
    assert.ok(html.includes('ฟรี Wallbox + ติดตั้ง'));
    assert.ok(html.includes('class="promo-grid"'));
    assert.ok(!/<input[^>]*id="free-ev-ins1"[^>]*checked/.test(html), `${path} promos default off`);
  }
});

test('Phase 2: the resale toggle names the pair\u2019s real brand-tier percentages', () => {
  const home = pages.get('index.html');
  /* BYD Dolphin 46% · Toyota Yaris Ativ 60% at year 5. */
  assert.ok(
    home.includes('data-resale-note>EV ขายต่อ 46% · น้ำมัน 60% ที่ปีที่ 5 (ตามแบรนด์)'),
    'the resale switch must quote both brands',
  );

  const ativ = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ-hev/index.html');
  assert.ok(ativ.includes('EV ขายต่อ 46% · น้ำมัน 60%'), 'a Toyota hybrid keeps 60%');

  const neta = pages.get('compare/neta-v-ii-vs-mitsubishi-xpander/index.html');
  assert.ok(neta.includes('EV ขายต่อ 37% · น้ำมัน 50%'), 'a NETA keeps only 37%');

  /* The dealer-quote defaults carry the same numbers the engine uses. */
  assert.ok(home.includes('data-default-value="46"'), 'EV resale default must be the car tier');
  assert.ok(home.includes('data-default-value="60"'), 'ICE resale default must be the car tier');
});

test('Phase 2: the electricity override sits in the quote panel with a live standard-rate hint', () => {
  const home = pages.get('index.html');
  assert.match(home, /data-override="electricityRate"[^>]*data-default-value="2\.64"/);
  assert.ok(home.includes('อัตราค่าไฟหลัก (บาท/หน่วย)'));
  assert.ok(home.includes('ค่ามาตรฐาน ฿2.64/หน่วย'), 'the TOU standard rate must be quoted');
  assert.ok(home.includes('ส่วนลดเงินสด'), 'cash discount fields must exist');
  assert.ok(home.includes('หักจากราคาก่อนคิดดาวน์ ค่างวด และ TCO'));
});

test('Phase 2: the road trip card is one-way based with a round-trip switch and custom km', () => {
  const html = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  assert.ok(html.includes('data-trip-mode-group'), 'missing the trip-mode group');
  assert.match(html, /data-trip-mode value="round" checked/);
  assert.match(html, /data-trip-mode value="one"/);
  assert.ok(html.includes('ไป-กลับ (×2)'));
  assert.ok(html.includes('ขาเดียว'));
  assert.match(html, /data-trip-km inputmode="numeric" min="50" max="2000"/);
  assert.ok(html.includes('กำหนดระยะทางเอง (กม.)'));

  /* Route pills show the ONE-WAY distance, never the doubled one. */
  for (const [label, km] of [
    ['พัทยา', 150],
    ['เขาใหญ่', 180],
    ['หัวหิน', 200],
    ['เชียงใหม่', 700],
    ['ภูเก็ต', 850],
  ]) {
    assert.ok(
      html.includes(`${label} <span>${km} กม.</span>`),
      `${label} must show its one-way distance ${km} กม.`,
    );
  }
  /* The default /compare/ pair runs the หัวหิน trip, doubled. */
  assert.ok(html.includes('400 กม. (ไป-กลับ)'), 'Hua Hin round trip must read 400 กม.');
});

test('Phase 2: app.js wires every new control the templates ship', () => {
  for (const token of [
    'evCashDiscount',
    'iceCashDiscount',
    'electricityRate',
    'freeEvIns1',
    'freeWallbox',
    'compare-brand',
    'compare-same-budget',
    'data-reset-filters',
    'data-trip-mode',
    'data-trip-km',
    'data-down-baht',
    'ev-loan-rate',
    'ice-loan-rate',
  ]) {
    assert.ok(appJs.includes(token), `app.js must handle ${token}`);
  }
  /* The same-budget threshold lives in one shared place. */
  assert.ok(appJs.includes('sameBudget'));
});

/* ------------------------------------------------------------------ */
/* Milestone 6D (v6.2) — EV ชน EV + 1-click share card                */
/* ------------------------------------------------------------------ */

const PHASE3_DOLPHIN = vehicleData.evs.find((v) => v.slug === 'byd-dolphin');
const PHASE3_MG4 = vehicleData.evs.find((v) => v.slug === 'mg4-electric');
const COMPARE_PATH = 'compare/byd-dolphin-vs-toyota-yaris-ativ/index.html';

test('Phase 3: the home calculator switches between EV vs ICE and EV ชน EV', () => {
  const home = pages.get('index.html');
  assert.match(
    home,
    /<div class="mode-switcher" role="radiogroup" aria-label="โหมดการเปรียบเทียบ" data-compare-switcher>/,
    'the segmented mode control must open the calculator form',
  );
  assert.ok(home.includes('EV vs น้ำมัน / ไฮบริด'), 'the default mode is labelled in full');
  assert.ok(home.includes('EV ชน EV'), 'the EV-vs-EV mode is labelled in full');
  assert.match(
    home,
    /class="mode-btn is-active" role="radio" aria-checked="true" data-compare-mode="ev-ice">EV vs น้ำมัน \/ ไฮบริด</,
    'EV vs ICE is the active default',
  );
  assert.match(
    home,
    /class="mode-btn" role="radio" aria-checked="false" data-compare-mode="ev-ev">EV ชน EV</,
    'EV ชน EV starts unpressed',
  );
  assert.equal(
    (home.match(/data-compare-mode="ev-(ice|ev)"/g) || []).length,
    2,
    'exactly two mode buttons',
  );
  /* The switcher sits above the first vehicle selector. */
  assert.ok(
    home.indexOf('data-compare-switcher') < home.indexOf('id="ev-select"'),
    'the mode control comes before the car pickers',
  );

  /* A single EV-vs-ICE comparison page keeps one clean form: no dead switcher,
     no second EV picker, no EV-vs-EV promo. */
  const compare = pages.get(COMPARE_PATH);
  assert.ok(!compare.includes('data-compare-switcher'), 'no mode switcher on a fixed pair');
  assert.ok(!compare.includes('data-compare-mode='));
  assert.ok(!compare.includes('id="ev2-select"'));
  assert.ok(!compare.includes('id="free-ev2-ins1"'));
});

test('Phase 3: #ev2-select lists all 22 EVs and never defaults to the first car', () => {
  const home = pages.get('index.html');
  const select = home.match(/<select id="ev2-select"[\s\S]*?<\/select>/);
  assert.ok(select, 'the second EV picker ships in the static HTML');
  const options = [...select[0].matchAll(/<option value="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(options.length, vehicleData.evs.length, 'every EV is selectable as EV 2');
  assert.equal(new Set(options).size, options.length, 'no duplicate options');
  assert.deepEqual(
    [...options].sort(),
    vehicleData.evs.map((ev) => ev.slug).sort(),
    'the option list is the whole dataset',
  );

  const first = (home.match(/<select id="ev-select"[\s\S]*?<\/select>/)[0].match(/<option value="([^"]+)" selected/) || [])[1];
  const second = (select[0].match(/<option value="([^"]+)" selected/) || [])[1];
  assert.equal(first, 'byd-dolphin');
  assert.ok(second);
  assert.notEqual(first, second, 'the default pair is two different EVs');
  assert.equal(second, closestOtherEv(vehicleData.evs, first).slug, 'the closest-priced other EV');

  /* Hidden until the buyer switches mode, and it is a plain <select>. */
  assert.match(home, /<div class="field" data-ev2-field hidden>/);
  assert.match(home, /<label class="label" for="ev2-select">รถ EV คันที่ 2<\/label>/);
  assert.ok(home.includes('ระบบจะสลับให้อัตโนมัติ'), 'the self-comparison rule is explained');
  /* Both EV-only labels and hints exist for the mode switch to rewrite. */
  assert.ok(home.includes('data-label-ev-ev="รถ EV คันที่ 1"'));
  assert.ok(home.includes('data-label-ev-ev="ดอกเบี้ย EV คันที่ 1 (%)"'));
  assert.ok(home.includes('data-label-ev-ev="ดอกเบี้ย EV คันที่ 2 (%)"'));
  assert.ok(home.includes('for="free-ev2-ins1" data-promo-ev2 hidden'));
  assert.ok(home.includes('data-fuel-field'), 'the fuel override is scoped for hiding');
});

test('Phase 3: the PNG action joins the other three on / and every comparison page', () => {
  for (const path of ['index.html', COMPARE_PATH]) {
    const html = pages.get(path);
    assert.match(
      html,
      /<button class="btn btn-ghost" type="button" data-save-card id="btn-save-card">บันทึกภาพสรุป \(PNG\)<\/button>/,
      `${path} missing the PNG button`,
    );
    assert.equal((html.match(/id="btn-save-card"/g) || []).length, 1, `${path} has one save button`);
    const row = html.match(/<div class="btn-row">([\s\S]*?)<\/div>/);
    assert.ok(row, `${path} action row missing`);
    assert.equal((row[1].match(/<button /g) || []).length, 4, `${path} row holds four actions`);
    for (const token of ['data-share>', 'data-share-line', 'data-save-card', 'data-print']) {
      assert.ok(row[1].includes(token), `${path} row missing ${token}`);
    }
  }
});

test('Phase 3: the share card is a 1080 × 1350 Canvas 2D PNG with no external image', () => {
  assert.ok(appJs.includes('const SHARE_CARD = Object.freeze({ width: 1080, height: 1350, pad: 64 })'));
  assert.ok(appJs.includes('async function renderShareCardCanvas(result)'));
  assert.ok(appJs.includes('canvas.width = SHARE_CARD.width'));
  assert.ok(appJs.includes('canvas.height = SHARE_CARD.height'));
  assert.ok(appJs.includes("getContext('2d')"), 'a real Canvas 2D context');
  assert.ok(appJs.includes("canvas.toBlob((value) => resolve(value), 'image/png')"));
  assert.ok(appJs.includes("canvas.toDataURL('image/png')"), 'a data-URL fallback for old WebKit');
  assert.ok(appJs.includes('document.fonts.ready'), 'Thai webfonts are awaited');
  assert.ok(appJs.includes('1200'), 'the font wait is bounded, never blocking');
  assert.ok(appJs.includes("btn.dataset.lastCardStatus = 'ok'"));
  assert.ok(appJs.includes('btn.dataset.lastCardSize = `${SHARE_CARD.width}x${SHARE_CARD.height}`'));
  assert.ok(appJs.includes('บันทึกภาพแล้ว ✓'), 'the button confirms the download');
  assert.ok(
    appJs.includes('evsolarthai-${result.ev?.slug || \'car-1\'}-vs-${result.ice?.slug || \'car-2\'}.png'),
    'the file is named after the two cars',
  );
  assert.ok(appJs.includes('function initShareCard(getResult)'));
  assert.ok(appJs.includes('initShareCard(() => lastResult)'), 'wired inside the TCO controller');
  /* Vector + text only: an external <img> would taint the canvas and toBlob throws. */
  assert.ok(!appJs.includes('drawImage'), 'no image may be drawn onto the card');
  assert.ok(!/new Image\(/.test(appJs), 'no HTMLImageElement is created');
  /* The editorial blocks, in the order they are drawn. */
  for (const token of ['EVSolarThai', 'evsolarthai.com', 'ต้นทุนสะสมก่อนหักมูลค่าขายต่อ', 'ข้อมูลตลาดไทย 2026-12']) {
    assert.ok(appJs.includes(token), `card missing ${token}`);
  }
  assert.ok(appJs.includes('CARD_TEAL') && appJs.includes('CARD_AMBER'), 'teal + amber accents');
  assert.ok(appJs.includes('#F8FAF9') && appJs.includes('#E2E8F0'));
});

test('Phase 3: EV-vs-EV rendering never leaks fuel wording', () => {
  const result = calcEvVsEv(PHASE3_DOLPHIN, PHASE3_MG4, {
    annualKm: 15000,
    years: 10,
    paymentMode: 'loan',
    freeEvIns1: true,
    freeEv2Ins1: true,
    freeWallbox: true,
    evCashDiscount: 20000,
  });
  const fragments = {
    verdict: verdictInner(result),
    summary: compareSummary(result),
    table: tcoTable(result),
    assumptions: assumptionsInner(result),
    trip: roadTripEvVsEvInner(result, { routeId: 'chiangmai' }),
    range: rangeCard(result),
    bar: mobileVerdictInner(result),
    line: lineSummary(result, 'https://evsolarthai.com/'),
  };
  for (const [name, html] of Object.entries(fragments)) {
    assert.ok(!html.includes('น้ำมัน'), `${name} leaked "น้ำมัน"`);
    assert.ok(!html.includes('ไฮบริด'), `${name} leaked "ไฮบริด"`);
    assert.ok(!html.includes('ICE'), `${name} leaked "ICE"`);
  }
  assert.ok(fragments.verdict.includes('BYD Dolphin'));
  assert.ok(fragments.verdict.includes('MG4 Electric'));
  assert.ok(fragments.verdict.includes('EV ชน EV'));
  assert.ok(fragments.verdict.includes('hero-metrics'));
  assert.equal((fragments.verdict.match(/class="hero-metric"/g) || []).length, 3, 'still three KPIs');
  assert.ok(fragments.verdict.includes('วิ่งจริง &amp; ชาร์จ DC') || fragments.verdict.includes('วิ่งจริง & ชาร์จ DC'));
  assert.ok(fragments.table.includes('EV 1') && fragments.table.includes('EV 2'));
  assert.ok(fragments.table.includes('diff-ev') || fragments.table.includes('diff-ice') || fragments.table.includes('diff-tie'));
  assert.ok(fragments.table.includes('ค่าไฟ ต่อปี'));
  assert.ok(fragments.assumptions.includes('EV 1') && fragments.assumptions.includes('EV 2'));
  assert.ok(fragments.line.startsWith('สรุปตัดสินใจ (EV ชน EV)'));
  assert.ok(fragments.line.includes('วิ่งจริง:'));
  assert.ok(fragments.bar.includes('ดูผลเต็ม'));
  /* Nothing the browser re-renders may print a broken number either. */
  for (const [name, html] of Object.entries(fragments)) {
    assert.ok(!/NaN|undefined|Infinity/.test(html), `${name} printed a broken number`);
  }
});

test('Phase 3: the EV-vs-EV road trip card compares both cars side by side', () => {
  const result = calcEvVsEv(PHASE3_DOLPHIN, PHASE3_MG4, { years: 10 });
  const html = roadTripEvVsEvInner(result, { routeId: 'chiangmai' });
  assert.ok(html.includes('จำลองทริปออกต่างจังหวัดจริง · EV ชน EV'));
  assert.ok(html.includes('BYD Dolphin') && html.includes('MG4 Electric'));
  for (const label of ['จุดแวะชาร์จ DC', 'เวลาชาร์จรวม', 'ค่าไฟทริปนี้', 'วิ่งจริงต่อการชาร์จ', 'ใครได้เปรียบบนทริปนี้']) {
    assert.ok(html.includes(label), `trip card missing ${label}`);
  }
  assert.ok(!html.includes('ค่าน้ำมัน'));
  assert.equal((html.match(/data-route-btn=/g) || []).length, THAI_ROAD_TRIPS.length);
  assert.ok(html.includes('data-trip-mode') && html.includes('data-trip-km'));
  assert.ok(html.includes('1,400 กม. (ไป-กลับ)'));

  const oneWay = roadTripEvVsEvInner(result, { routeId: 'chiangmai', roundTrip: false });
  assert.ok(oneWay.includes('700 กม. (ขาเดียว)'));
  const custom = roadTripEvVsEvInner(result, { routeId: 'chiangmai', customKm: 400 });
  assert.ok(custom.includes('800 กม. (ไป-กลับ)'));

  /* The card shell keeps the same id/route hooks app.js already drives. */
  const shell = createUi(UI_CTX).roadTripCard(result, 'chiangmai');
  assert.match(shell, /<div class="card road-trip" id="tco-roadtrip" data-route="chiangmai">/);
  assert.ok(shell.includes('EV ชน EV'));
});

test('Phase 3: no duplicate element ids on / or a comparison page', () => {
  for (const path of ['index.html', COMPARE_PATH]) {
    const ids = [...pages.get(path).matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    assert.ok(ids.length > 20, `${path} must expose its hooks`);
    const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
    assert.equal(new Set(ids).size, ids.length, `${path} duplicate ids: ${duplicates.join(', ')}`);
  }
  const home = pages.get('index.html');
  for (const id of ['btn-save-card', 'ev2-select', 'free-ev2-ins1', 'tco-chart-mini', 'tco-chart']) {
    assert.equal((home.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `${id} must be unique`);
  }
});

test('Phase 3: #ev2-select inherits the single chevron and no engine arrow', () => {
  assert.equal(
    (css.match(/background-image: url\("data:image\/svg\+xml/g) || []).length,
    1,
    'exactly one SVG chevron in the whole sheet',
  );
  assert.ok(css.includes('select::picker-icon'));
  assert.ok(css.includes('select::-webkit-details-marker'));
  assert.ok(css.includes('select::-ms-expand'));
  assert.ok(css.includes('appearance: none !important'));
  assert.ok(!/#ev2-select/.test(css), 'the second picker reuses the shared select rule');
  assert.ok(!/#ev-select/.test(css), 'so does the first');
  assert.match(pages.get('index.html'), /<select id="ev2-select" name="ev2">/);
});

test('Phase 3: Tab 2 assumptions quote both EVs instead of a fuel price', () => {
  const result = calcEvVsEv(PHASE3_DOLPHIN, PHASE3_MG4, { years: 10, electricityRate: 6.5, freeWallbox: true });
  const html = assumptionsInner(result);
  assert.ok(html.includes('EV 1') && html.includes('EV 2'));
  assert.ok(html.includes('อัตราสิ้นเปลืองที่ใช้'));
  assert.ok(html.includes(formatNumber(PHASE3_DOLPHIN.efficiencyKwhPer100km, 1)));
  assert.ok(html.includes(formatNumber(PHASE3_MG4.efficiencyKwhPer100km, 1)));
  assert.ok(html.includes('฿6.50/หน่วย'), 'the typed electricity rate is quoted');
  assert.ok(html.includes('กรอกเองในใบเสนอราคา'));
  assert.ok(html.includes('ฟรี Wallbox + ติดตั้ง'));
  assert.ok(!html.includes('ราคาน้ำมัน'), 'no fuel line in EV-vs-EV mode');
  assert.ok(!html.includes('รถน้ำมัน/ไฮบริด 1,200'), 'no fuel road-tax line either');
});

test('Phase 3: the mode, the second EV and both promos persist in the URL', () => {  for (const token of [
    "state.mode === 'ev2' ? 'ev-ev' : 'ev-ice'",
    'calcEvVsEv(',
    'closestOtherEv(',
    'ensureDistinctEv2(',
    'roadTripEvVsEvInner(',
    'data-label-ev-ev',
    'data-calc-mode',
    "mode: pick.evEv ? 'ev2' : ''",
    "ev2: pick.evEv ? pick.ice.slug : ''",
    "fins2: pick.evEv && pick.freeEv2Ins1 ? '1' : ''",
    'fuelField.hidden = evEv',
    'hevBtn.hidden = true',
    'ev2Field.hidden = !evEv',
    'iceField.hidden = evEv',
  ]) {
    assert.ok(appJs.includes(token), `app.js missing ${token}`);
  }
  assert.ok(appJs.includes('calcEvVsEv(pick.ev, pick.ice'), 'the live renderer picks the engine');
  assert.ok(appJs.includes('ev2InterestRate: pick.iceRate'));
  assert.ok(appJs.includes('ev2CashDiscount: pick.overrides.iceCashDiscount'));
});

test('Phase 3: every DOM hook app.js queries is rendered by some page', () => {
  /* The seven pages that boot a calculator — the only ones app.js wires. */
  const calculatorPages = [
    'index.html',
    COMPARE_PATH,
    'dc-charge/index.html',
    'ev-charging-tou/index.html',
    'used-ev/index.html',
    'solar-roi/index.html',
    'compare/index.html',
  ];
  const ids = new Set();
  for (const path of calculatorPages) {
    for (const match of pages.get(path).matchAll(/\sid="([^"]+)"/g)) ids.add(match[1]);
  }
  const queried = new Set([...appJs.matchAll(/\$\('#([a-z0-9-]+)'/gi)].map((match) => match[1]));
  assert.ok(queried.size > 30, 'app.js really does query the calculators');
  for (const id of queried) {
    assert.ok(ids.has(id), `app.js queries #${id} but no calculator page renders it`);
  }
  /* And the mode-switcher hooks the Phase-3 code binds to. */
  const home = pages.get('index.html');
  for (const attr of [
    'data-compare-switcher',
    'data-compare-mode',
    'data-label-ev-ev',
    'data-label-ev-ice',
    'data-promo-note',
    'data-ice-field',
    'data-ev2-field',
    'data-fuel-field',
    'data-save-card',
    'data-legend-a',
    'data-legend-b',
  ]) {
    assert.ok(home.includes(attr), `home missing ${attr}`);
  }
});
