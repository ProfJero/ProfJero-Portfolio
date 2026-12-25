// SMS updates for the client portal. The browser only says "this record changed"; this Worker
// reads the record itself, decides which SMS is due, respects the client's switch, and writes
// every message to smsLog first so the same one can't be sent twice.
import { Firestore, now } from "./firestore.js";
import { verifyIdToken } from "./google.js";
import { dueNotices, reminder, owes, ghanaNumber, isoDay } from "./messages.js";

const PROJECT = "jerohub-1", OWNER = "profjero947@gmail.com";
const COLLECTIONS = ["bookings", "orders", "invoices", "clientProjects"];
const ORIGINS = new Set(["https://profjero.pages.dev", "https://profjerohub.pages.dev"]);

const db = env => env.DB || new Firestore({ projectId: PROJECT, serviceAccount: JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) });
const reply = (status, origin, body = null) => new Response(body && JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", vary: "Origin", ...(ORIGINS.has(origin) ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" } : {}) } });

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return reply(ORIGINS.has(origin) ? 204 : 403, origin);
    if (request.method !== "POST" || new URL(request.url).pathname !== "/events") return reply(404, origin, { error: "Not found" });
    if (!ORIGINS.has(origin)) return reply(403, origin, { error: "Origin is not allowed" });
    let who;
    try { who = await (env.VERIFY || verifyIdToken)((request.headers.get("authorization") || "").replace(/^Bearer /, ""), PROJECT); }
    catch { return reply(401, origin, { error: "Please sign in." }); }
    const { collection, id } = await request.json().catch(() => ({}));
    if (!COLLECTIONS.includes(collection) || !/^[\w-]{1,80}$/.test(id || "")) return reply(400, origin, { error: "Unknown record" });
    const store = db(env), record = await store.get(`${collection}/${id}`);
    if (!record || !await mayNotify(store, who, record)) return reply(404, origin, { error: "Unknown record" });
    const before = await store.query("smsLog", [["record", "==", `${collection}/${id}`]]);
    const results = [];
    for (const n of dueNotices(collection, record, { sent: before.map(x => x.key) })) results.push(await sendOnce(env, store, collection, record, n));
    return reply(200, origin, { ok: true, results });
  },

  async scheduled(_event, env) {
    const store = db(env), today = env.TODAY || isoDay(), plus = n => isoDay(Date.parse(today) + n * 864e5);
    for (const b of await store.query("bookings", [["date", "==", plus(1)]])) if (b.status === "confirmed") await sendOnce(env, store, "bookings", b, reminder.bookings(b));
    for (const i of await store.query("invoices", [["dueDate", "==", plus(3)]])) if (owes(i)) await sendOnce(env, store, "invoices", i, reminder.invoices(i));
    // One more try for messages that failed. Connect's Idempotency-Key makes this safe.
    for (const m of await store.query("smsLog", [["status", "==", "failed"]], { limit: 50 }))
      if ((m.tries || 0) < 3 && Date.parse(m.createdAt) > Date.now() - 2 * 864e5) await deliver(env, store, m.id, m);
  }
};

/** Staff may trigger an update for any record; a client only for their own. */
async function mayNotify(store, who, record) {
  const email = who.email_verified ? String(who.email || "") : "";
  if (record.uid && record.uid === who.sub) return true;
  if (!email) return false;
  if (email === OWNER) return true;
  const admin = await store.get(`admins/${email}`);
  return !!admin && admin.disabled !== true;
}

export async function sendOnce(env, store, collection, record, notice) {
  const user = record.uid ? await store.get(`users/${record.uid}`) : null;
  if (user?.notify?.sms === false) return "switched off by the client";
  const to = ghanaNumber(record.phone || record.clientPhone) || ghanaNumber(user?.phone);
  if (!to) return "no Ghana mobile number";
  const id = `${collection}_${record.id}_${notice.key}`.slice(0, 120);
  const entry = { record: `${collection}/${record.id}`, key: notice.key, to, text: notice.text, status: "sending", tries: 0, createdAt: now() };
  try { await store.create("smsLog", entry, id); }
  catch (e) { if (e.status === 409 || e.status === 400 && /exist/i.test(e.message)) return "already sent"; throw e; }
  return deliver(env, store, id, entry);
}

async function deliver(env, store, id, m) {
  const log = data => store.set(`smsLog/${id}`, { ...data, tries: (m.tries || 0) + 1, updatedAt: now() }, { merge: true });
  if (env.SMS_ENABLED !== "1") { await log({ status: "test: not sent" }); return "test: not sent"; }
  let error;
  try {
    const r = await (env.FETCH || fetch)(`${env.CONNECT_URL}/v1/sms/send`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.CONNECT_API_KEY}`, "Idempotency-Key": `hub-${id}`.slice(0, 120) },
      body: JSON.stringify({ senderId: env.SMS_SENDER, message: m.text, recipients: [m.to] })
    });
    if (r.ok) { await log({ status: "sent" }); return "sent"; }
    error = `${r.status} ${(await r.text()).slice(0, 200)}`;
  } catch (e) { error = String(e.message || e); }
  await log({ status: "failed", error }); return "failed";
}
