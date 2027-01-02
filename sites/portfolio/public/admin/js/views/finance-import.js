// Import from a file (All entries): reads a notebook CSV on this device, shows every row, and saves only the ticked ones.
import { $, $$, esc, toast, confirmDialog, download } from "../core.js";
import { fin, live, onState, today, open } from "../finance-app.js";
import { row, none, early, warn, keep } from "./finance-ui.js";
import { POTS, CATS, KINDS, AUTO, money, plain, shortDay, longDay, guess, toPesewas } from "../finance-core.js";
import { MAX_ROWS, template, readFile, check, compare, impact, early as before } from "../finance-import.js";
import { notebook } from "./budgets.js";

const ST = { ready: ["published", "Ready"], fix: ["cancelled", "Needs fixing"], copy: ["pending", "Possible duplicate"], done: ["", "Already imported"], early: ["", "Before Finance started"] };
const plural = (n, w) => `${n} ${n === 1 ? w : w === "entry" ? "entries" : `${w}s`}`;
const opts = (l, on, blank) => `${on ? "" : `<option value="">${blank}</option>`}${l.map(([k, t]) => `<option value="${k}" ${k === on ? "selected" : ""}>${t}</option>`).join("")}`;
const cats = b => b ? Object.entries(CATS[b]).filter(([k]) => !AUTO.cats.includes(k)).map(([k, [t]]) => [k, t]) : [];

