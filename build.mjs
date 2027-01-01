#!/usr/bin/env node
/**
 * build.mjs — zero-dependency static site generator for EVSolarThai.
 *
 * Emits into dist/:
 *   /                                     home hub + EV vs ICE calculator
 *   /dc-charge/                           DC charging network comparator
 *   /ev-charging-tou/                     charging cost calculator
 *   /used-ev/                             used EV & battery SoH calculator
 *   /solar-roi/                           solar + EV ROI calculator
 *   /compare/                             filterable directory (22 EV × 23 ICE = 506 pairs)
 *   /compare/<ev>-vs-<ice>/               506 pre-rendered SEO pages (indexable subset in sitemap)
 *   /guides/ + 5 guides                    Thai long-form buyer guides
 *   /sitemap.xml, /robots.txt, /assets/* (incl. assets/images/*.jpg heroes)
 */
import { mkdir, writeFile, readFile, copyFile, rm, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createUi } from './src/ui.mjs';
import { createPages } from './src/pages.mjs';
import { createGuides, GUIDE_SLUGS } from './src/guides.mjs';
import { isIndexablePair } from './src/calc.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, 'dist');
const BUILD_START = Date.now();

const vehicles = JSON.parse(await readFile(join(ROOT, 'data', 'vehicles.json'), 'utf8'));
const monetization = JSON.parse(await readFile(join(ROOT, 'data', 'monetization.json'), 'utf8'));

const EVS = vehicles.evs;
const ICES = vehicles.ices;
const SITE = (monetization.siteUrl || 'https://evsolarthai.com').replace(/\/+$/, '');
const SITE_NAME = monetization.siteName || 'EVSolarThai';

/**
 * "" for a root .com domain, "/ev-solar-thai" for GitHub Pages project pages.
 * Never has a trailing slash, so `${BASE_PATH}/compare/` is always clean.
 * `BASE_PATH=""` (empty env value) overrides the config and rebuilds for a root domain.
 */
function normalizeBasePath(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '/') return '';
  return `/${raw.replace(/^\/+/, '').replace(/\/+$/, '')}`;
}

const BASE_PATH = normalizeBasePath(
  process.env.BASE_PATH ?? monetization.basePath ?? new URL(SITE).pathname,
);
/** Absolute URL prefix for canonical/og/sitemap — never duplicates the base path. */
const SITE_BASE = BASE_PATH && !SITE.endsWith(BASE_PATH) ? `${SITE}${BASE_PATH}` : SITE;

const ctx = {
  EVS,
  ICES,
  SITE,
  SITE_BASE,
  BASE_PATH,
  SITE_NAME,
  SITE_URL: SITE_BASE,
  ADSENSE: (monetization.adsenseClient || '').trim(),
  googleSiteVerification: (monetization.googleSiteVerification || '').trim(),
  gaMeasurementId: (monetization.gaMeasurementId || '').trim(),
  META: vehicles.meta,
  YEAR: new Date().getFullYear(),
  monetization,
};

const ui = createUi(ctx);
const pages = createPages(ctx, ui);
const guides = createGuides(ctx, ui);

const urls = [];
const written = [];

async function writePage(relPath, html, { includeInSitemap = true } = {}) {
  if (/\bundefined\b/.test(html)) {
    throw new Error(`Found "undefined" in generated HTML: ${relPath}`);
  }
  if (/\bNaN\b/.test(html)) {
    throw new Error(`Found "NaN" in generated HTML: ${relPath}`);
  }
  const file = join(DIST, relPath);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, html, 'utf8');
  written.push(relPath);
  if (includeInSitemap) {
    urls.push(relPath === 'index.html' ? '/' : `/${relPath.replace(/index\.html$/, '')}`);
  }
}

