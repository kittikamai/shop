/* ------------------------------------------------------------------------
 * รูปสินค้า (product photos) — upload from photos.html into the sheet.
 *
 * photos.html POSTs { type:'photo', key, code, data:<base64 JPEG> }.
 * Here the picture is saved to a Drive folder, shared "Anyone with the link → Viewer",
 * and the product's picture cell (column image/img/รูป/iframe) gets
 *     =IMAGE("https://drive.google.com/thumbnail?id=FILE_ID&sz=w1000")
 * so the photo shows INSIDE the sheet cell, and buildData_ in Code.gs reads the URL from
 * that formula, so the website shows the same photo.
 *
 * Why not "Insert → Image → Image in cell"? A picture placed in the cell that way has no
 * URL that a script can read, so the website could never show it. =IMAGE("url") looks the
 * same in the sheet but keeps the URL.
 *
 * Setup (once):
 *   1. Script properties → SALES_KEY must be set (the same code as for ยอดขาย). photos.html asks for it.
 *      Optional: PHOTO_KEY = a different code only for uploading photos (used instead of SALES_KEY).
 *      Optional: PHOTO_FOLDER_ID = a Drive folder ID. If empty, a folder named PHOTO_FOLDER_NAME is made.
 *   2. Code.gs → doPost: the line  (b && b.type === 'photo') ? savePhoto_(b)  is already there.
 *   3. Run testPhotos once and allow access when Google asks.
 *   4. Deploy → Manage deployments → ✏️ → Version: New version → Deploy (same URL).
 * ------------------------------------------------------------------------ */
const PHOTO_FOLDER_NAME = 'รูปสินค้า';
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;   // after decoding; photos.html shrinks pictures to ~300 KB

function savePhoto_(b) {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('PHOTO_KEY') || props.getProperty('SALES_KEY');
  if (!key) throw new Error('SALES_KEY (or PHOTO_KEY) is not set in Script properties');
  if (String(b.key || '') !== key) throw new Error('bad key');
  const code = String(b.code || '').trim();
  if (!code) throw new Error('missing product code');
  if (!b.data) throw new Error('missing picture');

  const bytes = Utilities.base64Decode(String(b.data).replace(/^data:[^,]*,/, ''));
  if (bytes.length > PHOTO_MAX_BYTES) throw new Error('picture too big');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getSheetByName(PRODUCT_SHEET);
    if (!sh) throw new Error('Sheet not found: ' + PRODUCT_SHEET);
    const lastCol = sh.getLastColumn();
    const head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h).trim());
    const cc = head.indexOf('CODE');
    if (cc < 0) throw new Error('No CODE column in ' + PRODUCT_SHEET);
    let ic = head.findIndex(h => /^(image|img|รูป)|iframe/i.test(h.replace(/\s+/g, '')));
    if (ic < 0) {                                   // no picture column yet: add one at the end
      ic = lastCol;
      sh.getRange(1, ic + 1).setValue('image');
    }

    const last = sh.getLastRow();
    const codes = last > 1 ? sh.getRange(2, cc + 1, last - 1, 1).getDisplayValues() : [];
    const ri = codes.findIndex(r => String(r[0]).trim() === code);
    if (ri < 0) throw new Error('ไม่พบรหัสสินค้า ' + code);
    const row = ri + 2;

    const folder = photoFolder_();
    const safe = code.replace(/[\\/:*?"<>|]/g, '_');
    const file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', safe + '.jpg'));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const url = 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1000';

    const cell = sh.getRange(row, ic + 1);
    const old = cell.getFormula() || String(cell.getValue() || '');
    cell.setFormula('=IMAGE("' + url + '")');

    // the old photo file (one this script made) goes to the Drive bin, so the folder doesn't fill up
    const m = old.match(/thumbnail\?id=([\w-]{20,})/);
    if (m && m[1] !== file.getId()) {
      try { const f = DriveApp.getFileById(m[1]); if (f.getParents().hasNext() && f.getParents().next().getId() === folder.getId()) f.setTrashed(true); } catch (e) {}
    }

    clearCache();                                  // customers see the new photo on the next check
    return { ok: true, code: code, row: row, url: url };
  } finally {
    lock.releaseLock();
  }
}

function photoFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  const f = it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER_NAME);
  props.setProperty('PHOTO_FOLDER_ID', f.getId());
  return f;
}

/** Run once from the editor: asks for Drive/Sheets access and shows where photos go. */
function testPhotos() {
  const props = PropertiesService.getScriptProperties();
  Logger.log('Key set: ' + !!(props.getProperty('PHOTO_KEY') || props.getProperty('SALES_KEY')));
  Logger.log('Photo folder: ' + photoFolder_().getUrl());
  const sh = SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getSheetByName(PRODUCT_SHEET);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
  const ic = head.findIndex(h => /^(image|img|รูป)|iframe/i.test(h.replace(/\s+/g, '')));
  Logger.log(ic >= 0 ? 'Picture column: "' + head[ic] + '"' : 'No picture column yet: one named "image" will be added at the end.');
}
