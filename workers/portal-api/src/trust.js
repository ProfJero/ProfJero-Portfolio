// Trusted devices: only the owner's own account, for up to 30 days. Firebase has no "remember this device" for the
// second step, so the sign-in simply stays open on that device and the admin locks instead of signing out. Here the
// password (or Google) is checked again to unlock it, and a device can be removed, which ends every sign-in.
//   POST admin/trust         { name }                              needs a code used in the last 30 minutes
//   POST admin/unlock        { device: { id, key }, password | googleToken }
//   POST admin/devices       { device }                            the list
//   POST admin/untrust       { device }                            this device, when signing out
//   POST admin/trust-remove  { id }                                removes one and signs out everywhere
// Kept in /trustedDevices/{uid}, which no browser can open. Keys are stored only as fingerprints.
import { OWNER_UID } from "../../../sites/portfolio/public/admin/js/areas.js";
import { firebaseConfig } from "../../../shared/assets/js/config.js";
import { Stop, idp, limiter, alert, log, hex, firstStep } from "./admin.js";
import { isOwner, justSignedIn, emailOf, RECENT } from "./access.js";
import { announce } from "./push.js";

export const DAYS = 30, MOST = 5;
const PATH = `trustedDevices/${OWNER_UID}`, at = env => env.NOW || Date.now(), iso = ms => new Date(ms).toISOString();
const live = (doc, t) => (doc?.list || []).filter(d => Date.parse(d.until) > t);
const find = async (doc, given, t) => { const print = given?.key ? await hex(`${given.id}:${given.key}`) : ""; return print ? live(doc, t).find(d => d.id === given.id && d.hash === print) : undefined; };
const open = (list, mine) => list.map(({ id, name, at, until, used }) => ({ id, name, at, until, used, here: id === mine })).sort((a, b) => b.used.localeCompare(a.used));

/** Was this sign-in started before a device was removed? Firebase lets one run for up to an hour; the server doesn't. */
export const ended = (doc, who) => (Number(who?.auth_time) || 0) < (doc?.endedAt || 0);
export const trustDoc = store => store.get(PATH);
/** An unlock in the last 30 minutes counts like entering the password, for looking at HQ only. */
export async function unlockedLately(env, doc, given) { const d = await find(doc, given, at(env)); return !!d && at(env) - Date.parse(d.unlocked) < RECENT * 1000; }

export async function trust(env, store, path, b, who) {
  const t = at(env); if (!await isOwner(store, who)) throw new Stop(403, "Only the owner can do this.");
  const doc = await store.get(PATH), save = data => doc ? store.set(PATH, { list: doc.list || [], endedAt: doc.endedAt || 0, ...data }) : store.create("trustedDevices", { list: [], endedAt: 0, ...data }, OWNER_UID);
  if (ended(doc, who)) throw new Stop(401, "You were signed out because a trusted device was removed.", { ended: true });
  const list = live(doc, t), by = emailOf(who);
  if (path === "devices") return { devices: open(list, (await find(doc, b.device, t))?.id) };
  if (path === "trust") {
    if (!who.firebase?.sign_in_second_factor || !justSignedIn(who, t)) throw new Stop(403, "Confirm it's you with a code first.", { again: true });
    if (list.length >= MOST) throw new Stop(409, `You already have ${MOST} trusted devices. Remove one first.`);
    const id = crypto.randomUUID(), key = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, "0")).join(""), name = String(b.name || "").replace(/[^\w .()-]/g, "").slice(0, 60) || "Unknown device";
    await save({ list: [...list, { id, hash: await hex(`${id}:${key}`), name, at: iso(t), until: iso(t + DAYS * 864e5), used: iso(t), unlocked: iso(t) }] });
    await log(store, by, `Trusted device added for ${DAYS} days: ${name}`);
    await announce(env, store, { type: "access", key: `trust/${id}`, title: "A device was trusted", body: `${name} can open the admin without a code for ${DAYS} days. If this wasn't you, remove it in My account.`, url: "/admin/#/account" }).catch(e => console.error("[trust] push", e.message));
    return { id, key, until: t + DAYS * 864e5 };
  }
  if (path === "unlock") {
    const d = await find(doc, b.device, t); if (!d) throw new Stop(403, "This device isn't trusted any more. Sign in with a code.", { gone: true });
    const l = await limiter(env, store, `unlock|${by}`); if (l.wait) throw new Stop(429, "Too many wrong tries. Please wait 15 minutes.", { wait: l.wait });
    const ok = await firstStep(env, by, b); if (!ok || ok.localId && ok.localId !== OWNER_UID || ok.email && ok.email.toLowerCase() !== by) { await l.fail(); await alert(env, store, "failed", by); throw new Stop(403, b.googleToken ? "That isn't the owner's Google account." : "That password isn't right."); }
    await save({ list: list.map(x => x === d ? { ...x, used: iso(t), unlocked: iso(t) } : x) });
    return { ok: true };
  }
  if (path === "untrust") { const d = await find(doc, b.device, t); if (d) await save({ list: list.filter(x => x !== d) }); return { ok: true }; }
  const d = list.find(x => x.id === b.id); if (!d) throw new Stop(404, "That device isn't on the list any more.");
  // Firebase can't end one device's sign-in, only all of them. Whole seconds: a sign-in made after this one stays.
  const endedAt = Math.floor(t / 1000);
  await idp(env, `projects/${firebaseConfig.projectId}/accounts:update`, { localId: OWNER_UID, validSince: String(endedAt) }, true);
  await save({ list: list.filter(x => x !== d), endedAt });
  await log(store, by, `Trusted device removed: ${d.name}. Signed out everywhere.`);
  return { ok: true };
}
