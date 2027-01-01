// Audit log (the owner only): who changed what, when, and the values before and after.
// Admin changes come from /adminLog; online payments, refunds and disputes from /auditLog (written by the server).
import { $, fb, esc, emptyState } from "../core.js";

const AREAS = { invoices: "Invoices & quotations", orders: "Quotes & orders", bookings: "Bookings", clientProjects: "Client projects", products: "Products", studios: "Studios & services", settings: "Prices, site & business details", admins: "Admins & security", private: "Settings", reviews: "Client testimonials", clientFlags: "Client accounts", export: "Exports", hqAccess: "HQ access", hq: "HQ visits", paystack: "Online payments" };
const ICON = { created: "fa-plus", deleted: "fa-trash-can", voided: "fa-ban", payment: "fa-hand-holding-dollar", exported: "fa-file-export", role: "fa-user-shield", security: "fa-shield-halved", test: "fa-flask", sent: "fa-paper-plane", paystack: "fa-credit-card", visit: "fa-building-shield", access: "fa-user-shield" };
const when = ms => new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const FIELD = f => f.replace(/\.(\d+)(?=\.|$)/g, (_, n) => ` ${+n + 1}`).replace(/\./g, " › ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const link = l => l.area === "paystack" || l.area === "invoices" ? `#/invoices/${encodeURIComponent(l.record)}` : l.area === "clientFlags" ? `#/clients/${encodeURIComponent(l.record)}` : ["orders", "bookings", "clientProjects"].includes(l.area) ? `#/${l.area}/${encodeURIComponent(l.record)}` : "";

export async function render(view) {
  let size = 100, area = "", q = "", list = [], more = false;
  view.innerHTML = `
    <p class="muted" style="margin-top:0">Important changes made by admins, and payments reported by Paystack. Nobody can edit or delete an entry here.</p>
    <div class="toolbar"><label class="search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="ad-q" type="search" aria-label="Search the audit log" placeholder="Search person, record or value…"></label>
      <select id="ad-area" class="input" aria-label="Show" style="width:auto"><option value="">Everything</option>${Object.entries(AREAS).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></div>
    <div id="ad-signins"></div><div class="card" id="ad-list"></div>`;
  const load = async () => {
    const [mine, server, hq] = await Promise.all([
      fb.getDocs(fb.query(fb.collection(fb.db, "adminLog"), fb.orderBy("ts", "desc"), fb.limit(size))),
      fb.getDocs(fb.query(fb.collection(fb.db, "auditLog"), fb.orderBy("at", "desc"), fb.limit(size))),
      fb.getDocs(fb.query(fb.collection(fb.db, "hqLog"), fb.orderBy("at", "desc"), fb.limit(size))).catch(() => ({ docs: [], size: 0 }))
    ]);
    more = mine.size === size || server.size === size || hq.size === size;
    list = [...mine.docs.map(d => ({ ...d.data(), at: d.data().ts?.toMillis?.() || Date.now() })),
      ...hq.docs.map(d => { const l = d.data(); return { by: l.by, at: Date.parse(l.at?.toDate ? l.at.toDate() : l.at), action: "visit", area: "hq", record: "", text: "Opened HQ", changes: [] }; }),
      ...server.docs.map(d => { const l = d.data(); return { by: l.by, at: Date.parse(l.at?.toDate ? l.at.toDate() : l.at), action: "paystack", area: "paystack", record: l.invoice, text: `${l.number || "Invoice"}: ${l.text}`, changes: [] }; })].sort((a, b) => b.at - a.at);
  };
  const paint = () => {
    const hits = list.filter(l => (!area || l.area === area) && (!q || JSON.stringify([l.by, l.text, l.label, l.changes]).toLowerCase().includes(q)));
    $("#ad-list").innerHTML = (hits.length ? `<ul class="audit">${hits.map(l => `<li><span class="pay-dot"><i class="fa-solid ${ICON[l.action] || "fa-pen"}" aria-hidden="true"></i></span><div class="grow">
        <b>${link(l) && l.action !== "deleted" ? `<a href="${link(l)}">${esc(l.text)}</a>` : esc(l.text)}</b><small>${esc(l.by)} · ${when(l.at)}</small>
        ${l.changes?.length ? `<details><summary>${l.changes.length} value${l.changes.length === 1 ? "" : "s"} ${l.action === "created" ? "set" : "changed"}</summary><div class="table-wrap" tabindex="0" role="region" aria-label="Values before and after"><table class="table"><thead><tr><th scope="col">What</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>${l.changes.map(c => `<tr><td>${esc(FIELD(c.field))}</td><td>${esc(c.from || "–")}</td><td>${esc(c.to || "–")}</td></tr>`).join("")}</tbody></table></div></details>` : ""}</div></li>`).join("")}</ul>`
      : emptyState("fa-solid fa-clock-rotate-left", list.length ? "Nothing matches." : "Nothing recorded yet. Changes appear here from now on.")) + (more ? '<button class="btn btn-ghost btn-sm" id="ad-more" style="margin-top:12px">Load older entries</button>' : "");
  };
  await load(); paint();
  $("#ad-q").addEventListener("input", e => { q = e.target.value.trim().toLowerCase(); paint(); });
  $("#ad-area").addEventListener("change", e => { area = e.target.value; paint(); });
  view.addEventListener("click", async e => { if (e.target.closest("#ad-more")) { size += 200; await load(); paint(); } });
  // Opening this page answers the sign-in alerts.
  fb.getDocs(fb.query(fb.collection(fb.db, "signinAlerts"), fb.where("bell", "==", true))).then(s => {
    if (s.empty || !view.isConnected) return;
    $("#ad-signins").innerHTML = `<div class="callout warn" style="margin-bottom:14px"><i class="fa-solid fa-user-lock" aria-hidden="true"></i><div><b>Sign-in alerts</b>${s.docs.map(d => d.data()).map(a => `<br>${a.kind === "recovered" ? `A recovery code was used for ${esc(a.email)}` : `${Number(a.count)} failed sign-ins for ${esc(a.email)}${a.country ? ` from ${esc(a.country)}` : ""}`}, ${when(Date.parse(a.lastAt))}`).join("")}<br><span class="small">If this wasn't you, change your password and check that two-step sign-in is on.</span></div></div>`;
    s.docs.forEach(d => fb.updateDoc(d.ref, { bell: false }).catch(() => { }));
  }).catch(() => { });
}
