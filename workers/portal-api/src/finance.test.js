// Invoice income in Finance, against the Firestore emulator and a pretend Paystack.   npm run test:finance-server
import test from "node:test";
import assert from "node:assert/strict";
import { handle, daily } from "./index.js";
import { createHmac } from "node:crypto";
import { Firestore, now } from "./firestore.js";
import { syncInvoice, checkFinance } from "./finance.js";
import { FINANCE_UID, delta } from "../../../sites/portfolio/public/admin/js/finance-core.js";

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) throw new Error("Run this with the Firestore emulator: npm run test:finance-server");
const DB = new Firestore({ projectId: "jerohub-1", emulatorHost: HOST }), KEY = "sk_live_pretend", ORIGIN = "https://profjerohub.pages.dev", OWNER = "profjero947@gmail.com";
const ROOT = `finance/${FINANCE_UID}`, NOW = Date.parse("2027-01-20T10:00:00Z");
const wipe = () => fetch(`http://${HOST}/emulator/v1/projects/jerohub-1/databases/(default)/documents`, { method: "DELETE" });
const entries = async () => (await DB.queryIn(ROOT, "entries")).filter(e => !e.deleted);
const state = async () => (await DB.get(ROOT)) || {};
const year = async () => (await DB.get(`${ROOT}/years/2027`))?.m || {};
/** The saved totals must equal a fresh count of the entries. */
async function balanced() {
  const want = delta((await DB.queryIn(ROOT, "entries")).map(after => ({ after }))), got = {}, walk = (o, at) => { for (const [k, v] of Object.entries(o)) k === "nw" ? 0 : typeof v === "number" ? v && (got[`${at}.${k}`] = v) : walk(v, `${at}.${k}`); };
  walk((await state()).bal || {}, "bal"); walk(await year(), "y.2027.m"); assert.deepEqual(got, want);
}
let n = 0;
async function invoice(o = {}) { const id = `inv_F${String(++n).padStart(19, "0")}`; await DB.create("invoices", { number: `INV-2027-${n}`, kind: "invoice", uid: "ama", clientName: "Ama", email: "ama@example.com", status: "sent", studio: "digital", items: [{ description: "Website", qty: 1, rate: 4500 }], payments: [], updatedAt: { __ts: "2027-01-10T08:00:00Z" }, ...o }, id); return id; }
const manual = (o = {}) => ({ id: "m1", amount: 500, date: "2027-01-10", method: "momo", recordedBy: OWNER, ...o });
function setup() {
  const bank = new Map(), jobs = [], refunds = [], asked = [];
  const env = { DB, LIVE: true, NOW, PAYSTACK_SECRET_KEY: KEY, VERIFY: async t => JSON.parse(t), FETCH: async (url, init = {}) => {
    const reply = (s, d) => new Response(JSON.stringify(d), { status: s });
    if (url.endsWith("/initialize")) { const b = JSON.parse(init.body); bank.set(b.reference, { ...b, id: bank.size + 1, status: "abandoned", domain: "live" }); return reply(200, { status: true, data: { authorization_url: "https://checkout.paystack.com/x" } }); }
    if (url.includes("/refund?")) return reply(200, { status: true, data: refunds });
    const ref = decodeURIComponent(url.split("/").pop()), t = bank.get(ref); asked.push(ref); if (env.DOWN) throw new Error("down");
    return t ? reply(200, { status: true, data: { ...t, paid_at: "2027-01-12T09:00:00Z", channel: "mobile_money" } }) : reply(400, { status: false, message: "Transaction reference not found." });
  } };
  const call = async (path, body, who, origin = ORIGIN) => { const r = await handle(new Request(`${ORIGIN}/api/portal/${path}`, { method: "POST", headers: { Origin: origin, ...(who ? { authorization: `Bearer ${JSON.stringify(who)}` } : {}) }, body: JSON.stringify(body) }), env, path, p => jobs.push(p)); return { status: r.status, body: await r.json() }; };
  const hook = (event, data) => { const raw = JSON.stringify({ event, data }); return handle(new Request(`${ORIGIN}/api/portal/pay/webhook`, { method: "POST", headers: { "x-paystack-signature": createHmac("sha512", KEY).update(raw).digest("hex") }, body: raw }), env, "pay/webhook", p => jobs.push(p)); };
  return { env, bank, refunds, asked, call, hook, settled: async () => { while (jobs.length) await jobs.shift(); } };
}
const owner = { sub: FINANCE_UID, email: OWNER, email_verified: true };

