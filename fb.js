// สั่งซื้อออนไลน์ — every Firebase call the shop pages make, in one place.
// Settings come from config.js → APP_CONFIG.FIREBASE. See README → "สั่งซื้อออนไลน์ (Firebase)".
//
// Data in the Realtime Database:
//   orders/<id>  { uid, name, phone, prov, ship, items[], sub, ask, adjust, total, status, createdAt, updatedAt, chat{} }
//   slips/<id>   "data:image/jpeg;base64,..."   payment slip (kept apart so the ESP32 never downloads pictures)
//   inbox/<id>   { what, at }   something the shop has not looked at yet → the ESP32 beeps while this is not empty
//   admins/<uid> true           accounts allowed to see and change every order (your phone, the ESP32)
//
// status: waiting ─shop allows→ approved ─customer sends slip→ paid ─shop confirms→ done
//         waiting ─shop asks to change→ changed ─customer accepts→ approved      (cancelled: any time before paying)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, signInAnonymously, signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getDatabase, ref, push, update, onValue, get, remove, serverTimestamp, query, orderByChild, limitToLast } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

const C = (window.APP_CONFIG || {}).FIREBASE || {};
export const ready = !!(C.apiKey && C.databaseURL);
let auth, db;
function init() {
  if (!ready) throw new Error('ยังไม่ได้ตั้งค่า Firebase ใน config.js');
  if (!db) { const app = initializeApp(C); auth = getAuth(app); db = getDatabase(app); }
}
const firstUser = () => new Promise(res => { const off = onAuthStateChanged(auth, u => { off(); res(u); }); });
const key = path => push(ref(db, path)).key;
const msg = (from, text) => ({ from, text: String(text).trim().slice(0, 1000), at: serverTimestamp() });

/* ---------- customer ---------- */
/** Signs the customer in without a password (Firebase anonymous login) and returns their uid. */
export async function customer() {
  init();
  let u = auth.currentUser || await firstUser();
  if (!u) u = (await signInAnonymously(auth)).user;
  return u.uid;
}

/**
 * o: { name, phone, prov, ship, note, rid, items:[{code, qty}] } → { id, sub, ask, total }
 * Sent to the Apps Script (apps-script/Code.gs → createOrder_), which looks up every price in the Sheet,
 * works out the total and saves the order. The browser never sends prices: customers cannot change them.
 * rid: a random id for this one order, so sending it again after a lost answer does not make a second order.
 * On failure throws an Error with .code: 'unknown_items' (.missing = codes), 'rate_limit', 'bad_input', 'auth', 'network'.
 */
export async function createOrder(o) {
  await customer();
  const token = await auth.currentUser.getIdToken();
  const A = window.APP_CONFIG || {}, url = A.ORDER_URL || A.SALES_URL || A.DATA_URL;
  if (!url) throw new Error('ยังไม่ได้ตั้งค่า DATA_URL ใน config.js');
  let d;
  try {
    /* text/plain avoids the CORS preflight that Apps Script can't answer */
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({
      type: 'order', token, rid: o.rid || '', name: o.name, phone: o.phone, prov: o.prov || '', ship: o.ship || '', note: o.note || '',
      items: o.items.map(i => ({ code: i.code, qty: i.qty }))
    }) });
    d = await r.json();
  } catch (x) { const e = new Error('network'); e.code = 'network'; throw e; }
  if (!d || !d.ok || !d.id) { const e = new Error((d && d.error) || 'order failed'); e.code = (d && d.code) || 'server'; e.missing = (d && d.missing) || []; throw e; }
  return d;
}

/** Calls cb(order or null) now and after every change. Returns a function that stops listening. */
export async function watchOrder(id, cb, onErr) {
  init(); await customer();
  return onValue(ref(db, 'orders/' + id), s => cb(s.val()), onErr);
}

/** from: 'customer' | 'shop'. Customer messages also ring the shop's ESP32. */
export async function sendChat(id, from, text) {
  init();
  const u = { [`orders/${id}/chat/${key(`orders/${id}/chat`)}`]: msg(from, text), [`orders/${id}/updatedAt`]: serverTimestamp() };
  if (from === 'customer') u['inbox/' + id] = { what: 'chat', at: serverTimestamp() };
  await update(ref(db), u);
}

/** Customer: 'approved' (accept the shop's changes) or 'cancelled'. */
export async function customerStatus(id, status) {
  init();
  await update(ref(db), {
    [`orders/${id}/status`]: status, [`orders/${id}/updatedAt`]: serverTimestamp(),
    ['inbox/' + id]: { what: status === 'cancelled' ? 'cancel' : 'accept', at: serverTimestamp() }
  });
}

/** Customer sends the payment slip (a small JPEG data URL). First time also marks the order paid. */
export async function sendSlip(id, dataUrl, alreadyPaid) {
  init();
  const u = { ['slips/' + id]: dataUrl, [`orders/${id}/updatedAt`]: serverTimestamp(), ['inbox/' + id]: { what: 'paid', at: serverTimestamp() } };
  if (!alreadyPaid) u[`orders/${id}/status`] = 'paid';
  await update(ref(db), u);
}

/** Shrinks a photo so it is quick to send and small to keep (about 100–300 KB). */
export async function shrinkImage(file, maxSide = 1280) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('เปิดรูปไม่ได้')); i.src = url; });
    let s = Math.min(1, maxSide / Math.max(img.width, img.height));
    for (let q = 0.75; ; q -= 0.15, s *= 0.8) {
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', Math.max(q, 0.4));
      if (d.length < 850000 || q < 0.3) return d;
    }
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- shop (admin) ---------- */
export async function adminLogin(email, password) { init(); await signInWithEmailAndPassword(auth, email, password); }
export async function adminLogout() { init(); await signOut(auth); }

/** cb(null) when logged out, cb({email, uid, admin}) when logged in. */
export function onAdmin(cb) {
  init();
  return onAuthStateChanged(auth, async u => {
    if (!u || u.isAnonymous) return cb(null);
    let admin = false;
    try { admin = (await get(ref(db, 'admins/' + u.uid))).val() === true; } catch (e) { admin = false; }
    cb({ email: u.email, uid: u.uid, admin });
  });
}

/** The newest orders, newest first. */
export function watchOrders(cb, onErr, n = 300) {
  init();
  return onValue(query(ref(db, 'orders'), orderByChild('createdAt'), limitToLast(n)), s => {
    const a = []; s.forEach(c => { a.push(Object.assign({ id: c.key }, c.val())); }); cb(a.reverse());
  }, onErr);
}
export function watchInbox(cb, onErr) { init(); return onValue(ref(db, 'inbox'), s => cb(s.val() || {}), onErr); }

/** patch: any of { items, adjust, total, sub, ask, status }. text: optional chat message from the shop. */
export async function adminUpdate(id, patch, text) {
  init();
  const u = { [`orders/${id}/updatedAt`]: serverTimestamp() };
  for (const k in patch) u[`orders/${id}/${k}`] = patch[k];
  if (text && text.trim()) u[`orders/${id}/chat/${key(`orders/${id}/chat`)}`] = msg('shop', text);
  u['inbox/' + id] = null;
  await update(ref(db), u);
}
export async function clearInbox(id) { init(); await remove(ref(db, 'inbox/' + id)); }
export async function getSlip(id) { init(); return (await get(ref(db, 'slips/' + id))).val(); }
export async function deleteOrder(id) { init(); await update(ref(db), { ['orders/' + id]: null, ['slips/' + id]: null, ['inbox/' + id]: null }); }
