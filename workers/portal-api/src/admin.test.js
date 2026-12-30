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
    if (url.includes("accounts:update")) { if (s.failUpdate) return new Response("no", { status: 500 }); assert.deepEqual(b, { localId: "jfN9Vmp4dcTP4zIiYhGIydqtj252", mfa: { enrollments: [] } }); s.user.mfaInfo = []; return ok({}); }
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
