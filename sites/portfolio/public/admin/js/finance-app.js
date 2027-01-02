// The "Add expense" button on the Finance pages, the entry forms, and the shared live balances.
// Only loaded for the one account that may see Finance (app.js); the database rules refuse everyone else.
import { $, $$, fb, state as app, esc, toast } from "./core.js";
import { reminders } from "./finance-insights.js";
import { limitOn, spentIn, budgetState } from "./finance-budget.js";
import { addAlertSource } from "./alerts.js";
import { PORTAL_API_URL } from "/assets/js/config.js";
import { financeStore, shrinkReceipt } from "./finance-data.js";
import { START, POTS, POT_KEYS, STUDIO, CATS, KINDS, SOURCES, AUTO, PLATFORMS, PREPAID, DEFAULT_PCT, guess, toPesewas, plain, money, split, leftover, isoDay, problem, titleOf, shortDay, longDay, monthName, addDays } from "./finance-core.js";

export const fin = financeStore(fb, { refs: () => live.refs || {}, onError: e => {
  console.error(e);
  const denied = e.code === "permission-denied";
  toast(denied ? "Finance couldn't save or load this. It may have changed on another device: check it and try again. If it keeps happening, publish the latest database rules." : e.message, "error", 8000);
} });

// ---------- live balances, read once and shared by the pages and the forms ----------
export const live = { pct: DEFAULT_PCT, wallets: {}, costs: [], bal: {}, start: START, ready: false, items: [], years: {}, itemsReady: false };
const readers = new Set(); let off = null, offs = [], theYear = "", numbered = false;
export function onState(f) {
  readers.add(f); if (live.ready) f(live);
  const tell = () => { if (live.ready) readers.forEach(r => r(live)); };
  off ||= fin.onState(s => { Object.assign(live, s, { ready: true }); tell(); if (!numbered && live.itemsReady) { numbered = true; fin.giveRefs(live.items, { start: live.start }); } });
  // Open loans, equipment and investments, and the saved totals of this year and the one before: read once, for every page and the bell.
  const y = today().slice(0, 4);
  if (theYear !== y) { theYear = y; offs.splice(0).forEach(x => x()); offs.push(fin.onItems(l => { live.items = l; live.itemsReady = true; tell(); if (!numbered && live.ready) { numbered = true; fin.giveRefs(l, { start: live.start }); } })); for (const x of [y, String(y - 1)]) if (x >= live.start.slice(0, 4)) offs.push(fin.onYear(x, d => { live.years[x] = d; tell(); })); }
  return () => readers.delete(f);
}
/** HQ is locked (hq/gate.js): an expense can still be added, but nothing already saved is shown. */
const shut = () => document.body.classList.contains("hq-locked");
export const today = () => isoDay();
export const open = () => today() >= live.start;

/** Asks the Hub's server to add invoice payments that aren't in Finance yet. Only this browser's sign-in is sent. */
export async function askServer(body = {}) {
  if (!PORTAL_API_URL || fb.db.demo) return;
  try { await fetch(`${PORTAL_API_URL}/finance`, { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: `Bearer ${await fb.auth.currentUser.getIdToken()}` }, body: JSON.stringify(body) }); } catch { /* the morning check does the same */ }
}

export const prepaid = () => Object.entries({ ...PREPAID, ...live.prepaid }).map(([key, p]) => ({ key, ...PREPAID[key], ...p, left: live.pre?.[key] || 0 })).filter(p => !p.gone);
export const platforms = () => Object.fromEntries(Object.entries({ ...PLATFORMS, ...live.platforms }).filter(([, n]) => n));
// ---------- last used choices, on this device ----------
const KEY = "pj_fin_last";
const last = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const remember = e => { try { const l = last(), b = l[e.book] ||= {}; l.book = e.book; b.cats = [e.cat, ...(b.cats || []).filter(c => c !== e.cat)]; if (e.book === "personal") (b.how ||= {})[e.cat] = { pot: e.pot, kind: e.kind }; else b.studio = e.studio; localStorage.setItem(KEY, JSON.stringify(l)); } catch { } };
const ordered = book => { const used = (last()[book]?.cats || []).filter(c => CATS[book][c]); return [...used, ...Object.keys(CATS[book]).filter(c => !used.includes(c) && !AUTO.cats.includes(c))]; };
export const savedNote = amt => toast(navigator.onLine === false ? `${money(amt)} saved on this device. It syncs when you're back online.` : `${money(amt)} saved`);

