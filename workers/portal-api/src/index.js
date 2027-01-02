// The portal service: online invoice payments and SMS updates.
// It runs inside the Hub (sites/hub/functions/api/portal/[[path]].js), so its keys live in one place:
// Cloudflare → Pages → profjerohub → Settings → Variables and Secrets.
//
// LIVE is true only on https://profjerohub.pages.dev. Everywhere else (previews) every record this
// service reads or writes is in separate "preview_…" collections and only Paystack TEST keys work,
// so a preview can never touch a real invoice, client or phone number.
import { financeMorning } from "./finance-morning.js";
import { Firestore, now } from "./firestore.js";
import { verifyIdToken } from "./google.js";
import { dueEmails } from "./emails.js";
import { admin, flood, Stop } from "./admin.js";
import { removeAccount } from "./remove.js";
import { signUps, sendWelcome, isNew, dropLead } from "./signups.js";
import { sendEmail, mailOn } from "./mail.js";
import { dueNotices, reminder, owes, ghanaNumber, isoDay } from "./messages.js";
import { validSignature } from "./paystack.js";
import { start, settle, sweep, PayError } from "./payments.js";
import { isRefundEvent, isDisputeEvent, eventReference, checkRefunds, recordDispute, sweepRefunds } from "./refunds.js";
import { push, pushHq, tick, tellClient, pushPayment, pushProblem } from "./push.js";
import { syncQuietly, checkFinance } from "./finance.js";
import { FINANCE_UID } from "../../../sites/portfolio/public/admin/js/finance-core.js";
import { demoDocs } from "../../../sites/hub/public/assets/js/demo-data.js";
import { OWNER, isOwner, staff, staffCan } from "./access.js";
import { hq } from "./hq.js";
import { collect } from "./hq-data.js";
import { morning } from "../../../sites/portfolio/public/admin/js/hq/figures.js";
import { CONTACT, SMS_SENDER } from "../../../shared/assets/js/config.js";

const PROJECT = "jerohub-1";
const COLLECTIONS = ["bookings", "orders", "invoices", "clientProjects"];

