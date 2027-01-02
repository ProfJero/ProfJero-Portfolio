// Finance pages: Me & the business, Loans & debts, Bills, Prepaid wallets, Assets & investments, Goals & giving, Insights.
import { $, esc, toast, fb } from "../core.js";
import { fin, live, onState, today, open, prepaid, platforms } from "../finance-app.js";
import { row, bar, none, early, kpi, warn, card, statusOf, keep } from "./finance-ui.js";
import { POTS, STUDIO, CATS, KINDS, COST_DAYS, money, shortDay, longDay, monthName, addDays, billsDue, repeatText } from "../finance-core.js";
import { INTEREST, INSTALMENTS, INVEST, loanView, assetValue } from "../finance-items.js";
import * as I from "../finance-insights.js";
import * as F from "../finance-forms.js";
import { budgetForm } from "./budgets.js";
import { matches, receiptUrl, HOW } from "../finance-share.js";

const btn = (label, act, o = {}) => `<button type="button" class="btn ${o.main ? "btn-primary" : "btn-ghost"} btn-sm" data-do="${act}" ${o.id ? `data-id="${esc(o.id)}"` : ""} ${o.off ? "disabled" : ""}>${label}${o.sr ? `<span class="sr-only">: ${esc(o.sr)}</span>` : ""}</button>`;
/** One listener for a whole page: data-do names the action. */
const act = (view, map) => view.addEventListener("click", e => { const b = e.target.closest("[data-do]"); if (b) map[b.dataset.do]?.(b.dataset.id, b); });
const live1 = (view, paint) => keep(onState(() => { if (view.isConnected && live.ready) paint(); }));
const loans = dirs => live.items.filter(i => i.kind === "loan" && dirs.includes(i.dir));
const bar2 = (share, color) => `<div class="fx-track" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, share))}%;--c:${color}"></i></div>`;
const sum = (l, f) => l.reduce((t, x) => t + f(x), 0);
const soon = () => open() ? "" : early();

// ---------- on the Money overview ----------
export function availableCard() {
  const left = live.bal?.living || 0, bills = I.livingBills(live.costs, today()), f = open() && I.forecast(live.years, live, today(), live.start);
  return `<section class="fx-hero ${left < 0 ? "low" : ""}"><small>Available to spend</small><strong>${money(left)}</strong><span>${left < 0 ? "Living is overspent." : bills ? `${money(bills)} of bills are still due this month, so <b>${money(left - bills)}</b> is free.` : "Left in Living. No bills left to pay this month."}</span>${f?.out && left > 0 ? `<span>At your recent pace, Living runs out on ${longDay(f.out)}.</span>` : ""}</section>`;
}
export function netCard() {
  if (!live.itemsReady) return card("Net worth", none("Loading…"));
  const n = I.netWorth({ state: live, items: live.items, today: today() }), t = I.trend(live.years, n.total, today()), max = Math.max(1, ...t.map(x => Math.abs(x.value)));
  return card("Net worth", `${t.length > 1 ? `<div class="fx-trend" role="img" aria-label="Net worth by month: ${t.map(x => `${monthName(x.month, { month: "long" })} ${money(x.value)}`).join(", ")}">${t.map(x => `<div><span><i style="height:${Math.max(3, Math.round(Math.abs(x.value) / max * 100))}%" class="${x.value < 0 ? "neg" : ""}"></i></span><small>${monthName(x.month, { month: "short" })}</small></div>`).join("")}</div>` : ""}
    <details class="fx-more"><summary><span>What it is made of</span><b>Show</b></summary>${Object.entries(I.NET).filter(([k]) => n[k] !== undefined).map(([k, l]) => row(l, money(n[k]))).join("")}<p class="muted small">Money between you and the business isn't counted, because both sides are yours. Money spent building platforms isn't either, because nobody can say what they would sell for.</p></details>`, `<b>${money(n.total)}</b>`);
}
const change = w => w.change === null ? "" : w.change === 0 ? "the same as your usual week" : `${money(Math.abs(w.change))} ${w.change > 0 ? "more" : "less"} than your usual week`;
export function weekCard() {
  const w = I.week(live.years, addDays(I.monday(today()), -7), live.start); if (!w.total) return "";
  return card("Last week", `<p class="muted small" style="margin-top:0">${shortDay(w.from)} to ${shortDay(w.to)}${w.change === null ? "" : `: ${change(w)}`}</p>${Object.keys(KINDS).map(k => row(KINDS[k], money(w.kinds[k]))).join("")}<a class="small" href="#/hq/insights">More insights</a>`, `<b>${money(w.total)}</b>`);
}

