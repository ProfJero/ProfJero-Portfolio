import test from "node:test";
import assert from "node:assert/strict";
import { handle, daily } from "./index.js";
import { dueNotices, reminder, ghanaNumber, isoDay } from "./messages.js";

const today = isoDay(), plus = n => isoDay(Date.now() + n * 864e5);
class FakeDb {
  constructor(docs) { this.docs = docs; }
  async get(p) { return this.docs[p] ? { id: p.split("/").pop(), ...this.docs[p] } : null; }
  async query(c, where, { limit = 999 } = {}) { return Object.entries(this.docs).filter(([p, v]) => p.startsWith(c + "/") && where.every(([f, , x]) => v[f] === x)).slice(0, limit).map(([p, v]) => ({ id: p.split("/").pop(), ...v })); }
  async create(c, data, id) { if (this.docs[`${c}/${id}`]) throw Object.assign(new Error("exists"), { status: 409 }); this.docs[`${c}/${id}`] = { ...data, createdAt: new Date().toISOString() }; }
  async set(p, data) { Object.assign(this.docs[p], data); }
  async commit(w) { for (const x of w) Object.assign(this.docs[x.path], x.data); }
}
const booking = o => ({ ref: "PJBTEST123", uid: "ama", service: "Website review call", date: plus(1), time: "10:00", status: "confirmed", phone: "024 000 0000", ...o });
const invoice = o => ({ number: "INV-2026-0902", kind: "invoice", uid: "ama", status: "sent", issueDate: today, dueDate: plus(3), clientPhone: "0240000000", items: [{ description: "Website", qty: 1, rate: 4500 }], payments: [], ...o });
function setup(docs, extra = {}) {
  const calls = [], DB = new FakeDb(docs);
  const env = { DB, LIVE: true, CONNECT_URL: "https://connect.test", CONNECT_API_KEY: "secret",
    VERIFY: async t => { if (!t) throw new Error("no"); return { sub: t, email: t === "staff" ? "s@example.com" : `${t}@example.com`, email_verified: true }; },
    FETCH: async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return new Response("{}", { status: 201 }); }, ...extra };
  const event = (collection, id, as = "ama", origin = "https://profjerohub.pages.dev") => handle(new Request("https://w/api/portal/events", { method: "POST", headers: { Origin: origin, authorization: as ? `Bearer ${as}` : "" }, body: JSON.stringify({ collection, id }) }), env, "events");
  return { calls, env, event, DB };
}

test("numbers", () => {
  assert.equal(ghanaNumber("024 000 0000"), "233240000000"); assert.equal(ghanaNumber("+233 (0)55 136 5207"), "233551365207");
  assert.equal(ghanaNumber("+44 7700 900000"), ""); assert.equal(ghanaNumber("12345"), "");
});

test("every message fits one SMS and carries its reference", () => {
  const long = "Business website with online ordering — phase one for the bakery";
  const all = [
    ...dueNotices("bookings", booking({ service: long })), ...dueNotices("bookings", booking({ service: long }), { sent: ["confirmed-old"] }), ...dueNotices("bookings", booking({ status: "cancelled", service: long })),
    reminder.bookings(booking({ service: long })), ...dueNotices("orders", { ref: "PJOTEST123", product: long, status: "quoted", quoteAmount: 123456.5 }),
    ...dueNotices("invoices", invoice()), reminder.invoices(invoice()), ...dueNotices("invoices", invoice({ status: "partial", payments: [{ id: "a1", amount: 2250, date: today }] })),
  ];
  assert.equal(all.length, 8);
  for (const m of all) { assert.ok(m.text.length <= 160, `${m.text.length}: ${m.text}`); assert.match(m.text, /^[\x20-\x7e]+$/); assert.match(m.text, /PJBTEST123|PJOTEST123|INV-2026-0902/); }
  const [r] = dueNotices("clientProjects", { title: long, stages: [{ name: long, review: true }] });
  assert.ok(r.text.length <= 160, r.text);
  console.log([...all, r].map(m => `${m.text.length} ${m.text}`).join("\n"));
});

test("sends once, through Connect, with the key only in the header", async () => {
  const s = setup({ "bookings/PJBTEST123": booking() });
  await s.event("bookings", "PJBTEST123"); await s.event("bookings", "PJBTEST123");
  assert.equal(s.calls.length, 1);
  assert.deepEqual(s.calls[0].body.recipients, ["233240000000"]); assert.equal(s.calls[0].body.senderId, "PROFJERO");
  assert.equal(s.calls[0].init.headers.authorization, "Bearer secret"); assert.ok(s.calls[0].init.headers["Idempotency-Key"]);
});