/** The same Firestore client with every collection renamed, for previews. */
export class PreviewStore {
  constructor(store) { this.s = store; }
  p(path) { return `preview_${path}`; }
  get(path) { return this.s.get(this.p(path)); }
  set(path, ...a) { return this.s.set(this.p(path), ...a); }
  create(col, ...a) { return this.s.create(this.p(col), ...a); }
  query(col, ...a) { return this.s.query(this.p(col), ...a); }
  queryIn(parent, ...a) { return this.s.queryIn(this.p(parent), ...a); }
  async getAll(paths) { const m = await this.s.getAll(paths.map(p => this.p(p))); return new Map([...m].map(([k, v]) => [k.replace(/^preview_/, ""), v])); }
  commit(writes) { return this.s.commit(writes.map(w => w.delete ? { delete: this.p(w.delete) } : { ...w, path: this.p(w.path) })); }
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
  const env = { ...rawEnv, CONTACT_EMAIL: CONTACT.email, OWNER }, origin = request.headers.get("Origin") || "", self = new URL(request.url).origin;
  if (path === "status") return json(200, { pay: payMode(env) });
  if (path === "events") return events(request, env, origin, after);
  if (path === "finance") return finance(request, env, origin, after);
  if (path === "welcome") return welcome(request, env, origin, after);
  if (path === "messages") return messageLog(request, env, origin);
  if (path === "admin/remove-account") return remove(request, env, origin);
  if (path.startsWith("admin/")) return adminSecurity(request, env, path.slice(6), origin);
  if (path.startsWith("hq/")) return hqApi(request, env, path.slice(3), origin);
  if (path === "sms-test" && request.method === "POST" && !env.LIVE) return smsTest(env);
  if (path.startsWith("push/")) return pushApi(request, env, path.slice(5), origin);
  if (path === "tick" && request.method === "POST") return json(200, await quarterly(env));
  if (path === "collect" && request.method === "POST") return json(200, await collectHq(env));
  if (path === "daily" && request.method === "POST") return json(200, await daily(env));
  if (!path.startsWith("pay/") || request.method !== "POST") return json(404, { error: "Not found" });
  if (payMode(env) === "off") return json(503, { error: "Online payment isn't available right now. You can still pay by Mobile Money." });
  const store = db(env);
  hooks(env, store);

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
      if (!/^inv_[A-Za-z0-9]{20}$/.test(b.invoice || "") || !["deposit", "balance", "custom"].includes(b.option)) throw new PayError(400, "Please refresh the page and try again.");
      const key = demo ? await demoInvoice(store, demo, b.invoice) : b.invoice;
      return json(200, await start(env, store, { key, publicId: b.invoice, option: b.option, amount: b.amount, expect: b.expect, origin: self }, after));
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

/** Push notifications (push.js). "ping" also works for visitors who aren't signed in. */
async function pushApi(request, env, path, origin) {
  const { stop, cors } = await signedIn(request, env, origin, false);
  if (stop) return stop;
  const b = await request.json().catch(() => ({})), store = db(env), token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
  // The sample admin and the test client on a preview have no account, only a random name kept in that browser.
  let who = !env.LIVE && /^[a-z0-9]{16}$/.test(b.demo || "") ? { demo: b.demo } : null;
  if (!who && token) who = await (env.VERIFY || verifyIdToken)(token, PROJECT).catch(() => null);
  if (who && !who.demo && !who.email) who = null;   // a visitor's anonymous account
  if (!who && path !== "ping") return json(401, { error: "Please sign in." }, cors);
  try {
    const [status, body] = await push(env, store, path, b, { who, ip: request.headers.get("cf-connecting-ip") || "local", inTouch: uid => dropLead(store, uid), mayUse: async area => who.demo ? true : area ? staffCan(store, who, area) : !!await staff(store, who) });
    return json(status, body, cors);
  } catch (e) { console.error("[push]", path, e.message); return json(502, { error: "That didn't work. Please try again." }, cors); }
}
/** Every 15 minutes, from the timer. Anyone may call it, so one copy of the server runs it once per quarter hour. */
let lastTick = "";
async function quarterly(env) {
  if (!env.DB && !env.FIREBASE_SERVICE_ACCOUNT) return { ok: false, reason: "Not set up" };
  const quarter = String(Math.floor((env.NOW || Date.now()) / 9e5)); if (!env.DB && lastTick === quarter) return { ok: false, reason: "Already done" };
  lastTick = quarter;
  const store = db(env), done = [];
  try { done.push(await tick(env, store)); } catch (e) { console.error("[push] tick", e.message); }
  try { done.push(await signUps(env, store, { owner: OWNER, send: senders(env, store) })); } catch (e) { console.error("[sign-ups]", e.message); }
  return { ok: done.length === 2, did: done.filter(Boolean).join(", ") };
}

/** A new client account, right after signing up: a welcome by email, and by SMS if they gave a number. Asked once; missed ones are found by the timer. */
async function welcome(request, env, origin, after) {
  const { stop, cors, who } = await signedIn(request, env, origin);
  if (stop) return stop;
  if (!who.email || flood(`welcome ${request.headers.get("cf-connecting-ip") || "local"}`, env.NOW || Date.now())) return json(who.email ? 429 : 403, { error: "Not now" }, cors);
  const store = db(env), user = await store.get(`users/${who.sub}`);
  if (!user || !isNew(user, env)) return json(200, { ok: true }, cors);
  after(sendWelcome(env, store, { ...user, email: who.email }, { owner: OWNER, send: senders(env, store) }).catch(e => console.error("[sign-ups]", e.message)));
  return json(200, { ok: true }, cors);
}
const senders = (env, store) => ({ site: site(env), sms: (r, n) => sendOnce(env, store, "users", r, n), email: (r, m) => emailOnce(env, store, "users", r, m) });

/** Two-step sign-in and failed sign-ins (admin.js). Everything but "signin" and "recover" needs a signed-in admin. */
async function adminSecurity(request, env, path, origin) {
  const { stop, cors, who } = await signedIn(request, env, origin, !["signin", "recover"].includes(path));
  if (stop) return stop;
  const [status, body] = await admin(request, env, path, { store: db(env), who, owner: OWNER });
  return json(status, body, cors);
}

/** HQ's figures, in the hours of 06:00 and 18:00 in Ghana (hq-data.js), once each. Anyone may call it; the reply says nothing. */
let lastSlot = "";
async function collectHq(env) {
  const t = new Date(env.NOW || Date.now()).toISOString(), hour = t.slice(11, 13), slot = t.slice(0, 13);
  if (!env.LIVE || !["06", "18"].includes(hour)) return { ok: false, reason: "Runs at 06:15 and 18:15" };
  if (!env.DB && !env.FIREBASE_SERVICE_ACCOUNT) return { ok: false, reason: "Not set up" };
  if (!env.DB && lastSlot === slot) return { ok: false, reason: "Already done" };
  const store = db(env);
  try {
    const { done, snap } = await collect(env, store, { slot }); lastSlot = slot; if (!done) return { ok: false, reason: "Already done" };
    if (hour === "06") { const handled = (await store.get("hqData/handled"))?.items || {}; await pushHq(env, store, `hq-${slot}`, (access, details) => morning(snap, access, { handled, details })).catch(e => console.error("[hq] push", e.message)); }
    return { ok: true };
  } catch (e) { console.error("[hq] collect", e.message); return { ok: false, reason: "Try again" }; }
}

/** HQ access and the team (hq.js). A preview shares the real sign-ins, so there it answers nobody. */
async function hqApi(request, env, path, origin) {
  const { stop, cors, who } = await signedIn(request, env, origin);
  if (stop) return stop;
  if (!env.LIVE) return json(403, { error: "This only works on the live site." }, cors);
  const [status, body] = await hq(env, db(env), path, await request.json().catch(() => ({})), who);
  return json(status, body, cors);
}

/** Removing a client's account (remove.js): the super admin only, and never from a preview. */
async function remove(request, env, origin) {
  const { stop, cors, who } = await signedIn(request, env, origin);
  if (stop) return stop;
  if (!env.LIVE) return json(403, { error: "Accounts can only be removed on the live site." }, cors);
  const store = db(env);
  try {
    if (!await isOwner(store, who)) return json(403, { error: "Only the owner can remove an account." }, cors);
    return json(200, await removeAccount(env, store, await request.json().catch(() => ({})), { who, owner: OWNER }), cors);
  } catch (e) {
    if (e instanceof Stop) return json(e.status, { error: e.message, ...e.extra }, cors);
    console.error("[remove]", e.message); return json(502, { error: "That didn't finish. Please try again." }, cors);
  }
}

// ---------- SMS ----------
/** Checks where a request comes from and who sent it: { cors, who } or { stop: response }. */
async function signedIn(request, env, origin, needed = true) {
  const cors = allowed(origin, env) ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization", vary: "Origin" } : null;
  if (!cors) return { stop: json(403, { error: "Origin is not allowed" }) };
  if (request.method === "OPTIONS") return { stop: json(204, null, cors) };
  if (request.method !== "POST") return { stop: json(404, { error: "Not found" }, cors) };
  if (!env.DB && !env.FIREBASE_SERVICE_ACCOUNT) return { stop: json(503, { error: "Not set up" }, cors) };
  if (!needed) return { cors };
  try { return { cors, who: await (env.VERIFY || verifyIdToken)((request.headers.get("authorization") || "").replace(/^Bearer /, ""), PROJECT) }; }
  catch { return { stop: json(401, { error: "Please sign in." }, cors) }; }
}

async function events(request, env, origin, after) {
  const { stop, cors, who } = await signedIn(request, env, origin);
  if (stop) return stop;
  const { collection, id } = await request.json().catch(() => ({}));
  if (!COLLECTIONS.includes(collection) || !/^[\w-]{1,80}$/.test(id || "")) return json(400, { error: "Unknown record" }, cors);
  const store = db(env), record = await store.get(`${collection}/${id}`);
  if (!record || !await mayNotify(store, who, collection, record)) return json(404, { error: "Unknown record" }, cors);
  if (record.uid) after(dropLead(store, record.uid));
  if (collection === "invoices") after(syncQuietly(env, store, id));
  const before = await store.query("smsLog", [["record", "==", `${collection}/${id}`]]);
  const results = [];
  for (const n of dueNotices(collection, record, { sent: before.map(x => x.key) })) results.push(await pushThenText(env, store, collection, record, n));
  if (mailOn(env)) after((async () => { for (const m of dueEmails(collection, record, { site: site(env, request) })) await emailOnce(env, store, collection, record, m); })().catch(e => console.error("[email]", e.message)));
  return json(200, { ok: true, results }, cors);
}

/**
 * Finance (finance.js). { invoice } after an admin changes something that sends no message, such as a test
 * mark; {} when the owner opens Finance. The reply never says anything about the money.
 */
async function finance(request, env, origin, after) {
  const { stop, cors, who } = await signedIn(request, env, origin);
  if (stop) return stop;
  const { invoice } = await request.json().catch(() => ({})), store = db(env);
  if (invoice !== undefined) {
    if (!/^[\w-]{1,80}$/.test(invoice)) return json(400, { error: "Unknown record" }, cors);
    if (!await canSee(store, who)) return json(403, { error: "You don't have access to this." }, cors);
    after(syncQuietly(env, store, invoice));
    return json(200, { ok: true }, cors);
  }
  if (who.sub !== FINANCE_UID || !await isOwner(store, who)) return json(403, { error: "You don't have access to this." }, cors);
  after(checkFinance(env, store).catch(e => console.error("[finance]", e.message)));
  return json(200, { ok: true }, cors);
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

const site = (env, request) => env.LIVE ? "https://profjerohub.pages.dev" : request ? new URL(request.url).origin : "https://profjerohub.pages.dev";
/** What payments.js and refunds.js call once a payment or refund is safely saved. */
function hooks(env, store) {
  env.onMoney = (id, fees) => syncQuietly(env, store, id, { fees });
  env.onPush = (p, inv) => pushPayment(env, store, p, inv);
  env.onProblem = (p, key, info) => pushProblem(env, store, p, key, info);
  env.onPaid = (inv, ref) => paidNotices(env, store, inv, ref);
  env.onRefund = (id, refundIds) => refundEmails(env, store, id, refundIds).catch(e => console.error("[email]", e.message));
}
/** "We received GHS …" by SMS and a receipt by email: the totals are those right after this payment. */
async function paidNotices(env, store, inv, ref) {
  const n = inv.payments.findIndex(p => p.id === ref); if (n < 0) return {};
  const then = { ...inv, payments: inv.payments.slice(0, n + 1) }, isPaid = x => x.key.startsWith("paid-");
  const notice = dueNotices("invoices", then).find(isPaid), mail = dueEmails("invoices", then, { site: site(env) }).find(isPaid);
  if (mail) await emailOnce(env, store, "invoices", inv, mail).catch(e => console.error("[email]", e.message));
  if (!notice) return {};
  const sms = await pushThenText(env, store, "invoices", inv, notice);
  return { sms, smsError: sms === "failed" ? why((await store.get(`smsLog/${logId("invoices", inv, notice)}`))?.error) : "" };
}
async function refundEmails(env, store, id, refundIds) {
  const inv = await store.get(`invoices/${id}`); if (!inv) return;
  for (const m of dueEmails("invoices", { ...inv, status: inv.status === "void" ? "sent" : inv.status }, { site: site(env) }))
    if (refundIds.some(x => m.key === `refund-${x}`)) await emailOnce(env, store, "invoices", inv, m);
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
  if (mailOn(env)) for (const m of await store.query("emailLog", [["status", "==", "failed"]], { limit: 10 }))
    if ((m.tries || 0) < 3 && Date.parse(m.createdAt) > at - 2 * 864e5) await deliverEmail(env, store, m.id, m);
  const plus = n => isoDay(Date.parse(today) + n * 864e5);
  for (const b of await store.query("bookings", [["date", "==", plus(1)]])) if (b.status === "confirmed") await sendOnce(env, store, "bookings", b, reminder.bookings(b));
  for (const i of await store.query("invoices", [["dueDate", "==", plus(3)]])) if (owes(i) && !i.payments?.some(p => p.kind === "refund")) await sendOnce(env, store, "invoices", i, reminder.invoices(i));
  if (payMode(env) !== "off") {
    hooks(env, store); await sweep({ ...env, CONTACT_EMAIL: CONTACT.email }, store);
    const jobs = []; await sweepRefunds(env, store, j => jobs.push(j)); await Promise.allSettled(jobs);
  }
  await checkFinance(env, store, { force: true }).catch(e => console.error("[finance]", e.message));
  // Only on the live site: a preview must never text or email from the real books.
  if (env.LIVE) await financeMorning(env, store, { owner: OWNER, sms: (key, to, message) => connect(env, "/v1/sms/send", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ senderId: SMS_SENDER, message, recipients: [to] }) }) }).catch(e => console.error("[finance]", e.message));
  return { ok: true };
}

