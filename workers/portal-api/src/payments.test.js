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
let n = 0;
const newId = () => "inv_" + `T${Date.now()}${++n}`.padEnd(20, "x").slice(0, 20);

function setup(extra = {}) {
  const bank = new Map(), mails = [], texts = [], jobs = [];
  const env = { DB, LIVE: true, PAYSTACK_SECRET_KEY: KEY, CONNECT_API_KEY: "k", CONNECT_URL: "https://connect.test", GMAIL_USER: "a@example.com", GMAIL_APP_PASSWORD: "x", MAIL: async m => { mails.push(m); },
    FETCH: async (url, init = {}) => {
      const reply = (s, d) => new Response(JSON.stringify(d), { status: s });
      if (url.startsWith("https://connect.test")) { texts.push(JSON.parse(init.body)); return reply(201, {}); }
      assert.equal(init.headers.authorization, `Bearer ${env.PAYSTACK_SECRET_KEY}`);
      if (url.endsWith("/transaction/initialize")) { const b = JSON.parse(init.body); bank.set(b.reference, { ...b, status: "abandoned", domain: env.LIVE ? "live" : "test" }); return reply(200, { status: true, data: { authorization_url: `https://checkout.paystack.com/${b.reference}` } }); }
      const t = bank.get(decodeURIComponent(url.split("/").pop()));
      return t ? reply(200, { status: true, data: { ...t, paid_at: new Date().toISOString(), channel: "mobile_money" } }) : reply(400, { status: false, message: "Transaction reference not found." });
    }, ...extra };
  const call = async (path, body, headers = {}) => { const r = await handle(new Request(`${ORIGIN}/api/portal/${path}`, { method: "POST", headers: { Origin: ORIGIN, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), env, path, p => jobs.push(p)); return { status: r.status, ...(await r.json()) }; };
  const hook = (ref, key = KEY) => { const raw = JSON.stringify({ event: "charge.success", data: { reference: ref } }); return call("pay/webhook", raw, { Origin: "", "x-paystack-signature": createHmac("sha512", key).update(raw).digest("hex") }); };
  return { bank, mails, texts, env, call, hook, settled: async () => { while (jobs.length) await jobs.shift(); }, succeed: (ref, o) => Object.assign(bank.get(ref), { status: "success" }, o) };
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
