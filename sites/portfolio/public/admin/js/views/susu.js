// Susu groups (HQ → Personal, only you). The sums are in finance-susu.js.
import { $, $$, esc, toast } from "../core.js";
import { fin, live, onState, today, open, sheet, amountField, readAmount, choices, pick, val, savedNote, notYet } from "../finance-app.js";
import { F, potOptions, dated, had, whole, cedis } from "../finance-forms.js";
import { row, none, early, kpi, warn, card, statusOf, keep } from "./finance-ui.js";
import { POTS, money, plain, toPesewas, shortDay, longDay, weekdayOf, isDay, addDays } from "../finance-core.js";
import { EVERY, TYPES, typeOf, fresh, dates, howOften, susuView, compare, susuProblem, payoutNote, closed, nextDates } from "../finance-susu.js";

const btn = (label, act, o = {}) => `<button type="button" class="btn ${o.main ? "btn-primary" : "btn-ghost"} btn-sm ${o.cls || ""}" data-do="${act}" ${o.id ? `data-id="${esc(o.id)}"` : ""}>${label}${o.sr ? `<span class="sr-only">: ${esc(o.sr)}</span>` : ""}</button>`;
const bar = share => `<div class="fx-track" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, share))}%;--c:var(--brand)"></i></div>`;
const STATE = { Paid: "published", Missed: "cancelled", Owed: "cancelled", "Due today": "pending", "Coming up": "" };
const chip = s => `<span class="status ${STATE[s]}">${s}</span>`;
const when = d => `${weekdayOf(d).slice(0, 3)} ${shortDay(d)}`;
const o = note => ({ start: live.start, ...(note ? { note: { text: note } } : {}) });
/** Saves a changed group, or says what is wrong. Closes the round when this was the last thing missing. */
const put = (before, after, note) => {
  const next = after.end || before?.end ? after : closed(after, today()), bad = susuProblem(next, live.start, today(), before); if (bad) throw new Error(bad);
  fin.saveItem(before, next, o(note)); return !!next.end && !before?.end;
};
const safe = f => { try { f(); } catch (e) { toast(e.message, "error"); } };
const id = p => `${p}${Date.now().toString(36)}`;
const told = (isClosed, amt) => isClosed ? toast("Saved. Everything is in, so this round is closed.") : savedNote(amt);

