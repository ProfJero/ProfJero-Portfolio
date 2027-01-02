// Finance reports (HQ → Both books): a month or a year, business or personal, never both. The sums are in finance-report.js.
import { $, esc, toast, download, exportData, printPage } from "../core.js";
import { fin, live, onState, today, open } from "../finance-app.js";
import { none, early, kpi, keep } from "./finance-ui.js";
import { money, plain, monthName, longDay } from "../finance-core.js";
import { periods, report, summaryRows, entryRows, toCsv } from "../finance-report.js";

const n = v => v === null || v === undefined ? "–" : v ? plain(v).replace(/\B(?=(\d{3})+(?!\d)(?=.*\.))/g, ",") : "–";
const table = (head, rows, foot, label) => `<div class="table-wrap" tabindex="0" role="region" aria-label="${label}"><table class="table rp-table fr-table"><thead><tr>${head.map((h, i) => `<th scope="col" ${i ? 'class="num"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => i ? `<td class="num">${c}</td>` : `<th scope="row">${c}</th>`).join("")}</tr>`).join("")}</tbody>${foot ? `<tfoot><tr>${foot.map((c, i) => i ? `<td class="num"><b>${c}</b></td>` : `<th scope="row">${c}</th>`).join("")}</tr></tfoot>` : ""}</table></div>`;
const card = (title, body, note = "") => `<section class="card"><h3>${title}</h3>${body}${note ? `<p class="muted small">${note}</p>` : ""}</section>`;

export function financeReportsPage(view, params = []) {
  let book = params[0] === "business" ? "business" : "personal", period = /^20\d\d(-(0[1-9]|1[0-2]))?$/.test(params[1] || "") ? params[1] : "", r = null;
  const more = {}, asked = new Set();                     // years older than the two that are always loaded
  const years = () => ({ ...more, ...live.years }), ready = () => [period, `${period.slice(0, 4) - 1}`].map(x => x.slice(0, 4)).every(y => y < live.start.slice(0, 4) || years()[y]);
  view.innerHTML = `<div class="no-print"><div data-p></div><div class="toolbar"><div class="fx-seg book" role="group" aria-label="Which money">${["personal", "business"].map(b => `<button type="button" data-book="${b}"><i class="fa-solid fa-${b === "business" ? "briefcase" : "user"}" aria-hidden="true"></i> ${b === "business" ? "Business" : "Personal"}</button>`).join("")}</div>
      <select id="fr-when" class="input fx-pick" aria-label="Month or year"></select><span class="spacer"></span><span class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-x="summary"><i class="fa-solid fa-file-csv" aria-hidden="true"></i> Summary CSV</button><button type="button" class="btn btn-ghost btn-sm" data-x="entries"><i class="fa-solid fa-list" aria-hidden="true"></i> Every entry CSV</button><button type="button" class="btn btn-primary btn-sm" data-x="pdf"><i class="fa-solid fa-file-pdf" aria-hidden="true"></i> Save as PDF</button></span></div></div><div class="report" data-r></div>`;
  const sel = $("#fr-when", view), box = $("[data-r]", view);
  const load = () => { for (const y of [period.slice(0, 4), String(period.slice(0, 4) - 1)]) if (y >= live.start.slice(0, 4) && !live.years[y] && !asked.has(y)) { asked.add(y); keep(fin.onYear(y, d => { more[y] = d; paint(); })); } };
  const paint = () => {
    if (!view.isConnected) return; const all = periods(live.start, today());
    $("[data-p]", view).innerHTML = open() ? "" : early(); view.querySelectorAll("[data-x], #fr-when").forEach(b => b.disabled = !all.months.length);
    if (!all.months.length) return void (box.innerHTML = "");
    if (![...all.months, ...all.years].includes(period)) period = all.months[0];
    const html = `<optgroup label="Months">${all.months.map(m => `<option value="${m}">${monthName(m)}</option>`).join("")}</optgroup><optgroup label="Years">${all.years.map(y => `<option value="${y}">All of ${y}</option>`).join("")}</optgroup>`; if (sel.dataset.h !== html) { sel.innerHTML = html; sel.dataset.h = html; } sel.value = period;
    view.querySelectorAll("[data-book]").forEach(b => b.setAttribute("aria-pressed", b.dataset.book === book));
    load(); if (!ready()) return void (box.innerHTML = none("Loading…"));
    r = report({ state: live, years: years(), book, period, start: live.start, today: today() }); box.innerHTML = body(r);
  };
  view.addEventListener("click", async e => {
    const b = e.target.closest("[data-book]"), x = e.target.closest("[data-x]")?.dataset.x; if (b) { book = b.dataset.book; return go(); } if (!x || !r) return;
    const now = r, name = `${now.book === "business" ? "Business" : "Personal"} Finance report, ${now.yearly ? now.period : monthName(now.period)}`, file = `finance-${now.book}-${now.period}`, note = `A downloaded file isn't protected by the admin, so keep it somewhere private.${x === "entries" ? " This one includes your notes and people's names." : ""}`;
    const save = text => { download(`${file}-${x}.csv`, text, "text/csv;charset=utf-8"); toast("File downloaded"); };
    try {
      if (x === "summary") await exportData(`${name} (CSV, summary)`, "report", () => save(toCsv(summaryRows(now))), note);
      if (x === "entries") await exportData(`${name} (CSV, every entry)`, "report", async () => { const [list, closed] = await Promise.all([fin.list(now.period), fin.closedItems()]); save(toCsv(entryRows(list, now.book, new Map([...closed, ...live.items].filter(i => i.ref).map(i => [i.id, i.ref]))))); }, note);
      if (x === "pdf") await exportData(`${name} (PDF)`, "report", () => printPage(file), note);
    } catch (err) { console.error(err); toast("The file couldn't be made. Check your connection and try again.", "error"); }
  });
  const go = () => { history.replaceState(null, "", `#/hq/finance-reports/${book}/${period}`); paint(); };
  sel.addEventListener("change", () => { period = sel.value; go(); });
  keep(onState(paint));
}
function body(r) {
  const biz = r.book === "business", cols = r.yearly ? [r.period] : [monthName(r.period, { month: "long" }), monthName(new Date(Date.parse(`${r.period}-01`) - 864e5).toISOString().slice(0, 7), { month: "long" })], two = x => r.yearly ? [n(x.now)] : [n(x.now), n(x.was)];
  const was = x => r.yearly ? "" : r.before ? `${money(x.was)} the month before` : "First month of Finance", list = (title, rows, total, label) => card(title, rows.length ? table([label, ...cols], rows.map(x => [esc(x.label), ...two(x)]), ["Total", ...two(total)], title) : none("Nothing in this period."));
  const word = biz ? ["Income", "Expenses", "Profit"] : ["Received", "Spent", "Received less spent"];
  return `<header class="rp-head"><h2>${r.title}${r.running ? " (so far)" : ""}</h2><p class="muted small">In GH₵. Made on ${longDay(today())}. ${biz ? "Your pay isn't an expense, and business figures never include your own money." : "Your own money only, with nothing from the business except what it paid you."} Money that only moved is left out: ${biz ? "loans, equipment, platform investments and wallet top-ups" : "loans, susu contributions and investments"}.</p></header>
    <div class="kpis fx-kpis">${kpi(word[0], r.in.now, was(r.in))}${kpi(word[1], r.out.now, was(r.out))}${kpi(word[2], r.profit.now, was(r.profit))}${biz ? kpi("Paid to you", r.pay.now, was(r.pay)) : ""}</div>
    ${r.yearly ? card("Month by month", table(biz ? ["Month", "Income", "Expenses", "Profit", "Paid to you"] : ["Month", "Received", "Spent"], r.months.map(m => [monthName(m.month, { month: "short" }), n(m.in), n(m.out), ...(biz ? [n(m.in - m.out), n(m.pay)] : [])]), ["Total", n(r.in.now), n(r.out.now), ...(biz ? [n(r.profit.now), n(r.pay.now)] : [])], "Month by month")) : ""}
    <div class="fr-grid">${list(biz ? "Income by source" : "Received by source", r.income, r.in, "Source")}${list(biz ? "Expenses by category" : "Spending by category", r.spending, r.out, "Category")}
    ${biz ? card("By studio", r.studios.length ? table(["Studio", "Income", "Expenses", "Profit"], r.studios.map(s => [s.label, n(s.in), n(s.out), n(s.in - s.out)]), ["Total", n(r.in.now), n(r.out.now), n(r.profit.now)], "By studio") : none("Nothing in this period.")) : `${list("Need, want and gave", r.kinds, r.out, "Kind")}${card("Your pots", table(["Pot", "Put in", "Spent"], r.pots.map(p => [p.label, n(p.in), n(p.out)]), null, "Your pots"), "Written-off loans and susu fees count as spending above, but they aren't spent from a pot here.")}`}
    ${card("Budget against actual", r.budget.length ? table(["Category", "Limit", "Spent", "Used"], r.budget.map(b => [b.label, n(b.limit), n(b.spent), `<span class="${b.level === "over" ? "bad" : ""}">${b.share}%</span>`]), null, "Budget against actual") : none("No budgets in this period."), r.yearly && r.budget.length ? "Only the months that had a limit are counted." : "")}
    ${biz && (r.invested.now || r.invested.was) ? card("Invested", table(["", ...cols], [["Equipment and platforms", ...two(r.invested)]], null, "Invested"), "Kept apart from expenses.") : ""}</div>`;
}
