// ProfJero HQ: who may open it, and exactly what they see. Only the owner gives or takes access, from
// "Team & access" in the admin. Everything is checked here again on every request, so taking access away, or
// its end date passing, works at once. Browsers can't write /hqAccess, or read anything HQ shows, by themselves.
//   POST hq/grant   { email, businesses, level, business, personal, alerts, until }   the owner
//   POST hq/revoke  { email }                                                         the owner
//   POST hq/team    how each admin signs in (two-step on or off, last sign-in)        the owner
//   POST hq/summary the figures, only the ticked parts      anyone with access, signed in under 30 minutes ago
//   POST hq/refresh collect them again now                  the owner, or "manage"
//   POST hq/handled { id } hide one "Needs attention" item  the owner, or "manage"
//   POST hq/me      what may the person asking see? { visit: true } also logs the visit
import { now } from "./firestore.js";
import { Stop, idp } from "./admin.js";
import { isOwner, justSignedIn, emailOf, OWNER } from "./access.js";
import { announce } from "./push.js";
import { ended, trustDoc, unlockedLately } from "./trust.js";
import { summary, refresh, handle } from "./hq-data.js";
import { firebaseConfig } from "../../../shared/assets/js/config.js";

export const BUSINESSES = { connect: "Connect", hub: "Hub", edupro: "EduPro" };
const at = env => env.NOW || Date.now(), day = env => new Date(at(env)).toISOString().slice(0, 10);
const address = v => { const e = String(v || "").trim().toLowerCase(); if (!/^[^@\s/]{1,80}@[^@\s/]+\.[^@\s/]{2,}$/.test(e) || e.length > 150) throw new Stop(400, "Unknown person."); return e; };
const log = (by, record, text) => ({ path: `adminLog/h_${crypto.randomUUID()}`, exists: false, data: { ts: now(), by, action: "access", area: "hqAccess", record, label: "HQ access", text: text.slice(0, 300), changes: [] } });
const tell = (env, store, key, title, body) => announce(env, store, { type: "access", key: `hq/${key}/${at(env)}`, title, body, url: "/admin/#/admins" });
/** One line about what was given. */
export const says = g => `${g.businesses.map(b => BUSINESSES[b]).join(", ")} · ${g.level === "manage" ? "manage" : "view only"}${g.business ? " · Business Finance summary" : ""}${g.personal ? " · personal Finance summary" : ""}${g.until ? ` · until ${g.until}` : ""}`;

/**
 * What this person may see in HQ now, or null. Someone given access must also still be an active admin and have
 * signed in with a code from their phone, whether or not two-step sign-in is required for everyone.
 */
export async function hqFor(env, store, who) {
  if (await isOwner(store, who)) { const doc = await trustDoc(store); return ended(doc, who) ? null : { owner: true, trust: doc, businesses: Object.keys(BUSINESSES), level: "manage", business: true, personal: true, alerts: true, export: true }; }
  const email = emailOf(who); if (!email || email === OWNER || !who.firebase?.sign_in_second_factor) return null;
  const known = await store.getAll([`admins/${email}`, `hqAccess/${email}`]), a = known.get(`admins/${email}`), g = known.get(`hqAccess/${email}`);
  if (!a || a.disabled === true || !g || g.until && g.until < day(env)) return null;
  if (a.createdAt && Date.parse(a.createdAt) > Date.parse(g.grantedAt)) return null;   // removed and added again since: it has to be given again
  return { owner: false, businesses: g.businesses.filter(b => BUSINESSES[b]), level: g.level === "manage" ? "manage" : "view", business: g.business === true, personal: g.personal === true, alerts: g.alerts === true, export: false, grant: g };
}

export async function hq(env, store, path, b, who) {
  try {
    if (path === "me") return [200, await me(env, store, b, who)];
    if (["summary", "refresh", "handled"].includes(path)) return [200, await figures(env, store, path, b, who)];
    if (!["grant", "revoke", "team"].includes(path)) return [404, { error: "Not found" }];
    if (!await isOwner(store, who) || ended(await trustDoc(store), who)) throw new Stop(403, "You don't have access to this.");
    if (path === "team") return [200, await team(env, store)];
    if (!justSignedIn(who, at(env))) throw new Stop(403, "Confirm it's you first.", { again: true });
    return [200, await (path === "grant" ? grant : revoke)(env, store, b)];
  } catch (e) {
    if (e instanceof Stop) return [e.status, { error: e.message, ...e.extra }];
    console.error("[hq]", path, e.message); return [502, { error: "That didn't work. Please try again." }];
  }
}