function sitemap() {
  const entries = urls
    .map((u) => {
      const priority =
        u === '/'
          ? '1.0'
          : u === '/compare/' ||
              u === '/guides/' ||
              u === '/dc-charge/' ||
              u === '/used-ev/'
            ? '0.9'
            : u.startsWith('/compare/')
              ? '0.7'
              : '0.8';
      return `  <url>\n    <loc>${SITE_BASE}${u}</loc>\n    <changefreq>${u === '/' ? 'weekly' : 'monthly'}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

function robots() {
  return `# ${SITE_NAME}\nUser-agent: *\nAllow: /\n\nSitemap: ${SITE_BASE}/sitemap.xml\n`;
}

function adsTxtContent(adsenseClient) {
  const raw = String(adsenseClient || '').trim();
  if (!raw) return '';
  const pubId = raw.replace(/^ca-/i, '');
  if (!pubId) return '';
  return `google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`;
}

/** A base path joined twice (`/ev-solar-thai/ev-solar-thai/`) breaks every link — fail loudly. */
function assertCleanUrls() {
  const protocol = (SITE.match(/^https?:\/\//) || [''])[0].length;
  const doubled = [`${SITE_BASE}/`, `${SITE_BASE}${urls[0] || '/'}`].find(
    (url) => url.slice(protocol).includes('//'),
  );
  if (doubled) throw new Error(`Double slash in absolute URL: ${doubled}`);
  if (BASE_PATH && SITE_BASE.slice(protocol).includes(`${BASE_PATH}${BASE_PATH}`)) {
    throw new Error(`basePath applied twice in siteUrl: ${SITE_BASE}`);
  }
}

/** Recursive copy so `assets/images/<any depth>/*.jpg` reaches `dist/assets/images/`. */
async function copyDir(srcDir, destDir) {
  if (!existsSync(srcDir)) return;
  await mkdir(destDir, { recursive: true });
  for (const entry of await readdir(srcDir, { withFileTypes: true })) {
    const from = join(srcDir, entry.name);
    const to = join(destDir, entry.name);
    if (entry.isDirectory()) await copyDir(from, to);
    else if (entry.isFile()) await copyFile(from, to);
  }
}

async function copyAssets() {
  await mkdir(join(DIST, 'assets'), { recursive: true });
  await copyFile(join(ROOT, 'assets', 'style.css'), join(DIST, 'assets', 'style.css'));
  await copyFile(join(ROOT, 'assets', 'app.js'), join(DIST, 'assets', 'app.js'));
  await copyFile(join(ROOT, 'src', 'calc.mjs'), join(DIST, 'assets', 'calc.mjs'));
  await copyFile(join(ROOT, 'src', 'view.mjs'), join(DIST, 'assets', 'view.mjs'));
  await copyDir(join(ROOT, 'assets', 'images'), join(DIST, 'assets', 'images'));
  await writeFile(join(DIST, 'assets', 'og-default.svg'), ogImage(), 'utf8');
}

function ogImage() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
  <rect width="1200" height="630" fill="#FAF9F6"/>
  <rect x="64" y="76" width="1072" height="478" rx="18" fill="#FFFFFF" stroke="#E5E7EB" stroke-width="2"/>
  <circle cx="152" cy="178" r="30" fill="#0F766E"/>
  <path d="M162 158 148 180h10l-3 16 15-22h-10z" fill="#ffffff"/>
  <text x="200" y="190" font-family="Plus Jakarta Sans, IBM Plex Sans Thai, sans-serif" font-size="30" font-weight="700" fill="#111827">EVSolarThai</text>
  <text x="112" y="300" font-family="IBM Plex Sans Thai, Plus Jakarta Sans, sans-serif" font-size="52" font-weight="700" fill="#111827">EV คุ้มจริงไหม? ดูต้นทุนรวม 5–10 ปี</text>
  <text x="112" y="366" font-family="IBM Plex Sans Thai, sans-serif" font-size="28" fill="#4B5563">ค่างวด · ค่าไฟ TOU · ค่าเสื่อม · จุดคุ้มทุน</text>
  <text x="112" y="436" font-family="Plus Jakarta Sans, sans-serif" font-size="23" font-weight="600" fill="#0F766E">${EVS.length * ICES.length} คู่เปรียบเทียบ · ฟรี · ไม่ต้องสมัคร</text>
  <rect x="112" y="470" width="112" height="4" rx="2" fill="#0F766E"/>
</svg>
`;
}

async function countHtml(dir) {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += await countHtml(full);
    else if (entry.name.endsWith('.html')) total += 1;
  }
  return total;
}

async function main() {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });

  await writePage('index.html', pages.home());
  await writePage('dc-charge/index.html', pages.dcCharge());
  await writePage('ev-charging-tou/index.html', pages.charging());
  await writePage('used-ev/index.html', pages.usedEv());
  await writePage('solar-roi/index.html', pages.solar());
  await writePage('about/index.html', pages.about());
  await writePage('privacy/index.html', pages.privacy());
  await writePage('compare/index.html', pages.compareIndex());

  let indexablePairs = 0;
  let noindexPairs = 0;
  for (let evIndex = 0; evIndex < EVS.length; evIndex += 1) {
    for (let iceIndex = 0; iceIndex < ICES.length; iceIndex += 1) {
      const ev = EVS[evIndex];
      const ice = ICES[iceIndex];
      const indexable = isIndexablePair(ev, ice);
      if (indexable) indexablePairs += 1;
      else noindexPairs += 1;
      await writePage(
        `compare/${ev.slug}-vs-${ice.slug}/index.html`,
        pages.compareDetail(ev, ice, evIndex, iceIndex),
        { includeInSitemap: indexable },
      );
    }
  }

  await writePage('guides/index.html', guides.index());
  for (const slug of GUIDE_SLUGS) {
    const render = guides.bySlug[slug];
    if (typeof render !== 'function') throw new Error(`Missing guide renderer: ${slug}`);
    await writePage(`guides/${slug}/index.html`, render());
  }

  await copyAssets();
  await writeFile(join(DIST, 'sitemap.xml'), sitemap(), 'utf8');
  await writeFile(join(DIST, 'robots.txt'), robots(), 'utf8');
  const adsTxt = adsTxtContent(ctx.ADSENSE);
  if (adsTxt) {
    await writeFile(join(DIST, 'ads.txt'), adsTxt, 'utf8');
  }
  const hostname = new URL(SITE).hostname;
  if (hostname && !hostname.endsWith('.github.io')) {
    await writeFile(join(DIST, 'CNAME'), `${hostname}\n`, 'utf8');
  }

  const htmlCount = await countHtml(DIST);
  const elapsed = Date.now() - BUILD_START;

  // 9 hubs: home, dc-charge, charging, used-ev, solar, about, privacy, compare directory, guides hub.
  const expectedPages = 9 + GUIDE_SLUGS.length + EVS.length * ICES.length;
  const expectedSitemapUrls = 9 + GUIDE_SLUGS.length + indexablePairs;
  if (htmlCount !== expectedPages) throw new Error(`Expected ${expectedPages} HTML pages, found ${htmlCount}`);
  if (urls.length !== expectedSitemapUrls) {
    throw new Error(`Expected ${expectedSitemapUrls} sitemap URLs, found ${urls.length}`);
  }
  assertCleanUrls();

  const sitemapStat = await stat(join(DIST, 'sitemap.xml'));
  console.log(
    `[build] ${htmlCount} HTML pages · ${urls.length} sitemap URLs (${indexablePairs} indexable pairs, ${noindexPairs} noindex) · sitemap ${sitemapStat.size} bytes · ${elapsed} ms`,
  );
  console.log(`[build] site: ${SITE_BASE}/ · base path: ${BASE_PATH || '(root)'}`);
  console.log(`[build] output: ${relative(ROOT, DIST)}`);
}

await main();
