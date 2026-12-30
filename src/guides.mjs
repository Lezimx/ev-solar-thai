/**
 * guides.mjs — Thai long-form buyer guides (v4 Wave 1).
 *
 * Four high-intent SEO guides plus the /guides/ hub. Every number that can be
 * computed comes from src/calc.mjs at build time, so the articles can never
 * drift away from the calculators they link to.
 *
 * Editorial rules kept identical to the comparison pages: one h1 per page,
 * tabular numbers, no emoji, no minus sign (U+2212), and monetisation CTA
 * slots that collapse when data/monetization.json has no URL.
 */
import {
  BATTERY,
  calcChargingCost,
  calcEvVsIce,
  calcSolarRoi,
  DC_CHARGE_LOSS,
  evDc20to80Min,
  evRealWorldRangeKm,
  formatNumber,
  FUEL_PRICES,
  HOME_CHARGE_EFFICIENCY,
  RESALE,
  SOLAR,
  TARIFFS,
  USED_EV_DEFAULTS,
  resaleCurve,
} from './calc.mjs';
import {
  esc,
  THB,
  km,
  jsonLd,
  createLinker,
  EDITORIAL_IMAGES,
  EDITORIAL_SIZE,
} from './ui.mjs';
import { savingsPhrase } from './view.mjs';

const PUBLISHED = '2026-12-30';

/** The car every worked example uses — a mid-pack Thai 2025–2026 EV. */
const EXAMPLE_EV_SLUG = 'geely-ex5';

export const GUIDE_CATALOG = Object.freeze([
  Object.freeze({
    slug: 'tou-meter-guide',
    tag: 'ค่าไฟ',
    title: 'ขอมิเตอร์ TOU ให้คุ้ม: ค่าใช้จ่าย ขั้นตอน และตารางค่าไฟ',
    blurb: 'MEA/PEA ขออย่างไร ใช้เวลากี่วัน และชาร์จข้ามคืนประหยัดจริงเท่าไร',
    minutes: 8,
  }),
  Object.freeze({
    slug: 'dc-charging-networks-thailand',
    tag: 'ชาร์จสาธารณะ',
    title: 'เทียบค่าชาร์จ DC ทุกค่ายในไทยก่อนออกทริป',
    blurb: 'PluZ, VOLTA, Elexa, ReverSharger, Tesla Supercharger, EA Anywhere พร้อมค่าชาร์จต่อ 100 กม.',
    minutes: 7,
  }),
  Object.freeze({
    slug: 'solar-roof-ev-sizing',
    tag: 'โซลาร์',
    title: 'เลือกโซลาร์รูฟ 3 / 5 / 10 kW ให้พอดีกับบ้านที่มี EV',
    blurb: 'ผลิตได้กี่หน่วยต่อวัน ชาร์จ EV ได้กี่กิโลเมตร และคืนทุนกี่ปี',
    minutes: 9,
  }),
  Object.freeze({
    slug: 'used-ev-buying-guide',
    tag: 'มือสอง',
    title: 'ซื้อ EV มือสอง: เช็ก SoH วารันตี และราคาที่ควรจ่าย',
    blurb: 'เช็กลิสต์ก่อนจ่ายเงิน ตรวจสุขภาพแบตด้วย OBD และราคาตลาดที่สมเหตุสมผล',
    minutes: 10,
  }),
  Object.freeze({
    slug: 'ev-insurance-guide',
    tag: 'ประกัน',
    title: 'ประกันรถ EV ในไทย: ทำไมเบี้ยแพง เช็กแบต และลดเบี้ยปีที่ 2',
    blurb: 'ค่าเสียหายส่วนแรก ทุนประกัน และการหักค่าเสื่อมแบตตามปี พร้อมตารางเทียบเบี้ย EV กับรถน้ำมัน',
    minutes: 9,
  }),
]);

/**
 * The three guides the home page features. Insurance, the home meter and DC
 * networks are the questions a Thai buyer hits first, so the home page shows
 * those three and links to the other two from /guides/.
 */
export const HOME_GUIDE_SLUGS = Object.freeze([
  'ev-insurance-guide',
  'tou-meter-guide',
  'dc-charging-networks-thailand',
]);

export const GUIDE_SLUGS = Object.freeze(GUIDE_CATALOG.map((guide) => guide.slug));

/**
 * Each guide reuses the editorial shot of the calculator it supports, so the
 * card, the article cover and the tool hero all look like one series.
 */
const GUIDE_IMAGES = Object.freeze({
  'tou-meter-guide': EDITORIAL_IMAGES.touMeter,
  'dc-charging-networks-thailand': EDITORIAL_IMAGES.dcCharge,
  'solar-roof-ev-sizing': EDITORIAL_IMAGES.solarEv,
  'used-ev-buying-guide': EDITORIAL_IMAGES.usedEv,
  'ev-insurance-guide': EDITORIAL_IMAGES.evInsurance,
});

/** Lazy 16:9 cover for a guide card. */
function coverThumb(link, image) {
  return `<span class="guide-cover"><img src="${link(`/assets/images/${image.file}`)}" alt="${esc(image.alt)}" width="${EDITORIAL_SIZE.width}" height="${EDITORIAL_SIZE.height}" loading="lazy" decoding="async"></span>`;
}

/** 16:9 cover at the top of the article; lazy like every other cover image. */
function coverFigure(link, image) {
  return `<figure class="article-cover">
          <img src="${link(`/assets/images/${image.file}`)}" alt="${esc(image.alt)}" width="${EDITORIAL_SIZE.width}" height="${EDITORIAL_SIZE.height}" loading="lazy" decoding="async">
        </figure>`;
}

/**
 * DC fast-charge networks in Thailand. Prices are the sticker / in-app range at
 * the end of 2026 — owners must re-check in the app, promos move every quarter.
 */
const DC_NETWORKS = Object.freeze([
  Object.freeze({
    name: 'PTT EV Station PluZ',
    operator: 'OR (ปตท.)',
    power: '50–200 kW',
    low: 7,
    high: 7.5,
    note: 'จำนวนจุดมากที่สุดตามปั๊มน้ำมัน เหมาะกับทริปต่างจังหวัด',
  }),
  Object.freeze({
    name: 'PEA VOLTA',
    operator: 'การไฟฟ้าส่วนภูมิภาค',
    power: '50–150 kW',
    low: 6.5,
    high: 7.5,
    note: 'ครอบคลุมหัวเมืองใหญ่และทางหลวงสายหลัก',
  }),
  Object.freeze({
    name: 'Elexa',
    operator: 'กฟผ. (EGAT)',
    power: '50–120 kW',
    low: 6.5,
    high: 7.5,
    note: 'เน้นกรุงเทพฯ ปริมณฑล ราคากลางวันและกลางคืนต่างกัน',
  }),
  Object.freeze({
    name: 'ReverSharger',
    operator: 'Rever Automotive (BYD)',
    power: '60–120 kW',
    low: 7,
    high: 7.5,
    note: 'รถยี่ห้ออื่นใช้ได้ แต่มักมีโปรเฉพาะเจ้าของ BYD',
  }),
  Object.freeze({
    name: 'Tesla Supercharger',
    operator: 'Tesla',
    power: '120–250 kW',
    low: 8.5,
    high: 9,
    note: 'เร็วที่สุดในตลาด แต่จุดน้อยและค่าไฟสูงที่สุด',
  }),
  Object.freeze({
    name: 'EA Anywhere',
    operator: 'Energy Absolute',
    power: '50–120 kW',
    low: 7.5,
    high: 8.5,
    note: 'หัวชาร์จต่อสถานีเยอะ ลดคิวช่วงวันหยุดยาว',
  }),
]);

/* ------------------------------------------------------------------ */
/* markup helpers                                                     */
/* ------------------------------------------------------------------ */

const p = (html) => `<p>${html}</p>`;

const ul = (items) =>
  `<ul class="assumption-list">${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;

const ol = (items) =>
  `<ol class="step-list">${items.map((item) => `<li>${item}</li>`).join('')}</ol>`;

const table = ({ caption = '', head, rows }) => `<div class="table-wrap">
        <table class="data-table">
          ${caption ? `<caption>${caption}</caption>` : ''}
          <thead><tr>${head.map((cell) => `<th scope="col">${cell}</th>`).join('')}</tr></thead>
          <tbody>
            ${rows
              .map(
                (cells) =>
                  `<tr>${cells
                    .map((cell, index) =>
                      index === 0
                        ? `<th scope="row" class="row-label">${cell}</th>`
                        : `<td>${cell}</td>`,
                    )
                    .join('')}</tr>`,
              )
              .join('\n            ')}
          </tbody>
        </table>
      </div>`;

const sectionBlock = ({ id, title, body }) =>
  `<section class="guide-section" id="${id}">
          <h2>${title}</h2>
          ${body}
        </section>`;

const faqBlock = (faqs, heading = 'คำถามที่พบบ่อย') => `<div class="card faq">
      <h2 class="card-title">${esc(heading)}</h2>
      ${faqs
        .map(
          (item, index) => `<details${index === 0 ? ' open' : ''}>
        <summary>${esc(item.q)}</summary>
        <p>${esc(item.a)}</p>
      </details>`,
        )
        .join('\n      ')}
    </div>`;

/**
 * The mobile-first takeaway box every guide opens with: three or four plain-Thai
 * facts plus the link to the calculator that owns the numbers.
 */
const tldrBlock = ({ items, href = '', label = '' }) => `<div class="guide-tldr">
      <h2>สรุปสั้น ๆ ก่อนอ่าน</h2>
      ${ul(items)}
      ${
        href
          ? `<p class="guide-tldr-cta"><a href="${href}">${label}</a></p>`
          : ''
      }
    </div>`;

/** Guide cards used by the hub, the home page and the "read next" strip. */
export function guideCards(ctx, { slugs = GUIDE_SLUGS } = {}) {
  const link = createLinker(ctx.BASE_PATH);
  const items = slugs
    .map((slug) => GUIDE_CATALOG.find((guide) => guide.slug === slug))
    .filter(Boolean);
  return `<div class="guide-grid">
      ${items
        .map(
          (guide) => `<a class="guide-card" href="${link(`/guides/${guide.slug}/`)}">
        ${coverThumb(link, GUIDE_IMAGES[guide.slug])}<span class="guide-tag">${esc(guide.tag)}</span>
        <strong>${esc(guide.title)}</strong>
        <span>${esc(guide.blurb)}</span>
        <em>อ่าน ${guide.minutes} นาที</em>
      </a>`,
        )
        .join('\n      ')}
    </div>`;
}

/** Per-100 km fuel cost for an ICE/HEV entry. */
function fuelCostPer100km(ice) {
  const price = FUEL_PRICES[ice.fuelType] ?? FUEL_PRICES['Gasohol 91'];
  return (100 / ice.kmPerL) * price;
}

export function createGuides(ctx, ui) {
  const { EVS, ICES, SITE_BASE, SITE_NAME, BASE_PATH, META } = ctx;
  const link = createLinker(BASE_PATH);

  const EXAMPLE = EVS.find((v) => v.slug === EXAMPLE_EV_SLUG) || EVS[0];
  const EFFICIENCY = EXAMPLE.efficiencyKwhPer100km;
  const HOME_REF = ICES.find((v) => v.slug === 'toyota-yaris-cross-hev') || ICES[0];
  const PETROL_REF = ICES.find((v) => v.slug === 'toyota-yaris-ativ') || ICES[0];
  const DIESEL_REF = ICES.find((v) => v.slug === 'isuzu-dmax') || ICES[ICES.length - 1];

  const articleLd = ({ path, headline, description, about = [], image = null }) => ({
    '@type': 'Article',
    headline,
    description,
    inLanguage: 'th',
    datePublished: PUBLISHED,
    dateModified: PUBLISHED,
    author: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_BASE}/` },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_BASE}/` },
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${SITE_BASE}${path}` },
    image: image ? `${SITE_BASE}/assets/images/${image.file}` : `${SITE_BASE}/assets/og-default.svg`,
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_BASE}/` },
    ...(about.length ? { about: about.map((name) => ({ '@type': 'Thing', name })) } : {}),
  });

  const breadcrumbLd = (path, name) => ({
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'หน้าแรก', item: `${SITE_BASE}/` },
      { '@type': 'ListItem', position: 2, name: 'คู่มือ', item: `${SITE_BASE}/guides/` },
      { '@type': 'ListItem', position: 3, name, item: `${SITE_BASE}${path}` },
    ],
  });

  const faqLd = (faqs) => ({
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  });

  function referencesSection(references) {
    if (!references || !references.length) return null;
    const items = references.map(
      (ref) =>
        `<a href="${esc(ref.url)}" target="_blank" rel="noopener noreferrer">${esc(ref.label)}</a>${ref.note ? ` — ${esc(ref.note)}` : ''}`,
    );
    return {
      id: 'references',
      title: 'แหล่งข้อมูลอ้างอิง',
      body: [
        ul(items),
        `<p class="panel-note"><a href="${link('/about/')}">อ่านวิธีคำนวณและแหล่งข้อมูลทั้งหมด</a></p>`,
      ].join('\n          '),
    };
  }

  function guidePage({
    slug,
    h1,
    title,
    description,
    eyebrow,
    lead,
    pills = [],
    tldr = null,
    sections,
    references = [],
    faqs,
    ctaKeys = ['wallboxAffiliate', 'solarQuote', 'evInsurance', 'carLoan'],
    related = [],
    faqHeading,
    about = [],
  }) {
    const path = `/guides/${slug}/`;
    const image = GUIDE_IMAGES[slug] || null;
    const refBlock = referencesSection(references);
    const allSections = refBlock ? [...sections, refBlock] : sections;
    const toc = allSections
      .map((section) => `<li><a href="#${section.id}">${section.title}</a></li>`)
      .join('\n            ');
    const cardTitle = GUIDE_CATALOG.find((guide) => guide.slug === slug)?.title || h1;

    const body = `
<div class="container">
  <nav class="breadcrumbs" aria-label="เส้นทางนำทาง">
    <ol>
      <li><a href="${link('/')}">หน้าแรก</a></li>
      <li><a href="${link('/guides/')}">คู่มือ</a></li>
      <li aria-current="page">${esc(cardTitle)}</li>
    </ol>
  </nav>
</div>

<section class="section tight">
  <div class="container">
    <p class="eyebrow">${eyebrow}</p>
    <h1>${esc(h1)}</h1>
    <p class="lead">${lead}</p>
    <div class="hero-meta">
      ${pills.map((pill) => `<span class="pill">${pill}</span>`).join('\n      ')}
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="guide-layout">
      <article class="card guide-article">
        ${image ? `${coverFigure(link, image)}\n        ` : ''}${
          tldr
            ? `${tldrBlock({
                items: tldr.items,
                href: tldr.path ? link(tldr.path) : '',
                label: tldr.label,
              })}\n        `
            : ''
        }${allSections.map(sectionBlock).join('\n        ')}
      </article>
      <aside class="guide-aside">
        <div class="card compact">
          <h2 class="card-title">ในคู่มือนี้</h2>
          <ul class="guide-toc">
            ${toc}
          </ul>
          <p class="field-hint">อัปเดตข้อมูลตลาด ${esc(META.updated)} · ตัวเลขคำนวณจากสมมติฐานเดียวกับเครื่องคำนวณทั้งเว็บ</p>
        </div>
        <div class="card compact">
          <h2 class="card-title">เครื่องมือที่ใช้คู่กัน</h2>
          ${ui.decisionLinks(ctaKeys)}
        </div>
        ${ui.adSlot()}
      </aside>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    ${faqBlock(faqs, faqHeading)}
    ${
      related.length
        ? `<div class="section-head" style="margin-top:1.4rem">
      <h2>คู่มืออื่นที่ควรอ่านต่อ</h2>
      <a href="${link('/guides/')}">คู่มือทั้งหมด</a>
    </div>
    ${guideCards(ctx, { slugs: related })}`
        : ''
    }
  </div>
