// Salary periods, bills, net worth, patterns and reminders. Plain sums over saved totals, no AI, and no
// entries are reread. Used by the admin and by the Hub's morning job. Tested in tests/finance-insights.test.mjs.
import { POT_KEYS, POTS, CATS, KINDS, START, money, isoDay, addDays, addMonths, longDay, shortDay, monthName, billsDue, times, COST_DAYS } from "./finance-core.js";
import { susuView } from "./finance-susu.js";
import { budgetWarnings } from "./finance-budget.js";
import { loanView, assetValue } from "./finance-items.js";

const at = (o, path) => path.split(".").reduce((x, k) => x?.[k], o) || 0;
const total = o => Object.values(o || {}).reduce((t, n) => t + n, 0);
export const month = (years, m) => years[m.slice(0, 4)]?.m?.[m.slice(5, 7)] || {};
export const nextMonth = (m, n = 1) => addMonths(`${m}-01`, n).slice(0, 7);
const dayIn = (m, d) => { const last = Number(addDays(`${nextMonth(m)}-01`, -1).slice(8)); return `${m}-${String(Math.min(d, last)).padStart(2, "0")}`; };

// ---------- salary ----------
/** `salary` = [{ from: "2027-01", amt, day }], oldest first. The one that applies to a month, or null. */
export const salaryFor = (salary, m) => [...(salary || [])].sort((a, b) => a.from.localeCompare(b.from)).filter(s => s.from <= m).at(-1) || null;
/** A change starts with the next month, so earlier months and the current one keep their amount. The first salary starts now. */
export function changeSalary(salary, { amt, day }, today = isoDay()) {
  const now = today.slice(0, 7), list = (salary || []).filter(s => s.from <= now), from = list.length ? nextMonth(now) : now;
  return [...list, { from, amt, day }];
}
/** Every month from the first salary until this one, newest first. */
export function salaryPeriods(salary, years, today = isoDay()) {
  const out = []; if (!salary?.length) return out;
  const first = [...salary].sort((a, b) => a.from.localeCompare(b.from))[0].from, now = today.slice(0, 7);
  for (let m = first; m <= now; m = nextMonth(m)) {
    const s = salaryFor(salary, m), rec = years[m.slice(0, 4)]?.s?.[m.slice(5)] || {}, live = o => Object.entries(o || {}).filter(([, n]) => n).sort();
    const paid = total(rec.sal), due = dayIn(m, s.day);
    out.unshift({ month: m, amt: s.amt, due, paid, left: Math.max(0, s.amt - paid), dates: live(rec.sal), pots: rec.salpot || {}, extra: total(rec.ext), extraDates: live(rec.ext), extraPots: rec.extpot || {},
      status: paid >= s.amt ? "Paid" : paid > 0 ? "Partly paid" : today > due ? "Overdue" : today === due ? "Due" : "Coming up" });
  }
  return out;
}
/** What business bills come to in an average week, and how long a balance would cover them. */
export const weeklyCosts = costs => (costs || []).filter(c => (c.book || "business") === "business").reduce((t, c) => t + (c.repeat === "weekly" ? c.amt * 52 : c.repeat === "monthly" ? c.amt * 12 : c.repeat === "yearly" ? c.amt : 0), 0) / 52;
export function payCheck({ balance, amt, costs, today = isoDay() }) {
  const left = balance - amt, week = weeklyCosts(costs), due = billsDue(costs, addDays(today, COST_DAYS)).amt;
  return { left, due, weeks: week ? Math.max(0, Math.floor(left / week)) : null, short: Math.max(0, due - left) };
}

// ---------- bills ----------
export const billBook = c => c.book || "business";
/** How much to put aside each month for yearly bills, and how much should be there by now. */
export function setAside(costs, book, today = isoDay()) {
  const list = (costs || []).filter(c => c.repeat === "yearly" && billBook(c) === book), out = { monthly: 0, byNow: 0, list: [] }; let year = 0;
  for (const c of list) { year += c.amt; let months = 0; while (months < 12 && addMonths(today, months) < c.due) months++; const byNow = Math.round(c.amt * (12 - months) / 12); out.byNow += byNow; out.list.push({ ...c, byNow }); }
  out.monthly = Math.ceil(year / 12); return out;
}
const monthEnd = d => addDays(`${nextMonth(d.slice(0, 7))}-01`, -1);
/** Personal bills to be paid from Living before the month ends. */
export const livingBills = (costs, today) => (costs || []).filter(c => c.book === "personal" && (c.pot || "living") === "living" && c.due.slice(0, 7) <= today.slice(0, 7)).reduce((t, c) => t + c.amt * times(c, monthEnd(today)), 0);

