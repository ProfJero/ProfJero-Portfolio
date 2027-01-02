// node --test workers/portal-api/src/admin.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./index.js";
import { flood, newCode, LIMIT } from "./admin.js";

const OWNER = "profjero947@gmail.com", ORIGIN = "https://profjero.pages.dev";
class FakeDb {
  constructor(docs = {}) { this.docs = docs; this.reads = 0; this.writes = 0; }
  async get(p) { this.reads++; return this.docs[p] ? { id: p.split("/").pop(), ...this.docs[p] } : null; }
  async create(c, d, id) { this.writes++; if (this.docs[`${c}/${id}`]) throw Object.assign(new Error("exists"), { status: 409 }); this.docs[`${c}/${id}`] = d; }
  async set(p, d) { this.writes++; this.docs[p] = { ...this.docs[p], ...d }; }
  of(c) { return Object.entries(this.docs).filter(([p]) => p.startsWith(c + "/")).map(([, v]) => v); }
}
let n = 0;
function setup(docs) {
  const DB = new FakeDb(docs), user = { localId: "jfN9Vmp4dcTP4zIiYhGIydqtj252", email: OWNER, mfaInfo: [{ mfaEnrollmentId: "m1" }] }, s = { DB, user, password: "right", now: Date.parse("2026-12-28T10:00:00Z"), ip: `10.0.0.${++n}`, failUpdate: false };
  const FETCH = async (url, init) => {
    const b = JSON.parse(init.body), ok = d => new Response(JSON.stringify(d));
    if (/projects\//.test(url)) assert.equal(init.headers.authorization, "Bearer svc"); else assert.ok(!init.headers.authorization);
    if (url.includes("accounts:lookup")) return ok({ users: b.email?.[0] === OWNER || b.localId?.[0] === "jfN9Vmp4dcTP4zIiYhGIydqtj252" ? [s.user] : [] });
    if (url.includes("accounts:update")) { if (s.failUpdate) return new Response("no", { status: 500 }); if (b.validSince) { assert.deepEqual(Object.keys(b), ["localId", "validSince"]); s.ended = b.validSince; return ok({}); } assert.deepEqual(b, { localId: "jfN9Vmp4dcTP4zIiYhGIydqtj252", mfa: { enrollments: [] } }); s.user.mfaInfo = []; return ok({}); }
    if (url.includes("signInWithPassword")) return b.password === s.password ? ok(s.user.mfaInfo.length ? { localId: "jfN9Vmp4dcTP4zIiYhGIydqtj252", email: b.email, mfaPendingCredential: "p" } : { localId: "jfN9Vmp4dcTP4zIiYhGIydqtj252", idToken: "t" }) : new Response('{"error":{"message":"INVALID_LOGIN_CREDENTIALS"}}', { status: 400 });
    if (url.includes("signInWithIdp")) return ok({ localId: b.postBody.includes("mine") ? "jfN9Vmp4dcTP4zIiYhGIydqtj252" : "thief", email: b.postBody.includes("mine") ? OWNER : "thief@x.co", mfaPendingCredential: "p" });
    throw new Error(url);
  };
  s.call = async (path, body = {}, { claims, origin = ORIGIN } = {}) => {
    const r = await handle(new Request(`https://w/api/portal/admin/${path}`, { method: "POST", headers: { Origin: origin, "cf-connecting-ip": s.ip, ...(claims ? { authorization: "Bearer x" } : {}) }, body: JSON.stringify(body) }), { DB, LIVE: true, FETCH, IDP_TOKEN: "svc", NOW: s.now, VERIFY: async t => { if (!t) throw new Error("no"); return claims; } }, `admin/${path}`);
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  s.claims = (o = {}) => ({ sub: "jfN9Vmp4dcTP4zIiYhGIydqtj252", email: OWNER, email_verified: true, auth_time: s.now / 1000 - 60, ...o });
  return s;
}

test("five wrong tries lock that browser for 15 minutes, and ring the bell from the third", async () => {
  const s = setup(), fail = () => s.call("signin", { email: OWNER, failed: true });
  assert.equal((await s.call("signin", { email: OWNER })).wait, 0);
  assert.equal((await fail()).left, 4); await fail(); assert.equal(s.DB.of("signinAlerts")[0].bell, false);
  await fail(); assert.equal(s.DB.of("signinAlerts")[0].bell, true); assert.equal(s.DB.of("signinAlerts")[0].count, 3);
  await fail(); assert.equal((await fail()).wait, 900); assert.equal((await s.call("signin", { email: OWNER })).wait, 900);
  const w = s.DB.writes; await fail(); assert.equal(s.DB.writes, w, "no writes while locked");
  s.ip = "99.9.9.9"; assert.equal((await s.call("signin", { email: OWNER })).wait, 0, "someone else can't lock the owner out");
  s.now += LIMIT.minutes * 6e4 + 1000; s.ip = `10.0.0.${n}`; assert.equal((await s.call("signin", { email: OWNER })).wait, 0);
  assert.equal(s.DB.of("signinAlerts").length, 1);
});
test("no alert for addresses that aren't admins, and other websites are refused", async () => {
  const s = setup(); for (let i = 0; i < 4; i++) await s.call("signin", { email: "random@x.co", failed: true });
  assert.equal(s.DB.of("signinAlerts").length, 0); assert.equal((await s.call("signin", { email: OWNER }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await s.call("signin", { email: "nope" })).status, 400);
});
test("a flood stops before the database", () => { for (let i = 0; i < 40; i++) assert.equal(flood("f", 1), false); assert.equal(flood("f", 1), true); assert.equal(flood("f", 11 * 6e4), false); });
test("recovery codes: random, stored only as fingerprints, replaced only after a code", async () => {
  assert.match(newCode(), /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const s = setup(), a = await s.call("codes", {}, { claims: s.claims() });
  assert.equal(a.status, 200); assert.equal(new Set(a.codes).size, 10);
  const saved = JSON.stringify(s.DB.docs); for (const c of a.codes) assert.ok(!saved.includes(c) && !saved.includes(c.replaceAll("-", "")));
  assert.equal((await s.call("codes", {}, { claims: s.claims() })).status, 403);
  assert.equal((await s.call("codes", {}, { claims: s.claims({ firebase: { sign_in_second_factor: "totp" } }) })).status, 200);
  assert.equal(s.DB.of("adminLog").length, 2); assert.equal(s.DB.of("adminLog")[0].by, OWNER);
});
test("recovery codes: only for admins who set it up and just signed in", async () => {
  const s = setup(); assert.equal((await s.call("codes")).status, 401);
  assert.equal((await s.call("codes", {}, { claims: s.claims({ email: "x@x.co" }) })).status, 403); assert.equal((await s.call("codes", {}, { claims: s.claims({ email_verified: false }) })).status, 403);
  assert.equal((await s.call("codes", {}, { claims: s.claims({ auth_time: s.now / 1000 - 5000 }) })).status, 403);
  s.user.mfaInfo = []; assert.equal((await s.call("codes", {}, { claims: s.claims() })).status, 409);
});
test("lost phone: the password AND a code are needed, and codes work once", async () => {
  const s = setup(), { codes } = await s.call("codes", {}, { claims: s.claims() });
  assert.equal((await s.call("recover", { email: OWNER, password: "wrong", code: codes[0] })).status, 403);
  assert.equal((await s.call("recover", { email: OWNER, password: "right", code: "AAAA-AAAA-AAAA" })).status, 403);
  assert.equal((await s.call("recover", { email: OWNER, googleToken: "theirs", code: codes[0] })).status, 403); assert.equal(s.user.mfaInfo.length, 1);
  s.failUpdate = true; assert.equal((await s.call("recover", { email: OWNER, password: "right", code: codes[0] })).status, 502); s.failUpdate = false;
  assert.equal((await s.call("recover", { email: OWNER, password: "right", code: ` ${codes[3].toLowerCase()} ` })).status, 200, "the codes survived a failed attempt");
  assert.equal(s.user.mfaInfo.length, 0); assert.ok(s.DB.of("signinAlerts").some(a => a.kind === "recovered" && a.bell)); assert.deepEqual(s.DB.docs["adminSecurity/jfN9Vmp4dcTP4zIiYhGIydqtj252"].codes, []);
  s.user.mfaInfo = [{}]; assert.equal((await s.call("recover", { email: OWNER, password: "right", code: codes[4] })).status, 403);
  assert.equal((await s.call("codes", {}, { claims: s.claims() })).status, 200, "a new phone gets new codes");
});
test("lost phone: Google sign-in works too, and guessing is limited", async () => {
  const s = setup(), { codes } = await s.call("codes", {}, { claims: s.claims() });
  for (let i = 0; i < 5; i++) { s.ip = `8.8.8.${i}`; await s.call("recover", { email: OWNER, password: "right", code: newCode() }); }
  s.ip = "8.8.4.4"; assert.equal((await s.call("recover", { email: OWNER, googleToken: "mine", code: codes[0] })).status, 429);
  s.now += 16 * 6e4; assert.equal((await s.call("recover", { email: OWNER, googleToken: "mine", code: codes[0] })).status, 200);
});
test("when two-step is required, the message log needs it too", async () => {
  const s = setup({ "private/security": { requireMfa: true } });
  const ask = async claims => (await handle(new Request("https://w/api/portal/messages", { method: "POST", headers: { Origin: ORIGIN, authorization: "Bearer x" }, body: "{}" }), { DB: s.DB, LIVE: true, VERIFY: async () => claims }, "messages")).status;
  assert.equal(await ask(s.claims()), 403);
});

// ---------- trusted devices and "Set up again" ----------
const CODE = { firebase: { sign_in_second_factor: "totp" } }, TD = "trustedDevices/jfN9Vmp4dcTP4zIiYhGIydqtj252";
test("trusting a device needs the owner and a fresh code, and keeps only a fingerprint", async () => {
  const s = setup(), go = o => s.call("trust", { name: "Chrome on Windows" }, { claims: s.claims(o) });
  assert.equal((await s.call("trust")).status, 401); assert.equal((await go()).status, 403); assert.equal((await go({ ...CODE, auth_time: s.now / 1000 - 1900 })).status, 403);
  s.DB.docs["admins/x@x.co"] = { role: "full" }; for (const path of ["trust", "unlock", "devices", "untrust", "trust-remove"]) assert.equal((await s.call(path, {}, { claims: s.claims({ ...CODE, sub: "other", email: "x@x.co" }) })).status, 403, path);
  const d = await go(CODE); assert.equal(d.status, 200); assert.equal(d.until, s.now + 30 * 864e5); assert.ok(!JSON.stringify(s.DB.docs).includes(d.key)); assert.match(s.DB.of("adminLog")[0].text, /Chrome on Windows/);
  const l = await s.call("devices", { device: d }, { claims: s.claims(CODE) }); assert.equal(l.devices.length, 1); assert.equal(l.devices[0].here, true); assert.ok(!("hash" in l.devices[0]));
  for (let i = 0; i < 4; i++) assert.equal((await go(CODE)).status, 200); assert.equal((await go(CODE)).status, 409, "five at most");
});
test("unlocking: the right password on a trusted device, for 30 days", async () => {
  const s = setup(), { id, key } = await s.call("trust", { name: "Laptop" }, { claims: s.claims(CODE) }), old = s.claims({ ...CODE, auth_time: s.now / 1000 - 60 }), un = b => s.call("unlock", { device: { id, key }, ...b }, { claims: old });
  assert.equal((await un({ password: "right" })).status, 200); assert.equal((await un({ googleToken: "mine" })).status, 200); assert.equal((await un({ googleToken: "theirs" })).status, 403);
  assert.equal((await un({ password: "right", device: { id, key: "0".repeat(64) } })).gone, true); assert.equal((await un({ password: "right", device: null })).gone, true);
  for (let i = 0; i < 4; i++) assert.equal((await un({ password: "wrong" })).status, 403); assert.equal((await un({ password: "right" })).status, 429, "five wrong tries lock it"); assert.ok(s.DB.of("signinAlerts").length);
  s.now += 16 * 6e4; assert.equal((await un({ password: "right" })).status, 200); s.now += 30 * 864e5; assert.equal((await un({ password: "right" })).gone, true, "30 days are over");
});
test("removing a device signs out everywhere; signing out only forgets this one", async () => {
  const s = setup(), a = await s.call("trust", { name: "A" }, { claims: s.claims(CODE) }), b = await s.call("trust", { name: "B" }, { claims: s.claims(CODE) }), old = s.claims(CODE);
  assert.equal((await s.call("untrust", { device: a }, { claims: old })).status, 200); assert.equal(s.DB.docs[TD].list.length, 1); assert.equal(s.ended, undefined);
  assert.equal((await s.call("trust-remove", { id: "nope" }, { claims: old })).status, 404); assert.equal((await s.call("trust-remove", { id: b.id }, { claims: old })).status, 200);
  assert.equal(s.ended, String(s.now / 1000)); assert.equal(s.DB.docs[TD].list.length, 0); assert.equal((await s.call("devices", {}, { claims: old })).ended, true, "the old sign-in is refused at once");
  s.now += 2 * 6e4; assert.equal((await s.call("devices", {}, { claims: s.claims(CODE) })).status, 200, "a new one works");
});
test("a sign-in older than 30 days is refused", async () => {
  const s = setup(), c = d => s.claims({ ...CODE, iat: s.now / 1000, auth_time: s.now / 1000 - d * 86400 });
  assert.equal((await s.call("devices", {}, { claims: c(29) })).status, 200); assert.equal((await s.call("devices", {}, { claims: c(31) })).status, 403);
});
test("set up again: new codes follow without losing the old ones first; a reset removes the authenticator", async () => {
  const s = setup(); await s.call("codes", {}, { claims: s.claims() }); const before = s.DB.docs["adminSecurity/jfN9Vmp4dcTP4zIiYhGIydqtj252"].codes;
  for (const p of ["again", "reset"]) { assert.equal((await s.call(p, {}, { claims: s.claims() })).status, 403); assert.equal((await s.call(p, {}, { claims: s.claims({ ...CODE, auth_time: s.now / 1000 - 1900 }) })).status, 403); }
  assert.equal((await s.call("codes", {}, { claims: s.claims() })).status, 403); assert.equal((await s.call("again", {}, { claims: s.claims(CODE) })).status, 200);
  assert.deepEqual(s.DB.docs["adminSecurity/jfN9Vmp4dcTP4zIiYhGIydqtj252"].codes, before, "the old codes still work until new ones are made");
  assert.equal((await s.call("codes", {}, { claims: s.claims() })).status, 200); assert.equal((await s.call("codes", {}, { claims: s.claims() })).status, 403, "once only");
  assert.equal((await s.call("reset", {}, { claims: s.claims(CODE) })).status, 200); assert.equal(s.user.mfaInfo.length, 0); assert.deepEqual(s.DB.docs["adminSecurity/jfN9Vmp4dcTP4zIiYhGIydqtj252"].codes, []);
});