</section>`;

    return ui.layout({
      title,
      description,
      path,
      page: 'guide',
      image,
      jsonld: jsonLd(
        articleLd({ path, headline: h1, description, about, image }),
        faqLd(faqs),
        breadcrumbLd(path, h1),
      ),
      body,
    });
  }

  /* ---------------------------------------------------------------- */
  /* /guides/ hub                                                     */
  /* ---------------------------------------------------------------- */

  function index() {
    const body = `
<section class="hero">
  <div class="container">
    <p class="eyebrow">คู่มือ · ข้อมูลตลาดไทย ${esc(META.updated)}</p>
    <h1>คู่มือ EV และโซลาร์ <span>ที่อ่านแล้วตัดสินใจได้จริง</span></h1>
    <p class="lead">รวมคำตอบของคำถามที่คนไทยถามมากที่สุดก่อนออกรถ EV: ประกัน EV เบี้ยเท่าไรและหักค่าเสื่อมแบตอย่างไร ขอมิเตอร์ TOU อย่างไร ค่าชาร์จ DC ค่ายไหนเท่าไร โซลาร์ต้องติดขนาดไหน และรถ EV มือสองควรเช็กอะไรบ้าง — ทุกตัวเลขคำนวณจากเครื่องมือในเว็บนี้ ไม่ใช่การ์ดโฆษณา</p>
    <div class="hero-meta">
      <span class="pill">${GUIDE_CATALOG.length} คู่มือ</span>
      <span class="pill">${EVS.length} รถ EV · ${ICES.length} รถน้ำมัน / ไฮบริด</span>
      <span class="pill">${EVS.length * ICES.length} คู่เปรียบเทียบ</span>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="container">
    ${guideCards(ctx)}
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="section-head">
      <h2>เริ่มจากเครื่องคำนวณก่อน</h2>
      <a href="${link('/compare/')}">เทียบรถทุกคู่</a>
    </div>
    ${ui.quickToolCards()}
  </div>
</section>

<section class="section tight">
  <div class="container">
    <div class="callout">คู่มือทั้งหมดเขียนจากสมมติฐานชุดเดียวกับเครื่องคำนวณ: 15,000 กม./ปี ชาร์จที่บ้านช่วง TOU ซื้อสด 10 ปี และหักมูลค่าขายต่อ ค่าไฟและราคารถเป็นค่าประมาณเพื่อการเปรียบเทียบ ไม่ใช่ใบเสนอราคา</div>
    <div style="margin-top:1rem">${ui.decisionLinks(['evInsurance', 'carLoan', 'wallboxAffiliate', 'solarQuote'])}</div>
  </div>