test("a moved booking says so", async () => {
  const s = setup({ "bookings/PJBTEST123": booking() });
  await s.event("bookings", "PJBTEST123"); s.DB.docs["bookings/PJBTEST123"].time = "14:00"; await s.event("bookings", "PJBTEST123");
  assert.match(s.calls[1].body.message, /has moved to .*14:00/);
});

test("respects the SMS switch", async () => {
  const s = setup({ "bookings/PJBTEST123": booking(), "users/ama": { notify: { sms: false } } });
  await s.event("bookings", "PJBTEST123"); assert.equal(s.calls.length, 0);
});

test("only the client or staff can trigger it", async () => {
  const s = setup({ "bookings/PJBTEST123": booking(), "admins/s@example.com": { role: "full" } });
  assert.equal((await s.event("bookings", "PJBTEST123", "bob")).status, 404); assert.equal((await s.event("bookings", "PJBTEST123", "")).status, 401);
  assert.equal((await s.event("bookings", "PJBTEST123", "ama", "https://evil.example")).status, 403); assert.equal((await s.event("smsLog", "x")).status, 400);
  assert.equal(s.calls.length, 0);
  assert.equal((await s.event("bookings", "PJBTEST123", "staff")).status, 200); assert.equal(s.calls.length, 1);
});

test("nothing is sent while switched off", async () => {
  const s = setup({ "bookings/PJBTEST123": booking() }, { CONNECT_API_KEY: "" });
  await s.event("bookings", "PJBTEST123"); assert.equal(s.calls.length, 0);
});

test("daily reminders, once each, and a retry after a failure", async () => {
  let fail = true;
  const s = setup({ "bookings/PJBTEST123": booking(), "bookings/PJBLATER12": booking({ date: plus(2) }), "invoices/inv1": invoice(), "invoices/inv2": invoice({ payments: [{ amount: 4500 }] }) });
  const ok = s.env.FETCH; s.env.FETCH = async (...a) => { await ok(...a); return fail ? new Response("busy", { status: 503 }) : new Response("{}", { status: 201 }); };
  const at = h => Object.assign(s.env, { NOW: Date.parse(`${today}T${h}:00:00Z`) });
  assert.equal((await daily(at("08"))).ok, false); assert.equal(s.calls.length, 0);
  await daily(at("09")); const texts = new Set(s.calls.map(c => c.body.message)); assert.equal(texts.size, 2);
  assert.equal((await daily(at("09"))).ok, false);
  fail = false; await daily(at("10")); const n = s.calls.length; assert.equal(n, 4); await daily(at("11"));
  assert.equal(s.calls.length, n);
  assert.equal(new Set(s.calls.map(c => c.init.headers["Idempotency-Key"])).size, 2);
});

test("a preview only reads preview records and only texts the test number", async () => {
  const s = setup({ "bookings/PJBTEST123": booking(), "preview_bookings/PJBTEST124": booking({ ref: "PJBTEST124" }) }, { LIVE: false, SMS_TEST_TO: "0551365207" });
  const from = "https://x.profjerohub.pages.dev";
  assert.equal((await s.event("bookings", "PJBTEST123", "ama", from)).status, 404);
  await s.event("bookings", "PJBTEST124", "ama", from); assert.deepEqual(s.calls.map(c => c.body.recipients[0]), ["233551365207"]);
});

test("test SMS: preview only, only to the test number, once a day, and shows why Connect refused", async () => {
  const post = env => handle(new Request("https://w/api/portal/sms-test", { method: "POST" }), env, "sms-test");
  const live = setup({}); assert.equal((await post(live.env)).status, 404); assert.equal(live.calls.length, 0);
  const s = setup({}, { LIVE: false, SMS_TEST_TO: "0240000009" });
  assert.equal((await (await post(s.env)).json()).result, "sent"); assert.equal((await (await post(s.env)).json()).result, "already sent today");
  assert.equal(s.calls.length, 1); assert.deepEqual(s.calls[0].body.recipients, ["233240000009"]); assert.equal(s.calls[0].body.senderId, "PROFJERO"); assert.ok(s.calls[0].body.message.length <= 160);
  let n = 0; const no = setup({}, { LIVE: false, SMS_TEST_TO: "0240000009", FETCH: async () => { n++; return new Response("not assigned", { status: 403 }); } });
  for (let i = 0; i < 5; i++) assert.match((await (await post(no.env)).json()).error, /403 not assigned/);
  assert.equal(n, 3);
});