// ---------- the sheet: slides up from the bottom on phones, a normal dialog on computers ----------
export function sheet(title, body, { submit = "Save", danger = "", onOpen, onSubmit, onDanger }) {
  const d = document.createElement("dialog"); d.className = "fx-sheet"; d.setAttribute("aria-labelledby", "fx-t");
  d.innerHTML = `<form novalidate><div class="fx-head"><h3 id="fx-t">${esc(title)}</h3><button type="button" class="icon-btn" data-x aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div><div class="fx-body">${body}</div>
    <p class="fx-err" role="alert"></p><div class="fx-foot">${danger ? `<button type="button" class="btn btn-ghost danger" data-danger>${esc(danger)}</button>` : ""}${submit ? `<button type="submit" class="btn btn-primary">${esc(submit)}</button>` : ""}</div></form>`;
  const close = () => { d.close(); d.remove(); }, err = m => { $(".fx-err", d).textContent = m; };
  let typed = false; d.addEventListener("input", () => { typed = true; err(""); });
  const ask = () => { if (!typed || !submit || confirm("Discard what you've entered?")) close(); };
  $("[data-x]", d).onclick = ask; d.addEventListener("cancel", e => { e.preventDefault(); ask(); });
  $("form", d).addEventListener("submit", async e => { e.preventDefault(); const b = $("[type=submit]", d); if (!b || b.disabled) return; b.disabled = true; try { if (await onSubmit(d, err) === false) { b.disabled = false; return; } close(); } catch (x) { b.disabled = false; err(x.message); } });
  if (danger) $("[data-danger]", d).onclick = async () => { if (await onDanger(d) !== false) close(); };
  document.body.append(d); d.showModal(); onOpen?.(d, close); return d;
}
export const amountField = (value = "", label = "Amount in GH₵") => `<label class="fx-amt"><span aria-hidden="true">GH₵</span><input name="amt" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="${label}" value="${value}" maxlength="13"></label>`;
export const readAmount = d => { const n = toPesewas($("[name=amt]", d).value); if (!n) { $("[name=amt]", d).focus(); throw new Error($("[name=amt]", d).value.trim() ? "Enter the amount like 25 or 25.50." : "Enter an amount."); } return n; };
export const choices = (name, map, on, cls = "") => `<div class="fx-seg ${cls}" role="radiogroup" aria-label="${name}">${Object.entries(map).map(([k, l]) => `<label><input type="radio" name="${name}" value="${k}" ${k === on ? "checked" : ""}><span>${esc(l)}</span></label>`).join("")}</div>`;
export const pick = (d, n) => $(`[name="${n}"]:checked`, d)?.value ?? $(`select[name="${n}"]`, d)?.value;
export const options = (map, on) => Object.entries(map).map(([k, l]) => `<option value="${k}" ${k === on ? "selected" : ""}>${esc(l)}</option>`).join("");
export const dateNote = (e, noteLabel = "Note (optional)") => `<div class="f"><label for="fx-date">Date</label><input id="fx-date" name="date" type="date" value="${e.date || today()}" min="${live.start}" max="${today()}"></div><div class="f"><label for="fx-note">${noteLabel}</label><input id="fx-note" name="note" maxlength="300" value="${esc(e.note || "")}"></div>`;
export const val = (d, n) => $(`[name="${n}"]`, d)?.value ?? "";
export const notYet = () => { if (open()) return false; toast(`Finance starts on ${longDay(live.start)}.`, "info", 5000); return true; };
/** Runs `f` once the start date and balances are known (at once, unless this is the first use). */
export const ready = f => { if (live.ready) return f(); let ran = false; const go = () => { if (ran) return; ran = true; stop?.(); f(); }; const stop = onState(() => setTimeout(go)); setTimeout(go, 600); };

