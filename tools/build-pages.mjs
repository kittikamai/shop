/**
 * Builds the website with plain product pages that Google can read.
 *
 *   node tools/build-pages.mjs            (run by .github/workflows/pages.yml; no packages needed, Node 18+)
 *
 * Output folder _site/ =
 *   the app as it is (index.html, order.html, admin.html, *.js, assets/ …)
 *   app.css, app.js   the app's style and code, moved out of index.html so all pages share one cached copy
 *   p/<code>.html     one page per product, in the app's own design: the shop with that product's window already
 *                     drawn (name, price, unit, stock, group, description: Google reads it without running JavaScript).
 *                     The app then loads behind it, so ใส่ตะกร้า, ✕, search and ordering work as usual.
 *   c/<group>.html    one page per group: what it is used for, every product with its price
 *   c/index.html      all groups by หมวด (Google starts here, and the app links to it)
 *   sitemap.xml       every page, for Google Search Console
 *   robots.txt        tells Google where sitemap.xml is (and to skip admin.html)
 *   data.json         refreshed with today's data (the app's backup copy)
 *
 * Data comes from DATA_URL in config.js (the Apps Script, same as the app). If that fails, data.json is used.
 * Prices use the same maths as the app: price × 1 unit, or QTY2_RATE × PRICE_3 for wood sold by volume.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, '_site');
/* not part of the website */
const SKIP = new Set(['.git', '.github', '_site', 'tools', 'apps-script', 'firebase', 'firesbase', 'node_modules', 'appsscript.json', 'README.md']);

/* ---------- settings from config.js ---------- */
const win = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8'), { window: win });
const CFG = win.APP_CONFIG || {};
const SHOP = Object.assign({ NAME: (CFG.RECEIPT && CFG.RECEIPT.SHOP_NAME) || 'ร้านค้า', ADDRESS: (CFG.RECEIPT && CFG.RECEIPT.ADDRESS) || '', PHONE: (CFG.RECEIPT && CFG.RECEIPT.PHONE) || '' }, CFG.SEO || {});
const SITE = String(process.env.SITE_URL || CFG.SITE_URL || 'https://kittikamai.github.io/shop').replace(/\/+$/, '');

