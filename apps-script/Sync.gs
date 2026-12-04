/* ------------------------------------------------------------------------
 * สต๊อก/ราคา จากโปรแกรมร้าน (DBF) → ชีต "สินค้า"
 *
 * The Luckfox Pico Plus (dbf_sync.py) reads MPRODUCT.DBF + MSTOCK.DBF from the shop server and POSTs
 * { type:'stock_sync', key, mode, gz } here, where gz = gzip(JSON {fields:[...], rows:[[...]]}) in base64.
 *   mode 'delta': only the products that are new or changed since the last send (normal, small)
 *   mode 'full' : all products (first time, and once a day to repair hand edits)
 *
 * What this changes in the sheet "สินค้า" (matched by CODE):
 *   - the columns whose header is a DBF field name (CODE, NAME, PRICE_3, QTY2_RATE, STK_ONHAND, …).
 *     A header that appears twice (e.g. "STK_ONHAND" and " STK_ONHAND") is updated in both places.
 *   - status (same rule as add_group.py), checked for EVERY row of the sheet:
 *        "hide" if the product has no กลุ่ม,  or  PRICE_3 is 0/empty AND QTY2_RATE is 0/empty;
 *        otherwise "show".
 *     The column hide_reason says why ("auto: …"). To keep a product hidden by hand, write your own text
 *     in hide_reason (anything not starting with "auto"), e.g. "ไม่ขายออนไลน์": it then stays hidden.
 *     The rule also runs on the rows you edit by hand (with setupTrigger), so filling in กลุ่ม shows the product.
 *   - new products (CODE not in the sheet yet) are added at the bottom with status "show"
 *     (or "hide" by the rule), display_name = NAME, กลุ่ม empty for you to fill in.
 * It never touches กลุ่ม, display_name (of existing rows), image/iframe, or any other column.
 * Products that are no longer in the DBF are left as they are.
 *
 * Setup (once):
 *   1. Add this file to the Apps Script project (+ → Script → name it Sync).
 *   2. In Code.gs, doPost: add the stock_sync line (see README).
 *   3. Project Settings ⚙ → Script properties → add  SYNC_KEY = a long random code.
 *      Put the same code in dbf_sync.ini on the Luckfox ([sheet] key).
 *   4. Deploy → Manage deployments → ✏️ → Version: New version → Deploy (same URL).
 * ------------------------------------------------------------------------ */
const HIDE_REASON_HEADER = 'hide_reason';
const GROUP_HEADER = 'กลุ่ม';
const AUTO_NO_GROUP = 'auto: ไม่มีกลุ่ม';
const AUTO_NO_PRICE = 'auto: PRICE_3 และ QTY2_RATE เป็น 0/ว่าง';
const SYNC_MIN_SHARE = 0.5;   // refuse a FULL sync that has fewer than half the products already in the sheet
const SYNC_CELL_WRITES = 300; // up to this many changed cells: write cell by cell, else whole columns

function syncStock_(b) {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('SYNC_KEY');
  if (!key) throw new Error('SYNC_KEY is not set in Script properties');
  if (String(b.key || '') !== key) throw new Error('bad key');
  if (!b.gz) throw new Error('no data');
  const json = Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(b.gz), 'application/x-gzip'))
    .getDataAsString('UTF-8');
  const data = JSON.parse(json);
  if (!Array.isArray(data.fields) || !Array.isArray(data.rows)) throw new Error('bad data');

  // one sync at a time (not the script lock: that would make ปิดการขาย wait while a sync runs)
  const cache = CacheService.getScriptCache();
  if (cache.get('sync_running')) throw new Error('another sync is running, try again later');
  cache.put('sync_running', '1', 300);
  try {
    const id = props.getProperty('SHEET_ID');
    if (!id) throw new Error('SHEET_ID is not set in Script properties');
    const sh = SpreadsheetApp.openById(id).getSheetByName(PRODUCT_SHEET);
    if (!sh) throw new Error('Sheet not found: ' + PRODUCT_SHEET);

    const values = sh.getDataRange().getValues();
    const m = mergeStock_(values, data);
    const have = m.existing;
    if (b.mode !== 'delta' && have > 100 && data.rows.length < have * SYNC_MIN_SHARE && !b.force)
      throw new Error('only ' + data.rows.length + ' products received, the sheet has ' + have + ': not updated');

    const changed = writeChanges_(sh, m);
    if (changed) {
      clearCache();                                   // customers see it at their next check (LIVE_SECONDS)
      try { requestRebuild_(); } catch (err) { console.log('product pages: ' + err); }
    }
    m.stats.mode = b.mode || 'full';
    m.stats.ok = true;
    m.stats.changed = changed;
    console.log('stock sync: ' + JSON.stringify(m.stats));
    return m.stats;
  } finally {
    cache.remove('sync_running');
  }
}

