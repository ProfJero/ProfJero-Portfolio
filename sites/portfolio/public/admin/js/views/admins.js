// Team & access (the owner only): add people, tick the sections each may open, pause or remove them, and give or
// take away HQ access. firestore.rules and the Hub's server enforce the same, whatever the menu shows. HQ access is
// changed only by the server (hq-api.js); sections are saved here and need a password entered in the last 30 minutes.
import { $, $$, fb, esc, toast, confirmDialog, openDialog, emptyState, state, fmtDate, confirmIdentity } from "../core.js";
import { AREAS, ROLES } from "../nav.js";
import { areasOf, roleOf } from "../areas.js";
import { hqCall } from "../hq-api.js";
import { loadSecurity } from "./security.js";
import { SITE } from "/assets/js/config.js";
import { initials, hueFrom, isEmail, timeAgo } from "/assets/js/utils.js";

const BUSINESSES = { connect: ["Connect", "Sales, profit and wallet balances"], hub: ["Hub", "Payments, invoices and leads"], edupro: ["EduPro", "Activity counts only"] };
const today = () => new Date().toISOString().slice(0, 10), nameOf = a => a.name || a.id.split("@")[0];
const day = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The database refuses changes here unless the password (or Google) was entered in the last 30 minutes. */
async function sure(reason) {
  if (fb.db.demo) return true;
  const r = await fb.auth.currentUser.getIdTokenResult(), old = Date.now() - Date.parse(r.authTime) > 25 * 60e3;
  if (!old) return true;
  if (!await confirmIdentity(reason)) return false;
  await fb.auth.currentUser.getIdToken(true); return true;
}
const failed = e => { if (e.code !== "auth/popup-closed-by-user") toast(/permission/i.test(e.message) ? "The database refused that. Sign out and in again, then try once more." : e.message, "error", 7000); };

