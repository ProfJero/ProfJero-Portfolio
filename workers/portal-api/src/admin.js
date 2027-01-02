// Admin sign-in security: recovery codes for two-step sign-in, and limits and alerts for failed sign-ins.
//   POST admin/signin   { email, failed }              is this browser allowed to try? / a try failed
//   POST admin/codes    (signed in)                    ten new recovery codes, returned once
//   POST admin/recover  { email, password | googleToken, code }   lost phone: turns two-step sign-in off once
// Collections nobody can open from a browser: signinLimits, adminSecurity. The super admin's bell
// reads signinAlerts. Every use is written to adminLog.
//   POST admin/again    (signed in with a code)        before setting up the authenticator again: new codes may follow
//   POST admin/reset    (signed in with a code)        removes the authenticator, so the next sign-in sets up a new one
//   Trusted devices: trust.js
import { now } from "./firestore.js";
import { trust } from "./trust.js";
import { isOwner, justSignedIn } from "./access.js";
import { OWNER_UID } from "../../../sites/portfolio/public/admin/js/areas.js";
import { accessToken } from "./google.js";
import { firebaseConfig } from "../../../shared/assets/js/config.js";

const IDP = "https://identitytoolkit.googleapis.com/v1", MIN = 6e4;
export const LIMIT = { tries: 5, minutes: 15, alertAt: 3 };
export class Stop extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }

export const hex = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const clean = c => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const email = v => { const e = String(v || "").trim().toLowerCase(); if (!/^[^@\s]{1,80}@[^@\s]+\.[^@\s]{2,}$/.test(e) || e.length > 150) throw new Stop(400, "Enter a valid email address."); return e; };
const at = env => env.NOW || Date.now();

// A flood is stopped here, before it can use up the database's daily allowance.
const recent = new Map();
export function flood(ip, t, max = 40) {
  if (recent.size > 5000) recent.clear();
  const r = recent.get(ip), n = r && t - r.at < 10 * MIN ? { at: r.at, n: r.n + 1 } : { at: t, n: 1 };
  recent.set(ip, n); return n.n > max;
}

export async function isAdmin(store, address, owner) {
  if (address === owner) return true;
  const a = await store.get(`admins/${address}`); return !!a && a.disabled !== true;
}

/** When two-step sign-in is required, an admin's sign-in must have used it (as in firestore.rules). */
/** A sign-in lasts 30 days at most (as in firestore.rules). `iat` is when this token was made, less than an hour ago. */
const young = who => (Number(who.iat) || 0) - (Number(who.auth_time) || 0) < 30 * 86400;
export async function secondStepOk(store, who) {
  if (!young(who)) return false;
  return !!who.firebase?.sign_in_second_factor || (await store.get("private/security"))?.requireMfa !== true;
}

export async function admin(request, env, path, { store, who, owner }) {
  const b = await request.json().catch(() => ({})), ip = request.headers.get("cf-connecting-ip") || "local";
  try {
    if (flood(ip, at(env))) throw new Stop(429, "Too many attempts. Please wait 10 minutes.", { wait: 600 });
    if (path === "signin") return [200, await signin(env, store, ip, email(b.email), b.failed === true, owner, request.headers.get("cf-ipcountry") || "")];
    if (path === "codes") return [200, await codes(env, store, who, owner)];
    if (path === "recover") return [200, await recover(env, store, ip, b, owner)];
    if (path === "again" || path === "reset") return [200, await again(env, store, who, owner, path)];
    if (["trust", "unlock", "devices", "untrust", "trust-remove"].includes(path)) return [200, await trust(env, store, path, b, who)];
    return [404, { error: "Not found" }];
  } catch (e) {
    if (e instanceof Stop) return [e.status, { error: e.message, ...e.extra }];
    console.error("[admin]", path, e.message); return [502, { error: "That didn't work. Please try again." }];
  }
}