// ---------- net worth ----------
export function netWorth({ state, items = [], today = isoDay() }) {
  const d = k => at(state, `debt.${k}`), rows = {
    business: at(state, "bal.business"), prepaid: total(state.pre), equipment: items.filter(i => i.kind === "asset").reduce((t, a) => t + assetValue(a, today), 0),
    pots: POT_KEYS.reduce((t, k) => t + at(state, `bal.${k}`), 0), investments: state.inv || 0, owed: d("pout") + d("bout"), debts: -(d("pin") + d("bin") + d("susul")), ...(d("susu") ? { susu: d("susu") } : {})
  };
  return { ...rows, total: total(rows) };
}
export const NET = { business: "Business cash", prepaid: "Prepaid wallets", equipment: "Equipment", pots: "Personal pots", investments: "Investments", owed: "Owed to me", debts: "My debts", susu: "Susu" };
/** The saved figure for each of the last months, with the live one for this month. */
export function trend(years, now, today, n = 6) {
  const out = []; for (let k = n - 1; k >= 0; k--) { const m = nextMonth(today.slice(0, 7), -k), v = k ? month(years, m).nw : now; if (Number.isInteger(v)) out.push({ month: m, value: v }); } return out;
}

// ---------- spending patterns ----------
const day = (years, d, path) => at(month(years, d), `p.${path}`.replace("DD", d.slice(8)));
const spentOn = (years, d) => Object.keys(KINDS).reduce((t, k) => t + day(years, d, `day.DD.${k}`), 0);
export const monday = d => addDays(d, -((new Date(d).getUTCDay() + 6) % 7));
const middle = l => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
/** One Monday-to-Sunday week. "Usual" is the average of up to 8 weeks before it, and needs at least 3 of them. */
export function week(years, from, start = START) {
  const sum = f => { const t = { total: 0, kinds: { need: 0, want: 0, gave: 0 }, cats: {} }; for (let i = 0; i < 7; i++) { const d = addDays(f, i); t.total += spentOn(years, d); for (const k in t.kinds) t.kinds[k] += day(years, d, `day.DD.${k}`); for (const c in CATS.personal) { const n = day(years, d, `dc.DD.${c}`); if (n) t.cats[c] = (t.cats[c] || 0) + n; } } return t; };
  const me = sum(from), before = []; for (let k = 1; k <= 8; k++) { const f = addDays(from, -7 * k); if (f < start) break; before.push(sum(f)); }
  const usual = before.length >= 3 ? Math.round(before.reduce((t, w) => t + w.total, 0) / before.length) : null;
  const up = usual === null ? [] : Object.keys(me.cats).map(c => ({ cat: c, by: me.cats[c] - Math.round(before.reduce((t, w) => t + (w.cats[c] || 0), 0) / before.length) })).filter(x => x.by > 0).sort((a, b) => b.by - a.by).slice(0, 3);
  return { from, to: addDays(from, 6), ...me, usual, change: usual === null ? null : me.total - usual, up };
}
/** When Living runs out at the pace of the last 28 days. Null without a week of entries, or when it lasts longer than 90 days. */
export function forecast(years, state, today = isoDay(), start = START) {
  const left = at(state, "bal.living"); let days = 0, spent = 0;
  for (let d = today; days < 28 && d >= start; d = addDays(d, -1)) { days++; spent += day(years, d, "dl.DD"); }
  if (days < 7 || !spent) return null; if (left <= 0) return { out: today, left };
  const n = Math.floor(left * days / spent); return n > 90 ? { long: true, left } : { out: addDays(today, n), left, perDay: Math.round(spent / days) };
}
export const WEEKDAYS = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
export function patterns(years, today = isoDay(), start = START) {
  // Biggest days of the week, over the last 8 full weeks.
  const by = Array(7).fill(0); let weeks = 0; const last = monday(today);
  for (let k = 1; k <= 8; k++) { const f = addDays(last, -7 * k); if (f < start) break; weeks++; for (let i = 0; i < 7; i++) by[i] += spentOn(years, addDays(f, i)); }
  const order = by.map((n, i) => ({ day: WEEKDAYS[i], each: weeks ? Math.round(n / weeks) : 0 })).filter(x => x.each).sort((a, b) => b.each - a.each);
  // Higher three months in a row, comparing the last four full months.
  const m = today.slice(0, 7), full = [4, 3, 2, 1].map(k => nextMonth(m, -k)), ready = `${full[0]}-01` >= start;
  const rising = ready ? Object.keys(CATS.personal).map(c => ({ cat: c, list: full.map(x => at(month(years, x), `p.cat.${c}`)) })).filter(x => x.list[0] > 0 && x.list.every((n, i) => !i || n > x.list[i - 1])) : [];
  // A day's spending in one category that is at least 3 times what is usual for it.
  const seen = {}; for (let i = 0; i < 90; i++) { const d = addDays(today, -i); if (d < start) break; for (const c in CATS.personal) { const n = day(years, d, `dc.DD.${c}`); if (n) (seen[c] ||= []).push([d, n]); } }
  const large = Object.entries(seen).flatMap(([c, l]) => { if (l.length < 4) return []; const usual = middle(l.map(x => x[1])); return l.filter(([d, n]) => n >= 3 * usual && n >= 2000 && d > addDays(today, -31)).map(([d, n]) => ({ cat: c, date: d, amt: n, usual })); }).sort((a, b) => b.amt - a.amt).slice(0, 3);
  return { weeks, days: order.slice(0, 2), ready, rising, large };
}

