// Asks the Hub's server about ProfJero HQ: who may open it, and what this person sees (workers/portal-api/src/hq.js).
import { fb, state } from "./core.js";
import { PORTAL_API_URL } from "/assets/js/config.js";

export async function hqCall(path, body = {}) {
  if (fb.db.demo) return sample(path, body);
  const r = await fetch(`${PORTAL_API_URL}/hq/${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${await fb.auth.currentUser.getIdToken()}` }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || "The server couldn't be reached. Please try again."), { again: d.again });
  return d;
}
/** The sample admin has no server, so it plays the same steps on its made-up records. */
async function sample(path, b) {
  const ref = fb.doc(fb.db, "hqAccess", b.email || "x"), who = async () => (await fb.getDoc(fb.doc(fb.db, "admins", b.email))).data()?.name || b.email;
  if (path === "team") return { people: Object.fromEntries([[state.user.email, { twoStep: true, last: Date.now() }], ...(await fb.getDocs(fb.collection(fb.db, "admins"))).docs.map(d => [d.id, d.data().sample || { twoStep: false, last: 0 }])]) };
  if (path === "grant") { const { email, ...g } = b; await fb.setDoc(ref, { ...g, name: await who(), grantedAt: new Date().toISOString(), firstVisit: "", lastVisit: "" }); await fb.logAction("access", "hqAccess", `HQ access given: ${await who()} (${email})`); }
  if (path === "revoke") { await fb.deleteDoc(ref); await fb.logAction("access", "hqAccess", `HQ access removed: ${await who()} (${b.email})`); }
  if (path === "me" && b.visit) await fb.setDoc(fb.doc(fb.db, "hqLog", crypto.randomUUID()), { at: new Date().toISOString(), by: state.user.email, what: "visit" });
  return { ok: true };
}
