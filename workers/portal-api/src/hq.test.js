// Who may open ProfJero HQ, and the list of leads for people with only that section, against the Firestore
// emulator.   npm run test:hq
import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { handle } from "./index.js";
import { Firestore } from "./firestore.js";
import { hqFor } from "./hq.js";
import { OWNER, OWNER_UID } from "./access.js";

const DB = new Firestore({ projectId: "jerohub-1", emulatorHost: process.env.FIRESTORE_EMULATOR_HOST }), NOW = Date.parse("2027-02-10T12:35:00Z"), HUB = "https://profjerohub.pages.dev", ADMIN = "https://profjero.pages.dev";
const v = createECDH("prime256v1"); v.generateKeys(); const PUSH_KEY = `${v.getPublicKey("base64url")}.${Buffer.concat([Buffer.alloc(32), v.getPrivateKey()]).subarray(-32).toString("base64url")}`;
const code = { firebase: { sign_in_second_factor: "totp" } };
async function setup(extra = {}) {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/jerohub-1/databases/(default)/documents`, { method: "DELETE" });
  const s = { pushes: 0, subrequests: 0 }, store = new Proxy(DB, { get: (t, k) => typeof t[k] === "function" ? (...a) => { s.subrequests++; return t[k](...a); } : t[k] });
  s.who = (o = {}) => ({ sub: OWNER_UID, email: OWNER, email_verified: true, auth_time: s.env.NOW / 1000 - 60, ...o });
  s.staff = (id, o = {}) => ({ sub: id, email: `${id}@example.com`, email_verified: true, auth_time: s.env.NOW / 1000 - 60, ...code, ...o });
  s.env = { DB: store, LIVE: true, NOW, PUSH_KEY, FINANCE_START: "2027-01-01", VERIFY: async t => { if (!t || t === "bad") throw new Error("no"); return s.as; }, PUSH_FETCH: async () => { s.pushes++; return new Response(null, { status: 201 }); }, ...extra };
  s.call = async (path, body = {}, as = s.who(), { origin = ADMIN, token = "t" } = {}) => { s.as = as; const jobs = [], r = await handle(new Request(`${HUB}/api/portal/${path}`, { method: "POST", headers: { Origin: origin, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }), s.env, path, p => jobs.push(p)); await Promise.all(jobs); return { status: r.status, ...await r.json() }; };
  const d = createECDH("prime256v1"); d.generateKeys();
  await DB.create("pushAdmins", { email: OWNER, owner: true, devices: { aaaaaaaaaaaaaaaaaaaaaaaa: { endpoint: "https://fcm.googleapis.com/x", p256dh: d.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url"), name: "P" } } }, OWNER_UID);
  for (const [id, r] of Object.entries({ kojo: { role: "custom", perms: { invoices: true } }, full: { role: "full" }, helper: { role: "custom", perms: { leads: true, visits: true } }, coteacher: { role: "custom", perms: { coteachers: true } }, viewer: { role: "custom", perms: { visits: true } }, desk: { role: "custom", perms: { requests: true } } })) await DB.create("admins", { name: id, ...r }, `${id}@example.com`);
  return s;
}
const G = { email: "kojo@example.com", businesses: ["hub", "nonsense"], level: "view", business: true };

test("only the owner's own account changes or lists HQ access", async () => {
  const s = await setup(), people = ["kojo", "full", "helper", "coteacher", "viewer"].map(i => s.staff(i));
  for (const as of [...people, s.who({ sub: "other-uid" }), s.who({ email_verified: false }), s.who({ email: "full@example.com" })]) for (const [p, b] of [["grant", G], ["grant", { ...G, email: as.email }], ["revoke", G], ["team", {}]]) assert.equal((await s.call(`hq/${p}`, b, as)).status, 403, `${as.email} ${p}`);
  assert.equal((await DB.query("hqAccess", [])).length, 0); assert.equal((await s.call("hq/grant", G, s.who(), { token: "" })).status, 401); assert.equal((await s.call("hq/grant", G, s.who(), { origin: "https://evil.com" })).status, 403); assert.equal((await s.call("hq/nope")).status, 404);
  s.env.LIVE = false; assert.equal((await s.call("hq/grant", G)).status, 403, "a preview answers nobody");
});
test("a password from more than 30 minutes ago isn't enough", async () => {
  const s = await setup(), r = await s.call("hq/grant", G, s.who({ auth_time: NOW / 1000 - 1801 })); assert.deepEqual([r.status, r.again], [403, true]); assert.equal((await s.call("hq/grant", G, s.who({ auth_time: undefined }))).status, 403);
});
test("once two-step is required, the owner needs a code too", async () => {
  const s = await setup(); await DB.create("private", { requireMfa: true }, "security"); assert.equal((await s.call("hq/grant", G)).status, 403); assert.equal((await s.call("hq/grant", G, s.who(code))).status, 200);
});
test("a person sees only what was ticked; the owner is told and it is logged", async () => {
  const s = await setup(); assert.equal((await s.call("hq/me", {}, s.staff("kojo"))).access, null); assert.equal((await s.call("hq/grant", G)).status, 200); assert.equal(s.pushes, 1);
  const { access } = await s.call("hq/me", {}, s.staff("kojo")); assert.deepEqual(access, { owner: false, businesses: ["hub"], level: "view", business: true, personal: false, alerts: false, export: false });
  assert.equal(s.pushes, 1, "asking isn't a visit"); await s.call("hq/me", { visit: true }, s.staff("kojo")); await s.call("hq/me", { visit: true }, s.staff("kojo")); assert.equal(s.pushes, 2, "told about the first visit only"); assert.equal((await DB.query("hqLog", [])).length, 2);
  const logs = await DB.query("adminLog", []); assert.equal(logs.length, 1); assert.match(logs[0].text, /HQ access given: kojo .*Hub · view only · Business Finance summary$/); assert.equal(logs[0].by, OWNER);
  await s.call("hq/grant", { ...G, personal: true, level: "manage" }); const m = (await s.call("hq/me", {}, s.staff("kojo"))).access; assert.deepEqual([m.personal, m.level], [true, "manage"]); assert.ok((await DB.get("hqAccess/kojo@example.com")).firstVisit, "changing it keeps the history");
});
test("everyone else gets nothing: other admins, co-teachers, viewers, strangers", async () => {
  const s = await setup(); await s.call("hq/grant", G); for (const id of ["full", "helper", "coteacher", "viewer", "stranger"]) assert.equal((await s.call("hq/me", { visit: true }, s.staff(id))).access, null, id);
  assert.equal((await s.call("hq/me", {}, s.staff("kojo", { email_verified: false }))).access, null); assert.equal((await s.call("hq/me", {}, s.who({ sub: "other-uid", ...code }))).access, null); assert.equal((await DB.query("hqLog", [])).length, 0);
});
test("a code is always needed, even before two-step is required for everyone", async () => { const s = await setup(); await s.call("hq/grant", G); assert.equal((await s.call("hq/me", {}, s.staff("kojo", { firebase: {} }))).access, null); });
test("revoking, pausing, removing and the end date work on the next request", async () => {
  const s = await setup(), can = async () => !!(await s.call("hq/me", {}, s.staff("kojo"))).access, give = o => s.call("hq/grant", { ...G, ...o });
  await give(); assert.ok(await can()); await s.call("hq/revoke", G); assert.ok(!await can()); assert.equal((await s.call("hq/revoke", G)).status, 200);
  await give(); await DB.set("admins/kojo@example.com", { disabled: true }, { merge: true }); assert.ok(!await can()); assert.equal((await give()).status, 409, "not while paused"); await DB.set("admins/kojo@example.com", { disabled: false }, { merge: true }); assert.ok(await can());
  await DB.delete("admins/kojo@example.com"); assert.ok(!await can()); await DB.create("admins", { name: "kojo", role: "full", createdAt: new Date(NOW + 5e3) }, "kojo@example.com"); assert.ok(!await can(), "added again later: HQ has to be given again");
  await DB.set("admins/kojo@example.com", { name: "kojo", role: "full" }); await give({ until: "2027-02-10" }); assert.ok(await can(), "its last day"); s.env.NOW = Date.parse("2027-02-11T00:00:01Z"); assert.ok(!await can());
});
test("refuses nonsense, strangers and the owner", async () => {
  const s = await setup(); for (const [b, st] of [[{ businesses: [] }, 400], [{ businesses: ["dbi"] }, 400], [{ until: "2027-02-09" }, 400], [{ until: "soon" }, 400], [{ email: "no" }, 400], [{ email: "a/b@example.com" }, 400], [{ email: "stranger@example.com" }, 409], [{ email: OWNER }, 409]]) assert.equal((await s.call("hq/grant", { ...G, ...b })).status, st, JSON.stringify(b));
});
test("the owner sees everything, and only the owner may export", async () => { const s = await setup(), a = await hqFor(s.env, DB, s.who()); assert.deepEqual([a.owner, a.export, a.personal, a.businesses.length], [true, true, true, 3]); });
test("staff trigger updates only for their own sections", async () => {
  const s = await setup(); await DB.create("invoices", { uid: "x", status: "draft" }, "inv"); await DB.create("clientProjects", { uid: "x" }, "pro"); await DB.create("bookings", { uid: "x", status: "pending" }, "boo");
  const ask = (id, collection, rec) => s.call("events", { collection, id: rec }, s.staff(id)).then(r => r.status);
  assert.deepEqual([await ask("kojo", "invoices", "inv"), await ask("desk", "invoices", "inv"), await ask("desk", "bookings", "boo"), await ask("kojo", "bookings", "boo"), await ask("full", "clientProjects", "pro"), await ask("viewer", "clientProjects", "pro")], [200, 404, 200, 404, 200, 404]);
  assert.equal((await s.call("messages", {}, s.staff("viewer"))).status, 403); assert.equal((await s.call("finance", {}, s.staff("full"))).status, 403); assert.equal((await s.call("finance", {}, s.who({ sub: "other-uid" }))).status, 403);
});
test("leads list: only quiet accounts, only four facts, kept right, within the request limit", async () => {
  const s = await setup(), old = new Date(NOW - 9 * 864e5), user = (id, x = {}) => DB.create("users", { name: id, email: `${id}@example.com`, phone: "024", company: "Secret Ltd", interest: "sms", createdAt: old, ...x }, id), leads = async () => (await DB.query("leads", [])).map(l => l.id).sort(), run = async () => { s.subrequests = 0; await s.call("tick"); return s.subrequests; };
  for (let i = 0; i < 33; i++) await user(`u${String(i).padStart(2, "0")}`, { createdAt: new Date(NOW - 20 * 864e5 + i * 6e4) });
  for (const id of ["busy", "student", "tester", "helper"]) await user(id); await user("fresh", { createdAt: new Date(NOW - 36e5) });
  await DB.create("bookings", { uid: "busy" }, "b"); await DB.create("clientFlags", { student: true, followUps: [] }, "student"); await DB.create("private", { emails: ["tester@example.com"] }, "testAccounts");
  assert.ok(await run() <= 35); assert.equal((await leads()).length, 30); assert.ok(await run() <= 35); assert.equal((await leads()).length, 33);
  const l = await DB.get("leads/u00"); assert.deepEqual(Object.keys(l).filter(k => k !== "id" && k[0] !== "_").sort(), ["createdAt", "email", "interest", "name", "phone"]);
  await DB.create("orders", { uid: "u00" }, "o"); await run(); assert.ok(!(await leads()).includes("u00"), "taken off on the next round");
  await DB.create("bookings", { uid: "u01", status: "pending", name: "u01", createdAt: new Date(NOW) }, "b2"); await s.call("push/ping", { collection: "bookings", id: "b2" }, undefined, { origin: HUB, token: "" }); assert.ok(!(await leads()).includes("u01"), "or as soon as they get in touch");
});
