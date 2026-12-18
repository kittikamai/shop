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
 *
 *   5. Online orders (สั่งซื้อออนไลน์) are priced HERE, not in the browser: see "Online orders" below.
 */

const CACHE_SECONDS = 300;          // 5 minutes
const PRODUCT_SHEET = 'สินค้า';
const GROUP_SHEET = 'กลุ่ม';
const CHUNK = 30000;                // CacheService allows max 100 KB per value

function doGet(e) {
  if (e && e.parameter && e.parameter.status) return statusResponse_(e);  // Luckfox board status (Status.gs)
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
    .filter(t => ['onSheetChange', 'onSheetEdit'].indexOf(t.getHandlerFunction()) >= 0)
    .forEach(t => ScriptApp.deleteTrigger(t));
  // onEdit: typing / pasting, and it says WHICH cells changed → only those rows are checked (Sync.gs: onSheetEdit)
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(id).onEdit().create();
  // onChange: rows/columns inserted or deleted, sheets added/removed (no cell range is given for these)
  ScriptApp.newTrigger('onSheetChange').forSpreadsheet(id).onChange().create();
  clearCache();
  Logger.log('OK: sheet changes now update the app within about a minute.');
}

/**
 * Called by the onChange trigger. Typing/pasting (changeType EDIT) is handled by onSheetEdit, which knows the
 * edited cells; formatting (FORMAT) changes nothing customers see. Everything else (rows deleted, a sheet
 * added, …) only clears the cache: no sheet is read here. The status rule for every row still runs at each
 * Luckfox sync, and you can run refreshStatus from the editor at any time.
 */
function onSheetChange(e) {
  const type = e && e.changeType;
  if (type === 'EDIT' || type === 'FORMAT') return;
  clearCache();
  try { requestRebuild_(); } catch (err) { console.log('product pages: ' + err); }
}

/* ------------------------------------------------------------------------
 * Product pages for Google (kittikamai.github.io/shop/p/… and /c/…) are built on GitHub from this data.
 * After you edit the Sheet, this asks GitHub to rebuild them ONCE, REBUILD_DELAY_MIN minutes after the
 * first edit (so typing in 50 cells = 1 rebuild, not 50). GitHub also rebuilds every hour by itself.
 *
 * Setup (once; without it the pages still update every hour):
 *   1. GitHub → your picture → Settings → Developer settings → Personal access tokens → Fine-grained tokens →
 *      Generate new token: Repository access "Only select repositories" = shop;
 *      Permissions → Repository permissions → Contents: "Read and write". Copy the token.
 *   2. Here: Project Settings ⚙ → Script properties → add GITHUB_TOKEN = (the token).
 *   3. Run rebuildNow once. The log should say "OK", and a run appears on GitHub's Actions tab.
 *   When the token expires, make a new one and replace GITHUB_TOKEN.
 * ------------------------------------------------------------------------ */
const GITHUB_REPO = 'kittikamai/shop';
const REBUILD_DELAY_MIN = 3;

function requestRebuild_() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('GITHUB_TOKEN')) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const since = Number(props.getProperty('REBUILD_PENDING') || 0);
    if (since && Date.now() - since < 30 * 60 * 1000) return;   // a rebuild is already waiting to be sent
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sendRebuild').forEach(t => ScriptApp.deleteTrigger(t));
    ScriptApp.newTrigger('sendRebuild').timeBased().after(REBUILD_DELAY_MIN * 60 * 1000).create();
    props.setProperty('REBUILD_PENDING', String(Date.now()));
  } finally { lock.releaseLock(); }
}

/** Runs once, a few minutes after an edit (set up by requestRebuild_). Asks GitHub to rebuild the pages. */
function sendRebuild() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sendRebuild').forEach(t => ScriptApp.deleteTrigger(t));
  PropertiesService.getScriptProperties().deleteProperty('REBUILD_PENDING');
  rebuildNow();
}