// ---------- goals, tithe and giving ----------
export const tithe = (state, years, today) => { const y = Object.values(years[today.slice(0, 4)]?.m || {}), s = p => y.reduce((t, m) => t + at(m, p), 0); return { due: s("p.pot.tithe.in"), given: s("p.pot.tithe.out"), short: Math.max(0, at(state, "tithe.due") - at(state, "tithe.paid")) }; };
export const giving = (years, today) => at(month(years, today), "p.cat.family");
export const lentIn = (years, today) => at(month(years, today), "p.lent") + at(month(years, today), "b.lent");
/** Null when it stays within the limit, otherwise by how much it would go over. */
export const overLimit = (limit, already, amt) => limit > 0 && already + amt > limit ? already + amt - limit : null;
export function goalView(g, today = isoDay()) {
  const left = Math.max(0, g.target - g.saved); let months = 0; if (g.by) while (months < 600 && addMonths(today, months) < g.by) months++;
  return { left, share: g.target ? Math.min(100, Math.floor(g.saved / g.target * 100)) : 0, monthly: left && g.by ? Math.ceil(left / Math.max(1, months)) : 0, late: !!g.by && g.by < today && left > 0 };
}
/** An average month of personal spending, from up to 3 full months. */
export function averageMonth(years, today, start = START) { const l = []; for (let k = 1; k <= 3; k++) { const m = nextMonth(today.slice(0, 7), -k); if (`${m}-01` < start) break; l.push(at(month(years, m), "p.out")); } return l.length ? Math.round(total(l) / l.length) : 0; }
/** How many times I borrowed from the business in the last 3 months. */
export function advances(years, today) { let n = 0; for (let d = addMonths(today, -3); d <= today; d = addDays(d, 1)) n += at(month(years, d), `b.adv.${d.slice(8)}`); return n; }

