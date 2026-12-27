// The portal service: online invoice payments and SMS updates.
// It runs inside the Hub (sites/hub/functions/api/portal/[[path]].js), so its keys live in one place:
// Cloudflare → Pages → profjerohub → Settings → Variables and Secrets.
//
// LIVE is true only on https://profjerohub.pages.dev. Everywhere else (previews) every record this
// service reads or writes is in separate "preview_…" collections and only Paystack TEST keys work,
// so a preview can never touch a real invoice, client or phone number.
import { Firestore, now } from "./firestore.js";
import { verifyIdToken } from "./google.js";
import { dueNotices, reminder, owes, ghanaNumber, isoDay } from "./messages.js";
import { validSignature } from "./paystack.js";
import { start, settle, sweep, PayError } from "./payments.js";
import { isRefundEvent, isDisputeEvent, eventReference, checkRefunds, recordDispute, sweepRefunds } from "./refunds.js";
import { demoDocs } from "../../../sites/hub/public/assets/js/demo-data.js";
import { CONTACT, SMS_SENDER } from "../../../shared/assets/js/config.js";

const PROJECT = "jerohub-1", OWNER = "profjero947@gmail.com";
const COLLECTIONS = ["bookings", "orders", "invoices", "clientProjects"];

/** The same Firestore client with every collection renamed, for previews. */
export class PreviewStore {
  constructor(store) { this.s = store; }
  p(path) { return `preview_${path}`; }
  get(path) { return this.s.get(this.p(path)); }
  set(path, ...a) { return this.s.set(this.p(path), ...a); }
  create(col, ...a) { return this.s.create(this.p(col), ...a); }
  query(col, ...a) { return this.s.query(this.p(col), ...a); }
  commit(writes) { return this.s.commit(writes.map(w => ({ ...w, path: this.p(w.path) }))); }
}
const db = env => {
  const s = env.DB || new Firestore({ projectId: PROJECT, serviceAccount: JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) });
  return env.LIVE ? s : new PreviewStore(s);
};
const payMode = env => (env.DB || env.FIREBASE_SERVICE_ACCOUNT) && String(env.PAYSTACK_SECRET_KEY || "").startsWith(env.LIVE ? "sk_live_" : "sk_test_") ? (env.LIVE ? "live" : "test") : "off";
const allowed = (origin, env) => env.LIVE ? ["https://profjero.pages.dev", "https://profjerohub.pages.dev"].includes(origin) : /^https:\/\/[a-z0-9-]+\.(profjero|profjerohub)\.pages\.dev$/.test(origin);
const json = (status, body, headers = {}) => new Response(body && JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

/** `path` is what follows /api/portal/. `after(promise)` keeps work going once the reply is sent. */
export async function handle(request, rawEnv, path, after = () => { }) {
  const env = { ...rawEnv, CONTACT_EMAIL: CONTACT.email }, origin = request.headers.get("Origin") || "", self = new URL(request.url).origin;
  if (path === "status") return json(200, { pay: payMode(env) });
  if (path === "events") return events(request, env, origin);
  if (path === "sms-test" && request.method === "POST" && !env.LIVE) return smsTest(env);
  if (path === "daily" && request.method === "POST") return json(200, await daily(env));
  if (!path.startsWith("pay/") || request.method !== "POST") return json(404, { error: "Not found" });
  if (payMode(env) === "off") return json(503, { error: "Online payment isn't available right now. You can still pay by Mobile Money." });
  const store = db(env);
  env.onPaid = (inv, ref) => paidSms(env, store, inv, ref);

  if (path === "pay/webhook") {
    const raw = await request.text();
    if (!await validSignature(raw, request.headers.get("x-paystack-signature"), env.PAYSTACK_SECRET_KEY)) return json(401, { error: "Bad signature" });
    const e = JSON.parse(raw), ref = String(e.data?.reference || "");
    // An error here is a 500, so Paystack sends the event again.
    if (e.event === "charge.success" && /^HUB-[A-Z0-9-]{8,60}$/i.test(ref)) await settle(env, store, ref, after);
    const about = eventReference(e);
    if (/^HUB-[A-Z0-9-]{8,60}$/i.test(about)) {
      if (isRefundEvent(e)) await checkRefunds(env, store, about, { expectProcessed: e.event === "refund.processed" }, after);
      else if (isDisputeEvent(e)) await recordDispute(env, store, about, e, after);
    } else if (isRefundEvent(e) || isDisputeEvent(e)) console.error("[pay] no Hub reference in", e.event);
    return json(200, { ok: true });
  }

  if (origin && origin !== self) return json(403, { error: "Origin is not allowed" });
  const b = await request.json().catch(() => ({}));
  try {
    const demo = !env.LIVE && /^[a-z0-9]{16}$/.test(b.demo || "") ? b.demo : "";
    if (!env.LIVE && !demo) throw new PayError(404, "On this preview, only the test account can pay online.");
    if (path === "pay/start") {
      if (!/^inv_[A-Za-z0-9]{20}$/.test(b.invoice || "") || !["deposit", "balance"].includes(b.option)) throw new PayError(400, "Please refresh the page and try again.");
      const key = demo ? await demoInvoice(store, demo, b.invoice) : b.invoice;
      return json(200, await start(env, store, { key, publicId: b.invoice, option: b.option, expect: b.expect, origin: self }, after));
    }
    if (path === "pay/confirm") {
      if (!/^HUB-[A-Z0-9-]{8,60}$/i.test(b.reference || "")) throw new PayError(400, "That payment reference isn't valid.");
      const r = await settle(env, store, b.reference, after), p = r.payment;
      if (!p || p.invoice !== (demo ? `demo_${demo}_${b.invoice}` : b.invoice)) throw new PayError(404, "We couldn't find that payment.");
      const inv = r.state === "paid" ? await store.get(`invoices/${p.invoice}`) : null;
      return json(200, { state: r.state, payment: inv?.payments?.find(x => x.id === p.ref) || null, refunds: inv?.payments?.filter(x => x.refundOf === p.ref) || [] });
    }
  } catch (e) {
    if (e instanceof PayError) return json(e.status, { error: e.message, ...e.extra });
    console.error("[pay]", e.message);
    return json(502, { error: "We couldn't reach the payment service. You have not been charged. Please try again." });
  }
  return json(404, { error: "Not found" });
}

/** The test account's invoice, copied from the made-up data the first time it is paid. */
async function demoInvoice(store, session, id) {
  const doc = demoDocs(ms => new Date(ms))[`invoices/${id}`], key = `demo_${session}_${id}`;
  if (!doc) throw new PayError(404, "Invoice not found.");
  if (!await store.get(`invoices/${key}`)) await store.create("invoices", doc, key).catch(e => { if (e.status !== 409) throw e; });
  return key;
}

// ---------- SMS ----------
async function events(request, env, origin) {
  const cors = allowed(origin, env) ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization", vary: "Origin" } : null;
  if (!cors) return json(403, { error: "Origin is not allowed" });
  if (request.method === "OPTIONS") return json(204, null, cors);
  if (request.method !== "POST") return json(404, { error: "Not found" }, cors);
  if (!env.DB && !env.FIREBASE_SERVICE_ACCOUNT) return json(503, { error: "Not set up" }, cors);
  let who;
  try { who = await (env.VERIFY || verifyIdToken)((request.headers.get("authorization") || "").replace(/^Bearer /, ""), PROJECT); }
  catch { return json(401, { error: "Please sign in." }, cors); }
  const { collection, id } = await request.json().catch(() => ({}));
  if (!COLLECTIONS.includes(collection) || !/^[\w-]{1,80}$/.test(id || "")) return json(400, { error: "Unknown record" }, cors);
  const store = db(env), record = await store.get(`${collection}/${id}`);
  if (!record || !await mayNotify(store, who, record)) return json(404, { error: "Unknown record" }, cors);
  const before = await store.query("smsLog", [["record", "==", `${collection}/${id}`]]);
  const results = [];
  for (const n of dueNotices(collection, record, { sent: before.map(x => x.key) })) results.push(await sendOnce(env, store, collection, record, n));
  return json(200, { ok: true, results }, cors);
}

/** Preview only: one text a day per sender ID, always to SMS_TEST_TO. If Connect refuses, says why (at most 3 tries). */
async function smsTest(env) {
  const to = ghanaNumber(env.SMS_TEST_TO);
  if (!env.CONNECT_API_KEY || !to || !env.DB && !env.FIREBASE_SERVICE_ACCOUNT) return json(503, { result: "Not set up" });
  const store = db(env), id = `test_${SMS_SENDER}_${isoDay()}`, old = await store.get(`smsLog/${id}`);
  if (old && (old.status !== "failed" || old.tries >= 3)) return json(200, { sender: SMS_SENDER, result: old.status === "failed" ? "failed" : "already sent today", error: old.error });
  const m = old || { record: "test", key: id, to, text: `ProfJero Hub: test message to check the sender name. It should say ${SMS_SENDER}. Ref ${isoDay()}.`, status: "sending", tries: 0, createdAt: now() };
  if (!old) await store.create("smsLog", m, id);
  const result = await deliver(env, store, id, m);
  return json(200, { sender: SMS_SENDER, result, error: result === "failed" ? (await store.get(`smsLog/${id}`)).error : undefined });
}

/** "We received GHS …": the totals are those right after this payment. */
async function paidSms(env, store, inv, ref) {
  const n = inv.payments.findIndex(p => p.id === ref); if (n < 0) return;
  const notice = dueNotices("invoices", { ...inv, payments: inv.payments.slice(0, n + 1) }).find(x => x.key.startsWith("paid-"));
  if (notice) await sendOnce(env, store, "invoices", inv, notice);
}

/** Morning job (9:00–12:59 in Ghana, at most once an hour): reminders, failed messages, unfinished payments. */
export async function daily(env) {
  const at = env.NOW || Date.now(), hour = new Date(at).getUTCHours();
  if (hour < 9 || hour > 12) return { ok: false, reason: "Runs between 9:00 and 13:00" };
  if (!env.DB && !env.FIREBASE_SERVICE_ACCOUNT) return { ok: false, reason: "Not set up" };
  const store = db(env), today = isoDay(at), stamp = `${today}T${hour}`, job = await store.get("jobs/daily");
  if (job?.last === stamp) return { ok: false, reason: "Already done" };
  try { job ? await store.commit([{ path: "jobs/daily", data: { last: stamp }, merge: true, updateTime: job._updateTime }]) : await store.create("jobs", { last: stamp }, "daily"); }
  catch { return { ok: false, reason: "Already running" }; }
  // One more try for messages that failed. Connect's Idempotency-Key makes this safe.
  for (const m of await store.query("smsLog", [["status", "==", "failed"]], { limit: 20 }))
    if ((m.tries || 0) < 3 && Date.parse(m.createdAt) > at - 2 * 864e5) await deliver(env, store, m.id, m);
  const plus = n => isoDay(Date.parse(today) + n * 864e5);
  for (const b of await store.query("bookings", [["date", "==", plus(1)]])) if (b.status === "confirmed") await sendOnce(env, store, "bookings", b, reminder.bookings(b));
  for (const i of await store.query("invoices", [["dueDate", "==", plus(3)]])) if (owes(i) && !i.payments?.some(p => p.kind === "refund")) await sendOnce(env, store, "invoices", i, reminder.invoices(i));
  if (payMode(env) !== "off") { env.onPaid = (inv, ref) => paidSms(env, store, inv, ref); await sweep({ ...env, CONTACT_EMAIL: CONTACT.email }, store); await sweepRefunds(env, store, () => { }); }
  return { ok: true };
}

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
  if (!env.CONNECT_API_KEY) return "SMS is off";
  const user = record.uid ? await store.get(`users/${record.uid}`) : null;
  if (user?.notify?.sms === false) return "switched off by the client";
  // Previews only ever text the number in SMS_TEST_TO, never one from a record.
  const to = env.LIVE ? ghanaNumber(record.phone || record.clientPhone) || ghanaNumber(user?.phone) : ghanaNumber(env.SMS_TEST_TO);
  if (!to) return "no Ghana mobile number";
  const id = `${collection}_${record.id}_${notice.key}`.slice(0, 200);
  const entry = { record: `${collection}/${record.id}`, key: notice.key, to, text: notice.text, status: "sending", tries: 0, createdAt: now() };
  try { await store.create("smsLog", entry, id); }
  catch (e) { if (e.status === 409 || e.status === 400 && /exist/i.test(e.message)) return "already sent"; throw e; }
  return deliver(env, store, id, entry);
}

async function deliver(env, store, id, m) {
  const log = data => store.set(`smsLog/${id}`, { ...data, tries: (m.tries || 0) + 1, updatedAt: now() }, { merge: true });
  let error;
  try {
    const r = await (env.FETCH || fetch)(`${env.CONNECT_URL || "https://profjero-sms-api-prod.amoakob947.workers.dev"}/v1/sms/send`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.CONNECT_API_KEY}`, "Idempotency-Key": await digest(id) },
      body: JSON.stringify({ senderId: SMS_SENDER, message: m.text, recipients: [m.to] })
    });
    if (r.ok) { await log({ status: "sent" }); return "sent"; }
    error = `${r.status} ${(await r.text()).slice(0, 200)}`;
  } catch (e) { error = String(e.message || e); }
  await log({ status: "failed", error }); return "failed";
}
const digest = async s => "hub-" + [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 20).map(b => b.toString(16).padStart(2, "0")).join("");
