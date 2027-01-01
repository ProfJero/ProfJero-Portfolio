// The HQ pages: overview, Connect, Hub and EduPro. The figures come from the Hub's server, which sends only what this
// person was given and checks that again every time. They are kept in this tab's memory for a minute, never stored.
import { $, esc, state, toast } from "../core.js";
import { hqCall } from "../hq-api.js";
import { money as pesewas } from "../finance-core.js";
import { whyText } from "./figures.js";
import { lock } from "./gate.js";

const ic = n => `<i class="fa-solid fa-${n}" aria-hidden="true"></i>`, num = n => Number(n || 0).toLocaleString("en-US");
const cedis = n => n === null || n === undefined ? "–" : `${n < 0 ? "− " : ""}GH₵ ${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, bare = n => cedis(n).replace("GH₵ ", "");
const row = (l, v, small = "") => `<div class="fx-row"><span>${esc(l)}${small ? ` <small>${esc(small)}</small>` : ""}</span><b>${v}</b></div>`;
const card = (title, body, extra = "") => `<section class="card"><div class="card-head"><h3>${title}</h3>${extra}</div>${body}</section>`;
const kpi = (c, i, l, v, s = "") => `<div class="kpi" style="--c:${c}">${ic(i)}<small>${l}</small><strong>${v}</strong><span>${esc(s)}</span></div>`;
const many = (n, one, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`;
const time = v => new Date(v).toLocaleString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).replace(" at ", ", ");
const hour = v => new Date(v).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" });
const monthOf = (d, n = 0) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
const soFar = d => `${+d.slice(8) > 1 ? `1–${+d.slice(8)}` : "1"} ${monthOf(d)}`;
const next = () => { const h = new Date().getUTCHours() * 60 + new Date().getUTCMinutes(); return h < 375 ? "06:15" : h < 1095 ? "18:15" : "06:15 tomorrow"; };
const CONNECT = "https://profjeroconnect.pages.dev", EDUPRO = "https://profjero-edupro.pages.dev";

let data = null, got = 0, span = "month";
addEventListener("pj:hq-lock", () => { data = null; });
async function load(path = "summary", body) {
  if (path === "summary" && data && Date.now() - got < 60e3) return data;
  data = await hqCall(path, body); got = Date.now(); return data;
}

export async function render(view, { name }) {
  const page = name.slice(3);
  const problem = e => {
    if (e.again) return lock();                                   // over 30 minutes since the last password: the server asks again
    if (e.status === 403) { data = null; state.access.hq = null; dispatchEvent(new Event("pj:hq-gone")); return; }
    view.innerHTML = `<div class="callout warn" role="alert">${ic("triangle-exclamation")}<div><b>HQ couldn't be loaded.</b> ${esc(e.message)} <button type="button" class="btn btn-ghost btn-sm" data-again>Try again</button></div></div>`;
    $("[data-again]", view).onclick = () => render(view, { name });
  };
  const paint = () => { if (view.isConnected) view.innerHTML = top(data, page) + (data.empty ? `<div class="callout">${ic("clock")}<div><b>No figures yet.</b> They are collected at 06:15 and 18:15${data.access.level === "manage" ? ", or press Refresh now" : ""}.</div></div>` : PAGES[page](data)); };
  try { await load(); } catch (e) { return problem(e); }
  paint();
  const act = async (b, path, body, done) => { b.disabled = true; try { await load(path, body); paint(); if (done) toast(done); $("#view [data-refresh]")?.focus(); } catch (e) { b.disabled = false; if (e.again || e.status === 403) problem(e); else toast(e.message, "error", 6000); } };
  view.addEventListener("click", e => {
    const r = e.target.closest("[data-refresh]"), h = e.target.closest("[data-handled]"), s = e.target.closest("[data-span]");
    if (r) { r.innerHTML = `${ic("rotate fa-spin")} Collecting…`; act(r, "refresh", {}, "Figures updated").finally(() => { if (r.isConnected) r.innerHTML = `${ic("rotate")} Refresh now`; }); }
    if (h) act(h, "handled", { id: h.dataset.handled }, "Hidden until it changes");
    if (s) { span = s.dataset.span; paint(); $(`[data-span="${span}"]`, view).focus(); }
  });
}

