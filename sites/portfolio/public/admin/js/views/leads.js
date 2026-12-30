// Leads: people who signed up on the Hub and haven't been in touch. Someone with every client section works it out
// from the records; someone with only this section reads the short list the server keeps (/leads: name, contact,
// interest, sign-up date) and never sees the rest of an account.
import { $, esc, emptyState, fmtDate, can } from "../core.js";
import { timeAgo, toDate } from "/assets/js/utils.js";
import { interestLabel, LEAD_HOURS } from "/assets/js/leads.js";
import { loadLeads, ticks, tick, followUp } from "../leads.js";

const joined = u => toDate(u.createdAt)?.getTime() || 0;
export async function render(view, { params }) {
  if (params[0] && can("clients")) return location.replace(`#/clients/${params.join("/")}`);
  const list = await loadLeads(), fresh = u => !u.flags.followUps?.length;
  let show = params[0] ? "all" : "new", q = "", newest = true;
  view.innerHTML = `<p class="muted" style="margin-top:0">Signed up on ProfJero Hub, but no booking, quote, project, invoice or message ${LEAD_HOURS} hours later.</p>
    <div class="toolbar"><label class="search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="le-q" type="search" placeholder="Search leads…" aria-label="Search leads"></label></div>
    <div class="ld-bar"><div class="pill-tabs" id="le-tabs" role="group" aria-label="Show"></div>
      <label class="ld-sort">Sign-up date <select class="input"><option value="new">Newest first</option><option value="old">Oldest first</option></select></label></div><div id="le-list"></div>`;
  const paint = () => {
    $("#le-tabs").innerHTML = [["new", "Not followed up", list.filter(fresh).length], ["all", "All leads", list.length]].map(([k, l, n]) => `<button type="button" class="${show === k ? "active" : ""}" aria-pressed="${show === k}" data-show="${k}">${l}<span>${n}</span></button>`).join("");
    const some = list.filter(u => (show === "all" || fresh(u)) && (!q || `${u.name} ${u.email} ${u.phone} ${interestLabel(u.interest)}`.toLowerCase().includes(q))).sort((a, b) => (newest ? 1 : -1) * (joined(b) - joined(a)));
    $("#le-list").innerHTML = some.length ? `<ul class="ld-list">${some.map(u => `<li class="card ld">
        <div class="ld-who"><b>${esc(u.name || u.email)}</b><small>${esc(u.email || "")}${u.phone ? ` · ${esc(u.phone)}` : ""}</small></div>
        <div class="ld-info"><span>${u.interest ? esc(interestLabel(u.interest)) : '<span class="muted">No interest chosen</span>'}</span><small>Signed up ${esc(fmtDate(u.createdAt))} (${esc(timeAgo(u.createdAt))})</small></div>
        ${ticks(u)}<button type="button" class="btn btn-ghost btn-sm" data-follow="${esc(u.id)}"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Follow up<span class="sr-only"> with ${esc(u.name || u.email)}</span></button></li>`).join("")}</ul>`
      : emptyState("fa-regular fa-circle-check", q ? "No lead matches your search." : show === "new" ? "Everyone has been followed up." : "No leads. Everyone who signed up has been in touch.");
  };
  paint();
  const of = id => list.find(u => u.id === id);
  $("#le-q").addEventListener("input", e => { q = e.target.value.toLowerCase(); paint(); });
  $(".ld-sort select", view).onchange = e => { newest = e.target.value === "new"; paint(); };
  view.addEventListener("click", async e => {
    const s = e.target.closest("[data-show]"), t = e.target.closest("[data-tick]"), f = e.target.closest("[data-follow]");
    if (s) { show = s.dataset.show; paint(); $(`[data-show="${show}"]`, view).focus(); }
    if (t) { t.disabled = true; await tick(of(t.dataset.tick), +t.dataset.n); paint(); }
    if (f) followUp(of(f.dataset.follow), paint);
  });
  if (params[1] === "follow" && of(params[0])) followUp(of(params[0]), paint);
}