test("an online payment: income, the client's fee and Paystack's real charge, counted once", async () => {
  await wipe(); const s = setup(), id = await invoice();
  const a = (await s.call("pay/start", { invoice: id, option: "deposit", expect: 226125 })).body;
  Object.assign(s.bank.get(a.reference), { status: "success", fees: 4410 });
  await Promise.all(Array.from({ length: 6 }, () => s.hook("charge.success", { reference: a.reference }))); await s.settled(); await s.hook("charge.success", { reference: a.reference }); await s.settled();
  const list = await entries(); assert.equal(list.length, 3);
  assert.deepEqual(list.map(e => [e.type, e.source, e.amt]).sort(), [["expense", "invoice", 4410], ["income", "invoice", 225000], ["income", "onlinefee", 1125]]);
  assert.equal((await state()).bal.business, 226125 - 4410, "exactly what Paystack pays out"); await balanced();
  assert.ok(!JSON.stringify(await DB.get(`invoices/${id}`)).includes("4410"), "Paystack's charge never reaches the invoice clients can open");
  // The refund: the invoice amount and the client's fee go back; Paystack keeps its charge.
  s.refunds.push({ id: 9, transaction: 1, amount: 226125, status: "processed", domain: "live", refunded_at: "2027-01-15T10:00:00Z" });
  await s.hook("refund.processed", { transaction_reference: a.reference }); await s.settled(); await s.hook("refund.processed", { transaction_reference: a.reference }); await s.settled();
  assert.equal((await state()).bal.business, -4410); assert.equal((await year())["01"].b.src.invoice, 0); await balanced();
});

test("a payment by hand, then twenty checks at once: still one entry", async () => {
  await wipe(); const s = setup(), id = await invoice({ payments: [manual()] });
  await Promise.all(Array.from({ length: 20 }, () => syncInvoice(s.env, DB, id).catch(e => { if (!/kept changing/.test(e.message)) throw e; })));
  await syncInvoice(s.env, DB, id); assert.equal((await entries()).length, 1); assert.equal((await state()).bal.business, 50000); await balanced();
});

test("edits, test marks and removals correct themselves and are kept in the history", async () => {
  await wipe(); const s = setup(), id = await invoice({ payments: [manual(), manual({ id: "m2", amount: 0.1 + 0.2 })] }), put = d => DB.set(`invoices/${id}`, d, { merge: true });
  await syncInvoice(s.env, DB, id); assert.equal((await state()).bal.business, 50030);
  await put({ payments: [manual({ amount: 650.55, date: "2027-02-01" })], studio: "creative" }); await syncInvoice(s.env, DB, id);
  assert.equal((await state()).bal.business, 65055); assert.equal((await year())["02"].b.st.creative.in, 65055); assert.equal((await year())["01"].b.in, 0); await balanced();
  await put({ test: true }); await syncInvoice(s.env, DB, id); assert.equal((await state()).bal.business, 0); assert.equal((await entries()).length, 0); await balanced();
  await put({ test: false }); await syncInvoice(s.env, DB, id); assert.equal((await state()).bal.business, 65055); await balanced();
  await DB.set("private/testAccounts", { emails: ["ama@example.com"] }); await syncInvoice(s.env, DB, id); assert.equal((await state()).bal.business, 0);
  const h = await DB.queryIn(ROOT, "history"); assert.equal(h.length, 4); assert.ok(h.every(x => x.before && x.by === "Hub (automatic)"));
});

test("two changes at the same moment always end on the newest invoice", async () => {
  await wipe(); const s = setup(), id = await invoice({ payments: [manual()] });
  for (let i = 1; i <= 12; i++) { const a = syncInvoice(s.env, DB, id).catch(() => { }); await DB.set(`invoices/${id}`, { payments: [manual({ amount: i })] }, { merge: true }); await Promise.all([a, syncInvoice(s.env, DB, id)]); assert.equal((await state()).bal.business, i * 100); }
  await balanced();
});