/** Run from the editor to rebuild the product pages now (and to check GITHUB_TOKEN works). */
function rebuildNow() {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) { Logger.log('⚠ GITHUB_TOKEN is not set in Script properties'); return; }
  const r = UrlFetchApp.fetch('https://api.github.com/repos/' + GITHUB_REPO + '/dispatches', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
    payload: JSON.stringify({ event_type: 'sheet-changed' })
  });
  if (r.getResponseCode() === 204) Logger.log('OK: GitHub is rebuilding the product pages (about 2 minutes). See the Actions tab.');
  else Logger.log('⚠ GitHub answered ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300) +
    '\nCheck: the token has access to ' + GITHUB_REPO + ' with Contents "Read and write", and has not expired.');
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
    const b = JSON.parse(e.postData.contents);
    out = (b && b.type === 'order') ? createOrder_(b)
        : (b && b.type === 'stock_sync') ? syncStock_(b)     // from the Luckfox: DBF → sheet (Sync.gs)
        : (b && b.type === 'heartbeat') ? heartbeat_(b)      // from the Luckfox: "I'm alive" (Status.gs)
        : (b && b.type === 'photo') ? savePhoto_(b)          // from photos.html: product photo → Drive + sheet (Photos.gs)
        : saveSale_(b);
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

/* ------------------------------------------------------------------------
 * Online orders (สั่งซื้อออนไลน์): the app POSTs only { type:'order', token, rid, name, phone, prov, ship, note,
 * items:[{code, qty}] }. Prices, names, units and totals come from the Sheet here, so a customer cannot
 * change them. The order is then written to Firebase with YOUR Google login (customers can no longer
 * create orders themselves: see firebase/database.rules.json).
 *
 * Setup (once):
 *   1. Project Settings ⚙ → tick "Show appsscript.json manifest file in editor", then paste in the
 *      contents of apps-script/appsscript.json from GitHub (it adds the Firebase permission).
 *   2. The Google account that owns this script must be Owner or Editor of the Firebase project
 *      (Firebase console → Project settings → Users and permissions).
 *   3. Run testFirebase once and allow access when Google asks. It should log "OK".
 *   4. Deploy → Manage deployments → ✏️ → Version: New version → Deploy (same URL).
 *   5. Only then: update the website on GitHub, and publish the new rules in Firebase.
 * ------------------------------------------------------------------------ */
const FIREBASE_DB_URL = 'https://kittikamai-shop-default-rtdb.asia-southeast1.firebasedatabase.app';
const ORDER_MAX_ITEMS = 200;        // lines in one order
const ORDER_MAX_QTY = 100000;       // per line (same limit as the Firebase rules)
const ORDER_LIMIT_PER_CUSTOMER = 5; // orders per customer (and per phone number) …
const ORDER_LIMIT_SECONDS = 600;    // … in 10 minutes
const ORDER_LIMIT_PER_HOUR = 100;   // all customers together, per hour (stops floods)
// จังหวัดที่มา: the customer must pick one of these (same list as the order form in index.html)
const PROVINCES = ('กรุงเทพมหานคร กระบี่ กาญจนบุรี กาฬสินธุ์ กำแพงเพชร ขอนแก่น จันทบุรี ฉะเชิงเทรา ชลบุรี ชัยนาท ชัยภูมิ ชุมพร ' +
  'เชียงราย เชียงใหม่ ตรัง ตราด ตาก นครนายก นครปฐม นครพนม นครราชสีมา นครศรีธรรมราช นครสวรรค์ นนทบุรี นราธิวาส น่าน ' +
  'บึงกาฬ บุรีรัมย์ ปทุมธานี ประจวบคีรีขันธ์ ปราจีนบุรี ปัตตานี พระนครศรีอยุธยา พะเยา พังงา พัทลุง พิจิตร พิษณุโลก เพชรบุรี ' +
  'เพชรบูรณ์ แพร่ ภูเก็ต มหาสารคาม มุกดาหาร แม่ฮ่องสอน ยโสธร ยะลา ร้อยเอ็ด ระนอง ระยอง ราชบุรี ลพบุรี ลำปาง ลำพูน เลย ' +
  'ศรีสะเกษ สกลนคร สงขลา สตูล สมุทรปราการ สมุทรสงคราม สมุทรสาคร สระแก้ว สระบุรี สิงห์บุรี สุโขทัย สุพรรณบุรี สุราษฎร์ธานี ' +
  'สุรินทร์ หนองคาย หนองบัวลำภู อ่างทอง อำนาจเจริญ อุดรธานี อุตรดิตถ์ อุทัยธานี อุบลราชธานี').split(' ');

