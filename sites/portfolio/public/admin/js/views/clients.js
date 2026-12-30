// Admin: client-portal accounts with their bookings, quotes, projects and chat.
import { $, can, fb, esc, fmtDate, emptyState, downloadCsv, exportData, canExport, testData, setTestAccount, TEST_BADGE, toast } from "../core.js";
import { timeAgo, initials, hueFrom, orderTitle, toDate } from "/assets/js/utils.js";
import { interestLabel, LEAD_HOURS } from "/assets/js/leads.js";
import { canLeads, activeIds, loadFlags, setStudent, ticks, tick, followUp, STUDENT_BADGE } from "../leads.js";
import { canRemove, removeAccount } from "../remove-account.js";

const OWNER = "profjero947@gmail.com";
const joined = u => toDate(u.createdAt)?.getTime() || 0;
export async function render(view, { params }) {
  const flagged = loadFlags().catch(() => ({})), staffed = fb.getDocs(fb.collection(fb.db, "admins")).then(s => s.docs.map(d => d.id.toLowerCase())).catch(() => []);
  const [users, bookings, orders, projects] = await Promise.all(["users", "bookings", "orders", "clientProjects"].map(c => fb.getDocs(fb.collection(fb.db, c)).then(s => s.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => [])));
  const mine = (list, u) => list.filter(x => x.uid === u.id || (u.email && String(x.email || "").toLowerCase() === String(u.email).toLowerCase()));
  // Guests who booked without an account are clients too.
  const guestEmails = [...new Set([...bookings, ...orders].filter(x => !x.uid).map(x => String(x.email || "").toLowerCase()))].filter(e => e && !users.some(u => String(u.email || "").toLowerCase() === e));
  const guests = guestEmails.map(email => { const any = [...bookings, ...orders].find(x => String(x.email).toLowerCase() === email); return { id: "", email, name: any?.name || email, phone: any?.phone || "", company: any?.company || "", guest: true }; });
  const people = [...users, ...guests].map(u => ({ ...u, b: mine(bookings, u), o: mine(orders, u), p: mine(projects, u) }))
    .sort((a, b) => (b.b.length + b.o.length + b.p.length) - (a.b.length + a.o.length + a.p.length));
  const test = await testData(true); people.forEach(u => { u.test = test.isTest({ email: u.email }); });
  const flags = await flagged, staff = [OWNER, ...await staffed]; people.forEach(u => { u.flags = flags[u.id] || {}; });
  // Leads: accounts (not guests, tests, students or admins) with nothing at all. Only those without a booking, quote or project need a closer look.
  const maybe = u => !u.guest && !u.test && !u.flags.student && !u.b.length && !u.o.length && !u.p.length && !staff.includes(String(u.email || "").toLowerCase());
  let quiet = null;
  if (canLeads()) try { const some = people.filter(maybe), active = await activeIds(some); quiet = new Set(some.filter(u => !active.has(u.id)).map(u => u.id)); } catch (e) { console.warn("[leads]", e.message); }
  const isLead = u => !!quiet?.has(u.id) && maybe(u), students = () => people.filter(u => u.flags.student && !u.test);
  const real = { users: people.filter(u => !u.guest && !u.test && !u.flags.student).length, guests: guests.filter(u => !test.isTest(u)).length }, tests = people.filter(u => u.test).length;
  let q = "", show = params[0] === "leads" && quiet ? "leads" : params[0] === "students" ? "students" : "all", newest = true;

  if (params[0] && !["leads", "students"].includes(params[0])) {
    const u = people.find(x => x.id === params[0] || x.email === decodeURIComponent(params[0]));
    if (u) { detail(view, u, isLead); if (params[1] === "follow" && u.id) followUp(u, () => detail.paint()); return; }
  }
  view.innerHTML = `
    <div class="toolbar"><label class="search"><i class="fa-solid fa-magnifying-glass"></i><input id="cl-q" type="search" placeholder="Search clients…"></label>
      <span class="muted small">${real.users} account${real.users === 1 ? "" : "s"} · ${real.guests} guest${real.guests === 1 ? "" : "s"}${students().length || tests ? ` · not counted: ${[students().length ? `${students().length} student${students().length === 1 ? "" : "s"}` : "", tests ? `${tests} test` : ""].filter(Boolean).join(", ")}` : ""}</span><span class="spacer"></span>
      <a class="btn btn-primary btn-sm" href="#/clientProjects" ${can("projects") ? "" : "hidden"}><i class="fa-solid fa-plus"></i> New client project</a>
      ${canExport() ? '<button class="btn btn-ghost btn-sm" id="cl-csv"><i class="fa-solid fa-file-csv"></i> Export</button>' : ""}</div>
    <div class="ld-bar"><div class="pill-tabs" id="cl-tabs" role="group" aria-label="Show"></div>
      <label class="ld-sort" id="cl-sort" hidden>Sign-up date <select class="input"><option value="new">Newest first</option><option value="old">Oldest first</option></select></label></div>
    <div id="cl-table"></div>`;
  const has = u => !q || `${u.name} ${u.email} ${u.company} ${u.phone} ${interestLabel(u.interest)}`.toLowerCase().includes(q);
  const paintLeads = () => {
    const list = people.filter(u => isLead(u) && has(u)).sort((a, b) => (newest ? 1 : -1) * (joined(b) - joined(a)));
    $("#cl-table").innerHTML = `<p class="muted small">Signed up, but no booking, quote, project, invoice or message yet. You're alerted ${LEAD_HOURS} hours after each sign-up.</p>` + (list.length ? `<ul class="ld-list">${list.map(u => `<li class="card ld">
        <div class="ld-who"><a href="#/clients/${esc(u.id)}"><b>${esc(u.name || u.email)}</b></a><small>${esc(u.email || "")}${u.phone ? ` · ${esc(u.phone)}` : ""}</small></div>
        <div class="ld-info"><span>${u.interest ? esc(interestLabel(u.interest)) : '<span class="muted">No interest chosen</span>'}</span><small>Signed up ${joined(u) ? `${esc(fmtDate(u.createdAt))} (${esc(timeAgo(u.createdAt))})` : "on an unknown date"}</small></div>
        ${ticks(u)}<button type="button" class="btn btn-ghost btn-sm" data-follow="${esc(u.id)}"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Follow up<span class="sr-only"> with ${esc(u.name || u.email)}</span></button></li>`).join("")}</ul>`
      : emptyState("fa-regular fa-circle-check", q ? "No lead matches your search." : "No leads. Everyone who signed up has been in touch."));
  };
  const paint = () => {
    $("#cl-tabs").innerHTML = [["all", "All", people.length], ...(quiet ? [["leads", "Leads", people.filter(isLead).length]] : []), ["students", "Students", students().length]].map(([k, l, n]) => `<button type="button" class="${show === k ? "active" : ""}" aria-pressed="${show === k}" data-show="${k}">${l}<span>${n}</span></button>`).join("");
    $("#cl-sort").hidden = show !== "leads";
    if (show === "leads") return paintLeads();
    const list = people.filter(u => has(u) && (show !== "students" || u.flags.student && !u.test));
    $("#cl-table").innerHTML = list.length ? `<div class="table-wrap" tabindex="0" role="region" aria-label="Table, scrolls sideways"><table class="table"><thead><tr><th>Client</th><th>Contact</th><th>Bookings</th><th>Quotes</th><th>Projects</th><th>Joined</th></tr></thead><tbody>
      ${list.map(u => `<tr data-open="${esc(u.id || u.email)}" style="cursor:pointer">
        <td class="t-title"><div style="display:flex;gap:10px;align-items:center"><span class="avatar avatar-fallback" style="--h:${hueFrom(u.email)};width:34px;height:34px;font-size:.75rem">${esc(initials(u.name))}</span><div>${esc(u.name || "")}${u.guest ? ' <span class="status">guest</span>' : ""}${u.test ? ` ${TEST_BADGE}` : ""}${u.flags.student ? ` ${STUDENT_BADGE}` : ""}<small>${esc(u.company || "")}</small></div></div></td>
        <td class="small">${esc(u.email || "")}<br>${esc(u.phone || "")}</td><td>${u.b.length}</td><td>${u.o.length}</td><td>${u.p.length}</td><td class="small">${u.createdAt ? fmtDate(u.createdAt) : "—"}</td></tr>`).join("")}</tbody></table></div>`
      : emptyState("fa-solid fa-users", show === "students" ? "No students yet. Open an account and choose “Mark as student”." : "No clients yet. People who book, request quotes or create a portal account appear here.");
  };
  paint();
  $("#cl-q").addEventListener("input", e => { q = e.target.value.toLowerCase(); paint(); });
  $("#cl-csv")?.addEventListener("click", () => exportData("the client list", people.length, () => downloadCsv("clients.csv", people.map(({ b, o, p, photo, flags: f, ...u }) => ({ ...u, interest: interestLabel(u.interest), student: !!f.student, followedUp: (f.followUps || []).map(x => x.at.slice(0, 10)).join(", "), bookings: b.length, quotes: o.length, projects: p.length })))));
  $("#cl-sort select").onchange = e => { newest = e.target.value === "new"; paint(); };
  view.addEventListener("click", async e => {
    const s = e.target.closest("[data-show]"), t = e.target.closest("[data-tick]"), f = e.target.closest("[data-follow]"), of = id => people.find(u => u.id === id);
    if (s) { show = s.dataset.show; history.replaceState(null, "", show === "all" ? "#/clients" : `#/clients/${show}`); paint(); $(`[data-show="${show}"]`, view).focus(); }
    if (t) { t.disabled = true; await tick(of(t.dataset.tick), +t.dataset.n); paint(); }
    if (f) followUp(of(f.dataset.follow), paint);
  });
  view.addEventListener("click", e => { const r = e.target.closest("[data-open]"); if (r) location.hash = `#/clients/${encodeURIComponent(r.dataset.open)}`; });
}