// ---------- reminders, to me only ----------
const inDays = (d, today) => { const n = Math.round((Date.parse(d) - Date.parse(today)) / 864e5); return n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`; };
/** Everything the bell should show today. Bill reminders start 7 days before, and become urgent the day before. Weekly ones start the day before. */
export function reminders({ state, years, items = [], today = isoDay(), start = START }) {
  const out = [], add = (id, level, title, detail, href, date) => out.push({ id: `fx-${id}`, level, title, detail, href, date }); if (today < start) return out;
  for (const p of salaryPeriods(state.salary, years, today)) if (["Due", "Overdue", "Partly paid"].includes(p.status) && p.due <= today) add(`pay-${p.month}`, "warning", `${p.status === "Partly paid" ? "Finish paying" : "Pay"} your ${monthName(p.month, { month: "long" })} salary`, `${money(p.left)} · payday ${p.due === today ? "is today" : `was ${shortDay(p.due)}`}`, "#/hq/pay", p.due);
  for (const c of state.costs || []) { const n = Math.round((Date.parse(c.due) - Date.parse(today)) / 864e5); if (n <= (c.repeat === "weekly" ? 1 : 7)) add(`bill-${c.id}-${c.due}-${n <= 1 ? 1 : 7}`, n < 0 ? "danger" : n <= 1 ? "warning" : "info", `${c.name} is ${n < 0 ? "overdue" : `due ${inDays(c.due, today)}`}`, `${money(c.amt)} · ${billBook(c) === "personal" ? "Personal" : "Business"} · ${n < 0 ? inDays(c.due, today) : shortDay(c.due)}`, "#/hq/bills", c.due); }
  for (const i of items) {
    if (i.kind === "loan") {
      const v = loanView(i, today); if (!v.open || !v.next || v.next.due > today) continue; const n = v.late.length, who = i.person || "";
      const title = i.dir === "out" ? `${who} should repay you` : i.dir === "in" ? `Repay ${who}` : i.dir === "biz" ? "The business should repay you" : "Repay the business";
      add(`loan-${i.id}-${v.next.due}`, v.next.due < today ? "danger" : "warning", `${title} ${v.next.due < today ? `(${inDays(v.next.due, today)})` : "today"}`, `${money(v.schedule.filter(x => x.left && x.due <= today).reduce((t, x) => t + x.left, 0) + v.owed.penalty)}${n > 1 ? ` · ${n} instalments late` : ""}`, `#/${["out", "in"].includes(i.dir) ? "loans" : "owner"}/${i.id}`, v.next.due);
    }
    if (i.kind === "invest" && i.due && !i.done && i.due <= addDays(today, 7)) add(`inv-${i.id}-${i.due <= today ? "now" : "soon"}`, i.due <= today ? "warning" : "info", i.due < today ? `${i.name} has matured` : `${i.name} matures ${inDays(i.due, today)}`, `${money(i.amt)}${i.expect ? ` · you expect ${money(i.amt + i.expect)}` : ""} · ${shortDay(i.due)}`, "#/hq/assets", i.due);
  }
  for (const b of budgetWarnings(state, years, today.slice(0, 7))) add(b.id, b.level, b.title, b.detail, "#/hq/budgets", today);
  // Susu: a weekly contribution the day before, all daily ones together on the day, and my turn the day before. Never an amount.
  const groups = items.filter(i => i.kind === "susu" && !i.end).map(i => ({ i, v: susuView(i, today) })), daily = groups.filter(({ i, v }) => i.every === "day" && (v.owed.length || v.next?.date === today));
  const overdue = n => n > 1 ? `${n} susu contributions overdue` : "Susu contribution overdue";
  for (const { i, v } of groups.filter(g => g.i.every === "week")) {
    const late = v.owed.length, d = late ? v.owed[0].date : v.next?.date; if (!d || d > addDays(today, 1)) continue;
    add(`susu-${i.id}-${d}-${late ? "late" : d === today ? 0 : 1}`, late ? "danger" : "warning", `${late ? overdue(late) : `Susu contribution due ${inDays(d, today)}`}: ${i.name}`, `${late > 1 ? "Since " : ""}${shortDay(d)}`, `#/hq/susu/${i.id}`, d);
  }
  if (daily.length) { const late = daily.reduce((t, { v }) => t + v.owed.length, 0), due = daily.filter(({ v }) => v.next?.date === today), names = l => l.map(({ i }) => i.name).join(", ");
    add(`susud-${today}`, late ? "danger" : "warning", due.length ? `Susu contribution${due.length > 1 ? "s" : ""} due today: ${names(due)}` : `${overdue(late)}: ${names(daily)}`, due.length && late ? `${late} earlier day${late > 1 ? "s" : ""} not marked yet` : shortDay(today), daily.length > 1 ? "#/hq/susu" : `#/hq/susu/${daily[0].i.id}`, today); }
  for (const { i } of groups) if (!i.got?.length && i.turn && i.turn <= addDays(today, 1)) add(`susut-${i.id}-${i.turn}-${i.turn > today ? 1 : 0}`, "info", `Susu payout ${i.turn < today ? "was due" : `due ${inDays(i.turn, today)}`}: ${i.name}`, shortDay(i.turn), `#/hq/susu/${i.id}`, i.turn);
  const mon = monday(today), w = week(years, addDays(mon, -7), start);
  if (addDays(mon, -7) >= start && today <= addDays(mon, 1) && w.total) add(`week-${mon}`, "info", `Last week you spent ${money(w.total)}`, w.change === null ? `${shortDay(w.from)} to ${shortDay(w.to)}` : w.change ? `${money(Math.abs(w.change))} ${w.change > 0 ? "more" : "less"} than your usual week` : "The same as your usual week", "#/hq/insights", mon);
  return out;
}