// ---------- amounts stay hidden until asked for ----------
let shown = false;
const MASK = '<span class="su-mask"><span aria-hidden="true">GH₵ ••••</span><span class="sr-only">Amount hidden</span></span>';
const m = n => shown ? money(n) : MASK;
const eye = () => btn(`<i class="fa-solid fa-eye${shown ? "-slash" : ""}" aria-hidden="true"></i> ${shown ? "Hide amounts" : "Show amounts"}`, "eye");
addEventListener("pj:hq-lock", () => { shown = false; });
addEventListener("hashchange", () => { if (!/^#\/hq\/susu(\/|$)/.test(location.hash)) shown = false; });
const many = n => `${n} contribution${n === 1 ? "" : "s"}`;
/** "Collected. Still to pay: 7 contributions (GH₵ 350.00)" */
const stillTo = v => v.todo.length ? `Still to pay: ${many(v.todo.length)}${shown ? ` (${money(v.left)})` : ""}` : "Every contribution is paid";

function verdict(i, v, show = shown) {
  const c = compare(i, v); if (!c) return ""; const fee = c.final && c.state === "less" && c.by === i.fee, $m = n => show ? money(n) : MASK;
  const text = c.final ? { same: `You received ${$m(v.got)}, the same as you paid in.`, less: `You received ${$m(v.got)}. That is ${$m(c.by)} less than the ${$m(c.against)} you paid in${fee ? ", which is the collector's fee" : ""}.`, more: `You received ${$m(v.got)}. That is ${$m(c.by)} more than the ${$m(c.against)} you paid in.` }[c.state]
    : `You received ${$m(v.got)} and have paid in ${$m(v.put)} so far. ${{ same: "Once you pay the rest, they match.", less: `Once you pay the rest, the payout will be ${$m(c.by)} less than you paid in.`, more: `Once you pay the rest, the payout will be ${$m(c.by)} more than you paid in.` }[c.state]}`;
  const good = c.state === "same" || fee;
  return `<div class="callout ${good ? "ok" : c.state === "less" ? "warn" : ""}" role="status"><i class="fa-solid fa-${good ? "circle-check" : c.state === "less" ? "triangle-exclamation" : "circle-info"}" aria-hidden="true"></i><div>${c.final ? `<b>${fee ? "As expected." : { same: "It matches.", less: "Less than you paid in.", more: "More than you paid in." }[c.state]}</b> ` : ""}${text}</div></div>`;
}

export function susuPage(view, params) { return params[0] ? onePage(view, decodeURIComponent(params[0])) : listPage(view); }

// ---------- the groups ----------
function groupCard(i) {
  const v = susuView(i, today()), late = v.owed.length, next = v.next;
  const money2 = !shown ? "" : i.end ? `<span class="top"><small>Received</small><b>${money(v.got)}</b></span>` : `<span class="top"><small>Each contribution</small><small>${money(i.amt)}</small></span>${v.got ? "" : `<span class="su-line">Saved in susu: <b>${money(v.put)}</b></span><span class="su-line">Expected payout: <b>${money(v.expect)}</b> on ${longDay(i.turn)}</span>`}${v.loan ? `<span class="top"><small>Loan you owe this susu</small><b>${money(v.loan)}</b></span>` : ""}`;
  return `<a class="fx-loan su-card" href="#/hq/susu/${encodeURIComponent(i.id)}"><span class="top"><b>${esc(i.name)}</b>${i.end ? '<span class="status published">Closed</span>' : late ? `<span class="status cancelled">${late} owed</span>` : v.next?.date === today() ? chip("Due today") : ""}</span>
    <span class="top"><small>${TYPES[v.type][0]}</small><small>${howOften(i)}</small></span>
    ${i.end ? "" : `<span class="top"><small>Next contribution</small><b>${next ? when(next.date) : "None left"}</b></span>`}
    <span class="top"><small>${i.end ? "Closed" : v.got ? "Payout" : "Payout date"}</small><b>${i.end ? longDay(i.end.date) : v.got ? v.type === "turns" ? "Collected" : "Received" : longDay(i.turn)}</b></span>
    ${v.collected ? `<span class="top"><small>Collected. ${stillTo(v)}</small></span>` : ""}${v.loan && !shown ? '<span class="top"><small>A loan from this susu is still to be repaid</small></span>' : ""}${money2}
    <span class="top"><small>${v.paid} of ${i.count} paid${v.missed ? ` · ${v.missed} missed` : ""}</small></span>${bar(v.paid / i.count * 100)}</a>`;
}
const tile = (l, v, s) => `<div class="kpi"><small>${l}</small><strong>${m(v)}</strong><span>${s}</span></div>`;
function listPage(view) {
  let old = null; view.innerHTML = '<div data-p></div><div class="fx-grid" data-g></div>';
  const oldList = () => old.map(groupCard).join("") || none("None yet.");
  view.addEventListener("click", async e => {
    const b = e.target.closest("[data-do]"); if (!b) return; if (b.dataset.do === "add") return groupForm();
    if (b.dataset.do === "eye") { shown = !shown; paint(); if (old) $("[data-old]", view).innerHTML = oldList(); return $("[data-do=eye]", view).focus(); }
    const box = $("[data-old]", view); box.innerHTML = none("Loading…");
    try { old = (await fin.closedItems()).filter(i => i.kind === "susu").sort((a, c) => c.end.date.localeCompare(a.end.date)); box.innerHTML = oldList(); } catch { box.innerHTML = none("They couldn't be loaded. Check your connection."); }
  });
  const paint = () => {
    if (!view.isConnected || !live.ready) return;
    const l = live.items.filter(i => i.kind === "susu").map(i => ({ i, v: susuView(i, today()) })).sort((a, b) => (b.v.owed.length > 0) - (a.v.owed.length > 0) || (a.v.next?.date || "~").localeCompare(b.v.next?.date || "~")), sum = f => l.reduce((t, x) => t + f(x.v), 0);
    $("[data-p]", view).innerHTML = `${open() ? "" : early()}<div class="toolbar"><p class="muted" style="margin:0;flex:1 1 260px">Contributions are your own money set aside with the group, so they aren't counted as spending, and your payout isn't income.</p><div class="btn-row">${eye()}${btn('<i class="fa-solid fa-plus" aria-hidden="true"></i> Add a group', "add", { main: true })}</div></div>
      <div class="kpis fx-kpis">${tile("Saved in susu", sum(v => v.got ? 0 : v.put), "Groups that haven't paid you out")}${tile("Late contributions", sum(v => v.owedAmt), "Past their day")}${tile("You owe your groups", sum(v => v.loan + Math.max(0, v.got ? -v.position : 0)), "Loans, and turns you've collected")}</div>`;
    const box = $("[data-g]", view), first = card("Your groups", l.length ? l.map(x => groupCard(x.i)).join("") : none(live.itemsReady ? "No groups yet. Add the one you contribute to now." : "Loading…"));
    if (!box.children.length) box.innerHTML = first + card("Closed rounds", `<div data-old>${btn("Show closed rounds", "old")}</div>`); else box.firstElementChild.outerHTML = first;
  };
  keep(onState(paint));
}

// ---------- one group ----------
function onePage(view, key) {
  let i = null, all = false; view.innerHTML = none("Loading…");
  const find = d => i.pays.find(p => p.dates.includes(d));
  const map = {
    eye: () => { shown = !shown; paint(); $("[data-do=eye]", view)?.focus(); },
    pay: () => payForm(i), payout: () => payoutForm(i), loan: () => loanForm(i), repay: () => repayForm(i), edit: () => groupForm(i), finish: () => finishForm(i), all: () => { all = !all; paint(); },
    one: d => payForm(i, [d]),
    missed: d => safe(() => { toast(put(i, { ...i, missed: [...(i.missed || []), d] }) ? "Everything is in, so this round is closed." : `${shortDay(d)} marked as missed`); }),
    undo: d => safe(() => {
      const p = find(d); if (!p) { put(i, { ...i, missed: i.missed.filter(x => x !== d) }); return toast("Undone"); }
      if (p.dates.length > 1 && !confirm(`${p.dates.length} contributions were paid together. Undo all of them? ${money(p.amt)} goes back into ${POTS[p.pot].label}.`)) return;
      put(i, { ...i, pays: i.pays.filter(x => x !== p) }, `${i.name}: a payment of ${money(p.amt)} undone`); toast(p.opening ? "Undone" : `Undone. ${money(p.amt)} is back in ${POTS[p.pot].label}.`);
    }),
    drop: g => safe(() => { const x = i.got.find(y => y.id === g); if (confirm(`Remove the payout of ${money(x.amt)}? The pot is corrected.`)) { put(i, { ...i, got: i.got.filter(y => y !== x), backs: (i.backs || []).filter(b => b.via !== g) }, `${i.name}: the payout of ${money(x.amt)} removed`); toast("Removed"); } }),
    unloan: g => safe(() => { const x = i.loans.find(y => y.id === g); if (confirm(`Remove the loan of ${money(x.amt)}? The pot is corrected.`)) { put(i, { ...i, loans: i.loans.filter(y => y !== x) }, `${i.name}: the loan of ${money(x.amt)} removed`); toast("Removed"); } }),
    unback: g => safe(() => { const x = i.backs.find(y => y.id === g); if (confirm(`Remove the repayment of ${money(x.amt)}? The pot is corrected.`)) { put(i, { ...i, backs: i.backs.filter(y => y !== x) }, `${i.name}: a loan repayment of ${money(x.amt)} removed`); toast("Removed"); } }),
    reopen: () => safe(() => { const { end, ...r } = i, bad = susuProblem(r, live.start, today(), i); if (bad) throw new Error(bad); fin.saveItem(i, r, o(`${i.name}: opened again`)); toast("Opened again"); })
  };
  view.addEventListener("click", e => { const b = e.target.closest("[data-do]"); if (b) map[b.dataset.do]?.(b.dataset.id); });
  const line = x => `<div class="fx-cost su-row"><span class="grow"><b>${when(x.date)}</b><small>${x.n} of ${i.count}${x.pay ? x.pay.opening ? " · before Finance started" : ` · paid ${shortDay(x.pay.date)} from ${POTS[x.pay.pot].label}` : ""}</small></span>${chip(x.status)}${i.end || !open() ? "" : `<span class="btn-row">${["Paid", "Missed"].includes(x.status) ? btn("Undo", "undo", { id: x.date, sr: when(x.date) }) : btn("Mark paid", "one", { id: x.date, sr: when(x.date) }) + (x.date <= today() ? btn("Mark missed", "missed", { id: x.date, sr: when(x.date) }) : "")}</span>`}</div>`;
  const part = (x, text, act) => `<div class="fx-cost"><span class="grow"><b>${m(x.amt)}</b><small>${text}</small></span>${i.end || !act ? "" : btn("Remove", act, { id: x.id, sr: longDay(x.date) })}</div>`;
  const acts = v => {
    if (!open()) return ""; if (i.end) return btn("Open again", "reopen");
    const lock = !v.payoutOpen && !v.got;
    return `${v.todo.length ? btn(i.every === "day" ? "Mark days paid" : "Mark paid", "pay", { main: true }) : ""}${v.got ? "" : lock ? '<button type="button" class="btn btn-ghost btn-sm" disabled aria-describedby="su-lock"><i class="fa-solid fa-lock" aria-hidden="true"></i> Record payout</button>' : btn("Record payout", "payout", { main: !v.todo.length })}${lock && v.type === "end" ? btn("Take a loan from this susu", "loan") : ""}${v.loan ? btn("Repay the loan", "repay") : ""}${v.done ? btn("Close this round", "finish", { main: true }) : v.lost ? btn("Close without a payout", "finish") : ""}`;
  };
  const paint = () => {
    if (!view.isConnected) return; if (!i || i.deleted || i.kind !== "susu") { view.innerHTML = `<div class="empty-page"><h2>This group isn't here</h2><a class="btn btn-primary" href="#/hq/susu">All groups</a></div>`; return; }
    const v = susuView(i, today()), now = v.todo.filter(x => x.date <= today()), soon = v.todo.filter(x => x.date > today()).slice(0, 3), lock = !v.payoutOpen && !v.got && !i.end;
    const hero = i.end ? ["Round closed", m(v.got), `Received in this round, closed ${longDay(i.end.date)}`] : v.collected ? ["Collected", m(v.got), stillTo(v)] : v.got ? ["Payout received", m(v.got), v.loan ? "The loan is still to be repaid" : stillTo(v)] : ["Saved in susu", m(v.put), `Expected payout: ${m(v.expect)} on ${longDay(i.turn)}`];
    view.innerHTML = `<div class="toolbar"><a href="#/hq/susu" style="flex:1"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> All groups</a>${eye()}</div>
      <section class="fx-hero su-hero"><small>${esc(i.name)}: ${hero[0]}</small><strong>${hero[1]}</strong><span>${hero[2]}</span><span class="su-sub">${[`${v.paid} of ${i.count} paid`, i.collector ? `Collector: ${esc(i.collector)}` : "", TYPES[v.type][0]].filter(Boolean).join(" · ")}</span></section>
      ${v.got ? verdict(i, v) : ""}${v.loan && !i.end ? warn(`<b>You owe this susu ${m(v.loan)}.</b> ${v.got ? "Repay it to close the round." : "It can come out of your payout, or you can repay it separately."}`) : ""}${!i.end && v.turnDue ? warn(`<b>Your payout was due on ${longDay(i.turn)}.</b> Record it when you receive it.`) : ""}
      <div class="btn-row su-acts">${acts(v)}${i.end ? "" : btn("Edit", "edit")}</div>${lock && open() ? `<p class="muted small su-lock" id="su-lock"><i class="fa-solid fa-lock" aria-hidden="true"></i> ${payoutNote(i)}${v.type === "end" ? " Money you get from the group before then is a loan." : ""}</p>` : ""}
      <div class="fx-grid">${card("Your money in this group", `${row(`Put in so far <small>${v.paid} of ${i.count} contributions</small>`, m(v.put))}${row(`Each contribution <small>${howOften(i)}, from ${POTS[i.pot].label}</small>`, m(i.amt))}${row(`Late now <small>${v.owed.length ? `${v.owed.length} past their day` : "nothing late"}</small>`, v.owedAmt ? `<span class="bad">${m(v.owedAmt)}</span>` : m(0))}${row("Still to pay in this round", m(v.left), "fx-total")}${v.missed ? row("Missed", `${v.missed}`) : ""}`)}
      ${card("Your payout", `${row(v.type === "turns" ? "Your turn" : "Payout date", longDay(i.turn))}${row(`Expected${v.missed ? ` <small>after ${v.missed} missed</small>` : ""}`, m(v.expect))}${i.fee ? row("Collector's fee <small>taken when the round closes</small>", m(i.fee)) : ""}${v.loan && !v.got ? row("Left after repaying the loan", m(Math.max(0, v.expect - v.loan))) : ""}${(i.got || []).map(g => part(g, g.opening ? "Received before Finance started" : `Received ${longDay(g.date)} into ${POTS[g.pot].label}`, "drop")).join("") || none("Not received yet.")}${i.end ? row(`Closed ${longDay(i.end.date)}`, v.diff < 0 ? `${m(-v.diff)} counted as ${v.got ? "the collector's fee" : "a loss"}` : v.diff > 0 ? `${m(v.diff)} counted as income` : "Nothing left over") : ""}`)}
      ${i.loans?.length ? card("Loan from this susu", `${i.loans.map(l => part(l, l.opening ? "Already owed when Finance started" : `Taken ${longDay(l.date)} into ${POTS[l.pot].label}`, "unloan")).join("")}${(i.backs || []).map(b => part(b, b.via ? `Repaid ${longDay(b.date)} from the payout` : `Repaid ${longDay(b.date)} from ${POTS[b.pot].label}`, b.via ? "" : "unback")).join("")}${row("Still owed", m(v.loan), "fx-total")}`) : ""}
      <section class="card su-list"><div class="card-head"><h3>Contributions</h3>${btn(all ? "Show less" : `Show all ${i.count}`, "all")}</div>${(all ? v.list : [...now, ...soon]).map(line).join("") || none("Every contribution is settled.")}${!all && v.todo.length > now.length + soon.length ? none(`and ${v.todo.length - now.length - soon.length} more, until ${longDay(v.last)}`) : ""}</section></div>`;
  };
  keep(fin.onItem(key, x => { i = x; paint(); })); keep(onState(() => i && paint()));
}

// ---------- forms ----------
export function groupForm(edit) {
  const e = edit || { every: "week", date: today(), pot: "savings", count: "", expect: 0 }, fixed = !!edit && !!(edit.pays?.length || edit.missed?.length), typed0 = edit && !fresh(edit);
  const kind = d => typed0 ? typeOf(e) : $("[name=type]:checked", d)?.value || "";
  const read = d => { const amt = toPesewas(val(d, "amt")) || 0, count = whole(val(d, "count")), opening = edit ? !!edit.opening : $("[name=opening]", d).checked, type = kind(d); return { type, amt, count, opening, fee: type === "end" ? toPesewas(val(d, "fee")) || 0 : 0, every: fixed ? e.every : pick(d, "every"), skipSun: fixed ? !!e.skipSun : $("[name=skipSun]", d).checked, date: fixed ? e.date : val(d, "date") }; };
  const types = typed0 ? `<div class="su-type"><b>${TYPES[typeOf(e)][0]}</b><small>The type can't change once contributions are recorded.</small></div>` : `<fieldset class="fx-set su-types"><legend>Type</legend>${Object.entries(TYPES).map(([k, [l, t]]) => `<label class="fx-check"><input type="radio" name="type" value="${k}" ${edit && typeOf(e) === k ? "checked" : ""}><span><b>${l}</b><small>${t}</small></span></label>`).join("")}</fieldset>`;
  sheet(edit ? "Edit group" : "Add a susu group", `${amountField(edit ? plain(e.amt) : "", "Each contribution, in GH₵")}${types}${fixed ? `<p class="muted small">${howOften(e)} from ${longDay(e.date)}. This can't change once contributions are marked. A new amount applies to the ones you pay from now on.</p>` : choices("every", EVERY, e.every, "small")}
    <div class="fields">${F("Group name", "name", { value: e.name, attrs: 'maxlength="60" placeholder="e.g. Market susu"' })}${F("Collector (optional)", "collector", { value: e.collector, attrs: 'maxlength="60"' })}${fixed ? "" : F("First contribution", "date", { type: "date", value: e.date })}${F("Number of contributions", "count", { value: e.count, attrs: 'inputmode="numeric" maxlength="3" placeholder="e.g. 12"', help: "In the whole round." })}${F("Paid from pot", "pot", { options: potOptions(e.pot) })}${F("Your payout date", "turn", { type: "date", value: e.turn })}</div>
    <div class="fields" data-end>${F("Collector's fee, if any (GH₵)", "fee", { value: e.fee ? plain(e.fee) : "", attrs: 'inputmode="decimal" autocomplete="off" placeholder="0.00"', help: "Taken when the round closes." })}</div>
    <div class="fields">${F("Payout you expect (GH₵)", "expect", { value: e.expect ? plain(e.expect) : "", attrs: 'inputmode="decimal" autocomplete="off"', full: true, help: e.missed?.length ? `For the full round. ${e.missed.length} missed contribution${e.missed.length > 1 ? "s are" : " is"} taken off it for you.` : "For the full round. Any you miss are taken off it for you." })}</div>
    ${fixed ? "" : `<label class="fx-check" data-sun><input type="checkbox" name="skipSun" ${e.skipSun ? "checked" : ""}> No contribution on Sundays</label>`}${edit ? "" : `${had(false)}<div class="fields" data-had hidden>${F("Contributions already paid", "donen", { attrs: 'inputmode="numeric" maxlength="3" placeholder="0"', help: "Before Finance started. Your pots don't change." })}<div data-turns>${F("Payout already received (GH₵)", "doneg", { attrs: 'inputmode="decimal" placeholder="0.00" autocomplete="off"' })}</div><div data-end>${F("Loan you still owe this susu (GH₵)", "donel", { attrs: 'inputmode="decimal" placeholder="0.00" autocomplete="off"' })}</div></div>`}<div data-sum aria-live="polite"></div>`, {
    danger: edit ? "Delete" : "",
    onOpen: d => {
      let typed = !!edit; $("[name=amt]", d).focus();
      const paint = x => {
        if (x?.target?.name === "expect") typed = true; const r = read(d), sun = $("[data-sun]", d), box = $("[data-had]", d); if (sun) sun.hidden = r.every !== "day"; if (box) box.hidden = !r.opening;
        $$("[data-end]", d).forEach(b => b.hidden = r.type !== "end"); $$("[data-turns]", d).forEach(b => b.hidden = r.type !== "turns");
        const full = r.amt && r.count ? r.amt * r.count : 0, ok = full && r.count <= 400 && isDay(r.date), l = ok ? dates(r) : []; if (full && !typed) $("[name=expect]", d).value = plain(Math.max(0, full - r.fee));
        $("[data-sum]", d).innerHTML = ok ? `<div class="fx-split">${row("How often", howOften(r))}${row("Last contribution", longDay(l.at(-1)))}${row("You pay in, in all", money(full), "fx-total")}</div>` : "";
      };
      d.addEventListener("input", paint); d.addEventListener("change", paint); paint();
    },
    onSubmit: d => {
      const r = read(d); if (!r.type) throw new Error("Choose the type of susu.");
      const g = { ...(edit || { pays: [], missed: [], got: [] }), ...r, id: edit?.id || fin.newId(), kind: "susu", amt: readAmount(d), name: val(d, "name").trim(), collector: val(d, "collector").trim(), pot: val(d, "pot"), turn: val(d, "turn"), fee: r.type === "end" ? cedis(d, "fee", "the collector's fee") : 0, expect: cedis(d, "expect", "the payout you expect") }; if (g.every !== "day") g.skipSun = false; delete g.rows; if (!Number.isInteger(g.count)) g.count = 0;
      const bad = susuProblem(g, live.start, today(), edit || null); if (bad) throw new Error(bad);
      if (!edit && g.opening) {
        const n = val(d, "donen").trim() ? whole(val(d, "donen")) : 0, got = r.type === "turns" ? cedis(d, "doneg", "the payout already received") : 0, owe = r.type === "end" ? cedis(d, "donel", "the loan you still owe") : 0; if (!Number.isInteger(n) || n > g.count) throw new Error("Check how many contributions you've already paid.");
        if (n) g.pays = [{ id: "o", dates: dates(g).slice(0, n), amt: n * g.amt, date: live.start, pot: g.pot, opening: true }]; if (got) g.got = [{ id: "og", amt: got, date: live.start, pot: g.pot, opening: true }]; if (owe) g.loans = [{ id: "ol", amt: owe, date: live.start, pot: g.pot, opening: true }];
      }
      // Editing never closes a round by itself: one that was opened again stays open until "Close this round".
      const wrong = susuProblem(g, live.start, today(), edit || null); if (wrong) throw new Error(wrong); fin.saveItem(edit || null, g, o(edit && `${g.name} changed`)); toast("Group saved"); if (!edit) location.hash = `#/hq/susu/${g.id}`;
    },
    onDanger: () => { if (!confirm(`Delete “${edit.name}” and every entry it made? Your pots are corrected. Use this only for a mistake.`)) return false; fin.saveItem(edit, { ...edit, deleted: true }, { ...o(), note: { action: "deleted", text: edit.name } }); toast("Deleted. Your pots are corrected."); location.hash = "#/hq/susu"; }
  });
}
function payForm(i, only) {
  if (notYet()) return; const v = susuView(i, today()), now = v.todo.filter(x => x.date <= today()).length || 1, days = d => only || nextDates(i, Math.min(v.todo.length, whole(val(d, "n")) || 0), today());
  sheet(`${i.name}: mark paid`, `${only ? "" : `<div class="fields">${F("How many contributions?", "n", { value: now, attrs: `inputmode="numeric" maxlength="3"`, help: `The oldest unpaid ones first. Up to ${v.todo.length}.`, full: true })}</div>`}<div class="fx-split" data-sum aria-live="polite"></div><div class="fields">${F("From pot", "pot", { options: potOptions(i.pot) })}${dated("Date paid", "date", today(), today(), live.start)}</div>`, {
    onOpen: d => { const paint = () => { const l = days(d); $("[data-sum]", d).innerHTML = l.length ? row(l.length === 1 ? when(l[0]) : `${when(l[0])} to ${when(l.at(-1))} <small>${l.length} contributions</small>`, money(l.length * i.amt), "fx-total") : none("Enter how many."); }; d.addEventListener("input", paint); paint(); $("[name=n]", d)?.select(); },
    onSubmit: d => { const l = days(d); if (!l.length || !only && whole(val(d, "n")) > v.todo.length) throw new Error(`Enter a number from 1 to ${v.todo.length}.`); const amt = l.length * i.amt; told(put(i, { ...i, pays: [...i.pays, { id: id("p"), dates: l, amt, date: val(d, "date"), pot: val(d, "pot") }] }), amt); }
  });
}
function payoutForm(i) {
  if (notYet()) return; const v = susuView(i, today()), due = Math.max(0, v.expect), take = d => v.loan && $("[name=clear]", d)?.checked ? v.loan : 0;
  sheet(`${i.name}: payout received`, `${amountField(plain(Math.max(0, due - v.loan)), "Amount you received, in GH₵")}${v.loan ? `<label class="fx-check"><input type="checkbox" name="clear" checked> The ${money(v.loan)} loan was taken out of it</label>` : ""}<div class="fields">${F("Into pot", "pot", { options: potOptions(i.pot) })}${dated("Date", "date", today(), today(), live.start)}</div><div data-sum aria-live="polite"></div><p class="muted small">It isn't counted as income or split between your pots, because it's your own money coming back.</p>`, {
    onOpen: d => {
      let typed = false; const paint = x => {
        if (x?.target?.name === "amt") typed = true; if (x?.target?.name === "clear" && !typed) $("[name=amt]", d).value = plain(Math.max(0, due - take(d)));
        const n = toPesewas(val(d, "amt")), t = take(d); $("[data-sum]", d).innerHTML = n === null ? "" : `${t ? `<div class="fx-split">${row("Received", money(n))}${row("Loan repaid from it", money(t))}${row("Payout in all", money(n + t), "fx-total")}</div>` : ""}${n + t ? verdict(i, { ...v, got: v.got + n + t }, true) : ""}`;
      }; d.addEventListener("input", paint); d.addEventListener("change", paint); paint(); $("[name=amt]", d).select();
    },
    onSubmit: d => {
      const t = take(d), n = toPesewas(val(d, "amt")), amt = t && n === 0 ? t : readAmount(d) + t, date = val(d, "date"), pot = val(d, "pot"), g = id("g");
      told(put(i, { ...i, got: [...(i.got || []), { id: g, amt, date, pot }], ...(t ? { backs: [...(i.backs || []), { id: id("b"), amt: t, date, pot, via: g }] } : {}) }), amt - t);
    }
  });
}
function loanForm(i) {
  if (notYet()) return; const v = susuView(i, today());
  sheet("Take a loan from this susu", `<p class="muted small" style="margin:0">Money from ${esc(i.name)} before the payout opens. You owe it until you repay it, or until it's taken out of your payout.</p>${amountField("", "Amount you received, in GH₵")}<div class="fields">${F("Into pot", "pot", { options: potOptions(i.pot) })}${dated("Date", "date", today(), today(), live.start)}</div><div data-sum aria-live="polite"></div>`, {
    onOpen: d => { const paint = () => { const n = toPesewas(val(d, "amt")) || 0; $("[data-sum]", d).innerHTML = n ? `<div class="fx-split">${row("You'll owe this susu", money(v.loan + n), "fx-total")}${row("Left of your expected payout", money(Math.max(0, v.expect - v.loan - n)))}</div>${v.loan + n > v.expect ? warn("That is more than the payout you expect, so part of it has to be repaid separately.") : ""}` : ""; }; d.addEventListener("input", paint); paint(); $("[name=amt]", d).focus(); },
    onSubmit: d => { const amt = readAmount(d); put(i, { ...i, loans: [...(i.loans || []), { id: id("l"), amt, date: val(d, "date"), pot: val(d, "pot") }] }); savedNote(amt); }
  });
}
function repayForm(i) {
  if (notYet()) return; const v = susuView(i, today());
  sheet(`${i.name}: repay the loan`, `${amountField(plain(v.loan), "Amount repaid, in GH₵")}<div class="fields">${F("From pot", "pot", { options: potOptions(i.pot) })}${dated("Date", "date", today(), today(), live.start)}</div><div class="fx-split" data-sum aria-live="polite"></div>`, {
    onOpen: d => { const paint = () => { $("[data-sum]", d).innerHTML = row("Still owed after this", money(Math.max(0, v.loan - (toPesewas(val(d, "amt")) || 0))), "fx-total"); }; d.addEventListener("input", paint); paint(); $("[name=amt]", d).select(); },
    onSubmit: d => { const amt = readAmount(d); told(put(i, { ...i, backs: [...(i.backs || []), { id: id("b"), amt, date: val(d, "date"), pot: val(d, "pot") }] }), amt); }
  });
}
function finishForm(i) {
  const v = susuView(i, today()), n = Math.abs(v.diff), lost = !v.got;
  sheet(`Close ${i.name}`, `<div class="fx-split">${row("You paid in", money(v.put))}${row("You received", money(v.got))}${row(v.diff < 0 ? "Less than you paid in" : v.diff > 0 ? "More than you paid in" : "Difference", money(n), "fx-total")}</div><p>${lost ? `No payout is recorded, so the whole ${money(n)} is counted as a cost in your spending. Use this only if the group won't pay you. Your pots don't change.` : v.diff < 0 ? `${money(n)} is counted as the collector's fee, a real cost in your spending. Your pots don't change, because they already went down when you paid.` : v.diff > 0 ? `${money(n)} is counted as income. It's already in the pot your payout went to, and isn't split or tithed.` : "It matches, so nothing else is recorded."}</p><div class="fields">${dated("Date", "date", today(), today(), live.start)}</div>`, {
    submit: "Close this round", onSubmit: d => { put(i, { ...i, end: { date: val(d, "date") } }, `${i.name}: round closed`); toast("Round closed"); }
  });
}
