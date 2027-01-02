// Susu groups (HQ → Personal, only you). The sums are in finance-susu.js.
import { $, $$, esc, toast } from "../core.js";
import { fin, live, onState, today, open, sheet, amountField, readAmount, choices, pick, val, savedNote, notYet } from "../finance-app.js";
import { F, potOptions, dated, had, whole, cedis } from "../finance-forms.js";
import { row, none, early, kpi, warn, card, statusOf, keep } from "./finance-ui.js";
import { POTS, money, plain, toPesewas, shortDay, longDay, weekdayOf, isDay, addDays } from "../finance-core.js";
import { EVERY, dates, howOften, susuView, compare, susuProblem, nextDates } from "../finance-susu.js";

const btn = (label, act, o = {}) => `<button type="button" class="btn ${o.main ? "btn-primary" : "btn-ghost"} btn-sm ${o.cls || ""}" data-do="${act}" ${o.id ? `data-id="${esc(o.id)}"` : ""}>${label}${o.sr ? `<span class="sr-only">: ${esc(o.sr)}</span>` : ""}</button>`;
const bar = share => `<div class="fx-track" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, share))}%;--c:var(--brand)"></i></div>`;
const STATE = { Paid: "published", Missed: "cancelled", Owed: "cancelled", "Due today": "pending", "Coming up": "" };
const chip = s => `<span class="status ${STATE[s]}">${s}</span>`;
const when = d => `${weekdayOf(d).slice(0, 3)} ${shortDay(d)}`;
const o = note => ({ start: live.start, ...(note ? { note: { text: note } } : {}) });
/** Saves a changed group, or says what is wrong. */
const put = (before, after, note) => { const bad = susuProblem(after, live.start); if (bad) throw new Error(bad); fin.saveItem(before, after, o(note)); };
const safe = f => { try { f(); } catch (e) { toast(e.message, "error"); } };
const id = p => `${p}${Date.now().toString(36)}`;

/** What the group owes me, or what I still owe it. */
const standing = v => !v.open ? ["Settled, nothing owed", 0] : v.position >= 0 ? ["The group owes you", v.position] : ["You still owe the group", -v.position];
function verdict(i, v) {
  const c = compare(i, v); if (!c) return "";
  const text = c.final ? { same: `You received ${money(v.got)}, the same as you paid in.`, less: `You received ${money(v.got)}. That is ${money(c.by)} less than the ${money(c.against)} you paid in.`, more: `You received ${money(v.got)}. That is ${money(c.by)} more than the ${money(c.against)} you paid in.` }[c.state]
    : `You received ${money(v.got)} and have paid in ${money(v.put)} so far. ${{ same: "Once you pay the rest, they match.", less: `Once you pay the rest, the payout will be ${money(c.by)} less than you paid in.`, more: `Once you pay the rest, the payout will be ${money(c.by)} more than you paid in.` }[c.state]}`;
  return `<div class="callout ${c.state === "same" ? "ok" : c.state === "less" ? "warn" : ""}" role="status"><i class="fa-solid fa-${c.state === "same" ? "circle-check" : c.state === "less" ? "triangle-exclamation" : "circle-info"}" aria-hidden="true"></i><div>${c.final ? `<b>${{ same: "It matches.", less: "Less than you paid in.", more: "More than you paid in." }[c.state]}</b> ` : ""}${text}</div></div>`;
}

export function susuPage(view, params) { return params[0] ? onePage(view, decodeURIComponent(params[0])) : listPage(view); }