/** Staff may trigger an update for the records in their own sections; a client only for their own. */
const SECTION = { bookings: "requests", orders: "requests", invoices: "invoices", clientProjects: "projects" };
const mayNotify = async (store, who, collection, record) => record.uid && record.uid === who.sub || staffCan(store, who, SECTION[collection]);

const logId = (collection, record, notice) => `${collection}_${record.id}_${notice.key}`.slice(0, 200);
/** The notification first, where the client has push on. The SMS follows, unless they asked to skip it and the push was accepted. */
async function pushThenText(env, store, collection, record, notice) {
  const p = notice.push ? await tellClient(env, store, record, `${collection}/${record.id}/${notice.key}`, notice.push) : {};
  return p.result === "busy" ? "already being sent" : sendOnce(env, store, collection, record, notice, { skip: p.skip });
}
export async function sendOnce(env, store, collection, record, notice, { skip = false } = {}) {
  if (!env.CONNECT_API_KEY) return "SMS is off";
  const user = record.uid ? await store.get(`users/${record.uid}`) : null;
  if (user?.notify?.sms === false) return "switched off by the client";
  // Previews only ever text the number in SMS_TEST_TO, never one from a record.
  const to = env.LIVE ? ghanaNumber(record.phone || record.clientPhone) || ghanaNumber(user?.phone) : ghanaNumber(env.SMS_TEST_TO);
  if (!to) return "no Ghana mobile number";
  const id = logId(collection, record, notice);
  const entry = { record: `${collection}/${record.id}`, key: notice.key, to, text: notice.text, status: skip ? "skipped" : "sending", tries: 0, createdAt: now() };
  try { await store.create("smsLog", entry, id); }
  catch (e) { if (e.status === 409 || e.status === 400 && /exist/i.test(e.message)) return "already sent"; throw e; }
  return skip ? "sent as a notification instead" : deliver(env, store, id, entry);
}

