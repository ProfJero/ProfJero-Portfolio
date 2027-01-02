// Finance pages: Money overview, Pay myself, All entries, Pots & percentages. The others are in finance-more.js.
import { row, bar, none, early, entryRow, kpi, warn, card, statusOf, keep, destroy } from "./finance-ui.js";
import { ownerPage, loansPage, billsPage, prepaidPage, assetsPage, goalsPage, insightsPage, availableCard, netCard, weekCard } from "./finance-more.js";
import { susuPage } from "./susu.js";
import { budgetsPage } from "./budgets.js";
import { financeReportsPage } from "./finance-reports.js";
import { importPage } from "./finance-import.js";
import { salaryForm } from "../finance-forms.js";
import { salaryPeriods, payCheck } from "../finance-insights.js";
import { loanView } from "../finance-items.js";
import { $, $$, esc, toast, emptyState, confirmDialog, openDialog } from "../core.js";
import { fin, live, onState, today, open, askServer, income, edit, setDeleted, tickMoved, sheet, amountField, readAmount, splitTable } from "../finance-app.js";
import { POTS, POT_KEYS, STUDIO, CATS, KINDS, START, money, plain, toPesewas, signed, titleOf, shortDay, longDay, monthName, addDays, overview, repeatText, pctOk, isDay, split, COST_DAYS } from "../finance-core.js";

let checked = 0;

export { destroy };
export async function render(view, { name, params }) {
  destroy();
  if (Date.now() - checked > 5 * 6e4 && today() >= START) { checked = Date.now(); askServer(); }
  return ({ money: v => overviewPage(v, "personal"), business: v => overviewPage(v, "business"), pay: payPage, entries: entriesPage, pots: potsPage, owner: ownerPage, loans: loansPage, bills: billsPage, prepaid: prepaidPage, assets: assetsPage, goals: goalsPage, insights: insightsPage, susu: susuPage, budgets: budgetsPage, "finance-reports": financeReportsPage })[name](view, params);
}
const openEntries = (box, get) => box.addEventListener("click", e => { const b = e.target.closest("[data-e]"), x = b && get().find(i => i.id === b.dataset.e); if (x) details(x); });