// ---------- emails to me ----------
const cat = c => CATS.personal[c]?.[0] || c;
export function weeklyMail(years, today, start = START) {
  const w = week(years, addDays(monday(today), -7), start);
  return { subject: `Your week: ${money(w.total)} spent`, text: `${longDay(w.from)} to ${longDay(w.to)}.`, rows: [["Spent", money(w.total)], ["Your usual week", w.usual === null ? "Not enough weeks yet" : money(w.usual)], ...(w.change ? [["Compared with usual", `${w.change > 0 ? "+ " : "− "}${money(Math.abs(w.change))}`]] : []), ...w.up.map(x => [`${cat(x.cat)} went up`, `+ ${money(x.by)}`]), ...Object.keys(KINDS).map(k => [KINDS[k], money(w.kinds[k])])] };
}
export function monthlyMail({ state, years, items, today }) {
  const m = nextMonth(today.slice(0, 7), -1), r = month(years, m), g = p => at(r, p), pay = salaryPeriods(state.salary, years, today).find(p => p.month === m), t = tithe(state, years, today), open = items.filter(i => i.kind === "loan" && ["out", "in"].includes(i.dir));
  const bills = (state.costs || []).filter(c => c.due.slice(0, 7) <= today.slice(0, 7)).sort((a, b) => a.due.localeCompare(b.due)), goals = Object.values(state.goals || {}).filter(x => !x.done);
  return { subject: `Your money in ${monthName(m)}`, text: `Business and personal are kept separate.`, rows: [
    ["BUSINESS", ""], ["Income", money(g("b.in"))], ["Expenses", money(g("b.out"))], ["Profit", money(g("b.in") - g("b.out"))], ...(g("b.inv") ? [["Invested in equipment and platforms", money(g("b.inv"))]] : []), ["Business balance now", money(at(state, "bal.business"))],
    ["PERSONAL", ""], ["Salary paid", pay ? `${money(pay.paid)} of ${money(pay.amt)}` : "No salary set"], ...(pay?.extra ? [["Extra pay", money(pay.extra)]] : []), ["Spent", money(g("p.out"))], ...POT_KEYS.map(k => [`${POTS[k].label} left now`, money(at(state, `bal.${k}`))]), ["Tithe still to give", money(t.short)],
    ...goals.map(x => [`Goal: ${x.name}`, `${money(x.saved)} of ${money(x.target)}`]),
    ["LENDING", ""], ["Owed to you", money(at(state, "debt.pout") + at(state, "debt.bout"))], ["You owe", money(at(state, "debt.pin") + at(state, "debt.bin"))], ["Open loans", String(open.length)],
    ["BILLS DUE THIS MONTH", ""], ...(bills.length ? bills.map(c => { const n = times(c, monthEnd(today)); return [`${c.name}, ${shortDay(c.due)}${n > 1 ? ` (${n} times)` : ""}`, money(c.amt * n)]; }) : [["None", ""]])] };
}
