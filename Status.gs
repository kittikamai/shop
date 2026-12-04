/**
 * Luckfox board status: is the board online, and is the sync working?
 *
 * The board (heartbeat.py, started by /etc/init.d/S99heartbeat) sends a small "I'm alive" message every
 * 5 minutes: WiFi, signal, XP PC reachable, last sync result, temperature... It is kept in Script
 * properties (no sheet is written, so the product app is never touched).
 *
 *   Admin:    admin.html shows a small "บอร์ด ● ออนไลน์" chip at the top (it reads ?status=json).
 *   See it:   open your web app URL with ?status=1 at the end, on your phone or PC:
 *             https://script.google.com/macros/s/....../exec?status=1
 *             ONLINE (green) = a message came in the last 12 minutes. The page counts the minutes by
 *             itself and turns OFFLINE (red) when the board goes quiet, no reload needed.
 *   Alerts:   run setupBoardAlert once: a push notification (ntfy, the same NTFY_TOPIC as the order
 *             alerts in Notify.gs) when the board is offline for 20 minutes, and one when it is back.
 *             Run removeBoardAlert to stop them.
 *
 * Setup: + → Script → name it "Status" → paste this file. In Code.gs, doPost and doGet get one line each
 * (already in apps-script/Code.gs on GitHub). The alerts need Notify.gs and NTFY_TOPIC. Then Deploy → Manage deployments → ✏️ → Version: New version → Deploy (same URL).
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

function esc_(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtDuration_(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
  return (d ? d + ' d ' : '') + (d || h ? h + ' h ' : '') + m + ' min';
}

/** doGet(?status=…): ?status=json → JSON for admin.html, anything else → the status page. */
function statusResponse_(e) {
  if (e.parameter.status !== 'json') return statusPage_();
  const s = boardStatus_();
  const mins = s.received ? (Date.now() - s.received) / 60000 : null;
  const out = Object.assign({}, s, { online: mins !== null && mins < BOARD_ONLINE_MINUTES,
    minutes: mins === null ? null : Math.floor(mins), online_minutes: BOARD_ONLINE_MINUTES });
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** The status page. */
function statusPage_() {
  const s = boardStatus_();
  const has = !!s.received;
  const when = has ? Utilities.formatDate(new Date(s.received), TZ, 'yyyy-MM-dd HH:mm') : '';
  const row = (label, value, cls) =>
    '<tr><th>' + label + '</th><td class="' + (cls || '') + '">' + esc_(value) + '</td></tr>';
  const yesNo = v => v === true ? 'yes' : v === false ? 'NO' : '';
  const sig = s.wifi_signal !== undefined && s.wifi_signal !== null ? s.wifi_signal + ' dBm' : '';
  const sigCls = s.wifi_signal <= -80 ? 'bad' : s.wifi_signal <= -70 ? 'warn' : '';
  const sync = s.sync_last || '';
  const syncCls = /ERROR|wrong|cannot/i.test(sync) ? 'bad' : '';

  const html = '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Luckfox status</title><style>'
    + 'body{font-family:system-ui,sans-serif;margin:0;padding:16px;background:#f4f5f7;color:#1d2433}'
    + '.card{max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:20px;box-shadow:0 1px 4px #0002}'
    + '#state{font-size:30px;font-weight:700;padding:14px;border-radius:10px;text-align:center;color:#fff}'
    + '.on{background:#1e8e3e}.off{background:#c5221f}.none{background:#80868b}'
    + '#ago{text-align:center;margin:8px 0 16px;color:#5f6368}'
    + 'table{width:100%;border-collapse:collapse;font-size:15px}th,td{padding:7px 4px;border-bottom:1px solid #eee;text-align:left;vertical-align:top}'
    + 'th{width:42%;color:#5f6368;font-weight:500}td.bad{color:#c5221f;font-weight:600}td.warn{color:#b06000}'
    + '.small{font-size:12px;color:#80868b;margin-top:12px;text-align:center}</style></head><body><div class="card">'
    + '<div id="state" class="none">…</div><div id="ago"></div>'
    + (has ? '<table>'
      + row('Board', s.name)
      + row('Running for', fmtDuration_(s.uptime))
      + row('WiFi', s.wifi_ssid ? s.wifi_ssid + (s.wifi_ip ? '  (' + s.wifi_ip + ')' : '') : 'not connected', s.wifi_ssid ? '' : 'bad')
      + row('WiFi signal', sig, sigCls)
      + row('XP PC (' + (s.server || '') + ')', s.server_ok === undefined ? '' : (s.server_ok ? 'reachable' : 'NOT reachable (cable? PC off?)'), s.server_ok === false ? 'bad' : '')
      + row('Sync program running', yesNo(s.sync_running), s.sync_running === false ? 'bad' : '')
      + row('Last sync message', sync, syncCls)
      + row('Last sheet update', s.sync_last_ok || '')
      + row('Temperature', s.temp_c !== undefined && s.temp_c !== null ? s.temp_c + ' °C' : '', s.temp_c >= 80 ? 'bad' : '')
      + row('Free memory', s.mem_free_mb !== undefined ? s.mem_free_mb + ' MB' : '', s.mem_free_mb < 3 ? 'warn' : '')
      + row('SD card free', s.sd_free_mb !== undefined ? s.sd_free_mb + ' MB' : '', s.sd_free_mb < 200 ? 'warn' : '')
      + row('Last message', when)
      + '</table>' : '<p>No message from the board yet.</p>')
    + '<div class="small">Board sends every 5 minutes. Reload the page for new values.</div></div>'
    + '<script>var t=' + (has ? s.received : 0) + ',lim=' + BOARD_ONLINE_MINUTES + ';'
    + 'function u(){var e=document.getElementById("state"),a=document.getElementById("ago");'
    + 'if(!t){e.className="none";e.textContent="NO DATA";a.textContent="";return}'
    + 'var m=Math.floor((Date.now()-t)/60000),on=m<lim;'
    + 'e.className=on?"on":"off";e.textContent=on?"ONLINE ● ออนไลน์":"OFFLINE ● ออฟไลน์";'
    + 'a.textContent="last heard "+(m<1?"less than a minute":m<120?m+" min":Math.floor(m/60)+" h "+(m%60)+" min")+" ago";}'
    + 'u();setInterval(u,20000);</script></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('Luckfox status')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Time trigger (setupBoardAlert): one notification when the board goes quiet, one when it is back. */
function checkBoard() {
  const props = PropertiesService.getScriptProperties();
  const s = boardStatus_();
  if (!s.received) return;
  const mins = (Date.now() - s.received) / 60000;
  const alerted = props.getProperty('BOARD_ALERTED') === '1';
  const last = Utilities.formatDate(new Date(s.received), TZ, 'HH:mm');
  const url = ScriptApp.getService().getUrl();
  const click = url ? url + '?status=1' : undefined;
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