// ---------- loans ----------
const LOG = { request: "Repayment request", receipt: "Receipt", "link-on": "Receipt page switched on", "link-off": "Receipt page switched off" };
const WHO = { out: l => l.person, in: l => l.person, biz: () => "The business", adv: () => "You" };
function loanCard(l) {
  const v = loanView(l, today()), total = v.repaid + v.all, base = ["out", "in"].includes(l.dir) ? "loans" : "owner", n = v.next;
  const state = v.late.length ? statusOf("Late") : statusOf(v.status);
  return `<a class="fx-loan" href="#/${base}/${encodeURIComponent(l.id)}"><span class="top"><b>${esc(WHO[l.dir](l))}</b>${state}</span><span class="top"><small>${l.ref ? `${esc(l.ref)} · ` : ""}${money(l.amt)} on ${shortDay(l.date)}${l.book === "business" ? " · Business money" : l.pot ? ` · ${POTS[l.pot].label}` : ""}${l.type !== "none" ? ` · ${INTEREST[l.type][0]}` : ""}</small></span>${bar2(total ? v.repaid / total * 100 : 0, "var(--brand)")}
    <span class="top"><small>${v.open ? n ? `Next: ${money(n.left)} on ${longDay(n.due)}` : "" : v.status}</small><b>${v.open ? `${money(v.all)} left` : money(v.repaid)}</b></span></a>`;
}
const loanList = (l, empty) => l.length ? l.map(x => ({ x, v: loanView(x, today()) })).sort((a, b) => (a.v.next?.due || "~").localeCompare(b.v.next?.due || "~")).map(({ x }) => loanCard(x)).join("") : none(empty);
async function showClosed(view, dirs) { const box = $("[data-closed]", view); box.innerHTML = none("Loading…"); try { const all = await fin.closedItems(), l = all.filter(i => i.kind === "loan" && dirs.includes(i.dir)); fin.giveRefs(l, { start: live.start }); box.innerHTML = l.length ? l.sort((a, b) => b.date.localeCompare(a.date)).map(loanCard).join("") : none("None yet."); } catch { box.innerHTML = none("They couldn't be loaded. Check your connection."); } }
const closedCard = () => card("Finished", `<div data-closed>${btn("Show repaid and written-off loans", "closed")}</div>`);

