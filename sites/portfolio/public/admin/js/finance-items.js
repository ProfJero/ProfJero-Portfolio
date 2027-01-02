// Loans, equipment and investments: what is owed, when, and which entries each one makes.
// Everything is worked out from the item itself, so changing or removing an old repayment always gives
// the same answer as if it had been entered that way at first. Tested in tests/finance-loans.test.mjs.
//
// Whole pesewas throughout. Rates are whole hundredths of a percent (5% = 500).
import { susuProblem, susuEntries } from "./finance-susu.js";
import { POTS, POT_KEYS, START, isDay, isoDay, addDays, addMonths, split } from "./finance-core.js";

export const INTEREST = {
  none: ["No interest", "Only the amount itself is repaid."],
  fee: ["Fixed fee", "An agreed amount on top, however long it takes."],
  simple: ["Simple interest", "The rate on the original amount, for as long as it takes."],
  flat: ["Flat rate, instalments", "Interest on the full amount for the whole term, in equal instalments."],
  reducing: ["Reducing balance", "Interest only on what is still owed, worked out again after each repayment."],
  compound: ["Compound", "Unpaid interest is added to what is owed every month."]
};
export const INSTALMENTS = ["flat", "reducing"];
/** Who owes whom. out/in = other people, biz = I lent to the business, adv = I borrowed from the business. */
export const DIRS = { out: "Lent", in: "Borrowed", biz: "Lent to the business", adv: "Borrowed from the business" };
export const INVEST = { tbill: "Treasury bill", fixed: "Fixed deposit", other: "Other" };

// ---------- exact arithmetic ----------
const big = BigInt;
/** a × b × … ÷ c, rounded to the nearest whole number, without ever losing a digit. */
export function share(parts, by) { const n = parts.reduce((t, x) => t * big(x), 1n), d = big(by); return Number((2n * n + d) / (2n * d)); }
const UNIT = 377580;                                   // divides by 28, 29, 30 and 31, so part months are exact
/** Months from a to b in 1/377580ths: whole months from the loan's own date, then days of the month it is in. */
export function span(from, to) {
  if (to <= from) return 0;
  let m = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  if (addMonths(from, m) > to) m--;
  const a = addMonths(from, m), days = (x, y) => Math.round((Date.parse(y) - Date.parse(x)) / 864e5);
  return m * UNIT + days(a, to) * (UNIT / days(a, addMonths(from, m + 1)));
}
/** Interest on an amount for a stretch of time. A yearly rate is divided by 12. */
const interest = (amt, l, units) => share([amt, l.rate || 0, units], big(10000 * UNIT) * big(l.per === "year" ? 12 : 1));

// ---------- the agreed plan ----------
/** The equal instalment of a reducing-balance loan. The last one settles whatever rounding leaves. */
function level(amt, l, n) {
  const r = (l.rate || 0) / 10000 / (l.per === "year" ? 12 : 1);
  return r ? Math.round(amt * r / (1 - (1 + r) ** -n)) : Math.floor(amt / n);
}
/** [{ n, due, amt, int }] exactly as agreed on the first day. */
export function plan(l) {
  if (!INSTALMENTS.includes(l.type)) {
    const units = span(l.date, l.due); let int = 0;
    if (l.type === "fee") int = l.fee;
    if (l.type === "simple") int = interest(l.amt, l, units);
    if (l.type === "compound") { let b = l.amt; for (let k = 0; k < Math.floor(units / UNIT); k++) b += interest(b, l, UNIT); b += interest(b, l, units % UNIT); int = b - l.amt; }
    return [{ n: 1, due: l.due, amt: l.amt + int, int }];
  }
  const n = l.term, out = [];
  if (l.type === "flat") {
    const all = interest(l.amt, l, n * UNIT), each = Math.floor((l.amt + all) / n), i = Math.floor(all / n);
    for (let k = 1; k <= n; k++) out.push({ n: k, due: addMonths(l.date, k), amt: k < n ? each : l.amt + all - each * (n - 1), int: k < n ? i : all - i * (n - 1) });
    return out;
  }
  const each = level(l.amt, l, n); let b = l.amt;
  for (let k = 1; k <= n; k++) { const i = interest(b, l, UNIT), amt = k < n ? Math.min(each, b + i) : b + i; out.push({ n: k, due: addMonths(l.date, k), amt, int: i }); b -= amt - i; }
  return out;
}
/** What to show before saving: the total, the interest, the instalment, and the rate it really costs each month. */
export function summary(l) {
  const list = plan(l), total = list.reduce((t, x) => t + x.amt, 0), int = total - l.amt;
  const T = list.map(x => span(l.date, x.due) / UNIT), worth = r => list.reduce((t, x, i) => t + x.amt / (1 + r) ** T[i], 0);
  let lo = 0, hi = 1; while (int > 0 && worth(hi) > l.amt && hi < 1e6) hi *= 2;
  for (let i = 0; i < 100 && int > 0; i++) { const m = (lo + hi) / 2; worth(m) > l.amt ? lo = m : hi = m; }
  return { list, total, interest: int, each: INSTALMENTS.includes(l.type) ? list[0].amt : 0, first: list[0].due, last: list.at(-1).due, monthly: int > 0 ? hi : 0 };
}