const CONNECT = env => env.CONNECT_URL || "https://profjero-sms-api-prod.amoakob947.workers.dev";
const connect = (env, path, init = {}) => (env.FETCH || fetch)(CONNECT(env) + path, { ...init, headers: { "content-type": "application/json", authorization: `Bearer ${env.CONNECT_API_KEY}`, ...init.headers } });

async function deliver(env, store, id, m) {
  const log = data => store.set(`smsLog/${id}`, { ...data, tries: (m.tries || 0) + 1, updatedAt: now() }, { merge: true });
  // Connect's Idempotency-Key: the same key while we don't know whether it was sent, so nobody is texted twice.
  // After a clear refusal nothing was sent, and Connect would only repeat its first answer: use a new key.
  const key = m.connectKey || await digest(m.tries && /^4(?!08|09)\d\d /.test(m.error || "") ? `${id}#${m.tries}` : id);
  let error, next = key;
  try {
    const r = await connect(env, "/v1/sms/send", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ senderId: SMS_SENDER, message: m.text, recipients: [m.to] }) });
    if (r.ok) { await log({ status: "sent", connectKey: key, error: "", delivery: "" }); return "sent"; }
    error = `${r.status} ${(await r.text()).slice(0, 300)}`;
    if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 409) next = await digest(`${id}#${(m.tries || 0) + 1}`);
  } catch (e) { error = String(e.message || e); }
  await log({ status: "failed", error, connectKey: next }); return "failed";
}
const digest = async s => "hub-" + [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 20).map(b => b.toString(16).padStart(2, "0")).join("");