// ---------- expense ----------
/** `edit` = an entry to change; `cost` = a known cost being paid. */
export const expense = (o = {}) => ready(() => expenseForm(o));
function expenseForm({ book, edit, cost } = {}) {
  if (!edit && notYet()) return;
  const start = edit || (cost ? { book: cost.book || "business", amt: cost.amt, cat: cost.cat, studio: cost.studio, pot: cost.pot || "living", kind: cost.kind || "need", note: cost.name } : {}), fixed = !!(edit || cost);
  let at = start.book || book || last().book || "personal", photo = null, drop = false;
  const cat0 = b => start.cat && b === start.book ? start.cat : ordered(b)[0];
  const body = () => {
    const c = cat0(at), h = edit || cost ? start : { ...guess(c), ...(last().personal?.how?.[c] || {}) }, list = ordered(at), show = list.indexOf(c) < 5 ? 5 : list.length;
    return `<div class="fx-cats" role="radiogroup" aria-label="Category">${list.map((k, i) => `<label ${i >= show ? "hidden" : ""}><input type="radio" name="cat" value="${k}" ${k === c ? "checked" : ""}><span><i class="fa-solid fa-${CATS[at][k][1]}" aria-hidden="true"></i>${CATS[at][k][0]}</span></label>`).join("")}${show < list.length ? '<button type="button" data-all><i class="fa-solid fa-ellipsis" aria-hidden="true"></i>More</button>' : ""}</div>
      ${at === "personal" ? choices("kind", KINDS, h.kind, "small") : ""}<p class="muted small" data-tip></p>
      <details class="fx-more" ${fixed ? "open" : ""}><summary><span data-sum></span><b>Change</b></summary><div class="fields">
        ${at === "personal" ? `<div class="f"><label for="fx-pot">Pot</label><select id="fx-pot" name="pot">${POT_KEYS.map(k => `<option value="${k}" ${k === h.pot ? "selected" : ""}>${POTS[k].label}${live.ready && !shut() ? `: ${money(live.bal?.[k] || 0)} left` : ""}</option>`).join("")}</select></div>`
        : `<div class="f"><label for="fx-studio">Studio</label><select id="fx-studio" name="studio">${options(STUDIO, start.studio || last().business?.studio || "other")}</select></div>`}
        ${dateNote(start)}
        ${at === "business" ? `<div class="f"><label for="fx-photo">Receipt photo (optional)</label><input id="fx-photo" name="photo" type="file" accept="image/*"><span class="help" data-photo>${start.receipt ? 'A photo is saved. Choosing another replaces it. <button type="button" class="link-btn" data-drop>Remove photo</button>' : "Made smaller on your device before it is saved."}</span></div>` : ""}</div></details>`;
  };
  sheet(edit ? "Edit expense" : "Add expense", `${amountField(start.amt ? plain(start.amt) : "")}${fixed ? "" : `<div data-book>${choices("book", { business: "Business", personal: "Personal" }, at, "book")}</div>`}<div data-rest>${body()}</div>`, {
    onOpen: d => {
      const rest = $("[data-rest]", d);
      // Warnings and hints that depend on the choices, before saving.
      const tip = () => {
        const c = pick(d, "cat"), n = toPesewas($("[name=amt]", d).value) || 0, when = val(d, "date") || today(), m = when.slice(0, 7), lim = n && c && !shut() ? limitOn(live, at, c, m) : 0, b = budgetState(lim, lim ? spentIn(live.years, at, c, m) - (edit && !edit.deleted && edit.book === at && edit.cat === c && edit.date.slice(0, 7) === m ? edit.amt : 0) + n : 0), its = lim ? `${monthName(m, { month: "long" })} budget for ${CATS[at][c][0]}` : "";
        $("[data-tip]", d).innerHTML = b.level === "over" ? `<b class="bad">This goes ${money(-b.left)} over your ${its}, which is ${money(lim)}.</b>` : ["near", "full"].includes(b.level) ? `This brings you to <b>${b.share}%</b> of your ${its}. ${b.left ? `${money(b.left)} is left.` : "Nothing is left."}` : at === "business" && ["sms", "data"].includes(c) && !edit ? 'Topping up a provider wallet? Record it under <a href="#/hq/prepaid" data-leave>Prepaid wallets</a>, so it counts as a cost only when it is used.' : "";
      };
      const sum = () => { tip(); const dt = val(d, "date"), when = dt === today() ? "Today" : dt ? shortDay(dt) : "No date"; $("[data-sum]", d).textContent = at === "personal" ? `From ${POTS[pick(d, "pot")].label} · ${when}` : `${STUDIO[pick(d, "studio")] === "Not set" ? "No studio" : STUDIO[pick(d, "studio")]} · ${when}`; };
      sum(); $("[name=amt]", d).focus();
      d.addEventListener("change", async e => {
        if (e.target.name === "book") { at = e.target.value; photo = null; rest.innerHTML = body(); }
        if (e.target.name === "cat" && at === "personal" && !edit) { const h = { ...guess(e.target.value), ...(last().personal?.how?.[e.target.value] || {}) }; $(`[name=kind][value=${h.kind}]`, d).checked = true; $("[name=pot]", d).value = h.pot; }
        if (e.target.name === "photo") { const tip = $("[data-photo]", d); photo = null; if (e.target.files[0]) { tip.textContent = "Making it smaller…"; try { photo = await shrinkReceipt(e.target.files[0]); drop = false; tip.textContent = `Ready: ${Math.round(photo.size / 1024)} KB`; } catch (x) { tip.textContent = x.message; e.target.value = ""; } } }
        sum();
      });
      $("[name=amt]", d).addEventListener("input", tip);
      d.addEventListener("click", e => { if (e.target.closest("[data-leave]")) { d.close(); d.remove(); } if (e.target.closest("[data-all]")) { $$(".fx-cats label", d).forEach(l => l.hidden = false); e.target.closest("[data-all]").remove(); } if (e.target.closest("[data-drop]")) { drop = true; $("[data-photo]", d).textContent = "The photo is removed when you save."; } });
    },
    onSubmit: d => {
      if ($("[data-photo]", d)?.textContent === "Making it smaller…") throw new Error("The photo is still being made smaller. Try again in a moment.");
      const e = { book: at, type: "expense", amt: readAmount(d), cat: pick(d, "cat"), date: val(d, "date"), note: val(d, "note"), ...(at === "personal" ? { pot: pick(d, "pot"), kind: pick(d, "kind") } : { studio: pick(d, "studio"), receipt: photo ? true : drop ? undefined : edit?.receipt }) };
      const bad = problem(e, live.start); if (bad) throw new Error(bad);
      const id = edit?.id || fin.newId(), costs = cost && live.costs.flatMap(c => c.id !== cost.id ? [c] : cost.next ? [{ ...c, due: cost.next, day: c.day || Number(c.due.slice(8)) }] : []);
      const also = b => { if (photo) fin.receiptInto(id, photo)(b); if (drop) fin.dropReceipt(id)(b); if (cost) fin.withCosts(costs)(b); }, o = { start: live.start, also };
      if (edit) fin.change([edit], b => ({ ...b, ...e }), o); else { fin.save([{ id, before: null, after: e }], o); remember(e); }
      savedNote(e.amt);
    }
  });
}

