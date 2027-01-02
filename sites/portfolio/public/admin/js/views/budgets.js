// Budgets (HQ → Both books): a monthly limit per category. The sums are in finance-budget.js.
import { $, toast } from "../core.js";
import { fin, live, onState, today, open, sheet, amountField, val } from "../finance-app.js";
import { row, none, early, keep } from "./finance-ui.js";
import { CATS, plain, money, toPesewas, monthName } from "../finance-core.js";
import { BOOKS, budgetCats, budgets, budgetPatch, limitOn, spentIn, suggest } from "../finance-budget.js";

/** Totals of notebook rows from before Finance started, kept only while the admin is open (views/finance-import.js). */
export const notebook = { days: 0, rows: [] };
const LEVEL = { ok: ["", "On track"], near: ["pending", "Nearly used"], full: ["cancelled", "Used up"], over: ["cancelled", "Over"] };
const COLOR = { ok: "var(--brand)", near: "#D08A0B", full: "var(--red)", over: "var(--red)" };

export function budgetsPage(view) {
  const now = () => today().slice(0, 7), year = () => String(today().slice(0, 4)); let m = now();
  view.innerHTML = `<div data-p></div><div class="toolbar"><label class="rp-year" for="bg-m">Month</label><select id="bg-m" class="input fx-pick"></select><p class="muted small" style="margin:0;flex:1 1 260px">You're told once at 80% and once at 100%. Each month starts fresh.</p></div><div class="fx-grid" data-g></div>`;
  const pick = $("#bg-m", view);
  const paint = () => {
    const list = []; for (let d = new Date(`${now()}-01T00:00:00Z`); list.length < 24; d.setUTCMonth(d.getUTCMonth() - 1)) { const x = d.toISOString().slice(0, 7); if (x < live.start.slice(0, 7) || x < `${year() - 1}-01`) break; list.push(x); } if (!list.length) list.push(live.start.slice(0, 7)); if (!list.includes(m)) m = list[0];
    const html = list.map(x => `<option value="${x}" ${x === m ? "selected" : ""}>${monthName(x)}</option>`).join(""); if (pick.dataset.h !== html) { pick.innerHTML = html; pick.dataset.h = html; } pick.value = m;
    $("[data-p]", view).innerHTML = open() ? "" : early();
    $("[data-g]", view).innerHTML = Object.entries(BOOKS).map(([book, title]) => {
      const l = budgets(live, live.years, book, m), current = m === list[0], rest = budgetCats(book).filter(c => !limitOn(live, book, c, m)), other = rest.filter(c => spentIn(live.years, book, c, m)), t = k => l.reduce((n, b) => n + b[k], 0);
      return `<section class="card"><div class="card-head"><h3>${title} budgets</h3>${current ? `<button type="button" class="btn btn-primary btn-sm" data-add="${book}"><i class="fa-solid fa-plus" aria-hidden="true"></i> Add<span class="sr-only"> a ${title.toLowerCase()} budget</span></button>` : ""}</div>
        ${l.map(b => `<div class="bg-line"><div class="top"><b>${b.label}</b><span class="status ${LEVEL[b.level][0]}">${LEVEL[b.level][1]}</span></div><div class="fx-track" aria-hidden="true"><i style="width:${Math.min(100, b.share)}%;--c:${COLOR[b.level]}"></i></div><div class="bg-foot"><p class="muted small">${money(b.spent)} of ${money(b.limit)} · ${b.share}% · ${b.left < 0 ? `<b class="bad">${money(-b.left)} over</b>` : `${money(b.left)} left`}</p>${current ? `<button type="button" class="btn btn-ghost btn-sm" data-edit="${book}:${b.cat}">Change<span class="sr-only">: ${b.label}</span></button>` : ""}</div></div>`).join("") || none(current ? "No budgets yet. Add one for what you spend most on." : "No budgets that month.")}
        ${l.length ? `<div class="bg-sum">${row("All limits together", money(t("limit")))}${row("Spent in these categories", money(t("spent")))}</div>` : ""}
        ${other.length ? `<h4>Spent without a budget</h4>${other.map(c => row(CATS[book][c][0], money(spentIn(live.years, book, c, m)))).join("")}` : ""}</section>`;
    }).join("");
  };
  pick.addEventListener("change", () => { m = pick.value; paint(); });
  view.addEventListener("click", e => { const a = e.target.closest("[data-add]"), b = e.target.closest("[data-edit]"); if (a) budgetForm(a.dataset.add); if (b) budgetForm(...b.dataset.edit.split(":")); });
  keep(onState(paint));
}