test("the income counts even when Paystack can't say its charge, which is added later", async () => {
  await wipe(); const s = setup(), id = await invoice({ payments: [{ id: "HUB-X-ABCDEFGH", amount: 100, fee: .5, date: "2027-01-10", method: "paystack", recordedBy: "Paystack" }] });
  s.env.DOWN = true; await syncInvoice(s.env, DB, id); assert.equal((await state()).bal.business, 10050); assert.equal((await DB.get(`${ROOT}/links/${id}`)).feeMissing, true);
  s.env.DOWN = false; s.bank.set("HUB-X-ABCDEFGH", { fees: 196 }); await checkFinance(s.env, DB, { force: true }); assert.equal((await state()).bal.business, 10050 - 196); assert.equal((await DB.get(`${ROOT}/links/${id}`)).feeMissing, false);
  const asked = s.asked.length; await checkFinance(s.env, DB, { force: true }); assert.equal(s.asked.length, asked, "asked once, not at every check"); await balanced();
});

test("the check finds missed changes, carries on after its limit, and notices a new test account", async () => {
  await wipe(); const s = setup();
  for (let i = 0; i < 30; i++) await invoice({ email: i < 5 ? "test@example.com" : "ama@example.com", payments: [manual({ amount: 1 })], updatedAt: { __ts: `2027-01-1${i % 9}T08:00:${10 + i}Z` } });
  for (let i = 0; i < 4; i++) await checkFinance(s.env, DB); assert.equal((await state()).bal.business, 3000);
  assert.equal(await checkFinance(s.env, DB), "recent");
  await DB.set("private/testAccounts", { emails: ["test@example.com"] }); await checkFinance(s.env, DB, { force: true }); assert.equal((await state()).bal.business, 2500); await balanced();
});

test("nothing happens before the start date, and older payments never count", async () => {
  await wipe(); const s = setup(), id = await invoice({ payments: [manual({ date: "2026-12-30" })] });
  assert.equal(await syncInvoice({ ...s.env, NOW: Date.parse("2026-12-31T23:59:00Z") }, DB, id), "not started"); assert.equal(await DB.get(ROOT), null);
  await syncInvoice(s.env, DB, id); assert.equal(await DB.get(ROOT), null);
});

test("who may ask: the owner's account for a check, invoice admins only for one invoice, and replies say nothing", async () => {
  await wipe(); const s = setup(), id = await invoice({ payments: [manual()] });
  await DB.set("admins/full@example.com", { role: "full" }); await DB.set("admins/chat@example.com", { role: "support", perms: { chat: true } });
  const full = { sub: "x", email: "full@example.com", email_verified: true }, chat = { sub: "y", email: "chat@example.com", email_verified: true };
  assert.equal((await s.call("finance", {})).status, 401);
  for (const w of [full, chat, { ...owner, sub: "someone-else" }, { ...owner, email_verified: false }, { ...owner, email: "a@b.co" }]) assert.equal((await s.call("finance", {}, w)).status, 403);
  assert.equal((await s.call("finance", { invoice: id }, chat)).status, 403); assert.equal((await s.call("finance", {}, owner, "https://evil.example")).status, 403);
  const r = await s.call("finance", { invoice: id }, full); await s.settled(); assert.deepEqual(r, { status: 200, body: { ok: true } }); assert.equal((await state()).bal.business, 50000);
  assert.deepEqual((await s.call("finance", {}, owner)).body, { ok: true }); await s.settled();
});

test("saving a payment in the admin and the morning job both reach Finance", async () => {
  await wipe(); const s = setup(), id = await invoice({ payments: [manual()] });
  assert.equal((await s.call("events", { collection: "invoices", id }, owner)).status, 200); await s.settled(); assert.equal((await state()).bal.business, 50000);
  await DB.set(`invoices/${id}`, { payments: [manual(), manual({ id: "m2", amount: 1 })], updatedAt: { __ts: "2027-01-20T09:00:00Z" } }, { merge: true });
  assert.equal((await daily(s.env)).ok, true); assert.equal((await state()).bal.business, 50100); await balanced();
});