// ---------- income ----------
const splitTable = (amt, pct) => { if (!amt) return '<p class="muted small" style="margin:0">Enter an amount to see the split.</p>'; const s = split(amt, pct), x = leftover(amt, pct); return `<div class="fx-split">${POT_KEYS.map(k => `<div class="fx-row"><span>${POTS[k].label} <small>${pct[k]}%${k === "savings" && x ? `, plus ${x} leftover pesewa${x > 1 ? "s" : ""}` : ""}</small></span><b>${money(s[k])}</b></div>`).join("")}<div class="fx-row fx-total"><span>Total</span><b>${money(amt)}</b></div></div>`; };
export { splitTable };
export const income = (book, edit) => ready(() => {
  if (!edit && notYet()) return;
  const e0 = edit || {}, sources = Object.fromEntries(Object.entries(SOURCES[book]).filter(([k]) => !AUTO.sources.includes(k))), pct = edit?.pct || live.pct;
  sheet(`${edit ? "Edit" : "Add"} ${book} income`, `${amountField(edit ? plain(edit.amt) : "")}
    ${choices("source", sources, e0.source || Object.keys(sources)[0], "wrap")}
    ${book === "business" ? '<p class="muted small">Paid Hub invoices are added by themselves. Don\'t add them here.</p><button type="button" class="btn btn-ghost btn-sm" data-connect style="align-self:start">Record a ProfJero Connect month</button>' : `<div data-split>${splitTable(edit?.amt, pct)}</div>`}
    <div class="fields">${book === "business" ? `<div class="f"><label for="fx-studio">Studio</label><select id="fx-studio" name="studio">${options(STUDIO, e0.studio || "other")}</select></div><div class="f"><label for="fx-plat">Platform (optional)</label><select id="fx-plat" name="plat">${options({ "": "None", ...platforms() }, e0.plat || "")}</select></div>` : ""}${dateNote(e0)}</div>`, {
    onOpen: (d, close) => { $("[name=amt]", d).focus(); $("[data-connect]", d)?.addEventListener("click", () => { close(); import("./finance-forms.js").then(m => m.connectMonth()); }); if (book === "personal") $("[name=amt]", d).addEventListener("input", e => { $("[data-split]", d).innerHTML = splitTable(toPesewas(e.target.value), pct); }); },
    onSubmit: d => {
      const amt = readAmount(d), more = { amt, source: pick(d, "source"), date: val(d, "date"), note: val(d, "note") }, o = { start: live.start };
      if (edit) fin.change([edit], b => ({ ...b, ...more, ...(book === "business" ? { studio: pick(d, "studio"), plat: pick(d, "plat") || undefined } : { split: split(amt, b.pct) }) }), o);
      else if (book === "business") fin.add({ book, type: "income", studio: pick(d, "studio"), plat: pick(d, "plat") || undefined, ...more }, o);
      else { fin.addPersonalIncome({ ...more, pct }, o); location.hash = "#/hq/pay"; }
      savedNote(amt);
    }
  });
});

