// Susu groups: which contributions are paid, missed or owed, and how the payout compares with what was paid in.
// A contribution and a payout are my own money moving, so neither is spending or income. Only what the
// collector keeps (a cost) or an extra amount (income) counts. Personal pots only, never business money.
// Worked out from the group itself, like a loan. Tested in tests/finance-susu.test.mjs.
//
// { kind: "susu", name, collector, amt, every: "week" | "day", skipSun, date, count, pot, turn, expect, opening,
//   pays: [{ id, dates, amt, date, pot }], missed: [dates], got: [{ id, amt, date, pot }], end: { date } }
import { POTS, START, isDay, isoDay, addDays, shortDay, weekdayOf } from "./finance-core.js";

export const EVERY = { week: "Every week", day: "Every day" };
export const MOST = 400;
export const sunday = d => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
/** Every contribution day of the round, in order. */
export function dates(i) {
  const out = [], n = Math.min(MOST, i.count || 0);
  for (let d = i.date; out.length < n; d = addDays(d, i.every === "week" ? 7 : 1)) if (!(i.every === "day" && i.skipSun && sunday(d))) out.push(d);
  return out;
}
export const howOften = i => i.every === "week" ? `Every ${weekdayOf(i.date)}` : i.skipSun ? "Every day except Sunday" : "Every day";

export function susuView(i, today = isoDay()) {
  const paid = new Map(), missed = new Set(i.missed || []), sum = l => (l || []).reduce((t, x) => t + x.amt, 0);
  for (const p of i.pays || []) for (const d of p.dates) paid.set(d, p);
  const list = dates(i).map((date, k) => ({ n: k + 1, date, pay: paid.get(date) || null, status: paid.has(date) ? "Paid" : missed.has(date) ? "Missed" : date < today ? "Owed" : date === today ? "Due today" : "Coming up" }));
  const todo = list.filter(x => ["Owed", "Due today", "Coming up"].includes(x.status)), owed = list.filter(x => x.status === "Owed");
  const put = sum(i.pays), got = sum(i.got), full = put + todo.length * i.amt;
  return {
    list, todo, owed, missed: missed.size, paid: paid.size, next: todo.find(x => x.date >= today) || null, last: list.at(-1)?.date || i.date,
    put, got, full, owedAmt: owed.length * i.amt, left: todo.length * i.amt,
    position: put - got,                                  // above zero: the group owes me. Below: I still owe the group.
    complete: !todo.length, diff: got - put, turnDue: !i.got?.length && !!i.turn && i.turn <= today, open: !i.end && !i.deleted
  };
}
/** What the payout came to, next to what was paid in. Final once every contribution is settled. */
export function compare(i, v = susuView(i)) {
  if (!v.got) return null;
  const d = v.got - (v.complete || i.end ? v.put : v.full);
  return { final: v.complete || !!i.end, state: d === 0 ? "same" : d < 0 ? "less" : "more", by: Math.abs(d), against: v.complete || i.end ? v.put : v.full };
}

/** Null when the group can be saved, otherwise what is wrong. */
export function susuProblem(i, start = START, today = isoDay()) {
  const whole = n => Number.isInteger(n) && n > 0 && n <= 1e10;
  if (!String(i.name || "").trim()) return "Enter the group's name.";
  if (!whole(i.amt)) return "Enter the contribution.";
  if (!EVERY[i.every]) return "Choose how often you contribute.";
  if (!isDay(i.date)) return "Choose the start date.";
  if (i.date < start && !i.opening) return "This started before Finance did. Tick “I already had this when Finance started”.";
  if (!(Number.isInteger(i.count) && i.count >= 1 && i.count <= MOST)) return `Enter the number of contributions, from 1 to ${MOST}.`;
  if (!POTS[i.pot]) return "Choose a pot.";
  if (!isDay(i.turn) || i.turn < i.date) return "Choose your payout date, on or after the start date.";
  if (!(Number.isInteger(i.expect) && i.expect >= 0 && i.expect <= 1e10)) return "Check the payout you expect.";
  const days = new Set(dates(i)), seen = new Set(), when = d => isDay(d) && d >= start && d <= today;
  for (const p of i.pays || []) {
    if (!whole(p.amt) || !POTS[p.pot] || !p.dates?.length) return "Check the amount and the pot.";
    if (!when(p.date)) return "The date can't be in the future, or before Finance started.";
    for (const d of p.dates) { if (!days.has(d)) return "A contribution you've already marked would fall outside the round. Undo it first."; if (seen.has(d)) return `${shortDay(d)} is already marked.`; seen.add(d); }
  }
  for (const d of i.missed || []) { if (!days.has(d)) return "A contribution you've already marked would fall outside the round. Undo it first."; if (seen.has(d)) return `${shortDay(d)} is already marked.`; seen.add(d); }
  for (const g of i.got || []) if (!whole(g.amt) || !POTS[g.pot] || !when(g.date)) return "Check the amount, date and pot of the payout.";
  if (i.end && !when(i.end.date)) return "Choose a date, today or earlier.";
  return null;
}
/** { suffix: entry }: what the group did to my pots. */
export function susuEntries(i) {
  const out = {}, v = susuView(i), move = (what, amt, date, pot, old) => ({ book: "personal", type: "move", what, amt, date, pot, note: "", item: i.id, name: String(i.name || "").slice(0, 80), ...(old ? { opening: true } : {}) });
  for (const p of i.pays || []) out[p.id] = move("susuin", p.amt, p.date, p.pot, p.opening);
  for (const g of i.got || []) out[g.id] = move("susuout", g.amt, g.date, g.pot, g.opening);
  if (i.end && v.diff) out.end = move(v.diff < 0 ? "susufee" : "susugain", Math.abs(v.diff), i.end.date, i.pot);
  return out;
}
/** Pays the next `n` contributions that aren't settled, oldest first. */
export const nextDates = (i, n, today) => susuView(i, today).todo.slice(0, n).map(x => x.date);
