// Monthly and yearly Finance reports and their CSV files, from the saved monthly totals. Business and personal are
// always separate reports. No browser or database here. Tested in tests/finance-stage3.test.mjs.
import { POT_KEYS, POTS, CATS, KINDS, SOURCES, STUDIO, START, MOVES, effects, titleOf, signed, isoDay, plain, monthName } from "./finance-core.js";
import { limitOn, budgetState } from "./finance-budget.js";

const at = (o, path) => path.split(".").reduce((x, k) => x?.[k], o) || 0;
const monthOf = (years, m) => years?.[m.slice(0, 4)]?.m?.[m.slice(5)] || {};
const prevOf = m => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
/** Every month that can be reported, newest first, and every year. */
export function periods(start = START, today = isoDay()) {
  const months = []; for (let m = today.slice(0, 7); m >= start.slice(0, 7); m = prevOf(m)) months.push(m);
  return { months, years: [...new Set(months.map(m => m.slice(0, 4)))] };
}
/** `period` = "2027-01" or "2027". `now` is this period; for a month, `was` is the month before (null when Finance hadn't started). */
export function report({ state = {}, years = {}, book, period, start = START, today = isoDay() }) {
  const yearly = period.length === 4, all = periods(start, today).months, list = yearly ? all.filter(m => m.startsWith(period)).reverse() : [period], before = yearly ? "" : prevOf(period), has = !!before && before >= start.slice(0, 7), b = book === "business" ? "b" : "p";
  const sum = (ms, path) => ms.reduce((t, m) => t + at(monthOf(years, m), `${b}.${path}`), 0), pair = path => ({ now: sum(list, path), was: has ? sum([before], path) : null });
  const rows = (map, path) => Object.entries(map).map(([key, l]) => ({ key, label: Array.isArray(l) ? l[0] : l, ...pair(`${path}.${key}`) })).filter(r => r.now || r.was).sort((x, y) => y.now - x.now);
  const income = pair("in"), spent = pair("out"), diff = (x, y) => ({ now: x.now - y.now, was: has ? x.was - y.was : null });
  // A year's budget adds up only the months that had a limit, and what was spent in those same months.
  const budget = Object.keys(CATS[book]).map(cat => { const on = list.filter(m => limitOn(state, book, cat, m)); return { cat, label: CATS[book][cat][0], ...budgetState(on.reduce((t, m) => t + limitOn(state, book, cat, m), 0), sum(on, `cat.${cat}`)) }; }).filter(r => r.limit);
  return {
    book, period, yearly, before: has ? before : "", running: all[0]?.startsWith(period) || false, title: `${book === "business" ? "Business" : "Personal"} report, ${yearly ? period : monthName(period)}`,
    in: income, out: spent, profit: diff(income, spent), pay: pair("pay"), invested: pair("inv"), income: rows(SOURCES[book], "src"), spending: rows(CATS[book], "cat"), budget,
    studios: book === "business" ? Object.keys(STUDIO).map(key => ({ label: STUDIO[key], in: sum(list, `st.${key}.in`), out: sum(list, `st.${key}.out`) })).filter(s => s.in || s.out) : [],
    kinds: book === "personal" ? Object.keys(KINDS).map(key => ({ label: KINDS[key], ...pair(`kind.${key}`) })) : [],
    pots: book === "personal" ? POT_KEYS.map(key => ({ label: POTS[key].label, in: sum(list, `pot.${key}.in`), out: sum(list, `pot.${key}.out`) })) : [],
    months: yearly ? list.map(m => ({ month: m, in: sum([m], "in"), out: sum([m], "out"), pay: sum([m], "pay") })) : []
  };
}