test("old saved business details show as ProfJero Hub; anything else typed in the admin wins", async () => {
  const { renderInvoiceDoc, renderReceiptDoc } = await import("../../../shared/assets/js/invoice-doc.js");
  const saved = { businessName: "ProfJero", website: "profjero.pages.dev", address: "Cape Coast, Central Region, Ghana", signatureTitle: "Founder, ProfJero" };
  const pay = { id: "a", amount: 100, date: today, method: "momo" }, inv = invoice({ payments: [pay], notes: "Thank you for choosing ProfJero. We appreciate your business!" });
  for (const html of [renderInvoiceDoc(inv, saved), renderInvoiceDoc(inv), renderReceiptDoc(inv, pay, saved)]) {
    assert.match(html, /<h2>ProfJero Hub<\/h2>/); assert.match(html, /profjerohub\.pages\.dev/); assert.doesNotMatch(html, /profjero\.pages\.dev|ProfJero(?! Hub)/); assert.match(html, /Cape Coast/); assert.match(html, /055 136 5207|55 136 5207/);
  }
  const { updateBiz } = await import("../../../shared/assets/js/contact.js");
  assert.deepEqual(updateBiz({}), {});                    // nothing saved: the defaults must still show
  for (const html of [renderInvoiceDoc(inv, updateBiz({})), renderReceiptDoc(inv, pay, updateBiz(saved))]) assert.match(html, /\+233 55 136 5207 · profjero\.org@gmail\.com/);
  assert.match(renderInvoiceDoc(inv, { ...saved, businessName: "Other Ltd" }), /<h2>Other Ltd<\/h2>/);
});

const messages = (s, body = {}, as = "staff") => handle(new Request("https://w/api/portal/messages", { method: "POST", headers: { Origin: "https://profjero.pages.dev", authorization: `Bearer ${as}` }, body: JSON.stringify(body) }), s.env, "messages").then(async r => ({ status: r.status, ...(await r.json()) }));

test("phone boxes people really fill in", () => {
  for (const p of ["551365207", "55 136 5207", "0551365207 / 0201234567", "N/A or 0551365207"]) assert.equal(ghanaNumber(p), "233551365207", p);
  for (const p of ["", "12345", "+44 7700 900123", "05513652"]) assert.equal(ghanaNumber(p), "", p);
});

test("message log: staff with invoice access only; shows why Connect refused; sends again once with a new key", async () => {
  let reply = () => new Response(JSON.stringify({ message: "Insufficient units." }), { status: 402 });
  const sends = [], s = setup({ "invoices/inv1": invoice(), "admins/s@example.com": { role: "custom", perms: { invoices: true } } });
  s.env.FETCH = async (url, init) => { if (url.endsWith("/v1/me")) return Response.json({ projectName: "Hub", keyName: "Hub portal SMS" }); if (url.endsWith("/v1/balance")) return Response.json({ availableUnits: 0 }); if (url.includes("/batches/")) return Response.json({ records: [{ status: "delivered" }] }); sends.push(init.headers["Idempotency-Key"]); return reply(); };
  s.DB.query = (q => async (c, w, o) => w[0]?.[1] === ">=" ? q.call(s.DB, c, [], o) : q.call(s.DB, c, w, o))(s.DB.query);
  await s.event("invoices", "inv1", "staff");
  assert.equal((await messages(s, {}, "ama")).status, 403);
  let d = await messages(s); assert.equal(d.messages.length, 1); assert.equal(d.messages[0].status, "failed"); assert.match(d.messages[0].note, /no SMS units left/); assert.equal(d.connect.ok, false); assert.ok(!JSON.stringify(d).includes("secret")); assert.match(d.messages[0].to, /…/);
  reply = () => new Response("{}", { status: 201 });
  assert.equal((await messages(s, { retry: d.messages[0].id })).result, "sent"); assert.equal((await messages(s, { retry: d.messages[0].id })).status, 409);
  assert.equal(new Set(sends).size, 2);            // a refused message needs a new key, or Connect only repeats its first answer
  d = await messages(s); assert.equal(d.messages[0].delivery, "delivered");
  s.DB.docs["admins/s@example.com"].perms = { blog: true }; assert.equal((await messages(s)).status, 403);
});
