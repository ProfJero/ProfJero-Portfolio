// Welcome messages and the 48-hour "no activity" push, against the Firestore emulator.   npm run test:signups
import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./index.js";
import { Firestore } from "./firestore.js";
import { buildMessage } from "./mail.js";
import { welcomeEmail } from "./emails.js";
import { welcomeSms } from "./messages.js";
import { leadNotice } from "./signups.js";
import { followUpText, firstNameOf, INTERESTS } from "../../../shared/assets/js/leads.js";
import { createECDH, randomBytes } from "node:crypto";

const DB = new Firestore({ projectId: "jerohub-1", emulatorHost: process.env.FIRESTORE_EMULATOR_HOST }), H = 36e5;
const v = createECDH("prime256v1"); v.generateKeys(); const PUSH_KEY = `${v.getPublicKey("base64url")}.${Buffer.concat([Buffer.alloc(32), v.getPrivateKey()]).subarray(-32).toString("base64url")}`;
const NOW = Date.parse("2027-03-10T12:20:00Z"), ago = h => new Date(NOW - h * H), HUB = "https://profjerohub.pages.dev";
async function setup(extra = {}) {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/jerohub-1/databases/(default)/documents`, { method: "DELETE" });
  const sms = [], mail = [], pushes = [];
  const env = { DB, LIVE: true, NOW, PUSH_KEY, CONNECT_API_KEY: "k", GMAIL_USER: "hub@example.com", GMAIL_APP_PASSWORD: "x", MAIL: async m => { mail.push(m); },
    FETCH: async (u, i) => { sms.push(JSON.parse(i.body)); return new Response("{}", { status: 200 }); }, PUSH_FETCH: async u => { pushes.push(u); return new Response(null, { status: 201 }); },
    VERIFY: async t => { if (t === "none") throw new Error("no"); return { sub: t, email: t === "anon" ? "" : `${t}@example.com`, email_verified: false }; }, ...extra };
  const call = async (path, as = "", origin = HUB, ip = "1") => { const jobs = [], r = await handle(new Request(`${HUB}/api/portal/${path}`, { method: "POST", headers: { Origin: origin, "cf-connecting-ip": ip, ...(as ? { authorization: `Bearer ${as}` } : {}) }, body: "{}" }), env, path, p => jobs.push(p)); await Promise.all(jobs); return { status: r.status, ...await r.json() }; };
  const user = (id, x = {}) => DB.create("users", { name: "Ama Mensah", email: `${id}@example.com`, phone: "", createdAt: ago(1), ...x }, id);
  const phone = async () => { const d = createECDH("prime256v1"); d.generateKeys(); await DB.create("pushAdmins", { email: "profjero947@gmail.com", owner: true, devices: { aaaaaaaaaaaaaaaaaaaaaaaa: { endpoint: "https://fcm.googleapis.com/x", p256dh: d.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url"), name: "P" } } }, "jfN9Vmp4dcTP4zIiYhGIydqtj252"); };
  return { env, call, user, sms, mail, pushes, phone };
}
test("a new account gets one email and one SMS, however often it asks", async () => {
  const s = await setup(); await s.user("ama", { phone: "024 111 2222" });
  await Promise.all([1, 2, 3].map(() => s.call("welcome", "ama"))); await s.call("tick");
  assert.equal(s.mail.length, 1); assert.equal(s.mail[0].to, "ama@example.com"); assert.equal(s.mail[0].links.length, 2);
  assert.equal(s.sms.length, 1); assert.deepEqual(s.sms[0].recipients, ["233241112222"]); assert.ok(s.sms[0].message.length <= 160);
});
test("no phone: email only. Closed page: the timer sends it", async () => {
  const s = await setup(); await s.user("efua"); assert.match((await s.call("tick")).did, /welcome/); assert.equal(s.mail.length, 1); assert.equal(s.sms.length, 0);
});
test("older accounts, strangers, admins and other websites get nothing", async () => {
  const s = await setup(); await s.user("old", { createdAt: ago(30), phone: "0241112222" }); await s.user("nodate", { createdAt: null }); await s.user("boss"); await DB.create("admins", { role: "full" }, "boss@example.com");
  for (const w of ["old", "nodate", "boss", "nobody"]) await s.call("welcome", w); await s.call("tick");
  assert.equal((await s.call("welcome", "none")).status, 401); assert.equal((await s.call("welcome", "anon")).status, 403); assert.equal((await s.call("welcome", "old", "https://evil.com")).status, 403);
  assert.equal(s.mail.length + s.sms.length, 0);
});
test("one welcome SMS per phone number, and a daily limit", async () => {
  const s = await setup(); await s.user("a1", { phone: "0241112222" }); await s.user("a2", { phone: "+233 24 111 2222" }); await s.call("welcome", "a1"); await s.call("welcome", "a2"); assert.equal(s.sms.length, 1); assert.equal(s.mail.length, 2);
  await DB.set("jobs/welcomeSms", { day: "2027-03-10", count: 40 }); await s.user("a3", { phone: "0243334444" }); await s.call("welcome", "a3"); assert.equal(s.sms.length, 1); assert.equal(s.mail.length, 3);
});
test("without the Gmail keys the SMS still goes", async () => { const s = await setup({ GMAIL_USER: "", GMAIL_APP_PASSWORD: "" }); await s.user("a1", { phone: "0241112222" }); await s.call("welcome", "a1"); assert.equal(s.sms.length, 1); assert.equal(s.mail.length, 0); });
test("push after 48 hours, once, only for accounts with nothing", async () => {
  const s = await setup(); await s.phone(); const t = { createdAt: ago(49) };
  for (const id of ["lead1", "booked", "guestbook", "quoted", "chatted", "wrote"]) await s.user(id, t);
  await DB.create("bookings", { uid: "booked", email: "x@example.com" }, "b1"); await DB.create("bookings", { uid: null, email: "Guestbook@example.com".toLowerCase() }, "b2"); await DB.create("orders", { uid: "quoted", email: "" }, "o1");
  await DB.create("threads", { uid: "chatted", lastAt: ago(20) }, "chatted"); await DB.create("messages", { email: "wrote@example.com", service: "Website" }, "m1");
  await s.call("tick"); await s.call("tick"); assert.equal(s.pushes.length, 1); assert.ok(await DB.get("jobs/lead_lead1"));
});
test("waitlist isn't a message; students, tests, admins, followed up and too early or late are left out", async () => {
  const s = await setup(); await s.phone(); const t = { createdAt: ago(49) };
  await s.user("wait", t); await DB.create("messages", { email: "wait@example.com", service: "Waitlist" }, "w"); await s.call("tick"); assert.equal(s.pushes.length, 1);
  for (const id of ["stu", "tst", "adm", "done"]) await s.user(id, t); await s.user("early", { createdAt: ago(47) }); await s.user("late", { createdAt: ago(60) });
  await DB.create("clientFlags", { student: true }, "stu"); await DB.create("clientFlags", { student: false, followUps: [{ at: "x" }] }, "done"); await DB.create("private", { emails: ["tst@example.com"] }, "testAccounts"); await DB.create("admins", {}, "adm@example.com");
  await s.call("tick"); await s.call("tick"); assert.equal(s.pushes.length, 1);
});
test("only in the second quarter of the hour", async () => { const s = await setup(); await s.user("a1"); s.env.NOW = NOW - 15 * 6e4; await s.call("tick"); assert.equal(s.mail.length, 0); });
test("wording", () => {
  const u = { id: "u1", name: "Ama Mensah", email: "ama@example.com", interest: "website" }, m = buildMessage({ user: "a@b.co", fromName: "ProfJero Hub", to: "c@d.co", ...welcomeEmail(u, HUB) });
  const html = Buffer.from(m.split("base64\r\n\r\n")[2].split("--pj")[0], "base64").toString(); for (const x of ["Hello Ama,", "/booking/", "#/orders/new", "#/messages"]) assert.ok(html.includes(x), x);
  assert.equal(firstNameOf({ name: "kwame23", email: "kwame23@x.com" }), ""); assert.equal(firstNameOf({ name: "ama", email: "ama@x.com" }), ""); assert.ok(welcomeSms({ name: "A".repeat(90) }).text.length <= 160);
  assert.match(leadNotice(u).action.url, /leads\/u1\/follow$/); for (const [k] of [...INTERESTS, [""]]) for (const second of [false, true]) assert.doesNotMatch(followUpText({ ...u, interest: k }, { by: "Benjamin", second }), /undefined|\n\n\n/);
});
