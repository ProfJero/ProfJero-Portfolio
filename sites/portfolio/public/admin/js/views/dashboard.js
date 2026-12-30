// Dashboard. Two views with a switch: Business (money, quotes, projects, bookings) and Website
// (visits, top pages, articles, messages). "Needs your attention" stays on top of both. Each view
// loads only its own records, and an admin sees only the areas they may use.
import { fb, esc, num, emptyState, state, firstName, can, testData } from "../core.js";
import { timeAgo, compact, toDate, stageKey } from "/assets/js/utils.js";
import { onAlerts, alertRow, dismiss, watched } from "../alerts.js";
import { visitDays, visitStats, topPages, businessStats, isoDay, METHODS } from "../numbers.js";

const safe = p => p.catch(() => null);
const rows = s => (s?.docs || []).map(d => ({ id: d.id, ...d.data() }));
const cedi = n => `GH₵ ${(Number(n) || 0).toLocaleString("en-GH", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const day = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
let off = null;
export function destroy() { off?.(); off = null; }

/** "▲ 12%", "New", or nothing: never a percentage that means nothing (see compare() in numbers.js). */
const trend = t => t.kind === "new" ? '<b class="tr-up">New</b>' : t.pct === null || t.kind === "none" ? "" : t.kind === "same" ? "<b>No change</b>" : `<b class="tr-${t.kind}">${t.kind === "up" ? "▲" : "▼"} ${t.pct}%</b>`;
const kpi = (show, c, icon, label, value, sub) => show ? `<div class="kpi" style="--c:${c}"><i class="${icon}" aria-hidden="true"></i><small>${label}</small><strong>${value}</strong><span>${sub}</span></div>` : "";

export function barChart(list, { label, name = d => d.date.slice(8) + "/" + d.date.slice(5, 7), value = d => d.visits, say = String, every = 2 } = {}) {
  const w = 700, h = 220, pad = 44, bw = (w - pad - 8) / list.length;
  const max = Math.max(5, ...list.map(value)), y = v => h - 28 - (Math.max(0, v) / max) * (h - 44);
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}: ${list.map(d => `${name(d)} ${say(value(d))}`).join(", ")}">
    ${[0, max / 2, max].map(t => `<line class="grid-line" x1="${pad}" x2="${w - 8}" y1="${y(t)}" y2="${y(t)}"/><text x="${pad - 6}" y="${y(t) + 4}" text-anchor="end">${compact(Math.round(t))}</text>`).join("")}
    ${list.map((d, i) => `<g><rect class="bar-rect" x="${pad + i * bw + 3}" y="${y(value(d))}" width="${Math.max(2, bw - 6)}" height="${Math.max(0, h - 28 - y(value(d)))}" rx="4"><title>${name(d)}: ${say(value(d))}</title></rect>
      ${i % every === 0 ? `<text x="${pad + i * bw + bw / 2}" y="${h - 8}" text-anchor="middle">${name(d)}</text>` : ""}</g>`).join("")}
  </svg>`;
}