export function loansPage(view, params) {
  if (params[0]) return loanPage(view, params[0], "loans");
  let q = "", closed = null;
  view.innerHTML = `<div data-p></div><div class="toolbar"><label class="search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" data-q placeholder="Reference or name" aria-label="Search loans by reference or name" autocomplete="off"></label></div><div data-found aria-live="polite"></div><div data-all><div class="fx-grid" data-g></div><div class="fx-grid" style="margin-top:18px">${closedCard()}<section class="card" data-momo></section></div></div>`;
  // Searches every loan, finished ones and those between you and the business too.
  const find = () => {
    $("[data-all]", view).hidden = !!q; const box = $("[data-found]", view); if (!q) return void (box.innerHTML = "");
    const open = loans(["out", "in", "biz", "adv"]), l = [...open, ...(closed || []).filter(c => !open.some(x => x.id === c.id))].filter(i => matches(i, q));
    box.innerHTML = card(`${l.length} loan${l.length === 1 ? "" : "s"} found`, l.map(loanCard).join("") || none(closed ? "No loan matches." : "Looking through finished loans…"));
  };
  $("[data-q]", view).addEventListener("input", async e => { q = e.target.value.trim(); find(); if (q && !closed) { closed = []; try { closed = (await fin.closedItems()).filter(i => i.kind === "loan"); } catch { closed = null; } if (view.isConnected) find(); } });
  act(view, { momo: () => F.momoForm(), lend: () => F.loanForm("out"), borrow: () => F.loanForm("in"), closed: () => showClosed(view, ["out", "in"]), limit: () => F.limitForm("lend") });
  live1(view, () => {
    const out = loans(["out"]), inn = loans(["in"]), lent = I.lentIn(live.years, today()), lim = live.limits?.lend || 0, d = live.debt || {};
    $("[data-p]", view).innerHTML = `${soon()}<div class="toolbar"><p class="muted" style="margin:0;flex:1 1 260px">You are reminded. The other person gets a message only when you send one.</p>${btn('<i class="fa-solid fa-arrow-up"></i> Lend', "lend", { main: true })}${btn('<i class="fa-solid fa-arrow-down"></i> Borrow', "borrow")}</div>
      <div class="kpis fx-kpis">${kpi("Owed to me", (d.pout || 0) + (d.bout || 0), "Before interest")}${kpi("I owe", (d.pin || 0) + (d.bin || 0), "Before interest")}<div class="kpi"><small>Lent this month</small><strong>${money(lent)}</strong><span>${lim ? `${lent > lim ? `<b class="bad">${money(lent - lim)} over</b>` : `${money(lim - lent)} left`} of ${money(lim)}` : "No limit set"} · <button type="button" class="linklike" data-do="limit">${lim ? "Change" : "Set a limit"}</button></span></div></div>`;
    $("[data-g]", view).innerHTML = card("Owed to me", loanList(out, "Nobody owes you anything.")) + card("I owe", loanList(inn, "You don't owe anyone."));
    const m = F.myMomo(); $("[data-momo]", view).innerHTML = `<div class="card-head"><h3>Your MoMo for repayments</h3>${btn(m ? "Change" : "Add it", "momo")}</div>${m ? row(esc(m.name), esc(m.number)) : ""}<p class="muted small">Shown only in repayment requests for loans from your own money. Invoices keep the business details.</p>`; if (q) find();
  });
}
/** One loan: what is owed, the schedule, each repayment, and what can be done. */
function loanPage(view, id, back) {
  let got = null, asked = false, stop = null;
  view.innerHTML = `<div class="toolbar"><a class="btn btn-ghost btn-sm" href="#/${back}"><i class="fa-solid fa-arrow-left"></i> Back</a></div><div data-l>${none("Loading…")}</div>`;
  keep(() => stop?.());
  const find = () => live.items.find(i => i.id === id) || got, home = () => { location.hash = `#/${back}`; };
  act(view, {
    ask: () => F.requestForm(find()), receipt: pid => F.receiptForm(find(), pid),
    linkOn: () => F.linkSwitch(id, true), linkOff: () => { if (confirm("Switch off this receipt page? The link stops working for good. You can make a new one later.")) F.linkSwitch(id, false); },
    linkCopy: async () => { try { await navigator.clipboard.writeText(receiptUrl(find().link)); toast("Link copied"); } catch { toast("It couldn't be copied. Open the page and copy its address.", "error"); } },
    repay: () => F.repayForm(find()), edit: () => F.loanForm(find().dir, find()), waive: () => F.waiveForm(find()), close: () => F.closeForm(find()), remove: () => { if (F.removeItem(find())) home(); },
    pay: pid => F.repayForm(find(), find().pays.find(p => p.id === pid)), unwaive: pid => { const l = find(); if (confirm("Put this interest back?")) fin.saveItem(l, { ...l, pays: l.pays.filter(p => p.id !== pid) }, { start: live.start, note: { text: `${F.name(l)}: reduction removed` } }); },
    photo: (_, b) => { b.disabled = true; F.showPhoto(id, $("[data-pic]", view), "The loan agreement"); }, reopen: () => { const l = find(), { off, ...x } = l; if (confirm("Open this loan again?")) { fin.saveItem(l, x, { start: live.start, note: { text: `${F.name(l)}: opened again` } }); } }
  });
  const paint = async () => {
    const l = find(); if (!l || !live.items.some(i => i.id === id)) { if (!live.itemsReady) return; if (!asked) { asked = true; stop = fin.onItem(id, i => { got = i && !i.deleted && i.kind === "loan" ? i : null; if (!view.isConnected) return; if (!got) { $("[data-l]", view).innerHTML = card("Not found", none("This loan isn't there any more.")); return; } paint(); }); } if (!l) return; }
    const v = loanView(l, today()), mine = ["out", "biz"].includes(l.dir), inst = INSTALMENTS.includes(l.type), rate = l.rate / 100, box = $("[data-l]", view), shown = !!$(".fx-photo", box);
    const rowsOf = p => `<div class="fx-cost"><span class="grow"><b>${p.waive ? "Interest let go" : `Repaid ${money(p.amt)}`}</b><small>${longDay(p.date)}${p.waive ? ` · ${money(p.amt)}` : ` · penalty ${money(p.penalty)}, interest ${money(p.interest)}, original ${money(p.principal)}`}${p.how ? ` · ${HOW[p.how]}${p.txn ? ` ${esc(p.txn)}` : ""}` : ""}${p.note ? ` · ${esc(p.note)}` : ""}</small></span>${l.dir === "out" && !p.waive ? btn("Send receipt", "receipt", { id: p.id, sr: shortDay(p.date) }) : ""}${v.status === "Written off" ? "" : btn(p.waive ? "Undo" : "Edit", p.waive ? "unwaive" : "pay", { id: p.id, sr: shortDay(p.date) })}</div>`;
    if (shown) return void ($("[data-top]", box).outerHTML = top(l, v, mine));
    box.innerHTML = `${top(l, v, mine)}<div class="fx-grid">${card(inst ? "Schedule" : "Repayment date", v.schedule.map(x => `<div class="fx-row"><span>${inst ? `${x.n}. ` : ""}${longDay(x.due)} <small>${x.left && x.left !== x.amt ? `${money(x.left)} left` : ""}</small></span><span class="fx-end"><b>${money(x.amt)}</b>${l.off ? "" : statusOf(x.status)}</span></div>`).join(""))}
      ${card("Repayments", (v.pays.length ? v.pays.map(rowsOf).join("") : none("None yet.")) + (v.penalties.length ? v.penalties.map(p => row(`Penalty${inst ? `, instalment ${p.n}` : ""} <small>${shortDay(p.date)}</small>`, money(p.amt))).join("") : ""))}
      ${card("Terms", `${l.ref ? row("Reference", esc(l.ref)) : ""}${row("Amount", money(l.amt))}${row("Date", longDay(l.date))}${row("Interest", l.type === "none" ? "None" : l.type === "fee" ? `Fixed fee, ${money(l.fee)}` : `${INTEREST[l.type][0]}, ${rate}% a ${l.per}`)}${l.pen?.type && l.pen.type !== "none" ? row("Late penalty", `${l.pen.type === "fixed" ? money(l.pen.amt) : `${l.pen.rate / 100}% of what is overdue`}, after ${l.pen.grace} day${l.pen.grace === 1 ? "" : "s"}`) : ""}${l.book === "business" ? row("Money", "Business") : l.pot ? row("Pot", POTS[l.pot].label) : ""}${l.phone ? row("Phone", esc(l.phone)) : ""}${row("Text me on due dates", l.sms ? "Yes" : "No")}${l.dir === "adv" ? row("Deduct from my next salary", l.deduct ? "Yes" : "No") : ""}${l.off ? row(v.status === "Written off" && l.dir !== "out" ? "Closed" : "Written off", longDay(l.off.date)) : ""}${l.terms ? `<p class="small" style="white-space:pre-wrap">${esc(l.terms)}</p>` : ""}${l.photo ? `<div>${btn('<i class="fa-solid fa-image"></i> Show the agreement photo', "photo")}</div><div data-pic></div>` : ""}`)}
      ${l.dir === "out" ? card("Receipt page", l.link ? `<p class="muted small" style="margin-top:0">Anyone with this link can see this loan's repayments, and nothing else in Finance.</p><div class="btn-row"><a class="btn btn-ghost btn-sm" href="${esc(receiptUrl(l.link))}" target="_blank" rel="noopener noreferrer">Open it</a>${btn("Copy link", "linkCopy")}${btn("Switch off", "linkOff")}</div>` : `<p class="muted small" style="margin-top:0">Off. Switch it on to give ${esc(l.person)} a private link that shows only what was lent, repaid and is left.</p>${btn("Switch on", "linkOn")}`) + card("Requests and receipts", (l.log || []).slice().reverse().map(x => row(`${LOG[x.what] || ""}${x.via ? ` <small>${F.VIA[x.via] || ""}</small>` : ""}${x.amt ? ` <small>${money(x.amt)}</small>` : ""}`, new Date(x.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))).join("") || none("None yet. Each one is noted here when you share it.")) : ""}
      ${card("Change it", `<div class="btn-row">${v.open && v.owed.interest + v.owed.penalty ? btn("Reduce the interest", "waive") : ""}${v.open && l.dir !== "adv" ? btn(l.dir === "out" ? "Write off" : l.dir === "in" ? "They cancelled it" : "Turn into capital", "close") : ""}${l.off ? btn("Open again", "reopen") : btn("Edit loan", "edit")}${btn("Delete", "remove")}</div><p class="muted small">Delete is only for a mistake. It also removes the entries this loan made.</p>`)}</div>`;
  };
  const top = (l, v, mine) => `<section class="card" data-top style="margin-bottom:18px"><div class="card-head"><div><h3>${esc(F.name(l))}</h3>${l.ref ? `<p>${esc(l.ref)}</p>` : ""}</div>${v.late.length ? statusOf("Late") : statusOf(l.off && l.dir !== "out" ? "Repaid" : v.status).replace("Repaid", l.off && l.dir !== "out" ? "Closed" : "Repaid")}</div><div class="kpis fx-kpis">${kpi(mine ? "Left to come" : "Left to repay", v.all, v.owed.penalty ? `${money(v.owed.penalty)} of it is penalties` : v.toCome || v.owed.interest ? "With the agreed interest" : "No interest")}${kpi("If settled today", v.owed.total, v.owed.interest ? `${money(v.owed.interest)} of it is interest` : "The original amount")}${kpi("Repaid so far", v.repaid, v.repaid ? `${money(sum(v.pays, p => p.interest + p.penalty))} was interest` : "Nothing yet")}${v.next ? `<div class="kpi"><small>Next</small><strong>${money(v.next.left)}</strong><span>${longDay(v.next.due)}</span></div>` : ""}</div>${v.open ? `<div class="btn-row" style="margin-top:14px">${btn(mine ? "Record repayment" : "Record what you repaid", "repay", { main: true })}${l.dir === "out" ? btn('<i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Request repayment', "ask") : ""}</div>` : ""}${l.type === "compound" && v.open ? warn("This debt grows every month while it is unpaid.") : ""}</section>`;
  live1(view, paint);
}

// ---------- me and the business ----------
export function ownerPage(view, params) {
  if (params[0]) return loanPage(view, params[0], "owner");
  view.innerHTML = `<div data-p></div><div class="fx-grid" data-g></div><div class="fx-grid" style="margin-top:18px">${closedCard()}</div>`;
  act(view, { biz: () => F.loanForm("biz"), adv: () => F.loanForm("adv"), cap: () => F.capitalForm(), closed: () => showClosed(view, ["biz", "adv"]) });
  live1(view, () => {
    const d = live.debt || {}, n = open() ? I.advances(live.years, today()) : 0, s = I.salaryFor(live.salary, today().slice(0, 7))?.amt || 0, w = [];
    if (n > 2) w.push(`<b>You have borrowed from the business ${n} times in the last 3 months.</b>`); if (s && (d.adv || 0) > s) w.push(`<b>You owe the business more than one month's salary.</b>`);
    $("[data-p]", view).innerHTML = `${soon()}${w.length ? warn(w.join("<br>")) : ""}<div class="toolbar"><p class="muted" style="margin:0;flex:1 1 260px">Money that moves between you and the business. None of it is income or spending.</p>${btn("Lend to the business", "biz", { main: true })}${btn("Put in capital", "cap")}${btn("Borrow from the business", "adv")}</div>
      <div class="kpis fx-kpis">${kpi("Business owes you", d.biz || 0, "Your loans to it, before interest")}${kpi("You owe the business", d.adv || 0, d.adv ? "Apart from your salary" : "Nothing borrowed")}${kpi("Your capital", d.cap || 0, "Put in for good")}</div>`;
    $("[data-g]", view).innerHTML = card("Business owes you", loanList(loans(["biz"]), "The business doesn't owe you anything.")) + card("You owe the business", loanList(loans(["adv"]), "You haven't borrowed from the business."));
  });
}