/* ---------- data ---------- */
async function loadData() {
  if (CFG.DATA_URL && !process.env.OFFLINE) {
    for (let i = 1; i <= 3; i++) {
      try {
        const r = await fetch(CFG.DATA_URL, { signal: AbortSignal.timeout(90000) });
        const d = await r.json();
        if (d && Array.isArray(d.products) && d.products.length) return { d, live: true };
        console.warn('Apps Script answered without products:', JSON.stringify(d).slice(0, 200));
      } catch (e) { console.warn(`Apps Script try ${i} failed:`, e.message); }
      await new Promise(r => setTimeout(r, 5000 * i));
    }
  }
  console.warn('⚠ Using data.json from the repository');
  return { d: JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8')), live: false };
}

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round(n * 100) / 100;
const fmt = n => n.toLocaleString('th-TH', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const cut = (s, n) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
const ld = o => '<script type="application/ld+json">' + JSON.stringify(o).replace(/</g, '\\u003c') + '</script>';
/* file names: Thai is fine in a web address; characters that are not are replaced by "-" */
function slugger() {
  const used = new Set();
  return s => {
    let b = String(s).normalize('NFC').replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'x';
    let k = b, n = 2; while (used.has(k.toLowerCase())) k = b + '-' + n++;
    used.add(k.toLowerCase()); return k;
  };
}
const href = slug => encodeURIComponent(slug) + '.html';
/* product page file name: must stay the same as pslug in index.html (the app builds the same links) */
const pslug = k => String(k).normalize('NFC').replace(/[^\p{L}\p{M}\p{N}.-]|^\./gu, c => '_' + c.codePointAt(0).toString(16) + '_');

/* ---------- page parts ---------- */
const CSS = `*{box-sizing:border-box}body{margin:0;font:16px/1.6 "Noto Sans Thai","Sarabun",system-ui,sans-serif;color:#1d1d1b;background:#f6f5f2}
a{color:#b4510f}header{background:#fff;border-bottom:1px solid #e6e2da;padding:12px 18px;display:flex;gap:12px;align-items:center;justify-content:space-between}
header .brand{font-weight:700;font-size:18px;text-decoration:none;color:#1d1d1b}header .brand b{color:#e0691b}
.wrap{max-width:980px;margin:0 auto;padding:16px 18px 40px}.crumb{font-size:14px;color:#6b665d;margin:4px 0 12px}.crumb a{color:#6b665d}
.card{background:#fff;border:1px solid #e6e2da;border-radius:14px;padding:18px 20px;margin-bottom:16px}
.prod{display:grid;grid-template-columns:minmax(0,320px) 1fr;gap:22px}.prod img{width:100%;border-radius:10px;background:#f1efea;aspect-ratio:1;object-fit:contain}
@media(max-width:700px){.prod{grid-template-columns:1fr}}
h1{font-size:24px;line-height:1.35;margin:2px 0 8px}h2{font-size:18px;margin:0 0 10px}.code{font:13px ui-monospace,monospace;color:#6b665d}
.price{font-size:28px;font-weight:700}.price small{font-size:15px;color:#6b665d;font-weight:400}.ask{font-size:22px;color:#b4510f}
.rate{font-size:14px;color:#6b665d}.oos{display:inline-block;background:#fde3dc;color:#c0281b;border-radius:6px;padding:2px 8px;font-weight:600;font-size:14px;margin:6px 0}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:14px 0}dt{color:#6b665d}dd{margin:0}
.btn{display:inline-block;background:#e0691b;color:#fff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px;margin:6px 8px 0 0}
.btn.ghost{background:#fff;color:#1d1d1b;border:1px solid #d9d4ca}
table{width:100%;border-collapse:collapse;font-size:15px}td,th{padding:7px 6px;border-bottom:1px solid #eeeae3;text-align:left;vertical-align:top}
td.r,th.r{text-align:right;white-space:nowrap}th{color:#6b665d;font-weight:600}
.chips span,.chips a{display:inline-block;background:#f1efea;border-radius:999px;padding:2px 10px;margin:0 6px 6px 0;font-size:14px;text-decoration:none;color:#1d1d1b}
ul.groups{columns:2;column-gap:28px;padding-left:18px}@media(max-width:700px){ul.groups{columns:1}}ul.groups li{break-inside:avoid;margin-bottom:2px}
footer{color:#6b665d;font-size:14px;text-align:center;padding:24px 18px}`;

function page({ title, desc, canonical, image, body, jsonld = [] }) {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}"><meta property="og:site_name" content="${esc(SHOP.NAME)}">${image ? `<meta property="og:image" content="${esc(image)}">` : ''}
<link rel="icon" href="${SITE}/favicon.ico" sizes="48x48"><link rel="icon" href="${SITE}/assets/kittiwood-192.png" sizes="192x192"><link rel="apple-touch-icon" href="${SITE}/assets/kittiwood-180.png">
<link rel="stylesheet" href="${SITE}/pages.css">${jsonld.map(ld).join('')}</head><body>
<header><a class="brand" href="${SITE}/">${esc(SHOP.NAME)} <b>ค้นหาสินค้า</b></a><a href="${SITE}/c/">สินค้าทั้งหมด</a></header>
<main class="wrap">${body}</main>
<footer>${esc(SHOP.NAME)}${SHOP.ADDRESS ? ' · ' + esc(SHOP.ADDRESS) : ''}${SHOP.PHONE ? ' · โทร ' + esc(SHOP.PHONE) : ''}<br>
ราคาและสต๊อกอาจเปลี่ยนแปลง ร้านจะยืนยันยอดก่อนชำระเงิน</footer>
<!-- Cloudflare Web Analytics --><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "2a9e26875cff496da4031793839cb2cb"}'></script><!-- End Cloudflare Web Analytics --></body></html>`;
}