/**
 * Pure merge (no Sheet calls, so it can be tested): values = sheet incl. header row, data = {fields, rows}.
 * Returns the new rows, which columns changed in existing rows, and counts.
 */
function mergeStock_(values, data) {
  const head = values[0].map(h => String(h).trim());
  const iCode = head.indexOf('CODE'), iStatus = head.indexOf('status');
  if (iCode < 0 || iStatus < 0) throw new Error('sheet "' + PRODUCT_SHEET + '" needs the columns CODE and status');
  let width = head.length;
  let reasonCol = head.indexOf(HIDE_REASON_HEADER), addReasonHeader = false;
  if (reasonCol < 0) { reasonCol = width++; addReasonHeader = true; }
  const iIndex = head.indexOf('INDEX'), iDisp = head.indexOf('display_name');

  const f = data.fields.map(String);
  const fCode = f.indexOf('CODE'), fStatus = f.indexOf('status'), fName = f.indexOf('NAME');
  if (fCode < 0) throw new Error('data has no CODE field');
  // sheet columns for each incoming field (a header can appear more than once)
  const colsFor = f.map((name, i) => (i === fStatus) ? [] : head.map((h, c) => h === name ? c : -1).filter(c => c >= 0));

  const key = v => (v === null || v === undefined) ? '' : String(v).replace(/^'/, '').trim();
  const rows = values.slice(1).map(r => { const a = r.slice(); while (a.length < width) a.push(''); return a; });
  const existing = rows.length;
  const byCode = new Map();
  rows.forEach((r, i) => { const k = key(r[iCode]); if (k && !byCode.has(k)) byCode.set(k, i); });
  let nextIndex = 0;
  if (iIndex >= 0) rows.forEach(r => { if (typeof r[iIndex] === 'number' && r[iIndex] >= nextIndex) nextIndex = r[iIndex] + 1; });

  const touched = new Set(), cells = [];
  const stats = { received: data.rows.length, updated: 0, added: 0, hidden: 0, shown: 0, cells: 0 };
  const set = (ri, c, v) => {
    if (same_(rows[ri][c], v)) return false;
    rows[ri][c] = v;
    if (ri < existing) { if (!touched.has(c)) touched.add(c); cells.push([ri, c]); stats.cells++; }
    return true;
  };

  data.rows.forEach(inc => {
    const code = key(inc[fCode]);
    if (!code) return;
    let ri = byCode.get(code), isNew = false;
    if (ri === undefined) {
      const r = new Array(width).fill('');
      if (iIndex >= 0) r[iIndex] = nextIndex++;
      if (iDisp >= 0 && fName >= 0) r[iDisp] = cell_(inc[fName]);
      ri = rows.push(r) - 1;
      byCode.set(code, ri);
      isNew = true;
      stats.added++;
    }
    let any = false;
    f.forEach((name, i) => colsFor[i].forEach(c => { if (set(ri, c, cell_(inc[i]))) any = true; }));

    if (any && !isNew) stats.updated++;
  });

  // status rule on every row (also catches กลุ่ม filled in by hand since the last sync)
  const st = statusRule_(head, rows, reasonCol);
  st.forEach(([ri, c, v]) => set(ri, c, v));
  stats.hidden = st.filter(x => x[1] === iStatus && x[2] === 'hide').length;
  stats.shown = st.filter(x => x[1] === iStatus && x[2] === 'show').length;
  return { rows: rows, existing: existing, width: width, touched: touched, cells: cells,
           reasonCol: reasonCol, addReasonHeader: addReasonHeader, stats: stats };
}

/**
 * The status rule (same as add_group.py), for every product row:
 *   no กลุ่ม, or (PRICE_3 0/empty AND QTY2_RATE 0/empty)  → hide   (hide_reason = "auto: …")
 *   otherwise → show, unless hide_reason has your own text (not "auto…"): then it stays hidden.
 * Returns the cells to change: [[rowIndex, colIndex, value], ...]
 */
function statusRule_(head, rows, reasonCol) {
  const iCode = head.indexOf('CODE'), iStatus = head.indexOf('status');
  const iGroup = head.indexOf(GROUP_HEADER), iP = head.indexOf('PRICE_3'), iR = head.indexOf('QTY2_RATE');
  const str = v => (v === null || v === undefined) ? '' : String(v).trim();
  const zero = v => {
    const t = str(v).replace(/,/g, '');
    if (t === '') return true;
    const n = Number(t);
    return !isNaN(n) && n === 0;
  };
  const out = [];
  rows.forEach((r, ri) => {
    const code = str(r[iCode]);
    if (!code || code === 'CODE') return;                 // empty / repeated header rows
    const noGroup = iGroup >= 0 && str(r[iGroup]) === '';
    const noPrice = zero(iP >= 0 ? r[iP] : '') && zero(iR >= 0 ? r[iR] : '');
    const reason = str(r[reasonCol]);
    const manual = reason !== '' && !/^auto/i.test(reason);
    let status, why;
    if (noGroup || noPrice) {
      status = 'hide';
      why = manual ? reason : [noGroup ? AUTO_NO_GROUP : '', noPrice ? AUTO_NO_PRICE : ''].filter(Boolean).join(' / ')
        .replace(' / auto: ', ' / ');
    } else {
      status = manual ? 'hide' : 'show';
      why = manual ? reason : '';
    }
    if (str(r[iStatus]).toLowerCase() !== status) out.push([ri, iStatus, status]);
    if (reason !== why) out.push([ri, reasonCol, why]);
  });
  return out;
}

/** Writes what mergeStock_ changed. Returns true if anything was written. */
function writeChanges_(sh, m) {
  if (m.reasonCol >= sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), m.reasonCol - sh.getMaxColumns() + 1);
  if (m.addReasonHeader) sh.getRange(1, m.reasonCol + 1).setValue(HIDE_REASON_HEADER);
  // existing rows: only the changed cells (few changes) or only the changed columns (many changes),
  // so formulas and your own columns are never touched
  if (m.cells.length <= SYNC_CELL_WRITES) {
    m.cells.forEach(([ri, c]) => sh.getRange(ri + 2, c + 1).setValue(m.rows[ri][c]));
  } else {
    m.touched.forEach(c => {
      sh.getRange(2, c + 1, m.existing, 1).setValues(m.rows.slice(0, m.existing).map(r => [r[c]]));
    });
  }
  // new products at the bottom
  const add = m.rows.slice(m.existing);
  if (add.length) sh.getRange(m.existing + 2, 1, add.length, m.width).setValues(add);
  SpreadsheetApp.flush();
  return m.cells.length > 0 || add.length > 0 || m.addReasonHeader;
}