// ---------- the groups ----------
function groupCard(i) {
  const v = susuView(i, today()), [l, n] = standing(v), late = v.owed.length;
  return `<a class="fx-loan" href="#/hq/susu/${encodeURIComponent(i.id)}"><span class="top"><b>${esc(i.name)}</b>${i.end ? statusOf("Paid").replace(">Paid", ">Finished") : late ? `<span class="status cancelled">${late} owed</span>` : v.next?.date === today() ? chip("Due today") : ""}</span>
    <span class="top"><small>${i.collector ? `${esc(i.collector)} · ` : ""}${money(i.amt)} · ${howOften(i)}</small><small>${v.paid} of ${i.count} paid</small></span>${bar(v.paid / i.count * 100)}
    <span class="top"><small>${i.end ? `Finished ${longDay(i.end.date)}` : i.got?.length ? `Payout received` : `Your turn: ${longDay(i.turn)}`}</small><b>${i.end ? `${money(v.got)} received` : `${l} ${money(n)}`}</b></span></a>`;
}
function listPage(view) {
  view.innerHTML = '<div data-p></div><div class="fx-grid" data-g></div>';
  view.addEventListener("click", async e => {
    const b = e.target.closest("[data-do]"); if (!b) return; if (b.dataset.do === "add") return groupForm();
    const box = $("[data-old]", view); box.innerHTML = none("Loading…");
    try { const l = (await fin.closedItems()).filter(i => i.kind === "susu").sort((a, c) => c.end.date.localeCompare(a.end.date)); box.innerHTML = l.map(groupCard).join("") || none("None yet."); } catch { box.innerHTML = none("They couldn't be loaded. Check your connection."); }
  });
  keep(onState(() => {
    if (!view.isConnected || !live.ready) return;
    const l = live.items.filter(i => i.kind === "susu").map(i => ({ i, v: susuView(i, today()) })).sort((a, b) => (b.v.owed.length > 0) - (a.v.owed.length > 0) || (a.v.next?.date || "~").localeCompare(b.v.next?.date || "~")), sum = f => l.reduce((t, x) => t + f(x.v), 0);
    $("[data-p]", view).innerHTML = `${open() ? "" : early()}<div class="toolbar"><p class="muted" style="margin:0;flex:1 1 260px">Contributions are your own money set aside with the group, so they aren't counted as spending, and your payout isn't income.</p>${btn('<i class="fa-solid fa-plus" aria-hidden="true"></i> Add a group', "add", { main: true })}</div>
      <div class="kpis fx-kpis">${kpi("Put in so far", sum(v => v.put), `In ${l.length} group${l.length === 1 ? "" : "s"}`)}${kpi("Groups owe you", sum(v => Math.max(0, v.position)), "Put in, less what you received")}${kpi("Owed by you now", sum(v => v.owedAmt), "Contributions past their day")}</div>`;
    const box = $("[data-g]", view), first = card("Your groups", l.length ? l.map(x => groupCard(x.i)).join("") : none(live.itemsReady ? "No groups yet. Add the one you contribute to now." : "Loading…"));
    if (!box.children.length) box.innerHTML = first + card("Finished", `<div data-old>${btn("Show finished groups", "old")}</div>`); else box.firstElementChild.outerHTML = first;
  }));
}