/* ---------- build ---------- */
const { d: RAW, live } = await loadData();
const updated = RAW.updated && !isNaN(new Date(RAW.updated)) ? new Date(RAW.updated) : new Date();
const updTxt = updated.toLocaleString('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' });
const lastmod = updated.toISOString().slice(0, 10);
const abs = u => !u ? '' : /^https?:\/\//i.test(u) ? u : SITE + '/' + String(u).replace(/^\.?\//, '');
let IMG = { p: {}, g: {} };
try { IMG = Object.assign(IMG, JSON.parse(fs.readFileSync(path.join(ROOT, 'images.json'), 'utf8'))); } catch (e) {}

const gSlug = slugger();
const G = RAW.groups.map(r => ({
  n: String(r[0] || '').trim(), cat: String(r[1] || '').split('_')[0].replace(/^หมวด/, '').trim() || 'อื่น ๆ',
  syn: String(r[2] || '').split(/\s*,\s*/).filter(Boolean), w: String(r[3] || ''), d: String(r[4] || ''),
  buy: String(r[5] || '').split(/\s*,\s+/).map(s => s.trim()).filter(s => s && s !== 'ไม่แน่ใจ'), prods: []
})).filter(g => g.n);
const gByName = new Map(); G.forEach(g => { if (!gByName.has(g.n)) { g.slug = gSlug(g.n); gByName.set(g.n, g); } });
const norm = s => String(s).toLowerCase().replace(/\s+/g, '');
const gByNorm = new Map([...gByName.values()].map(g => [norm(g.n), g]));

/* same product key as the app (index.html): CODE, or CODE~1, CODE~2 … when a code appears more than once */
const seen = new Map();
const P = RAW.products.map(([code, name, price, unit, gname, rate, dn, stk, img]) => {
  code = String(code); const n = seen.get(code) || 0; seen.set(code, n + 1);
  const show = String(dn || '').trim() || String(name);
  const p = { key: n ? code + '~' + n : code, code, name: show, orig: show !== String(name) ? String(name) : '',
    price: +price || 0, unit: unit || '', rate: +rate || 0, g: gByName.get(String(gname || '').trim()) || null,
    stk: stk === '' || stk == null || !isFinite(+stk) ? null : +stk, img: img || IMG.p[code] || '' };
  p.unitPrice = p.price > 0 ? (p.rate > 0 ? r2(p.rate * p.price) : p.price) : 0;
  if (p.g) p.g.prods.push(p);
  return p;
});
P.forEach(p => { p.slug = pslug(p.key); });
G.forEach(g => g.prods.sort((a, b) => (b.price > 0) - (a.price > 0) || a.name.localeCompare(b.name, 'th')));
const groups = [...gByName.values()].filter(g => g.prods.length);

const priceHTML = p => p.unitPrice > 0 ? `<span class="price">฿${fmt(p.unitPrice)} <small>/${esc(p.unit || 'หน่วย')}</small></span>` : '<span class="price ask">สอบถามราคา</span>';
const priceTxt = p => p.unitPrice > 0 ? `฿${fmt(p.unitPrice)}/${p.unit || 'หน่วย'}` : 'สอบถามราคา';
const isOut = p => p.stk != null && p.stk <= 0;
const appLink = p => `${SITE}/?p=${encodeURIComponent(p.key)}`;
const crumbLD = items => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) });

fs.rmSync(OUT, { recursive: true, force: true });
/* 1. the app itself */
fs.mkdirSync(OUT);
for (const f of fs.readdirSync(ROOT)) if (!SKIP.has(f)) fs.cpSync(path.join(ROOT, f), path.join(OUT, f), { recursive: true });
if (live) fs.writeFileSync(path.join(OUT, 'data.json'), JSON.stringify(RAW));
fs.writeFileSync(path.join(OUT, 'pages.css'), CSS);
fs.mkdirSync(path.join(OUT, 'p'), { recursive: true });

/* 1b. move the app's style and code out of index.html into app.css / app.js (shared and cached by every page).
   ?v=<hash> makes browsers fetch the new copy after each change. */
