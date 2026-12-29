import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calcEvVsIce } from '../src/calc.mjs';
import { cashflowBar, compareSummary, roadTripInner, lineSummary } from '../src/view.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = join(ROOT, 'dist');
const SITE = 'https://lezimx.github.io/ev-solar-thai';
const EXPECTED_PAIRS = 12 * 10;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{FE0F}]/u;

/** @type {Map<string,string>} relative posix path -> html */
const pages = new Map();
let buildStdout = '';
let sitemap = '';
let robots = '';
let css = '';
let appJs = '';
const vehicleData = JSON.parse(await readFile(join(ROOT, 'data', 'vehicles.json'), 'utf8'));
const monetization = JSON.parse(await readFile(join(ROOT, 'data', 'monetization.json'), 'utf8'));
const allCtaUrlsEmpty = Object.values(monetization.ctaLinks || {}).every(
  (link) => !String(link?.url || '').trim(),
);

/** Deployment prefix ("/ev-solar-thai" on GitHub Pages, "" on a root domain). */
const BASE = String(monetization.basePath || '').replace(/\/+$/, '');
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

test('build exits 0 and reports 124 pages', () => {
  assert.match(buildStdout, /124 HTML pages/);
  assert.match(buildStdout, /124 sitemap URLs/);
  assert.match(buildStdout, new RegExp(`base path: ${BASE}`), 'build must report the deployment base path');
});

test('dist contains all 124 pages: 4 hubs + 120 comparisons', () => {
  assert.equal(pages.size, 124);
  assert.ok(pages.has('index.html'));
  assert.ok(pages.has('ev-charging-tou/index.html'));
  assert.ok(pages.has('solar-roi/index.html'));
  assert.ok(pages.has('compare/index.html'));
  assert.equal(comparePages().length, EXPECTED_PAIRS);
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

test('sitemap.xml is valid and lists exactly 124 absolute URLs', () => {
  assert.ok(sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);

  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locs.length, 124);
  assert.equal(new Set(locs).size, 124, 'sitemap URLs must be unique');
  locs.forEach((loc) => {
    assert.ok(loc.startsWith(SITE), `non-absolute loc: ${loc}`);
    assert.ok(loc.startsWith(`${SITE}/`), `loc must live under the base path: ${loc}`);
    assert.ok(!loc.slice('https://'.length).includes('//'), `double slash in loc: ${loc}`);
  });
  assert.match(sitemap, /<loc>https:\/\/lezimx\.github\.io\/ev-solar-thai\/<\/loc>/);

  const paths = locs.map((loc) => loc.slice(SITE.length));
  for (const expected of ['/', '/ev-charging-tou/', '/solar-roi/', '/compare/']) {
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

test('embedded vehicle data is valid JSON with 12 EVs and 10 ICEs', () => {
  const html = pages.get('index.html');
  const match = html.match(/<script type="application\/json" id="vehicle-data">([\s\S]*?)<\/script>/);
  assert.ok(match, 'vehicle-data script missing on home');
  const data = JSON.parse(match[1]);
  assert.equal(data.evs.length, 12);
  assert.equal(data.ices.length, 10);
});

/* ------------------------------------------------------------------ */
/* pre-rendered content / calculators                                 */
/* ------------------------------------------------------------------ */

test('comparison pages pre-render the 40 km/day and 80 km/day summary table', () => {
  const sample = pages.get('compare/neta-v-ii-vs-mitsubishi-xpander/index.html');
  assert.ok(sample.includes('40 กม./วัน'));
  assert.ok(sample.includes('80 กม./วัน'));
  assert.ok(sample.includes('29,200 กม.'));
  assert.ok(sample.includes('14,600 กม.'));
  assert.match(sample, /สรุปผลสำเร็จรูป: NETA V-II vs Mitsubishi Xpander/);
  assert.match(sample, /data-ev-slug="neta-v-ii"/);
  assert.match(sample, /data-ice-slug="mitsubishi-xpander"/);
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

test('compare directory lists all 120 pairs and exposes filter controls', () => {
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
    assert.ok(html.includes('ดอกเบี้ยแบบ flat rate'));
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
    'คอนโด / ชาร์จตู้สาธารณะเป็นหลัก',
  ]) {
    assert.ok(home.includes(label), `missing lifestyle option: ${label}`);
  }
  assert.ok(!home.includes('ผสม (แนะนำ)'), 'generic mix label must be gone');
  assert.ok(home.includes('25,000') && home.includes('15,000'), 'setup costs must be visible');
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
      'evInsurance',
      'iceInsurance',
      'fuelPrice',
      'homeSetupCost',
      'evResale',
      'iceResale',
    ]) {
      assert.ok(overrides.includes(key), `${path} missing override ${key}`);
    }
    assert.ok(html.includes('data-reset-overrides'));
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
  assert.equal(targets.length, 121);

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

test('home and all 120 comparison pages ship the three accessible result tabs', () => {
  const targets = [['index.html', pages.get('index.html')], ...comparePages()];
  assert.equal(targets.length, 121);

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

test('canonical, Open Graph, asset and body URLs carry the GitHub Pages base path', () => {
  assert.equal(BASE, '/ev-solar-thai');
  const home = pages.get('index.html');
  for (const expected of [
    `<link rel="canonical" href="${SITE}/">`,
    `<meta property="og:url" content="${SITE}/">`,
    `<meta property="og:image" content="${SITE}/assets/og-default.svg">`,
    `<link rel="stylesheet" href="${BASE}/assets/style.css">`,
    `<script type="module" src="${BASE}/assets/app.js">`,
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

test('home and all 120 comparison pages pre-render the road trip simulator', () => {
  const targets = [['index.html', pages.get('index.html')], ...comparePages()];
  assert.equal(targets.length, 121);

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
  assert.ok(cma.includes('แวะชาร์จ 3 ครั้ง'), 'Chiang Mai needs three DC stops');
  assert.ok(cma.includes('3 ครั้ง · 108 นาที'), 'stop count and total charge time must be named');
  assert.ok(cma.includes('กทม. – เชียงใหม่ (เที่ยวเดียว)'));
  assert.ok(cma.includes('700 กม.'));

  const pattaya = roadTripInner(result, { routeId: 'pattaya' });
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
  assert.match(
    home,
    /<button class="hev-switch" type="button" data-switch-hev data-hev-target="honda-city-ehev">/,
    'home must offer the closest-priced hybrid',
  );
  assert.ok(home.includes('เทียบไฮบริดงบใกล้กัน: <span data-hev-name>Honda City e:HEV</span>'));

  const compare = pages.get('compare/byd-dolphin-vs-toyota-yaris-ativ/index.html');
  assert.match(
    compare,
    new RegExp(
      `<a class="hev-switch" data-switch-hev data-hev-link href="${BASE}/compare/byd-dolphin-vs-honda-city-ehev/">`,
    ),
    'a fixed pair links to the matching HEV comparison page',
  );

  const alreadyHybrid = pages.get('compare/byd-dolphin-vs-honda-city-ehev/index.html');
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
    assert.ok(home.includes(`class="tool-link" href="${withBase('/compare/')}"`));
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
  assert.ok(!EMOJI.test(appJs), 'client script contains an emoji');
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
  for (const [path, html] of pages) {
    const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    scripts.forEach((src) => {
      assert.ok(
        src.startsWith(`${BASE}/assets/`),
        `unexpected external script in ${path}: ${src}`,
      );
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