/** Connect's refusal in plain words, with what to do about it. */
export function why(error) {
  const e = String(error || ""), code = Number(e.slice(0, 3)); let said = e.replace(/^\d{3} /, "");
  try { const j = JSON.parse(said); said = j.message || j.error?.message || j.error || said; } catch { }
  said = String(said).slice(0, 200);
  if (code === 401) return "ProfJero Connect didn't accept the key. Check CONNECT_API_KEY under Production in Cloudflare.";
  if (code === 402) return "The Connect project behind this key has no SMS units left. Top it up in Connect.";
  if (code === 429) return `Connect's sending limit was reached: ${said}`;
  if (code >= 500) return `Connect had a problem (${code}).`;
  return code ? `Connect refused it: ${said}` : `Connect couldn't be reached: ${said}`;
}

// ---------- email to clients ----------
/** Same rules as sendOnce. Previews only ever write to the Hub's own Gmail address, never to one from a record. */
export async function emailOnce(env, store, collection, record, mail) {
  if (!mailOn(env)) return "off";
  const user = record.uid ? await store.get(`users/${record.uid}`) : null;
  if (user?.notify?.email === false) return "switched off by the client";
  const to = String(env.LIVE ? record.email || user?.email || "" : env.GMAIL_USER).trim();
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(to)) return "no email address";
  const id = logId(collection, record, mail);
  const entry = { record: `${collection}/${record.id}`, key: mail.key, to, subject: `${env.LIVE ? "" : "[TEST] "}${mail.subject}`, text: mail.text, rows: mail.rows.map(([label, value]) => ({ label, value: String(value) })), button: mail.button, ...(mail.links ? { links: mail.links } : {}), foot: mail.foot, status: "sending", tries: 0, createdAt: now() };
  try { await store.create("emailLog", entry, id); }
  catch (e) { if (e.status === 409 || e.status === 400 && /exist/i.test(e.message)) return "already sent"; throw e; }
  return deliverEmail(env, store, id, entry);
}
async function deliverEmail(env, store, id, m) {
  let status = "sent", error = "";
  try { if (await sendEmail(env, { to: m.to, subject: m.subject, text: m.text, rows: m.rows.map(r => [r.label, r.value]), button: m.button, links: m.links, foot: m.foot }) === "off") return "off"; }
  catch (e) { status = "failed"; error = String(e.message || e).slice(0, 200); }
  await store.set(`emailLog/${id}`, { status, error, tries: (m.tries || 0) + 1, updatedAt: now() }, { merge: true });
  return status;
}

