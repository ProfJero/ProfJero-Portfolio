// Monthly budgets per category. Business and personal never mix. What was spent comes from the saved monthly
// totals, so nothing is reread. Used by the admin and by the Hub's morning job. Tested in tests/finance-stage3.test.mjs.
//
// Saved with the balances: budgets: { personal: { food: [{ from: "2027-01", amt }] } }, oldest first. An amount of 0
// means no limit from that month. Earlier months keep the limit they had.
// "Family and giving" is the monthly giving limit (limits.give), so there is only one limit for it.
import { CATS, AUTO, START, monthName } from "./finance-core.js";

export const BOOKS = { personal: "Personal", business: "Business" };
export const NEAR = 80;
export const budgetCats = book => Object.keys(CATS[book]).filter(c => !AUTO.cats.includes(c));
const isGiving = (book, cat) => book === "personal" && cat === "family";
const listOf = (state, book, cat) => state.budgets?.[book]?.[cat] || [];
export const spentIn = (years, book, cat, m) => years?.[m.slice(0, 4)]?.m?.[m.slice(5)]?.[book === "business" ? "b" : "p"]?.cat?.[cat] || 0;

/** The limit of a category in a month. 0 = none. */
export function limitOn(state, book, cat, m) {
  const l = listOf(state, book, cat), k = l.findLastIndex(x => x.from <= m);
  if (isGiving(book, cat) && (!l.length || k === l.length - 1)) return state.limits?.give || 0;
  return k < 0 ? 0 : l[k].amt;
}
/** The fields to save for a new limit, which applies from `m` on. */
export function budgetPatch(state, book, cat, amt, m, start = START) {
  let l = listOf(state, book, cat).filter(x => x.from < m);
  if (isGiving(book, cat) && !l.length && state.limits?.give && m > start.slice(0, 7)) l = [{ from: start.slice(0, 7), amt: state.limits.give }];
  return { budgets: { [book]: { [cat]: [...l, { from: m, amt }] } }, ...(isGiving(book, cat) ? { limits: { give: amt } } : {}) };
}
/** One category: "near" from 80% of the limit, "full" from 100%, "over" above it. Worked out in whole pesewas. */
export function budgetState(limit, spent) {
  return { limit, spent, left: limit - spent, share: limit ? Math.max(0, Math.floor(spent * 100 / limit)) : 0, level: !limit ? "" : spent > limit ? "over" : spent === limit ? "full" : spent * 100 >= limit * NEAR ? "near" : "ok" };
}
/** Every category with a limit that month, the fullest first. */
export const budgets = (state, years, book, m) => budgetCats(book).map(cat => ({ cat, label: CATS[book][cat][0], ...budgetState(limitOn(state, book, cat, m), spentIn(years, book, cat, m)) })).filter(b => b.limit).sort((a, b) => b.spent * a.limit - a.spent * b.limit);

const before = (m, n) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };
/** An average month in this category, from up to 3 full months, rounded up to GH₵ 5. Null before the first full month. */
export function suggest(years, book, cat, m, start = START) {
  const l = []; for (let k = 1; k <= 3; k++) { const x = before(m, k); if (`${x}-01` < start) break; l.push(Math.max(0, spentIn(years, book, cat, x))); }
  if (!l.length) return null; const avg = l.reduce((t, n) => t + n, 0) / l.length; return avg ? { months: l.length, avg: Math.round(avg), amt: Math.ceil(avg / 500) * 500 } : null;
}
/** Warnings for the bell and push: one at 80% and one at 100%, each once a month. A percentage, never an amount. */
export function budgetWarnings(state, years, m) {
  const name = monthName(m, { month: "long" });
  return Object.keys(BOOKS).flatMap(book => budgets(state, years, book, m).filter(b => b.level !== "ok").map(b => ({
    id: `budget-${book}-${b.cat}-${m}-${b.level === "near" ? NEAR : 100}`, level: b.level === "near" ? "warning" : "danger",
    title: b.level === "over" ? `${b.label} is over its ${name} budget` : `${b.label} is at ${b.share}% of its ${name} budget`, detail: `${BOOKS[book]}${b.level === "over" ? ` · ${b.share}% used` : ""}`
  })));
}