// ---------- bills ----------
export function billsPage(view) {
  view.innerHTML = `<div data-p></div><div class="fx-grid" data-g></div>`;
  const of = id => live.costs.find(c => c.id === id);
  act(view, { add: () => F.billForm(), edit: id => F.billForm(of(id)), paid: id => F.payBill(of(id)), quick: i => { const [name, book, cat, repeat, amt] = F.SUGGEST[i], top = cat.startsWith("topup:"); F.billForm(null, { name, book, repeat, amt, ...(top ? { acct: cat.slice(6) } : { cat }) }); } });
  live1(view, () => {
    const all = [...(live.costs || [])].sort((a, b) => a.due.localeCompare(b.due)), names = all.map(c => c.name.toLowerCase()), quick = F.SUGGEST.map((s, i) => [s, i]).filter(([s]) => !names.includes(s[0].toLowerCase()));
    const line = c => `<div class="fx-cost"><span class="grow"><b>${esc(c.name)}</b><small>${c.due < today() ? '<span class="bad">Overdue:</span> ' : "Due "}${longDay(c.due)} · ${repeatText(c)} · ${c.acct ? "Wallet top-up" : CATS[I.billBook(c)][c.cat]?.[0] || "Other"}${I.billBook(c) === "personal" ? ` · ${POTS[c.pot || "living"].label}` : ""}</small></span><b>${money(c.amt)}</b><span class="btn-row">${open() ? btn("Mark paid", "paid", { id: c.id, sr: c.name }) : ""}${btn("Edit", "edit", { id: c.id, sr: c.name })}</span></div>`;
    const block = book => { const l = all.filter(c => I.billBook(c) === book), due = billsDue(l, addDays(today(), COST_DAYS), book).amt, s = I.setAside(live.costs, book, today()); return card(book === "business" ? "Business" : "Personal", l.length ? l.map(line).join("") + row(`Due in the next ${COST_DAYS} days`, money(due), "fx-total") + (s.monthly ? row("Put aside each month <small>for yearly bills</small>", money(s.monthly)) + row("Should be put aside by now", money(s.byNow)) : "") : none("None yet.")); };
    $("[data-p]", view).innerHTML = `${soon()}<div class="toolbar"><p class="muted" style="margin:0;flex:1 1 260px">You're reminded 7 days and 1 day before, or the day before for weekly bills. “Mark paid” records the expense.</p>${btn('<i class="fa-solid fa-plus"></i> Add a bill', "add", { main: true })}</div>${quick.length ? `<div class="fx-quick" role="group" aria-label="Quick add">${quick.map(([s, i]) => `<button type="button" class="btn btn-ghost btn-sm" data-do="quick" data-id="${i}"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${s[0]}${s[4] ? `, ${money(s[4])}` : ""}</button>`).join("")}</div>` : ""}`;
    $("[data-g]", view).innerHTML = block("business") + block("personal");
  });
}