test("previews keep their own books", async () => {
  await wipe(); const s = setup(); s.env.LIVE = false; await DB.create("preview_invoices", { kind: "invoice", status: "paid", number: "P1", email: "a@b.co", payments: [manual()] }, "inv_P");
  const { PreviewStore } = await import("./index.js"); await syncInvoice(s.env, new PreviewStore(DB), "inv_P"); await checkFinance(s.env, new PreviewStore(DB), { force: true });
  assert.equal(await DB.get(ROOT), null); assert.equal((await DB.get(`preview_${ROOT}`)).bal.business, 50000);
});

test("the morning job: net worth, a text and emails to the owner only, once each, and nothing in the logs", async () => {
  await wipe(); const s = setup(), sms = [], mail = [], loan = (o = {}) => ({ kind: "loan", dir: "out", book: "personal", person: "Kojo", phone: "0240000000", amt: 5000, date: "2027-01-05", due: "2027-02-01", type: "none", rate: 0, pot: "living", pays: [], open: true, sms: true, rows: {}, rev: 1, ...o });
  s.env.NOW = Date.parse("2027-02-01T09:00:00Z"); Object.assign(s.env, { CONNECT_API_KEY: "k", CONNECT_URL: "https://connect.test", GMAIL_USER: "a@b.co", GMAIL_APP_PASSWORD: "x", MAIL: async m => { mail.push(m); } });
  const old = s.env.FETCH; s.env.FETCH = async (url, init) => url.startsWith("https://connect.test") ? (sms.push({ key: init.headers["Idempotency-Key"], ...JSON.parse(init.body) }), new Response("{}")) : old(url, init);
  await DB.set(ROOT, { bal: { business: 100000, living: 2000 }, debt: { pout: 5000 }, emails: { weekly: false, monthly: false } }); await DB.set(`${ROOT}/years/2027`, { m: { "01": { p: { out: 700, day: { 28: { need: 700 } } } } } });
  await DB.create(`${ROOT}/items`, loan(), "k1"); await DB.create(`${ROOT}/items`, loan({ sms: false, person: "Ama" }), "k2"); await DB.create(`${ROOT}/items`, loan({ due: "2027-02-09" }), "k3");
  assert.equal((await daily(s.env)).ok, true);
  assert.equal((await DB.get(`${ROOT}/years/2027`)).m["02"].nw, 107000); assert.equal((await DB.get(`${ROOT}/years/2027`)).m["01"].p.out, 700, "the rest of the year is untouched");
  assert.deepEqual(sms.map(x => [x.recipients, x.message]), [[["233551365207"], "ProfJero Finance: Kojo should repay you GHS 50.00, due today."]], "never the borrower"); assert.equal(mail.length, 0, "emails stay off until switched on");
  await DB.set(ROOT, { emails: { weekly: true, monthly: true, to: OWNER } }, { merge: true });
  for (const h of ["10", "11", "12"]) { s.env.NOW = Date.parse(`2027-02-01T${h}:00:00Z`); await daily(s.env); }
  assert.equal(sms.length, 1); assert.deepEqual(mail.map(m => [m.to, m.subject]), [[OWNER, "Your week: GH₵ 7.00 spent"], [OWNER, "Your money in January 2027"]]);
  assert.equal((await DB.query("smsLog")).length, 0); assert.equal((await DB.query("emailLog")).length, 0);
  // Gmail down: tried again at the next run. A preview: nothing at all.
  s.env.NOW = Date.parse("2027-02-08T09:00:00Z"); const ok = s.env.MAIL; s.env.MAIL = async () => { throw new Error("down"); }; await daily(s.env); s.env.MAIL = ok; s.env.NOW += 36e5; await daily(s.env); assert.equal(mail.length, 3);
  s.env.LIVE = false; s.env.NOW = Date.parse("2027-02-15T09:00:00Z"); await daily(s.env); assert.equal(mail.length, 3); assert.equal(sms.length, 1);
});
