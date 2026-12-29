# HANDOFF — ev-solar-thai

- **Updated**: 2026-12-29 22:35 (Updated by: Vibe)
- **Status**: IN_PROGRESS
- **Project Path**: `C:\Users\kritt\.gemini\antigravity\scratch\ev-solar-thai`
- **Goal**: Build a zero-cost static Thai Micro-Tools & Programmatic SEO web app ("EVSolarThai") for EV vs ICE 5–10 year TCO comparison, TOU home charging cost, and Home Solar + EV ROI, with 120+ pre-rendered car comparison SEO pages and config-driven CPA/Affiliate/AdSense slots. **v3** adds the competitor-beating buyer layer: road trip simulator, Thai annual road tax, 1-click HEV shortcut and a LINE-ready summary.

## Active Plan (Task Queue)
- [x] Architecture & monetization plan approved by user
- [x] Milestone 1: Build complete zero-dependency Node.js SSG (`ev-solar-thai`) with 3 interactive calculators, 12 EV × 10 ICE/HEV dataset (120 Programmatic SEO pages), shared `calc.mjs` engine, SVG break-even charts, `data/monetization.json`, `sitemap.xml`, `robots.txt`, and `node --test` suite (**124 HTML pages in 931 ms, 39/39 tests PASS**)
- [x] Milestone 2: Upgrade to **v2 (9/10 Buyer-Grade + Anti-AI Editorial Redesign)**: Cash/Financing monthly cashflow mode, Resale Value (Depreciation) toggle, Home TOU vs Normal vs Condo preset + Wallbox setup cost, collapsible Custom Dealer-Quote overrides, Real-world Range & 20→80% DC charge time + Honest Neutral Verdict, fix all v1 UX bugs, and overhaul CSS to calm editorial-financial aesthetic — **DONE: 124 HTML pages in 510 ms, 73/73 tests PASS, 0 FAIL; new shared `src/view.mjs` keeps SSG and browser verdict markup identical**
- [/] Milestone 3: Local preview & deploy to Cloudflare Pages / GitHub Pages + connect custom domain, Google Search Console, AdSense & CPA/Affiliate links
## Key Decisions & Guardrails
- **Stack**: Zero-dependency Node.js ESM Static Site Generator (`build.mjs`) + shared pure JS calculation engine (`src/calc.mjs`) used both at build-time (for static HTML SEO pre-rendering) and client-side (for live interactivity). No heavy framework dependencies so it runs forever with zero maintenance.
- **Monetization Config**: All AdSense IDs and CPA/Affiliate URLs live in `data/monetization.json` so owner can activate/update links without touching code. When empty, ad placeholders collapse cleanly.
- **SEO**: Every generated comparison page (`/compare/<ev>-vs-<ice>/index.html`) must include unique Thai `<title>`, `<meta description>`, canonical URL, Open Graph tags, JSON-LD (`FAQPage` + `WebApplication`), pre-rendered default verdict for Googlebot, interactive pre-loaded calculator, and internal cross-links.
- **Safety**: Do NOT publish externally, buy domains, or commit secrets.

## Last Action & Next Exact Step
- **Last Action**: Completed Milestone 2 (v2) via Vibe — added flat-rate loan mode with true monthly out-of-pocket cashflow, resale/depreciation toggle with gross vs net TCO, 3 realistic Thai charging-lifestyle presets with home setup cost, collapsible dealer-quote overrides, real-world range + DC 20→80% time, honest neutral verdict (EV / ICE-HEV / สูสีกัน) with 3 input-derived reasons, fixed all v1 UX bugs (no green pill when EV loses, no `ประหยัด −฿`, no dead CTA cards), full editorial CSS rewrite. Verified `node build.mjs` (124 HTML pages, 124 sitemap URLs in 510 ms) and `node --test tests/*.test.mjs` (**73/73 PASS, 0 FAIL**).
- **Next Exact Step**: Owner previews locally (`node serve.mjs` → `http://localhost:4173`), checks the loan-mode + condo verdict by eye on desktop and 360 px mobile, then deploys `dist/` to Cloudflare Pages / GitHub Pages and fills `data/monetization.json` with AdSense + CPA/Affiliate URLs (CTA cards render only when `url` is non-empty).

## Takeover Command (When Antigravity Weekly Quota Runs Out)
```powershell
vibe --workdir "C:\Users\kritt\.gemini\antigravity\scratch\ev-solar-thai" "อ่าน HANDOFF.md แล้วทำต่อในโหมด Self-Supervised (ใช้ dsh-overseer ตรวจงานก่อนปิด milestone) และอัปเดต HANDOFF.md หลังจบทุกขั้น"
```