// ---------- prepaid wallets ----------
export function prepaidPage(view) {
  view.innerHTML = `<div data-p></div><div class="fx-pots three" data-g></div>`;
  const of = k => prepaid().find(p => p.key === k);
  act(view, { top: k => F.topupForm(k), use: k => F.useForm(of(k)), edit: k => F.walletForm(of(k)), add: () => F.walletForm(), month: () => F.connectMonth() });
  live1(view, () => {
    const l = prepaid(), m = I.month(live.years, today()).b || {};
    $("[data-p]", view).innerHTML = `${soon()}<div class="toolbar"><p class="muted" style="margin:0;flex:1 1 260px">Money paid ahead to your providers. It becomes a cost only when it is used.</p>${btn("Top up", "top", { main: true })}${btn("ProfJero Connect month", "month")}${btn("Add a wallet", "add")}</div>
      <div class="kpis fx-kpis">${kpi("Total prepaid", sum(l, p => p.left), `In ${l.filter(p => p.left).length} wallets`)}${kpi("Used this month", m.used || 0, "Counted as cost of sales")}</div>`;
    $("[data-g]", view).innerHTML = l.map(p => `<div class="fx-pot"><small>${esc(p.name)}</small><strong>${money(p.left)}</strong><em>${p.checked ? `Checked ${longDay(p.checked)}` : "Balance not checked yet"}</em><div class="btn-row">${btn("Top up", "top", { id: p.key, sr: p.name })}${btn("Update", "use", { id: p.key, sr: p.name })}${btn("Edit", "edit", { id: p.key, sr: p.name })}</div></div>`).join("");
  });
}

