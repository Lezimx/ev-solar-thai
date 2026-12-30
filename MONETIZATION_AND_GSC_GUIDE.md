# MONETIZATION_AND_GSC_GUIDE — EVSolarThai

คู่มือตั้งค่าเงินและ SEO แบบ config-driven ทั้งหมดแก้ที่ไฟล์เดียว: `data/monetization.json`
หลังแก้ทุกครั้งให้รัน `node build.mjs` แล้ว `node --test tests/*.test.mjs` ก่อน push
(workflow `.github/workflows/pages.yml` จะ build + test + deploy ขึ้น GitHub Pages ให้เอง)

- เว็บจริง: `https://lezimx.github.io/ev-solar-thai/`
- Sitemap: `https://lezimx.github.io/ev-solar-thai/sitemap.xml`
- ค่าเริ่มต้นทั้งไฟล์เป็นค่าว่าง = ฟีเจอร์นั้นไม่เรนเดอร์อะไรเลย (ไม่มีช่องโหว่ ไม่มีลิงก์ตาย)

---

## 1) Google Search Console + `googleSiteVerification`

### 1.1 ส่ง sitemap

1. เปิด `https://search.google.com/search-console` → **เพิ่มพร็อพเพอร์ตี้**
2. เลือก **คำนำหน้า URL** (URL prefix) แล้วใส่ `https://lezimx.github.io/ev-solar-thai/`
   (ห้ามใช้แบบ Domain เพราะเราไม่ได้ถือ DNS ของ `github.io`)
3. เมนูซ้าย → **Sitemaps** → ใส่ `sitemap.xml` → ส่ง
   ระบบจะอ่าน `https://lezimx.github.io/ev-solar-thai/sitemap.xml` (309 URL: 5 หน้าหลัก + 4 คู่มือ + 300 หน้าคู่เปรียบเทียบ)

### 1.2 ยืนยันความเป็นเจ้าของด้วยแท็ก HTML

1. ในหน้าตรวจสอบสิทธิ์ เลือกวิธี **แท็ก HTML**
2. Google จะให้แท็กหน้าตาแบบนี้ — คัดลอก **เฉพาะค่าใน `content`**
   ```html
   <meta name="google-site-verification" content="คัดลอกค่านี้" />
   ```
3. วางค่าใน `data/monetization.json`:
   ```json
   "googleSiteVerification": "ค่า-ที่-คัดลอก-มา"
   ```
4. `node build.mjs` → push → รอ deploy เสร็จ แล้วกลับไปกด **ยืนยัน**
   ตรวจผลเร็ว ๆ ได้ที่ View Source ของหน้าแรก ต้องเห็น `<meta name="google-site-verification" ...>`
5. ปล่อยให้เป็น `""` เมื่อยังไม่ต้องการยืนยัน — เทมเพลตจะไม่เรนเดอร์แท็กนี้เลย

---

## 2) เปิด Google AdSense

1. สมัครที่ `https://adsense.google.com` → **เพิ่มไซต์** → ใส่ `lezimx.github.io`
   (AdSense มองระดับโดเมน ไม่ใช่ระดับโฟลเดอร์)
2. รอรีวิว — ข้อกำหนดสำคัญคือต้องมีเนื้อหาจริงจำนวนหนึ่ง ซึ่งตอนนี้มี 309 หน้า + คู่มือ 4 ฉบับ
3. เมื่อได้ Publisher ID (`ca-pub-XXXXXXXXXXXXXXXX`) แล้วใส่:
   ```json
   "adsenseClient": "ca-pub-XXXXXXXXXXXXXXXX",
   "adsenseSlots": { "inArticle": "", "footer": "" }
   ```
4. พฤติกรรมของเทมเพลต:
   - `adsenseClient` ว่าง → ไม่มีสคริปต์ ไม่มีช่องโฆษณาเลย
   - มี `adsenseClient` แต่ `adsenseSlots.inArticle` ว่าง → เรนเดอร์กรอบพร้อมป้าย "โฆษณา" (placeholder) และโหลดสคริปต์ AdSense (ใช้กับ Auto ads ได้)
   - มีทั้งคู่ → เรนเดอร์ `<ins class="adsbygoogle">` พร้อม `data-ad-client` / `data-ad-slot` จริง
