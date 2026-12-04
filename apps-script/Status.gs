/**
 * Luckfox board status: is the board online, and is the sync working?
 *
 * The board (heartbeat.py, started by /etc/init.d/S99heartbeat) sends a small "I'm alive" message every
 * 5 minutes: WiFi, signal, XP PC reachable, last sync result, temperature... It is kept in Script
 * properties (no sheet is written, so the product app is never touched).
 *
 *   See it:   admin.html shows "บอร์ดออนไลน์ / บอร์ดมีปัญหา / บอร์ดออฟไลน์" at the top; tap it for the details.
 *             (admin.html reads ?status=json from this web app every 2 minutes while it is on screen.)
 *   Alerts:   run setupBoardAlert once: a push notification (ntfy, the same NTFY_TOPIC as the order
 *             alerts in Notify.gs) when the board is offline for 20 minutes, and one when it is back.
 *             Tapping it opens the board panel in admin.html. Run removeBoardAlert to stop them.
 *
 * Setup: + → Script → name it "Status" → paste this file. Code.gs needs its two lines (already in
 * apps-script/Code.gs on GitHub). The alerts need Notify.gs and NTFY_TOPIC.
 */
const BOARD_ONLINE_MINUTES = 12;   // heartbeat every 5 min: 2 missed in a row = offline
const BOARD_ALERT_MINUTES = 20;    // alert after this long without a heartbeat

function heartbeat_(b) {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('SYNC_KEY');
  if (!key) throw new Error('SYNC_KEY is not set in Script properties');
  if (String(b.key || '') !== key) throw new Error('bad key');
  const s = (b && typeof b.status === 'object' && b.status) || {};
  s.received = Date.now();
  let json = JSON.stringify(s);
  if (json.length > 8000) json = JSON.stringify({ received: s.received, note: 'status too big' });
  props.setProperty('BOARD_STATUS', json);
  return { ok: true };
}

function boardStatus_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('BOARD_STATUS') || '{}'); }
  catch (err) { return {}; }
}

/** doGet(?status=…): the board status as JSON, for admin.html (the chip at the top + its details panel). */
function statusResponse_(e) {
  const s = boardStatus_();
  const mins = s.received ? (Date.now() - s.received) / 60000 : null;
  const out = Object.assign({}, s, { online: mins !== null && mins < BOARD_ONLINE_MINUTES,
    minutes: mins === null ? null : Math.floor(mins), online_minutes: BOARD_ONLINE_MINUTES });
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** Time trigger (setupBoardAlert): one notification when the board goes quiet, one when it is back. */
function checkBoard() {
  const props = PropertiesService.getScriptProperties();
  const s = boardStatus_();
  if (!s.received) return;
  const mins = (Date.now() - s.received) / 60000;
  const alerted = props.getProperty('BOARD_ALERTED') === '1';
  const last = Utilities.formatDate(new Date(s.received), TZ, 'HH:mm');
  const click = adminUrl_() + '?board=1';                  // opens the board panel in admin.html
  if (mins >= BOARD_ALERT_MINUTES && !alerted) {
    ntfy_({ title: 'บอร์ดออฟไลน์ (Luckfox)', tags: ['warning'], priority: 4, click: click,
      message: 'ไม่มีสัญญาณจากบอร์ดตั้งแต่ ' + last + ' (' + Math.round(mins) + ' นาที)\nตรวจไฟ, WiFi, ตัวรับ WiFi\nWiFi ล่าสุด: ' + (s.wifi_ssid || '?') });
    props.setProperty('BOARD_ALERTED', '1');
  } else if (mins < BOARD_ONLINE_MINUTES && alerted) {
    ntfy_({ title: 'บอร์ดกลับมาออนไลน์', tags: ['white_check_mark'], priority: 3, click: click,
      message: 'บอร์ดส่งสัญญาณอีกครั้ง ' + last + '\nWiFi: ' + (s.wifi_ssid || '?') + ' ' + (s.wifi_ip || '') });
    props.deleteProperty('BOARD_ALERTED');
  }
}

/** Run once from the editor: check the board every 10 minutes and notify when it goes offline / comes back. */
function setupBoardAlert() {
  removeBoardAlert();
  ScriptApp.newTrigger('checkBoard').timeBased().everyMinutes(10).create();
  Logger.log('OK: board alerts go to ntfy topic "' + PropertiesService.getScriptProperties().getProperty('NTFY_TOPIC') + '"');
}

function removeBoardAlert() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'checkBoard')
    .forEach(t => ScriptApp.deleteTrigger(t));
}

/** Run from the editor: shows what the board sent last. */
function testBoardStatus() {
  Logger.log(JSON.stringify(boardStatus_(), null, 2));
}