// ---------- equipment, platforms, investments ----------
export function assetsPage(view) {
  view.innerHTML = `<div data-p></div><div class="fx-grid" data-g></div>`;
  const of = id => live.items.find(i => i.id === id);
  act(view, { gear: () => F.assetForm(), gearEdit: id => F.assetForm(of(id)), sell: id => F.sellForm(of(id)), plat: () => F.platformForm(), inv: () => F.investForm(), invEdit: id => F.investForm(of(id)), got: id => F.matureForm(of(id)), old: async () => { const b = $("[data-old]", view); b.innerHTML = none("Loading…"); try { const l = (await fin.closedItems()).filter(i => ["asset", "invest"].includes(i.kind)); b.innerHTML = l.map(i => row(`${esc(i.name)} <small>${i.kind === "asset" ? `sold or retired ${longDay(i.sold.date)}` : `paid out ${longDay(i.done.date)}`}</small>`, money(i.kind === "asset" ? i.sold.amt : i.done.got))).join("") || none("None yet."); } catch { b.innerHTML = none("They couldn't be loaded. Check your connection."); } } });
  live1(view, () => {
    const gear = live.items.filter(i => i.kind === "asset").sort((a, b) => b.date.localeCompare(a.date)), inv = live.items.filter(i => i.kind === "invest").sort((a, b) => (a.due || "~").localeCompare(b.due || "~")), P = platforms(), pl = Object.entries(live.plat || {}).filter(([, p]) => p.inv || p.in || p.out);
    $("[data-p]", view).innerHTML = `${soon()}<div class="toolbar"><p class="muted" style="margin:0;flex:1 1 260px">Kept out of monthly expenses, so a big purchase doesn't hide how the month went.</p>${btn("Add equipment", "gear", { main: true })}${btn("Platform spending", "plat")}${btn("Add an investment", "inv")}</div>
      <div class="kpis fx-kpis">${kpi("Equipment value now", sum(gear, a => assetValue(a, today())), `${money(sum(gear, a => a.amt))} when bought`)}${kpi("Put into platforms", sum(pl, ([, p]) => p.inv || 0), "Not counted in net worth")}${kpi("Personal investments", live.inv || 0, "From your pots")}</div>`;
    $("[data-g]", view).innerHTML = card("Equipment", gear.length ? gear.map(a => `<div class="fx-cost"><span class="grow"><b>${esc(a.name)}</b><small>${money(a.amt)} on ${longDay(a.date)} · lasts ${a.years} year${a.years > 1 ? "s" : ""}${a.use && a.use !== "other" ? ` · ${esc(STUDIO[a.use] || P[a.use] || "")}` : ""}</small>${bar2(assetValue(a, today()) / a.amt * 100, "var(--brand)")}</span><b>${money(assetValue(a, today()))}</b><span class="btn-row">${btn("Sold", "sell", { id: a.id, sr: a.name })}${btn("Edit", "gearEdit", { id: a.id, sr: a.name })}</span></div>`).join("") : none("No equipment yet. Add your laptop, printer or press."))
      + card("Platforms", pl.length ? pl.map(([k, p]) => { const net = (p.in || 0) - (p.out || 0), back = p.inv ? Math.round(net / p.inv * 100) : null; return `<div class="fx-plat"><div class="top"><b>${esc(P[k] || k)}</b><span class="muted small">${back === null ? "Nothing invested yet" : `${Math.max(0, back)}% earned back`}</span></div>${bar2(back ?? 0, "#0B7A5C")}${row("Invested", money(p.inv || 0))}${row("Income", money(p.in || 0))}${row("Running costs", money(-(p.out || 0)))}${row("Return so far", money(net - (p.inv || 0)), "fx-total")}</div>`; }).join("") : none("Record what you spend building each platform, to compare it with what it earns."))
      + card("Personal investments", inv.length ? inv.map(i => `<div class="fx-cost"><span class="grow"><b>${esc(i.name)}</b><small>${INVEST[i.type] || "Other"} · ${POTS[i.pot].label} · ${longDay(i.date)}${i.due ? ` · ${i.due <= today() ? '<span class="bad">matured</span>' : "matures"} ${longDay(i.due)}` : ""}${i.expect ? ` · expects ${money(i.expect)}` : ""}</small></span><b>${money(i.amt)}</b><span class="btn-row">${btn("Money received", "got", { id: i.id, sr: i.name })}${btn("Edit", "invEdit", { id: i.id, sr: i.name })}</span></div>`).join("") : none("No investments yet."))
      + card("Finished", `<div data-old>${btn("Show sold and paid out", "old")}</div>`);
  });
}