const take = (html, re, what) => { const m = html.match(re); if (!m) throw new Error('index.html: cannot find ' + what); return m; };
const ver = t => crypto.createHash('sha1').update(t).digest('hex').slice(0, 10);
let APP = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
{
  const st = take(APP, /<style>([\s\S]*?)<\/style>/, 'the <style> block');
  /* product pages show the name as <h1> (for Google) where the app uses <h3>: same look */
  const css = st[1].replace(/\.mdet h3\{/g, '.mdet h3,.mdet h1{') +
    '\n/* product pages: the group name is a link (for Google) that looks like the app\'s plain text */\n.mdet dd a{color:inherit;text-decoration:none}\n';
  fs.writeFileSync(path.join(OUT, 'app.css'), css);
  APP = APP.replace(st[0], () => `<link rel="stylesheet" href="app.css?v=${ver(css)}">`);
  const js = [...APP.matchAll(/<script>([\s\S]*?)<\/script>/g)].sort((a, b) => b[1].length - a[1].length)[0];
  if (!js || js[1].length < 20000) throw new Error('index.html: cannot find the app code');
  fs.writeFileSync(path.join(OUT, 'app.js'), js[1]);
  APP = APP.replace(js[0], () => `<script src="app.js?v=${ver(js[1])}"></script>`);
  APP = APP.replace('<script src="config.js"></script>', () => '<script>window.__PRODUCT_PAGES=true</script>\n<script src="config.js"></script>');
  if (!APP.includes('__PRODUCT_PAGES')) throw new Error('index.html: cannot find <script src="config.js">');
  fs.writeFileSync(path.join(OUT, 'index.html'), APP);
}
for (const [what, s] of [['the product window', '<div class="modal" id="modal" hidden '], ['#mimg', '<div class="mimg" id="mimg"></div>'],
  ['#mdet', '<div class="mdet" id="mdet"></div>'], ['<title>', '</title>'], ['<meta charset>', '<meta charset="utf-8">']])
  if (!APP.includes(s)) throw new Error('index.html: cannot find ' + what);
fs.mkdirSync(path.join(OUT, 'c'), { recursive: true });

/* 2. product pages: the app's index.html with this product's window already drawn.
   The markup copies openModal() in index.html; the app redraws it a moment after loading, so a small difference
   would only show for a second, but keep the two alike. */
const noImg = '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/></svg>ยังไม่มีรูปสินค้านี้<br>สอบถามรูปเพิ่มเติมได้ที่ร้าน';
const buyOf = g => g.buy.map(n => gByName.get(n) || gByNorm.get(norm(n))).filter((x, i, a) => x && x !== g && a.indexOf(x) === i);
const [HEAD_A, HEAD_B] = APP.split('<meta charset="utf-8">');
for (const p of P) {
  const url = `${SITE}/p/${href(p.slug)}`, g = p.g;
  const own = p.img ? abs(p.img) : '', gimg = !own && g && IMG.g[g.n] ? abs(IMG.g[g.n]) : '', img = own || gimg;
  const about = [g && g.w, g && g.d].filter(Boolean).join(' ');
  const desc = cut(`${p.name} ราคา ${priceTxt(p)}${isOut(p) ? ' (หมดสต๊อก สอบถามได้)' : ''}. ${about} สั่งซื้อออนไลน์ รับที่ร้าน ${SHOP.NAME}`, 160);
  const title = `${p.name} ราคา ${priceTxt(p)} | ${SHOP.NAME}`;
  const jsonld = [crumbLD([['สินค้าทั้งหมด', SITE + '/c/'], ...(g ? [[g.n, `${SITE}/c/${href(g.slug)}`]] : []), [p.name, url]])];
  if (p.unitPrice > 0) jsonld.push({ '@context': 'https://schema.org', '@type': 'Product', name: p.name, sku: p.code, url,
    ...(own ? { image: [own] } : {}), ...(about ? { description: cut(about, 500) } : {}), ...(g ? { category: g.n } : {}),
    offers: { '@type': 'Offer', url, priceCurrency: 'THB', price: p.unitPrice.toFixed(2),
      ...(p.stk != null ? { availability: 'https://schema.org/' + (isOut(p) ? 'OutOfStock' : 'InStock') } : {}),
      seller: { '@type': 'Organization', name: SHOP.NAME } } });
  const head = `<meta charset="utf-8">\n<base href="${esc(SITE)}/">`;
  const meta = `<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="product"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}"><meta property="og:site_name" content="${esc(SHOP.NAME)}">${img ? `<meta property="og:image" content="${esc(img)}">` : ''}
${jsonld.map(ld).join('')}\n</head>`;
  const mimg = (img ? `<img referrerpolicy="no-referrer" src="${esc(img)}" alt="${esc(p.name)}" onerror="this.parentNode.querySelector('.noimg').hidden=false;this.remove()">${own ? '' : '<span class="src">รูปตัวอย่างของกลุ่มสินค้า</span>'}` : '') +
    `<div class="noimg"${img ? ' hidden' : ''}>${noImg}</div>`;
  const buy = g ? buyOf(g) : [];
  const mdet = `<span class="code">${esc(p.code)}</span><h1>${esc(p.name)}</h1>${p.orig ? `<div class="orig">ชื่อในระบบ: ${esc(p.orig)}</div>` : ''}
    <div class="pr">${priceHTML(p)}${isOut(p) ? '<span class="oos">หมดสต๊อก/ลองสอบถาม</span>' : ''}</div>
    <dl>${g ? `<dt>กลุ่ม</dt><dd><a href="c/${href(g.slug)}">${esc(g.n)}</a></dd>` : ''}${g && g.w ? `<dt>ใช้สำหรับ</dt><dd>${esc(g.w)}</dd>` : ''}${g && g.d ? `<dt>รายละเอียด</dt><dd>${esc(g.d)}</dd>` : ''}
    ${buy.length ? `<dt>ซื้อคู่กัน</dt><dd>${buy.map(x => esc(x.n)).join(', ')}</dd>` : ''}</dl>
    <div class="acts"><button class="primary" id="madd">+ ใส่ตะกร้า</button>${g ? '<button class="ghost" id="mgrp">ดูในกราฟ</button>' : ''}<button class="ghost" id="mshare" title="คัดลอกลิงก์สินค้านี้">🔗 แชร์</button></div>`;
  const html = (HEAD_A + head + HEAD_B)
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${esc(desc)}">`)
    .replace('</head>', () => meta)
    .replace('<div class="modal" id="modal" hidden ', () => '<div class="modal" id="modal" ')
    .replace('<div class="mimg" id="mimg"></div>', () => `<div class="mimg" id="mimg">${mimg}</div>`)
    .replace('<div class="mdet" id="mdet"></div>', () => `<div class="mdet" id="mdet">${mdet}</div>`)
    .replace('<script>window.__PRODUCT_PAGES=true</script>', () => `<script>window.__PRODUCT_PAGES=true;window.__PAGE_P=${JSON.stringify(p.key).replace(/</g, '\\u003c')}</script>`);
  fs.writeFileSync(path.join(OUT, 'p', p.slug + '.html'), html);
}

/* 3. group pages */
for (const g of groups) {
  const url = `${SITE}/c/${href(g.slug)}`, priced = g.prods.filter(p => p.unitPrice > 0);
  const lo = priced.length ? Math.min(...priced.map(p => p.unitPrice)) : 0;
  const buy = g.buy.map(n => gByName.get(n) || gByNorm.get(norm(n))).filter((x, i, a) => x && x !== g && x.prods.length && a.indexOf(x) === i);
  const gimg = IMG.g[g.n] ? abs(IMG.g[g.n]) : '';
  const desc = cut(`${g.n} ${g.prods.length} รายการ${lo ? ' ราคาเริ่มต้น ฿' + fmt(lo) : ''}. ${g.w} ${g.d} ${g.syn.slice(0, 6).join(' ')}`, 160);
  const body = `<nav class="crumb"><a href="./">สินค้าทั้งหมด</a> › ${esc(g.cat)}</nav>
<section class="card"><h1>${esc(g.n)}</h1>
<p>${g.prods.length.toLocaleString('th-TH')} รายการ${lo ? ` · ราคาเริ่มต้น ฿${fmt(lo)}` : ''}</p>
${g.w ? `<p><b>ใช้สำหรับ:</b> ${esc(g.w)}</p>` : ''}${g.d ? `<p>${esc(g.d)}</p>` : ''}
${g.syn.length ? `<div class="chips"><b>คำที่ลูกค้าเรียก:</b> ${g.syn.map(s => `<span>${esc(s)}</span>`).join('')}</div>` : ''}
<a class="btn" href="${SITE}/?q=${encodeURIComponent(g.n)}">ค้นหาและสั่งซื้อในร้าน</a></section>
<section class="card"><h2>รายการสินค้าและราคา</h2><table><tr><th>สินค้า</th><th class="r">ราคา</th></tr>
${g.prods.map(p => `<tr><td><a href="../p/${href(p.slug)}">${esc(p.name)}</a>${isOut(p) ? ' <span class="oos">หมด</span>' : ''}</td><td class="r">${esc(priceTxt(p))}</td></tr>`).join('\n')}</table></section>
${buy.length ? `<section class="card"><h2>มักซื้อคู่กัน</h2><div class="chips">${buy.map(x => `<a href="${href(x.slug)}">${esc(x.n)}</a>`).join('')}</div></section>` : ''}
<p class="crumb">ข้อมูล ณ ${esc(updTxt)}</p>`;
  fs.writeFileSync(path.join(OUT, 'c', g.slug + '.html'), page({ title: `${g.n} ราคา ${g.prods.length} รายการ | ${SHOP.NAME}`, desc, canonical: url, image: gimg, body,
    jsonld: [crumbLD([['สินค้าทั้งหมด', SITE + '/c/'], [g.n, url]])] }));
}

/* 4. all groups by หมวด */
const cats = new Map(); groups.forEach(g => { if (!cats.has(g.cat)) cats.set(g.cat, []); cats.get(g.cat).push(g); });
fs.writeFileSync(path.join(OUT, 'c', 'index.html'), page({
  title: `สินค้าทั้งหมด ${P.length.toLocaleString('th-TH')} รายการ | ${SHOP.NAME}`,
  desc: cut(`รายการสินค้าและราคาของ ${SHOP.NAME}: ${groups.slice(0, 20).map(g => g.n).join(' ')}`, 160), canonical: SITE + '/c/',
  body: `<section class="card"><h1>สินค้าทั้งหมด</h1><p>${P.length.toLocaleString('th-TH')} รายการ ใน ${groups.length} กลุ่ม · ข้อมูล ณ ${esc(updTxt)}</p>
<a class="btn" href="${SITE}/">ค้นหาสินค้าในร้าน</a></section>
${[...cats].map(([c, gs]) => `<section class="card"><h2>${esc(c)}</h2><ul class="groups">${gs.map(g => `<li><a href="${href(g.slug)}">${esc(g.n)}</a> <small>(${g.prods.length})</small></li>`).join('')}</ul></section>`).join('\n')}`
}));

/* 5. sitemap */
const urls = [SITE + '/', SITE + '/home.html', SITE + '/c/', ...groups.map(g => `${SITE}/c/${href(g.slug)}`), ...P.map(p => `${SITE}/p/${href(p.slug)}`)];
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map(u => `<url><loc>${esc(u)}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n') + '\n</urlset>\n');

/* 6. robots.txt: search engines may read everything except the admin page, and find the sitemap here */
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nDisallow: /admin.html\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
if (!process.env.SITE_URL && !CFG.SITE_URL) console.warn('⚠ SITE_URL is not set: Google links point to ' + SITE + '. Set it in Cloudflare → Settings → Build → Build variables.');

console.log(`Built ${P.length} product pages, ${groups.length} group pages, sitemap with ${urls.length} links (${live ? 'live data' : 'data.json'}, ${updTxt}) → _site/`);
