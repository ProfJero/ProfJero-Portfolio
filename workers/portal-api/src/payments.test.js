// Payment tests against the Firestore emulator (real transactions) and a pretend Paystack.
//   npm run test:payments
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handle, daily } from "./index.js";
import { buildMessage, smtpSend } from "./mail.js";
import { Firestore } from "./firestore.js";
import { isoDay } from "./messages.js";

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) throw new Error("Run this with the Firestore emulator: npm run test:payments");
const DB = new Firestore({ projectId: "jerohub-1", emulatorHost: HOST });
const KEY = "sk_live_pretend", ORIGIN = "https://profjerohub.pages.dev";
let n = 0, txn = Date.now();
const newId = () => "inv_" + `T${Date.now()}${++n}`.padEnd(20, "x").slice(0, 20);

function setup(extra = {}) {
  const refunds = [], bank = new Map(), mails = [], clientMails = [], texts = [], jobs = [];
  const env = { DB, LIVE: true, PAYSTACK_SECRET_KEY: KEY, CONNECT_API_KEY: "k", CONNECT_URL: "https://connect.test", GMAIL_USER: "a@example.com", GMAIL_APP_PASSWORD: "x", MAIL: async m => { (/^\[TEST\] (Receipt|Refund|Invoice)|^(Receipt|Refund|Invoice|Your)/.test(m.subject) ? clientMails : mails).push(m); },
    FETCH: async (url, init = {}) => {
      const reply = (s, d) => new Response(JSON.stringify(d), { status: s });
      if (url.startsWith("https://connect.test")) { texts.push(JSON.parse(init.body)); return reply(201, {}); }
      assert.equal(init.headers.authorization, `Bearer ${env.PAYSTACK_SECRET_KEY}`);
      if (url.endsWith("/transaction/initialize")) { const b = JSON.parse(init.body); bank.set(b.reference, { ...b, id: ++txn, status: "abandoned", domain: env.LIVE ? "live" : "test" }); return reply(200, { status: true, data: { authorization_url: `https://checkout.paystack.com/${b.reference}` } }); }
      if (url.includes("/refund?")) { const id = new URL(url).searchParams.get("transaction"); return reply(200, { status: true, data: refunds.filter(x => String(x.transaction) === id) }); }
      const t = bank.get(decodeURIComponent(url.split("/").pop()));
      return t ? reply(200, { status: true, data: { ...t, paid_at: new Date().toISOString(), channel: "mobile_money" } }) : reply(400, { status: false, message: "Transaction reference not found." });
    }, ...extra };
  const call = async (path, body, headers = {}) => { const r = await handle(new Request(`${ORIGIN}/api/portal/${path}`, { method: "POST", headers: { Origin: ORIGIN, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), env, path, p => jobs.push(p)); return { status: r.status, ...(await r.json()) }; };
  const hook = (ref, key = KEY) => { const raw = JSON.stringify({ event: "charge.success", data: { reference: ref } }); return call("pay/webhook", raw, { Origin: "", "x-paystack-signature": createHmac("sha512", key).update(raw).digest("hex") }); };
  const event = (event, data) => { const raw = JSON.stringify({ event, data }); return call("pay/webhook", raw, { Origin: "", "x-paystack-signature": createHmac("sha512", env.PAYSTACK_SECRET_KEY).update(raw).digest("hex") }); };
  const refund = (ref, amount, status = "processed") => { const x = { id: ++txn, transaction: bank.get(ref).id, amount, status, currency: "GHS", domain: env.LIVE ? "live" : "test" }; refunds.push(x); return x; };
  return { event, refund, refunds, bank, mails, clientMails, texts, env, call, hook, settled: async () => { while (jobs.length) await jobs.shift(); }, succeed: (ref, o) => Object.assign(bank.get(ref), { status: "success" }, o) };
}
async function invoice(o = {}) {
  const id = newId();
  await DB.create("invoices", { number: "INV-2026-0100", kind: "invoice", uid: "ama", clientName: "Ama", email: "ama@example.com", clientPhone: "0240000000", status: "sent", issueDate: isoDay(), dueDate: isoDay(), items: [{ description: "Website", qty: 1, rate: 4500 }], payments: [], ...o }, id);
  return id;
}
const read = id => DB.get(`invoices/${id}`);

test("deposit, then the balance: part-paid, then paid", async () => {
  const s = setup(), id = await invoice();
  assert.equal((await s.call("pay/start", { invoice: id, option: "deposit", expect: 100 })).changed, true);
  const a = await s.call("pay/start", { invoice: id, option: "deposit", expect: 226125 });      // 2,250 + 11.25
  assert.match(a.url, /^https:\/\/checkout\.paystack\.com\//);
  const sent = s.bank.get(a.reference); assert.equal(sent.amount, 226125); assert.equal(sent.currency, "GHS"); assert.deepEqual(sent.channels, ["mobile_money", "card"]);
  assert.equal((await s.call("pay/confirm", { invoice: id, reference: a.reference })).state, "pending"); assert.equal((await read(id)).payments.length, 0);
  s.succeed(a.reference);
  const c = await s.call("pay/confirm", { invoice: id, reference: a.reference });
  assert.equal(c.state, "paid"); assert.equal(c.payment.amount, 2250); assert.equal(c.payment.fee, 11.25);
  let inv = await read(id); assert.equal(inv.status, "partial"); assert.equal(inv.balance, 2250);
  const b = await s.call("pay/start", { invoice: id, option: "balance", expect: 226125 }); assert.notEqual(b.reference, a.reference);
  s.succeed(b.reference); await s.hook(b.reference);
  inv = await read(id); assert.equal(inv.status, "paid"); assert.equal(inv.balance, 0); assert.ok(inv.paidAt); assert.equal(inv.amountPaid, 4500);
  await s.settled(); assert.equal(s.mails.length, 2); assert.match(s.mails[1].text, /paid in full/); assert.equal(s.texts.length, 2);
  assert.match(s.texts[0].message, /GHS 2,250 for invoice INV-2026-0100. Left to pay: GHS 2,250/);
  assert.equal((await DB.get(`payments/${b.reference}`)).bell, true);
  assert.equal((await s.call("pay/start", { invoice: id, option: "balance", expect: 0 })).status, 409);
});

test("ten confirmations at the same moment count once", async () => {
  const s = setup(), id = await invoice(), a = await s.call("pay/start", { invoice: id, option: "balance", expect: 452250 });
  s.succeed(a.reference);
  const all = await Promise.all(Array.from({ length: 10 }, (_, i) => i % 2 ? s.hook(a.reference) : s.call("pay/confirm", { invoice: id, reference: a.reference })));
  assert.ok(all.every(r => r.status === 200), JSON.stringify(all));
  await s.settled(); await s.hook(a.reference); await s.settled();
  const inv = await read(id); assert.equal(inv.payments.length, 1); assert.equal(inv.amountPaid, 4500); assert.equal(s.mails.length, 1); assert.equal(s.texts.length, 1);
});

test("a payment and an admin's change at the same time both survive", async () => {
  const s = setup(), id = await invoice(), a = await s.call("pay/start", { invoice: id, option: "deposit", expect: 226125 });
  s.succeed(a.reference);
  await Promise.all([s.hook(a.reference), ...Array.from({ length: 5 }, (_, i) => DB.set(`invoices/${id}`, { viewCount: i }, { merge: true }))]);
  const inv = await read(id); assert.equal(inv.payments.length, 1); assert.ok("viewCount" in inv);
});

test("wrong amount, currency or test money is held for checking, never added", async () => {
  for (const bad of [{ amount: 100 }, { currency: "NGN" }, { domain: "test" }]) {
    const s = setup(), id = await invoice(), a = await s.call("pay/start", { invoice: id, option: "balance", expect: 452250 });
    s.succeed(a.reference, bad); assert.equal((await s.call("pay/confirm", { invoice: id, reference: a.reference })).state, "review");
    assert.equal((await read(id)).payments.length, 0); const p = await DB.get(`payments/${a.reference}`); assert.equal(p.bell, true); assert.ok(p.problem);
  }
});

test("forged or unrelated webhooks change nothing", async () => {
  const s = setup(), id = await invoice(), a = await s.call("pay/start", { invoice: id, option: "balance", expect: 452250 });
  assert.equal((await s.hook(a.reference, "sk_live_wrong")).status, 401);
  await s.hook(a.reference); assert.equal((await read(id)).payments.length, 0);                   // Paystack itself says "not paid"
  assert.equal((await s.hook("pjd_someone_elses")).status, 200); assert.equal((await s.hook("HUB-INV-NOT-OURS")).status, 200);
});

test("only the right invoices, from our own page", async () => {
  const s = setup();
  for (const o of [{ status: "draft" }, { status: "void" }, { kind: "quote" }]) assert.equal((await s.call("pay/start", { invoice: await invoice(o), option: "balance", expect: 452250 })).status, 404);
  const id = await invoice(); assert.equal((await s.call("pay/start", { invoice: id, option: "balance", expect: 452250 }, { Origin: "https://evil.example" })).status, 403);
  const a = await s.call("pay/start", { invoice: id, option: "balance", expect: 452250 }); assert.equal((await s.call("pay/confirm", { invoice: await invoice(), reference: a.reference })).status, 404);
});

test("opening it twice reuses the checkout, and an unseen payment is found instead of charging again", async () => {
  const s = setup(), id = await invoice(), go = () => s.call("pay/start", { invoice: id, option: "balance", expect: 452250 });
  const a = await go(); assert.equal((await go()).reference, a.reference);
  s.succeed(a.reference); const again = await go(); assert.equal(again.paid, true); assert.equal((await read(id)).status, "paid");
});

test("the daily job finds a payment nobody confirmed, and retries a failed email", async () => {
  const s = setup({ NOW: Date.parse(`${isoDay()}T09:00:00Z`) }), id = await invoice({ uid: null, dueDate: "2020-01-01" }), good = s.env.MAIL;
  s.env.MAIL = async () => { throw new Error("Gmail down"); };
  const a = await s.call("pay/start", { invoice: id, option: "balance", expect: 452250 }); s.succeed(a.reference);
  await daily(s.env); assert.equal((await read(id)).status, "paid"); assert.equal((await DB.get(`payments/${a.reference}`)).mail, "failed");
  s.env.MAIL = good; s.env.NOW += 36e5; await daily(s.env);
  assert.equal(s.mails.filter(m => m.text.includes(a.reference)).length, 1); assert.equal(s.texts.filter(t => /received/.test(t.message)).length, 1);
});

test("a preview needs a test key, uses its own records and never a real invoice", async () => {
  const id = await invoice(), demo = "abcdefgh12345678", s = setup({ LIVE: false, PAYSTACK_SECRET_KEY: "sk_test_pretend" });
  assert.equal((await setup({ LIVE: false }).call("pay/start", { invoice: id, option: "balance", expect: 452250, demo })).status, 503);          // live key on a preview
  assert.equal((await setup({ PAYSTACK_SECRET_KEY: "sk_test_x" }).call("pay/start", { invoice: id, option: "balance", expect: 452250 })).status, 503); // test key on the live site
  assert.equal((await s.call("pay/start", { invoice: id, option: "balance", expect: 452250 })).status, 404);
  assert.equal((await s.call("pay/start", { invoice: id, option: "balance", expect: 452250, demo })).status, 404);
  const mine = "inv_DemoUnpaidInvoice001", a = await s.call("pay/start", { invoice: mine, option: "deposit", expect: 226125, demo });
  s.succeed(a.reference); const c = await s.call("pay/confirm", { invoice: mine, reference: a.reference, demo });
  assert.equal(c.state, "paid"); assert.equal(await DB.get(`payments/${a.reference}`), null); assert.ok(await DB.get(`preview_payments/${a.reference}`));
  await s.settled(); assert.match(s.mails[0].subject, /^\[TEST\]/); assert.equal(s.texts.length, 0); assert.equal((await read(id)).payments.length, 0);
});

test("email is well formed and a refusal is reported", async () => {
  const m = { user: "a@example.com", pass: "p", fromName: "ProfJero Hub", to: "b@example.com", subject: "GH₵ 5 received\r\nBcc: x@example.com", text: "Hello\n\n<b>GH₵</b>" };
  const raw = buildMessage(m); assert.ok(!/^Bcc:/m.test(raw)); assert.ok(raw.split("\r\n").every(l => l.length < 200)); assert.match(raw, /=\?UTF-8\?B\?/);
  const talk = replies => { const said = []; let push; const readable = new ReadableStream({ start(c) { push = x => c.enqueue(new TextEncoder().encode(x)); push(replies[0]); } }); let i = 1;
    return { said, readable, writable: new WritableStream({ write(b) { said.push(new TextDecoder().decode(b)); if (replies[i]) push(replies[i++]); } }) }; };
  const ok = talk(["220 hi\r\n", "250-a\r\n250 b\r\n", "235 ok\r\n", "250 ok\r\n", "250 ok\r\n", "354 go\r\n", "250 queued\r\n", "221 bye\r\n"]);
  await smtpSend(ok, m); assert.equal(ok.said.length, 7);
  await assert.rejects(smtpSend(talk(["220 hi\r\n", "250 b\r\n", "535 bad login\r\n"]), m), /Sign-in refused: 535/);
});

test("without the Gmail keys a payment still completes: no email, SMS and bell as usual", async () => {
  for (const gone of [{ GMAIL_USER: "", GMAIL_APP_PASSWORD: "" }, { GMAIL_APP_PASSWORD: undefined }]) {
    const s = setup(gone), id = await invoice(), a = await s.call("pay/start", { invoice: id, option: "deposit", expect: 226125 });
    s.succeed(a.reference); assert.equal((await s.call("pay/confirm", { invoice: id, reference: a.reference })).state, "paid"); await s.settled();
    const p = await DB.get(`payments/${a.reference}`);
    assert.equal(p.mail, "off"); assert.equal(p.notices, "done"); assert.equal(p.bell, true); assert.equal(s.mails.length, 0); assert.equal(s.texts.length, 1);
  }
});

const paidInvoice = async (s, option = "balance", expect = 452250) => { const id = await invoice(), a = await s.call("pay/start", { invoice: id, option, expect }); s.succeed(a.reference); await s.hook(a.reference); await s.settled(); return [id, a.reference]; };
const logs = async id => (await DB.query("auditLog", [["invoice", "==", id]])).sort((a, b) => a.at < b.at ? -1 : 1).map(l => l.text);

test("full refund: invoice back to unpaid, once, with bell and audit log", async () => {
  const s = setup(), [id, ref] = await paidInvoice(s);
  await DB.set(`payments/${ref}`, { bell: false }, { merge: true });
  const x = s.refund(ref, 452250, "pending");
  assert.equal((await s.event("refund.pending", { transaction_reference: ref, amount: 452250 })).status, 200);
  assert.equal((await read(id)).status, "paid"); let p = await DB.get(`payments/${ref}`); assert.equal(p.bell, true); assert.match(p.notice.title, /started/); assert.equal(p.refundCheck, true);
  // Paystack's list lags behind its message: ask for it again.
  assert.equal(await s.event("refund.processed", { transaction_reference: ref }).then(r => r.status, () => "error"), "error"); assert.equal((await read(id)).payments.length, 1);
  x.status = "processed"; s.bank.get(ref).status = "reversed";
  await Promise.all(Array.from({ length: 8 }, () => s.event("refund.processed", { transaction_reference: ref, amount: "452250" }))); await s.event("refund.processed", { transaction_reference: ref });
  const inv = await read(id); assert.equal(inv.payments.length, 2); assert.equal(inv.payments[1].amount, -4500); assert.equal(inv.amountPaid, 0); assert.equal(inv.balance, 4500); assert.equal(inv.status, "sent"); assert.equal(inv.paidAt, null);
  p = await DB.get(`payments/${ref}`); assert.match(p.notice.title, /4,522\.50 refunded to Ama/); assert.equal(p.refundCheck, false);
  const l = await logs(id); assert.equal(l.length, 3); assert.match(l[2], /4,522\.50 to Ama completed\. Invoice updated: GH₵ 0\.00 paid/);
  await s.settled(); assert.equal(s.texts.length, 1);     // no "we received" text about a refund
});

test("two part refunds, then the fee: never takes off more than was added", async () => {
  const s = setup(), [id, ref] = await paidInvoice(s);
  s.refund(ref, 100000); await s.event("refund.processed", { transaction_reference: ref });
  let inv = await read(id); assert.equal(inv.status, "partial"); assert.equal(inv.balance, 1000);
  s.refund(ref, 352250); await s.event("refund.processed", { transaction: { reference: ref } });
  inv = await read(id); assert.equal(inv.amountPaid, 0); assert.deepEqual(inv.payments.map(p => p.amount), [4500, -1000, -3500]);
  // An admin takes a refund off by hand: it isn't put back.
  await DB.set(`invoices/${id}`, { payments: inv.payments.slice(0, 2) }, { merge: true }); await s.event("refund.processed", { transaction_reference: ref });
  assert.equal((await read(id)).payments.length, 2);
});

test("a refund and an admin's change at the same time both survive; a cancelled invoice stays cancelled", async () => {
  const s = setup(), [id, ref] = await paidInvoice(s); await DB.set(`invoices/${id}`, { status: "void" }, { merge: true });
  s.refund(ref, 452250);
  await Promise.all([s.event("refund.processed", { transaction_reference: ref }), ...[1, 2, 3].map(i => DB.set(`invoices/${id}`, { viewCount: i }, { merge: true }))]);
  const inv = await read(id); assert.equal(inv.status, "void"); assert.equal(inv.amountPaid, 0); assert.ok(inv.viewCount);
});

test("failed refund, a payment missing from its invoice, and other businesses' events change no invoice", async () => {
  const s = setup(), [id, ref] = await paidInvoice(s);
  s.refund(ref, 452250, "failed"); await s.event("refund.failed", { transaction_reference: ref });
  let p = await DB.get(`payments/${ref}`); assert.equal((await read(id)).status, "paid"); assert.equal(p.notice.danger, true);
  await DB.set(`invoices/${id}`, { payments: [] }, { merge: true }); s.refund(ref, 452250); await s.event("refund.processed", { transaction_reference: ref });
  p = await DB.get(`payments/${ref}`); assert.match(p.notice.detail, /not changed/); assert.equal((await read(id)).payments.length, 0);
  for (const r of ["PJC-123456789", "HUB-UNKNOWN-REFERENCE", ""]) assert.equal((await s.event("refund.processed", { transaction_reference: r })).status, 200);
  const raw = JSON.stringify({ event: "refund.processed", data: { transaction_reference: ref } }); assert.equal((await s.call("pay/webhook", raw, { Origin: "", "x-paystack-signature": "00" })).status, 401);
});

test("a dispute rings until it is resolved, and an accepted one is refunded on the invoice", async () => {
  const s = setup(), [id, ref] = await paidInvoice(s), d = { id: 77, transaction: { reference: ref }, refund_amount: 452250, status: "awaiting-merchant-feedback", dueAt: "2026-12-30T17:00:00.000Z" };
  await s.event("charge.dispute.create", d); await s.event("charge.dispute.remind", d);
  let p = await DB.get(`payments/${ref}`); assert.equal(p.dispute.open, true); assert.equal(p.bell, true); assert.match(p.dispute.detail, /4,522\.50\. Answer it in Paystack by 30 Dec, 17:00/); assert.equal((await read(id)).status, "paid");
  await s.event("charge.dispute.resolve", { ...d, status: "resolved", resolution: "merchant-accepted" }); await s.event("charge.dispute.remind", d);
  p = await DB.get(`payments/${ref}`); assert.equal(p.dispute.open, false); assert.match(p.notice.detail, /merchant accepted/); assert.equal((await read(id)).status, "paid");
  s.refund(ref, 452250); await DB.set("jobs/daily", { last: "" }, { merge: true }); await daily({ ...s.env, NOW: Date.parse(`${isoDay()}T09:30:00Z`) });      // its refund message never came
  assert.equal((await read(id)).amountPaid, 0); assert.equal((await logs(id)).length, 4);
});

test("a refund on a preview only touches preview records", async () => {
  const s = setup({ LIVE: false, PAYSTACK_SECRET_KEY: "sk_test_x" }), demo = "refundrefund2345", body = { invoice: "inv_DemoUnpaidInvoice001", demo };
  const a = await s.call("pay/start", { ...body, option: "deposit", expect: 226125 }); s.succeed(a.reference); await s.call("pay/confirm", { ...body, reference: a.reference });
  s.refund(a.reference, 226125); await s.event("refund.processed", { transaction_reference: a.reference });
  const r = await s.call("pay/confirm", { ...body, reference: a.reference }); assert.equal(r.refunds.length, 1); assert.equal(r.refunds[0].amount, -2250);
  assert.equal((await DB.query("auditLog", [["ref", "==", a.reference]])).length, 0); assert.equal((await DB.query("preview_auditLog", [["ref", "==", a.reference]])).length, 2);
});

// ---------- custom amounts ----------
test("custom amount: limits, fee, and each part recorded", async () => {
  const s = setup(), id = await invoice(), pay = (amount, expect) => s.call("pay/start", { invoice: id, option: "custom", amount, expect });
  for (const bad of [49.99, 0, -5, 4500.01, 100.005, "abc", null, undefined, 1e9]) { const r = await pay(bad, 1); assert.equal(r.status, 400, String(bad)); assert.match(r.error, /GH₵ 50\.00 to GH₵ 4,500\.00/); }
  assert.equal((await pay(1000, 100000)).changed, true);                                  // the fee must have been shown
  const a = await pay(1000, 100500); s.succeed(a.reference); await s.hook(a.reference); await s.hook(a.reference);
  let inv = await read(id); assert.equal(inv.status, "partial"); assert.equal(inv.balance, 3500); assert.equal(inv.payments[0].fee, 5);
  assert.equal((await pay(3500.01, 351751)).status, 400);
  const b = await pay(3460.5, 347780); s.succeed(b.reference); await s.hook(b.reference);   // fee 17.30
  inv = await read(id); assert.equal(inv.balance, 39.5); assert.deepEqual(inv.payments.map(p => p.amount), [1000, 3460.5]);
  assert.equal((await pay(39.5, 3970)).status, 409);                                       // GH₵ 50 or less left: only the full balance
  const c = await s.call("pay/start", { invoice: id, option: "balance", expect: 3970 }); s.succeed(c.reference); await s.hook(c.reference);
  inv = await read(id); assert.equal(inv.status, "paid"); assert.equal(inv.payments.length, 3); await s.settled(); assert.equal(s.clientMails.length, 3);
});
test("a different custom amount can't be started while a Mobile Money prompt is waiting", async () => {
  const s = setup(), id = await invoice(), pay = (amount, expect) => s.call("pay/start", { invoice: id, option: "custom", amount, expect });
  const a = await pay(100, 10050); s.bank.get(a.reference).status = "ongoing"; assert.equal((await pay(200, 20100)).status, 409); assert.equal((await pay(100, 10050)).reference, a.reference);
});

// ---------- emails to clients ----------
const notify = (s, id, collection = "invoices") => { s.env.VERIFY = async () => ({ sub: "jfN9Vmp4dcTP4zIiYhGIydqtj252", email: "profjero947@gmail.com", email_verified: true }); return s.call("events", { collection, id }, { authorization: "Bearer t" }).then(async r => { await s.settled(); return r; }); };
test("receipt email after an online payment: once, right totals, receipt link", async () => {
  const s = setup(), id = await invoice(), a = await s.call("pay/start", { invoice: id, option: "deposit", expect: 226125 }); s.succeed(a.reference); await s.hook(a.reference); await s.settled(); await notify(s, id);
  assert.equal(s.clientMails.length, 1); const m = s.clientMails[0], v = Object.fromEntries(m.rows);
  assert.equal(m.to, "ama@example.com"); assert.match(m.subject, /^Receipt: GH₵ 2,250\.00 for invoice INV-2026-0100/); assert.equal(v["Total charged"], "GH₵ 2,261.25"); assert.equal(v["Left to pay"], "GH₵ 2,250.00");
  assert.equal(m.button.url, `https://profjerohub.pages.dev/invoice/?id=${id}&receipt=${a.reference}`); assert.equal((await DB.get(`payments/${a.reference}`)).sms, "sent");
});
test("a confirmed MoMo payment, a new invoice and a ready quote are emailed once", async () => {
  const s = setup(), id = await invoice(); await notify(s, id); await notify(s, id); assert.equal(s.clientMails.length, 1); assert.match(s.clientMails[0].subject, /^Invoice INV-2026-0100/);
  await DB.set(`invoices/${id}`, { status: "partial", payments: [{ id: "momo-1", amount: 500, date: isoDay(), method: "momo", reference: "TX1" }] }, { merge: true }); await notify(s, id); await notify(s, id);
  assert.equal(s.clientMails.length, 2); assert.equal(Object.fromEntries(s.clientMails[1].rows)["Paid with"], "Mobile Money");
  const o = `O${Date.now()}`; await DB.create("orders", { ref: o, uid: "ama", email: "ama@example.com", name: "Ama", product: "T-shirts", quantity: 20, status: "requested", quoteAmount: null }, o); await notify(s, o, "orders"); assert.equal(s.clientMails.length, 2);
  await DB.set(`orders/${o}`, { status: "quoted", quoteAmount: 900 }, { merge: true }); await notify(s, o, "orders"); await notify(s, o, "orders"); assert.equal(s.clientMails.length, 3); assert.match(s.clientMails[2].subject, /Your quote is ready/);
  const draft = await invoice({ status: "draft" }), old = await invoice({ issueDate: "2020-01-01" }); await notify(s, draft); await notify(s, old); assert.equal(s.clientMails.length, 3);
});
test("refund completed is emailed once, with what was really returned, and never a new 'invoice issued'", async () => {
  const s = setup(), [id, ref] = await paidInvoice(s); s.refund(ref, 452250); await s.event("refund.processed", { transaction_reference: ref }); await s.event("refund.processed", { transaction_reference: ref }); await s.settled(); await notify(s, id);
  assert.deepEqual(s.clientMails.map(m => m.subject.split(":")[0]), ["Receipt", "Refund completed for invoice INV-2026-0100"]); assert.equal(Object.fromEntries(s.clientMails[1].rows).Refunded, "GH₵ 4,522.50"); assert.equal(s.texts.length, 1);
});
test("the client's email switch, missing Gmail keys and previews", async () => {
  const uid = `u${Date.now()}`; await DB.create("users", { notify: { email: false } }, uid);
  let s = setup(), id = await invoice({ uid }); await notify(s, id); assert.equal(s.clientMails.length, 0); assert.equal(s.texts.length, 1);
  s = setup({ GMAIL_APP_PASSWORD: "" }); id = await invoice(); await notify(s, id); assert.equal((await DB.query("emailLog", [["record", "==", `invoices/${id}`]])).length, 0);
  s = setup({ LIVE: false, PAYSTACK_SECRET_KEY: "sk_test_x" }); const demo = "mailmailmail2345", mine = "inv_DemoUnpaidInvoice001", a = await s.call("pay/start", { invoice: mine, option: "custom", amount: 100, expect: 10050, demo }); s.succeed(a.reference); await s.call("pay/confirm", { invoice: mine, reference: a.reference, demo }); await s.settled();
  assert.deepEqual(s.clientMails.map(m => m.to), ["a@example.com"]); assert.match(s.clientMails[0].subject, /^\[TEST\] Receipt/);
});
test("a failed client email is sent again by the daily job, and a refused SMS shows on the payment", async () => {
  const s = setup({ NOW: Date.parse(`${isoDay()}T10:00:00Z`) }), good = s.env.MAIL, f = s.env.FETCH; s.env.MAIL = async () => { throw new Error("Gmail down"); };
  s.env.FETCH = async (u, i) => u.startsWith("https://connect.test") ? new Response('{"message":"Sender ID not assigned"}', { status: 400 }) : f(u, i);
  const [id, ref] = await paidInvoice(s); const p = await DB.get(`payments/${ref}`); assert.equal(p.sms, "failed"); assert.match(p.smsError, /Sender ID not assigned/); assert.equal((await read(id)).status, "paid");
  s.env.MAIL = good; await DB.set("jobs/daily", { last: "" }, { merge: true }); await daily(s.env); assert.equal(s.clientMails.filter(m => m.rows.some(r => r[1] === ref)).length, 1);
});
test("email HTML can't be broken by a client's text", () => {
  const raw = buildMessage({ user: "a@example.com", fromName: "ProfJero Hub", to: "b@example.com", subject: "x", text: "Hello <img src=x>", rows: [["For", "<script>1</script>"]], button: { label: "Open", url: "https://x/?a=1&b=2" }, foot: "bye" });
  const html = Buffer.from(raw.split("text/html")[1].split("\r\n\r\n")[1].split("--pj-")[0].replace(/\s/g, ""), "base64").toString(); assert.ok(!/<script|<img/.test(html)); assert.match(html, /a=1&amp;b=2/); assert.match(Buffer.from(raw.split("text/plain")[1].split("\r\n\r\n")[1].split("--pj-")[0].replace(/\s/g, ""), "base64").toString(), /For: <script>/);
});

test("the message log lists what was sent", async () => {
  const s = setup({ VERIFY: async () => ({ sub: "jfN9Vmp4dcTP4zIiYhGIydqtj252", email: "profjero947@gmail.com", email_verified: true }) }), id = await invoice();
  await DB.create("smsLog", { record: `invoices/${id}`, to: "233240000000", text: "log test", status: "failed", error: "402 x", tries: 1, createdAt: new Date() });
  assert.ok((await s.call("messages", {}, { authorization: "Bearer x" })).messages.some(m => m.record === `invoices/${id}` && m.text === "log test"));
});