/** Adds or changes a limit. Without `cat`, the category is chosen in the form. */
export function budgetForm(book, cat) {
  const m = today() < live.start ? live.start.slice(0, 7) : today().slice(0, 7), free = cat ? [cat] : budgetCats(book).filter(c => !limitOn(live, book, c, m)), now = cat ? limitOn(live, book, cat, m) : 0;
  if (!free.length) return void toast("Every category already has a budget.", "info");
  sheet(cat ? `${CATS[book][cat][0]} budget` : `Add a ${BOOKS[book].toLowerCase()} budget`, `${cat ? "" : `<div class="fields" style="grid-template-columns:1fr"><div class="f"><label for="bg-c">Category</label><select id="bg-c" name="cat">${free.map(c => `<option value="${c}">${CATS[book][c][0]}</option>`).join("")}</select></div></div>`}${amountField(now ? plain(now) : "", "Monthly limit in GH₵")}<div data-sug></div><p class="muted small">It starts with ${monthName(m)} and repeats every month until you change it. ${cat ? "Earlier months keep the limit they had." : ""}</p>`, {
    danger: now ? "Remove" : "",
    onOpen: d => {
      const tips = () => {
        const c = cat || val(d, "cat"), s = suggest(live.years, book, c, m, live.start), n = notebook.rows.find(r => r.book === book && r.cat === c);
        $("[data-sug]", d).innerHTML = `${c === "family" ? '<p class="muted small">This is also your monthly giving limit. Gifts and written-off loans count. Tithe and church don\'t.</p>' : ""}${s ? `<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-use="${plain(s.amt)}">Use ${money(s.amt)}</button></div><p class="muted small">You spent ${money(s.avg)} ${s.months === 1 ? "last month" : `a month on average in the last ${s.months} months`}.</p>` : n ? `<p class="muted small">Your notebook has ${money(n.amt)} for this over ${notebook.days} days, from before Finance started.</p>` : '<p class="muted small">A suggestion appears after one full month of spending.</p>'}`;
      };
      tips(); d.addEventListener("change", e => { if (e.target.name === "cat") tips(); }); d.addEventListener("click", e => { const b = e.target.closest("[data-use]"); if (b) { $("[name=amt]", d).value = b.dataset.use; $("[name=amt]", d).focus(); } }); $(cat ? "[name=amt]" : "[name=cat]", d).focus();
    },
    onSubmit: d => { const n = toPesewas(val(d, "amt") || ""), c = cat || val(d, "cat"); if (!n) throw new Error("Enter the limit like 250 or 250.50."); store(book, c, n, m); toast("Budget saved"); },
    onDanger: () => { if (!confirm(`Remove the ${CATS[book][cat][0]} budget from ${monthName(m)} on? Earlier months keep theirs.`)) return false; store(book, cat, 0, m); toast("Budget removed"); }
  });
}
function store(book, cat, amt, m) {
  const was = limitOn(live, book, cat, m);
  fin.set(budgetPatch(live, book, cat, amt, m, live.start), `${BOOKS[book]} budget for ${CATS[book][cat][0]}: ${was ? money(was) : "none"} to ${amt ? money(amt) : "none"}, from ${monthName(m)}`);
}
