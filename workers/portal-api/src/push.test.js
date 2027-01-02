// Push tests against the Firestore emulator, with pretend push services that decrypt what they are sent.
//   npm run test:push
import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, createDecipheriv, hkdfSync, randomBytes, createPublicKey, verify as check, createHmac } from "node:crypto";
import { handle } from "./index.js";
import cron from "./cron.js";
import { Firestore } from "./firestore.js";
import { goodEndpoint, readKey, encrypt } from "./webpush.js";
import { inQuiet, PUSH_TYPES } from "../../../sites/portfolio/public/admin/js/push-types.js";
import { FINANCE_UID } from "../../../sites/portfolio/public/admin/js/finance-core.js";

const DB = new Firestore({ projectId: "jerohub-1", emulatorHost: process.env.FIRESTORE_EMULATOR_HOST });
const b64 = b => Buffer.from(b).toString("base64url"), OWNER = "profjero947@gmail.com", HUB = "https://profjerohub.pages.dev", ADMIN = "https://profjero.pages.dev";
const vapid = createECDH("prime256v1"); vapid.generateKeys(); const PUSH_KEY = `${b64(vapid.getPublicKey())}.${b64(Buffer.concat([Buffer.alloc(32), vapid.getPrivateKey()]).subarray(-32))}`;
const DAY = "2027-03-10", noon = Date.parse(`${DAY}T12:05:00Z`), clock = t => Date.parse(`${DAY}T${t}:00Z`);

function decrypt(body, d) {   // written separately from webpush.js, straight from RFC 8291
  const b = Buffer.from(body), salt = b.subarray(0, 16), len = b[20], key = b.subarray(21, 21 + len), data = b.subarray(21 + len), shared = d.ecdh.computeSecret(key);
  const ikm = Buffer.from(hkdfSync("sha256", shared, d.auth, Buffer.concat([Buffer.from("WebPush: info\0"), d.ecdh.getPublicKey(), key]), 32));
  const c = createDecipheriv("aes-128-gcm", Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16)), Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12)));
  c.setAuthTag(data.subarray(-16)); const out = Buffer.concat([c.update(data.subarray(0, -16)), c.final()]); assert.equal(out.at(-1), 2); return JSON.parse(out.subarray(0, -1));
}
let n = 0;
const phone = (host = "fcm.googleapis.com") => { const ecdh = createECDH("prime256v1"); ecdh.generateKeys(); const auth = randomBytes(16), endpoint = `https://${host}/send/${Date.now()}-${++n}`; return { ecdh, auth, endpoint, got: [], status: 201, sub: { endpoint, keys: { p256dh: b64(ecdh.getPublicKey()), auth: b64(auth) } } }; };
const PEOPLE = { owner: { sub: FINANCE_UID, email: OWNER }, boss: { sub: "boss", email: "boss@example.com" }, desk: { sub: "desk", email: "desk@example.com" }, ama: { sub: "ama", email: "ama@example.com" }, efua: { sub: "efua", email: "efua@example.com" }, guest: { sub: "anon1" } };

