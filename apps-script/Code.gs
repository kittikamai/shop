/**
 * ค้นหาสินค้า — data API for the GitHub Pages app
 *
 * Reads your PRIVATE Google Sheet and returns only the columns the app needs,
 * only for products with status = show. The sheet's ID is kept in Script
 * properties, so it never appears in this code or on GitHub.
 *
 * Setup (once):
 *   1. Project Settings ⚙ → Script properties → Add property
 *        Property: SHEET_ID    Value: the ID from your sheet's URL
 *        (https://docs.google.com/spreadsheets/d/ THIS_PART /edit)
 *   2. Run testBuild once and allow access when Google asks.
 *   3. Deploy → New deployment → type: Web app
 *        Execute as: Me      Who has access: Anyone
 *      Copy the URL ending in /exec into config.js on GitHub.
 *
 *   4. Run setupTrigger once (allow access when Google asks). From then on, every
 *      edit in the sheet updates the price on customers' screens within about a minute
 *      (LIVE_SECONDS in config.js), without reloading the page or emptying the cart.
 *
 * Without setupTrigger, customers see the change within CACHE_SECONDS.
 * Run clearCache to make it show immediately.
 */

const CACHE_SECONDS = 300;          // 5 minutes
const PRODUCT_SHEET = 'สินค้า';
const GROUP_SHEET = 'กลุ่ม';
const CHUNK = 30000;                // CacheService allows max 100 KB per value

function doGet(e) {
  let body;
  try {
    // ?v=1 → only the version of the data ({"ver":"..."}, a few bytes). The app asks this every minute
    // and downloads the full data only when the version has changed.
    body = (e && e.parameter && e.parameter.v) ? JSON.stringify({ ver: getVer_() }) : getData_();
  } catch (err) {
    body = JSON.stringify({ error: String(err && err.message || err) });
  }
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

function getData_() {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('data_n') || 0);
  if (n) {
    const keys = [];
    for (let i = 0; i < n; i++) keys.push('data_' + i);
    const parts = cache.getAll(keys);
    if (keys.every(k => parts[k] != null)) return keys.map(k => parts[k]).join('');
  }
  const data = buildData_();
  // ver = fingerprint of the products and groups: it changes only when something customers see has changed
  const ver = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5,
    JSON.stringify([data.groups, data.products]), Utilities.Charset.UTF_8)).slice(0, 16);
  data.ver = ver;
  const json = JSON.stringify(data);
  cache.put('data_ver', ver, CACHE_SECONDS);   // kept on its own, so the version check stays cheap even if the data is too big to cache
  try {
    const items = { data_n: String(Math.ceil(json.length / CHUNK)) };
    for (let i = 0; i * CHUNK < json.length; i++) items['data_' + i] = json.substr(i * CHUNK, CHUNK);
    cache.putAll(items, CACHE_SECONDS);
  } catch (err) { /* too big to cache: still return fresh data */ }
  return json;
}

/** Version of the current data. Cheap while cached; otherwise reads the sheet once to work it out. */
function getVer_() {
  const cache = CacheService.getScriptCache();
  const v = cache.get('data_ver');
  if (v) return v;
  clearCache();                       // make sure the data is rebuilt, so data and version match
  getData_();
  return cache.get('data_ver') || '';
}

function buildData_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('SHEET_ID is not set in Script properties');
  const ss = SpreadsheetApp.openById(id);

  const rows = name => {
    const sh = ss.getSheetByName(name);
    if (!sh) throw new Error('Sheet not found: ' + name);
    const range = sh.getDataRange();
    const v = range.getValues();
    const head = v.shift().map(h => String(h).trim());
    // Picture column: any header that starts with "image"/"img"/"รูป" or contains "iframe" (case and spaces ignored).
    const ic = head.findIndex(h => /^(image|img|รูป)|iframe/i.test(h.replace(/\s+/g, '')));
    let fx = null, rt = null;
    if (ic >= 0 && v.length) {
      const col = sh.getRange(2, ic + 1, v.length, 1);
      fx = col.getFormulas();                            // =IMAGE("url") / =HYPERLINK("url";"…")
      try { rt = col.getRichTextValues(); } catch (e) {} // text with a link inserted on it
    }
    return v.map((r, ri) => {
      const o = {}; head.forEach((h, i) => { o[h] = r[i]; });
      if (ic >= 0) {
        let x = r[ic];
        if (x && typeof x === 'object') x = '';           // an image placed *in* the cell has no URL to read
        if (!String(x || '').trim() || /^=/.test(fx[ri][0])) {
          const m = String(fx[ri][0] || '').match(/["']([^"']+)["']/);
          if (m) x = m[1];
        }
        if (!/https?:/i.test(String(x || '')) && rt && rt[ri][0]) {
          const link = rt[ri][0].getLinkUrl() || (rt[ri][0].getRuns().map(u => u.getLinkUrl()).filter(Boolean)[0]);
          if (link) x = link;
        }
        o.__img = x;
      }
      return o;
    });
  };
  const s = x => (x === null || x === undefined) ? '' : String(x).trim();
  const num = x => {
    const n = typeof x === 'number' ? x : parseFloat(String(x).replace(/,/g, ''));
    return isFinite(n) ? n : 0;
  };

  const groups = rows(GROUP_SHEET)
    .filter(r => s(r['กลุ่ม']))
    .map(r => [s(r['กลุ่ม']), s(r['ไฟล์ต้นทาง']), s(r['คำพ้อง']), s(r['ประเภทงาน']), s(r['คำอธิบาย']), s(r['ซื้อคู่กัน'])]);

  const products = rows(PRODUCT_SHEET)
    .filter(r => s(r['status']).toLowerCase() === 'show' && s(r['CODE']))
    .map(r => [
      s(r['CODE']),
      s(r['NAME']),
      Math.round(num(r['PRICE_3']) * 100) / 100,
      s(r['UNIT_TYPE']),
      s(r['กลุ่ม']),
      Math.max(0, num(r['QTY2_RATE'])),
      // display_name: the customer-friendly name. Sent only when it differs from NAME, to keep the data small.
      (s(r['display_name']) && s(r['display_name']) !== s(r['NAME'])) ? s(r['display_name']) : '',
      // STK_ONHAND: stock on hand. 0 (or less) → the app shows "หมดสต๊อก/ลองสอบถาม". Empty cell or no column → nothing shown.
      s(r['STK_ONHAND']) === '' ? '' : num(r['STK_ONHAND']),
      // image/iframe: product photo. A plain image URL, a Google Drive file link, or <iframe src="..."> code.
      imgUrl_(r.__img)
    ]);

  return { v: 2, updated: new Date().toISOString(), groups: groups, products: products };
}

