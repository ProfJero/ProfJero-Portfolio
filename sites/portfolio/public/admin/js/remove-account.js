// "Remove account" on a client's page: super admin only. The Hub's server (workers/portal-api/src/remove.js) checks
// who is asking, refuses when there is an invoice, payment or project, deletes everything and writes the audit log.
import { $, fb, esc, state, toast, openDialog } from "./core.js";
import { PORTAL_API_URL } from "/assets/js/config.js";

export const canRemove = u => !!state.access?.owner && !!u.id;

async function call(u, body) {
  if (fb.db.demo) return sample(u, body);
  const r = await fetch(`${PORTAL_API_URL}/admin/remove-account`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${await fb.auth.currentUser.getIdToken()}` }, body: JSON.stringify({ uid: u.id, ...body }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || "The server couldn't be reached. Please try again."), { blocked: d.blocked });
  return d;
}
/** The sample admin has no server, so it plays the same steps on its made-up records. */
async function sample(u, { remove } = {}) {
  const of = async c => (await fb.getDocs(fb.collection(fb.db, c))).docs.filter(d => d.data().uid === u.id || u.email && d.data().email === u.email);
  const [inv, pro, boo, ord] = await Promise.all(["invoices", "clientProjects", "bookings", "orders"].map(of)), n = (l, w) => l.length ? `${l.length} ${w}${l.length === 1 ? "" : "s"}` : "";
  const blocked = [n(inv, "invoice"), n(pro, "project")].filter(Boolean);
  if (blocked.length) throw Object.assign(new Error(`This client has ${blocked.join(" and ")}, so the account can't be removed.`), { blocked });
  const goes = [n(boo, "booking"), n(ord, "quote request")].filter(Boolean);
  if (!remove) return { name: u.name, email: u.email, goes, kept: 0 };
  for (const d of [...boo, ...ord]) await fb.deleteDoc(d.ref);
  for (const c of ["clientFlags", "threads", "users"]) await fb.deleteDoc(fb.doc(fb.db, c, u.id));
  await fb.logAction("deleted", "clientFlags", `Client account removed: ${u.name} (${u.email}). Hub sign-in deleted.`);
  return { ok: true };
}

export async function removeAccount(u, onGone) {
  let plan;
  try { plan = await call(u); }
  catch (e) { return openDialog({ title: e.blocked ? "This account can't be removed" : "Remove account", size: "narrow", body: `<p style="margin:0">${esc(e.message)}</p>${e.blocked ? '<p class="muted small">Business records have to stay with their client. You can mark the account as a student instead.</p>' : ""}`, actions: [{ label: "Close", value: null, cls: "btn-ghost" }] }); }
  const extra = plan.goes.length > 0;
  await openDialog({
    title: "Remove this account?", size: "narrow",
    body: `<p style="margin:0"><b>${esc(plan.name)}</b><br><span style="overflow-wrap:anywhere">${esc(plan.email || "No email")}</span></p>
      <p>This deletes their ProfJero Hub sign-in and client record for good. It can't be undone.</p>
      ${extra ? `<div class="callout warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><div><b>This also deletes:</b><ul style="margin:6px 0 0;padding-left:18px">${plan.goes.map(g => `<li>${esc(g)}</li>`).join("")}</ul></div></div><label class="ld-mark" style="display:flex;gap:10px;margin:14px 0"><input type="checkbox" id="ra-sure"> Yes, delete these too</label>` : ""}
      ${plan.kept ? `<p class="small">${plan.kept} booking or quote made as a guest with this email will stay, because the email was never confirmed.</p>` : ""}
      <p class="muted small">They aren't told. Their ProfJero EduPro account is separate and stays as it is.</p><p id="ra-error" class="small danger-text" role="alert" hidden></p>`,
    actions: [{ label: "Cancel", value: false, cls: "btn-ghost" }, {
      label: "Remove account", value: true, cls: "btn-primary danger-btn", handler: async body => {
        const say = t => { const e = $("#ra-error", body); e.textContent = t; e.hidden = false; return false; };
        if (extra && !$("#ra-sure", body).checked) return say("Tick the box first.");
        try { await call(u, { remove: true, email: plan.email }); } catch (e) { return say(e.message); }
        toast(`${plan.name}'s account was removed`); onGone();
      }
    }]
  });
}