// ---------- one group ----------
function onePage(view, key) {
  let i = null, all = false; view.innerHTML = none("Loading…");
  const find = d => i.pays.find(p => p.dates.includes(d));
  const map = {
    pay: () => payForm(i), payout: () => payoutForm(i), edit: () => groupForm(i), finish: () => finishForm(i), all: () => { all = !all; paint(); },
    one: d => payForm(i, [d]),
    missed: d => safe(() => { put(i, { ...i, missed: [...(i.missed || []), d] }); toast(`${shortDay(d)} marked as missed`); }),
    undo: d => safe(() => {
      const p = find(d); if (!p) { put(i, { ...i, missed: i.missed.filter(x => x !== d) }); return toast("Undone"); }
      if (p.dates.length > 1 && !confirm(`${p.dates.length} contributions were paid together. Undo all of them? ${money(p.amt)} goes back into ${POTS[p.pot].label}.`)) return;
      put(i, { ...i, pays: i.pays.filter(x => x !== p) }, `${i.name}: a payment of ${money(p.amt)} undone`); toast(p.opening ? "Undone" : `Undone. ${money(p.amt)} is back in ${POTS[p.pot].label}.`);
    }),
    drop: g => safe(() => { const x = i.got.find(y => y.id === g); if (confirm(`Remove the payout of ${money(x.amt)}? The pot is corrected.`)) { put(i, { ...i, got: i.got.filter(y => y !== x) }, `${i.name}: the payout of ${money(x.amt)} removed`); toast("Removed"); } }),
    reopen: () => safe(() => { const { end, ...r } = i; put(i, r, `${i.name}: opened again`); toast("Opened again"); })
  };
  view.addEventListener("click", e => { const b = e.target.closest("[data-do]"); if (b) map[b.dataset.do]?.(b.dataset.id); });
  const line = x => `<div class="fx-cost su-row"><span class="grow"><b>${when(x.date)}</b><small>${x.n} of ${i.count}${x.pay ? x.pay.opening ? " · before Finance started" : ` · paid ${shortDay(x.pay.date)} from ${POTS[x.pay.pot].label}` : ""}</small></span>${chip(x.status)}${i.end || !open() ? "" : `<span class="btn-row">${["Paid", "Missed"].includes(x.status) ? btn("Undo", "undo", { id: x.date, sr: when(x.date) }) : btn("Mark paid", "one", { id: x.date, sr: when(x.date) }) + (x.date <= today() ? btn("Mark missed", "missed", { id: x.date, sr: when(x.date) }) : "")}</span>`}</div>`;
  const paint = () => {
    if (!view.isConnected) return; if (!i || i.deleted || i.kind !== "susu") { view.innerHTML = `<div class="empty-page"><h2>This group isn't here</h2><a class="btn btn-primary" href="#/hq/susu">All groups</a></div>`; return; }
    const v = susuView(i, today()), [l, n] = standing(v), now = v.todo.filter(x => x.date <= today()), soon = v.todo.filter(x => x.date > today()).slice(0, 3);
    view.innerHTML = `<p style="margin:0 0 14px"><a href="#/hq/susu"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> All groups</a></p>
      <section class="fx-hero su-hero"><small>${esc(i.name)}: ${l.toLowerCase()}</small><strong>${money(n)}</strong><span>${[i.collector ? `Collector: ${esc(i.collector)}` : "", `${money(i.amt)} ${howOften(i).toLowerCase().replace(/^every (\w)/, (m, c) => i.every === "week" ? `every ${c.toUpperCase()}` : m)}`, `from ${POTS[i.pot].label}`].filter(Boolean).join(" · ")}</span></section>
      ${verdict(i, v)}${!i.end && v.turnDue ? warn(`<b>Your payout was due on ${longDay(i.turn)}.</b> Record it when you receive it.`) : ""}
      <div class="btn-row su-acts">${!open() ? "" : i.end ? btn("Open again", "reopen") : `${v.todo.length ? btn(i.every === "day" ? "Mark days paid" : "Mark paid", "pay", { main: true }) : ""}${btn("Record payout", "payout", { main: !v.todo.length && !v.got })}${v.got || v.complete ? btn("Finish this round", "finish", { main: v.complete && v.got > 0 }) : ""}`}${i.end ? "" : btn("Edit", "edit")}</div>
      <div class="fx-grid">${card("Your money in this group", `${row(`Put in so far <small>${v.paid} of ${i.count} contributions</small>`, money(v.put))}${row("Received", money(v.got))}${row(l, money(n), "fx-total")}${row(`Owed by you now <small>${v.owed.length ? `${v.owed.length} past their day` : "nothing late"}</small>`, v.owedAmt ? `<span class="bad">${money(v.owedAmt)}</span>` : money(0))}${row("Still to pay in this round", money(v.left))}${v.missed ? row("Missed", `${v.missed}`) : ""}`)}
      ${card("Your payout", `${row("Your turn", longDay(i.turn))}${row("Expected", money(i.expect))}${(i.got || []).map(g => `<div class="fx-cost"><span class="grow"><b>${money(g.amt)}</b><small>${g.opening ? "Received before Finance started" : `Received ${longDay(g.date)} into ${POTS[g.pot].label}`}</small></span>${i.end ? "" : btn("Remove", "drop", { id: g.id, sr: money(g.amt) })}</div>`).join("") || none("Not received yet.")}${i.end ? row(`Finished ${longDay(i.end.date)}`, v.diff < 0 ? `${money(-v.diff)} counted as the collector's fee` : v.diff > 0 ? `${money(v.diff)} counted as income` : "Nothing left over") : ""}`)}
      <section class="card su-list"><div class="card-head"><h3>Contributions</h3>${btn(all ? "Show less" : `Show all ${i.count}`, "all")}</div>${(all ? v.list : [...now, ...soon]).map(line).join("") || none("Every contribution is settled.")}${!all && v.todo.length > now.length + soon.length ? none(`and ${v.todo.length - now.length - soon.length} more, until ${longDay(v.last)}`) : ""}</section></div>`;
  };
  keep(fin.onItem(key, x => { i = x; paint(); })); keep(onState(() => i && paint()));
}