// ---------- what is owed on a day ----------
class Book {
  constructor(l) {
    this.l = l; this.plan = plan(l); this.bal = l.amt; this.acc = 0; this.cap = 0; this.pen = 0; this.at = l.date; this.paid = 0; this.simple = 0;
    this.int = this.plan.map(x => l.type === "flat" || l.type === "fee" ? x.int : 0); this.pri = this.plan.map(x => x.amt - x.int);
  }
  copy() { const c = Object.create(Book.prototype); Object.assign(c, this, { int: [...this.int], pri: [...this.pri] }); return c; }
  /** Adds the interest that has built up until a day. */
  to(day) {
    const { l } = this; if (day <= this.at) return this;
    const gap = (a, b) => span(l.date, b) - span(l.date, a);
    if (this.bal > 0 && l.type === "simple") { const all = interest(l.amt, l, span(l.date, day)) - interest(l.amt, l, span(l.date, this.at)); this.acc += all; }
    if (this.bal > 0 && l.type === "reducing") this.acc += interest(this.bal, l, gap(this.at, day));
    if (this.bal > 0 && l.type === "compound") {
      let k = Math.floor(span(l.date, this.at) / UNIT) + 1, from = this.at;
      for (let edge = addMonths(l.date, k); edge <= day; edge = addMonths(l.date, ++k)) { this.acc += interest(this.bal + this.cap, l, gap(from, edge)); this.cap += this.acc; this.acc = 0; from = edge; }
      this.acc += interest(this.bal + this.cap, l, gap(from, day));
    }
    this.at = day; return this;
  }
  get interest() { return this.acc + this.cap + this.int.reduce((t, x) => t + x, 0); }
  get owed() { return this.bal + this.interest + this.pen; }
  /** Penalties first, then interest, then the original amount. Returns how much went where. */
  pay(amt) {
    const got = { penalty: 0, interest: 0, principal: 0, over: 0 }, take = (max, k) => { const n = Math.min(amt, max); amt -= n; got[k] += n; return n; };
    this.pen -= take(this.pen, "penalty");
    if (this.l.type === "flat") for (let i = 0; i < this.int.length && amt; i++) { this.int[i] -= take(this.int[i], "interest"); const n = take(this.pri[i], "principal"); this.pri[i] -= n; this.bal -= n; }
    else { this.int[0] -= take(this.int[0], "interest"); this.acc -= take(this.acc, "interest"); this.cap -= take(this.cap, "interest"); this.bal -= take(this.bal, "principal"); }
    this.paid += got.interest + got.principal; got.over = amt; return got;
  }
  /** Lets go of penalties, then interest (the last instalments first). Never the original amount. */
  waive(amt) {
    const take = max => { const n = Math.min(amt, max); amt -= n; return n; };
    this.pen -= take(this.pen); this.acc -= take(this.acc); this.cap -= take(this.cap);
    for (let i = this.int.length - 1; i >= 0; i--) this.int[i] -= take(this.int[i]);
    return amt;
  }
  /** How much of instalment k (from 0) is still unpaid. */
  short(k) {
    if (this.l.type === "flat") return this.int[k] + this.pri[k];
    if (k === this.plan.length - 1) return this.owed - this.pen;
    let due = 0; for (let i = 0; i <= k; i++) due += this.plan[i].amt;
    return Math.max(0, Math.min(due - this.paid, this.plan[k].amt, this.owed - this.pen));
  }
}
/**
 * Everything about a loan on a day: what each repayment covered, what is owed now, and each instalment's state.
 * Repayments dated after that day aren't counted.
 */
