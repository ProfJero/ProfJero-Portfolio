// Removing a client's account, against the Firestore emulator and a pretend Firebase sign-in.   npm run test:signups
import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./index.js";
import { Firestore } from "./firestore.js";

const HOST = process.env.FIRESTORE_EMULATOR_HOST, DB = new Firestore({ projectId: "jerohub-1", emulatorHost: HOST }), OWNER = "profjero947@gmail.com";
const DOCS = `http://${HOST}/v1/projects/jerohub-1/databases/(default)/documents`;
async function setup(o = {}) {
  await fetch(`http://${HOST}/emulator/v1/projects/jerohub-1/databases/(default)/documents`, { method: "DELETE" });
  const s = { deleted: [], failDelete: false, auth: { stu: { localId: "stu", email: "stu@example.com", emailVerified: true }, ama: { localId: "ama", email: "ama@example.com", emailVerified: true }, jfN9Vmp4dcTP4zIiYhGIydqtj252: { localId: "jfN9Vmp4dcTP4zIiYhGIydqtj252", email: OWNER }, boss: { localId: "boss", email: "boss@example.com" } } };
  const FETCH = async (url, i) => {
    assert.equal(i.headers.authorization, "Bearer svc"); const id = [JSON.parse(i.body).localId].flat()[0];
    if (url.endsWith(":lookup")) return Response.json(s.auth[id] ? { users: [s.auth[id]] } : {});
    if (url.endsWith("accounts:delete")) { if (s.failDelete) return new Response("no", { status: 500 }); s.deleted.push(id); delete s.auth[id]; return Response.json({}); }
    throw new Error(url);
  };
  s.who = { sub: "jfN9Vmp4dcTP4zIiYhGIydqtj252", email: OWNER, email_verified: true };
  s.env = { DB, LIVE: true, IDP_TOKEN: "svc", FETCH, VERIFY: async t => { if (!t) throw new Error("no"); return s.who; }, ...o };
  s.call = async (b, { origin = "https://profjero.pages.dev", token = "x" } = {}) => { const r = await handle(new Request("https://profjerohub.pages.dev/api/portal/admin/remove-account", { method: "POST", headers: { Origin: origin, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(b) }), s.env, "admin/remove-account"); return { status: r.status, ...await r.json() }; };
  await DB.create("users", { name: "Nana Student", email: "stu@example.com" }, "stu"); await DB.create("users", { name: "Ama", email: "ama@example.com" }, "ama"); await DB.create("admins", { role: "full" }, "boss@example.com");
  return s;
}
const all = async () => { const out = []; const walk = async p => { const r = await (await fetch(`${DOCS}${p}:listCollectionIds`, { method: "POST", headers: { authorization: "Bearer owner" }, body: "{}" })).json(); for (const c of r.collectionIds || []) { const l = await (await fetch(`${DOCS}${p}/${c}?showMissing=true&pageSize=300`, { headers: { authorization: "Bearer owner" } })).json(); for (const d of l.documents || []) { const q = d.name.split("/documents")[1]; if (d.createTime) out.push(q.slice(1)); await walk(q); } } }; await walk(""); return out.sort(); };
const GO = { uid: "stu", email: "stu@example.com", remove: true };

test("removes the sign-in and every record, leaves everyone else's, and logs it", async () => {
  const s = await setup(), mine = { uid: "stu", email: "stu@example.com" };
  await DB.create("bookings", { uid: "ama", email: "ama@example.com" }, "keepb"); await DB.create("bookings", { uid: "ama", email: "stu@example.com" }, "keepb2"); await DB.create("threads", { uid: "ama" }, "ama"); await DB.create("threads/ama/messages", { from: "client" }, "k1"); await DB.create("messages", { email: "ama@example.com" }, "keepm"); await DB.create("smsLog", { record: "users/ama" }, "keeps"); await DB.create("invoices", { uid: "ama", email: "ama@example.com" }, "keepi");
  await DB.create("private", { emails: ["stu@example.com", "t@example.com"] }, "testAccounts");
  const before = await all();
  await DB.create("bookings", mine, "b1"); await DB.create("bookings", { uid: null, email: "stu@example.com" }, "b2"); await DB.create("staffNotes", { note: "x" }, "bookings_b1"); await DB.create("orders", { ...mine, fileCount: 1 }, "o1"); await DB.create("orders/o1/files", { data: "x", name: "f" }, "f1");
  await DB.create("threads", mine, "stu"); for (let i = 0; i < 3; i++) await DB.create("threads/stu/messages", { from: "client", text: "hi" }, `m${i}`); await DB.create("threads/stu/files", { data: "x", by: "client" }, "f1");
  await DB.create("messages", { email: "stu@example.com", service: "Waitlist" }, "w1"); await DB.create("clientFlags", { student: true }, "stu"); await DB.create("reviews", mine, "stu"); await DB.create("testimonials", { name: "N" }, "review-stu"); await DB.create("pushClients", {}, "stu"); await DB.create("pushDevices", { uid: "stu" }, "d1");
  await DB.create("smsLog", { record: "users/stu" }, "s1"); await DB.create("emailLog", { record: "bookings/b1" }, "e1"); await DB.create("jobs", {}, "welcome_stu"); await DB.create("jobs", {}, "lead_stu");
  const look = await s.call({ uid: "stu" }); assert.equal(look.status, 200); assert.deepEqual(look.goes, ["2 bookings", "1 quote request", "3 chat messages", "1 contact or waitlist message", "their testimonial, also from the website"]); assert.equal(s.deleted.length, 0); assert.ok(await DB.get("users/stu"), "looking changes nothing");
  assert.equal((await s.call({ ...GO, email: "ama@example.com" })).status, 409);
  assert.equal((await s.call(GO)).ok, true); assert.deepEqual(s.deleted, ["stu"]);
  const after = await all(), log = after.filter(x => x.startsWith("adminLog/")); assert.deepEqual(after.filter(x => !x.startsWith("adminLog/")), before.filter(x => x !== "users/stu"));
  const l = await DB.get(log[0]); assert.equal(log.length, 1); assert.equal(l.by, OWNER); assert.match(l.text, /Nana Student \(stu@example\.com, Student \(EduPro\)\)/); assert.ok(l.ts);
  assert.deepEqual((await DB.get("private/testAccounts")).emails, ["t@example.com"]); assert.equal((await s.call(GO)).status, 404);
});
for (const [c, d, word] of [["invoices", { uid: "stu" }, /1 invoice/], ["invoices", { uid: null, email: "stu@example.com", status: "void" }, /1 invoice/], ["payments", { email: "stu@example.com" }, /1 online payment/], ["clientProjects", { uid: null, email: "stu@example.com" }, /1 project/]])
  test(`refused with ${c} ${JSON.stringify(d)}`, async () => { const s = await setup(); await DB.create(c, d, "x1"); for (const b of [{ uid: "stu" }, GO]) { const r = await s.call(b); assert.equal(r.status, 409); assert.match(r.error, word); assert.equal(r.blocked.length, 1); } assert.equal(s.deleted.length, 0); assert.ok(await DB.get("users/stu")); });
test("refused even when the invoice email matches only the profile, or the email was never confirmed", async () => {
  const s = await setup(); s.auth.stu.emailVerified = false; s.auth.stu.email = "other@example.com"; await DB.create("invoices", { email: "stu@example.com" }, "i"); assert.equal((await s.call({ uid: "stu" })).status, 409);
});
test("only the super admin, on the live site", async () => {
  const s = await setup(); assert.equal((await s.call(GO, { token: "" })).status, 401); assert.equal((await s.call(GO, { origin: "https://evil.com" })).status, 403);
  for (const w of [{ sub: "boss", email: "boss@example.com", email_verified: true }, { sub: "f", email: OWNER, email_verified: false }, { sub: "stu", email: "stu@example.com", email_verified: true }]) { s.who = w; assert.equal((await s.call(GO)).status, 403); }
  s.who = { sub: "jfN9Vmp4dcTP4zIiYhGIydqtj252", email: OWNER, email_verified: true }; await DB.create("private", { requireMfa: true }, "security"); assert.equal((await s.call(GO)).status, 403); await DB.delete("private/security");
  s.env.LIVE = false; assert.equal((await s.call(GO, { origin: "https://x.profjero.pages.dev" })).status, 403); s.env.LIVE = true;
  for (const uid of ["jfN9Vmp4dcTP4zIiYhGIydqtj252", "boss"]) assert.equal((await s.call({ uid })).status, 409); assert.equal((await s.call({ uid: "../x" })).status, 400); assert.equal((await s.call({ uid: "nobody" })).status, 404); assert.equal(s.deleted.length, 0);
});
test("an unconfirmed email never deletes someone's guest booking", async () => {
  const s = await setup(); s.auth.stu.emailVerified = false; await DB.create("bookings", { uid: null, email: "stu@example.com" }, "g"); await DB.create("messages", { email: "stu@example.com" }, "m");
  assert.equal((await s.call({ uid: "stu" })).kept, 1); assert.equal((await s.call(GO)).ok, true); assert.ok(await DB.get("bookings/g")); assert.ok(await DB.get("messages/m"));
});
test("if the sign-in can't be deleted, every record stays", async () => { const s = await setup(); s.failDelete = true; assert.equal((await s.call(GO)).status, 502); assert.ok(await DB.get("users/stu")); assert.equal((await DB.query("adminLog")).length, 0); s.failDelete = false; assert.equal((await s.call(GO)).ok, true); });
test("an interrupted removal can be finished, guest bookings included", async () => {
  const s = await setup(); await DB.create("bookings", { uid: null, email: "stu@example.com" }, "g"); const real = DB.commit; DB.commit = async () => { throw new Error("down"); };
  try { const r = await s.call(GO); assert.equal(r.status, 502); assert.match(r.error, /again to finish/); } finally { DB.commit = real; }
  assert.ok(!s.auth.stu); assert.equal((await s.call(GO)).ok, true); assert.equal(await DB.get("bookings/g"), null); assert.equal(await DB.get("users/stu"), null); assert.equal(await DB.get("jobs/remove_stu"), null);
});
test("a very long chat goes too", async () => {
  const s = await setup(); for (let i = 0; i < 2; i++) await DB.commit(Array.from({ length: 300 }, (_, n) => ({ path: `threads/stu/messages/c${i}_${n}`, data: { from: "client" } }))); await DB.create("threads", { uid: "stu" }, "stu");
  assert.equal((await s.call(GO)).ok, true); assert.equal((await DB.queryIn("threads/stu", "messages")).length, 0);
});
