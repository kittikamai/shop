/**
 * Order alerts on your phone with ntfy (instead of the ESP32 beeper): every minute this script looks at
 * inbox/ in Firebase, the same list the ESP32 and admin.html use, and sends a push notification about
 * anything new: a new order, a customer message, a payment slip, a customer accepting or cancelling.
 * Tapping the notification opens that order in admin.html. You do not need admin.html open.
 *
 * Setup (once):
 *   1. Phone: install the ntfy app (Play Store / App Store) → + → subscribe to your topic (e.g. jilly_on).
 *   2. Apps Script: + → Script → name it "Notify" → paste this file.
 *      Project Settings ⚙ → Script properties → add  NTFY_TOPIC = your topic (e.g. jilly_on).
 *      The topic is kept there, not in this code, because the code is public on GitHub.
 *   3. Run setupNotify (allow access when Google asks), then testNotify: your phone should ring.
 *   Optional Script properties:  NTFY_SERVER = https://ntfy.sh (default) or your own ntfy server
 *                                NTFY_TOKEN  = an access token (tk_…), if your topic is protected
 *                                ADMIN_URL   = your admin page (default below)
 *   Stop: run removeNotify.
 *
 * Anyone who knows the topic name can read these notifications, so use a name that is hard to guess,
 * and they contain no phone numbers or addresses (open admin.html for those).
 * - Several messages in a row from the same customer: at most one notification per
 *   NOTIFY_CHAT_GAP_MIN minutes for that order (it shows the latest message).
 * - Nothing is written to Firebase: inbox/ is still cleared when you open the order in admin.html, and an
 *   ESP32, if you keep one plugged in, still beeps as before.
 * - If ntfy is busy or refuses (rate limit), the alert is tried again the next minute.
 */
const NOTIFY_ADMIN_URL = 'https://kittikamai.github.io/shop/admin.html';
const NOTIFY_CHAT_GAP_MIN = 3;
const NOTIFY_MAX_PER_RUN = 5;
const NOTIFY_WHAT = {
  new: 'คำสั่งซื้อใหม่', chat: 'ลูกค้าส่งข้อความ', paid: 'ลูกค้าส่งสลิปแล้ว',
  accept: 'ลูกค้ายืนยันตามที่แก้ไข', cancel: 'ลูกค้ายกเลิก'
};
const NOTIFY_TAGS = { new: ['shopping_cart'], chat: ['speech_balloon'], paid: ['moneybag'], accept: ['white_check_mark'], cancel: ['x'] };
const NOTIFY_PRIORITY = { new: 4, paid: 4, chat: 3, accept: 3, cancel: 3 };   // 5 = max, 4 = high, 3 = default