// ---------- forms ----------
export function groupForm(edit) {
  const e = edit || { every: "week", date: today(), pot: "savings", count: "", expect: 0 }, fixed = !!(edit?.pays?.length || edit?.missed?.length);
  const read = d => { const amt = toPesewas(val(d, "amt")) || 0, count = whole(val(d, "count")), opening = edit ? !!edit.opening : $("[name=opening]", d).checked; return { amt, count, opening, every: fixed ? e.every : pick(d, "every"), skipSun: fixed ? !!e.skipSun : $("[name=skipSun]", d).checked, date: fixed ? e.date : val(d, "date") }; };
  sheet(edit ? "Edit group" : "Add a susu group", `${amountField(edit ? plain(e.amt) : "", "Each contribution, in GH₵")}${fixed ? `<p class="muted small">${howOften(e)} from ${longDay(e.date)}. This can't change once contributions are marked. A new amount applies to the ones you pay from now on.</p>` : choices("every", EVERY, e.every, "small")}
    <div class="fields">${F("Group name", "name", { value: e.name, attrs: 'maxlength="60" placeholder="e.g. Market susu"' })}${F("Collector (optional)", "collector", { value: e.collector, attrs: 'maxlength="60"' })}${fixed ? "" : F("First contribution", "date", { type: "date", value: e.date })}${F("Number of contributions", "count", { value: e.count, attrs: 'inputmode="numeric" maxlength="3" placeholder="e.g. 12"', help: "In the whole round, so the payout can be compared." })}${F("Paid from pot", "pot", { options: potOptions(e.pot) })}${F("Your payout date", "turn", { type: "date", value: e.turn })}${F("Payout you expect (GH₵)", "expect", { value: e.expect ? plain(e.expect) : "", attrs: 'inputmode="decimal" autocomplete="off"', full: true })}</div>
    ${fixed ? "" : `<label class="fx-check" data-sun><input type="checkbox" name="skipSun" ${e.skipSun ? "checked" : ""}> No contribution on Sundays</label>`}${edit ? "" : `${had(false)}<div class="fields" data-had hidden>${F("Contributions already paid", "donen", { attrs: 'inputmode="numeric" maxlength="3" placeholder="0"', help: "Before Finance started. Your pots don't change." })}${F("Payout already received (GH₵)", "doneg", { attrs: 'inputmode="decimal" placeholder="0.00" autocomplete="off"' })}</div>`}<div data-sum aria-live="polite"></div>`, {
    danger: edit ? "Delete" : "",
    onOpen: d => {
      let typed = !!edit; $("[name=amt]", d).focus();
      const paint = x => {
        if (x?.target?.name === "expect") typed = true; const r = read(d), sun = $("[data-sun]", d), box = $("[data-had]", d); if (sun) sun.hidden = r.every !== "day"; if (box) box.hidden = !r.opening;
        const full = r.amt && r.count ? r.amt * r.count : 0, ok = full && r.count <= 400 && isDay(r.date), l = ok ? dates(r) : []; if (full && !typed) $("[name=expect]", d).value = plain(full);
        $("[data-sum]", d).innerHTML = ok ? `<div class="fx-split">${row("How often", howOften(r))}${row("Last contribution", longDay(l.at(-1)))}${row("You pay in, in all", money(full), "fx-total")}</div>` : "";
      };
      d.addEventListener("input", paint); d.addEventListener("change", paint); paint();
    },
    onSubmit: d => {
      const r = read(d), g = { ...(edit || { pays: [], missed: [], got: [] }), ...r, id: edit?.id || fin.newId(), kind: "susu", amt: readAmount(d), name: val(d, "name").trim(), collector: val(d, "collector").trim(), pot: val(d, "pot"), turn: val(d, "turn"), expect: cedis(d, "expect", "the payout you expect") }; if (g.every !== "day") g.skipSun = false; delete g.rows; if (!Number.isInteger(g.count)) g.count = 0;
      const bad = susuProblem(g, live.start); if (bad) throw new Error(bad);
      if (!edit && g.opening) {
        const n = val(d, "donen").trim() ? whole(val(d, "donen")) : 0, got = cedis(d, "doneg", "the payout already received"); if (!Number.isInteger(n) || n > g.count) throw new Error("Check how many contributions you've already paid.");
        if (n) g.pays = [{ id: "o", dates: dates(g).slice(0, n), amt: n * g.amt, date: live.start, pot: g.pot, opening: true }]; if (got) g.got = [{ id: "og", amt: got, date: live.start, pot: g.pot, opening: true }];
      }
      put(edit || null, g, edit && `${g.name} changed`); toast("Group saved"); if (!edit) location.hash = `#/hq/susu/${g.id}`;
    },
    onDanger: () => { if (!confirm(`Delete “${edit.name}” and every entry it made? Your pots are corrected. Use this only for a mistake.`)) return false; fin.saveItem(edit, { ...edit, deleted: true }, { ...o(), note: { action: "deleted", text: edit.name } }); toast("Deleted. Your pots are corrected."); location.hash = "#/hq/susu"; }
  });
}
function payForm(i, only) {
  if (notYet()) return; const v = susuView(i, today()), now = v.todo.filter(x => x.date <= today()).length || 1, days = d => only || nextDates(i, Math.min(v.todo.length, whole(val(d, "n")) || 0), today());
  sheet(`${i.name}: mark paid`, `${only ? "" : `<div class="fields">${F("How many contributions?", "n", { value: now, attrs: `inputmode="numeric" maxlength="3"`, help: `The oldest unpaid ones first. Up to ${v.todo.length}.`, full: true })}</div>`}<div class="fx-split" data-sum aria-live="polite"></div><div class="fields">${F("From pot", "pot", { options: potOptions(i.pot) })}${dated("Date paid", "date", today(), today(), live.start)}</div>`, {
    onOpen: d => { const paint = () => { const l = days(d); $("[data-sum]", d).innerHTML = l.length ? row(l.length === 1 ? when(l[0]) : `${when(l[0])} to ${when(l.at(-1))} <small>${l.length} contributions</small>`, money(l.length * i.amt), "fx-total") : none("Enter how many."); }; d.addEventListener("input", paint); paint(); $("[name=n]", d)?.select(); },
    onSubmit: d => { const l = days(d); if (!l.length || !only && whole(val(d, "n")) > v.todo.length) throw new Error(`Enter a number from 1 to ${v.todo.length}.`); const amt = l.length * i.amt; put(i, { ...i, pays: [...i.pays, { id: id("p"), dates: l, amt, date: val(d, "date"), pot: val(d, "pot") }] }); savedNote(amt); }
  });
}
function payoutForm(i) {
  if (notYet()) return; const v = susuView(i, today());
  sheet(`${i.name}: payout received`, `${amountField(v.got ? "" : plain(i.expect), "Amount received, in GH₵")}<div class="fields">${F("Into pot", "pot", { options: potOptions(i.pot) })}${dated("Date", "date", today(), today(), live.start)}</div><div data-sum aria-live="polite"></div><p class="muted small">It isn't counted as income or split between your pots, because it's your own money coming back.</p>`, {
    onOpen: d => { const paint = () => { const n = toPesewas(val(d, "amt")); $("[data-sum]", d).innerHTML = n ? verdict(i, { ...v, got: v.got + n }) : ""; }; d.addEventListener("input", paint); paint(); $("[name=amt]", d).select(); },
    onSubmit: d => { const amt = readAmount(d); put(i, { ...i, got: [...(i.got || []), { id: id("g"), amt, date: val(d, "date"), pot: val(d, "pot") }] }); savedNote(amt); }
  });
}
function finishForm(i) {
  const v = susuView(i, today()), n = Math.abs(v.diff);
  sheet(`Finish ${i.name}`, `${v.todo.length ? `<div class="callout warn"><i class="fa-solid fa-triangle-exclamation"></i><div>${v.todo.length} contribution${v.todo.length > 1 ? "s aren't" : " isn't"} paid or marked as missed. Finish only if the group has ended.</div></div>` : ""}<div class="fx-split">${row("You paid in", money(v.put))}${row("You received", money(v.got))}${row(v.diff < 0 ? "Less than you paid in" : v.diff > 0 ? "More than you paid in" : "Difference", money(n), "fx-total")}</div><p>${v.diff < 0 ? `${money(n)} is counted as the collector's fee, a real cost in your spending. Your pots don't change, because they already went down when you paid.` : v.diff > 0 ? `${money(n)} is counted as income. It's already in the pot your payout went to, and isn't split or tithed.` : "It matches, so nothing else is recorded."}</p><div class="fields">${dated("Date", "date", today(), today(), live.start)}</div>`, {
    submit: "Finish", onSubmit: d => { put(i, { ...i, end: { date: val(d, "date") } }, `${i.name}: round finished`); toast("Round finished"); }
  });
}