// ---------- message log (admin: Invoices → Message log) ----------
const FINAL = ["delivered", "failed", "undelivered", "rejected", "expired"];
const canSee = (store, who) => staffCan(store, who, "invoices");
/** The latest SMS and emails with what became of them, and whether Connect accepts our key. { retry: id } sends a failed SMS again. */
async function messageLog(request, env, origin) {
  const { stop, cors, who } = await signedIn(request, env, origin);
  if (stop) return stop;
  const store = db(env);
  if (!await canSee(store, who)) return json(403, { error: "You don't have access to this." }, cors);
  const b = await request.json().catch(() => ({}));
  if (b.retry) {
    const [kind, id] = String(b.retry).split(/:(.*)/s);
    if (!["sms", "email"].includes(kind) || !/^[\w-]{1,200}$/.test(id || "")) return json(400, { error: "Unknown message" }, cors);
    const path = `${kind}Log/${id}`, m = await store.get(path);
    if (!m || m.status !== "failed") return json(409, { error: "Only a message that failed can be sent again." }, cors);
    // Claimed first, so two clicks can't send it twice.
    try { await store.commit([{ path, data: { status: "sending", updatedAt: now() }, merge: true, updateTime: m._updateTime }]); } catch { return json(409, { error: "This message is already being sent." }, cors); }
    const result = await (kind === "sms" ? deliver : deliverEmail)(env, store, id, m);
    if (result === "off") await store.set(path, { status: "failed" }, { merge: true });
    return json(200, { result, error: result === "failed" ? kind === "sms" ? why((await store.get(path)).error) : (await store.get(path)).error : "" }, cors);
  }
  const since = new Date(Date.now() - 60 * 864e5);
  const latest = async col => (await store.query(col, [["createdAt", ">=", since]], { orderBy: ["createdAt", "desc"], limit: 50 }));
  const [sms, email] = await Promise.all([latest("smsLog"), latest("emailLog")]);
  // "Sent" only means Connect took it: ask what the network said, for the newest ones that aren't settled.
  if (env.CONNECT_API_KEY) await Promise.all(sms.filter(m => m.status === "sent" && !FINAL.includes(m.delivery)).slice(0, 8).map(async m => {
    const r = await connect(env, `/v1/sms/batches/${m.connectKey || await digest(m.id)}`).catch(() => null); if (!r?.ok) return;
    const x = (await r.json().catch(() => ({}))).records?.[0]; if (!x?.status || x.status === m.delivery) return;
    m.delivery = String(x.status).toLowerCase(); m.deliveryNote = String(x.providerError || "").slice(0, 160);
    await store.set(`smsLog/${m.id}`, { delivery: m.delivery, deliveryNote: m.deliveryNote }, { merge: true });
  }));
  const hide = t => String(t).replace(/^(\d{5})\d+(\d{3})$/, "$1…$2");
  return json(200, { connect: await connectState(env), email: mailOn(env) ? "on" : "off",
    messages: [...sms.map(m => ({ id: `sms:${m.id}`, kind: "sms", to: hide(m.to), text: m.text, record: m.record, status: m.status, delivery: m.delivery || "", note: m.status === "failed" ? why(m.error) : m.deliveryNote || "", at: m.createdAt, tries: m.tries })),
      ...email.map(m => ({ id: `email:${m.id}`, kind: "email", to: m.to, text: m.subject, record: m.record, status: m.status, delivery: "", note: m.status === "failed" ? m.error : "", at: m.createdAt, tries: m.tries }))].sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 60) }, cors);
}
/** Does Connect accept our key, and how many SMS units are left? Sends nothing. */
async function connectState(env) {
  if (!env.CONNECT_API_KEY) return { ok: false, note: "CONNECT_API_KEY isn't set, so no SMS is sent." };
  try {
    const [me, bal] = await Promise.all(["/v1/me", "/v1/balance"].map(p => connect(env, p)));
    if (!me.ok) return { ok: false, note: why(`${me.status} ${(await me.text()).slice(0, 300)}`) };
    const m = await me.json(), units = bal.ok ? Number((await bal.json()).availableUnits) : null;
    return { ok: units !== 0, project: m.projectName, key: m.keyName, units, sender: SMS_SENDER, note: units === 0 ? "This project has no SMS units left. Top it up in Connect." : "" };
  } catch (e) { return { ok: false, note: why(e.message) }; }
}