/** Turns what is in the image/iframe cell into a URL an <img> can show. */
function imgUrl_(x) {
  let v = (x === null || x === undefined) ? '' : String(x).trim();
  if (!v) return '';
  const src = v.match(/src\s*=\s*["']([^"']+)["']/i);          // <iframe src="..."> or <img src="...">
  if (src) v = src[1];
  // Google Drive: /file/d/ID/..., open?id=ID, uc?id=ID, thumbnail?id=ID → thumbnail link (file must be shared "Anyone with the link")
  const d = v.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=|thumbnail\?(?:[^#]*&)?id=)([\w-]{20,})/)
         || v.match(/docs\.google\.com\/uc\?(?:[^#]*&)?id=([\w-]{20,})/);
  if (d) return 'https://drive.google.com/thumbnail?id=' + d[1] + '&sz=w1000';
  return /^https?:\/\//i.test(v) ? v : '';
}

/** Run this after editing the sheet to show changes immediately. */
function clearCache() {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('data_n') || 0);
  const keys = ['data_n', 'data_ver'];
  for (let i = 0; i < n; i++) keys.push('data_' + i);
  cache.removeAll(keys);
}

/* ------------------------------------------------------------------------
 * Live prices: run setupTrigger ONCE (▶ Run, then allow access). After that, any change in the sheet
 * (typing, pasting, adding or deleting rows) clears the cache, so customers' open pages pick up the new
 * prices at their next check (LIVE_SECONDS in config.js). Running it again is safe: it replaces the old trigger.
 * Changes made by formulas only (e.g. IMPORTRANGE) or by other scripts do not fire it; those still show
 * within CACHE_SECONDS.
 * ------------------------------------------------------------------------ */
function setupTrigger() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('SHEET_ID is not set in Script properties');
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'onSheetChange')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onSheetChange').forSpreadsheet(id).onChange().create();
  clearCache();
  Logger.log('OK: sheet changes now update the app within about a minute.');
}

/** Called by the trigger from setupTrigger on every change in the sheet. */
function onSheetChange(e) {
  clearCache();
}

/* ------------------------------------------------------------------------
 * ยอดขาย: after each ปิดการขาย the app POSTs the bill here.
 *   - each day gets its own folder in Google Drive:  สลิปการขาย / 2569-11-28 /
 *   - in it, one Google Sheet file for that day: "ยอดขาย 2569-11-28", one row per bill:
 *       เลขที่บิล | วันเวลา | จำนวนรายการ | ยอดสุทธิ | สลิป | รหัสอ้างอิง
 *   - and the receipt pictures:  ใบเสร็จ-691128-001.png
 *
 * Setup (once):
 *   1. Script properties → add  SALES_KEY = a code you choose (e.g. kitti2569). Type the same code once
 *      on each phone in the app (ตะกร้า → สรุปการขาย → รหัสบันทึกยอด). Without it nobody else can add sales.
 *   2. Optional: SLIP_FOLDER_ID = the ID of a Drive folder to use. If empty, a folder named
 *      SLIP_FOLDER_NAME is created in your My Drive the first time.
 *   3. Run testSales once and allow access to Google Drive and Sheets when Google asks.
 *   4. Deploy → Manage deployments → ✏️ → Version: New version → Deploy (same URL).
 * ------------------------------------------------------------------------ */
const SALES_SHEET = 'ยอดขาย';
const SLIP_FOLDER_NAME = 'สลิปการขาย';
const TZ = 'Asia/Bangkok';

function doPost(e) {
  let out;
  try {
    out = saveSale_(JSON.parse(e.postData.contents));
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function saveSale_(b) {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('SALES_KEY');
  if (!key) throw new Error('SALES_KEY is not set in Script properties');
  if (String(b.key || '') !== key) throw new Error('bad key');
  if (!b.no || !b.when || !b.id) throw new Error('missing bill data');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const when = new Date(b.when);
    const folder = dayFolder_(when);
    const sh = daySheet_(folder, when);
    const id = String(b.id);
    // the app may send the same bill again if the first answer was lost: skip it
    const last = sh.getLastRow();
    if (last > 1) {
      const n = Math.min(2000, last - 1);
      const ids = sh.getRange(last - n + 1, 6, n, 1).getValues();
      for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return { ok: true, dup: true };
    }
    let url = '';
    if (b.slip) {
      const blob = Utilities.newBlob(Utilities.base64Decode(b.slip), 'image/png', 'ใบเสร็จ-' + b.no + '.png');
      url = folder.createFile(blob).getUrl();
    }
    sh.appendRow(["'" + b.no, when, Number(b.items) || 0, Number(b.total) || 0, url, id]);
    return { ok: true, url: url };
  } finally {
    lock.releaseLock();
  }
}

/** The Google Sheet file for one day, inside that day's folder: "ยอดขาย 2569-11-28" */
function daySheet_(folder, when) {
  const name = 'ยอดขาย ' + dayName_(when);
  const files = folder.getFilesByName(name);
  while (files.hasNext()) {
    const f = files.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS) return SpreadsheetApp.openById(f.getId()).getSheets()[0];
  }
  const ss = SpreadsheetApp.create(name);
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  const sh = ss.getSheets()[0];
  sh.setName(SALES_SHEET);
  sh.appendRow(['เลขที่บิล', 'วันเวลา', 'จำนวนรายการ', 'ยอดสุทธิ', 'สลิป', 'รหัสอ้างอิง']);
  sh.setFrozenRows(1);
  sh.getRange('1:1').setFontWeight('bold');
  sh.getRange('B:B').setNumberFormat('dd/mm/yyyy hh:mm');
  sh.getRange('D:D').setNumberFormat('#,##0.00');
  ss.setSpreadsheetTimeZone(TZ);
  return sh;
}

/** 2569-11-28: Buddhist year, Thai time */
function dayName_(when) {
  return (Number(Utilities.formatDate(when, TZ, 'yyyy')) + 543) + Utilities.formatDate(when, TZ, '-MM-dd');
}

/** Folder for one day, named in the Buddhist year: 2569-11-28 */
function dayFolder_(when) {
  const props = PropertiesService.getScriptProperties();
  let root = null;
  const rootId = props.getProperty('SLIP_FOLDER_ID');
  if (rootId) { try { root = DriveApp.getFolderById(rootId); } catch (e) { root = null; } }
  if (!root) {
    const it = DriveApp.getFoldersByName(SLIP_FOLDER_NAME);
    root = it.hasNext() ? it.next() : DriveApp.createFolder(SLIP_FOLDER_NAME);
    props.setProperty('SLIP_FOLDER_ID', root.getId());
  }
  const name = dayName_(when);
  const days = root.getFoldersByName(name);
  return days.hasNext() ? days.next() : root.createFolder(name);
}

/** Run once from the editor: asks for Drive and Sheets access, creates today's folder and sales file. */
function testSales() {
  const now = new Date();
  const f = dayFolder_(now);
  const sh = daySheet_(f, now);
  Logger.log('Today\'s folder: ' + f.getUrl());
  Logger.log('Today\'s sales file: ' + sh.getParent().getUrl() + ' (' + (sh.getLastRow() - 1) + ' bills)');
  if (!PropertiesService.getScriptProperties().getProperty('SALES_KEY')) Logger.log('⚠ Add SALES_KEY in Script properties');
}

/** Run once from the editor to grant access and check the numbers. */
function testBuild() {
  const d = buildData_();
  Logger.log(d.groups.length + ' groups, ' + d.products.length + ' products (status = show)');
}

/** Run from the editor to check the pictures: shows which column is used and how many products have a picture. */
function testImages() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  const sh = SpreadsheetApp.openById(id).getSheetByName(PRODUCT_SHEET);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
  Logger.log('Columns in "' + PRODUCT_SHEET + '": ' + head.join(' | '));
  const ic = head.findIndex(h => /^(image|img|รูป)|iframe/i.test(h.replace(/\s+/g, '')));
  Logger.log(ic >= 0 ? 'Picture column: "' + head[ic] + '"' : '⚠ No picture column found. Name a column image/iframe in the sheet "' + PRODUCT_SHEET + '"');
  const d = buildData_();
  const withImg = d.products.filter(p => p[8]);
  Logger.log(withImg.length + ' of ' + d.products.length + ' shown products have a picture');
  withImg.slice(0, 5).forEach(p => Logger.log(p[0] + ' → ' + p[8]));
  clearCache();
  Logger.log('Cache cleared. Reload the web page (pull down / Ctrl+Shift+R).');
}