/* ------------------------------------------------------------------------
 * Edits by hand (installable onEdit trigger, made by setupTrigger in Code.gs).
 * Only the edited rows are read and checked, not the whole sheet:
 *   - an edit in another tab (not สินค้า / กลุ่ม)                → nothing
 *   - an edit in a column customers don't see and the rule doesn't use
 *     (e.g. your own notes)                                        → nothing
 *   - an edit in กลุ่ม (the groups tab)                             → cache cleared
 *   - an edit in สินค้า in a column that matters                    → status rule for those rows only,
 *                                                                     then cache cleared
 *   - the header row edited, or a very big paste                   → whole sheet, as before
 * Changes made by scripts (the Luckfox sync) never fire triggers, so the sync costs nothing here.
 * ------------------------------------------------------------------------ */
const EDIT_FULL_ROWS = 500;      // a paste bigger than this checks the whole sheet (one read instead of many)
// columns that the app shows or the rule uses; an edit anywhere else does nothing
const WATCH_COLS = ['CODE', 'NAME', 'PRICE_3', 'UNIT_TYPE', GROUP_HEADER, 'QTY2_RATE', 'display_name',
  'STK_ONHAND', 'status', HIDE_REASON_HEADER];
const isWatched_ = h => WATCH_COLS.indexOf(h) >= 0 || /^(image|img|รูป)|iframe/i.test(h.replace(/\s+/g, ''));