// ============================ MONEY OVERVIEW ============================
// Two pages, one for each book, with a switch between them.
function overviewPage(view, tab) {
  let last = null, recent = [], loaded = false;
  view.innerHTML = `<div class="fx-top"><nav class="fx-seg book tabs" aria-label="Which money">${["personal", "business"].map(k => `<a href="#/hq/${k === "business" ? k : "money"}" ${k === tab ? 'aria-current="page"' : ""}><i class="fa-solid fa-${k === "business" ? "briefcase" : "user"}" aria-hidden="true"></i> ${k === "business" ? "Business" : "Personal"}</a>`).join("")}</nav><span class="spacer"></span><span class="btn-row" data-acts></span></div><div id="fx-main" role="tabpanel"></div>`;
  const main = $("#fx-main", view), paint = () => {
    if (!view.isConnected || !live.ready) return;
    const o = overview({ state: live, years: live.years, last, today: today() });
    $("[data-acts]", view).innerHTML = open() ? `<button type="button" class="btn btn-ghost btn-sm" data-inc>Add ${tab} income</button>${tab === "business" ? '<a class="btn btn-ghost btn-sm" href="#/hq/pay">Pay myself</a>' : ""}` : "";
    main.innerHTML = `${!open() ? early() : !live.opened ? `<div class="callout"><i class="fa-solid fa-flag"></i><div><b>Enter your opening amounts.</b> How much the business and each pot had on ${longDay(live.start)}. <a href="#/hq/pots/opening">Enter them</a></div></div>` : ""}${tab === "business" ? business(o, recent.filter(e => e.book === "business" && !e.deleted).slice(0, 6), loaded) : personal(o)}`;
  };
  view.addEventListener("click", e => { if (e.target.closest("[data-inc]")) income(tab); });
  openEntries(main, () => recent);
  keep(onState(paint));
  keep(fin.onSplits(6, l => { last = l.find(e => e.source === "business") || l[0] || null; paint(); }));
  keep(fin.onEntries({ from: addDays(today(), -31), to: "9999", max: 20 }, l => { recent = l; loaded = true; paint(); }));
}
function business(o, list, loaded) {
  const w = o.warnings.find(x => x.key === "costs"), max = o.topBusiness[0]?.[1];
  return `${w ? warn(`<b>Your balance can't cover the next bills.</b> ${money(w.due)} is due in the next ${COST_DAYS} days. You have ${money(o.bal.business)}, so you are ${money(w.short)} short.`) : ""}
    <div class="kpis fx-kpis">${kpi("Business balance", o.bal.business, o.paidMonth ? `${money(o.paidMonth)} paid to yourself this month` : "Income, less expenses and pay")}${kpi("Income this month", o.month.in, `${money(o.year.in)} this year`)}${kpi("Expenses this month", o.month.out, `${money(o.year.out)} this year`)}${kpi("Profit this month", o.month.profit, `${money(o.year.profit)} this year`)}</div>
    <div class="fx-grid"><section class="card"><div class="card-head"><h3>Profit by studio</h3><span class="muted small">This month</span></div>${o.studios.length ? o.studios.map(s => row(`${STUDIO[s.key]} <small>in ${money(s.in).slice(4)} · out ${money(s.out).slice(4)}</small>`, money(s.profit))).join("") + row("Total", money(o.month.profit), "fx-total") : none("Nothing this month yet.")}${o.invested ? row("Invested this month <small>equipment and platforms, not in expenses</small>", money(o.invested)) : ""}</section>
    <section class="card"><div class="card-head"><h3>Top 5 expenses</h3><span class="muted small">This month</span></div>${o.topBusiness.map(([k, n]) => bar(CATS.business[k]?.[0] || k, n, max, "var(--brand)")).join("") || none("No expenses this month yet.")}</section>
    <section class="card"><div class="card-head"><h3>Latest business entries</h3><a class="small" href="#/hq/entries">All entries</a></div>${list.map(entryRow).join("") || none(loaded ? "Nothing in the last 31 days." : "Loading…")}</section>
    <section class="card"><div class="card-head"><h3>Next bills</h3><a class="small" href="#/hq/bills">Edit</a></div>${o.costs.length ? o.costs.slice(0, 6).map(c => row(`${esc(c.name)} <small>${c.due < today() ? "late, " : ""}${shortDay(c.due)}${c.repeat && c.repeat !== "no" ? `, ${repeatText(c).toLowerCase().replace(/^every (\w+day)$/, (m, d) => `every ${d[0].toUpperCase()}${d.slice(1)}`)}` : ""}</small>`, money(c.amt))).join("") + (o.costs.some(c => c.repeat === "weekly") ? row(`In all, next ${COST_DAYS} days`, money(o.due)) : "") + row(o.due > o.bal.business ? "Short by" : "Left after these", money(Math.abs(o.bal.business - o.due)), "fx-total") : none(`Nothing due in the next ${COST_DAYS} days.`)}</section></div>`;
}
function personal(o) {
  const low = o.warnings.filter(w => w.book === "personal"), max = o.topPersonal[0]?.[1], k = { need: "#0A60EE", want: "#D08A0B", gave: "#7C3AED" }, big = Math.max(o.week.need, o.week.want, o.week.gave), bigM = Math.max(...Object.values(o.kinds));
  const kinds = (v, m) => Object.keys(KINDS).map(x => bar(KINDS[x], v[x], m, k[x])).join("");
  return `${availableCard()}${low.length ? warn(low.map(w => w.left < 0 ? `<b>${POTS[w.key].label} is overspent</b> by ${money(-w.left)}.` : `<b>${POTS[w.key].label} is running low.</b> ${money(w.left)} left of the last ${money(w.given)}.`).join("<br>")) : ""}
    <div class="fx-pots">${o.pots.map(p => `<div class="fx-pot ${p.low ? "low" : ""}"><small>${POTS[p.key].label}</small><strong>${money(p.left)}</strong><div class="fx-track" aria-hidden="true"><i style="width:${p.share ?? 0}%;--c:${p.low ? "var(--red)" : POTS[p.key].color}"></i></div><em>${p.share === null ? "No split yet" : p.left > p.given ? "More than the last amount" : `${p.share}% of the last amount left`}</em></div>`).join("")}</div>
    <div class="fx-grid">${netCard()}${weekCard()}<section class="card"><div class="card-head"><h3>Spent this week</h3><b>${money(o.week.total)}</b></div>${kinds(o.week, big)}</section>
    <section class="card"><div class="card-head"><h3>Top 5 categories</h3><span class="muted small">This month</span></div>${o.topPersonal.map(([c, n]) => bar(CATS.personal[c]?.[0] || c, n, max, "#0B7A5C")).join("") || none("No spending this month yet.")}</section>
    <section class="card"><div class="card-head"><h3>Need, want and gave</h3><span class="muted small">This month</span></div>${kinds(o.kinds, bigM)}</section>
    <section class="card"><div class="card-head"><h3>This month</h3><a class="small" href="#/hq/entries/personal">All entries</a></div>${row("Received into your pots", money(o.personalMonth.in))}${row("Spent", money(o.personalMonth.out))}</section></div>`;
}

// ============================ PAY MYSELF ============================
function payPage(view) {
  let list = [], touched = false, sig = "";
  view.innerHTML = `<div class="fx-grid"><form class="card" id="pay-f" novalidate><div class="card-head"><h3>Pay myself</h3><a class="small" href="#/hq/pots">Change percentages</a></div><div data-sal></div>${amountField("", "Amount to pay myself, in GH₵")}<div data-check aria-live="polite"></div><div data-split></div><div data-owe></div><p class="fx-err" role="alert"></p>
      <div class="fields"><div class="f"><label for="pay-d">Date</label><input id="pay-d" type="date" value="${today()}" max="${today()}"></div><div class="f"><label for="pay-n">Note (optional)</label><input id="pay-n" maxlength="300"></div></div><button class="btn btn-primary btn-block" style="margin-top:16px">Check and confirm</button></form>
    <section class="card"><div class="card-head"><h3>Salary by month</h3><button type="button" class="btn btn-ghost btn-sm" data-salary></button></div><div data-periods></div></section>
    <section class="card"><div class="card-head"><h3>Move the real money</h3></div><p class="muted small" style="margin-top:0">Tick each amount once you've moved it to its wallet or account.</p><div data-lists>${none("Loading…")}</div></section></div>`;
  const f = $("#pay-f", view), amt = () => toPesewas($("[name=amt]", f).value), err = t => { $(".fx-err", f).textContent = t; };
  const what = () => $("[name=for]", f)?.value || "", periods = () => salaryPeriods(live.salary, live.years, today() < live.start ? live.start : today());
  // A loan from the business marked “deduct from my next salary”: the full salary is split first, then the pot that got the money pays it back.
  const owing = () => what() === "extra" ? [] : live.items.filter(i => i.kind === "loan" && i.dir === "adv" && i.deduct).map(i => ({ i, owed: loanView(i, today()).owed.total })).filter(x => x.owed > 0);
  const deduct = n => { const s = splitOf(n), room = { ...s }; return $("[name=deduct]", f)?.checked === false ? [] : owing().map(x => { const take = Math.min(x.owed, room[x.i.pot] || 0); room[x.i.pot] -= take; return { ...x, take }; }).filter(x => x.take > 0); };
  const splitOf = n => n && pctOk(live.pct) ? split(n, live.pct) : {};
  const work = () => {
    const n = amt(), c = n && payCheck({ balance: live.bal?.business || 0, amt: n, costs: live.costs, today: today() });
    $("[data-check]", f).innerHTML = !open() ? `<p class="muted small">Finance starts on ${longDay(live.start)}.</p>` : !n ? `<p class="muted small">The business has ${money(live.bal?.business || 0)}.</p>`
      : (c.left < 0 || c.short ? warn : t => `<p class="fx-tell">${t}</p>`)(`The business has <b>${money(live.bal?.business || 0)}</b>. Paying ${money(n)} leaves <b>${money(c.left)}</b>${c.left < 0 ? "." : c.weeks === null ? '. <a href="#/hq/bills">Add your bills</a> to see how long that lasts.' : `, which covers <b>${c.weeks} week${c.weeks === 1 ? "" : "s"}</b> of known costs.`}${c.short ? ` <b>That is ${money(c.short)} short of the ${money(c.due)} due in the next ${COST_DAYS} days.</b>` : ""}`);
    $("[data-split]", f).innerHTML = splitTable(n, live.pct); const box = $("[data-owe]", f), on = $("[name=deduct]", f)?.checked !== false, o = owing();
    box.innerHTML = o.length ? `<label class="fx-check"><input type="checkbox" name="deduct" ${on ? "checked" : ""}> Take back what I owe the business (${money(o.reduce((t, x) => t + x.owed, 0))})</label>${n ? deduct(n).map(x => row(`${POTS[x.i.pot].label} after repaying ${money(x.take)}`, money(split(n, live.pct)[x.i.pot] - x.take))).join("") : ""}` : "";
  };
  const paint = () => {
    const p = periods(), pay = p.filter(x => x.left), now = JSON.stringify([live.salary, p.map(x => [x.month, x.left, x.extra])]);
    if (now !== sig) {
      sig = now; const keepIt = what();
      $("[data-sal]", f).innerHTML = p.length ? `<div class="f"><label for="pay-for">What this is</label><select id="pay-for" name="for">${[...pay].reverse().map(x => `<option value="${x.month}">${monthName(x.month)} salary: ${x.paid ? `${money(x.left)} left of ${money(x.amt)}` : money(x.amt)}</option>`).join("")}<option value="extra">Extra payment, on top of my salary</option></select></div>` : '<p class="muted small">Set a salary to track what you are paid each month.</p>';
      const sel = $("[name=for]", f); if (sel && keepIt && [...sel.options].some(o => o.value === keepIt)) sel.value = keepIt; else touched = false;
      if (!touched) fill(); periodsList(p);
    }
    $("[data-salary]", view).textContent = p.length ? "Change salary" : "Set my salary"; $("button.btn-primary", f).disabled = !open(); $("#pay-d", f).min = live.start; work(); lists();
  };
  const fill = () => { const p = periods().find(x => x.month === what()); $("[name=amt]", f).value = p ? plain(p.left) : ""; };
  const periodsList = p => { $("[data-periods]", view).innerHTML = p.slice(0, 13).map(x => `<details class="fx-list"><summary><b>${monthName(x.month)}</b> <span class="muted">${money(x.paid)} of ${money(x.amt)}</span>${statusOf(x.status)}</summary>${row("Payday", longDay(x.due))}${x.dates.map(([d, n]) => row(`Paid ${shortDay(d)}`, money(n))).join("")}${x.left && x.paid ? row("Still to pay", money(x.left)) : ""}${x.paid ? POT_KEYS.map(k => row(`<small>${POTS[k].label}</small>`, money(x.pots[k] || 0))).join("") : ""}${x.extraDates.map(([d, n]) => row(`Extra <small>${shortDay(d)}, not part of the salary</small>`, money(n))).join("")}</details>`).join("") || none("Set the amount and payday. Each month then shows as paid, partly paid, due or overdue."); };
  const lists = () => { $("[data-lists]", view).innerHTML = list.map(e => { const parts = POT_KEYS.filter(k => e.split[k] > 0), n = parts.filter(k => e.moved?.[k]).length; return `<details class="fx-list" ${n < parts.length ? "open" : ""}><summary><b>${money(e.amt)}</b> <span class="muted">${esc(titleOf(e))}, ${shortDay(e.date)}</span><span class="status ${n === parts.length ? "published" : ""}">${n} of ${parts.length} moved</span></summary>${parts.map(k => `<label class="fx-tick"><input type="checkbox" data-id="${esc(e.id)}" data-pot="${k}" ${e.moved?.[k] ? "checked" : ""}><span class="grow"><b>${POTS[k].label}</b><small>${live.wallets?.[k] ? `to ${esc(live.wallets[k])}` : '<a href="#/hq/pots">Add its wallet</a>'}</small></span><b>${money(e.split[k])}</b></label>`).join("")}</details>`; }).join("") || none("Your splits appear here."); };
  f.addEventListener("input", e => { err(""); if (e.target.name === "amt") { touched = true; work(); } });
  f.addEventListener("change", e => { if (e.target.name === "for") { touched = false; fill(); work(); } if (e.target.name === "deduct") work(); });
  $("[data-salary]", view).addEventListener("click", salaryForm);
  f.addEventListener("submit", async e => {
    e.preventDefault(); let n; try { n = readAmount(f); } catch (x) { return err(x.message); }
    const date = $("#pay-d", f).value, bal = live.bal?.business || 0, pct = { ...live.pct }, which = what(), per = periods().find(x => x.month === which), back = deduct(n); if (!isDay(date) || date < live.start || date > today()) return err("Choose a date from the start of Finance until today.");
    if (per && n > per.left) return err(`Only ${money(per.left)} of this salary is left. Pay the rest as an extra payment.`); if (back.some(x => date < x.i.date)) return err("That is before you borrowed the money you are paying back.");
    const c = payCheck({ balance: bal, amt: n, costs: live.costs, today: today() });
    const ok = await openDialog({ title: "Check the split", size: "narrow", body: `${n > bal ? warn(`This is ${money(n - bal)} more than the business balance.`) : c.short ? warn(`This leaves ${money(c.short)} too little for the ${money(c.due)} due in the next ${COST_DAYS} days.`) : ""}<p>${per ? `${monthName(per.month)} salary` : which === "extra" ? "Extra payment" : "Paid to myself"}</p>${splitTable(n, pct)}${back.map(x => row(`Repaid to the business from ${POTS[x.i.pot].label}`, money(-x.take))).join("")}`, actions: [{ label: "Back", value: null, cls: "btn-ghost" }, { label: "Confirm and save", value: "ok" }] });
    if (!ok) return;
    try { fin.payMyself({ amt: n, date, note: $("#pay-n", f).value, pct, ...(which ? { period: per ? per.month : date.slice(0, 7), extra: !per } : {}) }, { start: live.start, also: b => back.forEach((x, k) => fin.itemInto(b, x.i, { ...x.i, pays: [...(x.i.pays || []), { id: `p${Date.now().toString(36)}${k}`, at: Date.now(), amt: x.take, date, pot: x.i.pot, note: "From my salary", pct }] }, { start: live.start })) }); } catch (x) { return err(x.message); }
    f.reset(); touched = false; sig = ""; $("#pay-d", f).value = today(); paint(); toast(`${money(n)} split into your pots. Now move the real money.`);
  });
  view.addEventListener("change", e => { const c = e.target.closest("[data-pot]"), x = c && list.find(i => i.id === c.dataset.id); if (x) tickMoved(x, c.dataset.pot, c.checked); });
  keep(onState(paint)); keep(fin.onSplits(8, l => { list = l; lists(); }));
}