export function importPage(view) {
  let file = null, text = "", name = "", saved = [], from = "", to = "", editing = 0, busy = false;
  view.innerHTML = `<div class="toolbar"><a class="btn btn-ghost btn-sm" href="#/hq/entries"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> All entries</a></div><div data-e></div>
    <section class="card"><div class="card-head"><h3>Import from a file</h3><p>For expenses in your notebook. The file is read on this device and isn't uploaded.</p></div>
      <ol class="im-steps"><li><b>Download the template</b> and open it in Excel or Google Sheets.<br><button type="button" class="btn btn-ghost btn-sm" data-t><i class="fa-solid fa-download" aria-hidden="true"></i> Download the template</button></li><li><b>Fill in one row per expense</b>, up to ${MAX_ROWS}. Only the date, amount and category are needed.<details><summary>What you can write in each column</summary><dl><dt>Date</dt><dd>5/1/2027, 2027-01-05 or 5 Jan 2027</dd><dt>Amount</dt><dd>25 or 25.50, in GH₵</dd><dt>Business or personal</dt><dd>Needed when the category is in both lists</dd><dt>Personal categories</dt><dd>${cats("personal").map(c => c[1]).join(", ")}</dd><dt>Business categories</dt><dd>${cats("business").map(c => c[1]).join(", ")}</dd><dt>Pot</dt><dd>${Object.values(POTS).map(p => p.label).join(", ")}. Empty means Living, or Tithe for church</dd><dt>Need, want or gave</dt><dd>Empty means the usual one for that category</dd></dl></details></li><li><b>Save it as CSV</b>, then choose it here.<br><label class="sr-only" for="im-f">Your CSV file</label><input type="file" id="im-f" accept=".csv,text/csv,text/plain"></li></ol><p class="fx-err" role="alert" data-err></p></section>
    <div data-c></div><section class="card" data-old hidden></section>`;
  const err = t => { $("[data-err]", view).textContent = t; }, box = $("[data-c]", view);
  const fetchDays = async () => {                         // what is already saved on the days in the file, read once
    const d = file.rows.map(r => r.entry.date).filter(x => x && x >= live.start && x <= today()).sort(); if (!d.length || (from && d[0] >= from && d.at(-1) <= to)) return;
    const a = from && from < d[0] ? from : d[0], b = to > d.at(-1) ? to : d.at(-1); saved = await fin.list(a, b); from = a; to = b;
  };
  const again = async () => { await fetchDays(); const old = live.imports?.[file.hash], had = new Set(old && !old.undone ? old.rows : []); file = compare(file, saved, had); };
  const start = async monthFirst => {
    err(""); file = null; editing = 0; box.innerHTML = none("Checking…"); saved = []; from = to = "";
    try { file = readFile(text, { start: live.start, today: today(), monthFirst }); await again(); const e = before(file.rows); if (e.count) Object.assign(notebook, { rows: e.rows, days: e.days }); }
    catch (x) { file = null; err(x.code ? "Your saved entries couldn't be loaded to look for duplicates. Check your connection and try again." : x.message); }
    paint();
  };
  const line = r => {
    const e = r.entry, [cls, label] = ST[r.status], can = ["ready", "copy"].includes(r.status);
    return `<div class="im-row ${r.status}" data-n="${r.n}"><label class="im-tick"><input type="checkbox" data-on ${r.on ? "checked" : ""} ${can ? "" : "disabled"}><span class="sr-only">Import row ${r.n}</span></label>
      <div class="grow"><b>${e.cat ? CATS[e.book][e.cat][0] : esc(r.raw.cat || "No category")}</b><small>${[`Row ${r.n}`, e.date ? shortDay(e.date) : esc(r.raw.date || "No date"), e.book ? (e.book === "business" ? "Business" : "Personal") : "", e.pot ? POTS[e.pot].label : "", e.kind ? KINDS[e.kind] : "", esc(e.note)].filter(Boolean).join(" · ")}</small>${r.why ? `<small class="${r.status === "fix" ? "bad" : ""}"><b>${esc(r.why)}</b></small>` : ""}</div>
      <b class="fx-n">${e.amt ? money(e.amt) : esc(r.raw.amt || "–")}</b><span class="status ${cls}">${label}</span>${r.status === "done" || r.status === "early" ? "" : `<button type="button" class="btn btn-ghost btn-sm" data-fix aria-expanded="${editing === r.n}">${r.status === "fix" ? "Fix" : "Change"}<span class="sr-only"> row ${r.n}</span></button>`}${editing === r.n ? editor(r) : ""}</div>`;
  };
  const editor = r => { const e = r.entry, f = (k, l, h) => `<div class="f"><label for="im-${k}">${l}</label>${h}</div>`, s = (k, l, o, on, b = "Choose") => f(k, l, `<select id="im-${k}" data-k="${k}">${opts(o, on, b)}</select>`);
    return `<div class="im-edit fields">${f("date", "Date", `<input type="date" id="im-date" data-k="date" value="${e.date}" max="${today()}">`)}${f("amt", "Amount in GH₵", `<input id="im-amt" data-k="amt" inputmode="decimal" maxlength="13" value="${e.amt ? plain(e.amt) : esc(r.raw.amt)}">`)}${s("book", "Business or personal", [["personal", "Personal"], ["business", "Business"]], e.book)}${s("cat", "Category", cats(e.book), e.cat, e.book ? "Choose" : "Choose business or personal first")}${e.book === "personal" ? s("pot", "Pot", Object.entries(POTS).map(([k, p]) => [k, p.label]), e.pot) + s("kind", "Need, want or gave", Object.entries(KINDS), e.kind) : ""}<div class="f full"><label for="im-note">Note</label><input id="im-note" data-k="note" maxlength="300" value="${esc(e.note)}"></div><div class="f full"><button type="button" class="btn btn-primary btn-sm" data-ok>Done</button></div></div>`; };
  const foot = () => { const on = file.rows.filter(r => r.on), fx = impact(on), t = b => on.filter(r => r.entry.book === b).reduce((n, r) => n + r.entry.amt, 0), low = Object.entries(fx).filter(([k, n]) => (live.bal?.[k] || 0) + n < 0);
    $("[data-foot]", box).innerHTML = `<h3>What changes when you import</h3>${on.length ? `${["business", "personal"].filter(t).map(b => row(`${b === "business" ? "Business" : "Personal"} expenses <small>${plural(on.filter(r => r.entry.book === b).length, "entry")}</small>`, money(t(b)))).join("")}<h4>Balances</h4>${Object.entries(fx).map(([k, n]) => row(`${k === "business" ? "Business" : POTS[k].label} <small>now ${money(live.bal?.[k] || 0)}</small>`, `${money((live.bal?.[k] || 0) + n)}`)).join("")}${low.length ? warn(`${low.map(([k]) => k === "business" ? "Business" : POTS[k].label).join(" and ")} would go below zero. Check that the dates and amounts are right.`) : ""}` : none("Nothing is ticked.")}<button type="button" class="btn btn-primary btn-block" data-go style="margin-top:16px" ${on.length && !busy ? "" : "disabled"}>${busy ? "Importing…" : on.length ? `Import ${plural(on.length, "entry")}` : "Import"}</button>`; };
  const paint = () => {
    if (!file) return void (box.innerHTML = "");
    const c = k => file.rows.filter(r => r.status === k).length, e = before(file.rows), rank = { fix: 0, copy: 1, ready: 2, done: 3 }, list = file.rows.filter(r => r.status !== "early").sort((a, b) => rank[a.shown ||= a.status] - rank[b.shown ||= b.status] || a.n - b.n);
    box.innerHTML = `<section class="card"><div class="card-head"><h3>Check before saving</h3><p>${esc(name)}: ${[["ready", "ready"], ["fix", "to fix"], ["copy", "possible duplicate"], ["done", "already imported"], ["early", "before Finance started"]].filter(([k]) => c(k)).map(([k, t]) => `${c(k)} ${k === "copy" && c(k) > 1 ? "possible duplicates" : t}`).join(", ")}. Nothing is saved yet.</p></div>
      ${file.order === null ? `<div class="f im-order"><label for="im-o">Dates like 5/1/2027 in this file mean</label><select id="im-o" class="input"><option value="">5 January (day first)</option><option value="1" ${file.monthFirst ? "selected" : ""}>May 1 (month first)</option></select></div>` : file.monthFirst ? '<p class="muted small">Dates in this file are read month first, like 1/25/2027.</p>' : ""}
      ${list.map(line).join("") || none("No rows can be imported from this file.")}</section>
      ${e.count ? `<section class="card"><div class="card-head"><h3>Before Finance started</h3><p>${plural(e.count, "row")}, ${longDay(e.from)}${e.to !== e.from ? ` to ${longDay(e.to)}` : ""}. Not saved, because your opening amounts already have this spending taken off.</p></div>${["personal", "business"].map(b => { const l = e.rows.filter(r => r.book === b); return l.length ? `<h4>${b === "business" ? "Business" : "Personal"}</h4>${l.map(r => row(r.label, money(r.amt))).join("")}${row("Total", money(l.reduce((n, r) => n + r.amt, 0)), "fx-total")}` : ""; }).join("")}<p class="muted small">Use them to help set your first <a href="#/hq/budgets">budgets</a>. They show in the budget form until you close the admin.</p></section>` : ""}
      ${list.length ? '<section class="card" data-foot></section>' : ""}`;
    if (list.length) foot();
  };
  const old = () => { const l = Object.entries(live.imports || {}).filter(([, i]) => !i.undone).sort((a, b) => b[1].at.localeCompare(a[1].at)), s = $("[data-old]", view); s.hidden = !l.length; s.innerHTML = `<div class="card-head"><h3>Imported files</h3><p>Undo removes every entry from that file, also ones you changed since, and corrects the balances.</p></div>${l.map(([h, i]) => `<div class="fx-cost"><div class="grow"><b>${esc(i.file)}</b><small>${plural(i.rows.length, "entry")}, imported ${longDay(i.at.slice(0, 10))}</small></div><button type="button" class="btn btn-ghost btn-sm" data-undo="${esc(h)}">Undo this import<span class="sr-only">: ${esc(i.file)}</span></button></div>`).join("")}`; };
  // Saved in one go. Without an answer after a while, it is still waiting in this browser and syncs later.
  const settle = p => Promise.race([p.then(() => true), new Promise(r => setTimeout(r, 12000, false))]);

  view.addEventListener("change", async e => {
    const t = e.target;
    if (t.id === "im-f") {
      const f = t.files[0]; if (!f) return; name = f.name.slice(0, 80); err(""); file = null; box.innerHTML = "";
      if (!open()) { t.value = ""; return err(`You can import from ${longDay(live.start)}.`); } if (/\.(xlsx?|ods|numbers)$/i.test(f.name)) { t.value = ""; return err("This is a spreadsheet file. Open it, choose Save as or Download, pick CSV, and choose that file here."); } if (f.size > 1e6) { t.value = ""; return err("This file is too large. Check that it's the notebook file."); }
      const bytes = await f.arrayBuffer(); try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1252").decode(bytes); } t.value = ""; return start(null);
    }
    if (t.id === "im-o") return start(!!t.value);
    const el = t.closest("[data-n]"), r = el && file?.rows.find(x => x.n === Number(el.dataset.n)); if (!r) return;
    if (t.matches("[data-on]")) { r.on = t.checked; return foot(); }
    const k = t.dataset.k; if (!k) return; const x = { ...r.entry };
    if (k === "amt") { x.amt = toPesewas(t.value); r.raw.amt = t.value; } else if (k === "book") { const w = { book: t.value, type: "expense", amt: x.amt, date: x.date, note: x.note, cat: cats(t.value).some(c => c[0] === x.cat) ? x.cat : "" }; const g = guess(w.cat); Object.keys(x).forEach(y => delete x[y]); Object.assign(x, w, t.value === "business" ? { studio: "other" } : { pot: w.cat ? g.pot : "", kind: w.cat ? g.kind : "" }); } else x[k] = t.value;
    if (k === "cat" && x.book === "personal") { const g = guess(x.cat); x.pot = g.pot; x.kind = g.kind; }
    const keepOn = r.status === "ready" ? r.on : null, i = file.rows.indexOf(r), next = { ...check({ ...r, entry: x }, live.start, today()), shown: r.shown }; if (next.status === "ready" && keepOn !== null) next.on = keepOn; file.rows[i] = next;
    try { await again(); } catch { err("Your saved entries couldn't be loaded to look for duplicates. Check your connection and try again."); file = null; }
    const focus = document.activeElement?.id; paint(); if (focus) document.getElementById(focus)?.focus();
  });
  view.addEventListener("click", async e => {
    if (e.target.closest("[data-t]")) return download("profjero-notebook.csv", template(), "text/csv;charset=utf-8");
    const fix = e.target.closest("[data-fix], [data-ok]"); if (fix) { const n = Number(fix.closest("[data-n]").dataset.n); editing = editing === n ? 0 : n; paint(); $(`[data-n="${n}"] ${editing ? "[data-k]" : "[data-fix]"}`, box)?.focus(); return; }
    const undo = e.target.closest("[data-undo]");
    if (undo) {
      const h = undo.dataset.undo, i = live.imports[h]; if (!await confirmDialog(`Remove all ${i.rows.length} entries from <b>${esc(i.file)}</b>? Your balances go back to what they were without them.`, { title: "Undo this import", ok: "Undo import" })) return;
      if (navigator.onLine === false) return toast("Connect to the internet first.", "error"); undo.disabled = true;
      try { const u = await fin.undoImport(h, i, { start: live.start }); const ok = await settle(u.done); toast(ok ? `${plural(u.n, "entry")} removed. The balances are corrected.` : "Waiting to sync. The balances are already corrected here."); if (file) start(file.monthFirst); } catch (x) { if (!x.code) toast(x.message, "error"); undo.disabled = false; }
      return;
    }
    if (e.target.closest("[data-go]") && !busy) {
      const list = file.rows.filter(r => r.on); if (!list.length) return; if (navigator.onLine === false) return toast("Connect to the internet first, so duplicates can be checked.", "error");
      busy = true; foot();
      try { const s = await fin.importRows({ hash: file.hash, file: name, list, prior: live.imports?.[file.hash] }, { start: live.start }); const ok = await settle(s.done); toast(ok ? `${plural(list.length, "entry")} imported` : "Waiting to sync. Your entries are saved on this device."); file = null; paint(); $("[data-old]", view).scrollIntoView({ block: "center" }); }
      catch (x) { if (!x.code) toast(x.message, "error"); } finally { busy = false; if (file) foot(); }
    }
  });
  keep(onState(() => { $("[data-e]", view).innerHTML = open() ? "" : early(); old(); if (file && !busy && $("[data-foot]", box)) foot(); }));
}