/** Both halves of "Pay myself", whichever one was opened. */
const withPair = async e => e.pair ? [e, await fin.entry(e.pair)].filter(Boolean) : [e];
export function edit(e) {
  if (e.month) return import("./finance-forms.js").then(m => m.connectMonth(e.month));
  if (e.acct || e.type === "move") return simple(e, `Edit “${titleOf(e)}”`);
  if (e.type === "expense") return expense({ edit: e });
  if (e.type === "income" && !e.pair) return income(e.book, e);
  simple(e, e.type === "opening" ? titleOf(e) : `Edit “${e.period ? titleOf(e) : "Paid to myself"}”`);
}
/** Amount, date and note only. */
function simple(e, title) {
  const opening = e.type === "opening";
  sheet(title, `${amountField(plain(e.amt))}${opening ? "" : `${e.split || e.type === "pay" ? '<p class="muted small">The split keeps the percentages used at the time.</p>' : ""}<div class="fields">${dateNote(e)}</div>`}`, {
    onOpen: d => $("[name=amt]", d).select(),
    onSubmit: async d => {
      const amt = opening ? toPesewas(val(d, "amt") || "0") : readAmount(d); if (amt === null) throw new Error("Enter the amount like 25 or 25.50.");
      const list = await withPair(e); if (e.pair && list.length < 2) throw new Error("The other half of this transfer couldn't be loaded. Check your connection and try again.");
      const date = opening ? e.date : val(d, "date"), note = opening ? e.note : val(d, "note");
      fin.change(list, b => ({ ...b, amt, date, note, ...(b.split ? { split: split(amt, b.pct) } : {}) }), { start: live.start }); savedNote(amt);
    }
  });
}
/** Marks a pot's share as moved. A split that came from a loan or investment is kept there. */
export async function tickMoved(e, pot, on) {
  if (!e.item) return fin.change([e], b => ({ ...b, moved: { ...b.moved, [pot]: on } }), { action: "moved", start: live.start });
  const i = live.items.find(x => x.id === e.item) || await fin.item(e.item), key = e.id.slice(e.item.length + 1), set = o => ({ ...o, moved: { ...o.moved, [pot]: on } });
  fin.saveItem(i, i.kind === "invest" ? { ...i, done: set(i.done) } : { ...i, pays: i.pays.map(p => key === `${p.id}i` || key === `${p.id}im` ? set(p) : p) }, { start: live.start });
}
/** Deletes or puts back (both halves of a transfer together). */
export async function setDeleted(e, deleted) {
  const list = await withPair(e); if (e.pair && list.length < 2) { toast("The other half of this transfer couldn't be loaded. Try again.", "error"); return; }
  fin.change(list.filter(x => !!x.deleted !== deleted), b => ({ ...b, deleted }), { start: live.start }); toast(deleted ? "Deleted. The balances are corrected." : "Put back");
}