async function figures(env, store, path, b, who) {
  const m = await hqFor(env, store, who); if (!m) throw new Stop(403, "You don't have access to this.");
  if (!justSignedIn(who, at(env)) && !(m.owner && await unlockedLately(env, m.trust, b.device))) throw new Stop(403, "Confirm it's you first.", { again: true });
  const { grant: g, trust: _, ...access } = m;
  if (path !== "summary" && access.level !== "manage") throw new Stop(403, "Your access is view only.");
  if (path === "refresh") await refresh(env, store);
  if (path === "handled") await handle(env, store, access, String(b.id || "").slice(0, 120));
  // Someone else's visit is written down here, whatever their page does.
  if (g && !(at(env) - Date.parse(g.lastVisit || 0) < 10 * 6e4)) await visited(env, store, who, g);
  return summary(env, store, access);
}

async function grant(env, store, b) {
  const email = address(b.email), known = await store.getAll([`admins/${email}`, `hqAccess/${email}`]), a = known.get(`admins/${email}`), old = known.get(`hqAccess/${email}`);
  if (email === OWNER) throw new Stop(409, "You already have full access.");
  if (!a || a.disabled === true) throw new Stop(409, "Add this person to the team first, and make sure their access isn't paused.");
  const businesses = Object.keys(BUSINESSES).filter(k => [b.businesses].flat().includes(k)); if (!businesses.length) throw new Stop(400, "Choose at least one business.");
  const until = String(b.until || ""); if (until && (!/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(until) || until < day(env))) throw new Stop(400, "The end date has to be today or later.");
  const g = { businesses, level: b.level === "manage" ? "manage" : "view", business: b.business === true, personal: b.personal === true, alerts: b.alerts === true, until, name: String(a.name || email).slice(0, 80), grantedAt: new Date(at(env)).toISOString(), grantedBy: OWNER, firstVisit: old?.firstVisit || "", lastVisit: old?.lastVisit || "" };
  await store.commit([{ path: `hqAccess/${email}`, data: g }, log(OWNER, email, `HQ access ${old ? "changed" : "given"}: ${g.name} (${email}). ${says(g)}`)]);
  await tell(env, store, `grant/${email}`, `HQ access ${old ? "changed" : "given"}: ${g.name}`, says(g));
  return { ok: true, access: g };
}

async function revoke(env, store, b) {
  const email = address(b.email), old = await store.get(`hqAccess/${email}`); if (!old) return { ok: true };
  await store.commit([{ delete: `hqAccess/${email}` }, log(OWNER, email, `HQ access removed: ${old.name} (${email})`)]);
  await tell(env, store, `revoke/${email}`, `HQ access removed: ${old.name}`, "They can't open HQ any more.");
  return { ok: true };
}

async function me(env, store, b, who) {
  const m = await hqFor(env, store, who); if (!m) return { access: null };
  const { grant: g, trust: _, ...access } = m;
  if (b.visit === true) await visited(env, store, who, g);
  return { access };
}
async function visited(env, store, who, g) {
  const email = emailOf(who), t = new Date(at(env)).toISOString();
  await store.commit([{ path: `hqLog/${crypto.randomUUID()}`, data: { at: now(), by: email, what: "visit" } },
    ...(g ? [{ path: `hqAccess/${email}`, data: { lastVisit: t, ...(g.firstVisit ? {} : { firstVisit: t }) }, merge: true, exists: true }] : [])]);
  if (g && !g.firstVisit) await tell(env, store, `first/${email}`, `${g.name} opened HQ for the first time`, says(g));
}

/** Two-step sign-in and the last sign-in of everyone on the team. Firebase knows; the browser can't ask. */
async function team(env, store) {
  const emails = [OWNER, ...(await store.query("admins", [], { limit: 60 })).map(a => a.id)], out = {};
  const r = await idp(env, `projects/${firebaseConfig.projectId}/accounts:lookup`, { email: [...new Set(emails)] }, true);
  for (const u of r?.users || []) out[String(u.email).toLowerCase()] = { twoStep: !!u.mfaInfo?.length, last: Number(u.lastLoginAt) || 0 };
  return { people: out };
}