</section>`;

    return ui.layout({
      title: `คู่มือ EV, ค่าไฟ TOU และโซลาร์สำหรับคนไทย | ${SITE_NAME}`,
      description:
        'รวมคู่มือ EV ภาษาไทย: ประกัน EV หักค่าเสื่อมแบต ขอมิเตอร์ TOU ค่าชาร์จ DC ทุกค่าย โซลาร์รูฟ 3/5/10 kW และ EV มือสอง พร้อมตัวเลขคำนวณจริง',
      path: '/guides/',
      page: 'guide-index',
      jsonld: jsonLd(
        {
          '@type': 'CollectionPage',
          name: 'คู่มือ EV และโซลาร์สำหรับคนไทย',
          url: `${SITE_BASE}/guides/`,
          inLanguage: 'th',
          isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_BASE}/` },
          mainEntity: {
            '@type': 'ItemList',
            itemListElement: GUIDE_CATALOG.map((guide, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              name: guide.title,
              url: `${SITE_BASE}/guides/${guide.slug}/`,
            })),
          },
        },
        breadcrumbLd('/guides/', 'คู่มือ'),
      ),
      body,
    });
  }

  /* ---------------------------------------------------------------- */
  /* 1) TOU meter guide                                               */
  /* ---------------------------------------------------------------- */

  function touMeterGuide() {
    const charge = calcChargingCost({
      batteryKwh: EXAMPLE.batteryKwh,
      efficiencyKwhPer100km: EFFICIENCY,
      monthlyKm: 1200,
      touUpgradeCost: 3500,
    });
    const option = (key) => charge.options.find((item) => item.key === key);
    const offPeak = option('offPeak');
    const normal = option('normal');
    const publicDc = option('publicDc');
    const onPeak = option('onPeak');

    const monthlyRows = [800, 1200, 2000].map((monthlyKm) => {
      const result = calcChargingCost({
        batteryKwh: EXAMPLE.batteryKwh,
        efficiencyKwhPer100km: EFFICIENCY,
        monthlyKm,
      });
      const pick = (key) => result.options.find((item) => item.key === key);
      return [
        `${km(monthlyKm)} กม.`,
        `${formatNumber(result.kwhPerMonth, 0)} หน่วย`,
        THB(pick('offPeak').monthlyCost),
        THB(pick('normal').monthlyCost),
        THB(pick('publicDc').monthlyCost),
      ];
    });

    const sections = [
      {
        id: 'what-is-tou',
        title: 'TOU คืออะไร และทำไมคนใช้ EV ต้องสน',
        body: [
          p(
            'มิเตอร์ TOU (Time of Use) คือมิเตอร์ที่คิดค่าไฟแยกตามช่วงเวลา แทนที่จะคิดอัตราเดียวทั้งวัน การไฟฟ้าจึงขายไฟช่วงกลางคืนที่คนใช้ไฟน้อยในราคาถูกกว่า เรียกว่า Off-Peak และขายไฟช่วงกลางวันที่คนใช้ไฟเยอะในราคาแพงกว่า เรียกว่า On-Peak รถ EV กินไฟมากแต่ชาร์จข้ามคืนได้ จึงเป็นกลุ่มที่ได้ประโยชน์จาก TOU มากที่สุด',
          ),
          p(
            '"หน่วย" บนบิลค่าไฟคือ kWh (กิโลวัตต์-ชั่วโมง) หรือไฟ 1,000 วัตต์ที่ใช้ต่อเนื่อง 1 ชั่วโมง — ตัวเลขนี้คือตัวคูณกับอัตราค่าไฟทั้งสามแบบในตารางข้างล่าง',
          ),
          table({
            caption:
              'อัตราเฉลี่ยรวมค่า Ft และ VAT โดยประมาณ ณ ปลายปี 2026 — ตัวเลขจริงบนบิลของคุณคือตัวเลขที่ใช้ตัดสินใจ',
            head: ['ช่วงเวลา', 'อัตราโดยประมาณ', 'เหมาะกับ'],
            rows: [
              [
                'TOU Off-Peak (จ.–ศ. 22:00–09:00 และเสาร์–อาทิตย์/วันหยุดราชการทั้งวัน)',
                `${THB(TARIFFS.offPeak, 2)} / หน่วย`,
                'ชาร์จ EV ข้ามคืน เครื่องซักผ้า เครื่องทำน้ำอุ่น',
              ],
              [
                'TOU On-Peak (จ.–ศ. 09:00–22:00)',
                `${THB(TARIFFS.onPeak, 2)} / หน่วย`,
                'ช่วงที่ควรเลี่ยงการชาร์จถ้าทำได้',
              ],
              [
                'มิเตอร์ปกติ (ไม่ใช้ TOU)',
                `${THB(TARIFFS.normal, 2)} / หน่วย`,
                'บ้านที่ใช้ไฟกลางวันเยอะหรือชาร์จ EV น้อย',
              ],
              [
                'DC สาธารณะ (ตู้ชาร์จเร็ว ไม่เกี่ยวกับมิเตอร์บ้าน)',
                `${THB(TARIFFS.publicDc, 2)} / หน่วย`,
                'ใช้เมื่อจำเป็นระหว่างทาง',
              ],
            ],
          }),
          p(
            `ส่วนต่างคือหัวใจของเรื่องนี้: ชาร์จบ้านช่วง Off-Peak ${THB(TARIFFS.offPeak, 2)} ต่อหน่วย ถูกกว่ามิเตอร์ปกติ ${THB(TARIFFS.normal, 2)} อยู่ ${THB(TARIFFS.normal - TARIFFS.offPeak, 2)} ต่อหน่วย หรือถูกกว่าประมาณ ${formatNumber(((TARIFFS.normal - TARIFFS.offPeak) / TARIFFS.normal) * 100, 0)}% แต่ถ้าคุณเผลอชาร์จช่วง On-Peak ${THB(TARIFFS.onPeak, 2)} จะแพงกว่ามิเตอร์ปกติทันที`,
          ),
        ].join('\n          '),
      },
      {
        id: 'how-to-apply',
        title: 'ขั้นตอนขอมิเตอร์ TOU กับการไฟฟ้า (MEA / PEA)',
        body: [
          p(
            'ขั้นตอนจริงไม่ได้ซับซ้อน แต่ใช้เวลารอคิวนานกว่าที่คิด เตรียมเอกสารให้ครบก่อนเพื่อไม่ต้องกลับไปเริ่มใหม่',
          ),
          ol([
            'ตรวจประเภทมิเตอร์ก่อน: บ้านที่ติดมิเตอร์ดิจิทัลอยู่แล้วมักเปลี่ยนโปรแกรมเป็น TOU ได้โดยไม่ต้องเปลี่ยนตัวมิเตอร์',
            'ยื่นคำขอผ่านแอป MEA Smart Life (กฟน.) หรือ PEA Smart Plus (กฟภ.) หรือยื่นที่สำนักงานการไฟฟ้าเขต/อำเภอ พร้อมเลขมิเตอร์และบิลค่าไฟล่าสุด',
            'เจ้าหน้าที่นัดสำรวจหน้างาน (ปกติ 1–3 วันทำการ) เพื่อดูขนาดมิเตอร์ โหลดบ้าน และตำแหน่งติดตั้ง',
            'ชำระค่าธรรมเนียมและค่ามิเตอร์ตามที่ประเมิน แล้วรอคิวติดตั้ง',
            'ติดตั้งหรือเปลี่ยนมิเตอร์ (ใช้เวลาประมาณครึ่งวัน) เซ็นรับทราบ และเริ่มจ่ายค่าไฟตาม TOU ในรอบบิลถัดไป',
          ]),
          p(
            'ระยะเวลารวมโดยทั่วไป 7–15 วันทำการ ขึ้นกับคิวของแต่ละพื้นที่ ถ้าเป็นบ้านเช่าต้องมีหนังสือยินยอมจากเจ้าของและสำเนาทะเบียนบ้านประกอบ',
          ),
        ].join('\n          '),
      },
      {
        id: 'real-cost',
        title: 'ค่าใช้จ่ายจริง ไม่ใช่แค่ค่ามิเตอร์',
        body: [
          table({
            caption: 'ช่วงราคาตลาดปลายปี 2026 — ค่าสายไฟขึ้นกับระยะจากตู้ไฟถึงที่จอดมากที่สุด',
            head: ['รายการ', 'ช่วงราคา', 'หมายเหตุ'],
            rows: [
              ['ค่าดำเนินการและค่ามิเตอร์ TOU', '1,500–4,000 บาท', 'ขึ้นกับขนาดมิเตอร์และการไฟฟ้าพื้นที่'],
              ['ค่าสายไฟ ตู้ย่อย เบรกเกอร์ และสายดิน', '8,000–18,000 บาท', 'ระยะไกลหรือต้องเดินท่อเพิ่มจะสูงกว่านี้'],
              ['Wallbox (ตู้ชาร์จติดผนัง) 7 kW พร้อมติดตั้ง', '15,900–35,000 บาท', 'รุ่นที่ตั้งเวลาและดูสถิติผ่านแอปได้จะแพงขึ้น'],
              ['รวมกรณีบ้านทั่วไป', '25,000–45,000 บาท', 'เครื่องคำนวณใช้ 25,000 บาทสำหรับบ้านที่ชาร์จ TOU'],
            ],
          }),
          p(
            'ตัวเลข 7 kW ที่ต่อท้ายวอลบ็อกซ์คือกำลังไฟ (kilowatt) — ยิ่งสูงยิ่งชาร์จเร็ว: วอลบ็อกซ์ 7 kW เติมไฟได้ประมาณ 7 หน่วยต่อชั่วโมง ถ้าแบตเหลือ 20% และความจุ 60 kWh จะใช้เวลาประมาณ 7 ชั่วโมงจึงเต็ม',
          ),
          p(
            'ถ้าเปลี่ยนแค่โปรแกรมมิเตอร์โดยไม่ต้องเดินสายใหม่ ให้คิดเฉพาะค่าดำเนินการประมาณ 3,500 บาท ซึ่งเป็นค่าเริ่มต้นในเครื่องคำนวณค่าไฟชาร์จ',
          ),
        ].join('\n          '),
      },
      {
        id: 'savings',
        title: 'ชาร์จ EV ที่บ้านกับ TOU ประหยัดจริงเท่าไร',
        body: [
          p(
            `ตัวอย่างจาก ${esc(EXAMPLE.name)} (${formatNumber(EXAMPLE.batteryKwh, 1)} kWh ใช้ไฟจริง ${formatNumber(EFFICIENCY, 1)} kWh/100 กม.) ที่ 1,200 กม./เดือน เสียค่าไฟ ${THB(offPeak.monthlyCost)} บาท/เดือนเมื่อชาร์จ Off-Peak เทียบกับ ${THB(normal.monthlyCost)} บาทเมื่อใช้มิเตอร์ปกติ และ ${THB(publicDc.monthlyCost)} บาทถ้าพึ่ง DC สาธารณะ`,
          ),
          table({
            head: ['ระยะทางต่อเดือน', 'ไฟที่ใช้', 'TOU Off-Peak', 'มิเตอร์ปกติ', 'DC สาธารณะ'],
            rows: monthlyRows,
          }),
          p(
            `ชาร์จเต็มถัง 0–100% ที่บ้านช่วง Off-Peak จ่ายประมาณ ${THB(offPeak.fullChargeCost)} บาท (${THB(onPeak.fullChargeCost)} บาทถ้าชาร์จช่วง On-Peak) ขณะที่การชาร์จ 20–80% ซึ่งเป็นช่วงที่ใช้จริงบ่อยที่สุดอยู่ที่ประมาณ ${THB(offPeak.partialChargeCost)} บาท`,
          ),
          p(
            `ถ้าชาร์จที่บ้าน 85% และใช้ตู้ DC 15% ซึ่งเป็นโหมดเริ่มต้นของเครื่องคำนวณ ค่าดำเนินการ 3,500 บาทจะคืนทุนใน ${esc(charge.tou.paybackLabel)} เพราะประหยัดเดือนละ ${THB(charge.tou.monthlySaving)} บาท และประหยัดสะสม 5 ปีประมาณ ${THB(charge.tou.fiveYearSaving)} บาทหลังหักค่าติดตั้ง`,
          ),
        ].join('\n          '),
      },
      {
        id: 'mistakes',
        title: 'จุดที่คนพลาดบ่อย',
        body: ul([
          'ชาร์จกลางวันช่วง On-Peak: แพงกว่ามิเตอร์ปกติ จึงไม่ควรตั้งเวลาชาร์จผิด',
          'บ้านที่เปิดแอร์ทั้งวัน: ค่าไฟช่วงกลางวันจะแพงขึ้นจนกลบส่วนที่ประหยัดตอนกลางคืน',
          'ลืมคิดค่าสายไฟและตู้ย่อย: หลายบ้านจ่ายค่าติดตั้งมากกว่าค่ามิเตอร์หลายเท่า',
          'ใช้ไฟกลางคืนน้อยเกินไป: ถ้าชาร์จเดือนละไม่ถึงประมาณ 150 หน่วย มิเตอร์ปกติมักคุ้มกว่า',
          'เข้าใจว่า TOU ขายไฟคืนได้แพง: ไฟที่ผลิตจากโซลาร์และไหลคืนการไฟฟ้าได้ราคาต่ำกว่าค่าไฟที่ซื้อมาก',
        ]),
      },
      {
        id: 'verdict',
        title: 'สรุป: ควรเปลี่ยนเป็น TOU หรือยัง',
        body: [
          p(
            'ถ้าคุณชาร์จ EV ที่บ้านเป็นหลักและจอดข้ามคืน เปลี่ยน TOU แล้วคุ้มแทบจะทันที เพราะส่วนต่าง 1.60 บาทต่อหน่วยคูณกับไฟที่ใช้ 200–400 หน่วยต่อเดือน',
          ),
          p(
            'ถ้าคุณไม่มีที่ชาร์จที่บ้าน ใช้ตู้สาธารณะเป็นหลัก หรือบ้านมีคนอยู่และเปิดแอร์กลางวันทั้งวัน การเปลี่ยนมิเตอร์ไม่ช่วยอะไร และอาจทำให้ค่าไฟสูงขึ้นด้วยซ้ำ ให้ลองใช้เครื่องคำนวณค่าไฟชาร์จก่อนตัดสินใจ',
          ),
          p(
            `<a href="${link('/ev-charging-tou/')}">ทดลองใส่ตัวเลขจริงของคุณในเครื่องคำนวณค่าไฟชาร์จ EV</a> แล้วดูจุดคืนทุนเป็นรายเดือน พร้อมเทียบกับคู่เปรียบเทียบที่ใกล้เคียงใน<a href="${link('/compare/geely-ex5-vs-toyota-yaris-cross-hev/')}">หน้าเทียบราคารถ</a>`,
          ),
        ].join('\n          '),
      },
    ];

    const faqs = [
      {
        q: 'ขอมิเตอร์ TOU ใช้เวลากี่วัน?',
        a: 'โดยทั่วไป 7–15 วันทำการ นับจากวันยื่นคำขอถึงวันติดตั้งจริง ขึ้นกับคิวของสำนักงานการไฟฟ้าในพื้นที่ ถ้าเป็นพื้นที่ที่มีผู้ขอเยอะอาจรอถึง 3 สัปดาห์',
      },
      {
        q: 'ค่าเปลี่ยนมิเตอร์ TOU เท่าไหร่?',
        a: 'ค่าดำเนินการและค่ามิเตอร์อยู่ที่ประมาณ 1,500–4,000 บาท แต่ถ้าต้องเดินสายไฟใหม่ ติดตั้งตู้ย่อย และติด wallbox ด้วย งบรวมจะอยู่ที่ประมาณ 25,000–45,000 บาท',
      },
      {
        q: 'อยู่คอนโดขอมิเตอร์ TOU ได้ไหม?',
        a: 'โดยทั่วไปทำได้ยาก เพราะคอนโดใช้มิเตอร์ของนิติบุคคลหรือมิเตอร์กองกลาง ไม่ได้เป็นผู้ใช้ไฟรายย่อยของตัวเอง ทางที่ทำได้จริงคือชาร์จที่ทำงานหรือใช้ตู้ DC สาธารณะ ซึ่งในเครื่องคำนวณให้เลือกโหมดคอนโด',
      },
      {
        q: 'ชาร์จ EV กลางคืนอย่างเดียว ควรใช้ TOU หรือมิเตอร์ปกติ?',
        a: 'ถ้าชาร์จที่บ้านเดือนละ 200 หน่วยขึ้นไป TOU แทบจะคุ้มเสมอ เพราะ Off-Peak ถูกกว่าประมาณ 1.60 บาทต่อหน่วย แต่ถ้าชาร์จเดือนละไม่ถึง 150 หน่วย ส่วนต่างอาจไม่พอชดเชยค่าดำเนินการและค่าสายไฟ',
      },
      {
        q: 'ติดโซลาร์แล้วยังต้องใช้ TOU ไหม?',
        a: 'ยังควรใช้ แต่ต้องเปลี่ยนพฤติกรรม: ชาร์จ EV กลางวันด้วยไฟจากโซลาร์ก่อน เพราะไฟที่เหลือไหลคืนการไฟฟ้าได้ราคาต่ำกว่าค่าไฟที่คุณซื้อตอนกลางคืนมาก',
      },
    ];

    return guidePage({
      slug: 'tou-meter-guide',
      h1: 'ขอมิเตอร์ TOU สำหรับชาร์จ EV ที่บ้าน: จ่ายเท่าไร คุ้มไหม',
      eyebrow: 'คู่มือ · ค่าไฟชาร์จ EV',
      title: `ขอมิเตอร์ TOU ชาร์จ EV ที่บ้าน (MEA/PEA) ค่าใช้จ่ายและจุดคุ้มทุน | ${SITE_NAME}`,
      description:
        'คู่มือขอมิเตอร์ TOU การไฟฟ้า MEA/PEA สำหรับชาร์จรถ EV ที่บ้าน: ค่าใช้จ่ายจริง ขั้นตอน ระยะเวลา และตารางเทียบอัตราค่าไฟ On-Peak Off-Peak',
      lead: `TOU คือมิเตอร์ที่ทำให้ชาร์จ EV ตอนกลางคืนจ่ายถูกกว่ามิเตอร์ปกติราว ${formatNumber(((TARIFFS.normal - TARIFFS.offPeak) / TARIFFS.normal) * 100, 0)}% แต่มีเงื่อนไขและค่าใช้จ่ายที่ต้องรู้ก่อนยื่นคำขอ — สรุปจากอัตราค่าไฟไทยปลายปี 2026 พร้อมตัวเลขจุดคุ้มทุนที่คำนวณจาก ${esc(EXAMPLE.name)}`,
      pills: [
        `Off-Peak ${THB(TARIFFS.offPeak, 2)}/หน่วย`,
        `On-Peak ${THB(TARIFFS.onPeak, 2)}/หน่วย`,
        `มิเตอร์ปกติ ${THB(TARIFFS.normal, 2)}/หน่วย`,
        `คืนทุนค่ามิเตอร์ ~${esc(charge.tou.paybackLabel)}`,
      ],
      tldr: {
        path: '/ev-charging-tou/',
        label: 'เปิดเครื่องคำนวณค่าไฟชาร์จ EV แล้วใส่ตัวเลขของคุณเอง',
        items: [
          `Off-Peak (จ.–ศ. 22:00–09:00 + เสาร์–อาทิตย์ทั้งวัน) ${THB(TARIFFS.offPeak, 2)}/หน่วย ถูกกว่ามิเตอร์ปกติ ${THB(TARIFFS.normal, 2)} อยู่ ${THB(TARIFFS.normal - TARIFFS.offPeak, 2)} ต่อหน่วย`,
          `On-Peak (จ.–ศ. 09:00–22:00) ${THB(TARIFFS.onPeak, 2)}/หน่วย แพงกว่ามิเตอร์ปกติ — ถ้าต้องชาร์จกลางวัน TOU ไม่คุ้ม`,
          'ค่ามิเตอร์ 1,500–4,000 บาท ใช้เวลา 7–15 วันทำการ แต่ถ้าต้องเดินสายไฟและติดวอลบ็อกซ์ด้วย งบรวม 25,000–45,000 บาท',
          `ที่ 1,200 กม./เดือน ใช้ไฟ ${formatNumber(charge.kwhPerMonth, 0)} หน่วย จ่าย ${THB(offPeak.monthlyCost)} บาท (มิเตอร์ปกติ ${THB(normal.monthlyCost)} บาท) — คืนทุนค่ามิเตอร์ใน ${esc(charge.tou.paybackLabel)}`,
        ],
      },
      sections,
      references: [
        {
          label: 'การไฟฟ้านครหลวง (MEA)',
          url: 'https://www.mea.or.th/',
          note: 'อัตราค่าไฟฟ้า TOU และบริการขอมิเตอร์ในเขตกรุงเทพฯ นนทบุรี สมุทรปราการ',
        },
        {
          label: 'การไฟฟ้าส่วนภูมิภาค (PEA)',
          url: 'https://www.pea.co.th/',
          note: 'อัตราค่าไฟฟ้า TOU และขั้นตอนการเปลี่ยนมิเตอร์ในต่างจังหวัด',
        },
        {
          label: 'สำนักงานคณะกรรมการกำกับกิจการพลังงาน (กกพ. / ERC)',
          url: 'https://www.erc.or.th/',
          note: 'ประกาศโครงสร้างอัตราค่าไฟฟ้าและค่า Ft รายงวด',
        },
      ],
      faqs,
      ctaKeys: ['wallboxAffiliate', 'evInsurance', 'solarQuote'],
      related: ['dc-charging-networks-thailand', 'solar-roof-ev-sizing', 'used-ev-buying-guide'],
      about: ['มิเตอร์ TOU', 'การไฟฟ้านครหลวง', 'การไฟฟ้าส่วนภูมิภาค', 'ค่าไฟชาร์จ EV'],
    });
  }

  /* ---------------------------------------------------------------- */
  /* 2) DC charging networks                                          */
  /* ---------------------------------------------------------------- */

  function dcNetworksGuide() {
    // Real money per 100 km: you pay for the energy at the meter, so the source's
    // own loss (10% AC at home, 8% on a DC stall) is divided back in.
    const per100 = (price, efficiency = 1) => Math.round((price * EFFICIENCY) / efficiency);
    const homeOffPeak100 = per100(TARIFFS.offPeak, HOME_CHARGE_EFFICIENCY);
    const homeNormal100 = per100(TARIFFS.normal, HOME_CHARGE_EFFICIENCY);
    const dc100 = per100(TARIFFS.publicDc, 1 - DC_CHARGE_LOSS);
    const petrol100 = Math.round(fuelCostPer100km(PETROL_REF));
    const dcLossPct = formatNumber(DC_CHARGE_LOSS * 100, 0);
    const acLossPct = formatNumber((1 - HOME_CHARGE_EFFICIENCY) * 100, 0);

    const networkRows = DC_NETWORKS.map((network) => {
      const mid = (network.low + network.high) / 2;
      return [
        network.name,
        network.operator,
        network.power,
        `${THB(network.low, 2)}–${THB(network.high, 2)}`,
        THB(per100(mid, 1 - DC_CHARGE_LOSS)),
        network.note,
      ];
    });

    const compareRows = [
      [
        'ชาร์จบ้าน TOU Off-Peak',
        `${THB(TARIFFS.offPeak, 2)} / หน่วย`,
        THB(homeOffPeak100),
        THB(homeOffPeak100 * 150),
      ],
      [
        'ชาร์จบ้านมิเตอร์ปกติ',
        `${THB(TARIFFS.normal, 2)} / หน่วย`,
        THB(homeNormal100),
        THB(homeNormal100 * 150),
      ],
      [
        'DC สาธารณะ (เฉลี่ยทั้งตลาด)',
        `${THB(TARIFFS.publicDc, 2)} / หน่วย`,
        THB(dc100),
        THB(dc100 * 150),
      ],
      [
        `${esc(HOME_REF.name)} (${formatNumber(HOME_REF.kmPerL, 1)} กม./ลิตร)`,
        `${THB(FUEL_PRICES[HOME_REF.fuelType] ?? FUEL_PRICES['Gasohol 91'], 2)} / ลิตร`,
        THB(Math.round(fuelCostPer100km(HOME_REF))),
        THB(Math.round(fuelCostPer100km(HOME_REF) * 150)),
      ],
      [
        `${esc(PETROL_REF.name)} (${formatNumber(PETROL_REF.kmPerL, 1)} กม./ลิตร)`,
        `${THB(FUEL_PRICES[PETROL_REF.fuelType] ?? FUEL_PRICES['Gasohol 91'], 2)} / ลิตร`,
        THB(petrol100),
        THB(petrol100 * 150),
      ],
      [
        `${esc(DIESEL_REF.name)} (${formatNumber(DIESEL_REF.kmPerL, 1)} กม./ลิตร)`,
        `${THB(FUEL_PRICES[DIESEL_REF.fuelType] ?? FUEL_PRICES.Diesel, 2)} / ลิตร`,
        THB(Math.round(fuelCostPer100km(DIESEL_REF))),
        THB(Math.round(fuelCostPer100km(DIESEL_REF) * 150)),
      ],
    ];

    const sections = [
      {
        id: 'why-price-differs',
        title: 'ทำไมค่าชาร์จ DC แพงกว่าบ้าน และแต่ละค่ายคิดไม่เท่ากัน',
        body: [
          p(
            'DC Fast Charge คือตู้ชาร์จเร็วที่จ่ายไฟกระแสตรง (Direct Current) เข้าหลักแบตโดยไม่ต้องผ่านเครื่องแปลงไฟในรถ จึงเติมไฟได้เร็วกว่าการชาร์จ AC ที่บ้านหลายเท่า ตัวเลข kW บนหัวตู้คือกำลังไฟ — ตู้ 50 kW เติมได้ประมาณ 50 หน่วยต่อชั่วโมงเมื่อรถรับไฟได้เต็มที่ ส่วน SoC (State of Charge) คือเปอร์เซ็นต์แบตที่เหลืออยู่ตอนเริ่มชาร์จ',
          ),
          p(
            'ราคาต่อหน่วยเป็นเพียงครึ่งเดียวของเรื่องจริง ค่ายที่คิดถูกกว่าอาจมีค่าบริการรายนาทีเมื่อชาร์จเต็มแล้วไม่ถอดสาย (idle fee) หรือคิดเรตสูงขึ้นในช่วง On-Peak ของการไฟฟ้า อีกครึ่งคือกำลังไฟ: ตู้ 200 kW ชาร์จได้เร็วแต่ลงทุนสูง เจ้าของจึงคิดต่อหน่วยแพงกว่าตู้ 50 kW',
          ),
          ul([
            'ราคาต่อหน่วย (บาทต่อ kWh หรือต่อ 1 หน่วย) คือตัวหลักที่ใช้เทียบกันได้ตรงที่สุด',
            'ค่าบริการรายนาทีหรือค่าจอดเมื่อชาร์จเต็มแล้ว เริ่มคิดหลัง 5–15 นาที',
            'ส่วนลดสมาชิกหรือโปรโมบิลรายเดือน อาจทำให้ถูกกว่าป้าย 10–20%',
            'กำลังไฟสูงสุดของตู้ไม่เท่ากับกำลังที่รถคุณรับได้ — ดูสเปกกำลังชาร์จ DC ของรุ่นนั้น',
          ]),
        ].join('\n          '),
      },
      {
        id: 'networks',
        title: 'ตารางเทียบค่าชาร์จ DC ทุกค่ายในไทย',
        body: [
          table({
            caption:
              `ราคาโดยประมาณปลายปี 2026 จากราคาหน้าตู้และในแอป — ช่วงราคาคือเรตกลางคืน (Off-Peak) ถึงเรตกลางวัน (Peak) · คอลัมน์ต่อ 100 กม. หักการสูญเสียตอนชาร์จ DC ${dcLossPct}% แล้ว · ตรวจในแอปก่อนชาร์จทุกครั้ง เพราะโปรเปลี่ยนทุกไตรมาส`,
            head: [
              'เครือข่าย',
              'ผู้ให้บริการ',
              'กำลังสูงสุด',
              'บาท/หน่วย (Off-Peak–Peak)',
              'ต่อ 100 กม.',
              'หมายเหตุ',
            ],
            rows: networkRows,
          }),
          p(
            'คอลัมน์ "ต่อ 100 กม." คำนวณจากอัตราสิ้นเปลืองจริงของรถตัวอย่าง จึงเทียบกันได้ตรง ๆ ว่าออกทริป 300 กม. จะจ่ายค่าชาร์จประมาณเท่าไรในแต่ละค่าย ส่วนราคาที่แท้จริงขึ้นกับโปรของแต่ละช่วงเวลาและสิทธิ์สมาชิกของคุณ',
          ),
          p(
            `<a href="${link('/dc-charge/')}">เปิดเครื่องคำนวณเทียบค่าชาร์จ DC ทุกค่าย</a> เพื่อเลือก SoC เริ่ม–สิ้นสุดของทริปนั้น ตั้งช่วง Peak หรือ Off-Peak แล้วดูอันดับค่าชาร์จ ไฟที่จ่ายจริงเมื่อหักการสูญเสีย และเวลาชาร์จจากกำลัง DC ของรถคุณ`,
          ),
        ].join('\n          '),
      },
      {
        id: 'cost-per-100km',
        title: 'ค่าชาร์จต่อ 100 กม. เทียบน้ำมันจริง',
        body: [
          table({
            caption:
              `คำนวณจากราคาเชื้อเพลิงและอัตราสิ้นเปลืองในฐานข้อมูลของเว็บนี้ — คอลัมน์ต่อปีคิดที่ 15,000 กม. · ฝั่ง EV หักการสูญเสียตอนชาร์จแล้ว (บ้าน ${acLossPct}%, ตู้ DC ${dcLossPct}%)`,
            head: ['วิธีชาร์จหรือเชื้อเพลิง', 'ราคาต่อหน่วย', 'ต่อ 100 กม.', 'ต่อปี (15,000 กม.)'],
            rows: compareRows,
          }),
          p(
            `ถ้าชาร์จบ้านช่วง Off-Peak เป็นหลัก ค่าไฟต่อปีจะอยู่ประมาณ ${THB(homeOffPeak100 * 150)} บาท เทียบกับน้ำมันของ ${esc(PETROL_REF.name)} ที่ประมาณ ${THB(petrol100 * 150)} บาท ส่วนคนที่พึ่ง DC สาธารณะอย่างเดียวจะจ่ายประมาณ ${THB(dc100 * 150)} บาท ซึ่งยังถูกกว่ารถน้ำมันในเซกเมนต์เดียวกัน — ใส่ตัวเลขจริงของคุณใน<a href="${link('/ev-charging-tou/')}">เครื่องคำนวณค่าไฟชาร์จ EV</a>`,
          ),
        ].join('\n          '),
      },
      {
        id: 'how-to-choose',
        title: 'เลือกค่ายไหน และชาร์จอย่างไรให้จ่ายน้อยที่สุด',
        body: ul([
          'โหลดแอปของค่ายใหญ่ไว้ 2–3 แอป เพราะแต่ละค่ายครอบคลุมพื้นที่ต่างกัน',
          'ชาร์จช่วง 20–80% เป็นหลัก เพราะช่วง 80–100% ใช้เวลานานแต่ได้ไฟน้อย',
          'ถอดสายทันทีเมื่อชาร์จครบ เพื่อเลี่ยง idle fee',
          'เช็กกำลังไฟที่รถรับได้ก่อนเลือกตู้ ถ้ารถรับได้ 80 kW การจ่ายเพิ่มเพื่อตู้ 200 kW ไม่ได้ทำให้เร็วขึ้น',
          'วางแผนแวะชาร์จช่วงพักกินข้าว เพื่อไม่เสียเวลารอ',
        ]),
      },
      {
        id: 'trip-cost',
        title: 'ลองคำนวณทริปจริง',
        body: [
          p(
            `ที่อัตราสิ้นเปลือง ${formatNumber(EFFICIENCY, 1)} หน่วยต่อ 100 กม. รถตัวอย่างวิ่งได้จริงประมาณ ${km(evRealWorldRangeKm(EXAMPLE))} กม. ต่อการชาร์จเต็มหนึ่งครั้ง หรือราว ${km(Math.round(evRealWorldRangeKm(EXAMPLE) * 0.8))} กม. ถ้าชาร์จถึง 80% และใช้เวลาชาร์จ DC 20→80% ประมาณ ${evDc20to80Min(EXAMPLE)} นาทีถ้าได้กำลังเต็ม`,
          ),
          p(
            `<a href="${link('/compare/')}">เปิดหน้าจำลองทริปในเครื่องคำนวณ</a> เพื่อดูจำนวนจุดแวะชาร์จ ค่าไฟทริปนี้ และค่าน้ำมันของรถที่คุณกำลังเทียบ — เลือกเส้นทางได้ทั้งพัทยา เขาใหญ่ หัวหิน เชียงใหม่ และภูเก็ต`,
          ),
        ].join('\n          '),
      },
    ];

    const faqs = [
      {
        q: 'ค่าชาร์จ DC ที่ถูกที่สุดในไทยตอนนี้คือค่ายไหน?',
        a: 'โดยทั่วไป PEA VOLTA และ Elexa มีราคาต่ำสุดในช่วง 6.50–7.50 บาทต่อหน่วย รองลงมาคือ PTT EV Station PluZ และ ReverSharger ที่ประมาณ 7.00–7.50 บาท ส่วน Tesla Supercharger อยู่ที่ประมาณ 8.50–9.00 บาท',
      },
      {
        q: 'ชาร์จ DC แพงกว่าชาร์จบ้านเท่าไร?',
        a: `ที่อัตรา ${THB(TARIFFS.publicDc, 2)} ต่อหน่วยเทียบกับ TOU Off-Peak ${THB(TARIFFS.offPeak, 2)} ต่อหน่วย DC แพงกว่าเกือบ 3 เท่า คิดเป็นเงินประมาณ ${THB(dc100)} ต่อ 100 กม. เทียบกับ ${THB(homeOffPeak100)} เมื่อชาร์จที่บ้าน (ตัวเลขทั้งคู่หักการสูญเสียตอนชาร์จแล้ว)`,
      },
      {
        q: 'ชาร์จ DC บ่อยทำให้แบตเสื่อมเร็วไหม?',
        a: 'การชาร์จ DC เป็นครั้งคราวไม่ใช่ปัญหา แต่ถ้าชาร์จ DC ทุกวันและชาร์จถึง 100% เป็นประจำ แบตจะเสื่อมเร็วกว่าการชาร์จ AC ที่บ้าน ควรชาร์จ DC เฉพาะเวลาเดินทางไกลหรือจำเป็น',
      },
      {
        q: 'ทำไมราคาในแอปกับราคาหน้าตู้ไม่ตรงกัน?',
        a: 'บางพื้นที่มีส่วนลดโปรโมชันหรือเรตแยกช่วงเวลา ราคาหน้าตู้คือเพดาน ส่วนราคาในแอปคือราคาที่คุณจ่ายจริงเมื่อชำระผ่านแอปและมีสิทธิ์รับโปร',
      },
      {
        q: 'ต้องจองคิวก่อนชาร์จไหม?',
        a: 'ค่ายใหญ่มีระบบจองหรือดูสถานะว่างในแอป แต่ในช่วงวันหยุดยาวตู้ในเส้นทางยอดนิยมอาจเต็ม ควรเผื่อเวลาและเตรียมสถานีสำรองไว้อย่างน้อยหนึ่งจุด',
      },
    ];

    return guidePage({
      slug: 'dc-charging-networks-thailand',
      h1: 'เปรียบเทียบค่าชาร์จ DC Fast Charge ทุกค่ายในไทย',
      eyebrow: 'คู่มือ · ชาร์จสาธารณะ',
      title: `ค่าชาร์จ DC Fast Charge ทุกค่ายในไทย เปรียบเทียบราคา | ${SITE_NAME}`,
      description:
        'เปรียบเทียบค่าชาร์จ DC Fast Charge ทุกค่ายในไทย PTT EV Station PluZ, PEA VOLTA, Elexa, ReverSharger, Tesla Supercharger และ EA Anywhere พร้อมค่าชาร์จต่อ 100 กม.',
      lead: 'ค่าชาร์จ DC แพงกว่าการชาร์จบ้านช่วง Off-Peak เกือบ 3 เท่า และแต่ละค่ายก็คิดไม่เท่ากัน ตารางนี้รวมราคาโดยประมาณของทุกเครือข่ายหลักในไทย พร้อมแปลงเป็นค่าชาร์จต่อ 100 กม. และต่อปี เพื่อให้เทียบกับค่าน้ำมันได้ตรง ๆ',
      pills: [
        `อ้างอิง DC ${THB(TARIFFS.publicDc, 2)}/หน่วย`,
        `${formatNumber(EFFICIENCY, 1)} หน่วย/100 กม.`,
        `DC ${THB(dc100)}/100 กม.`,
        `น้ำมัน ${THB(petrol100)}/100 กม.`,
      ],
      tldr: {
        path: '/dc-charge/',
        label: 'เปิดเครื่องคำนวณเทียบค่าชาร์จ DC ทุกค่ายของทริปคุณ',
        items: [
          `ราคากลางของตู้ DC สาธารณะเฉลี่ย ${THB(TARIFFS.publicDc, 2)}/หน่วย หรือประมาณ ${THB(dc100)} ต่อ 100 กม. (หักการสูญเสีย ${dcLossPct}% แล้ว) แพงกว่าชาร์จบ้านช่วง Off-Peak เกือบ 3 เท่า`,
          'ถูกสุดคือ PEA VOLTA และ Elexa (6.50–7.50 บาท/หน่วย) แพงสุดคือ Tesla Supercharger (8.50–9.00 บาท/หน่วย)',
          `ออกทริป 15,000 กม./ปี ด้วยตู้ DC อย่างเดียวจ่ายราว ${THB(dc100 * 150)} บาท เทียบกับน้ำมันของ ${esc(PETROL_REF.name)} ที่ ${THB(petrol100 * 150)} บาท`,
          'ชาร์จช่วง 20–80% แล้วถอดสายทันที เพราะช่วง 80–100% ช้าและมีค่าจอด (idle fee) หลายค่ายคิดรายนาที',
        ],
      },
      sections,
      references: [
        {
          label: 'การไฟฟ้าฝ่ายผลิตแห่งประเทศไทย (กฟผ. / EGAT)',
          url: 'https://www.egat.co.th/',
          note: 'ข้อมูลสถานีชาร์จ EleX by EGAT และโครงสร้างพื้นฐาน EV',
        },
        {
          label: 'การไฟฟ้านครหลวง — MEA EV',
          url: 'https://www.mea.or.th/',
          note: 'ข้อมูลสถานีชาร์จสาธารณะและอัตราค่าไฟในเขตเมือง',
        },
        {
          label: 'การไฟฟ้าส่วนภูมิภาค (PEA)',
          url: 'https://www.pea.co.th/',
          note: 'ข้อมูลสถานีชาร์จ PEA VOLTA และอัตราค่าบริการตามช่วงเวลา',
        },
        {
          label: 'สำนักงานนโยบายและแผนพลังงาน (สนพ. / EPPO)',
          url: 'https://www.eppo.go.th/',
          note: 'ราคาขายปลีกน้ำมันอ้างอิงสำหรับเทียบต้นทุนต่อ 100 กม.',
        },
      ],
      faqs,
      ctaKeys: ['evInsurance', 'carLoan'],
      related: ['tou-meter-guide', 'used-ev-buying-guide', 'solar-roof-ev-sizing'],
      about: ['สถานีชาร์จ DC', 'PTT EV Station PluZ', 'PEA VOLTA', 'Tesla Supercharger'],
    });
  }

  /* ---------------------------------------------------------------- */
  /* 3) Solar roof sizing                                             */
  /* ---------------------------------------------------------------- */

  function solarSizingGuide() {
    const sizes = [3, 5, 10];
    const evKwhPerDay = 8;
    const cases = sizes.map((size) => ({
      size,
      result: calcSolarRoi({
        monthlyBill: 4500,
        systemSizeKw: size,
        evKwhPerDay,
        installCost: SOLAR.installCostBySize[String(size)],
      }),
    }));
    const five = cases.find((item) => item.size === 5).result;

    const evKmPerDay = Math.round((evKwhPerDay / EFFICIENCY) * 100);
    const evMonthlyKwh = Math.round(evKwhPerDay * (365 / 12));

    const sizeRows = cases.map(({ size, result }) => [
      `${size} kW`,
      `${formatNumber(size * SOLAR.yieldPerKwpPerDay, 0)} หน่วย/วัน`,
      THB(result.installCost),
      THB(result.monthlySaving),
      result.paybackLabel,
      THB(result.netProfit25),
    ]);

    const sections = [
      {
        id: 'start-numbers',
        title: 'เริ่มจากตัวเลข 2 ตัว: ค่าไฟต่อเดือน และไฟที่ชาร์จ EV',
        body: [
          p(
            'คนส่วนใหญ่เลือกขนาดระบบจากราคา ซึ่งเป็นวิธีที่ทำให้ได้ระบบเล็กเกินไปหรือใหญ่เกินไป วิธีที่ตรงกว่าคือดูว่าในบ้านใช้ไฟช่วงกลางวันเท่าไร และรถ EV กินไฟวันละกี่หน่วย เพราะโซลาร์ผลิตไฟเฉพาะ 09:00–16:00 และไฟที่เกินจากที่ใช้ในขณะนั้นจะไหลคืนการไฟฟ้าในราคาที่ต่ำกว่าค่าไฟที่ซื้อ',
          ),
          p(
            `ถ้าคุณขับวันละ 50 กม. รถที่ใช้ไฟ ${formatNumber(EFFICIENCY, 1)} หน่วยต่อ 100 กม. จะกินไฟประมาณ ${evKwhPerDay} หน่วย (หรือ kWh ตัวเดียวกับที่เห็นบนบิลค่าไฟ) ต่อวัน หรือประมาณ ${evMonthlyKwh} หน่วยต่อเดือน ซึ่งเทียบเท่ากับค่าไฟบ้านหลังเล็กทั้งหลัง`,
          ),
        ].join('\n          '),
      },
      {
        id: 'size-table',
        title: 'ตารางเทียบ 3 / 5 / 10 kW',
        body: [
          p(
            'ขนาด 3 / 5 / 10 kW คือกำลังผลิตรวมของแผงตอนแดดจัดที่สุด (หลายบริษัทเขียนว่า kWp) ส่วน "หน่วย" คือ kWh ที่วัดได้บนมิเตอร์ — แผง 1 kW ในไทยผลิตได้ราว 4 หน่วยต่อวัน เพราะมีแดดเต็มที่ประมาณ 4 ชั่วโมง',
          ),
          table({
            caption: `คำนวณจากค่าไฟบ้าน 4,500 บาท/เดือน (ใช้ไฟกลางวัน 35%) และชาร์จ EV ${evKwhPerDay} หน่วย/วัน — ค่าติดตั้งรวมอินเวอร์เตอร์ตามราคาตลาดในเครื่องคำนวณ`,
            head: ['ขนาดระบบ', 'ผลิตได้', 'ค่าติดตั้ง', 'ประหยัด/เดือน', 'คืนทุน', 'กำไรสุทธิ 25 ปี'],
            rows: sizeRows,
          }),
          p(
            'สังเกตว่าค่า "ประหยัด/เดือน" ไม่ได้โตเป็นเส้นตรงตามขนาดระบบ เพราะระบบใหญ่ขึ้นจะผลิตไฟเกินความต้องการกลางวันมากขึ้นเรื่อย ๆ ถ้าไม่มี EV หรือแบตเตอรี่เก็บไฟ ส่วนที่เกินจะขายคืนได้ราคาต่ำ',
          ),
        ].join('\n          '),
      },
      {
        id: 'which-size',
        title: 'บ้านแบบไหนควรเลือกขนาดไหน',
        body: [
          p(
            `3 kW — เหมาะกับบ้านที่จ่ายค่าไฟ 2,000–3,500 บาท/เดือน และชาร์จ EV ไม่เกิน ${evKmPerDay} กม./วัน หรือยังไม่มี EV`,
          ),
          p(
            `5 kW — เหมาะกับบ้านที่จ่ายค่าไฟ 3,500–6,000 บาท/เดือน และชาร์จ EV ประมาณ ${evKmPerDay} กม./วัน ระบบ 5 kW ผลิตได้ประมาณ ${formatNumber(5 * SOLAR.yieldPerKwpPerDay, 0)} หน่วย/วัน ซึ่งกลบการใช้ไฟของ EV ได้เกือบทั้งหมดถ้าชาร์จกลางวัน`,
          ),
          p(
            '10 kW — เหมาะกับบ้านค่าไฟ 8,000 บาทขึ้นไป มี EV สองคัน เปิดแอร์หลายห้อง หรือมีแผนติดแบตเตอรี่ในอนาคต',
          ),
          p(
            `ข้อสังเกต: ระบบ 5 kW ที่ชาร์จ EV ${evKwhPerDay} หน่วย/วัน ใช้ไฟที่ผลิตได้เองครบ ${formatNumber(five.selfConsumptionRate * 100, 0)}% เพราะ EV กินไฟตอนกลางวันพอดีกับที่ผลิตเกิน — แต่ถ้าเป็นระบบ 10 kW ตัวเลขนี้จะเหลือ ${formatNumber(cases.find((item) => item.size === 10).result.selfConsumptionRate * 100, 0)}% และส่วนที่เกินขายคืนได้ราคาต่ำ`,
          ),
          p(
            `ถ้ากำลังชั่งน้ำหนักระหว่าง EV กับไฮบริดในงบใกล้กัน ลองดู<a href="${link('/compare/byd-atto-3-vs-toyota-corolla-cross-hev/')}">คู่เปรียบเทียบ BYD Atto 3 กับ Toyota Corolla Cross HEV</a> ประกอบ เพราะค่าไฟที่ประหยัดได้จากโซลาร์จะเปลี่ยนจุดคุ้มทุนของทั้งสองคัน`,
          ),
        ].join('\n          '),
      },
      {
        id: 'charge-with-solar',
        title: 'ชาร์จ EV ด้วยโซลาร์ให้คุ้มที่สุด',
        body: ul([
          'ตั้งเวลาชาร์จ EV ช่วง 10:00–15:00 ในวันที่รถจอดบ้าน แทนการชาร์จข้ามคืน',
          'ถ้าจำเป็นต้องชาร์จกลางคืน ให้ใช้ TOU Off-Peak ซึ่งถูกกว่ามิเตอร์ปกติ',
          'เลือกอินเวอร์เตอร์แบบไฮบริด (เครื่องแปลงไฟที่ต่อแบตเตอรี่เพิ่มได้) เผื่อติดแบตเตอรี่ในอนาคต ราคาต่างกันไม่มากแต่ช่วยได้มากภายหลัง',
          'ถามผู้ติดตั้งว่ามีระบบจำกัดการไหลย้อน (export limit) หรือไม่ เพราะบางพื้นที่การไฟฟ้าจำกัดกำลัง',
          `EV ที่ใช้ไฟ ${formatNumber(EFFICIENCY, 1)} หน่วยต่อ 100 กม. จะวิ่งได้ประมาณ ${evKmPerDay} กม. ต่อไฟ ${evKwhPerDay} หน่วย`,
        ]),
      },
      {
        id: 'payback',
        title: 'จุดคุ้มทุนคิดจากอะไร',
        body: [
          p(
            `จุดคุ้มทุน = ค่าติดตั้งหารด้วยค่าไฟที่ประหยัดได้ต่อปี ระบบ 5 kW ในตัวอย่างนี้คืนทุนใน ${esc(five.paybackLabel)} จากค่าติดตั้ง ${THB(five.installCost)} บาท และประหยัดได้ปีละประมาณ ${THB(five.annualSaving)} บาท`,
          ),
          p(
            `เมื่อหักค่าบำรุงรักษาปีละ ${THB(SOLAR.annualMaintenance)} บาทและค่าเสื่อมของแผงปีละ ${formatNumber(SOLAR.degradation * 100, 1)}% กำไรสุทธิ 25 ปีอยู่ที่ประมาณ ${THB(five.netProfit25)} บาท หรือคิดเป็นผลตอบแทนประมาณ ${formatNumber(five.roiPercent25, 0)}% ของเงินลงทุน`,
          ),
          p(
            `ถ้าคุณชาร์จ EV กลางวันด้วย ระบบจะใช้ไฟที่ผลิตได้คุ้มขึ้นและจุดคุ้มทุนเร็วขึ้น — ลองปรับตัวเลขใน<a href="${link('/solar-roi/')}">เครื่องคำนวณโซลาร์ + EV</a>`,
          ),
        ].join('\n          '),
      },
      {
        id: 'before-signing',
        title: 'ข้อควรระวังก่อนเซ็นสัญญา',
        body: ul([
          'ขอผลผลิตที่รับประกันเป็น kWh/ปี ไม่ใช่แค่ขนาดระบบเป็น kW',
          'ตรวจว่าผู้ติดตั้งขอขนานไฟกับการไฟฟ้าให้ อย่าติดตั้งเองแล้วขอทีหลัง',
          'อ่านเงื่อนไขรับประกันแผงและอินเวอร์เตอร์ ว่าใครรับผิดชอบค่าถอดซ่อม',
          'ถามค่าบำรุงรักษารายปีและรอบล้างแผง',
          'ระวังสัญญาเช่าหรือ PPA ที่ผูกระยะยาว 10–20 ปี — คิดภาระรวมก่อนตัดสินใจ',
        ]),
      },
    ];

    const faqs = [
      {
        q: 'บ้านมี EV ควรติดโซลาร์ขนาดเท่าไร?',
        a: `ถ้าค่าไฟบ้านประมาณ 4,500 บาท/เดือนและชาร์จ EV วันละ ${evKwhPerDay} kWh ระบบ 5 kW คือขนาดที่สมดุลที่สุด เพราะผลิตได้ประมาณ 20 หน่วย/วัน ครอบคลุมทั้งบ้านและรถ พร้อมคืนทุนประมาณ ${five.paybackLabel}`,
      },
      {
        q: 'โซลาร์ 5 kW ชาร์จ EV ได้กี่กิโลเมตรต่อวัน?',
        a: `ระบบ 5 kW ผลิตได้ประมาณ 20 หน่วย/วัน ซึ่งเพียงพอต่อการวิ่งประมาณ ${Math.round((20 / EFFICIENCY) * 100)} กม. ต่อวัน ถ้าชาร์จกลางวันและใช้ไฟในบ้านไม่มาก`,
      },
      {
        q: 'ไม่มีแบตเตอรี่เก็บไฟ ยังคุ้มไหม?',
        a: 'คุ้มถ้าใช้ไฟกลางวันเยอะหรือชาร์จ EV กลางวัน เพราะไฟที่ผลิตแล้วไม่ถูกใช้จะไหลคืนการไฟฟ้าในราคาต่ำ แต่ถ้าบ้านว่างทั้งวันและชาร์จรถกลางคืน ควรลดขนาดระบบหรือเพิ่มแบตเตอรี่',
      },
      {
        q: 'โซลาร์ต้องขออนุญาตการไฟฟ้าไหม?',
        a: 'ต้องขอขนานไฟ (grid connection) กับการไฟฟ้าเสมอ ซึ่งคือระบบออนกริด (On-Grid) ที่ใช้ไฟจากการไฟฟ้าเป็นแบตสำรองเสมือนตอนกลางคืนหรือวันฝนตก ผู้ติดตั้งที่ดีจะยื่นเรื่องให้ทั้งหมด อย่าเซ็นสัญญากับร้านที่ไม่ยื่นเรื่องขนานไฟให้',
      },
      {
        q: 'แผงโซลาร์เสื่อมเร็วแค่ไหน?',
        a: `แบบจำลองนี้ใช้ค่าเสื่อมปีละ ${formatNumber(SOLAR.degradation * 100, 1)}% ซึ่งสอดคล้องกับใบรับประกันทั่วไปที่รับประกันกำลังผลิตไม่ต่ำกว่า 80% ที่ปีที่ 25`,
      },
    ];

    return guidePage({
      slug: 'solar-roof-ev-sizing',
      h1: 'โซลาร์รูฟสำหรับบ้านที่มี EV: เลือก 3, 5 หรือ 10 kW',
      eyebrow: 'คู่มือ · โซลาร์ + EV',
      title: `เลือกขนาดโซลาร์รูฟ 3 / 5 / 10 kW สำหรับบ้านที่มีรถ EV | ${SITE_NAME}`,
      description:
        'คู่มือเลือกขนาดโซลาร์รูฟ 3/5/10 kW สำหรับบ้านที่มีรถ EV ผลิตได้กี่หน่วยต่อวัน ชาร์จ EV ได้กี่กิโลเมตร จุดคุ้มทุนกี่ปี พร้อมตารางคำนวณและข้อควรระวัง',
      lead: `ขนาดระบบที่ใช่ไม่ได้ขึ้นกับงบอย่างเดียว แต่ขึ้นกับว่าไฟที่ผลิตได้ถูกใช้ตอนกลางวันมากแค่ไหน — ตารางนี้เทียบ 3 / 5 / 10 kW ด้วยตัวเลขจริงจากเครื่องคำนวณของเว็บ รวมถึงกรณีชาร์จ EV วันละ ${evKwhPerDay} หน่วย (kWh)`,
      pills: [
        `ตัวอย่าง EV ${evKwhPerDay} หน่วย/วัน`,
        `5 kW ประหยัด ${THB(five.monthlySaving)}/เดือน`,
        `คืนทุน ${esc(five.paybackLabel)}`,
        'รับประกันผลิต 25 ปี',
      ],
      tldr: {
        path: '/solar-roi/',
        label: 'เปิดเครื่องคำนวณโซลาร์ + EV แล้วใส่ค่าไฟจริงของคุณ',
        items: [
          `3 / 5 / 10 kW ผลิตได้ประมาณ ${cases.map((item) => formatNumber(item.size * SOLAR.yieldPerKwpPerDay, 0)).join(' / ')} หน่วยต่อวัน และคืนทุนใน ${cases.map((item) => item.result.paybackLabel).join(' / ')} ตามลำดับ`,
          `5 kW คือขนาดที่สมดุลที่สุดสำหรับบ้านค่าไฟ 4,500 บาท/เดือนที่มี EV: ค่าติดตั้ง ${THB(five.installCost)} บาท ประหยัด ${THB(five.monthlySaving)} บาท/เดือน กำไรสุทธิ 25 ปีราว ${THB(five.netProfit25)} บาท`,
          `EV ที่ใช้ไฟ ${formatNumber(EFFICIENCY, 1)} หน่วยต่อ 100 กม. และวิ่งวันละ ${evKwhPerDay} หน่วย จะวิ่งได้ประมาณ ${evKmPerDay} กม./วัน — โซลาร์ 5 kW กลบได้เกือบหมดถ้าชาร์จกลางวัน`,
          'โซลาร์ผลิตไฟช่วง 09:00–16:00 เท่านั้น ไฟที่เหลือขายคืนการไฟฟ้าได้ราคาต่ำกว่าค่าไฟที่ซื้อ — ชาร์จ EV กลางวันจึงคุ้มกว่าชาร์จข้ามคืน',
        ],
      },
      sections,
      references: [
        {
          label: 'การไฟฟ้าส่วนภูมิภาค (PEA)',
          url: 'https://www.pea.co.th/',
          note: 'ขั้นตอนการขออนุญาตเชื่อมต่อระบบผลิตไฟฟ้าโซลาร์รูฟ (ขนานไฟ)',
        },
        {
          label: 'การไฟฟ้านครหลวง (MEA)',
          url: 'https://www.mea.or.th/',
          note: 'เกณฑ์การติดตั้งและเชื่อมต่อระบบผลิตไฟฟ้าจากแสงอาทิตย์บนหลังคา',
        },
        {
          label: 'สำนักงานคณะกรรมการกำกับกิจการพลังงาน (กกพ. / ERC)',
          url: 'https://www.erc.or.th/',
          note: 'หลักเกณฑ์โครงการโซลาร์ภาคประชาชนและอัตรารับซื้อไฟฟ้าส่วนเกิน',
        },
        {
          label: 'สำนักงานนโยบายและแผนพลังงาน (สนพ. / EPPO)',
          url: 'https://www.eppo.go.th/',
          note: 'ข้อมูลพลังงานทดแทนและนโยบายส่งเสริมโซลาร์รูฟท็อป',
        },
      ],
      faqs,
      ctaKeys: ['solarQuote', 'wallboxAffiliate', 'carLoan'],
      related: ['tou-meter-guide', 'used-ev-buying-guide', 'dc-charging-networks-thailand'],
      about: ['โซลาร์รูฟท็อป', 'อินเวอร์เตอร์', 'จุดคุ้มทุนโซลาร์', 'การชาร์จ EV ที่บ้าน'],
    });
  }

  /* ---------------------------------------------------------------- */
  /* 4) Used EV buying guide                                          */
  /* ---------------------------------------------------------------- */

  function usedEvGuide() {
    const curve = resaleCurve(RESALE.evPctAt5Yr, RESALE.evFloorPct);
    const sampleSlugs = ['byd-atto-3', 'mg4-electric', 'byd-dolphin', 'tesla-model-3'];
    const samples = sampleSlugs
      .map((slug) => EVS.find((vehicle) => vehicle.slug === slug))
      .filter(Boolean);

    const priceRows = samples.map((vehicle) => [
      `${esc(vehicle.name)}<span class="cell-note">${THB(vehicle.price)}</span>`,
      THB(vehicle.price),
      THB((vehicle.price * curve(3)) / 100),
      THB((vehicle.price * curve(5)) / 100),
      THB((vehicle.price * curve(8)) / 100),
    ]);

    const atto = EVS.find((vehicle) => vehicle.slug === 'byd-atto-3');
    const usedAtto = atto
      ? { ...atto, slug: 'byd-atto-3-used', price: Math.round((atto.price * curve(3)) / 100) }
      : null;
    const petrol = ICES.find((vehicle) => vehicle.slug === 'toyota-yaris-ativ') || ICES[0];
    const usedVsNew = usedAtto
      ? calcEvVsIce({ ev: usedAtto, ice: petrol, annualKm: 15000, years: 7 })
      : null;

    const sections = [
      {
        id: 'soh',
        title: 'SoH คืออะไร และตัวเลขเท่าไรถึงเรียกว่าดี',
        body: [
          p(
            'SoH (State of Health) คือเปอร์เซ็นต์ความจุที่แบตเหลืออยู่เทียบกับตอนใหม่ รถที่ SoH 90% จะวิ่งได้ระยะทางประมาณ 90% ของตอนออกรถป้ายแดง แบต EV ส่วนใหญ่เสื่อมเร็วช่วงปีแรกแล้วค่อย ๆ ลดลงช้า ๆ',
          ),
          table({
            caption:
              'เกณฑ์ที่ใช้ต่อรองราคาได้จริงในตลาดมือสองไทย — ถ้าต่ำกว่าเกณฑ์นี้ควรลดราคาหรือเดินหนี',
            head: ['อายุรถ', 'SoH ที่ยอมรับได้', 'ผลต่อราคา'],
            rows: [
              ['1–2 ปี', '92% ขึ้นไป', 'แทบไม่ต้องลดราคา'],
              ['3–4 ปี', '88–92%', 'ต่อรองได้ 5–10% ของราคาที่ขอ'],
              ['5–6 ปี', '85–88%', 'ต่อรองได้ 10–20%'],
              ['7 ปีขึ้นไป', `${formatNumber(BATTERY.lowSohPct, 0)}% ขึ้นไป`, 'ต่ำกว่านี้ถือว่าเสี่ยง'],
            ],
          }),
          p(
            `เส้นตายที่เครื่องคำนวณ EV มือสองของเว็บนี้ใช้คือ ${formatNumber(BATTERY.lowSohPct, 0)}% — ต่ำกว่านั้นระบบจะบวกเงินเผื่อความเสี่ยงแบตเตอรี่เข้าไปในราคาที่ควรจ่ายทุกครั้ง ไม่ว่ารถจะอายุเท่าไร`,
          ),
          p(
            'ตัวเลข SoH ที่ขายกันในประกาศมักมาจากแอปของเจ้าของ ไม่ใช่การวัดจริง ควรวัดซ้ำด้วยตัวเองก่อนจ่ายเงิน',
          ),
        ].join('\n          '),
      },
      {
        id: 'how-to-check',
        title: 'วิธีเช็ก SoH จริงก่อนจ่ายเงิน',
        body: [
          ol([
            'ขอรายงานสุขภาพแบตจากศูนย์บริการอย่างเป็นทางการของแบรนด์นั้น หลายแบรนด์ให้ฟรีหรือคิดไม่กี่ร้อยบาท',
            'เสียบ OBD2 scanner (อุปกรณ์เสียบช่องอ่านค่าของรถ) และอ่านค่า SoH, แรงดันเซลล์สูงสุด–ต่ำสุด และจำนวนรอบชาร์จ DC',
            'ทดสอบชาร์จ DC จริงจาก 20% ถึง 80% จับเวลาเทียบกับสเปกของรุ่นนั้น',
            'ชาร์จเต็ม 100% แล้วดูว่าแรงดันเซลล์ต่างกันเกิน 0.05V หรือไม่ ถ้าต่างมากผิดปกติอาจมีเซลล์เสื่อม',
            'ตรวจเลขไมล์กับประวัติศูนย์ เพราะรถ EV ที่วิ่งเยอะจะเสื่อมเร็วกว่าคันที่จอด',
          ]),
          p(
            `ตัวอย่างเช่น ${esc(EXAMPLE.name)} ใช้เวลาชาร์จ DC 20→80% ประมาณ ${evDc20to80Min(EXAMPLE)} นาทีถ้าได้กำลังเต็ม ถ้ารถคันที่ดูอยู่ใช้เวลานานกว่านี้มาก แปลว่าแบตหรือระบบระบายความร้อนมีปัญหา`,
          ),
        ].join('\n          '),
      },
      {
        id: 'warranty',
        title: 'วารันตีแบตโอนได้ไหม และควรเหลือเท่าไร',
        body: [
          p(
            'แบรนด์ส่วนใหญ่ในไทยรับประกันแบต 8 ปีหรือ 160,000 กม. แล้วแต่รุ่น โดยนับจากวันจดทะเบียนครั้งแรก และโอนตามรถไม่ใช่ตามเจ้าของ สิ่งที่ต้องทำคือตรวจว่าเล่มทะเบียนโอนแล้ว และเก็บใบรับประกันเดิมไว้',
          ),
          ul([
            'วารันตีมักมีเงื่อนไข SoH ขั้นต่ำ เช่น ไม่ต่ำกว่า 70–75% จึงต้องอ่านเงื่อนไขก่อนซื้อ',
            'รถที่ชาร์จ DC ทุกวันอาจถูกปฏิเสธเคลมถ้าศูนย์เห็นว่าผิดเงื่อนไขการใช้งาน',
            'รถนำเข้าอิสระหรือรถที่ไม่มีศูนย์ในไทย อาจไม่ได้รับวารันตีต่อ ต้องถามให้ชัด',
            'ค่าซ่อมแบตนอกวารันตีสูงมาก มือสองที่เหลือวารันตี 2–3 ปีจึงมักคุ้มกว่าการประหยัดแค่ไม่กี่หมื่นบาท',
          ]),
        ].join('\n          '),
      },
      {
        id: 'price',
        title: 'ราคาที่ควรจ่าย',
        body: [
          table({
            caption: `ประมาณการจากเส้นค่าเสื่อมที่ใช้ในเครื่องคำนวณ (เหลือ ${RESALE.evPctAt5Yr}% ที่ปีที่ 5) — ราคาจริงขึ้นกับเลขไมล์ SoH และความต้องการของตลาด`,
            head: ['รุ่น', 'ราคามือหนึ่ง', 'คาดการณ์ปีที่ 3', 'ปีที่ 5', 'ปีที่ 8'],
            rows: priceRows,
          }),
          p(
            'ตัวเลขนี้เป็นเพดานที่สมเหตุสมผล ถ้าประกาศขายสูงกว่านี้มาก ให้เทียบกับราคามือหนึ่งที่ลดแล้ว เพราะช่วงโปรโมชันรถใหม่มักมีดอกเบี้ย 0% และของแถม ซึ่งกดราคามือสองลง',
          ),
          p(
            `คันที่คุณกำลังดูอยู่คุ้มจริงหรือไม่ ขึ้นกับ SoH จริงและวารันตีที่เหลือ — ใส่ราคาที่ขอ กับ SoH ลงใน<a href="${link('/used-ev/')}">เครื่องคำนวณ EV มือสองและสุขภาพแบต</a> แล้วเทียบต้นทุนสุทธิ 5 ปีกับป้ายแดงรุ่นเดียวกันและรถน้ำมันที่คุณกำลังพิจารณา พร้อมเงินเผื่อความเสี่ยงแบตเมื่อพ้นวารันตี`,
          ),
          p(
            `ก่อนตัดสินใจ ลองเทียบราคามือสองกับรถน้ำมันใหม่ในงบเดียวกันผ่าน<a href="${link('/compare/mg4-electric-vs-honda-city-ehev/')}">คู่เปรียบเทียบ MG4 Electric กับ Honda City e:HEV</a> และดูคู่ที่ใกล้เคียงกันได้อีกใน<a href="${link('/compare/')}">หน้าคู่เปรียบเทียบทั้งหมด</a>`,
          ),
          usedVsNew
            ? p(
                `มุมที่คนมองข้าม: EV มือสอง 3 ปีของ ${esc(atto.name)} ราคาประมาณ ${THB(usedAtto.price)} บาท เทียบกับ ${esc(petrol.name)} ใหม่ที่ ${THB(petrol.price)} บาท ที่ 15,000 กม./ปี เป็นเวลา 7 ปี ผลต่างหลังหักมูลค่าขายต่อคือ ${esc(savingsPhrase(usedVsNew.difference))}`,
              )
            : '',
        ].join('\n          '),
      },
      {
        id: 'checklist',
        title: 'เช็กลิสต์ 10 ข้อก่อนจ่ายเงิน',
        body: ol([
          'ขอดูรายงาน SoH จากศูนย์ ไม่ใช่แค่ภาพหน้าจอจากแอป',
          'ทดลองชาร์จ DC จริงอย่างน้อยหนึ่งครั้ง',
          'ทดลองชาร์จ AC (ไฟบ้านปกติ) ที่บ้านหรือตู้สาธารณะ ดูว่า OBC (เครื่องชาร์จที่ติดอยู่ในรถ) ทำงานปกติ',
          'ตรวจว่าหัวชาร์จและฝาปิดไม่มีรอยไหม้หรือคลอน',
          'ตรวจประวัติซ่อมและประวัติเคลมแบต',
          'ตรวจเลขไมล์กับประวัติศูนย์และวันจดทะเบียน',
          'ตรวจว่าระบบปรับอากาศทำงานเต็มกำลัง เพราะคอมแอร์มีผลกับระยะทาง',
          'ตรวจยางและเบรก เพราะ EV หนักและยางสึกเร็วกว่ารถน้ำมัน',
          'ตรวจว่าได้รับ OTA (อัปเดตซอฟต์แวร์ผ่านเน็ต) ล่าสุด และแอปของแบรนด์ผูกกับรถได้',
          'เทียบราคากับมือหนึ่งหลังหักโปรและกับรถน้ำมันรุ่นเดียวกันก่อนเซ็น',
        ]),
      },
    ];

    const faqs = [
      {
        q: 'SoH เท่าไรจึงควรซื้อรถ EV มือสอง?',
        a: 'ควรได้ 90% ขึ้นไปสำหรับรถอายุ 1–3 ปี และ 85% ขึ้นไปสำหรับรถ 5 ปี ถ้าต่ำกว่า 80% ควรคิดค่าซ่อมหรือเปลี่ยนแบตไว้ในราคา เพราะระยะทางจะสั้นลงอย่างเห็นได้ชัด',
      },
      {
        q: 'วารันตีแบตโอนตามรถได้จริงไหม?',
        a: 'โดยทั่วไปโอนได้ เพราะผูกกับตัวรถและวันจดทะเบียนครั้งแรก ไม่ได้ผูกกับเจ้าของ แต่ต้องมีเล่มทะเบียนที่โอนแล้วและใบรับประกันเดิม บางแบรนด์ต้องแจ้งเปลี่ยนเจ้าของในระบบด้วย',
      },
      {
        q: 'รถ EV มือสองราคาตกปีละเท่าไร?',
        a: `แบบจำลองของเว็บนี้ใช้ค่าเสื่อมโดยเหลือประมาณ ${formatNumber(RESALE.evPctAt5Yr, 0)}% ที่ปีที่ 5 และลดลงต่อเนื่องจนถึงปีที่ 10 ซึ่งหมายความว่าปีแรก ๆ ราคาตกเร็วกว่ารถน้ำมัน และส่วนต่างจะแคบลงเมื่ออายุมากขึ้น`,
      },
      {
        q: 'ซื้อ EV มือสองจากเต็นท์หรือจากเจ้าของดี?',
        a: 'ซื้อจากเจ้าของมักได้ประวัติและราคาดีกว่า แต่ต้องตรวจ SoH เองให้ละเอียด เต็นท์มีข้อดีตรงที่บางรายให้วารันตีระบบไฟฟ้าและมอเตอร์ ซึ่งช่วยลดความเสี่ยงช่วงแรก',
      },
      {
        q: 'EV มือสองคุ้มกว่ารถน้ำมันใหม่ไหม?',
        a: usedVsNew
          ? `ในกรณี ${atto.name} มือสองปีที่ 3 ที่ประมาณ ${THB(usedAtto.price)} บาท เทียบ ${petrol.name} ใหม่ ที่ 15,000 กม./ปี 7 ปี ผลต่างสุทธิคือ ${savingsPhrase(usedVsNew.difference)} — ตัวเลขนี้เปลี่ยนตามราคาที่ต่อรองได้จริง`
          : 'ขึ้นกับราคาที่ต่อรองได้จริงและระยะทางที่ใช้ต่อปี ลองใส่ราคาในเครื่องคำนวณแล้วเทียบทั้งสองทาง',
      },
    ];

    return guidePage({
      slug: 'used-ev-buying-guide',
      h1: 'ซื้อรถ EV มือสองในไทย: เช็ก SoH วารันตี และราคาที่ควรจ่าย',
      eyebrow: 'คู่มือ · รถ EV มือสอง',
      title: `คู่มือซื้อรถ EV มือสอง วิธีเช็กสุขภาพแบต SoH และวารันตี | ${SITE_NAME}`,
      description:
        'คู่มือซื้อรถ EV มือสองในไทย วิธีเช็ก SoH สุขภาพแบตด้วย OBD วารันตีแบต 8 ปีโอนได้ไหม ราคาที่ควรจ่ายตามค่าเสื่อม และเช็กลิสต์ 10 ข้อก่อนจ่ายเงิน',
      lead: `EV มือสองราคาน่าสนใจ แต่ความเสี่ยงทั้งหมดอยู่ในก้อนแบตเตอรี่ก้อนเดียว — คู่มือนี้บอกว่า SoH เท่าไรถึงรับได้ ใช้เครื่องมืออะไรวัด และควรจ่ายเท่าไรโดยอิงเส้นค่าเสื่อมชุดเดียวกับเครื่องคำนวณของเว็บ`,
      pills: [
        `SoH ที่ดี ${formatNumber(USED_EV_DEFAULTS.soh, 0)}% ขึ้นไป`,
        `ต่ำกว่า ${formatNumber(BATTERY.lowSohPct, 0)}% เสี่ยงแบต`,
        'วารันตีแบต 8 ปี / 160,000 กม.',
        `ค่าเสื่อมปีที่ 5 เหลือ ${formatNumber(RESALE.evPctAt5Yr, 0)}%`,
      ],
      tldr: {
        path: '/used-ev/',
        label: 'เปิดเครื่องคำนวณ EV มือสองและสุขภาพแบต',
        items: [
          `SoH (State of Health) คือเปอร์เซ็นต์ความจุแบตที่เหลืออยู่ — ${formatNumber(USED_EV_DEFAULTS.soh, 0)}% ขึ้นไปถือว่าดี และ ${formatNumber(BATTERY.lowSohPct, 0)}% คือเส้นที่เครื่องคำนวณเริ่มคิดเงินเผื่อเปลี่ยนแบต`,
          'วารันตีแบตส่วนใหญ่ 8 ปี หรือ 160,000 กม. และโอนตามรถ ไม่ใช่ตามเจ้าของ',
          `EV มือสองอายุ 3 ปีเหลือราคาราว ${formatNumber(curve(3), 0)}% ของป้ายแดง และเหลือ ${formatNumber(RESALE.evPctAt5Yr, 0)}% ที่ปีที่ 5 — ใช้เป็นเพดานตั้งต้นตอนต่อรอง`,
          'อย่าเชื่อภาพหน้าจอ SoH ในประกาศ: ขอรายงานจากศูนย์หรือวัดซ้ำด้วย OBD2 ก่อนจ่ายเงิน',
        ],
      },
      sections,
      references: [
        {
          label: 'กรมการขนส่งทางบก (DLT)',
          url: 'https://www.dlt.go.th/',
          note: 'ขั้นตอนการโอนกรรมสิทธิ์รถยนต์ ตรวจสอบเล่มทะเบียน และอัตราภาษีรถประจำปี',
        },
        {
          label: 'สำนักงาน คปภ. (OIC)',
          url: 'https://www.oic.or.th/',
          note: 'ข้อมูลเงื่อนไขกรมธรรม์ประกันภัยรถยนต์ไฟฟ้าและการโอนสิทธิความคุ้มครอง',
        },
      ],
      faqs,
      ctaKeys: ['evInsurance', 'carLoan'],
      related: ['dc-charging-networks-thailand', 'tou-meter-guide', 'solar-roof-ev-sizing'],
      about: ['รถ EV มือสอง', 'สุขภาพแบตเตอรี่', 'วารันตีแบตเตอรี่', 'ค่าเสื่อมรถ EV'],
    });
  }

  /* ---------------------------------------------------------------- */
  /* 5) EV insurance guide                                            */
  /* ---------------------------------------------------------------- */

  function evInsuranceGuide() {
    const pick = (list, slug) => list.find((vehicle) => vehicle.slug === slug) || list[0];
    const dolphin = pick(EVS, 'byd-dolphin');
    const mg4 = pick(EVS, 'mg4-electric');
    const netaX = pick(EVS, 'neta-x');
    const ex5 = pick(EVS, 'geely-ex5');
    const seal = pick(EVS, 'byd-seal');
    const yarisAtiv = pick(ICES, 'toyota-yaris-ativ');
    const cityTurbo = pick(ICES, 'honda-city-turbo');
    const cityHev = pick(ICES, 'honda-city-ehev');
    const yarisCross = pick(ICES, 'toyota-yaris-cross-hev');
    const corollaCross = pick(ICES, 'toyota-corolla-cross-hev');

    /** มูลค่าเปลี่ยนแพ็คแบต คิดจากสมมติฐานเดียวกับเครื่องคำนวณ EV มือสอง (ปัดหลักห้าพัน). */
    const packValue = Math.round((EXAMPLE.batteryKwh * BATTERY.costPerKwh) / 5000) * 5000;
    /** ตัวอย่างทุนประกันที่ต่ำกว่าราคาป้าย 10% (ปัดหลักหมื่นเพื่ออ่านง่าย). */
    const insuredNineTenths = Math.round((dolphin.price * 0.9) / 10000) * 10000;
    /** เบี้ยต่ออายุ = 85–95% ของปีแรกเมื่อไม่มีเคลม ปัดเป็นหลักร้อยเพื่ออ่านง่าย. */
    const renewal = (vehicle) => {
      const low = Math.round((vehicle.insuranceYear * 0.85) / 500) * 500;
      const high = Math.round((vehicle.insuranceYear * 0.95) / 500) * 500;
      return `${THB(low)}–${THB(high)}`;
    };
    const ratioPct = (list) =>
      (list.reduce((sum, vehicle) => sum + vehicle.insuranceYear / vehicle.price, 0) / list.length) *
      100;
    const evRatio = ratioPct(EVS);
    const iceRatio = ratioPct(ICES);

    /** ช่วงเบี้ยของ EV ระดับราคาเริ่มต้น เทียบรถน้ำมัน/HEV ที่ราคาใกล้กัน. */
    const entryEv = [dolphin.insuranceYear, mg4.insuranceYear];
    const entryIce = [yarisAtiv.insuranceYear, cityTurbo.insuranceYear];
    const gapLow = Math.round(
      ((Math.min(...entryEv) - Math.max(...entryIce)) / Math.max(...entryIce)) * 100,
    );
    const gapHigh = Math.round(
      ((Math.max(...entryEv) - Math.min(...entryIce)) / Math.min(...entryIce)) * 100,
    );
    const annualGap = dolphin.insuranceYear - cityTurbo.insuranceYear;

    /** ตัวอย่างการหักค่าเสื่อมแบตที่พบบ่อยในตลาด ปีละ 10% เริ่มหักปีที่ 2. */
    const batteryDeduction = [0, 10, 20, 30, 40];
    const batteryRows = batteryDeduction.map((deductPct, index) => [
      `ปีที่ ${index + 1}`,
      THB(packValue),
      `${deductPct}%`,
      THB(Math.round((packValue * (100 - deductPct)) / 100)),
    ]);

    const coverageEv = 'แบต + สายชาร์จในรถ: รวม<br>Wallbox ที่บ้าน: ส่วนใหญ่ไม่รวม';
    const coverageHev = 'แบตไฮบริดขนาดเล็ก: รวมในชั้น 1<br>Wallbox: ไม่มี';
    const coverageIce = 'ไม่มีแบต EV<br>ไม่มี Wallbox';

    const premiumRows = [
      [
        `EV · ${esc(dolphin.name)} ${THB(dolphin.price)}`,
        THB(dolphin.insuranceYear),
        renewal(dolphin),
        coverageEv,
        '30–60 วัน',
      ],
      [
        `น้ำมัน · ${esc(cityTurbo.name)} ${THB(cityTurbo.price)}`,
        THB(cityTurbo.insuranceYear),
        renewal(cityTurbo),
        coverageIce,
        '7–14 วัน',
      ],
      [
        `EV · ${esc(netaX.name)} ${THB(netaX.price)}`,
        THB(netaX.insuranceYear),
        renewal(netaX),
        coverageEv,
        '30–60 วัน',
      ],
      [
        `ไฮบริด · ${esc(cityHev.name)} ${THB(cityHev.price)}`,
        THB(cityHev.insuranceYear),
        renewal(cityHev),
        coverageHev,
        '14–30 วัน',
      ],
      [
        `EV · ${esc(ex5.name)} ${THB(ex5.price)}`,
        THB(ex5.insuranceYear),
        renewal(ex5),
        coverageEv,
        '30–60 วัน',
      ],
      [
        `ไฮบริด · ${esc(yarisCross.name)} ${THB(yarisCross.price)}`,
        THB(yarisCross.insuranceYear),
        renewal(yarisCross),
        coverageHev,
        '14–30 วัน',
      ],
      [
        `EV · ${esc(seal.name)} ${THB(seal.price)}`,
        THB(seal.insuranceYear),
        renewal(seal),
        coverageEv,
        '30–60 วัน',
      ],
      [
        `ไฮบริด · ${esc(corollaCross.name)} ${THB(corollaCross.price)}`,
        THB(corollaCross.insuranceYear),
        renewal(corollaCross),
        coverageHev,
        '14–30 วัน',
      ],
    ];

    const lowerRows = [
      ['เพิ่มค่าเสียหายส่วนแรกจาก 2,000 เป็น 5,000 บาท', `ลดราว 5–10% (${THB(dolphin.insuranceYear * 0.05)}–${THB(dolphin.insuranceYear * 0.1)} จากเบี้ย ${esc(dolphin.name)})`],
      ['ระบุชื่อผู้ขับ 1–2 คน (named driver)', 'ลดราว 3–8%'],
      ['ระบุระยะทางจริงต่ำกว่า 15,000 กม./ปี', 'ลดราว 3–5%'],
      ['ติดกล้องหน้ารถหรือกล้อง GPS', 'ลดราว 2–5%'],
      ['ไม่เคลมเรื่องเล็ก เพื่อรักษาส่วนลดประวัติดี (NCB)', 'ลดได้ 20–40% ตามชั้น NCB'],
      ['รวมประกันบ้านกับรถไว้บริษัทเดียว', 'ลดราว 5–10%'],
    ];

    const sections = [
      {
        id: 'why-premium',
        title: 'ทำไมเบี้ยประกันรถ EV ถึงแพงกว่า',
        body: [
          p(
            'ถ้าเอารถ EV กับรถน้ำมันที่ราคาเท่ากันมาทำประกันชั้น 1 พร้อมทุนประกันเท่ากัน เบี้ยของ EV จะสูงกว่าราว 10–28% ตามตัวเลขที่เว็บนี้ใช้คำนวณ เหตุผลไม่ใช่เพราะคนขับ EV ขับแย่กว่า แต่เพราะ “ถ้าชนขึ้นมาแล้วต้องเปลี่ยนของ” มันแพงกว่ากันคนละเรื่อง',
          ),
          ul([
            'ของชิ้นใหญ่ที่สุดในรถคือแบตเตอรี่ ไม่ใช่เครื่องยนต์ — แพ็คแบตมีมูลค่ามากกว่าครึ่งของราคารถ ถ้าโดนกระแทกใต้ท้องจนต้องเปลี่ยนทั้งแพ็ค บริษัทต้องจ่ายก้อนเดียวที่ใหญ่กว่าค่าเครื่องยนต์ทั้งลูก',
            'อะไหล่ตัวถังกับระบบไฟเปลี่ยนยกชุด ไม่ซ่อมเป็นชิ้น — ไฟหน้าแบบ LED กันชนที่ฝังเซนเซอร์ และกระจกที่มีกล้องหลัง หลายรุ่นต้องสั่งทั้งชุด',
            'ชนครั้งเดียวอาจถึงขั้นตัดจ่ายเป็นเงินก้อน — เมื่อค่าซ่อมเกิน 70–80% ของทุนประกัน บริษัทจะจ่ายเป็นเงินสดแทนการซ่อม และเงินก้อนนั้นคือความเสี่ยงที่เขาเผื่อไว้ในเบี้ยทุกปี',
            'ศูนย์ซ่อมและช่างมีน้อยกว่ารถน้ำมัน — รถต้องรออะไหล่นานขึ้น บริษัทจึงคิดเผื่อค่าใช้จ่ายช่วงที่รถจอดซ่อมไว้ด้วย',
          ]),
          p(
            `สรุปสั้น ๆ: บริษัทคิดเบี้ยจาก ทุนประกัน (ราคารถ) × อัตราเบี้ยของกลุ่มรถ แล้วปรับด้วยประวัติผู้ขับ อัตราของ EV สูงกว่าเพราะความเสียหายต่อครั้งแพงกว่า ไม่ใช่เพราะความถี่ที่ชนมากกว่า`,
          ),
          p(
            `ในชุดข้อมูล 20 รุ่น EV และ 15 รุ่นน้ำมัน/ไฮบริดที่เว็บนี้ใช้ เบี้ยประกันของ EV เฉลี่ยอยู่ที่ประมาณ ${formatNumber(evRatio, 1)}% ของราคารถ ส่วนรถน้ำมันและไฮบริดอยู่ที่ประมาณ ${formatNumber(iceRatio, 1)}% — ใกล้กันจนหลายคนคิดว่าเท่ากัน แต่พอคิดเป็นเงินที่จ่ายจริงทุกปี ส่วนต่างจะชัดขึ้น`,
          ),
        ].join('\n          '),
      },
      {
        id: 'words',
        title: 'คำ 5 คำที่ต้องเข้าใจก่อนซื้อหรือต่อประกัน',
        body: [
          p(
            'กรมธรรม์เขียนด้วยภาษากฎหมาย แต่จริง ๆ มีแค่ 5 คำที่ทำให้คุณจ่ายเงินมากหรือน้อยกว่าที่คิด ถ้าเข้าใจ 5 คำนี้ อ่านเงื่อนไขที่เหลือได้เร็วขึ้นมาก',
          ),
          table({
            caption: 'คำที่เจอบ่อยในกรมธรรม์รถ EV พร้อมตัวอย่างเป็นเงินจริง',
            head: ['คำในกรมธรรม์', 'แปลว่า', 'ตัวอย่างที่เห็นภาพ'],
            rows: [
              [
                'ทุนประกัน',
                'เงินสูงสุดที่บริษัทจ่ายให้รถคันนี้ ส่วนใหญ่ใช้ราคารถตอนทำประกันเป็นตัวตั้ง',
                `ประกาศขาย ${THB(dolphin.price)} แต่ทำทุนประกัน ${THB(insuredNineTenths)} เบี้ยจะถูกลง แต่วันที่รถหายคุณได้ไม่เกินจำนวนที่เอาประกัน`,
              ],
              [
                'ค่าเสียหายส่วนแรก (Deductible)',
                'เงินที่คุณจ่ายเองทุกครั้งที่เคลม บริษัทจ่ายเฉพาะส่วนที่เกินจากจำนวนนี้',
                'ตั้งไว้ 2,000 บาท เคลมซ่อม 30,000 บาท = คุณจ่าย 2,000 บริษัทจ่าย 28,000',
              ],
              [
                'หักค่าเสื่อมแบตตามปี',
                'แบตมีอายุ บริษัทจึงคิดมูลค่าตามปีที่ใช้ ไม่ใช่ราคาใหม่',
                `ปีที่ 5 แพ็ค ${THB(packValue)} เหลือวงเงิน ${THB(Math.round(packValue * 0.6))} ส่วนที่เกินคุณจ่ายเอง`,
              ],
              [
                'ซ่อมห้าง / ซ่อมอู่ EV',
                'ห้างคือศูนย์ที่แบรนด์รับรองและใช้อะไหล่แท้ อู่ EV คืออู่ที่ผ่านการรับรองงานระบบไฟแรงดันสูง',
                'เลือกซ่อมห้างเบี้ยสูงกว่าเล็กน้อย แต่เลือกอู่ต้องมั่นใจว่าอู่รับ EV จริง',
              ],
              [
                'ชั้น 1 / 2+ / 3+',
                'ชั้น 1 คุ้มครองทั้งรถเราและคู่กรณี ส่วน 2+ และ 3+ ไม่คุ้มครองรถเราเมื่อเราเป็นฝ่ายผิด',
                'EV เกือบทั้งหมดจึงทำชั้น 1 เพราะค่าแบตสูงจนซ่อมเองไม่ไหว',
              ],
            ],
          }),
        ].join('\n          '),
      },
      {
        id: 'premium-table',
        title: 'เบี้ยประกัน EV vs รถน้ำมัน/HEV ระดับราคาใกล้กัน',
        body: [
          p(
            'ตารางนี้จับคู่รถทีละคู่ที่ราคาใกล้กัน เพื่อให้เห็นว่าเงินที่จ่ายต่างกันจริงปีละเท่าไร ตัวเลขปีที่ 1 คือค่าเบี้ยที่ใช้อยู่ในเครื่องคำนวณต้นทุนรวมของเว็บนี้ (ทุนประกันเท่ากับราคาป้าย) ส่วนปีที่ 2–3 คิดจาก 85–95% ของปีแรกเมื่อไม่มีเคลม',
          ),
          table({
            caption:
              'เบี้ยชั้น 1 โดยประมาณ ณ ปลายปี 2026 — เบี้ยจริงขึ้นกับอายุผู้ขับ ประวัติเคลม ที่จอด และบริษัทที่เลือก',
            head: [
              'คันและราคาป้าย',
              'เบี้ยปีที่ 1',
              'เบี้ยต่ออายุปีที่ 2–3',
              'แบต · สายชาร์จ · Wallbox',
              'รออะไหล่',
            ],
            rows: premiumRows,
          }),
          p(
            `อ่านตารางนี้ให้เห็น 2 อย่าง อย่างแรก ส่วนต่างของเบี้ยต่อปีอยู่ในหลักพันถึงหลักหมื่น ไม่ใช่หลักแสน และอย่างที่สอง คู่รถระดับบนสุด เบี้ย EV กับไฮบริดเริ่มใกล้กัน เพราะรถไฮบริดราคาสูงก็มีอะไหล่แพงไม่แพ้กัน — ยิ่งราคารถสูง ข้อเสียเปรียบของ EV เรื่องเบี้ยประกันยิ่งแคบลง`,
          ),
          p(
            `ถ้าจะเทียบให้เห็นเป็นก้อนเดียว: ${esc(dolphin.name)} จ่ายเบี้ยปีละ ${THB(dolphin.insuranceYear)} ส่วน ${esc(cityTurbo.name)} จ่าย ${THB(cityTurbo.insuranceYear)} ต่างกันปีละ ${THB(annualGap)} หรือ ${THB(annualGap * 10)} ใน 10 ปี ซึ่งเป็นตัวเลขที่ถูกบวกเข้าไปในต้นทุนรวมทุกปีอยู่แล้ว`,
          ),
        ].join('\n          '),
      },
      {
        id: 'battery-clauses',
        title: 'หักค่าเสื่อมแบตเตอรี่ตามปี คืออะไร และกระทบเงินในกระเป๋าแค่ไหน',
        body: [
          p(
            'นี่คือเงื่อนไขที่คนซื้อประกัน EV พลาดมากที่สุด ถ้าแบตเสียหายจนต้องเปลี่ยน บริษัทจะไม่จ่ายราคาแบตใหม่ แต่จ่ายตาม “มูลค่าที่เหลือ” ของแบตตามอายุรถ เช่น หักปีละ 10% เริ่มหักตั้งแต่ปีที่ 2',
          ),
          table({
            caption: `ตัวอย่างแพ็คแบต ${formatNumber(EXAMPLE.batteryKwh, 1)} kWh มูลค่าเปลี่ยนจริง ${THB(packValue)} (คิด ${THB(BATTERY.costPerKwh)}/kWh ตามสมมติฐานเดียวกับเครื่องคำนวณ EV มือสอง)`,
            head: ['ปีที่ถือครอง', 'มูลค่าแบตอ้างอิง', 'ถูกหักค่าเสื่อม', 'วงเงินที่บริษัทจ่ายสูงสุด'],
            rows: batteryRows,
          }),
          p(
            `แปลว่าถ้าแบตของคุณเสียหายหนักในปีที่ 5 บริษัทจ่ายให้ไม่เกิน ${THB(Math.round(packValue * 0.6))} ส่วนที่เหลืออีก ${THB(Math.round(packValue * 0.4))} คุณต้องรับเอง นี่คือเหตุผลที่คู่มือนี้บอกให้ถามเงื่อนไขนี้ก่อนเซ็นทุกครั้ง ไม่ใช่ถามตอนเคลม`,
          ),
          p('ในสัญญา ให้หาประโยค 3 แบบนี้ให้เจอ:'),
          ul([
            '“ค่าเสื่อมของแบตเตอรี่เป็นไปตามอายุการใช้งาน” — ต้องถามต่อว่าปีละกี่เปอร์เซ็นต์ และเริ่มหักปีไหน',
            '“ความเสียหายต่อแบตเตอรี่จากอุบัติเหตุ” — มีวงเงินสูงสุดเท่าไร และนับรวมกับทุนประกันหรือแยกวงเงิน',
            '“ความเสียหายจากน้ำท่วมหรือจมน้ำ” — บางกรมธรรม์คุ้มครอง บางฉบับยกเว้น ต้องเห็นเป็นลายลักษณ์อักษร',
          ]),
        ].join('\n          '),
      },
      {
        id: 'checklist',
        title: 'เช็กลิสต์ 5 ข้อที่ต้องถามก่อนซื้อหรือต่อประกัน EV',
        body: [
          p(
            'พก 5 ข้อนี้ไปถามตัวแทนหรือพิมพ์ถามในแชตได้เลย ถ้าเจ้าหน้าที่ตอบไม่ได้ทั้ง 5 ข้อ ให้ถือว่านี่ไม่ใช่กรมธรรม์ที่ออกแบบมาสำหรับ EV',
          ),
          ol([
            'คุ้มครองแบตเตอรี่จากการกระแทกใต้ท้องและน้ำท่วมไหม — ถามแยกเป็นสองกรณี เพราะหลายฉบับคุ้มครองอุบัติเหตุแต่ยกเว้นน้ำท่วม',
            'เงื่อนไขหักค่าเสื่อมแบตตามปีเป็นอย่างไร — ปีละกี่เปอร์เซ็นต์ เริ่มหักปีที่เท่าไร และมีเพดานวงเงินต่อปีหรือไม่',
            'ซ่อมห้างหรือซ่อมอู่ EV — ระบุไว้ในกรมธรรม์ว่าแบบไหน และถ้าเป็นอู่ ต้องเป็นอู่ที่ผ่านการรับรองงานระบบไฟแรงดันสูง',
            'คุ้มครอง Wallbox และสายชาร์จที่บ้านไหม — ในรถมักรวมมาให้ แต่ตู้ชาร์จที่บ้านส่วนใหญ่ต้องซื้อความคุ้มครองเพิ่ม',
            'ทำอย่างไรให้เบี้ยปีที่ 2 ลดลง — ถามเรื่องค่าเสียหายส่วนแรกและการระบุชื่อผู้ขับ และขอใบเสนอราคา 2 แบบมาเทียบกัน',
          ]),
          p(
            `ถ้าตัวแทนตอบว่า “EV ก็เหมือนรถทั่วไป” ให้เปลี่ยนคนคุย เพราะค่าแบตอย่างเดียวคือ ${THB(packValue)} ซึ่งมากพอที่จะทำให้การเคลมครั้งเดียวต่างกันเป็นแสนบาท`,
          ),
        ].join('\n          '),
      },
      {
        id: 'lower-premium',
        title: 'วิธีลดเบี้ยปีที่ 2 ให้จ่ายน้อยลงจริง',
        body: [
          p(
            'เบี้ยปีแรกมักถูกล็อกด้วยโปรของไฟแนนซ์หรือตัวแทนขายรถ แต่ปีที่ 2 เป็นปีแรกที่คุณต่อเองได้จริง และเป็นปีที่หลายคนจ่ายแพงเกินจำเป็นเพราะต่ออัตโนมัติกับเจ้าเดิม',
          ),
          table({
            caption: `ผลต่อเบี้ยเป็นค่าประมาณจากเบี้ยปีแรกของ ${esc(dolphin.name)} (${THB(dolphin.insuranceYear)}/ปี) — ทำหลายข้อพร้อมกันผลลัพธ์อาจไม่บวกกันตรง ๆ`,
            head: ['สิ่งที่ทำ', 'ผลต่อเบี้ยปีที่ 2'],
            rows: lowerRows,
          }),
          p(
            'ลำดับที่คุ้มที่สุดสำหรับคนส่วนใหญ่คือ เริ่มจากเก็บ NCB ให้ครบก่อน (ไม่เคลมเรื่องเล็ก ๆ ที่มีค่าเสียหายใกล้กับค่าเสียหายส่วนแรก) แล้วค่อยเพิ่มค่าเสียหายส่วนแรก และปิดท้ายด้วยการเทียบราคา 3–4 เจ้า โดยใช้ทุนประกันและความคุ้มครองชุดเดียวกันเป็นฐานในการเทียบ',
          ),
          p(
            `ข้อควรระวัง: อย่าลดทุนประกันลงเพื่อให้เบี้ยถูก เพราะวันที่รถหายหรือถูกชนหนักจนซ่อมไม่ไหว คุณจะได้เงินไม่พอซื้อคันใหม่ และอย่าเปลี่ยนบริษัทโดยไม่เช็กว่า NCB ที่สะสมมาถูกโอนไปด้วย`,
          ),
        ].join('\n          '),
      },
      {
        id: 'tco-impact',
        title: 'เบี้ยประกันกระทบต้นทุนรวม 5–10 ปีแค่ไหน',
        body: [
          p(
            `เบี้ยประกันเป็นค่าใช้จ่ายที่จ่ายทุกปีแบบไม่ขาด จึงควรถูกคิดรวมเข้าไปในต้นทุนการเป็นเจ้าของรถตั้งแต่ต้น ต่างกันปีละ ${THB(annualGap)} ฟังดูไม่มาก แต่พอบวกไป 10 ปีคือ ${THB(annualGap * 10)} ซึ่งมากพอจะกลบส่วนต่างค่าไฟที่คุณประหยัดได้ในบางปี`,
          ),
          p(
            `ถ้าอยากเห็นภาพรวมทั้งก้อน — ค่างวด ดอกเบี้ย ค่าไฟ ค่าประกัน ค่าบำรุงรักษา และมูลค่าขายต่อ — ใส่รุ่นที่สนใจลงใน<a href="${link('/')}">เครื่องคำนวณต้นทุนรวม EV vs น้ำมัน 5–10 ปี</a> แล้วเปิดช่องประกันในหมวดรายจ่ายต่อปี จะเห็นทันทีว่าเบี้ยประกันเปลี่ยนผลลัพธ์กี่บาท`,
          ),
          p(
            `ถ้าคุณกำลังดูรถมือสองอยู่ อย่าลืมว่าเบี้ยของรถมือสองคิดจากราคาที่คุณจ่ายจริง ไม่ใช่ราคาป้ายแดง ลองใส่ราคาที่ประกาศขายลงใน<a href="${link('/used-ev/')}">เครื่องคำนวณ EV มือสองและสุขภาพแบต</a> ระบบจะปรับค่าเบี้ยตามทุนประกันให้อัตโนมัติ พร้อมเทียบกับป้ายแดงและรถน้ำมันในงบเดียวกัน`,
          ),
          p(
            `ก่อนเซ็น ให้เทียบรุ่นที่เล็งไว้กับคู่แข่งราคาใกล้กันใน<a href="${link('/compare/')}">คู่เปรียบเทียบทั้ง ${EVS.length * ICES.length} คู่</a> และอ่าน<a href="${link('/guides/used-ev-buying-guide/')}">คู่มือซื้อ EV มือสอง</a>ถ้ารถคันนั้นอยู่นอกวารันตีแบตแล้ว`,
          ),
        ].join('\n          '),
      },
    ];

    const faqs = [
      {
        q: 'ทำไมประกันรถ EV แพงกว่ารถน้ำมันที่ราคาเท่ากัน?',
        a: `เพราะความเสียหายต่อครั้งแพงกว่า แพ็คแบตมีมูลค่ามากกว่าครึ่งของราคารถ และอะไหล่หลายชิ้นต้องเปลี่ยนยกชุด ในชุดข้อมูลของเว็บนี้เบี้ย EV เฉลี่ยอยู่ที่ประมาณ ${formatNumber(evRatio, 1)}% ของราคารถ ส่วนรถน้ำมันและไฮบริดอยู่ที่ประมาณ ${formatNumber(iceRatio, 1)}%`,
      },
      {
        q: 'ค่าเสียหายส่วนแรก (Deductible) ตั้งเท่าไรดี?',
        a: 'ถ้าขับไม่เยอะและมีเงินสำรอง ตั้งไว้ 3,000–5,000 บาทจะช่วยลดเบี้ยได้ราว 5–10% แต่ถ้าขับเยอะในกรุงเทพฯ หรือปล่อยให้คนอื่นขับด้วย ตั้ง 1,000–2,000 บาทจะปลอดภัยกับกระเป๋ากว่า เพราะจ่ายเองทุกครั้งที่เคลม',
      },
      {
        q: 'ประกัน EV คุ้มครองแบตเตอรี่จริงไหม?',
        a: `คุ้มครองถ้าซื้อชั้น 1 และเงื่อนไขระบุไว้ชัด แต่เกือบทุกฉบับมี “การหักค่าเสื่อมตามปี” เช่น หักปีละ 10% เริ่มปีที่ 2 ทำให้ปีที่ 5 วงเงินเหลือราว 60% ของมูลค่าแบต (จากแพ็ค ${THB(packValue)} เหลือราว ${THB(Math.round(packValue * 0.6))})`,
      },
      {
        q: 'Wallbox ที่บ้านและสายชาร์จอยู่ในความคุ้มครองไหม?',
        a: 'สายชาร์จที่มากับรถมักรวมอยู่ในความคุ้มครองอุปกรณ์ประจำรถ แต่ Wallbox ที่ติดตั้งเพิ่มที่บ้านส่วนใหญ่ไม่รวม ต้องซื้อความคุ้มครองเพิ่มหรือผูกกับประกันบ้าน ถ้าไม่ได้แจ้งไว้แล้วไฟดูดเสียหายจะไม่ได้รับเงิน',
      },
      {
        q: 'ต้องซ่อมห้างเท่านั้นหรือใช้ซ่อมอู่ EV ได้?',
        a: 'เลือกได้ทั้งสองแบบแต่ผลต่างกัน ซ่อมห้างเบี้ยสูงกว่าเล็กน้อยแต่อะไหล่แท้และมีความรับผิดชอบของศูนย์ชัดเจน ส่วนอู่ EV เบี้ยถูกกว่าแต่ต้องเป็นอู่ที่ผ่านการรับรองงานระบบไฟแรงดันสูงจริง ถ้าไม่มั่นใจให้เลือกซ่อมห้างไว้ก่อนในปีแรก',
      },
      {
        q: 'ทำอย่างไรให้เบี้ยต่ออายุปีที่ 2 ลดลง?',
        a: 'เริ่มจากรักษา NCB ด้วยการไม่เคลมเรื่องเล็ก เพิ่มค่าเสียหายส่วนแรก ระบุชื่อผู้ขับและระยะทางจริง แล้วเทียบใบเสนอราคา 3–4 เจ้าด้วยทุนประกันเดียวกัน ถ้าทำครบหลายข้อ เบี้ยมักลดลงได้ 15–30% จากปีแรก',
      },
    ];

    return guidePage({
      slug: 'ev-insurance-guide',
      h1: 'คู่มือประกันรถ EV ในไทย: ทำไมเบี้ยแพง เช็กเงื่อนไขแบตเตอรี่ และวิธีลดเบี้ยปีที่ 2',
      eyebrow: 'คู่มือ · ประกันรถ EV',
      title: `คู่มือประกันรถ EV ในไทย: ทำไมเบี้ยแพง เช็กเงื่อนไขแบต และวิธีลดเบี้ยปีที่ 2 | ${SITE_NAME}`,
      description:
        'คู่มือประกันรถ EV ในไทยแบบอ่านง่าย: ทำไมเบี้ยแพงขึ้น ค่าเสียหายส่วนแรก ทุนประกัน หักค่าเสื่อมแบตตามปี ตารางเทียบเบี้ย EV กับน้ำมัน/HEV และวิธีลดเบี้ยปีที่ 2',
      lead: `ประกันรถ EV ไม่ได้แพงเพราะ “เป็นรถไฟฟ้า” แต่แพงเพราะของที่ต้องเปลี่ยนมันแพง — คู่มือนี้แยกให้เห็นทีละบาทว่าเบี้ยมาจากไหน ค่าเสียหายส่วนแรกและทุนประกันทำงานอย่างไร แบตถูกหักค่าเสื่อมปีละเท่าไร และมีวิธีไหนบ้างที่ลดเบี้ยปีที่ 2 ได้จริง`,
      pills: [
        `เบี้ย EV เฉลี่ย ${formatNumber(evRatio, 1)}% ของราคารถ`,
        `เบี้ยน้ำมัน/HEV ${formatNumber(iceRatio, 1)}%`,
        `แพ็คแบต ${formatNumber(EXAMPLE.batteryKwh, 1)} kWh = ${THB(packValue)}`,
        'เช็กลิสต์ 5 ข้อก่อนเซ็น',
      ],
      tldr: {
        path: '/',
        label: 'เปิดเครื่องคำนวณต้นทุนรวม 5–10 ปี',
        items: [
          `EV ราคา ${THB(dolphin.price)} อย่าง ${esc(dolphin.name)} เบี้ยชั้น 1 ราว ${THB(dolphin.insuranceYear)}/ปี ขณะที่รถน้ำมันหรือ HEV ราคาใกล้กันอยู่ที่ ${THB(Math.min(...entryIce))}–${THB(Math.max(...entryIce))}/ปี — EV แพงกว่าราว ${gapLow}–${gapHigh}%`,
          `ต่ออายุปีที่ 2–3 เบี้ยมักลดลง 5–15% ถ้าไม่มีเคลม (${esc(dolphin.name)} เหลือราว ${renewal(dolphin)}/ปี) และลดได้อีก 5–10% ถ้าเพิ่มค่าเสียหายส่วนแรก`,
          `แพ็คแบต ${formatNumber(EXAMPLE.batteryKwh, 1)} kWh มีมูลค่าเปลี่ยนจริงราว ${THB(packValue)} — กรมธรรม์ส่วนใหญ่หักค่าเสื่อมปีละ 10% เริ่มปีที่ 2 จึงเหลือวงเงินราว ${THB(Math.round(packValue * 0.6))} ในปีที่ 5`,
          'ก่อนเซ็น ถามให้ครบ 5 ข้อ: แบตจากการกระแทกใต้ท้องและน้ำท่วม เงื่อนไขหักค่าเสื่อม ซ่อมห้างหรือซ่อมอู่ EV Wallbox และวิธีลดเบี้ยปีที่ 2',
        ],
      },
      sections,
      references: [
        {
          label: 'สำนักงาน คปภ. (OIC)',
          url: 'https://www.oic.or.th/',
          note: 'หลักเกณฑ์กรมธรรม์ประกันภัยรถยนต์ไฟฟ้า ความคุ้มครองแบตเตอรี่ และสิทธิผู้เอาประกันภัย',
        },
        {
          label: 'กรมการขนส่งทางบก (DLT)',
          url: 'https://www.dlt.go.th/',
          note: 'ข้อกำหนดการจดทะเบียน พ.ร.บ. และภาษีประจำปีสำหรับรถยนต์ไฟฟ้า',
        },
      ],
      faqs,
      ctaKeys: ['evInsurance', 'carLoan', 'wallboxAffiliate'],
      related: ['used-ev-buying-guide', 'tou-meter-guide', 'dc-charging-networks-thailand'],
      about: ['ประกันรถ EV', 'ค่าเสียหายส่วนแรก', 'แบตเตอรี่รถ EV', 'เบี้ยประกันรถยนต์'],
    });
  }

  return {
    index,
    bySlug: {
      'tou-meter-guide': touMeterGuide,
      'dc-charging-networks-thailand': dcNetworksGuide,
      'solar-roof-ev-sizing': solarSizingGuide,
      'used-ev-buying-guide': usedEvGuide,
      'ev-insurance-guide': evInsuranceGuide,
    },
  };
}