/** Sends one ntfy notification: { title, message, tags, priority, click }. Throws if ntfy refuses. */
function ntfy_(n) {
  const props = PropertiesService.getScriptProperties();
  const topic = props.getProperty('NTFY_TOPIC');
  if (!topic) throw new Error('NTFY_TOPIC is not set in Script properties');
  const server = (props.getProperty('NTFY_SERVER') || 'https://ntfy.sh').replace(/\/+$/, '');
  const headers = {};
  const token = props.getProperty('NTFY_TOKEN');
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = UrlFetchApp.fetch(server + '/', {
    method: 'post', contentType: 'application/json', headers: headers, muteHttpExceptions: true,
    payload: JSON.stringify(Object.assign({ topic: topic }, n, { message: String(n.message || '').slice(0, 3800) }))
  });
  if (r.getResponseCode() !== 200) throw new Error('ntfy ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
}

function adminUrl_() {
  return PropertiesService.getScriptProperties().getProperty('ADMIN_URL') || NOTIFY_ADMIN_URL;
}

function fbGet_(path) {
  const r = UrlFetchApp.fetch(FIREBASE_DB_URL + '/' + path + '.json?access_token=' + ScriptApp.getOAuthToken(),
    { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Firebase ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText() || 'null');
}

/** Time trigger, every minute (setupNotify). */
function notifyInbox() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;                       // the previous run is still busy
  try {
    const props = PropertiesService.getScriptProperties();
    const inbox = fbGet_('inbox') || {};
    let seen = {};
    try { seen = JSON.parse(props.getProperty('NOTIFIED') || '{}'); } catch (e) { seen = {}; }
    const now = Date.now();
    const todo = Object.keys(inbox).filter(id => {
      const x = inbox[id] || {}, s = seen[id];
      if (!s || s.at !== x.at) {
        // a customer typing several messages: wait a little so it is one notification, with the latest text
        if (s && x.what === 'chat' && s.what === 'chat' && now - s.sent < NOTIFY_CHAT_GAP_MIN * 60000) return false;
        return true;
      }
      return false;
    }).sort((a, b) => (inbox[a].at || 0) - (inbox[b].at || 0));

    const keep = {};                                      // forget orders that left the inbox (opened in admin.html)
    Object.keys(inbox).forEach(id => { if (seen[id]) keep[id] = seen[id]; });
    try {
      if (todo.length > NOTIFY_MAX_PER_RUN) {
        sendSummary_(todo, inbox);
        todo.forEach(id => keep[id] = { at: inbox[id].at, what: inbox[id].what, sent: now });
      } else {
        todo.forEach(id => {
          sendAlert_(id, inbox[id]);                     // marked as sent only after ntfy accepted it
          keep[id] = { at: inbox[id].at, what: inbox[id].what, sent: now };
        });
      }
    } catch (err) {
      console.log('ntfy: ' + err + ' (tried again next minute)');
    }
    props.setProperty('NOTIFIED', JSON.stringify(keep));
  } finally {
    lock.releaseLock();
  }
}

function money_(n) {
  return '฿' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function sendAlert_(id, x) {
  const o = fbGet_('orders/' + id) || {};
  const what = NOTIFY_WHAT[x.what] || 'มีความเคลื่อนไหว';
  const no = String(id).slice(-6).toUpperCase();
  const items = Array.isArray(o.items) ? o.items : Object.values(o.items || {});
  const lines = [];
  lines.push((o.name || 'ลูกค้า') + (o.total !== undefined ? ' · ' + money_(o.total) : '') +
    (items.length ? ' · ' + items.length + ' รายการ' : '') + (o.ask ? ' (' + o.ask + ' รอใส่ราคา)' : ''));
  if (x.what === 'new' && items.length)
    lines.push(items.slice(0, 3).map(i => i.name + ' × ' + i.qty).join(', ') + (items.length > 3 ? ' …' : ''));
  const chat = Object.values(o.chat || {}).filter(m => m.from === 'customer').sort((a, b) => (a.at || 0) - (b.at || 0));
  if (chat.length && (x.what === 'chat' || x.what === 'new')) lines.push('“' + String(chat[chat.length - 1].text).slice(0, 300) + '”');
  ntfy_({
    title: what + ' #' + no, message: lines.join('\n'),
    tags: NOTIFY_TAGS[x.what] || ['bell'], priority: NOTIFY_PRIORITY[x.what] || 3,
    click: adminUrl_() + '?id=' + encodeURIComponent(id)
  });
}

function sendSummary_(ids, inbox) {
  const count = {};
  ids.forEach(id => { const w = NOTIFY_WHAT[inbox[id].what] || 'อื่น ๆ'; count[w] = (count[w] || 0) + 1; });
  ntfy_({
    title: 'มีความเคลื่อนไหว ' + ids.length + ' รายการ',
    message: Object.keys(count).map(w => w + ' ' + count[w]).join(' · '),
    tags: ['bell'], priority: 4, click: adminUrl_()
  });
}

/** Run once: check inbox/ every minute and send new events to ntfy. */
function setupNotify() {
  removeNotify();
  if (!PropertiesService.getScriptProperties().getProperty('NTFY_TOPIC')) throw new Error('Add NTFY_TOPIC in Script properties first');
  // what is in the inbox now counts as already seen, so you do not get alerts for old things
  const inbox = fbGet_('inbox') || {}, seen = {}, now = Date.now();
  Object.keys(inbox).forEach(id => seen[id] = { at: inbox[id].at, what: inbox[id].what, sent: now });
  PropertiesService.getScriptProperties().setProperty('NOTIFIED', JSON.stringify(seen));
  ScriptApp.newTrigger('notifyInbox').timeBased().everyMinutes(1).create();
  Logger.log('OK: order alerts go to ntfy topic "' + PropertiesService.getScriptProperties().getProperty('NTFY_TOPIC') +
    '" (checked every minute). Run testNotify to try it.');
}

function removeNotify() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'notifyInbox')
    .forEach(t => ScriptApp.deleteTrigger(t));
}

/** Run from the editor: sends one test notification. */
function testNotify() {
  ntfy_({ title: 'ทดสอบการแจ้งเตือนคำสั่งซื้อ', message: 'ถ้าโทรศัพท์แจ้งเตือนข้อความนี้ แปลว่าใช้งานได้แล้ว กดเพื่อเปิดหน้าร้าน',
    tags: ['bell'], priority: 4, click: adminUrl_() });
  Logger.log('Sent to ntfy topic "' + PropertiesService.getScriptProperties().getProperty('NTFY_TOPIC') + '".');
}
