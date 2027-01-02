// Susu groups: which contributions are paid, missed or owed, and how the payout compares with what was paid in.
// A contribution and a payout are my own money moving, so neither is spending or income. Only what the
// collector keeps (a cost) or an extra amount (income) counts. Personal pots only, never business money.
// Worked out from the group itself, like a loan. Tested in tests/finance-susu.test.mjs.
//
// { kind: "susu", name, collector, amt, every: "week" | "day", skipSun, date, count, pot, turn, expect, opening,
//   type: "end" | "turns", fee, pays: [{ id, dates, amt, date, pot }], missed: [dates], got: [{ id, amt, date, pot }],
//   loans: [{ id, amt, date, pot }], backs: [{ id, amt, date, pot, via }], end: { date } }
// A group without a type was made before there were any: it is "end". `got.amt` is the whole payout, including
// any part that went straight to repaying a loan (a `backs` row with `via`).
import { POTS, START, isDay, isoDay, addDays, shortDay, longDay, weekdayOf } from "./finance-core.js";

export const EVERY = { week: "Every week", day: "Every day" };
export const TYPES = {
  end: ["Payout at the end of the round", "Everyone saves, and you get yours back at the end. Also for a susu collector."],
  turns: ["Take turns", "Members collect one after another. Your turn can come before the round ends."]
};
export const typeOf = i => i.type === "turns" ? "turns" : "end";
/** Nothing recorded yet, so the type can still change. */
export const fresh = i => !i.pays?.length && !i.missed?.length && !i.got?.length && !i.loans?.length;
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
  const type = typeOf(i), loan = sum(i.loans) - sum(i.backs), complete = !todo.length, paidOut = !!i.got?.length;
  return {
    type, loan, lent: sum(i.loans), collected: type === "turns" && paidOut && !i.end,
    payoutOpen: !paidOut && !i.end && (complete || !!i.turn && i.turn <= today),
    done: !i.end && complete && paidOut && loan === 0,                 // everything is in, so the round can close
    lost: !i.end && complete && !paidOut && loan === 0 && i.turn < today,   // paid in, but no payout came
    list, todo, owed, missed: missed.size, paid: paid.size, next: todo.find(x => x.date >= today) || null, last: list.at(-1)?.date || i.date,
    expect: Math.max(0, (i.expect || 0) - missed.size * i.amt),     // each missed contribution comes off the payout
    put, got, full, owedAmt: owed.length * i.amt, left: todo.length * i.amt,
    position: put - got,                                  // above zero: the group owes me. Below: I still owe the group.
    complete, diff: got - put, turnDue: !i.got?.length && !!i.turn && i.turn <= today, open: !i.end && !i.deleted
  };
}
/** What the payout came to, next to what was paid in. Final once every contribution is settled. */
export function compare(i, v = susuView(i)) {
  if (!v.got) return null;
  const d = v.got - (v.complete || i.end ? v.put : v.full);
  return { final: v.complete || !!i.end, state: d === 0 ? "same" : d < 0 ? "less" : "more", by: Math.abs(d), against: v.complete || i.end ? v.put : v.full };
}

/** Why the payout can't be recorded yet. */
export const payoutNote = i => typeOf(i) === "end" ? `Payout opens after ${i.count} of ${i.count} contributions, or on ${longDay(i.turn)}.` : `Payout opens on your turn, ${longDay(i.turn)}. If your turn moves, edit the date.`;
/** The round closes by itself once every contribution and the payout are in, and any loan is repaid. */
export function closed(i, today = isoDay()) {
  if (!susuView(i, today).done) return i;
  return { ...i, end: { date: [...i.pays, ...i.got, ...(i.backs || [])].map(x => x.date).sort().at(-1) } };
}

/** Null when the group can be saved, otherwise what is wrong. `before`: the group as it was, for what may not change. */
export function susuProblem(i, start = START, today = isoDay(), before = null) {
  const whole = n => Number.isInteger(n) && n > 0 && n <= 1e10;
  if (!String(i.name || "").trim()) return "Enter the group's name.";
  if (!whole(i.amt)) return "Enter the contribution.";
  if (i.type !== undefined && !TYPES[i.type]) return "Choose the type of susu.";
  if (before && !fresh(before) && typeOf(before) !== typeOf(i)) return "The type can't change once contributions are recorded.";
  if (i.fee && (typeOf(i) !== "end" || !whole(i.fee) || i.fee >= i.amt * i.count)) return "Check the collector's fee.";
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
  for (const l of [...(i.loans || []), ...(i.backs || [])]) if (!whole(l.amt) || !POTS[l.pot] || !when(l.date)) return "Check the amount, date and pot of the loan.";
  const v = susuView(i, today), old = before?.got?.length || 0, got = i.got?.length || 0;
  if (i.loans?.length && v.type !== "end") return "Only a susu that pays out at the end of the round can have a loan.";
  if (v.loan < 0) return "That is more than you owe this susu.";
  if (got > 1 && got > old) return "There is only one payout per round.";
  if (before && got > old && !susuView(before, today).payoutOpen) return payoutNote(before);
  if (before && old && (i.loans?.length || 0) > (before.loans?.length || 0)) return "The payout is already recorded.";
  if (i.end && !when(i.end.date)) return "Choose a date, today or earlier.";
  if (i.end && before && !before.end) { const { end, ...r } = i, w = susuView(r, today); if (!w.done && !w.lost) return "The round closes once every contribution and the payout are recorded, and any loan is repaid."; }
  return null;
}
/** { suffix: entry }: what the group did to my pots. */
export function susuEntries(i) {
  const out = {}, v = susuView(i), move = (what, amt, date, pot, old) => ({ book: "personal", type: "move", what, amt, date, pot, note: "", item: i.id, name: String(i.name || "").slice(0, 80), ...(old ? { opening: true } : {}) });
  for (const p of i.pays || []) out[p.id] = move("susuin", p.amt, p.date, p.pot, p.opening);
  for (const g of i.got || []) out[g.id] = move("susuout", g.amt, g.date, g.pot, g.opening);
  for (const l of i.loans || []) out[l.id] = move("susuloan", l.amt, l.date, l.pot, l.opening);
  for (const b of i.backs || []) out[b.id] = move("susurepay", b.amt, b.date, b.pot);
  if (i.end && v.diff) out.end = move(v.diff < 0 ? "susufee" : "susugain", Math.abs(v.diff), i.end.date, i.pot);
  return out;
}
/** Pays the next `n` contributions that aren't settled, oldest first. */
export const nextDates = (i, n, today) => susuView(i, today).todo.slice(0, n).map(x => x.date);