export function loanView(l, today = isoDay()) {
  const b = new Book(l), pays = [], penalties = [], late = l.pen?.type && l.pen.type !== "none" ? l.pen : null, end = l.off && l.off.date <= today ? l.off.date : today;
  const list = (l.pays || []).filter(p => p.date <= today).sort((x, y) => x.date.localeCompare(y.date) || (x.at || 0) - (y.at || 0));
  // A penalty is charged once for each instalment that is still unpaid when the days of grace are over.
  const fines = late ? b.plan.map((x, k) => ({ k, date: addDays(x.due, (late.grace || 0) + 1) })) : []; let f = 0, over = 0;
  const fine = until => { for (; f < fines.length && fines[f].date <= until; f++) { const { k, date } = fines[f], left = b.copy().to(date).short(k); if (left > 0 && b.bal > 0) { const amt = late.type === "fixed" ? late.amt : share([left, late.rate], 10000); if (amt) { b.pen += amt; penalties.push({ date, n: k + 1, amt }); } } } };
  let given = 0;
  for (const p of list) { fine(p.date); b.to(p.date); if (p.waive) { over += b.waive(p.amt); given += p.amt; pays.push({ ...p, penalty: 0, interest: 0, principal: 0 }); } else { const g = b.pay(p.amt); over += g.over; pays.push({ ...p, ...g }); } }
  fine(end); b.to(end);
  const off = !!l.off && l.off.date <= today, gone = off ? b.bal : 0;
  const done = !off && b.owed === 0, sum = k => pays.reduce((t, p) => t + p[k], 0);
  // The instalments as they stand now. For a reducing balance the ones still to come are worked out again.
  let planned = 0; const ahead = b.copy(), schedule = b.plan.map((x, k) => {
    planned += x.amt;
    const left = off || done ? 0 : x.due <= end ? b.short(k) : (ahead.to(x.due), ahead.pen = 0, ahead.short(k));
    if (left) ahead.pay(left);
    const now = l.type === "reducing" && k === b.plan.length - 1 && left ? left : x.amt;
    return { n: x.n, due: x.due, amt: Math.max(now, left), left, status: !left ? "Paid" : x.due < end ? "Late" : "Due",
      extra: l.type === "reducing" && !left && x.due > end && b.paid < planned };       // repaid early, so this one is no longer needed
  }).filter(x => !x.extra);
  const next = schedule.find(x => x.left), toCome = off || done ? 0 : schedule.reduce((t, x) => t + x.left, 0) - b.bal;
  return {
    pays, penalties, schedule, over, given, next, late: schedule.filter(x => x.status === "Late"), repaid: sum("amt"), gone,
    owed: off ? { penalty: 0, interest: 0, principal: 0, total: 0 } : { penalty: b.pen, interest: b.interest, principal: b.bal, total: b.owed },
    toCome: Math.max(0, toCome), all: off ? 0 : b.bal + Math.max(0, toCome) + b.pen, open: !off && !done,
    status: off ? "Written off" : done ? "Repaid" : pays.some(p => !p.waive) ? "Part paid" : "Owed"
  };
}
/** Null when the loan can be saved, otherwise what is wrong. */
export function loanProblem(l, start = START, today = isoDay()) {
  if (!DIRS[l.dir]) return "Choose what this is.";
  if (["out", "in"].includes(l.dir) && !String(l.person || "").trim()) return "Enter the person's name.";
  if (!Number.isInteger(l.amt) || l.amt <= 0 || l.amt > 1e10) return "Enter an amount.";
  if (!isDay(l.date) || l.date > today) return "Choose the date, today or earlier.";
  if (l.date < start && !l.opening) return "This is dated before Finance starts. Tick “I already had this when Finance started”.";
  if (!POTS[l.pot] && !(l.book === "business" && ["out", "in"].includes(l.dir))) return "Choose a pot.";
  if (!INTEREST[l.type]) return "Choose the interest.";
  if (l.type === "fee" && !(Number.isInteger(l.fee) && l.fee > 0 && l.fee <= 1e10)) return "Enter the agreed fee.";
  if (!["none", "fee"].includes(l.type) && !(Number.isInteger(l.rate) && l.rate > 0 && l.rate <= 100000)) return "Enter the rate, for example 5 or 2.5.";
  if (INSTALMENTS.includes(l.type)) { if (!(Number.isInteger(l.term) && l.term >= 1 && l.term <= 120)) return "Enter the number of months, from 1 to 120."; }
  else if (!isDay(l.due) || l.due < l.date) return "Choose when it should be repaid.";
  else if (l.due > addMonths(l.date, 600)) return "Choose an earlier repayment date.";
  if (l.pen?.type === "fixed" && !(l.pen.amt > 0)) return "Enter the penalty amount.";
  if (l.pen?.type === "pct" && !(l.pen.rate > 0 && l.pen.rate <= 10000)) return "Enter the penalty, from 0.01% to 100%.";
  if (l.pen && !(Number.isInteger(l.pen.grace) && l.pen.grace >= 0 && l.pen.grace <= 90)) return "Enter the days of grace, from 0 to 90.";
  for (const p of l.pays || []) {
    if (!Number.isInteger(p.amt) || p.amt <= 0) return "Enter the amount repaid.";
    if (!isDay(p.date) || p.date < l.date || p.date < start || p.date > today) return "The repayment date must be after the loan started, and not in the future.";
    if (l.off && p.date > l.off.date) return "This loan was closed before that date.";
  }
  if (l.off && (!isDay(l.off.date) || l.off.date > today || l.off.date < l.date || l.off.date < start)) return "Choose a date, today or earlier.";
  const v = loanView(l, today);
  if (v.over) return "That is more than is owed on that date.";
  return null;
}