// ============================ BUSINESS ============================
async function loadBusiness() {
  const col = c => fb.collection(fb.db, c), since = fb.Timestamp.fromMillis(Date.now() - 90 * 864e5);
  const [invoices, orders, waitlist, test] = await Promise.all([
    can("invoices") ? safe(fb.getDocs(fb.query(col("invoices"), fb.limit(2000)))) : null,
    can("requests") ? safe(fb.getDocs(fb.query(col("orders"), fb.where("createdAt", ">=", since)))) : null,
    can("messages") ? safe(fb.getDocs(fb.query(col("messages"), fb.where("service", "==", "Waitlist")))) : null,
    testData()
  ]);
  return { invoices: rows(invoices), orders: rows(orders), waitlist: rows(waitlist), accounts: test.list };
}
function business(d) {
  // Bookings, open quotes and projects are already open for the alerts, so they cost nothing more here.
  const live = watched(), orders = [...new Map([...d.orders, ...live.orders].map(o => [o.id, o])).values()];
  const s = businessStats({ ...d, orders, projects: live.projects, bookings: live.bookings, stageKey });
  const versus = (p, word) => `${trend(p.trend)} ${cedi(p.before)} by ${day(p.beforeTo)}${word}`;
  const online = s.methods.online, all = online + s.methods.momo + s.methods.other, share = v => all > 0 ? Math.max(0, Math.round((v / all) * 100)) : 0;
  return `
    <div class="kpis" style="margin-top:18px">
      ${kpi(can("invoices"), "#16A34A", "fa-solid fa-circle-check", "Paid this month", cedi(s.month.value), `${versus(s.month, " last month")}<br><a href="#/invoices/show/month">See these payments</a>`)}
      ${kpi(can("invoices"), "#0A60EE", "fa-solid fa-chart-line", "Paid this year", cedi(s.year.value), `${versus(s.year, " last year")}<br><a href="#/reports">Yearly report</a>`)}
      ${kpi(can("invoices"), "#0D9488", "fa-solid fa-sack-dollar", "Outstanding", cedi(s.outstanding.value), `<a href="#/invoices/show/unpaid">${plural(s.outstanding.count, "unpaid invoice")}</a>`)}
      ${kpi(can("invoices"), "#D92D20", "fa-solid fa-triangle-exclamation", "Overdue", cedi(s.overdue.value), `<a href="#/invoices/show/overdue">${plural(s.overdue.count, "overdue invoice")}</a>`)}
      ${kpi(can("requests") || can("invoices"), "#7C3AED", "fa-solid fa-file-signature", "Quotes waiting", num(s.quotes.prepare + s.quotes.waiting), `<a href="#/orders">${num(s.quotes.prepare)} to prepare</a> · ${num(s.quotes.waiting)} with the client`)}
      ${kpi(can("requests") || can("invoices"), "#7C3AED", "fa-solid fa-percent", "Quotes accepted", s.quotes.share === null ? "—" : `${s.quotes.share}%`, s.quotes.share === null ? "No quotes sent in the last 90 days" : `${num(s.quotes.accepted)} of ${num(s.quotes.sent)} sent in the last 90 days`)}
      ${kpi(can("projects"), "#0891B2", "fa-solid fa-bars-progress", "Active projects", num(s.projects.active), `<a href="#/clientProjects">${plural(s.projects.approvals.length, "milestone")} awaiting approval</a>`)}
      ${kpi(can("requests"), "#0A60EE", "fa-regular fa-calendar-check", "Bookings, next 7 days", num(s.bookings.length), '<a href="#/bookings">Manage bookings</a>')}
      ${kpi(can("messages"), "#B45309", "fa-regular fa-bell", "Waitlist sign-ups", num(s.waitlist.all), `<a href="#/messages/waitlist">Nourish ${num(s.waitlist.nourish)} · Agro ${num(s.waitlist.agro)}</a>`)}
    </div>
    <div class="grid-2" style="margin-top:18px">
      ${can("invoices") ? `<div class="card"><div class="card-head"><h3>How clients paid this month</h3><span class="muted small">${cedi(all)}</span></div>
        ${Object.entries(METHODS).map(([k, l]) => `<div class="split-row"><span>${l}</span><b>${cedi(s.methods[k])}</b><span class="split-bar" aria-hidden="true"><i style="width:${share(s.methods[k])}%"></i></span></div>`).join("")}</div>` : ""}
      ${can("requests") ? `<div class="card"><div class="card-head"><h3>Bookings coming up</h3><a class="small" href="#/bookings">All bookings</a></div><div class="list">${s.bookings.slice(0, 5).map(b => `<a class="list-item" href="#/bookings/${esc(b.id)}" style="color:inherit"><div class="grow"><div class="title">${esc(b.service)}</div><div class="sub">${esc(b.name)} · ${day(b.date)} at ${esc(b.time || "")}</div></div><span class="status ${esc(b.status)}">${esc(b.status)}</span></a>`).join("") || '<p class="muted small" style="margin:0">Nothing booked for the next 7 days.</p>'}</div></div>` : ""}
      ${can("projects") ? `<div class="card"><div class="card-head"><h3>Waiting for the client's approval</h3><a class="small" href="#/clientProjects">All projects</a></div><div class="list">${s.projects.approvals.slice(0, 5).map(({ project: p, stage }) => `<a class="list-item" href="#/clientProjects/${esc(p.id)}" style="color:inherit"><div class="grow"><div class="title">${esc(stage.name)}</div><div class="sub">${esc(p.title)} · ${esc(p.clientName || p.email || "")}</div></div></a>`).join("") || '<p class="muted small" style="margin:0">No milestones are waiting.</p>'}</div></div>` : ""}
    </div>
    <p class="muted small" style="margin:14px 0 0">Paid figures count money received, less refunds, and leave out anything marked as test. Months and years are compared up to the same day.</p>`;
}

// ============================ WEBSITE ============================
async function loadWebsite() {
  const days = visitDays(), month = isoDay().slice(0, 7), col = c => fb.collection(fb.db, c);
  const [site, hub, daily, first, pages, posts, msgs, subs] = await Promise.all([
    safe(fb.getDoc(fb.doc(fb.db, "stats", "site"))), safe(fb.getDoc(fb.doc(fb.db, "stats", "hub"))),
    safe(fb.getDocs(fb.query(col("stats_daily"), fb.where("date", ">=", days[0])))),
    safe(fb.getDocs(fb.query(col("stats_daily"), fb.orderBy("date"), fb.limit(1)))),
    safe(fb.getDocs(fb.query(col("stats_pages"), fb.where("month", "==", month), fb.limit(300)))),
    can("blog") ? safe(fb.getDocs(col("posts"))) : null,
    can("messages") ? safe(fb.getDocs(fb.query(col("messages"), fb.orderBy("createdAt", "desc"), fb.limit(6)))) : null,
    can("messages") ? safe(fb.getCountFromServer(col("subscribers"))) : null
  ]);
  return {
    portfolio: site?.data()?.visits || 0, hub: hub?.data()?.visits || 0, pages: rows(pages), posts: rows(posts), msgs: rows(msgs), subs: subs?.data().count,
    visits: visitStats({ daily: Object.fromEntries(rows(daily).map(d => [d.id, d.visits || 0])), totals: [site?.data()?.visits, hub?.data()?.visits], firstDay: first?.docs[0]?.id || "" })
  };
}
function website(d) {
  const v = d.visits, sum = k => d.posts.reduce((t, p) => t + (p[k] || 0), 0), pages = topPages(d.pages), most = pages[0]?.visits || 1;
  const week = v.trend.kind === "none" ? "Both websites" : v.trend.pct === null && v.trend.kind !== "new" ? `Full weeks: ${num(v.fullWeek)}, before that ${num(v.weekBefore)}` : `${trend(v.trend)} comparing full weeks`;
  return `
    <div class="kpis" style="margin-top:18px">
      ${kpi(true, "var(--brand)", "fa-solid fa-calendar-day", "Visits today", num(v.today), "So far, both websites")}
      ${kpi(true, "var(--brand)", "fa-solid fa-calendar-week", "This week (last 7 days)", num(v.week), week)}
      ${kpi(true, "var(--brand)", "fa-regular fa-calendar", "Last 14 days", num(v.fortnight), "Shown in the chart")}
      ${kpi(true, "var(--brand)", "fa-solid fa-users", "All time", num(v.all), `Portfolio ${num(d.portfolio)} · Hub ${num(d.hub)}`)}
      ${kpi(can("messages"), "#B45309", "fa-solid fa-inbox", "Unread messages", num(state.unread), '<a href="#/messages">Open inbox</a>')}
      ${kpi(can("messages"), "#0891B2", "fa-solid fa-envelope-open-text", "Subscribers", num(d.subs), '<a href="#/subscribers">View list</a>')}
      ${kpi(can("blog"), "#7C3AED", "fa-regular fa-eye", "Article views", compact(sum("views")), `${d.posts.filter(p => p.status === "published").length} published · ${compact(sum("likes"))} likes`)}
    </div>
    <p class="muted small" style="margin:12px 0 0">A visit is one browsing session. Someone who comes back later counts again, and opening several pages in one session counts once. These aren't page views or unique people.</p>
    <div class="grid-2" style="margin-top:18px">
      <div class="card"><div class="card-head"><h3>Visits, last 14 days</h3><span class="muted small">${num(v.fortnight)} visits</span></div>${barChart(v.series, { label: "Visits per day" })}</div>
      <div class="card"><div class="card-head"><h3>Top pages this month</h3><span class="muted small">Visits that opened the page</span></div>
        ${pages.map(p => `<div class="split-row"><span class="split-name">${esc(p.path === "/" ? "Home page" : p.path)} <small class="muted">${p.site === "hub" ? "Hub" : "Portfolio"}</small></span><b>${num(p.visits)}</b><span class="split-bar" aria-hidden="true"><i style="width:${Math.round((p.visits / most) * 100)}%"></i></span></div>`).join("") || '<p class="muted small" style="margin:0">Pages are counted from now on. The first ones appear after the next visits.</p>'}</div>
      ${can("blog") ? `<div class="card"><div class="card-head"><h3>Top articles</h3><a class="small" href="#/posts">All posts</a></div>
        <div class="list">${[...d.posts].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5).map(p => `
          <a class="list-item" href="#/posts/${encodeURIComponent(p.id)}" style="color:inherit"><div class="grow"><div class="title">${esc(p.title)}</div><div class="sub">${plural(p.views || 0, "view")} · ${plural(p.likes || 0, "like")} · ${plural(p.commentCount || 0, "comment")}</div></div></a>`).join("") || emptyState("fa-regular fa-file-lines", "No posts yet.")}</div></div>` : ""}
      ${can("messages") ? `<div class="card"><div class="card-head"><h3>Latest messages</h3><a class="small" href="#/messages">Inbox</a></div>
        <div class="list">${d.msgs.map(m => `
          <a class="list-item" href="#/messages/${esc(m.id)}" style="color:inherit"><div class="grow"><div class="title">${m.status === "new" ? '<span class="status new" style="margin-right:6px">New</span>' : ""}${esc(m.name)} <span class="muted small">· ${esc(m.service || m.subject || "General")}</span></div><div class="sub">${esc(m.message)}</div></div><span class="muted small">${timeAgo(m.createdAt)}</span></a>`).join("") || emptyState("fa-solid fa-inbox", "No messages yet.")}</div></div>` : ""}
    </div>`;
}

// ============================ PAGE ============================
const KEY = "pj_dashboard_view";
export async function render(view, { name } = {}) {
  if (name === "visits") { view.innerHTML = website(await loadWebsite()); return; }   // the Website view as a page of its own
  const work = ["invoices", "requests", "projects", "clients", "messages", "chat"].some(can) || !can("visits"), both = work && can("visits");
  let tab = "business", shown = "", loaded = {};
  try { tab = localStorage.getItem(KEY) || tab; } catch { }
  if (!both || !["business", "website"].includes(tab)) tab = work ? "business" : "website";
  const now = new Date(), hour = now.getHours(), hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const actions = [
    can("invoices") && ["#/invoices/new", "fa-solid fa-file-invoice-dollar", "New invoice"],
    can("projects") && ["#/clientProjects", "fa-solid fa-bars-progress", "Client project"],
    can("chat") && ["#/chat", "fa-regular fa-comments", `Client chat${state.unreadChats ? ` (${state.unreadChats})` : ""}`],
    can("blog") && ["#/posts/new", "fa-solid fa-pen-nib", "New blog post"],
    can("portfolio") && ["#/projects", "fa-solid fa-briefcase", "Add portfolio project"]
  ].filter(Boolean);
  view.innerHTML = `
    <section class="hello-card">
      <div><p class="hello-date">${now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        <h2>${hello}, ${esc(firstName())} <span aria-hidden="true">👋</span></h2>
        <p class="muted">Signed in as <b>${esc(state.access.roleLabel)}</b>.</p></div>
      <div class="hello-actions">${actions.map(([h, i, l]) => `<a class="quick" href="${h}"><i class="${i}" aria-hidden="true"></i><span>${l}</span></a>`).join("")}</div>
    </section>
    ${both ? `<div class="view-switch" role="group" aria-label="Dashboard view"><button type="button" data-view="business"><i class="fa-solid fa-briefcase" aria-hidden="true"></i> Business</button><button type="button" data-view="website"><i class="fa-solid fa-globe" aria-hidden="true"></i> Website</button></div>` : ""}
    <div class="card attention" id="attention"><div class="card-head"><h3><i class="fa-regular fa-bell" style="color:var(--brand)" aria-hidden="true"></i> Needs your attention</h3><a class="small" href="#/alerts">All alerts &amp; thresholds</a></div><div id="att-list"></div></div>
    <div id="dash" aria-live="off"></div>`;
  const box = view.querySelector("#dash");
  const paint = () => {
    const d = loaded[tab]; if (!d || !view.isConnected) return;
    const html = tab === "business" ? business(d) : website(d);
    if (html !== shown) { shown = html; box.innerHTML = html; }
  };
  const show = async t => {
    tab = t; shown = ""; view.querySelectorAll("[data-view]").forEach(b => { b.classList.toggle("active", b.dataset.view === t); b.setAttribute("aria-pressed", String(b.dataset.view === t)); });
    if (!loaded[t]) { box.innerHTML = `<div class="kpis" style="margin-top:18px">${'<div class="kpi skeleton" style="height:110px"></div>'.repeat(4)}</div>`; loaded[t] = await (t === "business" ? loadBusiness() : loadWebsite()); }
    if (tab === t) paint();
  };
  off = onAlerts(list => {
    const att = view.querySelector("#att-list"); if (!att) return;
    att.innerHTML = list.length ? `<div class="alert-list">${list.slice(0, 6).map(a => alertRow(a)).join("")}</div>${list.length > 6 ? `<a class="btn btn-ghost btn-sm" href="#/alerts" style="margin-top:10px">See ${list.length - 6} more</a>` : ""}`
      : `<p class="all-good"><i class="fa-regular fa-circle-check" aria-hidden="true"></i> You're all caught up. Nothing needs your attention right now.</p>`;
    paint();
  });
  view.addEventListener("click", e => {
    const s = e.target.closest("[data-snooze]"); if (s) dismiss(s.dataset.snooze);
    const v = e.target.closest("[data-view]"); if (v) { try { localStorage.setItem(KEY, v.dataset.view); } catch { } show(v.dataset.view); }
  });
  await show(tab);
}