function detail(view, u, isLead) {
  view.addEventListener("click", async e => {
    const t = e.target.closest("[data-test]");
    if (t) {
      t.disabled = true;
      try { await setTestAccount(u.email, !u.test); u.test = !u.test; toast(u.test ? "Marked as test. It no longer counts anywhere." : "No longer marked as test"); view.replaceChildren(); detailHtml(); } catch (err) { t.disabled = false; toast(err.message, "error"); }
      return;
    }
    const st = e.target.closest("[data-student]"), tk = e.target.closest("[data-tick]");
    if (st) { st.disabled = true; try { await setStudent(u, !u.flags.student); toast(u.flags.student ? "Marked as student. Left out of leads and client counts." : "No longer marked as a student"); } catch (err) { toast(err.message, "error"); } return detailHtml(); }
    if (tk) { tk.disabled = true; await tick(u, +tk.dataset.n); return detailHtml(); }
    if (e.target.closest("[data-follow]")) return followUp(u, detailHtml);
    const rm = e.target.closest("[data-remove]");
    if (rm) { rm.disabled = true; removeAccount(u, () => { location.hash = u.flags.student ? "#/clients/students" : "#/clients"; }).finally(() => { rm.disabled = false; }); return; }
    if (!e.target.closest("[data-new-invoice]")) return;
    sessionStorage.setItem("pj_invoice_prefill", JSON.stringify({ uid: u.id || null, clientName: u.name || "", email: u.email, clientPhone: u.phone || "", clientCompany: u.company || "" }));
    location.hash = "#/invoices/new";
  });
  const row = (r, col) => `<a class="list-item" href="#/${col}/${esc(r.id)}" style="color:inherit"><div class="grow"><div class="title">${esc(col === "bookings" ? r.service : col === "orders" ? orderTitle(r) : r.title)}</div><div class="sub">${esc(r.ref || "")} ${col === "bookings" ? `· ${fmtDate(r.date)} ${esc(r.time)}` : col === "clientProjects" ? `· ${Number(r.progress) || 0}%` : r.quoteAmount ? `· GH₵ ${Number(r.quoteAmount).toLocaleString()}` : ""}</div></div><span class="status ${esc(r.status)}">${esc(r.status || "")}</span></a>`;
  const wa = String(u.phone || "").replace(/\D/g, "").replace(/^0/, "233");
  const detailHtml = () => { view.innerHTML = `
    <div class="toolbar"><a class="btn btn-ghost btn-sm" href="#/clients"><i class="fa-solid fa-arrow-left"></i> All clients</a></div>
    <div class="card"><div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
      <span class="avatar avatar-fallback" style="--h:${hueFrom(u.email)};width:64px;height:64px;font-size:1.3rem">${esc(initials(u.name))}</span>
      <div style="flex:1;min-width:200px"><h2 style="margin:0">${esc(u.name || u.email)} ${u.guest ? '<span class="status">guest</span>' : ""}${u.test ? TEST_BADGE : ""}${u.flags.student ? ` ${STUDENT_BADGE}` : ""}</h2><p class="muted" style="margin:0">${[u.company, u.email, u.phone].filter(Boolean).map(esc).join(" · ")}</p>${u.interest ? `<p class="small" style="margin:4px 0 0">Interested in: <b>${esc(interestLabel(u.interest))}</b></p>` : ""}</div>
      <div class="btn-row"><a class="btn btn-ghost btn-sm" href="mailto:${esc(u.email)}"><i class="fa-solid fa-envelope"></i> Email</a>${wa ? `<a class="btn btn-ghost btn-sm" href="https://wa.me/${wa}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>` : ""}${u.id ? `<a class="btn btn-primary btn-sm" href="#/chat/${esc(u.id)}"><i class="fa-regular fa-comments"></i> Chat</a>` : ""}<button class="btn btn-ghost btn-sm" type="button" data-test><i class="fa-solid fa-flask" aria-hidden="true"></i> ${u.test ? "Not a test account" : "Mark as test"}</button>${u.id ? `<button class="btn btn-ghost btn-sm" type="button" data-student><i class="fa-solid fa-graduation-cap" aria-hidden="true"></i> ${u.flags.student ? "Not a student" : "Mark as student"}</button>` : ""}<button class="btn btn-ghost btn-sm" type="button" data-new-invoice><i class="fa-solid fa-file-invoice-dollar"></i> New invoice</button></div>
    </div></div>
    ${isLead(u) || u.flags.followUps?.length ? `<div class="card ld-card"><div><h3>${isLead(u) ? "No activity yet" : "Follow-ups"}</h3><p class="muted small">${isLead(u) ? `Signed up ${joined(u) ? timeAgo(u.createdAt) : "a while ago"}. No booking, quote, project, invoice or message.` : u.flags.student ? "Tagged as a student, so no longer a lead." : "Dates you followed up with this client."}</p></div>${ticks(u)}${isLead(u) ? '<button type="button" class="btn btn-primary btn-sm" data-follow><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Follow up on WhatsApp</button>' : ""}</div>` : ""}
    <div class="grid-2" style="margin-top:18px">
      <div class="card"><div class="card-head"><h3>Bookings (${u.b.length})</h3></div><div class="list">${u.b.map(r => row(r, "bookings")).join("") || '<p class="muted small">None</p>'}</div></div>
      <div class="card"><div class="card-head"><h3>Quotes & orders (${u.o.length})</h3></div><div class="list">${u.o.map(r => row(r, "orders")).join("") || '<p class="muted small">None</p>'}</div></div>
    </div>
    <div class="card" style="margin-top:18px"><div class="card-head"><h3>Projects (${u.p.length})</h3><a class="btn btn-primary btn-sm" href="#/clientProjects">Manage client projects</a></div><div class="list">${u.p.map(r => row(r, "clientProjects")).join("") || `<p class="muted small">No projects yet. Create one under Client projects using <b>${esc(u.email)}</b>.</p>`}</div></div>
    ${canRemove(u) ? `<div class="card" style="margin-top:18px;display:flex;gap:14px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px"><h3>Remove account</h3><p class="muted small" style="margin:0">Deletes their Hub sign-in and client records. Not possible once there is an invoice, payment or project.</p></div><button type="button" class="btn btn-ghost btn-sm danger-text" data-remove><i class="fa-solid fa-user-xmark" aria-hidden="true"></i> Remove account</button></div>` : ""}`;
  };
  detail.paint = detailHtml;
  detailHtml();
}