function createOrder_(b) {
  const r2 = n => Math.round(n * 100) / 100;
  const str = x => (x === null || x === undefined) ? '' : String(x).trim();
  const bad = (msg, code) => ({ ok: false, code: code || 'bad_input', error: msg });

  // 1. check what the customer typed (the Firebase rules do not run for this script's writes)
  const name = str(b.name).slice(0, 80);
  const phone = str(b.phone).replace(/[^\d+]/g, '');
  const prov = str(b.prov);
  const ship = str(b.ship).slice(0, 300);
  const note = str(b.note).slice(0, 1000);
  if (!name) return bad('กรุณาใส่ชื่อผู้สั่ง');
  if (phone.length < 9 || phone.length > 20) return bad('กรุณาใส่เบอร์โทรให้ถูกต้อง');
  if (PROVINCES.indexOf(prov) < 0) return bad('กรุณาเลือกจังหวัดที่มา');
  if (!Array.isArray(b.items) || !b.items.length) return bad('ตะกร้าว่าง');
  if (b.items.length > ORDER_MAX_ITEMS) return bad('สินค้าในตะกร้ามากเกินไป (สูงสุด ' + ORDER_MAX_ITEMS + ' รายการ)');
  const want = new Map();                       // code → qty (the same code twice is added up)
  for (const it of b.items) {
    const code = str(it && it.code), qty = Number(it && it.qty);
    if (!code || code.length > 60) return bad('รหัสสินค้าไม่ถูกต้อง');
    if (!Number.isInteger(qty) || qty < 1) return bad('จำนวนสินค้าไม่ถูกต้อง');
    want.set(code, (want.get(code) || 0) + qty);
  }
  for (const q of want.values()) if (q > ORDER_MAX_QTY) return bad('จำนวนสินค้ามากเกินไป');

  // 2. who is ordering: the customer's Firebase login, checked by Firebase itself
  const id = pushId_();
  const who = checkCustomer_(str(b.token), id);
  if (!who) return bad('เข้าสู่ระบบไม่สำเร็จ กรุณารีเฟรชหน้าแล้วลองอีกครั้ง', 'auth');

  // 3. the same order sent twice (the first answer was lost) → give back the first one
  const cache = CacheService.getScriptCache();
  const rid = str(b.rid).replace(/[^\w-]/g, '').slice(0, 40);
  const ridKey = rid ? 'ord_rid_' + who.uid + '_' + rid : '';
  if (ridKey) { const seen = cache.get(ridKey); if (seen) return Object.assign({ ok: true, dup: true }, JSON.parse(seen)); }

  // 4. every code must be a product that is shown in the shop (status = show)
  const data = JSON.parse(getData_());
  const byCode = new Map();
  data.products.forEach(p => byCode.set(String(p[0]), p));  // [code, name, price, unit, group, rate, display_name, stock, img]
  const missing = [...want.keys()].filter(c => !byCode.has(c));
  if (missing.length) return { ok: false, code: 'unknown_items', missing: missing, error: 'สินค้าบางรายการไม่มีในร้านแล้ว' };

  // 5. too many orders? (counted only for orders that will be saved)
  if (!hit_('ord_u_' + who.uid, ORDER_LIMIT_PER_CUSTOMER, ORDER_LIMIT_SECONDS) ||
      !hit_('ord_p_' + phone, ORDER_LIMIT_PER_CUSTOMER, ORDER_LIMIT_SECONDS) ||
      !hit_('ord_all_' + Math.floor(Date.now() / 3600000), ORDER_LIMIT_PER_HOUR, 3600)) {
    return bad('ส่งคำสั่งซื้อบ่อยเกินไป กรุณารอสักครู่แล้วลองอีกครั้ง', 'rate_limit');
  }

  // 6. price every line from the Sheet (same data and same maths as the app shows)
  const items = [...want.entries()].map(([code, qty]) => {
    const p = byCode.get(code), price = Number(p[2]) || 0, rate = Number(p[5]) || 0;
    const amt = q => rate > 0 ? r2(rate * q * price) : r2(price * q);
    return {
      code: code, name: str(p[6] || p[1]).slice(0, 200), unit: str(p[3]).slice(0, 40), qty: qty,
      price: price > 0 ? amt(1) : 0, amt: price > 0 ? amt(qty) : 0
    };
  });
  const sub = r2(items.reduce((a, i) => a + i.amt, 0));
  const ask = items.filter(i => !(i.price > 0)).length;

  // 7. write the order + ring the shop, in one update
  const now = { '.sv': 'timestamp' };
  const order = {
    uid: who.uid, name: name, phone: phone, prov: prov, ship: ship, items: items,
    sub: sub, ask: ask, adjust: 0, total: sub, status: 'waiting', createdAt: now, updatedAt: now
  };
  if (note) order.chat = { [pushId_()]: { from: 'customer', text: note, at: now } };
  const res = UrlFetchApp.fetch(FIREBASE_DB_URL + '/.json?access_token=' + ScriptApp.getOAuthToken(), {
    method: 'patch', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ ['orders/' + id]: order, ['inbox/' + id]: { what: 'new', at: now } })
  });
  if (res.getResponseCode() !== 200) throw new Error('Firebase ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));

  const out = { id: id, sub: sub, ask: ask, total: sub };
  if (ridKey) cache.put(ridKey, JSON.stringify(out), 600);
  return Object.assign({ ok: true }, out);
}