function onSheetEdit(e) {
  try {
    const r = e && e.range;
    if (!r) return;
    const sh = r.getSheet(), name = sh.getName();
    if (name === GROUP_SHEET) return changed_();
    if (name !== PRODUCT_SHEET) return;

    const lastCol = sh.getLastColumn();
    const head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h).trim());
    const c1 = r.getColumn(), c2 = Math.min(r.getLastColumn(), lastCol);
    let watched = false;
    for (let c = c1; c <= c2; c++) if (isWatched_(head[c - 1] || '')) { watched = true; break; }
    if (!watched) return;                                  // e.g. a notes column: customers see no change

    const first = Math.max(r.getRow(), 2), last = Math.min(r.getLastRow(), sh.getLastRow());
    if (r.getRow() === 1 || head.indexOf(HIDE_REASON_HEADER) < 0 || last - first + 1 > EDIT_FULL_ROWS) {
      refreshStatus();                                     // header changed / big paste: the whole sheet
    } else if (last >= first) {
      statusRows_(sh, head, first, last);
    }
    changed_();
  } catch (err) {
    console.log('onSheetEdit: ' + err);
  }
}

/** Status rule for sheet rows first..last only (1-based). Writes only the cells that change. */
function statusRows_(sh, head, first, last) {
  const width = head.length, reasonCol = head.indexOf(HIDE_REASON_HEADER);
  const rows = sh.getRange(first, 1, last - first + 1, width).getValues();
  const out = statusRule_(head, rows, reasonCol);
  out.forEach(([ri, c, v]) => sh.getRange(first + ri, c + 1).setValue(v));
  if (out.length) console.log('status rule: rows ' + first + '-' + last + ', ' + out.length + ' cell(s) changed');
}

function changed_() {
  clearCache();
  try { requestRebuild_(); } catch (err) { console.log('product pages: ' + err); }
}

/**
 * Runs the status rule on the WHOLE sheet as it is now (no DBF data). Used by onSheetEdit for big pastes
 * or header changes, and you can run it from the editor at any time.
 */
function refreshStatus() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  const sh = SpreadsheetApp.openById(id).getSheetByName(PRODUCT_SHEET);
  const m = mergeStock_(sh.getDataRange().getValues(), { fields: ['CODE'], rows: [] });
  const changed = writeChanges_(sh, m);
  console.log('status rule: ' + JSON.stringify(m.stats));
  return changed;
}

/** A value from the DBF → what to put in the cell. */
function cell_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  const s = String(v);
  const d = s.match(/^(\d{4})-(\d\d)-(\d\d)$/);
  if (d) return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
  // keep as text (with ') when the Sheet would change it:
  //   a formula (=, +), or a number whose text would change: 0123 → 123, 600018.10 → 600018.1,
  //   8852404022287. → 8852404022287, 1103107000004.0 → 1103107000004, 1E5 → 100000, 16+ digits,
  //   or a date: 3/4, 12-10
  if (/^[=+]/.test(s)) return "'" + s;
  const t = s.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) {
    const n = Number(t);
    if (!isFinite(n) || String(n) !== t) return "'" + s;
  }
  if (/^\d{1,4}[-/]\d{1,2}([-/]\d{1,4})?$/.test(t)) return "'" + s;
  return s;
}

/** Same value? (sheet cell vs new value) */
function same_(a, b) {
  const isDate = x => x !== null && typeof x === 'object' && typeof x.getTime === 'function';
  if (isDate(a) || isDate(b)) return isDate(a) && isDate(b) && a.getTime() === b.getTime();
  if (typeof b === 'number' && a !== '' && a !== null && !isNaN(Number(a))) return Math.abs(Number(a) - b) < 1e-9;
  const s = x => (x === null || x === undefined) ? '' : String(x).replace(/^'/, '').trim();
  return s(a) === s(b);
}

/** Run from the editor: checks SYNC_KEY and the sheet's columns. */
function testStockSync() {
  const props = PropertiesService.getScriptProperties();
  Logger.log(props.getProperty('SYNC_KEY') ? 'SYNC_KEY is set' : '⚠ Add SYNC_KEY in Script properties');
  const sh = SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getSheetByName(PRODUCT_SHEET);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
  Logger.log('Columns: ' + head.join(' | '));
  Logger.log(head.indexOf(HIDE_REASON_HEADER) < 0 ? 'Column hide_reason will be added at the first sync' : 'hide_reason column found');
}