// ---------- failed sign-ins ----------
export async function limiter(env, store, key) {
  const id = (await hex(key)).slice(0, 40), doc = await store.get(`signinLimits/${id}`), t = at(env);
  const live = doc && t - Date.parse(doc.since) < LIMIT.minutes * MIN ? doc : null, until = Date.parse(doc?.until || "") || 0;
  return {
    wait: until > t ? Math.ceil((until - t) / 1000) : 0,
    async fail() {
      const n = (live?.n || 0) + 1, data = { n: n >= LIMIT.tries ? 0 : n, since: live?.since || new Date(t).toISOString(), until: n >= LIMIT.tries ? new Date(t + LIMIT.minutes * MIN).toISOString() : "" };
      doc ? await store.set(`signinLimits/${id}`, data) : await store.create("signinLimits", data, id).catch(e => { if (e.status !== 409) throw e; });
      return { left: Math.max(0, LIMIT.tries - n), wait: n >= LIMIT.tries ? LIMIT.minutes * 60 : 0 };
    }
  };
}
async function signin(env, store, ip, address, failed, owner, country) {
  const l = await limiter(env, store, `${ip}|${address}`);
  if (l.wait) return { wait: l.wait };
  if (!failed) return { wait: 0 };
  const r = await l.fail();
  if (await isAdmin(store, address, owner)) await alert(env, store, "failed", address, country);
  return r;
}
/** One bell alert per admin account per hour. It rings from the third failed try. */
export async function alert(env, store, kind, address, country = "") {
  const t = new Date(at(env)).toISOString(), id = `${(await hex(address)).slice(0, 24)}_${kind}_${t.slice(0, 13)}`, old = await store.get(`signinAlerts/${id}`);
  const count = (old?.count || 0) + 1, data = { kind, email: address, count, lastAt: t, country: String(country).slice(0, 2), bell: kind !== "failed" || count >= LIMIT.alertAt };
  old ? await store.set(`signinAlerts/${id}`, data) : await store.create("signinAlerts", data, id).catch(e => { if (e.status !== 409) throw e; });
}
export const log = (store, by, text) => store.create("adminLog", { ts: now(), by, action: "security", area: "admins", record: by, label: "Two-step sign-in", text, changes: [] }, `s_${crypto.randomUUID()}`);

// ---------- recovery codes ----------
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const newCode = () => { let s = ""; while (s.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < 12) s += LETTERS[b % 31]; return s.match(/.{4}/g).join("-"); };

async function codes(env, store, who, owner) {
  const address = who?.email_verified ? String(who.email || "").toLowerCase() : "";
  if (!address || address === owner && who.sub !== OWNER_UID || !await isAdmin(store, address, owner)) throw new Stop(403, "Only admins can do this.");
  const user = await account(env, { localId: [who.sub] });
  if (!user?.mfaInfo?.length) throw new Stop(409, "Set up your authenticator app first.");
  const old = await store.get(`adminSecurity/${who.sub}`), second = !!who.firebase?.sign_in_second_factor || at(env) - (Date.parse(old?.againAt || "") || 0) < 15 * MIN;
  // Straight after set-up the sign-in hasn't used a code yet. After that, replacing the codes needs one.
  if (!second && (old?.codes?.length || at(env) / 1000 - who.auth_time > 900)) throw new Stop(403, "Sign out, sign in with a code from your app, then try again.");
  const list = Array.from({ length: 10 }, newCode), data = { email: address, codes: await Promise.all(list.map(c => hex(`${who.sub}:${clean(c)}`))), createdAt: now(), againAt: "" };
  old ? await store.set(`adminSecurity/${who.sub}`, data) : await store.create("adminSecurity", data, who.sub);
  await log(store, address, old?.codes?.length ? "New recovery codes made (the old ones stopped working)" : "Two-step sign-in turned on and recovery codes made");
  return { codes: list };
}

/** Is the password (or the Google sign-in) right? Firebase answers that a code is still needed; null when it's wrong. */
export const firstStep = (env, address, b) => b.googleToken
  ? idp(env, "accounts:signInWithIdp", { postBody: `id_token=${encodeURIComponent(b.googleToken)}&providerId=google.com`, requestUri: "https://profjero.pages.dev", returnSecureToken: true })
  : idp(env, "accounts:signInWithPassword", { email: address, password: String(b.password || ""), returnSecureToken: true });