// ---------- goals, tithe, giving ----------
export function goalsPage(view) {
  view.innerHTML = `<div data-p></div><div class="fx-grid" data-g></div>`;
  act(view, { add: () => F.goalForm(), edit: id => F.goalForm(id), money: id => F.goalMoney(id), limit: () => budgetForm("personal", "family") });
  live1(view, () => {
    const goals = Object.entries(live.goals || {}).filter(([, g]) => !g.done && g.name), used = sum(goals, ([, g]) => g.saved || 0), pot = live.bal?.savings || 0, t = I.tithe(live, live.years, today()), gave = I.giving(live.years, today()), lim = live.limits?.give || 0;
    $("[data-p]", view).innerHTML = `${soon()}${used > pot ? warn(`<b>Your goals have ${money(used - pot)} more set aside than Savings holds.</b> Lower one of them.`) : ""}<div class="toolbar"><p class="muted" style="margin:0;flex:1 1 260px">Goals share your Savings pot: ${money(pot)}, with ${money(Math.max(0, pot - used))} not set aside yet.</p>${btn('<i class="fa-solid fa-plus"></i> Add a goal', "add", { main: true })}</div>`;
    $("[data-g]", view).innerHTML = card("Savings goals", goals.length ? goals.map(([id, g]) => { const v = I.goalView(g, today()); return `<div class="fx-plat"><div class="top"><b>${esc(g.name)}</b><b>${v.share}%</b></div>${bar2(v.share, "#0B7A5C")}<p class="muted small">${money(g.saved)} of ${money(g.target)}${g.by ? ` · by ${longDay(g.by)}` : ""}${!v.left ? " · <b>Reached</b>" : v.late ? ' · <span class="bad">past its deadline</span>' : v.monthly ? ` · needs ${money(v.monthly)} a month` : ""}</p><div class="btn-row">${btn("Set aside", "money", { id, sr: g.name })}${btn("Edit", "edit", { id, sr: g.name })}</div></div>`; }).join("") : none("Add a laptop, rent, equipment or an emergency fund."))
      + card("Tithe", `${row("Due this year <small>your share of each split</small>", money(t.due))}${row("Given this year <small>spent from the Tithe pot</small>", money(t.given))}${row("Still to give", money(t.short), "fx-total")}<p class="muted small">Give it with Add expense → Personal → Church and tithe.</p>`)
      + card("Giving this month", `${lim ? bar2(gave / lim * 100, gave > lim ? "var(--red)" : "#7C3AED") : ""}${row("Family, friends and written-off loans", money(gave))}${row("Limit", lim ? money(lim) : "Not set")}${lim ? row(gave > lim ? "Over by" : "Left", money(Math.abs(lim - gave)), "fx-total") : ""}<p class="muted small">Tithe and church don't count towards this. It is also your Family and giving <a href="#/hq/budgets">budget</a>.</p>${btn(lim ? "Change the limit" : "Set a limit", "limit")}`);
  });
}