// ---------- the button on the Finance pages ----------
export function startFinance() {
  if ($("#fx-dock")) return;
  const plus = '<i class="fa-solid fa-plus" aria-hidden="true"></i> Add expense';
  $("#view").insertAdjacentHTML("beforebegin", `<div class="fx-addrow" id="fx-top" hidden><button type="button" class="btn btn-ghost btn-sm fx-lock" data-hq-lock><i class="fa-solid fa-lock" aria-hidden="true"></i> Lock HQ</button><button type="button" class="btn btn-primary fx-add">${plus}</button></div>`);
  $("#app").insertAdjacentHTML("beforeend", `<div class="fx-dock" id="fx-dock"><button type="button" class="btn btn-primary">${plus}</button></div>`);
  document.body.insertAdjacentHTML("beforeend", '<div class="fx-wait" id="fx-wait" role="status" hidden></div>');
  for (const b of [$("#fx-top .fx-add"), $("#fx-dock button")]) b.onclick = () => expense();
  const show = () => { const on = open() && document.body.classList.contains("in-finance"); document.body.classList.toggle("has-dock", on); $("#fx-top").hidden = !on; };
  live.start = fb.db.demo ? "2000-01-01" : START; show();
  onState(show); addAlertSource(() => live.ready && live.itemsReady ? reminders({ state: live, years: live.years, items: live.items, today: today(), start: live.start }).map(r => ({ ...r, area: "finance", icon: "fa-solid fa-wallet", at: Date.parse(r.date) })) : [], onState);
  const timerId = setInterval(show, 6e4); addEventListener("pj:page", show); stopTimer = () => { clearInterval(timerId); removeEventListener("pj:page", show); };
  // Tells you while something is saved here but not in the database yet.
  let count = 0, before = false, timer; const paint = () => { const w = $("#fx-wait"), n = count || before; w.hidden = !n; w.innerHTML = n ? `<i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> ${count ? `${count} ${count === 1 ? "change" : "changes"}` : "Some changes"} waiting to sync` : ""; };
  fin.waiting(n => { count = n; clearTimeout(timer); if (n) timer = setTimeout(paint, 1500); else paint(); });
  if (fb.waitForPendingWrites) { const t = setTimeout(() => { before = true; paint(); }, 2500); fb.waitForPendingWrites(fb.db).then(() => { clearTimeout(t); before = false; paint(); }, () => { }); }
}
let stopTimer = null;
export function stopFinance() { stopTimer?.(); off?.(); off = null; offs.splice(0).forEach(x => x()); theYear = ""; addAlertSource(null); readers.clear(); Object.assign(live, { ready: false, itemsReady: false, items: [], years: {} }); $("#fx-dock")?.remove(); $("#fx-top")?.remove(); $("#fx-wait")?.remove(); $$(".fx-sheet").forEach(d => d.remove()); document.body.classList.remove("has-dock"); }