5. สร้าง Ad unit ใน AdSense → คัดลอก `data-ad-slot` (ตัวเลข 10 หลัก) → ใส่ที่ `adsenseSlots.inArticle`
6. **ข้อควรรู้:** AdSense ต้องการ `ads.txt` ที่รากโดเมน คือ `https://lezimx.github.io/ads.txt`
   ซึ่งอยู่นอกโปรเจกต์นี้ (ต้องไปวางใน repo ที่ publish เป็น user site `lezimx.github.io`)
   ถ้าไม่มี ads.txt โฆษณายังแสดงได้ แต่จะถูกลดดีมานด์ — ถ้าอยากครบ ให้ใช้ custom domain แล้ววาง `ads.txt` ที่ราก

---

## 3) ใส่ลิงก์ CPA / Affiliate ภาษาไทย

ทั้ง 4 ช่องอยู่ใน `"ctaLinks"` — การ์ดจะเรนเดอร์เฉพาะเมื่อ `url` ไม่ว่าง และ `enabled` ไม่ใช่ `false`
ถ้า `url` ว่าง ระบบจะแสดงลิงก์เครื่องมือภายในเว็บแทน (ไม่มีการ์ดตาย ไม่มี `href=""`)

| คีย์ | ใช้ที่ | ตัวอย่างผู้ให้บริการ |
|---|---|---|
| `evInsurance` | หน้าแรก, คู่มือ TOU, คู่มือ DC, คู่มือ EV มือสอง, หน้าคู่เปรียบเทียบ | นายหน้าประกันรถ EV / เทียบเบี้ย |
| `carLoan` | หน้าแรก, คู่มือ DC, คู่มือโซลาร์, คู่มือ EV มือสอง | สินเชื่อรถยนต์ EV ดอกเบี้ยต่ำ |
| `wallboxAffiliate` | หน้าแรก, ค่าไฟชาร์จ, คู่มือ TOU, คู่มือโซลาร์ | ร้านติดตั้ง wallbox / เครื่องชาร์จ |
| `solarQuote` | หน้าแรก, โซลาร์, คู่มือโซลาร์, คู่มือ TOU | บริษัทโซลาร์รูฟที่รับใบเสนอราคา |

ตัวอย่างการแก้ (ใส่ URL จริงของคุณเอง):
```json
"evInsurance": {
  "label": "เทียบประกันรถ EV",
  "sublabel": "เทียบเบี้ย 5 บริษัท ฟรี ไม่มีค่าใช้จ่าย",
  "url": "https://example.com/ev-insurance?aff=YOUR_ID",
  "badge": "EV ประหยัดได้ถึง 40%",
  "enabled": true
}
```

หมายเหตุ:
- การ์ดถูกเรนเดอร์ด้วย `target="_blank" rel="sponsored noopener nofollow"` ตามแนวปฏิบัติ SEO
- อยากปิดชั่วคราวโดยไม่ลบ URL → ตั้ง `"enabled": false`
- อย่าใส่รหัสลับ/API key ลงไฟล์นี้ เพราะ repo เป็น public — ใส่ได้เฉพาะ ID ที่เปิดเผยได้ (GSC token, GA4 ID, AdSense publisher ID)

---

## 4) เช็กลิสต์ก่อน deploy

1. `node build.mjs` → ต้องขึ้น `309 HTML pages · 309 sitemap URLs` โดยไม่มี error
2. `node --test tests/*.test.mjs` → ต้อง `fail 0` (102 เทสต์)
3. ตรวจด้วยตาอีกครั้ง: หน้าแรกมีเมนู "คู่มือ", `/guides/` มี 4 การ์ด, การ์ด affiliate ไม่ขึ้น `href=""`
4. commit + push เข้า `main` → GitHub Actions build/test/deploy อัตโนมัติ
5. หลัง deploy: ส่ง sitemap ใน GSC ซ้ำ (Sitemaps → ส่ง) และกด **ตรวจสอบ URL** ของหน้าใหม่ 1–2 หน้า