// ============================ ALL ENTRIES ============================
function entriesPage(view, params) {
  if (params[0] === "changes") return changesPage(view);
  if (params[0] === "import") return importPage(view);
  let list = [], stop = null, ready = false, done = null;
  const refs = () => new Map([...(done || []), ...live.items].filter(i => i.ref).map(i => [i.id, i.ref]));
  const f = { book: params[0] === "personal" ? "personal" : "", type: "", q: "", gone: false, when: today().slice(0, 7) };
  view.innerHTML = `<div class="toolbar"><label class="search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="en-q" placeholder="Search notes, clients, loan references" aria-label="Search entries"></label>
    <select id="en-when" class="input fx-pick" aria-label="Period"></select><select id="en-book" class="input fx-pick" aria-label="Business or personal"><option value="">Business and personal</option><option value="business" >Business</option><option value="personal" ${f.book ? "selected" : ""}>Personal</option></select>
    <select id="en-type" class="input fx-pick" aria-label="Kind of entry"><option value="">All kinds</option><option value="income">Income</option><option value="expense">Expenses</option><option value="pay">Paid to myself</option><option value="move">Moved, not spent</option></select>
    <label class="fx-check"><input type="checkbox" id="en-gone"> Show deleted</label><span class="spacer"></span><a class="btn btn-ghost btn-sm" href="#/hq/entries/import"><i class="fa-solid fa-file-import"></i> Import from a file</a><a class="btn btn-ghost btn-sm" href="#/hq/entries/changes"><i class="fa-solid fa-clock-rotate-left"></i> History of changes</a></div><section class="card"><div id="en-sum"></div><div id="en-list">${none("Loading…")}</div></section>`;
  const sel = $("#en-when", view), months = () => { const out = [], end = today().slice(0, 7); for (let d = live.start.slice(0, 7); d <= end; d = addDays(`${d}-28`, 5).slice(0, 7)) out.unshift(d); const ys = [...new Set(out.map(m => m.slice(0, 4)))]; sel.innerHTML = [...out.map(m => `<option value="${m}">${new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</option>`), ...ys.map(y => `<option value="${y}">All of ${y}</option>`)].join("") || `<option value="${f.when}">Nothing yet</option>`; if ([...sel.options].some(o => o.value === f.when)) sel.value = f.when; };
  const watch = () => { stop?.(); ready = false; stop = fin.onEntries({ from: f.when, to: `${f.when}~`, max: 1000 }, l => { list = l; ready = true; paint(); }); };
  const paint = () => {
    const q = f.q.toLowerCase(), ref = q ? refs() : new Map(), show = list.filter(e => (f.gone || !e.deleted) && (!f.book || e.book === f.book) && (!f.type || (f.type === "pay" ? e.type === "pay" || (!!e.pair && e.type === "income") : e.type === f.type)) && (!q || `${titleOf(e)} ${e.note} ${e.client || ""} ${e.name || ""} ${ref.get(e.item) || ""} ${plain(e.amt)} ${e.pot ? POTS[e.pot].label : ""} ${STUDIO[e.studio] || ""}`.toLowerCase().includes(q)));
    // Business and personal are never added together.
    $("#en-sum", view).innerHTML = ["business", "personal"].filter(b => show.some(e => e.book === b)).map(b => { const s = show.filter(e => e.book === b && !e.deleted), t = p => s.filter(p).reduce((n, e) => n + e.amt, 0); return `<p class="fx-sum"><b>${b === "business" ? "Business" : "Personal"}</b> <span>in ${money(t(e => e.type === "income"))}</span> <span>out ${money(t(e => e.type === "expense"))}</span>${t(e => e.type === "move" && !e.opening) ? ` <span>moved ${money(t(e => e.type === "move" && !e.opening))}</span>` : ""}${b === "business" && t(e => e.type === "pay") ? ` <span>paid to myself ${money(t(e => e.type === "pay"))}</span>` : ""}</p>`; }).join("");
    $("#en-list", view).innerHTML = show.map(entryRow).join("") || (ready ? emptyState("fa-solid fa-receipt", open() ? "No entries match." : `Finance starts on ${longDay(live.start)}.`) : none("Loading…"));
  };
  view.addEventListener("input", e => { if (e.target.id === "en-q") { f.q = e.target.value.trim(); paint(); if (/^pj/i.test(f.q) && !done) { done = []; fin.closedItems().then(l => { done = l; paint(); }, () => { done = null; }); } } });
  view.addEventListener("change", e => { const id = e.target.id; if (id === "en-when") { f.when = e.target.value; watch(); } else if (id === "en-book") f.book = e.target.value; else if (id === "en-type") f.type = e.target.value; else if (id === "en-gone") f.gone = e.target.checked; else return; paint(); });
  openEntries($("#en-list", view), () => list);
  let from = ""; keep(onState(() => { if (live.start !== from) { from = live.start; months(); } })); watch(); keep(() => stop?.());
}
async function details(e) {
  const facts = [["Amount", money(signed(e))], e.fee && ["Paystack fees", money(-e.fee)], e.opening && ["Counted as", "Had it when Finance started"], ["Book", e.book === "business" ? "Business" : "Personal"], ["Date", longDay(e.date)], e.type === "expense" && ["Category", CATS[e.book][e.cat]?.[0]], e.studio && ["Studio", STUDIO[e.studio]], ["expense", "move"].includes(e.type) && e.pot && ["Pot", POTS[e.pot].label], e.kind && ["Need, want or gave", KINDS[e.kind]], e.item && live.items.find(i => i.id === e.item)?.ref && ["Loan reference", live.items.find(i => i.id === e.item).ref], e.client && ["Client", e.client], e.note && ["Note", e.note]].filter(Boolean);
  const d = sheet(titleOf(e), `${facts.map(([l, v]) => row(l, esc(v))).join("")}${e.split ? `<h4>Split</h4>${POT_KEYS.map(k => row(`${POTS[k].label} <small>${e.pct[k]}%</small>`, money(e.split[k]))).join("")}` : ""}${e.receipt ? '<button type="button" class="btn btn-ghost btn-sm" data-photo style="margin-top:12px"><i class="fa-solid fa-image"></i> Show receipt</button><div data-pic></div>' : ""}
    ${e.auto ? `<p class="muted small">Added automatically from the invoice. To change it, <a href="#/invoices/${encodeURIComponent(e.invoice)}" data-go>open the invoice</a>.</p>` : e.item ? `<p class="muted small">This belongs to a ${/^susu/.test(e.what || "") ? "susu group" : ["lend", "back", "writeoff", "borrow", "payback", "forgiven", "tobiz", "frombiz", "ownerin", "ownerback", "advance", "repaybiz", "advback", "tocapital"].includes(e.what) || e.cat === "interest" || e.source === "interest" ? "loan" : "saved item"}. Change it in <a href="#/${/^susu/.test(e.what || "") ? `hq/susu/${encodeURIComponent(e.item)}` : ["asset", "assetsold", "invest", "matured", "lost"].includes(e.what) || e.source === "return" ? "assets" : `loans/${encodeURIComponent(e.item)}`}" data-go>its own page</a>.</p>` : ""}`, {
    submit: e.auto || e.item || e.deleted ? "" : "Edit", danger: e.auto || e.item ? "" : e.deleted ? "Put back" : "Delete",
    onSubmit: () => { setTimeout(() => edit(e)); },
    onDanger: async () => { if (!e.deleted && !confirm(`Delete “${titleOf(e)}”, ${money(e.amt)}?${e.pair ? " Both the business and the personal half are deleted." : ""} The balances are corrected, and you can put it back later.`)) return false; await setDeleted(e, !e.deleted); }
  });
  $("[data-go]", d)?.addEventListener("click", () => { d.close(); d.remove(); });
  $("[data-photo]", d)?.addEventListener("click", async b => { b.target.closest("button").disabled = true; const box = $("[data-pic]", d); try { const r = await fin.receipt(e.id); box.innerHTML = r && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.data) ? `<img class="fx-photo" src="${r.data}" alt="Receipt for ${esc(titleOf(e))}">` : none("The photo isn't there any more."); } catch { box.innerHTML = none("The photo couldn't be loaded. Check your connection."); } });
}
const WHAT = { amt: "Amount", date: "Date", note: "Note", cat: "Category", pot: "Pot", kind: "Need, want or gave", studio: "Studio", source: "Source", receipt: "Receipt", moved: "Moved", split: "Split", pct: "Percentages", wallets: "Wallets", costs: "Bills", fee: "Paystack fees", person: "Person", phone: "Phone", name: "Name", rate: "Rate", per: "Rate per", type: "Type", term: "Instalments", due: "Due", pen: "Penalty", terms: "Terms", pays: "Repayments", off: "Closed", sold: "Sold", done: "Received", years: "Useful life", expect: "Expected return", salary: "Salary", goals: "Goals", limits: "Limits", emails: "Emails", smsTo: "Reminder number", momo: "MoMo", ref: "Reference" };
const PLAINLY = { pays: v => `${v.length} (${money(v.filter(p => !p.waive).reduce((t, p) => t + p.amt, 0))})`, pen: v => v.type === "fixed" ? `${money(v.amt)} after ${v.grace} days` : v.type === "pct" ? `${v.rate / 100}% after ${v.grace} days` : "none", rate: v => `${v / 100}%`, off: v => longDay(v.date), sold: v => `${money(v.amt)}, ${longDay(v.date)}`, done: v => `${money(v.got)}, ${longDay(v.date)}`, expect: money, fee: money, due: v => longDay(v), salary: v => v.map(x => `${money(x.amt)} from ${x.from}`).join(", "), goals: v => Object.values(v).map(g => money(g.saved ?? 0)).join(", "), limits: v => Object.values(v).map(money).join(", "), emails: v => Object.entries(v).filter(([k, x]) => x === true).map(([k]) => k).join(", ") || "off" };
const say = (k, v, book) => v === undefined || v === null || v === "" ? "nothing" : PLAINLY[k] ? PLAINLY[k](v) : k === "type" ? String(v).replace("tbill", "treasury bill") : k === "amt" ? money(v) : k === "date" ? longDay(v) : k === "cat" ? CATS[book]?.[v]?.[0] || v : k === "pot" ? POTS[v]?.label || v : k === "studio" ? STUDIO[v] || v : k === "kind" ? KINDS[v] || v : k === "receipt" ? "photo" : k === "costs" ? v.map(c => `${c.name} ${money(c.amt)}`).join(", ") || "none" : typeof v === "object" ? Object.keys(v).sort((a, b) => POT_KEYS.indexOf(a) - POT_KEYS.indexOf(b)).filter(x => v[x] !== false && v[x] !== "").map(x => `${POTS[x]?.label || x}${v[x] === true ? "" : ` ${k === "split" ? money(v[x]) : k === "pct" ? `${v[x]}%` : v[x]}`}`).join(", ") || "none" : String(v);
async function changesPage(view) {
  view.innerHTML = `<div class="toolbar"><a class="btn btn-ghost btn-sm" href="#/hq/entries"><i class="fa-solid fa-arrow-left"></i> All entries</a></div><section class="card"><div class="card-head"><h3>History of changes</h3><p>Every edit and deletion, with the values before and after. Only you can see it, and nobody can change it.</p></div><div data-h>${none("Loading…")}</div></section>`;
  const list = await fin.changes(), LABEL = { edited: "Edited", deleted: "Deleted", restored: "Put back", moved: "Marked as moved", settings: "Changed", imported: "Imported", undone: "Import undone" };
  $("[data-h]", view).innerHTML = list.map(h => { const b = h.before || {}, a = h.after || {}, keys = Object.keys(WHAT).filter(k => JSON.stringify(b[k] ?? null, Object.keys(b[k] || {}).sort?.()) !== JSON.stringify(a[k] ?? null, Object.keys(b[k] || {}).sort?.()) || (typeof b[k] === "object" && say(k, b[k]) !== say(k, a[k]))), at = h.at?.toDate ? h.at.toDate() : new Date(h.at || Date.now());
    return `<div class="fx-change"><b>${LABEL[h.action] || esc(h.action)}: ${esc(h.text)}</b><small>${esc(h.by)}, ${at.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</small>${h.action === "deleted" || h.action === "restored" ? `<span>${money(b.amt || a.amt || 0)}, ${b.date ? longDay(b.date) : ""}</span>` : keys.map(k => `<span>${WHAT[k]}: ${esc(say(k, b[k], b.book))} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i><span class="sr-only">changed to</span> ${esc(say(k, a[k], a.book))}</span>`).join("")}</div>`; }).join("") || none("No changes yet.");
}