// ---------- equipment ----------
/** Straight-line: the same amount less every month, until the end of its useful life. */
export function assetValue(a, today = isoDay()) {
  if (a.sold && a.sold.date <= today) return 0;
  const life = a.years * 12, used = Math.min(life, Math.floor(span(a.date, today) / UNIT));
  return a.amt - share([a.amt, used], life);
}
export function assetProblem(a, start = START, today = isoDay()) {
  if (!String(a.name || "").trim()) return "Enter a name."; if (!Number.isInteger(a.amt) || a.amt <= 0 || a.amt > 1e10) return "Enter what it cost.";
  if (!isDay(a.date) || a.date > today) return "Choose the date you bought it, today or earlier.";
  if (a.date < start && !a.opening) return "This is dated before Finance starts. Tick “I already had this when Finance started”.";
  if (!(Number.isInteger(a.years) && a.years >= 1 && a.years <= 30)) return "Enter how many years it should last, from 1 to 30.";
  if (a.sold && (!isDay(a.sold.date) || a.sold.date > today || a.sold.date < a.date || a.sold.date < start || !Number.isInteger(a.sold.amt) || a.sold.amt < 0)) return "Check the date and amount of the sale.";
  return null;
}
export function investProblem(a, start = START, today = isoDay()) {
  if (!String(a.name || "").trim()) return "Enter a name."; if (!Number.isInteger(a.amt) || a.amt <= 0 || a.amt > 1e10) return "Enter an amount."; if (!POTS[a.pot]) return "Choose a pot.";
  if (!isDay(a.date) || a.date > today) return "Choose the date you invested, today or earlier.";
  if (a.date < start && !a.opening) return "This is dated before Finance starts. Tick “I already had this when Finance started”.";
  if (a.due && (!isDay(a.due) || a.due < a.date)) return "The maturity date must be after the start.";
  if (!Number.isInteger(a.expect) || a.expect < 0) return "Check the return you expect.";
  if (a.done && (!isDay(a.done.date) || a.done.date > today || a.done.date < a.date || a.done.date < start || !Number.isInteger(a.done.got) || a.done.got < 0)) return "Check the date and amount you received.";
  return null;
}
export const itemProblem = (i, start, today) => i.kind === "loan" ? loanProblem(i, start, today) : i.kind === "asset" ? assetProblem(i, start, today) : i.kind === "susu" ? susuProblem(i, start, today) : investProblem(i, start, today);
export const isOpen = (i, today) => i.kind === "loan" ? loanView(i, today).open : i.kind === "asset" ? !i.sold : i.kind === "susu" ? !i.end : !i.done;

