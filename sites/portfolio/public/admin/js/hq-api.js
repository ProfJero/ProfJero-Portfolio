// Asks the Hub's server about ProfJero HQ: who may open it, and what this person sees (workers/portal-api/src/hq.js).
import { fb, state } from "./core.js";
import { PORTAL_API_URL } from "/assets/js/config.js";

export async function hqCall(path, body = {}) {
  if (fb.db.demo) return sample(path, body);
  const r = await fetch(`${PORTAL_API_URL}/hq/${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${await fb.auth.currentUser.getIdToken()}` }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || "The server couldn't be reached. Please try again."), { again: d.again, status: r.status });
  return d;
}
/** The sample admin has no server, so it plays the same steps on its made-up records. */
async function sample(path, b) {
  const ref = fb.doc(fb.db, "hqAccess", b.email || "x"), who = async () => (await fb.getDoc(fb.doc(fb.db, "admins", b.email))).data()?.name || b.email;
  if (path === "team") return { people: Object.fromEntries([[state.user.email, { twoStep: true, last: Date.now() }], ...(await fb.getDocs(fb.collection(fb.db, "admins"))).docs.map(d => [d.id, d.data().sample || { twoStep: false, last: 0 }])]) };
  if (path === "grant") { const { email, ...g } = b; await fb.setDoc(ref, { ...g, name: await who(), grantedAt: new Date().toISOString(), firstVisit: "", lastVisit: "" }); await fb.logAction("access", "hqAccess", `HQ access given: ${await who()} (${email})`); }
  if (path === "revoke") { await fb.deleteDoc(ref); await fb.logAction("access", "hqAccess", `HQ access removed: ${await who()} (${b.email})`); }
  if (path === "me" && b.visit) await fb.setDoc(fb.doc(fb.db, "hqLog", crypto.randomUUID()), { at: new Date().toISOString(), by: state.user.email, what: "visit" });
  if (path === "me" && sessionStorage.getItem("pj_demo_as")) { const g = (await fb.getDoc(fb.doc(fb.db, "hqAccess", sessionStorage.getItem("pj_demo_as")))).data(); return { access: g || null }; }
  if (["summary", "refresh", "handled"].includes(path)) {
    const [{ demoHq }, { forPerson, attention }, { live }] = await Promise.all([import("/assets/js/demo-data.js"), import("./hq/figures.js"), import("./finance-app.js")]), as = sessionStorage.getItem("pj_demo_as"), snap = demoHq(sampled);
    if (!sessionStorage.getItem("pj_demo_as")) for (let i = 0; i < 40 && !live.bal?.business; i++) await new Promise(r => setTimeout(r, 50));   // the made-up Finance records load next to this
    if (path === "refresh") { sampled = Date.now(); return sample("summary", {}); }
    if (path === "handled") { const x = attention(snap, ["connect", "hub"]).find(i => i.id === b.id); if (x) hidden[x.id] = x.title; }
    const access = as ? (await fb.getDoc(fb.doc(fb.db, "hqAccess", as))).data() : { owner: true, businesses: ["connect", "hub", "edupro"], level: "manage", business: true, personal: true }, soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), of = k => { const l = (live.costs || []).filter(c => (c.book || "business") === k && c.due <= soon); return { count: l.length, amt: l.reduce((t, c) => t + c.amt, 0) }; };
    return forPerson(snap, access, { handled: hidden, finance: { business: { cash: as ? 1555437 : live.bal?.business || 0, prepaid: as ? 138550 : Object.values(live.pre || {}).reduce((t, n) => t + n, 0), bills: of("business") } } });
  }
  return { ok: true };
}
let sampled = 0; const hidden = {};