/**
 * The customer's Firebase ID token → { uid }, or null if it is not valid.
 * Firebase checks the token: we read the new (still empty) order with it, which the rules allow
 * only for a real, unexpired login to THIS project. Then the uid can be read from the token.
 * Customers use the anonymous login; on a device where the shop is logged in to admin.html the
 * same browser login (email) is used, and that is accepted too.
 * Why a check failed is written to Executions (console.log), to help find setup problems.
 */
function checkCustomer_(token, id) {
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token.length > 4000) { console.log('login: no token / bad format'); return null; }
  const r = UrlFetchApp.fetch(FIREBASE_DB_URL + '/orders/' + id + '.json?auth=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) { console.log('login: Firebase answered ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); return null; }
  try {
    let p = token.split('.')[1]; while (p.length % 4) p += '=';
    const c = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p)).getDataAsString('UTF-8'));
    const uid = String(c.user_id || c.sub || '');
    if (!uid || uid.length > 128) { console.log('login: no uid in token'); return null; }
    return { uid: uid };
  } catch (e) { console.log('login: cannot read token: ' + e); return null; }
}

/** Counts one use of `key`; false when it was already used `max` times in the last `seconds`. */
function hit_(key, max, seconds) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(key) || 0);
  if (n >= max) return false;
  cache.put(key, String(n + 1), seconds);
  return true;
}

/** A Firebase-style key (like push().key): time-ordered, 20 characters. */
function pushId_() {
  const A = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let t = Date.now(), id = '';
  for (let i = 0; i < 8; i++) { id = A.charAt(t % 64) + id; t = Math.floor(t / 64); }
  for (let i = 0; i < 12; i++) id += A.charAt(Math.floor(Math.random() * 64));
  return id;
}

/** Run once from the editor: asks for the Firebase permission and checks this script can write orders. */
function testFirebase() {
  const r = UrlFetchApp.fetch(FIREBASE_DB_URL + '/admins.json?shallow=true&access_token=' + ScriptApp.getOAuthToken(), { muteHttpExceptions: true });
  if (r.getResponseCode() === 200) Logger.log('OK: this script can write orders to Firebase.');
  else Logger.log('⚠ Firebase answered ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300) +
    '\nCheck: appsscript.json has the firebase.database scope, and this Google account is Owner/Editor of the Firebase project.');
}