/**
 * "Set up again", by someone who just signed in with a code. `again` lets them make new recovery codes for the next
 * 15 minutes (a sign-in loses its "used a code" mark when the authenticator changes). `reset` is only for when
 * Firebase won't hold two authenticators at once: the old one goes first, and the next sign-in sets up the new one.
 */
async function again(env, store, who, owner, path) {
  const address = who?.email_verified ? String(who.email || "").toLowerCase() : "";
  if (!address || address === owner && !await isOwner(store, who) || !await isAdmin(store, address, owner)) throw new Stop(403, "Only admins can do this.");
  if (!who.firebase?.sign_in_second_factor || !justSignedIn(who, at(env))) throw new Stop(403, "Confirm it's you with a code first.", { again: true });
  const old = await store.get(`adminSecurity/${who.sub}`), save = d => old ? store.set(`adminSecurity/${who.sub}`, d, { merge: true }) : store.create("adminSecurity", d, who.sub);
  if (path === "again") { await save({ againAt: new Date(at(env)).toISOString() }); return { ok: true }; }
  await idp(env, `projects/${firebaseConfig.projectId}/accounts:update`, { localId: who.sub, mfa: { enrollments: [] } }, true);
  await save({ codes: [], againAt: "", usedAt: now() });
  await alert(env, store, "recovered", address); await log(store, address, "The authenticator app was removed, to set it up again");
  return { ok: true };
}

async function recover(env, store, ip, b, owner) {
  const address = email(b.email), l = await limiter(env, store, `recover|${address}`);   // per account, wherever it comes from
  if (l.wait) throw new Stop(429, "Too many attempts. Please wait 15 minutes.", { wait: l.wait });
  const wrong = async () => { await l.fail(); if (await isAdmin(store, address, owner)) await alert(env, store, "failed", address); throw new Stop(403, "That recovery code isn't right for this account."); };
  // The password or Google sign-in must be right too: a code alone is never enough.
  const first = await firstStep(env, address, b);
  if (!first?.mfaPendingCredential) return wrong();
  const user = await account(env, { email: [address] });
  if (!user?.localId || first.localId && first.localId !== user.localId || first.email && first.email.toLowerCase() !== address) return wrong();
  const saved = await store.get(`adminSecurity/${user.localId}`), given = await hex(`${user.localId}:${clean(b.code)}`);
  if (!saved?.codes?.includes(given)) return wrong();
  // The lost phone is unlinked first, so a failure here leaves the codes usable. Then every code goes:
  // the next sign-in sets up a new phone and new codes.
  await idp(env, `projects/${firebaseConfig.projectId}/accounts:update`, { localId: user.localId, mfa: { enrollments: [] } }, true);
  await store.set(`adminSecurity/${user.localId}`, { codes: [], usedAt: now() }, { merge: true });
  await alert(env, store, "recovered", address); await log(store, address, "A recovery code was used. The old authenticator app was removed.");
  return { ok: true };
}

export const account = async (env, q) => (await idp(env, `projects/${firebaseConfig.projectId}/accounts:lookup`, q, true))?.users?.[0];
/** Firebase Authentication's REST API. A wrong password is `null`; anything unexpected throws. */
export async function idp(env, path, body, asService = false) {
  const headers = { "content-type": "application/json", referer: "https://profjero.pages.dev/" };
  if (asService) headers.authorization = `Bearer ${env.IDP_TOKEN || await accessToken(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT), "https://www.googleapis.com/auth/identitytoolkit")}`;
  const r = await (env.FETCH || fetch)(`${IDP}/${path}${asService ? "" : `?key=${firebaseConfig.apiKey}`}`, { method: "POST", headers, body: JSON.stringify(body) });
  if (r.ok) return r.json();
  if (!asService && r.status === 400) return null;
  throw new Error(`${path.split("/").pop()} ${r.status} ${(await r.text()).slice(0, 200)}`);
}