// ---------- the entries an item makes ----------
const still = () => Object.fromEntries(POT_KEYS.map(k => [k, false]));
/** { suffix: entry } for one item. Saving compares this with what it made before and corrects the difference. */
export function entriesFor(i, start = START, today = isoDay()) {
  if (i.kind === "susu") return susuEntries(i);
  const out = {}, put = (k, e) => { if (e.amt > 0) out[k] = { note: "", ...e, item: i.id, name: String(i.person || i.name || "").slice(0, 80) }; };
  const move = (book, what, amt, date, more) => ({ book, type: "move", what, amt, date, ...more }), day = d => d < start ? start : d, old = i.opening ? { opening: true } : {};
  const gain = (source, amt, date, p) => ({ book: "personal", type: "income", source, amt, date, pct: { ...p.pct }, split: amt > 0 ? split(amt, p.pct) : null, moved: { ...still(), ...p.moved } });
  if (i.kind === "asset") {
    if (!i.opening) put("0", move("business", "asset", i.amt, i.date));
    if (i.sold) put("s", move("business", "assetsold", i.sold.amt, i.sold.date));
    return out;
  }
  if (i.kind === "invest") {
    put("0", move("personal", "invest", i.amt, day(i.date), { pot: i.pot, ...old }));
    if (i.done) { const { got, date } = i.done; put("p", move("personal", "matured", Math.min(got, i.amt), date, { pot: i.pot })); put("l", move("personal", "lost", Math.max(0, i.amt - got), date, { pot: i.pot })); put("i", gain("return", Math.max(0, got - i.amt), date, i.done)); }
    return out;
  }
  const v = loanView(i, today), biz = i.book === "business", d = i.dir;
  const own = biz ? {} : { pot: i.pot };
  const paidInterest = (book, amt, date, pot) => ({ book, type: "expense", cat: "interest", amt, date, ...(book === "business" ? { studio: "other" } : { pot, kind: "need" }) });
  const earnedInterest = (book, amt, p) => book === "business" ? { book, type: "income", source: "interest", studio: "other", amt, date: p.date } : gain("interest", amt, p.date, p);
  if (d === "out" || d === "in") {
    const book = biz ? "business" : "personal";
    put("0", move(book, d === "out" ? "lend" : "borrow", i.amt, day(i.date), { ...own, ...old }));
    for (const p of v.pays) {
      const pot = biz ? {} : { pot: p.pot || i.pot }, cost = p.interest + p.penalty;
      put(`${p.id}p`, move(book, d === "out" ? "back" : "payback", p.principal, p.date, pot));
      if (cost) put(`${p.id}i`, d === "out" ? earnedInterest(book, cost, p) : paidInterest(book, cost, p.date, pot.pot));
    }
    if (i.off) put("off", move(book, d === "out" ? "writeoff" : "forgiven", v.gone, i.off.date, own));
    return out;
  }
  // Between me and the business: one half in each book.
  const [mine, theirs, mineBack, theirsBack] = d === "biz" ? ["tobiz", "ownerin", "frombiz", "ownerback"] : ["advance", "advance", "repaybiz", "advback"];
  put("0", move("business", theirs, i.amt, day(i.date), old)); put("0m", move("personal", mine, i.amt, day(i.date), { pot: i.pot, ...old }));
  for (const p of v.pays) {
    const pot = p.pot || i.pot, cost = p.interest + p.penalty;
    put(`${p.id}p`, move("business", theirsBack, p.principal, p.date)); put(`${p.id}pm`, move("personal", mineBack, p.principal, p.date, { pot }));
    if (cost && d === "biz") { put(`${p.id}i`, paidInterest("business", cost, p.date)); put(`${p.id}im`, earnedInterest("personal", cost, p)); }
    if (cost && d === "adv") { put(`${p.id}i`, earnedInterest("business", cost, p)); put(`${p.id}im`, paidInterest("personal", cost, p.date, pot)); }
  }
  if (i.off && d === "biz") put("off", move("business", "tocapital", v.gone, i.off.date));
  return out;
}