// ---------- insights ----------
export function insightsPage(view) {
  view.innerHTML = `<div data-p></div><div class="fx-grid" data-g></div>`;
  view.addEventListener("change", e => { const k = e.target.dataset.mail; if (!k) return; const to = fb.auth.currentUser?.email || ""; fin.set({ emails: { [k]: e.target.checked, ...(to ? { to } : {}) } }, `${k === "weekly" ? "Weekly" : "Monthly"} email ${e.target.checked ? "on" : "off"}`, { emails: { [k]: !e.target.checked } }); toast(e.target.checked ? "Switched on" : "Switched off"); });
  act(view, { phone: () => F.phoneForm() });
  const cat = c => CATS.personal[c]?.[0] || c;
  live1(view, () => {
    const t = today(), w = I.week(live.years, addDays(I.monday(t), -7), live.start), f = I.forecast(live.years, live, t, live.start), p = I.patterns(live.years, t, live.start), to = live.emails?.to || fb.auth.currentUser?.email || "";
    $("[data-p]", view).innerHTML = soon();
    $("[data-g]", view).innerHTML = card("Last week", w.total ? `<p style="margin-top:0">You spent <b>${money(w.total)}</b>${w.change === null ? "." : `, ${change(w)}.`}</p>${w.usual === null ? none("Your usual week appears after about 4 weeks of entries.") : row("Your usual week", money(w.usual))}${w.up.map(x => row(`${cat(x.cat)} <small>more than usual</small>`, `+ ${money(x.by)}`)).join("")}${Object.keys(KINDS).map(k => bar(KINDS[k], w.kinds[k], w.total, { need: "#0A60EE", want: "#D08A0B", gave: "#7C3AED" }[k])).join("")}` : none("Nothing was spent last week."), `<span class="muted small">${shortDay(w.from)} to ${shortDay(w.to)}</span>`)
      + card("What's ahead", f?.out ? `<p style="margin-top:0">${f.left <= 0 ? "<b>Living is empty.</b>" : `At your recent pace, about ${money(f.perDay)} a day, <b>Living runs out on ${longDay(f.out)}</b>.`}</p>${none("Worked out from the last 4 weeks, or since you started.")}` : none(f?.long ? "At your recent pace, Living lasts more than 90 days." : "This appears after a week of spending from Living."))
      + card("Patterns", [p.days.length && p.weeks > 1 ? `<p style="margin-top:0">You spend most on ${p.days.map(d => `<b>${d.day}</b>, about ${money(d.each)}`).join(", then ")}.</p>` : "", ...p.rising.map(x => `<p><b>${cat(x.cat)}</b> has gone up 3 months in a row, from ${money(x.list[0])} to ${money(x.list.at(-1))}.</p>`), ...p.large.map(x => `<p><b>Unusually large:</b> ${money(x.amt)} on ${cat(x.cat)}, ${longDay(x.date)}. A usual day is ${money(x.usual)}.</p>`)].join("") || none("Nothing stands out yet."), p.ready ? "" : '<span class="muted small">Monthly trends need 4 full months</span>')
      + card("Emails and texts to you", `<label class="fx-check"><input type="checkbox" data-mail="weekly" ${live.emails?.weekly ? "checked" : ""}> Weekly summary, on Mondays</label><br><label class="fx-check"><input type="checkbox" data-mail="monthly" ${live.emails?.monthly ? "checked" : ""}> Monthly report, on the 1st</label><p class="muted small">Sent to ${esc(to)}, not the business inbox. They show private figures, so they stay off until you switch them on.</p>${row("Loan reminders by text", esc(live.smsTo || "Your business number"))}${btn("Change number", "phone")}<p class="muted small">Only for loans where you switched on “text me”.</p>`);
  });
}