export async function render(view) {
  if (!state.access.owner) { view.innerHTML = emptyState("fa-solid fa-lock", "Only the owner can open this page."); return; }
  const list = c => fb.getDocs(fb.collection(fb.db, c)).then(s => s.docs.map(d => ({ id: d.id, ...d.data() })));
  let admins, grants, recent, sec, team = {};
  try {
    [admins, grants, recent, sec, team] = await Promise.all([list("admins"), list("hqAccess").catch(() => []),
      fb.getDocs(fb.query(fb.collection(fb.db, "adminLog"), fb.where("area", "in", ["admins", "hqAccess"]), fb.limit(60))).then(s => s.docs.map(d => d.data())).catch(() => []), loadSecurity(), hqCall("team").then(r => r.people).catch(() => ({}))]);
  } catch (e) { view.innerHTML = `<div class="callout warn">${esc(e.message)}</div>`; return; }
  admins = admins.filter(a => a.id !== SITE.ownerEmail); grants = Object.fromEntries(grants.map(g => [g.id, g]));
  recent.sort((a, b) => (b.ts?.toMillis?.() || 0) - (a.ts?.toMillis?.() || 0));
  const required = sec.requireMfa === true;

  const meta = (email, paused) => { const t = team[email];
    return `<p class="tm-meta">${paused ? '<span class="bad"><i class="fa-solid fa-circle-pause" aria-hidden="true"></i> Access paused</span>' : ""}${t ? t.twoStep ? '<span class="ok"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> Two-step on</span>' : `<span class="bad"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> Two-step not set up${required ? ": can't open anything yet" : ""}</span>` : ""}
      <span>${t?.last ? `Last sign-in ${esc(timeAgo(new Date(t.last)))}` : t ? "Hasn't signed in yet" : Object.keys(team).length ? "Hasn't signed in yet" : ""}</span></p>`; };
  const grantBox = a => { const g = grants[a.id]; if (!g) return ""; const over = g.until && g.until < today();
    return `<div class="tm-grant"><i class="fa-solid fa-building-shield" aria-hidden="true"></i><div><b>HQ: ${esc(g.businesses.map(b => BUSINESSES[b]?.[0] || b).join(", "))}, ${g.level === "manage" ? "manage" : "view"}</b>
      <small>${[g.business && "Business Finance", g.personal && "Personal Finance summary", over ? `Ended ${day(g.until)}` : g.until ? `Until ${day(g.until)}` : "No end date", g.lastVisit ? `Last opened ${timeAgo(new Date(g.lastVisit))}` : "Not opened yet"].filter(Boolean).map(esc).join(" · ")}</small></div>
      <button type="button" class="btn btn-ghost btn-sm danger" data-revoke>Revoke<span class="sr-only"> HQ access for ${esc(nameOf(a))}</span></button></div>`; };
  const card = a => { const role = roleOf(a), has = areasOf({ ...a, disabled: false });
    return `<article class="card admin-card${a.disabled ? " is-off" : ""}" data-email="${esc(a.id)}">
      <header><span class="avatar avatar-fallback" style="--h:${hueFrom(a.id)}" aria-hidden="true">${esc(initials(nameOf(a)))}</span>
        <div class="grow"><strong>${esc(nameOf(a))}</strong><small class="muted">${esc(a.id)}</small></div><span class="role-pill role-${role}">${esc(ROLES[role]?.label || role)}</span></header>
      <div class="perm-chips">${role === "full" ? '<span class="perm-chip">Every section</span>' : has.map(p => `<span class="perm-chip"><i class="${AREAS[p].icon}" aria-hidden="true"></i> ${esc(AREAS[p].label)}</span>`).join("") || '<span class="muted small">No sections yet</span>'}</div>
      ${meta(a.id, a.disabled)}${grantBox(a)}
      <footer><span class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-edit><i class="fa-solid fa-list-check" aria-hidden="true"></i> Sections</button><button type="button" class="btn btn-ghost btn-sm" data-hq ${a.disabled ? "disabled" : ""}><i class="fa-solid fa-building-shield" aria-hidden="true"></i> HQ access</button>${fb.db.demo ? '<button type="button" class="btn btn-ghost btn-sm" data-as>See what they see</button>' : ""}</span>
        <button type="button" class="icon-btn sm danger" data-rm title="Remove" aria-label="Remove ${esc(nameOf(a))}"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button></footer></article>`; };

  view.innerHTML = `
    <div class="callout" style="margin-bottom:18px"><i class="fa-solid fa-user-shield" aria-hidden="true"></i><div>Each person opens only the sections you tick. The database and the server refuse everything else. <b>Only you</b> can change this page, and it asks for your password first.</div></div>
    ${required ? "" : `<p class="muted small" style="margin:0 0 18px">The admin's own two-step sign-in is off. Ask people you add to use <b>Continue with Google</b>, with 2-Step Verification on in their Google account. HQ access for other people needs the admin's two-step sign-in, so it won't open for them until that's on.</p>`}
    <div class="toolbar"><h3 style="margin:0;flex:1">People <span class="muted small">(${admins.length + 1})</span></h3><button type="button" class="btn btn-primary btn-sm" id="ad-add"><i class="fa-solid fa-user-plus" aria-hidden="true"></i> Add person</button></div>
    <div class="admin-grid">
      <article class="card admin-card owner"><header><span class="avatar avatar-fallback" style="--h:45" aria-hidden="true"><i class="fa-solid fa-crown"></i></span>
        <div class="grow"><strong>${esc(state.access.name || state.user.displayName || state.ownerName || "You")}</strong><small class="muted">${esc(SITE.ownerEmail)}</small></div><span class="role-pill role-owner">Owner</span></header>
        <p class="muted small" style="margin:0">Everything, including HQ and Finance. Nobody else can be made owner.</p>${meta(SITE.ownerEmail)}</article>
      ${admins.map(card).join("")}
    </div>
    <section class="card" style="margin-top:18px"><div class="card-head"><h3>Recent changes</h3><a class="small" href="#/audit">Audit log</a></div>
      ${recent.length ? `<ul class="tm-log">${recent.slice(0, 5).map(r => `<li><span>${esc(r.text)}</span><small class="muted">${esc(fmtDate(r.ts, true))}</small></li>`).join("")}</ul>` : '<p class="muted small" style="margin:0">Nothing yet.</p>'}</section>`;

  const sections = async (a = null) => {
    if (!await sure("Confirm it's you to change what people can open.")) return;
    const role0 = a ? roleOf(a) : "custom", has = new Set(a ? areasOf({ ...a, disabled: false }) : []);
    let saved = false;
    await openDialog({
      title: a ? `${nameOf(a)}: sections` : "Add a person", size: "wide",
      body: `<div class="fields">
          <div class="f"><label for="ad-email">Email address</label><input id="ad-email" class="input" type="email" placeholder="name@gmail.com" value="${esc(a?.id || "")}" ${a ? "disabled" : ""}></div>
          <div class="f"><label for="ad-name">Name</label><input id="ad-name" class="input" maxlength="80" placeholder="e.g. Ama Mensah" value="${esc(a?.name || "")}"></div></div>
        <h4 id="ad-from" style="margin:18px 0 8px">Start from</h4>
        <div class="tm-pre" role="group" aria-labelledby="ad-from">${Object.entries(ROLES).map(([k, r]) => `<button type="button" class="btn btn-sm" data-role="${k}" title="${esc(r.desc)}">${esc(r.label)}</button>`).join("")}</div>
        <h4 style="margin:18px 0 8px">What they can open</h4>
        <div class="perm-grid">${Object.entries(AREAS).map(([k, ar]) => `<label class="perm-opt"><input type="checkbox" value="${k}" ${has.has(k) ? "checked" : ""}><span><i class="${ar.icon}" aria-hidden="true"></i><b>${esc(ar.label)}</b><small>${esc(ar.desc)}</small></span></label>`).join("")}</div>
        <p class="muted small">HQ and Finance aren't sections. HQ is given separately, and Finance records always stay yours alone.</p>
        ${a ? `<label class="switch" style="margin-top:10px"><input type="checkbox" id="ad-off" ${a.disabled ? "checked" : ""}><span class="track"></span>Pause access (they can't open anything until you turn this off)</label>` : ""}`,
      actions: [{ label: "Cancel", value: null, cls: "btn-ghost" }, { label: a ? "Save changes" : "Add person", value: "ok", cls: "btn-primary", handler: async body => {
        const email = (a?.id || $("#ad-email", body).value).trim().toLowerCase();
        if (!isEmail(email)) { toast("Enter a valid email address", "error"); return false; }
        if (email === SITE.ownerEmail) { toast("That's you. You already have everything.", "error"); return false; }
        if (!a && admins.some(x => x.id === email)) { toast("That person is already on the team.", "error"); return false; }
        const perms = Object.fromEntries($$(".perm-opt input", body).map(i => [i.value, i.checked]));
        if (!Object.values(perms).some(Boolean)) { toast("Tick at least one section.", "error"); return false; }
        const doc = { name: $("#ad-name", body).value.trim().slice(0, 80), role: $("[data-role][aria-pressed=true]", body).dataset.role, perms, disabled: !!$("#ad-off", body)?.checked, updatedAt: fb.serverTimestamp(), updatedBy: state.user.email };
        if (!a) Object.assign(doc, { addedBy: state.user.email, createdAt: fb.serverTimestamp() });
        try { if (!await sure("Confirm it's you to save this.")) return false; await fb.setDoc(fb.doc(fb.db, "admins", email), doc, { merge: true }); saved = true; } catch (e) { failed(e); return false; }
      } }],
      onOpen: body => {
        const boxes = $$(".perm-opt input", body), mark = role => $$("[data-role]", body).forEach(b => { const on = b.dataset.role === role; b.setAttribute("aria-pressed", String(on)); b.classList.toggle("btn-primary", on); b.classList.toggle("btn-ghost", !on); });
        mark(role0);
        body.addEventListener("click", e => { const b = e.target.closest("[data-role]"); if (!b) return; if (b.dataset.role !== "custom") { const set = new Set(ROLES[b.dataset.role].perms); boxes.forEach(i => { i.checked = set.has(i.value); }); } mark(b.dataset.role); });
        body.addEventListener("change", e => { if (e.target.closest(".perm-opt")) mark("custom"); });   // a changed tick is never quietly "Full admin"
      }
    });
    if (saved) { toast(a ? "Saved" : "Added. They can sign in with that exact email, by Google or a verified password."); render(view); }
  };

  const hqForm = async a => {
    if (!await sure("Confirm it's you to give HQ access.")) return;
    const g = grants[a.id], ready = team[a.id]?.twoStep, tickBox = (id, on, label, desc) => `<label class="perm-opt tm-plain"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span><b>${label}</b><small>${desc}</small></span></label>`;
    let saved = false;
    await openDialog({
      title: `${nameOf(a)}: HQ access`, size: "wide",
      body: `<h4 style="margin:0 0 8px">Which businesses?</h4><div class="perm-grid">${Object.entries(BUSINESSES).map(([k, [l, d]]) => tickBox(`hq-${k}`, g?.businesses.includes(k), l, d)).join("")}</div>
        <fieldset class="tm-level"><legend>What can they do?</legend>
          <label><input type="radio" name="hq-level" value="view" ${g?.level === "manage" ? "" : "checked"}> <span><b>View only</b><small>See the figures</small></span></label>
          <label><input type="radio" name="hq-level" value="manage" ${g?.level === "manage" ? "checked" : ""}> <span><b>Manage</b><small>Also refresh them and mark items as handled</small></span></label></fieldset>
        <h4 style="margin:18px 0 8px">Finance summaries</h4><div class="perm-grid">${tickBox("hq-fb", g?.business, "Business Finance", "Business balance, bills due and prepaid wallets")}${tickBox("hq-fp", g?.personal, "My personal Finance", "Your pots, loans and bills. Summary only")}</div>
        <p class="muted small">Both are off unless you tick them. Nobody else can ever open the entries.</p>
        <label class="switch"><input type="checkbox" id="hq-push" ${g?.alerts ? "checked" : ""}><span class="track"></span>Send them HQ alerts by push</label>
        <div class="f" style="margin-top:14px;max-width:240px"><label for="hq-until">Access ends (optional)</label><input id="hq-until" class="input" type="date" min="${today()}" value="${esc(g?.until || "")}"></div>
        <div class="callout${ready ? "" : " warn"}" style="margin-top:16px"><i class="fa-regular fa-bell" aria-hidden="true"></i><div>You get a push when access is given, first used and removed. ${ready ? "They have two-step sign-in on, so this can start at once." : "This starts working only once two-step sign-in is switched on and they have set it up."} The HQ pages themselves come in a later update.</div></div>`,
      actions: [{ label: "Cancel", value: null, cls: "btn-ghost" }, { label: g ? "Save HQ access" : "Give HQ access", value: "ok", cls: "btn-primary", handler: async b => {
        const on = id => $(`#${id}`, b).checked, businesses = Object.keys(BUSINESSES).filter(k => on(`hq-${k}`)), until = $("#hq-until", b).value;
        if (!businesses.length) { toast("Choose at least one business.", "error"); return false; }
        if (until && until < today()) { toast("The end date has to be today or later.", "error"); return false; }
        try { await hqCall("grant", { email: a.id, businesses, level: $("[name=hq-level]:checked", b).value, business: on("hq-fb"), personal: on("hq-fp"), alerts: on("hq-push"), until }); saved = true; } catch (e) { failed(e); return false; }
      } }]
    });
    if (saved) { toast("HQ access saved"); render(view); }
  };

  $("#ad-add").addEventListener("click", () => sections().catch(failed));
  $(".admin-grid", view).addEventListener("click", async e => {
    const c = e.target.closest("[data-email]"), a = c && admins.find(x => x.id === c.dataset.email); if (!a) return;
    try {
      if (e.target.closest("[data-edit]")) return await sections(a);
      if (e.target.closest("[data-hq]")) return await hqForm(a);
      if (e.target.closest("[data-as]")) { sessionStorage.setItem("pj_demo_as", a.id); location.hash = ""; return location.reload(); }
      if (e.target.closest("[data-revoke]")) { if (!await confirmDialog(`Remove HQ access for <b>${esc(nameOf(a))}</b>? It stops working at once.`, { ok: "Revoke" }) || !await sure("Confirm it's you to remove HQ access.")) return; await hqCall("revoke", { email: a.id }); toast("HQ access removed"); return render(view); }
      if (e.target.closest("[data-rm]")) {
        if (!await confirmDialog(`Remove <b>${esc(a.id)}</b> from the team? They can't open the admin any more.${grants[a.id] ? " Their HQ access goes too." : ""}`, { ok: "Remove" }) || !await sure("Confirm it's you to remove someone.")) return;
        if (grants[a.id]) await hqCall("revoke", { email: a.id });
        await fb.deleteDoc(fb.doc(fb.db, "admins", a.id)); toast("Removed"); render(view);
      }
    } catch (err) { failed(err); }
  });
}