// ---------- CSV ----------
const cell = v => { const s = String(v ?? ""), safe = !/^-?\d+(\.\d+)?$/.test(s) && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };   // never a formula in Excel
/** The mark at the start makes Excel read names with accents correctly. */
export const toCsv = rows => `\ufeff${rows.map(r => r.map(cell).join(",")).join("\r\n")}\r\n`;
const cedi = n => n === null || n === undefined ? "" : plain(n);
export function summaryRows(r) {
  const biz = r.book === "business", two = x => r.yearly ? [cedi(x.now)] : [cedi(x.now), cedi(x.was)], out = [["Section", "Item", r.yearly ? `${r.period} (GHS)` : `${monthName(r.period)} (GHS)`, ...(r.yearly ? [] : [r.before ? `${monthName(r.before)} (GHS)` : "Month before (GHS)"])]];
  const add = (s, l, x) => out.push([s, l, ...two(x)]);
  add("Summary", biz ? "Income" : "Received", r.in); add("Summary", biz ? "Expenses" : "Spent", r.out); add("Summary", biz ? "Profit" : "Received less spent", r.profit);
  if (biz) { add("Summary", "Paid to you (not an expense)", r.pay); if (r.invested.now || r.invested.was) add("Summary", "Invested in equipment and platforms (not an expense)", r.invested); }
  r.income.forEach(x => add(biz ? "Income by source" : "Received by source", x.label, x)); r.spending.forEach(x => add(biz ? "Expenses by category" : "Spending by category", x.label, x)); r.kinds.forEach(x => add("Need, want and gave", x.label, x));
  const block = (head, rows) => rows.length && out.push([], head, ...rows);
  block(["Studio", "Income", "Expenses", "Profit"], r.studios.map(s => [s.label, cedi(s.in), cedi(s.out), cedi(s.in - s.out)]));
  block(["Pot", "Put in", "Spent"], r.pots.map(s => [s.label, cedi(s.in), cedi(s.out)]));
  block(["Budget", "Limit", "Spent", "Left", "Used (%)"], r.budget.map(s => [s.label, cedi(s.limit), cedi(s.spent), cedi(s.left), s.share]));
  block(biz ? ["Month", "Income", "Expenses", "Profit", "Paid to you"] : ["Month", "Received", "Spent"], r.months.map(m => [monthName(m.month), cedi(m.in), cedi(m.out), ...(biz ? [cedi(m.in - m.out), cedi(m.pay)] : [])]));
  return out;
}
const KIND = { income: "Income", expense: "Expense", pay: "Paid to you", opening: "Opening amount", move: "Moved, not spent" };
/**
 * One line per entry, oldest first. "In" and "Out" are exactly what the entry adds to the report's totals, so the
 * columns add up to it. Money that only moved has its own column.
 */
export function entryRows(list, book, refs = new Map()) {
  const head = ["Date", "Type", "What", "Category or source", ...(book === "business" ? ["Studio"] : ["Pot", "Need, want or gave"]), "In (GHS)", "Out (GHS)", "Moved (GHS)", "Person or client", "Loan reference", "Note"];
  return [head, ...list.filter(e => e.book === book && !e.deleted).sort((a, b) => a.sort.localeCompare(b.sort)).map(e => {
    const fx = effects(e), m = `y.${e.date.slice(0, 4)}.m.${e.date.slice(5, 7)}.${book === "business" ? "b" : "p"}`, i = fx[`${m}.in`] || 0, o = fx[`${m}.out`] || 0, counted = i || o;
    return [e.date, e.type === "move" && counted ? (i ? "Income" : "Expense") : KIND[e.type], titleOf(e), e.type === "expense" ? CATS[book][e.cat]?.[0] || e.cat : e.type === "income" ? SOURCES[book][e.source] || e.source : e.type === "move" ? MOVES[book][e.what][0] : "",
      ...(book === "business" ? [e.studio && e.studio !== "other" ? STUDIO[e.studio] : ""] : [e.pot ? POTS[e.pot].label : e.split ? "Split between pots" : "", e.kind ? KINDS[e.kind] : ""]), i ? cedi(i) : "", o ? cedi(o) : "", counted ? "" : cedi(signed(e)), e.client || e.name || "", refs.get(e.item) || "", e.note || ""];
  })];
}