// ============================ POTS ============================
function potsPage(view, params) {
  view.innerHTML = `<div class="fx-grid"><form class="card" id="pc-f" novalidate><div class="card-head"><h3>Percentages</h3><p>Used the next time you split money. Earlier splits keep theirs.</p></div><div data-pct></div><div class="fx-row fx-total"><span>Total</span><b data-sum></b></div><p class="fx-err" role="alert"></p><button class="btn btn-primary">Save percentages</button></form>
    <form class="card" id="wl-f" novalidate><div class="card-head"><h3>Where each pot is kept</h3><p>The wallet or account shown on your transfer checklist. Don't enter PINs or passwords.</p></div><div class="fields" style="grid-template-columns:1fr" data-wal></div><button class="btn btn-primary" style="margin-top:16px">Save wallets</button></form>
    <form class="card" id="op-f" novalidate><div class="card-head"><h3>Opening amounts</h3><p data-optip></p></div><div class="fields" data-open></div><p class="fx-err" role="alert"></p><button class="btn btn-primary">Save opening amounts</button></form></div>`;
  const pf = $("#pc-f", view), wf = $("#wl-f", view), of = $("#op-f", view), ids = ["business", ...POT_KEYS]; let old = {}, first = true;
  const read = () => Object.fromEntries(POT_KEYS.map(k => { const v = $(`[name=${k}]`, pf).value.trim(); return [k, /^\d{1,3}$/.test(v) ? Number(v) : NaN]; }));
  const total = () => { const p = read(), t = POT_KEYS.reduce((n, k) => n + (p[k] || 0), 0), ok = pctOk(p); $("[data-sum]", pf).textContent = `${t}%`; $("[data-sum]", pf).className = ok ? "ok" : "bad"; $("button", pf).disabled = !ok; $(".fx-err", pf).textContent = ok ? "" : t === 100 ? "Use whole numbers from 0 to 100." : `The total must be 100%. It is ${t < 100 ? `${100 - t}% short` : `${t - 100}% too much`}.`; };
  const opening = () => { const on = open(); $("[data-optip]", of).textContent = on ? `What the business and each pot had on ${longDay(live.start)}, before that day's entries.` : `You can enter these from ${longDay(live.start)}.`; $$("input, button", of).forEach(x => x.disabled = !on); };
  keep(onState(() => {
    opening(); if (!first) return; first = false;
    $("[data-pct]", pf).innerHTML = POT_KEYS.map(k => `<label class="fx-pct"><span><i style="background:${POTS[k].color}"></i>${POTS[k].label}</span><input name="${k}" class="input" inputmode="numeric" maxlength="3" value="${live.pct[k]}"><span>%</span></label>`).join(""); total();
    $("[data-wal]", wf).innerHTML = POT_KEYS.map(k => `<div class="f"><label for="wl-${k}">${POTS[k].label}</label><input id="wl-${k}" name="${k}" maxlength="80" placeholder="e.g. MTN MoMo, bank savings" value="${esc(live.wallets?.[k] || "")}"></div>`).join("");
  }));
  $("[data-open]", of).innerHTML = ids.map(k => `<div class="f"><label for="op-${k}">${k === "business" ? "Business" : POTS[k].label} (GH₵)</label><input id="op-${k}" name="${k}" inputmode="decimal" autocomplete="off" placeholder="0.00" maxlength="13"></div>`).join(""); opening();
  Promise.all(ids.map(k => fin.entry(`opening_${k}`))).then(l => { l.forEach((e, i) => { if (e) { old[ids[i]] = e; const x = $(`[name=${ids[i]}]`, of); if (!x.value && !e.deleted) x.value = plain(e.amt); } }); of.dataset.ready = "1"; if (params[0] === "opening") { of.scrollIntoView({ block: "center" }); $("input", of).focus({ preventScroll: true }); } }).catch(() => { $(".fx-err", of).textContent = "Your opening amounts couldn't be loaded. Check your connection and reload."; });
  pf.addEventListener("input", total);
  pf.addEventListener("submit", e => { e.preventDefault(); const p = read(); if (!pctOk(p)) return total(); fin.setPct(p, { ...live.pct }); toast("Percentages saved"); });
  wf.addEventListener("submit", e => { e.preventDefault(); fin.setWallets(Object.fromEntries(POT_KEYS.map(k => [k, $(`[name=${k}]`, wf).value.trim()])), live.wallets || {}); toast("Wallets saved"); });
  of.addEventListener("submit", async e => {
    e.preventDefault(); const err = $(".fx-err", of); err.textContent = ""; if (!of.dataset.ready) return void (err.textContent = "Still loading. Try again in a moment.");
    const changes = []; for (const k of ids) { const v = $(`[name=${k}]`, of).value.trim(), amt = v ? toPesewas(v) : 0; if (amt === null) return void (err.textContent = `Check the amount for ${k === "business" ? "the business" : POTS[k].label}.`); const b = old[k]; if (b ? b.amt === amt && !b.deleted : false) continue; const { id, ...before } = b || {}; changes.push({ id: `opening_${k}`, before: b ? before : null, after: { ...before, book: k === "business" ? "business" : "personal", type: "opening", ...(k === "business" ? {} : { pot: k }), amt, date: live.start, deleted: false } }); }
    if (!changes.length) return toast("Nothing changed", "info");
    try { fin.save(changes, { start: live.start, also: b => fin.withOpened()(b) }); for (const c of changes) old[c.id.slice(8)] = { id: c.id, ...c.after, createdAt: c.before?.createdAt }; toast("Opening amounts saved"); setTimeout(async () => { for (const c of changes) { const x = await fin.entry(c.id).catch(() => null); if (x) old[c.id.slice(8)] = x; } }, 300); } catch (x) { err.textContent = x.message; }
  });
}