async function setup(extra = {}) {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/jerohub-1/databases/(default)/documents`, { method: "DELETE" });
  await DB.create("admins", { role: "full" }, PEOPLE.boss.email); await DB.create("admins", { role: "custom", perms: { requests: true } }, PEOPLE.desk.email);
  const phones = [];
  const env = { DB, LIVE: true, PUSH_KEY, NOW: noon, FINANCE_START: "2027-01-01", VERIFY: async t => { if (!PEOPLE[t]) throw new Error("no"); return { ...PEOPLE[t], email_verified: true }; },
    PUSH_FETCH: async (url, init) => { const p = phones.find(x => x.endpoint === url); assert.ok(p, url); if (p.status === "down") throw new Error("network"); if (p.status !== 201) return new Response("", { status: p.status });
      const [, t, k] = init.headers.authorization.match(/^vapid t=(.+), k=(.+)$/), [h, c, sig] = t.split("."), pub = Buffer.from(k, "base64url");
      assert.ok(check("sha256", Buffer.from(`${h}.${c}`), { key: createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) }, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")));
      const claims = JSON.parse(Buffer.from(c, "base64url")); assert.equal(claims.aud, new URL(url).origin); assert.match(claims.sub, /^mailto:/); assert.ok(claims.exp - Date.now() / 1000 < 86400);
      p.got.push(decrypt(init.body, p)); return new Response(null, { status: 201 }); }, ...extra };
  const call = async (path, body = {}, as = "", origin = ADMIN) => { const jobs = [], r = await handle(new Request(`${HUB}/api/portal/${path}`, { method: "POST", headers: { Origin: origin, "cf-connecting-ip": `ip${++n}`, ...(as ? { authorization: `Bearer ${as}` } : {}) }, body: JSON.stringify(body) }), env, path, p => jobs.push(p)); await Promise.all(jobs); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  const add = async (as, host, prefs) => { const p = phone(host); phones.push(p); const r = await call("push/on", { sub: p.sub, name: "Test phone" }, as); assert.equal(r.status, 200, JSON.stringify(r)); if (prefs) assert.equal((await call("push/prefs", { types: allOn, quiet: { on: true, from: "22:00", to: "06:00" }, ...prefs }, as)).status, 200); p.got.length = 0; return p; };
  const ping = (collection, id, as) => call("push/ping", { collection, id }, as, HUB), tick = async t => { env.NOW = t; return call("tick"); };
  return { env, call, add, ping, tick, phones };
}
const allOn = Object.fromEntries(PUSH_TYPES.map(t => [t.key, true])), at = ms => new Date(ms);
const booking = (o = {}) => ({ ref: "PJBTEST1", name: "Kofi", email: "k@example.com", service: "Website review", date: "2027-03-12", time: "10:00", status: "pending", createdAt: at(noon - 6e4), uid: null, ...o });

test("quiet hours work across midnight and within a day", () => {
  const q = { on: true, from: "22:00", to: "06:00" };
  for (const [t, y] of [["21:59", false], ["22:00", true], ["23:59", true], ["00:00", true], ["05:59", true], ["06:00", false]]) assert.equal(inQuiet(q, clock(t)), y, t);
  assert.equal(inQuiet({ on: true, from: "13:00", to: "14:00" }, clock("13:30")), true); assert.equal(inQuiet({ ...q, on: false }, clock("23:00")), false); assert.equal(inQuiet({ on: true, from: "08:00", to: "08:00" }, clock("08:00")), false);
});
test("only real push services, and only a complete key", async () => {
  for (const u of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) assert.ok(goodEndpoint(u), u);
  for (const u of ["http://fcm.googleapis.com/x", "https://evil.com/fcm.googleapis.com", "https://fcm.googleapis.com.evil.com/x", "https://fcm.googleapis.com:8080/x", "https://a@fcm.googleapis.com/x", "https://xpush.apple.com/", "", null]) assert.ok(!goodEndpoint(u), u);
  assert.ok(readKey(PUSH_KEY)); for (const k of ["", "abc", PUSH_KEY.slice(0, -5), PUSH_KEY.split(".")[0], `${PUSH_KEY}.x`]) assert.equal(readKey(k), null);
  const p = phone(); assert.deepEqual(decrypt(await encrypt(JSON.stringify({ t: "₵ é 👋" }), p.sub.keys), p), { t: "₵ é 👋" });
});
test("turning on, settings, a test, turning off", async () => {
  const s = await setup(); assert.equal((await s.call("push/state")).status, 401); assert.equal((await s.call("push/state", {}, "ama")).status, 403); assert.equal((await s.call("push/state", {}, "owner", "https://evil.com")).status, 403);
  const st = await s.call("push/state", {}, "owner"); assert.equal(st.key, PUSH_KEY.split(".")[0]); assert.equal(st.types.finance, false); assert.equal(st.types.payments, true); assert.deepEqual(st.devices, []);
  assert.equal((await s.call("push/on", { sub: { endpoint: "https://evil.com/x", keys: phone().sub.keys } }, "owner")).status, 400);
  const p = await s.add("owner"), q = await s.add("owner", "web.push.apple.com"); assert.equal((await s.call("push/test", {}, "owner")).result, "sent"); assert.equal(p.got[0].title, "Notifications are working"); assert.equal(q.got.length, 1);
  const v = await s.call("push/state", { endpoint: p.endpoint }, "owner"); assert.equal(v.devices.length, 2); assert.ok(v.devices.some(d => d.id === v.here)); assert.ok(!JSON.stringify(v).includes("https://fcm"));
  assert.equal((await s.call("push/prefs", { types: allOn, quiet: { on: true, from: "25:00", to: "06:00" } }, "owner")).status, 400);
  assert.equal((await s.call("push/off", { endpoint: p.endpoint }, "owner")).devices.length, 1); await s.call("push/test", {}, "owner"); assert.equal(p.got.length, 1); assert.equal(q.got.length, 2);
});
test("a browser belongs to the last admin who turned it on", async () => {
  const s = await setup(), p = await s.add("owner"); await s.call("push/on", { sub: p.sub, name: "x" }, "boss");
  assert.equal((await s.call("push/state", {}, "owner")).devices.length, 0); assert.equal((await s.call("push/state", {}, "boss")).devices.length, 1);
});
test("each new record is announced once, to those allowed to see it", async () => {
  const s = await setup(), own = await s.add("owner"), boss = await s.add("boss"), desk = await s.add("desk");
  await DB.create("bookings", booking(), "PJBTEST1"); for (let i = 0; i < 3; i++) await s.ping("bookings", "PJBTEST1");
  await Promise.all([1, 2, 3].map(() => s.ping("bookings", "PJBTEST1")));
  for (const p of [own, boss, desk]) { assert.equal(p.got.length, 1); assert.equal(p.got[0].title, "New booking: Kofi"); assert.equal(p.got[0].url, "/admin/#/bookings"); }
  await DB.create("messages", { name: "Yaw", email: "y@example.com", subject: "", message: "Hello there", status: "new", createdAt: at(noon) }, "m1"); await s.ping("messages", "m1");
  await DB.create("messages", { name: "Esi", email: "y@example.com", service: "Waitlist", studio: "Agro Studio", message: "x", status: "new", createdAt: at(noon) }, "m2"); await s.ping("messages", "m2");
  await DB.create("orders", { name: "Abena", product: "Mugs", productId: "mug", quantity: 20, status: "requested", createdAt: at(noon) }, "PJOTEST1"); await s.ping("orders", "PJOTEST1");
  assert.deepEqual(own.got.map(x => x.title), ["New booking: Kofi", "New message from Yaw", "Waitlist: Esi", "New quote request: Abena"]); assert.deepEqual(desk.got.map(x => x.type), ["bookings", "quotes"]);
  await DB.delete(`admins/${PEOPLE.boss.email}`); await DB.create("bookings", booking({ ref: "PJBTEST2" }), "PJBTEST2"); await s.ping("bookings", "PJBTEST2"); assert.equal(boss.got.length, 4); assert.equal(own.got.length, 5);
});
test("old, missing and other people's records say nothing", async () => {
  const s = await setup(), p = await s.add("owner");
  await DB.create("bookings", booking({ createdAt: at(noon - 3 * 864e5) }), "PJBOLD01"); await s.ping("bookings", "PJBOLD01"); assert.equal((await s.ping("bookings", "nothing")).status, 404); assert.equal((await s.ping("users", "ama")).status, 400);
  await DB.create("bookings", booking({ uid: "ama", status: "cancelled" }), "PJBCAN01"); await s.ping("bookings", "PJBCAN01"); await s.ping("bookings", "PJBCAN01", "desk"); assert.equal(p.got.length, 0);
  await s.ping("bookings", "PJBCAN01", "ama"); assert.equal(p.got[0].title, "Kofi cancelled a booking");
  await DB.create("threads", { name: "Ama", lastFrom: "client", lastMessage: "Hi", lastAt: at(noon) }, "ama"); assert.equal((await s.ping("threads", "ama")).status, 404); assert.equal((await s.ping("threads", "ama", "efua")).status, 404); assert.equal((await s.ping("threads", "ama", "boss")).status, 200); assert.equal(p.got.length, 1);   // the team may report its own replies: this was a client's
});
test("chat: one notification that updates, MoMo claims and asking for a person", async () => {
  const s = await setup(), p = await s.add("owner"), say = async (o, t) => { await DB.set("threads/ama", { name: "Ama", lastFrom: "client", lastAt: at(t), ...o }, { merge: true }); await s.ping("threads", "ama", "ama"); };
  await say({ lastMessage: "Hi" }, noon); await say({ lastMessage: "Are you there?" }, noon + 1000); await s.ping("threads", "ama", "ama");
  assert.equal(p.got.length, 2); assert.equal(p.got[0].tag, p.got[1].tag); assert.deepEqual(p.got.map(x => x.quiet), [false, true]); assert.equal(p.got[1].body, "Are you there?");
  await say({ lastFrom: "admin", lastMessage: "Yes" }, noon + 2000); assert.equal(p.got.length, 2);
  await say({ lastMessage: "I've paid GH₵ 500.00 by MoMo for invoice INV-2026-0902. Transaction ID: 0123. Please confirm." }, noon + 3000); assert.equal(p.got[2].type, "momo"); assert.equal(p.got[2].title, "Ama says they paid by MoMo"); assert.match(p.got[2].body, /^GH₵ 500.00 by MoMo for invoice INV-2026-0902/);
  await say({ lastFrom: "admin", handoffRequested: true, handoffRequestedAt: at(noon + 4000) }, noon + 4000); assert.equal(p.got[3].title, "Ama asked for a person");
});
test("quiet hours: the rest waits for one summary, urgent comes through, switched-off types never arrive", async () => {
  const s = await setup(), p = await s.add("owner", undefined, { types: { ...allOn, waitlist: false } }); s.env.NOW = clock("23:00");
  for (const i of [1, 2]) { await DB.create("bookings", booking({ createdAt: at(s.env.NOW) }), `PJBNIGHT${i}`); await s.ping("bookings", `PJBNIGHT${i}`); }
  await DB.create("messages", { name: "Yaw", message: "Hello", status: "new", createdAt: at(s.env.NOW) }, "n1"); await s.ping("messages", "n1");
  await DB.create("messages", { name: "Esi", service: "Waitlist", message: "x", status: "new", createdAt: at(s.env.NOW) }, "n2"); await s.ping("messages", "n2"); assert.equal(p.got.length, 0);
  assert.equal((await s.call("push/state", {}, "owner")).held, 3); await s.tick(clock("23:45")); assert.equal(p.got.length, 0);
  const next = Date.parse("2027-03-11T06:00:00Z"); await Promise.all([s.tick(next), s.tick(next)]); await s.tick(next + 9e5);
  assert.equal(p.got.length, 1); assert.equal(p.got[0].title, "3 things while it was quiet"); assert.equal(p.got[0].body, "2 bookings, 1 contact message");
});
test("dead devices are removed, and a push service that is down is tried again", async () => {
  const s = await setup(), a = await s.add("owner"), b = await s.add("owner"); a.status = 410; b.status = "down";
  await DB.create("bookings", booking(), "PJBTEST1"); await s.ping("bookings", "PJBTEST1"); const v = await s.call("push/state", {}, "owner"); assert.equal(v.devices.length, 1); assert.equal(v.held, 1);
  await s.tick(noon + 9e5); assert.equal((await s.call("push/state", {}, "owner")).held, 1); b.status = 201; await s.tick(noon + 18e5); assert.equal(b.got.length, 1); assert.equal(b.got[0].title, "New booking: Kofi"); assert.equal((await s.call("push/state", {}, "owner")).held, 0);
});
test("the hourly check finds what no page reported, once", async () => {
  const s = await setup(), p = await s.add("owner"); await DB.create("bookings", booking(), "PJBTEST1"); await DB.create("bookings", booking(), "PJBTEST2"); await DB.create("messages", { name: "Yaw", message: "Hello", status: "new", createdAt: at(noon - 5 * 36e5) }, "old");
  await s.ping("bookings", "PJBTEST1"); await s.tick(clock("12:30")); assert.equal(p.got.length, 1); await s.tick(clock("13:00")); assert.equal(p.got.length, 2); await s.tick(clock("14:00")); assert.equal(p.got.length, 2);
});
test("payments, problems, refunds and disputes", async () => {
  const s = await setup({ PAYSTACK_SECRET_KEY: "sk_live_pretend" }), p = await s.add("owner"), desk = await s.add("desk"), bank = {}, refunds = [];
  s.env.FETCH = async url => { const r = d => new Response(JSON.stringify({ status: true, data: d })); return url.includes("/refund?") ? r(refunds) : r(bank[decodeURIComponent(url.split("/").pop())]); };
  const inv = { number: "INV-2026-0902", kind: "invoice", status: "sent", clientName: "Ama", email: "ama@example.com", items: [{ description: "Website", qty: 1, rate: 100 }], payments: [] };
  const hook = async (event, data) => { const raw = JSON.stringify({ event, data }), jobs = [], r = await handle(new Request(`${HUB}/api/portal/pay/webhook`, { method: "POST", headers: { "x-paystack-signature": createHmac("sha512", "sk_live_pretend").update(raw).digest("hex") }, body: raw }), s.env, "pay/webhook", j => jobs.push(j)); while (jobs.length) await jobs.shift(); return r.status; };
  for (const [i, amount] of [["AAAAAAAA", 5025], ["BBBBBBBB", 10]]) { const ref = `HUB-INV-${i}`; await DB.create("invoices", inv, `i${i}`); await DB.create("payments", { ref, invoice: `i${i}`, number: inv.number, clientName: "Ama", email: inv.email, amount: 5000, fee: 25, total: 5025, status: "started", createdAt: at(Date.now()) }, ref); bank[ref] = { id: 7, status: "success", amount, currency: "GHS", reference: ref, domain: "live", channel: "card" }; for (let k = 0; k < 2; k++) assert.equal(await hook("charge.success", { reference: ref }), 200); }
  assert.deepEqual(p.got.map(x => [x.type, x.title]), [["payments", "GH₵ 50.00 received"], ["problem", "Check a payment from Ama"]]); assert.match(p.got[0].body, /GH₵ 50.00 left/); assert.equal(p.got[1].urgent, true);
  s.env.NOW = clock("23:30"); const ref = "HUB-INV-AAAAAAAA", ev = { id: 5, status: "awaiting-merchant-feedback", transaction: { reference: ref }, refund_amount: 5025 }; await hook("charge.dispute.create", ev); await hook("charge.dispute.create", ev);
  assert.equal(p.got.length, 3); assert.equal(p.got[2].title, "Ama disputed a payment"); assert.equal(p.got[2].type, "disputes");
  refunds.push({ id: 9, transaction: 7, amount: 5025, status: "failed", currency: "GHS", domain: "live" }); await hook("refund.failed", { transaction_reference: ref, status: "failed" }); assert.equal(p.got.length, 4); assert.equal(p.got[3].title, "Refund to Ama failed"); assert.equal(desk.got.length, 0);
});
test("Finance reminders: only the owner, only when switched on, once, with no amounts unless asked", async () => {
  const s = await setup(), own = await s.add("owner"), boss = await s.add("boss", undefined, {}), seven = clock("07:00");
  await DB.set(`finance/${FINANCE_UID}`, { costs: [{ id: "c1", name: "Secret hosting", amt: 7000, due: "2027-03-11", every: "year", book: "business" }] }); await s.tick(seven); assert.equal(own.got.length, 0);
  await s.call("push/prefs", { types: allOn, quiet: { on: true, from: "22:00", to: "06:00" } }, "owner"); await s.tick(clock("08:00")); assert.equal(own.got.length, 0);
  await s.tick(seven); await s.tick(clock("07:15")); assert.equal(own.got.length, 1); assert.equal(own.got[0].title, "A bill is due tomorrow"); assert.ok(!/Secret|70/.test(JSON.stringify(own.got[0]))); assert.equal(boss.got.length, 0);
  assert.ok(!JSON.stringify(await DB.query("pushLog", [])).includes("Secret"));
  await s.call("push/prefs", { types: allOn, details: true, quiet: { on: true, from: "22:00", to: "06:00" } }, "owner"); await DB.set(`finance/${FINANCE_UID}`, { costs: [{ id: "c2", name: "Domain", amt: 7000, due: "2027-03-10", every: "year", book: "business" }] }); await s.tick(seven); assert.match(own.got[1].title, /Domain/);
  // A budget: once at 80%, once at 100%, and never an amount.
  const fill = food => DB.set(`finance/${FINANCE_UID}/years/2027`, { m: { "03": { p: { cat: { food } } } } }); await DB.set(`finance/${FINANCE_UID}`, { budgets: { personal: { food: [{ from: "2027-01", amt: 10000 }] } } });
  await fill(7999); await s.tick(seven); assert.equal(own.got.length, 2); await fill(8000); await s.tick(seven); await s.tick(seven); assert.equal(own.got.length, 3); assert.equal(own.got[2].title, "Food is at 80% of its March budget"); assert.ok(!/GH₵|80\.00/.test(JSON.stringify(own.got[2])));
  await s.call("push/prefs", { types: allOn, quiet: { on: true, from: "22:00", to: "06:00" } }, "owner"); await fill(10001); await s.tick(seven); await s.tick(seven); assert.equal(own.got.length, 4); assert.equal(own.got[3].title, "A budget is used up"); assert.ok(!/Food/.test(JSON.stringify(own.got[3])));
});
test("preview: only made-up things, kept apart from the real ones", async () => {
  const s = await setup({ LIVE: false }), P = "https://x.profjero.pages.dev", demo = "abcdefghijkmnpqr", p = phone(); s.phones.push(p);
  assert.equal((await s.call("push/on", { sub: p.sub, demo }, "", P)).status, 200); assert.equal((await s.call("push/test", { demo, type: "payments" }, "", P)).result, "sent"); assert.equal((await DB.query("pushAdmins", [])).length, 0); assert.equal((await DB.query("preview_pushAdmins", [])).length, 1);
  await DB.create("bookings", booking(), "PJBTEST1"); assert.equal((await s.call("push/ping", { collection: "bookings", id: "PJBTEST1" }, "", P)).status, 404); assert.equal(p.got.length, 1);
  s.env.LIVE = true; assert.equal((await s.call("push/state", { demo })).status, 401);
});
test("without the key everything else carries on", async () => {
  const s = await setup({ PUSH_KEY: "" }); await DB.create("bookings", booking(), "PJBTEST1"); assert.equal((await s.ping("bookings", "PJBTEST1")).status, 200); assert.equal((await s.call("push/state", {}, "owner")).key, ""); assert.equal((await s.tick(noon)).did, "off");
});
test("the timer keeps the morning job at 9 to 12", async () => {
  const real = globalThis.fetch, seen = []; globalThis.fetch = async u => { seen.push(u.split("/").pop()); return new Response("{}"); };
  try { for (const t of ["08:45", "09:00", "09:15", "12:00", "13:00"]) { seen.length = 0; await cron.scheduled({ scheduledTime: clock(t) }); assert.deepEqual(seen, ["09:00", "12:00"].includes(t) ? ["daily", "tick"] : ["tick"], t); } } finally { globalThis.fetch = real; }
});

// ---------- clients ----------
const invoice = (o = {}) => ({ number: "INV-2027-0001", kind: "invoice", status: "sent", uid: "ama", email: "ama@example.com", clientName: "Ama", clientPhone: "0240000000", issueDate: DAY, dueDate: "2027-03-20", items: [{ description: "Site", qty: 1, rate: 1000 }], payments: [], ...o });
async function clients(extra = {}) {
  const texts = [], s = await setup({ CONNECT_API_KEY: "k", FETCH: async (u, i) => { texts.push(JSON.parse(i.body).message); return new Response("{}", { status: 200 }); }, ...extra });
  const join = async (as, host, skipSms) => { const p = phone(host); s.phones.push(p); const r = await s.call("push/client/on", { sub: p.sub, name: "Phone" }, as, HUB); assert.equal(r.status, 200, JSON.stringify(r)); if (skipSms) await s.call("push/client/prefs", { skipSms }, as, HUB); return p; };
  return { ...s, texts, join, event: (collection, id, as = "owner") => s.call("events", { collection, id }, as) };
}
test("client: turning on, test, off; needs a real account; a shared browser belongs to the last client", async () => {
  const s = await clients(); for (const who of ["", "guest"]) assert.equal((await s.call("push/client/state", {}, who, HUB)).status, 401);
  const st = await s.call("push/client/state", {}, "ama", HUB); assert.equal(st.skipSms, false); assert.deepEqual(st.devices, []); assert.equal((await s.call("push/client/test", {}, "ama", HUB)).status, 400);
  assert.equal((await s.call("push/client/on", { sub: { endpoint: "https://evil.com/x", keys: phone().sub.keys } }, "ama", HUB)).status, 400);
  const p = await s.join("ama"); assert.equal((await s.call("push/client/test", {}, "ama", HUB)).result, "sent"); assert.equal(p.got[0].url, "/portal/#/profile");
  const v = await s.call("push/client/on", { sub: p.sub, name: "x" }, "efua", HUB); assert.equal(v.devices.length, 1); assert.ok(!JSON.stringify(v).includes("https://"));
  assert.equal((await s.call("push/client/state", {}, "ama", HUB)).devices.length, 0); assert.equal((await s.call("push/client/off", { endpoint: p.endpoint }, "efua", HUB)).devices.length, 0);
});
test("client: an invoice is pushed and texted once; with 'skip' the SMS is replaced and logged", async () => {
  const s = await clients(), p = await s.join("ama"), q = await s.join("efua", "web.push.apple.com", true);
  await DB.create("invoices", invoice(), "one"); await Promise.all([1, 2, 3].map(() => s.event("invoices", "one"))); await s.event("invoices", "one");
  assert.equal(p.got.length, 1); assert.deepEqual([p.got[0].title, p.got[0].url], ["Invoice INV-2027-0001 is ready", "/portal/#/invoices"]); assert.match(p.got[0].body, /1,000\.00 · due Sat 20 Mar/); assert.equal(s.texts.length, 1); assert.equal(q.got.length, 0);
  await DB.create("invoices", invoice({ uid: "efua", email: "efua@example.com" }), "two"); await s.event("invoices", "two"); await s.event("invoices", "two");
  assert.equal(q.got.length, 1); assert.equal(s.texts.length, 1); assert.equal((await DB.query("smsLog", [["record", "==", "invoices/two"]]))[0].status, "skipped");
});
test("client: a push that isn't accepted never replaces the SMS", async () => {
  const s = await clients(), p = await s.join("ama", undefined, true); p.status = "down"; await DB.create("invoices", invoice(), "one"); await s.event("invoices", "one"); assert.equal(s.texts.length, 1);
  p.status = 410; await DB.create("invoices", invoice({ number: "INV-2027-0002" }), "two"); await s.event("invoices", "two"); assert.equal(s.texts.length, 2);
  assert.equal((await s.call("push/client/state", {}, "ama", HUB)).devices.length, 0); await DB.create("invoices", invoice({ number: "INV-2027-0003" }), "three"); await s.event("invoices", "three"); assert.equal(s.texts.length, 3);
});
test("client: milestone, payment, a guest invoice by verified email; bookings stay SMS only", async () => {
  const s = await clients(), p = await s.join("ama", undefined, true);
  await DB.create("clientProjects", { uid: "ama", email: "ama@example.com", title: "Bakery site", phone: "0240000000", status: "active", stages: [{ name: "Design", review: true }] }, "p1"); await s.event("clientProjects", "p1"); assert.deepEqual([p.got[0].title, p.got[0].body], ["Ready for your approval", "Design · Bakery site"]);
  await DB.create("invoices", invoice({ uid: null, status: "partial", payments: [{ id: "m1", amount: 400, date: DAY, method: "momo" }] }), "g"); await s.event("invoices", "g"); assert.match(p.got[1].title, /Payment received: GH₵ 400\.00/); assert.match(p.got[1].body, /600\.00 left/); assert.equal(s.texts.length, 0);
  await DB.create("bookings", booking({ uid: "ama", phone: "0240000000", status: "confirmed" }), "b"); await s.event("bookings", "b"); assert.equal(p.got.length, 2); assert.equal(s.texts.length, 1);
});
test("client: chat replies, only from the team, only unread, once, and found by the hourly check", async () => {
  const s = await clients(), p = await s.join("ama"), t = { uid: "ama", name: "Ama", lastMessage: "It's ready", lastFrom: "admin", lastAt: at(noon - 6e4), unreadClient: 1 };
  await DB.create("threads", t, "ama"); assert.equal((await s.ping("threads", "ama", "efua")).status, 404); assert.equal((await s.ping("threads", "ama")).status, 404); assert.equal(p.got.length, 0);
  await s.ping("threads", "ama", "boss"); await s.ping("threads", "ama", "boss"); assert.equal(p.got.length, 1); assert.deepEqual([p.got[0].body, p.got[0].url, p.got[0].quiet], ["It's ready", "/portal/#/messages", false]);
  await DB.set("threads/ama", { lastMessage: "And the invoice", lastAt: at(noon - 3e4) }, { merge: true }); await s.tick(noon + 36e5 - 5 * 6e4 + 1); await s.tick(noon + 36e5); assert.equal(p.got.length, 2);
  for (const o of [{ lastFrom: "ai" }, { lastFrom: "admin", unreadClient: 0 }]) { await DB.set("threads/ama", { ...o, lastAt: at(noon) }, { merge: true }); await s.ping("threads", "ama", "boss"); } assert.equal(p.got.length, 2);
});
test("client: a preview only reaches the test account's own devices", async () => {
  const s = await clients({ LIVE: false }), demo = "abcdefghijkmnpqr", p = phone(); s.phones.push(p); const o = "https://x.profjerohub.pages.dev";
  assert.equal((await s.call("push/client/on", { demo, sub: p.sub, name: "x" }, "", o)).status, 200); for (const type of ["invoice", "paid", "review", "chat"]) assert.equal((await s.call("push/client/test", { demo, type }, "", o)).result, "sent"); assert.equal(p.got.length, 4);
  assert.equal(await DB.get(`pushClients/demo_${demo}`), null); s.env.LIVE = true; assert.equal((await s.call("push/client/state", { demo }, "", HUB)).status, 401);
});
