// What HQ collects and shows: totals only, each person only their part, and never a false zero.   npm run test:hq
import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { handle } from "./index.js";
import { Firestore } from "./firestore.js";
import { OWNER, OWNER_UID } from "./access.js";
import cron from "./cron.js";
import { totals, attention, morning } from "../../../sites/portfolio/public/admin/js/hq/figures.js";

const DB = new Firestore({ projectId: "jerohub-1", emulatorHost: process.env.FIRESTORE_EMULATOR_HOST }), HOST = process.env.FIRESTORE_EMULATOR_HOST, NOW = Date.parse("2027-02-10T06:16:00Z"), HUB = "https://profjerohub.pages.dev", ADMIN = "https://profjero.pages.dev", KEY = "k".repeat(48);
const v = createECDH("prime256v1"); v.generateKeys(); const PUSH_KEY = `${v.getPublicKey("base64url")}.${Buffer.concat([Buffer.alloc(32), v.getPrivateKey()]).subarray(-32).toString("base64url")}`, code = { firebase: { sign_in_second_factor: "totp" } };
const m = (sales, profit, orders) => ({ sales, profit, orders }), per = n => ({ data: m(n, n / 10, 5), checkers: m(20, 4, 1), sms: m(0, null, 0), total: m(n + 20, n / 10 + 4, 6), paystackFees: 1.2 });
const SALES = { at: "2027-02-10T06:15:30.000Z", currency: "GHS", today: per(10), yesterday: per(100), thisMonth: per(900), lastMonth: per(2000), incomplete: false, cached: false, stale: false };
const STATUS = { at: "2027-02-10T06:15:31.000Z", wallets: [{ name: "EliteDataGH", balance: 38.2, unit: "GHS", low: true, checkedAt: "2027-02-10T06:10:00.000Z" }], smsUnits: { withArkesel: 1840, heldByCustomers: 960 }, openRefunds: { data: 0, checkers: 1, owedByProviders: 2 }, heldOrders: { data: 2, checkers: 0 }, alerts: [{ level: "error", title: "2 paid data orders on hold" }, { level: "warning", title: "EliteDataGH wallet is low" }, { level: "info", title: "4 new customers this week" }], alertsAt: "2027-02-10T06:10:00.000Z" };
const EDU = { classes: 4, activeStudents: 63, coTeachers: 2, liveClasses: 3, lessonsCompleted: 148, quizzesTaken: 57 };
const device = () => { const d = createECDH("prime256v1"); d.generateKeys(); return { endpoint: "https://fcm.googleapis.com/x", p256dh: d.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url"), name: "P" }; };
async function setup(extra = {}) {
  await fetch(`http://${HOST}/emulator/v1/projects/jerohub-1/databases/(default)/documents`, { method: "DELETE" });
  const s = { pushes: 0, n: 0, reads: 0, asked: [], sales: SALES, status: STATUS, edu: EDU }, store = new Proxy(DB, { get: (t, k) => typeof t[k] === "function" ? async (...a) => { s.n++; const r = await t[k](...a); s.reads += k === "query" ? Math.max(1, r.length) : k === "getAll" ? a[0].length : k === "get" ? 1 : 0; return r; } : t[k] });
  s.who = (o = {}) => ({ sub: OWNER_UID, email: OWNER, email_verified: true, auth_time: s.env.NOW / 1000 - 60, ...o }); s.staff = (id, o = {}) => ({ sub: id, email: `${id}@example.com`, email_verified: true, auth_time: s.env.NOW / 1000 - 60, ...code, ...o });
  s.env = { DB: store, LIVE: true, NOW, PUSH_KEY, HQ_SUMMARY_KEY: KEY, EDUPRO_HQ_KEY: KEY, FINANCE_START: "2027-01-01", VERIFY: async t => { if (!t || t === "bad") throw new Error("no"); return s.as; }, PUSH_FETCH: async () => { s.pushes++; return new Response(null, { status: 201 }); },
    FETCH: async (url, init) => { s.n++; s.asked.push([url, init.headers.authorization || `Bearer ${JSON.parse(init.body).p_key}`]); const r = /supabase/.test(url) ? s.edu : /part=sales/.test(url) ? s.sales : s.status; return r instanceof Error ? Promise.reject(r) : typeof r === "number" ? new Response("no", { status: r }) : Response.json(r); }, ...extra };
  s.call = async (path, body = {}, as = s.who(), { origin = ADMIN, token = "t" } = {}) => { s.as = as; const jobs = [], r = await handle(new Request(`${HUB}/api/portal/${path}`, { method: "POST", headers: { Origin: origin, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }), s.env, path, p => jobs.push(p)); await Promise.all(jobs); return { status: r.status, ...await r.json() }; };
  const add = (c, id, d) => DB.create(c, d, id), day = d => new Date(`${d}T10:00:00Z`);
  await add("invoices", "i1", { kind: "invoice", status: "paid", total: 500, amountPaid: 500, clientName: "Ama Secret", clientEmail: "ama@example.com", clientPhone: "0241234567", payments: [{ date: "2027-02-09", amount: 500 }] });
  await add("invoices", "i2", { kind: "invoice", status: "partial", total: 1000, amountPaid: 300, dueDate: "2027-02-04", payments: [{ date: "2027-01-20", amount: 300 }] }); await add("invoices", "i3", { kind: "invoice", status: "sent", total: 250, amountPaid: 0, dueDate: "2027-02-20" });
  await add("invoices", "t1", { kind: "invoice", status: "sent", total: 9999, amountPaid: 0, test: true }); await add("invoices", "q1", { kind: "quote", status: "sent", total: 7777 });
  await add("bookings", "b1", { status: "pending", name: "Ama Secret", email: "ama@example.com", createdAt: day("2027-02-08") }); await add("bookings", "b2", { status: "confirmed", createdAt: day("2027-01-02") }); await add("orders", "o1", { status: "requested", createdAt: day("2027-02-09") });
  await add("messages", "m1", { service: "Waitlist", createdAt: day("2027-02-09") }); await add("messages", "m2", { service: "Website", createdAt: day("2027-02-09") }); await add("clientProjects", "p1", { status: "active", stages: [{ name: "Design", review: true, done: false }, { name: "Build", done: false }] });
  for (const [id, x] of Object.entries({ u1: {}, u2: {}, u3: {}, tester: { test: true } })) { await add("users", id, { name: "Kofi Secret", email: `${id}@example.com`, phone: "0201112223", createdAt: day("2027-02-03"), ...x }); await add("leads", id, { name: "Kofi Secret", email: `${id}@example.com`, createdAt: day("2027-02-03") }); }
  await add("private", "testAccounts", { emails: ["tester@example.com"] }); await add("clientFlags", "u2", { student: true }); await add("clientFlags", "u3", { student: false, followUps: ["2027-02-07"] });
  await add("finance", OWNER_UID, { bal: { business: 155500, savings: 20000, tithe: 1100 }, pre: { ordermart: 42000 }, costs: [{ name: "Secret bill", book: "business", amt: 7000, due: "2027-02-12" }, { name: "Later", book: "business", amt: 500, due: "2027-05-01" }, { name: "Rent", book: "personal", amt: 30000, due: "2027-02-11" }], debt: { pout: 9000, pin: 0 } });
  for (const id of ["kojo", "full", "helper", "coteacher", "viewer"]) await add("admins", `${id}@example.com`, { name: id, role: id === "full" ? "full" : "custom", ...(id === "full" ? {} : { perms: { leads: id === "helper", visits: id === "viewer", coteachers: id === "coteacher", invoices: id === "kojo" } }) });
  return s;
}
const give = (s, o = {}) => s.call("hq/grant", { email: "kojo@example.com", businesses: ["hub"], level: "view", ...o });

test("one collection: right totals, tests and quotes left out, within the limits", async () => {
  const s = await setup(), r = await s.call("collect", {}, null, { origin: "", token: "" }); assert.deepEqual([r.status, r.ok], [200, true]); assert.ok(s.n <= 35, `${s.n} requests`); console.log(`# a collection: ${s.n} requests, ${s.reads} reads with this small sample`);
  const h = (await DB.get("hqData/latest")).hub; assert.deepEqual(h.money, { today: 0, yesterday: 500, month: 500, last: 300 }); assert.deepEqual(h.unpaid, { value: 950, count: 2 }); assert.deepEqual(h.overdue, { value: 700, count: 1, days: 6 });
  assert.deepEqual(h.week, { bookings: 1, quotes: 1, chats: 0, messages: 1, waitlist: 1 }); assert.deepEqual(h.todo, { bookings: 1, quotes: 1 }); assert.deepEqual(h.projects, { active: 1, approvals: 1 }); assert.deepEqual(h.leads, { joined: 2, waiting: 1, followed: 1 });
  const day = await DB.get("hqData/day_2027-02-09"); assert.deepEqual([day.hub, day.connect], [500, 120]);
  assert.equal((await s.call("collect", {}, null, { origin: "", token: "" })).ok, false, "once per half-day"); s.env.NOW = Date.parse("2027-02-10T12:16:00Z"); assert.equal((await s.call("collect")).ok, false, "only in its hours"); s.env.NOW = NOW; s.env.LIVE = false; assert.equal((await s.call("collect")).ok, false, "never on a preview");
});
test("the keys go only to Connect and EduPro, never in an address, and never to a browser", async () => {
  const s = await setup(); await s.call("collect"); assert.equal(s.asked.length, 3); for (const [u, a] of s.asked) { assert.match(u, /^https:\/\/(profjero-sms-api-prod\.amoakob947\.workers\.dev\/hq\/summary\?part=(sales|status)|nhfrjayhywzsfhacftdj\.supabase\.co\/rest\/v1\/rpc\/hq_counts)$/); assert.equal(a, `Bearer ${KEY}`); }
  assert.ok(!JSON.stringify([await s.call("hq/summary"), await DB.get("hqData/latest")]).includes(KEY));
});
test("nothing personal is kept or shown, whatever a platform sends", async () => {
  const s = await setup(); s.sales = { ...SALES, customers: [{ name: "Ama Secret", phone: "0241234567" }] }; s.status = { ...STATUS, pins: ["1234"], wallets: [{ ...STATUS.wallets[0], owner: "Ama Secret" }] }; s.edu = { ...EDU, students: ["Kofi Secret"], scores: [99], school: "Secret SHS" };
  await s.call("collect"); const all = JSON.stringify([await DB.get("hqData/latest"), await s.call("hq/summary")]); for (const bad of ["Secret", "@example.com", "024", "020111", "1234567", "pins", "scores", "students\"", "Rent"]) assert.ok(!all.includes(bad), bad);
  assert.deepEqual(Object.keys((await DB.get("hqData/latest")).edupro).sort(), ["at", ...Object.keys(EDU)].sort());
  s.env.NOW += 12 * 36e5; s.status = { ...STATUS, alerts: [{ level: "error", title: "Call 024 123 4567" }] }; s.edu = { ...EDU, classes: "4 (Form 1A)" }; await s.call("collect"); const d = await DB.get("hqData/latest"); assert.ok(d.connect.why.status && !d.connect.why.sales && d.connect.alerts[0].title === "2 paid data orders on hold" && d.edupro.old, "a reply like that is refused, the last figures stay"); assert.ok(!JSON.stringify(d).includes("4567"));
});
test("a platform that fails keeps its last figures, marked old, and never shows a false zero", async () => {
  const s = await setup(); s.sales = s.status = 401; s.edu = new Error("down"); await s.call("collect"); let d = await s.call("hq/summary"); assert.deepEqual([d.connect.off, d.connect.failed, d.totals.month.value, d.totals.month.missing], [true, true, 500, ["connect"]]);
  s.env.NOW += 12 * 36e5; s.sales = SALES; s.status = STATUS; s.edu = EDU; await s.call("collect"); d = await s.call("hq/summary"); assert.equal(d.totals.month.value, 1420); assert.equal(d.edupro.activeStudents, 63);
  s.env.NOW += 12 * 36e5; s.sales = s.status = 503; await s.call("collect"); d = await s.call("hq/summary"); assert.ok(d.connect.old); assert.equal(d.connect.money.yesterday, null, "yesterday has moved on"); assert.equal(d.totals.month.value, 1420); assert.ok(d.attention.some(a => a.id === "connect-old"));
  s.env.NOW = Date.parse("2027-03-01T06:16:00Z"); await s.call("collect"); d = await s.call("hq/summary"); assert.deepEqual([d.connect.money.month, d.totals.month.missing], [null, ["connect"]], "a new month doesn't show the old month's sales");
});
test("one half of Connect can fail: the other still shows, with the reason", async () => {
  const s = await setup(), fail = (code, error) => Object.assign(new Response(JSON.stringify({ error }), { status: code })), real = s.env.FETCH; let bad = "";
  s.env.FETCH = async (u, i) => bad && u.includes(`part=${bad}`) ? fail(503, "try_later") : real(u, i);
  bad = "sales"; await s.call("collect"); let d = await s.call("hq/summary"); assert.deepEqual([d.connect.off, d.connect.why, d.connect.money, d.connect.wallets.length, d.totals.month.missing], [undefined, { sales: "try_later" }, undefined, 1, ["connect"]]); assert.ok(d.attention.some(a => /saving database reads/.test(a.note)));
  bad = ""; s.env.NOW += 12 * 36e5; await s.call("collect"); d = await s.call("hq/summary"); assert.deepEqual([d.connect.why, d.totals.month.value], [undefined, 1420]);
  bad = "status"; s.env.NOW += 12 * 36e5; await s.call("collect"); d = await s.call("hq/summary"); assert.deepEqual([d.connect.why, d.connect.old, d.totals.month.value, d.connect.wallets.length], [{ status: "try_later" }, undefined, 1420, 1]);
  s.env.FETCH = async u => /supabase/.test(u) ? Response.json(EDU) : fail(503, "Ama Secret 0241234567"); s.env.NOW += 12 * 36e5; await s.call("collect"); assert.ok(!/Secret|0241/.test(JSON.stringify(await DB.get("hqData/latest"))), "only known words are kept");
  const n = await setup(); n.sales = n.status = 401; await n.call("collect"); d = await n.call("hq/summary"); assert.deepEqual([d.connect.failed, d.connect.why.sales], [true, "key"]); assert.ok(d.attention.some(a => /isn't the same on both sides/.test(a.note)));
});
test("SMS units Connect can't count stay unknown, never 0", async () => {
  for (const [given, want] of [[null, null], [undefined, null], [0, 0], [960, 960]]) { const s = await setup(); s.status = { ...STATUS, smsUnits: { withArkesel: 1840, heldByCustomers: given } }; await s.call("collect"); const d = await s.call("hq/summary"); assert.deepEqual([d.connect.sms, d.connect.why, d.connect.wallets.length], [{ left: 1840, held: want }, undefined, 1]); }
});
test("when Connect's alerts aren't available, refunds are unknown and HQ says so", async () => {
  const s = await setup(); s.status = { ...STATUS, openRefunds: { data: null, checkers: null, owedByProviders: 2 }, alerts: [], alertsAvailable: false, alertsAt: null }; await s.call("collect"); let d = await s.call("hq/summary");
  assert.deepEqual([d.connect.refunds, d.connect.alertsOff, d.connect.alerts, d.connect.why], [{ data: null, checkers: null, owed: 2 }, true, [], undefined]);
  const { morning } = await import("../../../sites/portfolio/public/admin/js/hq/figures.js"); assert.ok(!/Nothing needs attention/.test(JSON.stringify(morning({ ...await DB.get("hqData/latest"), hub: { off: true } }, { businesses: ["connect"] }, { handled: {}, details: false }))));
  s.env.NOW += 12 * 36e5; s.status = { ...STATUS, openRefunds: { data: 0, checkers: 1, owedByProviders: 0 }, alertsAvailable: true }; await s.call("collect"); d = await s.call("hq/summary"); assert.deepEqual([d.connect.refunds, d.connect.alertsOff], [{ data: 0, checkers: 1, owed: 0 }, false]);
});
test("not connected yet: no key means no call", async () => { const s = await setup({ HQ_SUMMARY_KEY: "", EDUPRO_HQ_KEY: "" }); await s.call("collect"); assert.equal(s.asked.length, 0); const d = await s.call("hq/summary"); assert.deepEqual([d.connect, d.edupro], [{ off: true }, { off: true }]); });
test("other admins, helpers, co-teachers, viewers and strangers are refused the figures", async () => {
  const s = await setup(); await s.call("collect"); await give(s);
  for (const as of [...["full", "helper", "coteacher", "viewer", "stranger"].map(i => s.staff(i)), s.who({ sub: "other-uid" }), s.staff("kojo", { firebase: {} })]) for (const p of ["summary", "refresh", "handled"]) { const r = await s.call(`hq/${p}`, {}, as); assert.deepEqual([r.status, r.hub, r.totals], [403, undefined, undefined], `${as.email} ${p}`); }
  assert.equal((await s.call("hq/summary", {}, s.who(), { token: "" })).status, 401); assert.equal((await s.call("hq/summary", {}, s.who(), { origin: "https://evil.com" })).status, 403); const old = await s.call("hq/summary", {}, s.who({ auth_time: NOW / 1000 - 1801 })); assert.deepEqual([old.status, old.again, old.hub], [403, true, undefined]);
});
test("someone given access sees only what was ticked, and loses it at once", async () => {
  const s = await setup(); await s.call("collect"); await give(s); const see = () => s.call("hq/summary", {}, s.staff("kojo")); let d = await see();
  assert.ok(d.hub); assert.deepEqual([d.connect, d.edupro, d.business, d.personal, d.access.grant], [undefined, undefined, undefined, undefined, undefined]); assert.equal(d.totals.month.value, 500, "no Connect money in the total"); assert.ok(d.attention.every(a => a.biz === "hub")); assert.ok(!JSON.stringify(d).includes("1420"));
  assert.equal((await DB.query("hqLog", [])).length, 1, "the visit is written down by the server"); await see(); assert.equal((await DB.query("hqLog", [])).length, 1);
  await give(s, { businesses: ["connect"], business: true }); d = await see(); assert.ok(d.connect && !d.hub); assert.deepEqual(d.business, { cash: 155500, prepaid: 42000, bills: { count: 1, amt: 7000 } }); assert.equal(d.personal, undefined, "personal money only when it is ticked itself");
  await give(s, { personal: true }); d = await see(); assert.equal(d.business, undefined); assert.equal(d.personal.pots.length, 4); assert.deepEqual([d.personal.owed, d.personal.bills], [9000, { count: 1, amt: 30000 }]); assert.ok(!/Rent|Secret/.test(JSON.stringify(d)), "no names of bills or people");
  await s.call("hq/revoke", { email: "kojo@example.com" }); assert.equal((await see()).status, 403); await give(s, { until: "2027-02-10" }); assert.equal((await see()).status, 200); s.env.NOW = Date.parse("2027-02-11T00:01:00Z"); assert.equal((await see()).status, 403);
});
test("view only can't refresh or mark as handled; refreshing waits 10 minutes", async () => {
  const s = await setup(); await s.call("collect"); await give(s); for (const p of ["refresh", "handled"]) assert.equal((await s.call(`hq/${p}`, {}, s.staff("kojo"))).status, 403);
  const r = await s.call("hq/refresh"); assert.equal(r.status, 429); assert.match(r.error, /Try again in 10 minutes/); s.env.NOW += 11 * 6e4; s.asked.length = 0; assert.equal((await s.call("hq/refresh")).status, 200); assert.equal(s.asked.length, 3);
});
test("handled hides one item until it changes, and only from your own businesses", async () => {
  const s = await setup(); await s.call("collect"); await give(s, { level: "manage" }); const ids = d => d.attention.map(a => a.id); let d = await s.call("hq/summary"); assert.deepEqual(ids(d).slice(0, 2), ["connect-paid-data-orders-on-hold", "hub-overdue"], "serious ones first"); assert.ok(d.attention.some(a => a.title === "EliteDataGH wallet is low: GH₵ 38.20")); assert.ok(!d.attention.some(a => /new customers/.test(a.title)));
  await s.call("hq/handled", { id: "connect-paid-data-orders-on-hold" }, s.staff("kojo")); assert.ok(ids(await s.call("hq/summary")).includes("connect-paid-data-orders-on-hold"), "not their business");
  d = await s.call("hq/handled", { id: "connect-paid-data-orders-on-hold" }); assert.ok(!ids(d).includes("connect-paid-data-orders-on-hold")); s.env.NOW += 12 * 36e5; s.status = { ...STATUS, alerts: [{ level: "error", title: "3 paid data orders on hold" }] }; await s.call("collect"); assert.ok(ids(await s.call("hq/summary")).includes("connect-paid-data-orders-on-hold"), "back when it changes");
});
test("one visit costs few reads", async () => { const s = await setup(); await s.call("collect"); s.reads = 0; await s.call("hq/summary"); console.log(`# the owner's visit: ${s.reads} reads`); assert.ok(s.reads <= 5); });
test("the morning push: off until switched on, once, and no amount on the lock screen", async () => {
  const s = await setup(); await DB.create("pushAdmins", { email: OWNER, owner: true, devices: { a: device() } }, OWNER_UID); await s.call("collect"); assert.equal(s.pushes, 0, "off by default");
  const s2 = await setup(); await DB.create("pushAdmins", { email: OWNER, owner: true, types: { hq: true }, devices: { a: device() } }, OWNER_UID); await DB.create("pushAdmins", { email: "full@example.com", types: { hq: true }, devices: { a: device() } }, "full"); await DB.create("pushAdmins", { email: "kojo@example.com", types: { hq: true }, devices: { a: device() } }, "kojo");
  await give(s2, { alerts: true }); s2.pushes = 0; await s2.call("collect"); assert.equal(s2.pushes, 1, "only the owner: kojo hasn't opened HQ yet, full was never given it"); await s2.call("collect"); assert.equal(s2.pushes, 1);
  await s2.call("hq/summary", {}, s2.staff("kojo")); s2.pushes = 0; s2.env.NOW += 864e5; await s2.call("collect"); assert.equal(s2.pushes, 2); s2.env.NOW += 12 * 36e5; await s2.call("collect"); assert.equal(s2.pushes, 2, "mornings only"); await s2.call("hq/revoke", { email: "kojo@example.com" }); s2.pushes = 0; s2.env.NOW += 12 * 36e5; await s2.call("collect"); assert.equal(s2.pushes, 1);
  const snap = await DB.get("hqData/latest"), all = { businesses: ["connect", "hub"] }, a = morning(snap, all), b = morning(snap, all, { details: true }); assert.equal(a.title, "Your HQ summary is ready"); assert.ok(!/GH₵/.test(a.title + a.body)); assert.match(b.title, /^Yesterday: GH₵ [\d,.]+ across your businesses$/); assert.match(a.body, /^\d+ items? needs? attention\.$/);
  assert.match(morning({ hub: snap.hub, connect: { off: true } }, all, { details: true }).body, /Connect couldn't be updated\.$/); assert.ok(!/GH₵/.test(JSON.stringify(morning(snap, { businesses: ["edupro"] }, { details: true }))));
});
test("the timer asks for the figures at 06:15 and 18:15 only", async () => {
  const old = globalThis.fetch, log = console.log; console.log = () => { }; try { for (const [t, n] of [["06:00", 0], ["06:15", 1], ["06:45", 1], ["09:00", 0], ["18:15", 1], ["19:15", 0]]) { const got = []; globalThis.fetch = async u => { got.push(u); return new Response("{}"); }; await cron.scheduled({ scheduledTime: Date.parse(`2027-02-10T${t}:00Z`) }); assert.equal(got.filter(u => u.endsWith("/collect")).length, n, t); } } finally { globalThis.fetch = old; console.log = log; }
});
test("totals and the list cope with nothing", () => { assert.deepEqual(totals({}, ["hub"]).month, { value: 0, missing: ["hub"] }); assert.deepEqual(attention({}, ["hub", "connect"]), []); });

test("a trusted device's unlock opens the figures, until it is removed", async () => {
  const s = await setup(), code = { firebase: { sign_in_second_factor: "totp" } }, tok = "svc"; await s.call("collect"); s.env.IDP_TOKEN = tok;
  const real = s.env.FETCH; s.env.FETCH = async (u, o) => String(u).includes("identitytoolkit") ? new Response(JSON.stringify(u.includes("signInWithPassword") ? { localId: OWNER_UID, email: OWNER, mfaPendingCredential: "p" } : {})) : real(u, o);
  const d = await s.call("admin/trust", { name: "Laptop" }, s.who(code), { origin: ADMIN }); assert.equal(d.status, 200); const device = { id: d.id, key: d.key }, at = s.env.NOW, old = s.who({ ...code });
  s.env.NOW = at + 3 * 36e5; assert.equal((await s.call("hq/summary", { device }, old)).again, true); assert.equal((await s.call("admin/unlock", { device, password: "x" }, old, { origin: ADMIN })).status, 200);
  assert.ok((await s.call("hq/summary", { device }, old)).hub); assert.equal((await s.call("hq/summary", {}, old)).again, true, "the sign-in alone isn't enough"); assert.equal((await s.call("hq/summary", { device: { ...device, key: "x" } }, old)).again, true);
  assert.equal((await s.call("hq/grant", { email: "kojo@example.com", businesses: ["hub"] }, old)).again, true, "changing access still needs a real sign-in");
  const shown = await s.call("hq/summary", { device }, old); assert.ok(!JSON.stringify(shown).includes("trust") && !JSON.stringify(shown).toLowerCase().includes("susu"));
  assert.equal((await s.call("admin/trust-remove", { id: d.id }, old, { origin: ADMIN })).status, 200); for (const p of ["hq/summary", "hq/team"]) assert.equal((await s.call(p, { device }, old)).status, 403, p); s.env.NOW = at;
});