function top(d, page) {
  const one = page === "overview" ? null : d[page], at = one?.at || d.at, old = one?.old;
  return `<div class="hq-asof"><span class="${old ? "hq-old" : ""}">${ic(old ? "triangle-exclamation" : "clock")} ${at ? `${old ? "Couldn't be updated. Last figures: " : "As of "}${esc(time(at))}` : "Not collected yet"}${page === "overview" ? ` <small>· next at ${next()}</small>` : ""}</span>
    <span class="btn-row">${d.access.level === "manage" ? `<button type="button" class="btn btn-ghost btn-sm" data-refresh>${ic("rotate")} Refresh now</button>` : ""}<button type="button" class="btn btn-ghost btn-sm" data-hq-lock>${ic("lock")} Lock HQ</button></span></div>`;
}
const off = (d, name, what) => `<div class="callout">${ic("plug")}<div><b>${d.failed ? `${name} couldn't be reached.` : `${name} isn't connected yet.`}</b> ${what}</div></div>`;

// ---------- overview ----------
const BIZ = { connect: ["ProfJero Connect", "#0A60EE", "tower-broadcast"], hub: ["ProfJero Hub", "#7C3AED", "cubes"], edupro: ["ProfJero EduPro", "#0B7A5C", "graduation-cap"] };
function business(d, k) {
  const x = d[k], [name, c, i] = BIZ[k], head = `<header><span class="hq-ico" style="--c:${c}">${ic(i)}</span><h3>${name}</h3><a href="#/hq/${k}">Open<span class="sr-only"> ${name}</span></a></header>`, old = x.old ? `<p class="hq-old small">${ic("triangle-exclamation")} Last figures: ${esc(time(x.at))}</p>` : "";
  if (k === "edupro") return `<section class="card hq-biz">${head}<span class="hq-tag">Not a business yet</span>${x.off ? `<p class="muted">${x.failed ? "Couldn't be reached." : "Activity counts appear here once EduPro is connected."}</p>` : `<strong>${num(x.activeStudents)} <small>${x.activeStudents === 1 ? "student" : "students"} active this week</small></strong><p><b>${num(x.classes)}</b> ${x.classes === 1 ? "class" : "classes"} · <b>${num(x.coTeachers)}</b> co-teachers · <b>${num(x.liveClasses)}</b> live classes</p>${old}`}</section>`;
  if (x.off) return `<section class="card hq-biz">${head}<p class="muted">${x.failed ? `Couldn't be reached. ${esc(whyText(x))} The next try is automatic.` : "Not connected yet."}</p></section>`;
  if (!x.money) return `<section class="card hq-biz">${head}<p class="muted">Sales couldn't be read yet. ${esc(whyText(x))}</p></section>`;
  const m = x.money, max = Math.max(m.month || 0, m.last || 0, 1), bar = (v, cls) => `<i class="${cls}" style="width:${Math.max(v > 0 ? 2 : 0, Math.round((v || 0) / max * 100))}%;--c:${c}" aria-hidden="true"></i>`;
  return `<section class="card hq-biz">${head}<small class="muted">Money in, ${soFar(d.day)}</small><strong>${cedis(m.month)}</strong>
    <div class="hq-bars"><div><span>This month so far</span>${bar(m.month, "")}</div><div><span>${monthOf(d.day, -1)}, full month · ${cedis(m.last)}</span>${bar(m.last, "old")}</div></div>
    <p>${k === "connect" ? `Profit so far <b>${cedis(x.periods.month.total.profit)}</b> · ${many(x.periods.month.total.orders, "order")}` : `<b>${cedis(x.unpaid.value)}</b> unpaid on ${many(x.unpaid.count, "invoice")}`}</p>${old}</section>`;
}
const canOpen = h => h.startsWith("#/hq/") || state.access.owner || state.access.perms.has({ "#/invoices": "invoices", "#/bookings": "requests", "#/orders": "requests", "#/leads": "leads" }[h]) || h === "#/leads" && state.access.perms.has("clients");
function needs(d) {
  const l = d.attention, gap = d.connect?.alertsOff ? `<p class="muted small" style="margin:${d.attention.length ? "12px 0 0" : "0"}">Connect's alerts: not available right now, so something there may be missing.</p>` : "";
  return card("Needs attention", l.length ? `<ul class="hq-list">${l.map(x => `<li><span class="hq-ico" style="--c:${x.level === "danger" ? "#C4262C" : "#B45309"}">${ic(x.icon)}</span><span class="grow"><b>${esc(x.title)}</b><small>${x.biz === "hub" ? "Hub" : "Connect"}${x.note ? ` · ${esc(x.note)}` : ""}</small></span><span class="btn-row">${d.access.level === "manage" ? `<button type="button" class="btn btn-ghost btn-sm hq-tick" data-handled="${esc(x.id)}" title="Mark as handled">${ic("check")}<span class="sr-only">Mark as handled: ${esc(x.title)}</span></button>` : ""}${canOpen(x.href) ? `<a class="btn btn-ghost btn-sm" href="${x.href}">Open<span class="sr-only">: ${esc(x.title)}</span></a>` : ""}</span></li>`).join("")}</ul>${gap}` : gap || `<p class="muted" style="margin:0">${ic("circle-check")} Nothing needs attention.</p>`, l.length ? `<span class="status">${l.length}</span>` : "");
}
const bills = b => row("Bills due in 7 days", pesewas(b.amt), b.count ? many(b.count, "bill") : "");
function finance(d) {
  const link = state.access.finance ? '<a class="small" href="#/hq/business">Open Finance</a>' : "";
  return (d.business ? card("Business Finance", row("Business cash", pesewas(d.business.cash)) + bills(d.business.bills) + row("Prepaid wallets", pesewas(d.business.prepaid)) + (d.access.owner ? `<p class="muted small" style="margin:12px 0 0">${ic("lock")} Your personal money isn't shown on this page.</p>` : ""), link) : "")
    + (d.personal && !d.access.owner ? card("Personal Finance", d.personal.pots.map(p => row(p.label, pesewas(p.left))).join("") + row("Owed to the owner", pesewas(d.personal.owed)) + row("Owed by the owner", pesewas(d.personal.debts)) + bills(d.personal.bills), '<span class="status">Summary</span>') : "");
}
/** The Connect page comes in two parts, because Connect is asked for them separately. */
function sales(d, x) {
  const p = x.periods, m = p.month.total, l = p.last.total, month = monthOf(d.day, -1), names = { today: "Today", month: "This month", last: month }, s = p[span], line = (n, v) => `<tr><th scope="row">${n}</th><td>${bare(v.sales)}</td><td>${bare(v.profit)}</td><td>${num(v.orders)}</td></tr>`;
  return `<div class="kpis fx-kpis hq-kpis">${kpi("#0A60EE", "sack-dollar", "Sales this month", cedis(m.sales), `${month}: ${cedis(l.sales)}`)}${kpi("#16A34A", "chart-line", "Profit this month", cedis(m.profit), `${month}: ${cedis(l.profit)}`)}${kpi("#7C3AED", "cart-shopping", "Orders this month", num(m.orders), `Today: ${num(p.today.total.orders)}`)}${x.sms ? `${kpi("#0D9488", "comment-sms", "SMS units left", x.sms.left === null ? "Unknown" : num(x.sms.left), `Held by customers: ${x.sms.held === null ? "unknown" : num(x.sms.held)}`)}` : ""}</div>
    <div class="hq-wide ${x.wallets ? "" : "one"}">${card("By service", `<table class="hq-t"><thead><tr><th scope="col">${span === "month" ? soFar(d.day) : span === "today" ? soFar(d.day).replace(/^1–/, "") : month}</th><th scope="col">Sales</th><th scope="col">Profit</th><th scope="col">Orders</th></tr></thead><tbody>${line("Data", s.data)}${line("Checkers", s.checkers)}${line("Bulk SMS", s.sms)}</tbody><tfoot>${line("Total, GH₵", s.total)}</tfoot></table>
        <p class="muted small">SMS orders are top-ups. Data and checker sales count delivered orders. Paystack fees: ${cedis(s.fees)}.${x.incomplete ? " <b>Connect had too many orders to count them all, so these are a little low.</b>" : ""}</p>`, `<div class="fx-seg small" role="group" aria-label="Period">${Object.entries(names).map(([k, n]) => `<button type="button" data-span="${k}" aria-pressed="${k === span}">${n}</button>`).join("")}</div>`)}
      ${x.wallets ? wallets(x) : ""}</div>`;
}
const wallets = x => `${card("Provider wallets", x.wallets.map(w => `<div class="fx-row"><span>${esc(w.name)}${w.low ? ' <span class="status pending">Low</span>' : ""}</span><b class="${w.low ? "bad" : ""}">${w.balance === null ? "–" : w.unit === "GHS" ? cedis(w.balance) : `${num(w.balance)} units`}</b></div>`).join("") + (x.wallets[0]?.at ? `<p class="muted small">Balances saved by Connect at ${esc(hour(x.wallets[0].at))}.</p>` : ""))}`;
const known = n => n === null ? "Unknown" : num(n);
function status(x) {
  const tone = { error: ["#C4262C", "Serious", "circle-exclamation"], warning: ["#B45309", "Warning", "triangle-exclamation"], info: ["#0A60EE", "For information", "circle-info"] }, out = `<a class="small" href="${CONNECT}" target="_blank" rel="noopener noreferrer">Open Connect<span class="sr-only"> (opens another website)</span></a>`;
  return `${x.periods ? "" : `<div style="margin-bottom:18px">${wallets(x)}</div>`}<div class="hq-wide">${card("Alerts from Connect", x.alerts.length ? `<ul class="hq-list">${x.alerts.map(a => `<li><span class="hq-ico" style="--c:${tone[a.level][0]}">${ic(tone[a.level][2])}</span><span class="grow"><b>${esc(a.title)}</b><small>${tone[a.level][1]}</small></span></li>`).join("")}</ul>` : `<p class="muted" style="margin:0">${x.alertsOff ? "Alerts not available right now." : "No alerts."}</p>`, out)}
      ${card("Orders to watch", row("Held data orders", num(x.held.data)) + row("Held checker orders", num(x.held.checkers)) + row("Open data refunds", known(x.refunds.data)) + row("Open checker refunds", known(x.refunds.checkers)) + row("Refunds owed to you by providers", num(x.refunds.owed)))}</div>`;
}
const PAGES = {
  overview(d) {
    const has = ["connect", "hub", "edupro"].filter(k => d[k]), t = d.totals, sells = has.filter(k => k !== "edupro"), miss = t.month.missing.map(k => BIZ[k][0]), side = finance(d);
    return `${sells.length ? `<section class="fx-hero hq-hero"><small>Money in${sells.length > 1 ? " across your businesses" : ` at ${BIZ[sells[0]][0]}`}, ${soFar(d.day)}</small><strong>${cedis(t.month.value)}</strong><span>${monthOf(d.day, -1)}, full month: ${cedis(t.last.value)} · Yesterday: ${cedis(t.yesterday.value)}</span>${miss.length ? `<span>${miss.join(" and ")} isn't included yet.</span>` : ""}</section>` : ""}
      <div class="hq-biz-grid">${has.map(k => business(d, k)).join("")}</div>
      <div class="hq-wide ${side ? "" : "one"}">${needs(d)}${side ? `<div class="hq-side">${side}</div>` : ""}</div>
      <p class="muted small hq-foot">Money in is not profit. Connect counts delivered orders and paid SMS top-ups; the Hub counts payments received, less refunds.</p>`;
  },
  connect(d) {
    const x = d.connect; if (x.off) return off(x, "Connect", x.failed ? `${esc(whyText(x))} The next try is automatic.` : "Its figures appear here after the next collection.");
    const note = x.why ? `<div class="callout warn" style="margin-bottom:18px">${ic("triangle-exclamation")}<div><b>${x.why.sales && x.why.status ? "Connect" : x.why.sales ? "Connect's sales" : "Connect's wallets and alerts"} couldn't be updated.</b> ${esc(whyText(x))}</div></div>` : "";
    return note + (x.periods ? sales(d, x) : "") + (x.wallets ? status(x) : "");
  },
  hub(d) {
    const x = d.hub; if (x.off) return off(x, "The Hub", "The next try is automatic.");
    const month = monthOf(d.day, -1), go = (h, t) => canOpen(h) ? `<a class="small" href="${h}">${t}</a>` : "";
    return `<div class="kpis fx-kpis hq-kpis">${kpi("#16A34A", "circle-check", "Received this month", cedis(x.money.month), `${month}: ${cedis(x.money.last)}`)}${kpi("#0D9488", "sack-dollar", "Unpaid", cedis(x.unpaid.value), many(x.unpaid.count, "invoice"))}${kpi("#D92D20", "triangle-exclamation", "Overdue", cedis(x.overdue.value), many(x.overdue.count, "invoice"))}${kpi("#0A60EE", "user-clock", "Leads waiting", num(x.leads.waiting), "Over 48 hours, not followed up")}</div>
      <div class="hq-wide even">${card("Client portal, last 7 days", row("Bookings made", num(x.week.bookings)) + row("Quote and project requests", num(x.week.quotes)) + row("Client chats active", num(x.week.chats)) + row("Contact messages", num(x.week.messages)) + row("Waitlist sign-ups", num(x.week.waitlist)))}
        ${card("Waiting now", row("Bookings to confirm", num(x.todo.bookings)) + row("Quotes to prepare", num(x.todo.quotes)) + row("Milestones with clients for approval", num(x.projects.approvals)) + row("Active client projects", num(x.projects.active)))}
        ${card("Leads", row("New sign-ups this month", num(x.leads.joined)) + row("Waiting over 48 hours", num(x.leads.waiting)) + row("Followed up, still quiet", num(x.leads.followed)), go("#/leads", "Open Leads"))}
        ${card("Money received", row("Today", cedis(x.money.today)) + row("Yesterday", cedis(x.money.yesterday)) + row(soFar(d.day), cedis(x.money.month)) + row(`${month}, full month`, cedis(x.money.last)), go("#/invoices", "Open Invoices"))}</div>`;
  },
  edupro(d) {
    const x = d.edupro, note = `<div class="callout" style="margin-bottom:18px">${ic("seedling")}<div><b>Not a business yet.</b> Activity only. There are no money figures, student names or scores here.</div></div>`, out = `<a class="small" href="${EDUPRO}" target="_blank" rel="noopener noreferrer">Open EduPro<span class="sr-only"> (opens another website)</span></a>`;
    if (x.off) return note + off(x, "EduPro", x.failed ? "The next try is automatic." : "It needs a small change in EduPro's own database first.");
    return `${note}<div class="kpis fx-kpis hq-kpis">${kpi("#0B7A5C", "chalkboard-user", "Classes", num(x.classes), "Active")}${kpi("#0A60EE", "users", "Active students", num(x.activeStudents), "Last 7 days")}${kpi("#7C3AED", "user-group", "Co-teachers", num(x.coTeachers), "Across all classes")}${kpi("#B45309", "video", "Live classes", num(x.liveClasses), "Last 7 days")}</div>
      ${card("Last 7 days", row("Lessons completed", num(x.lessonsCompleted)) + row("Quizzes taken", num(x.quizzesTaken)), out)}`;
  }
};
