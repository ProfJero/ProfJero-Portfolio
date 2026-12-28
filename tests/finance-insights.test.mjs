// Salary, bills, prepaid stock, platforms, net worth, patterns, goals and reminders.   npm run test:finance
import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../sites/portfolio/public/admin/js/finance-core.js";
import * as I from "../sites/portfolio/public/admin/js/finance-insights.js";

const D = F.DEFAULT_PCT, own = o => ({ book: "personal", type: "expense", amt: 1000, date: "2027-01-10", cat: "food", pot: "living", kind: "need", note: "", ...o });
const biz = o => ({ book: "business", type: "expense", amt: 1000, date: "2027-01-10", cat: "sms", studio: "digital", note: "", ...o });
const move = (what, o) => ({ type: "move", what, amt: 1000, date: "2027-01-10", note: "", ...o });
/** The saved state and years after these entries, exactly as the database would hold them. */
function saved(list, more = {}) { for (const e of list) assert.equal(F.problem(e, F.START, "2030-01-01"), null, JSON.stringify(e)); const { state, years } = F.perDocument(F.delta(list.map(after => ({ after })))); return { state: { ...F.nest(state), ...more }, years: Object.fromEntries(Object.entries(years).map(([y, v]) => [y, F.nest(v)])) }; }
const salary = (date, amt, period, extra) => [{ book: "business", type: "pay", amt, date, note: "", pair: "x", period, ...(extra ? { extra } : {}) }, { book: "personal", type: "income", source: "business", amt, date, note: "", pct: D, split: F.split(amt, D), pair: "y", period, ...(extra ? { extra } : {}) }];

test("salary periods: paid, partly paid, due, overdue, and extras kept apart", () => {
  const s = [{ from: "2027-01", amt: 150000, day: 1 }, { from: "2027-04", amt: 180000, day: 31 }];
  const { years } = saved([...salary("2027-01-01", 150000, "2027-01"), ...salary("2027-02-03", 100000, "2027-02"), ...salary("2027-02-12", 40000, "2027-02", true), ...salary("2027-03-02", 50000, "2027-02")]);
  const p = m => I.salaryPeriods(s, years, "2027-04-29").find(x => x.month === m);
  assert.equal(p("2027-01").status, "Paid"); assert.equal(p("2027-02").status, "Paid"); assert.equal(p("2027-02").paid, 150000); assert.equal(p("2027-02").extra, 40000); assert.deepEqual(p("2027-02").dates, [["2027-02-03", 100000], ["2027-03-02", 50000]]); assert.equal(p("2027-02").pots.living, 67500); assert.equal(p("2027-02").extraPots.tithe, 4000);
  assert.equal(p("2027-03").status, "Overdue"); assert.equal(p("2027-03").amt, 150000); assert.equal(p("2027-04").status, "Coming up"); assert.equal(p("2027-04").due, "2027-04-30"); assert.equal(I.salaryPeriods(s, years, "2027-04-30")[0].status, "Due");
  const half = saved(salary("2027-01-02", 100000, "2027-01")); const x = I.salaryPeriods(s, half.years, "2027-01-05")[0]; assert.equal(x.status, "Partly paid"); assert.equal(x.left, 50000);
});
test("a salary change starts next month and never touches earlier months", () => {
  const a = I.changeSalary([], { amt: 150000, day: 1 }, "2027-05-10"); assert.deepEqual(a, [{ from: "2027-05", amt: 150000, day: 1 }]);
  const b = I.changeSalary(a, { amt: 200000, day: 5 }, "2027-05-20"); assert.equal(I.salaryFor(b, "2027-05").amt, 150000); assert.equal(I.salaryFor(b, "2027-06").amt, 200000);
  const c = I.changeSalary(b, { amt: 170000, day: 5 }, "2027-05-21"); assert.equal(c.length, 2); assert.equal(I.salaryFor(c, "2027-06").amt, 170000); assert.equal(I.salaryFor(a, "2027-04"), null);
});
test("check before paying: what is left, and how many weeks of bills it covers", () => {
  const costs = [{ amt: 62000, repeat: "monthly", due: "2027-06-01" }, { amt: 25000, repeat: "yearly", due: "2027-11-01" }, { amt: 99999, repeat: "monthly", due: "2027-06-01", book: "personal" }];
  const c = I.payCheck({ balance: 624000, amt: 50000, costs, today: "2027-05-14" }); assert.equal(c.left, 574000); assert.equal(c.weeks, 38); assert.equal(c.due, 62000); assert.equal(c.short, 0);
  assert.equal(I.payCheck({ balance: 100000, amt: 50000, costs, today: "2027-05-14" }).short, 12000); assert.equal(I.payCheck({ balance: 5, amt: 5, costs: [], today: "2027-05-14" }).weeks, null);
});
test("a top-up is not an expense; using it is", () => {
  const top = move("topup", { book: "business", acct: "ordermart", amt: 50000 }), use = biz({ acct: "ordermart", cat: "data", plat: "connect", amt: 12000 }), { state, years } = saved([top, use, move("topup", { book: "business", acct: "arkesel", amt: 3000, opening: true })]);
  assert.equal(state.bal.business, -50000); assert.equal(state.pre.ordermart, 38000); assert.equal(state.pre.arkesel, 3000); assert.equal(years[2027].m["01"].b.out, 12000); assert.equal(years[2027].m["01"].b.used, 12000); assert.equal(state.plat.connect.out, 12000);
});
test("ProfJero Connect's month in one entry: sales, with its Paystack fees as an expense", () => {
  const e = biz({ type: "income", source: "connect", cat: undefined, amt: 231000, fee: 4504, month: "2027-01", date: "2027-01-31" }), { state, years } = saved([e]), m = years[2027].m["01"].b;
  assert.equal(state.bal.business, 226496); assert.equal(m.in, 231000); assert.equal(m.out, 4504); assert.equal(m.cat.fees, 4504); assert.deepEqual(m.st.digital, { in: 231000, out: 4504 }); assert.deepEqual(state.plat.connect, { in: 231000, out: 4504 });
  assert.equal(F.titleOf(e), "ProfJero Connect sales, January 2027"); assert.match(F.problem({ ...e, fee: 231001 }, F.START, "2030-01-01"), /fees/); assert.deepEqual(F.delta([{ before: e, after: { ...e, deleted: true } }])["bal.business"], -226496);
});
test("platforms: invested, earned and running costs, outside monthly expenses", () => {
  const { state, years } = saved([move("platform", { book: "business", plat: "edupro", amt: 145000 }), biz({ type: "income", source: "edupro", cat: undefined, amt: 62000 }), biz({ type: "income", source: "other", cat: undefined, plat: "bridge", amt: 100 })]);
  assert.deepEqual(state.plat.edupro, { inv: 145000, in: 62000 }); assert.equal(state.plat.bridge.in, 100); assert.equal(years[2027].m["01"].b.out, undefined); assert.equal(years[2027].m["01"].b.inv, 145000);
});
test("net worth adds up, and money between me and the business cancels out", () => {
  const list = [{ book: "business", type: "opening", amt: 700000, date: "2027-01-01" }, { book: "personal", type: "opening", pot: "savings", amt: 300000, date: "2027-01-01" }, move("topup", { book: "business", acct: "idata", amt: 40000 }), move("lend", { book: "personal", pot: "savings", amt: 50000 }), move("borrow", { book: "personal", pot: "living", amt: 15000 }), move("invest", { book: "personal", pot: "savings", amt: 100000 }), move("ownerin", { book: "business", amt: 20000 }), move("tobiz", { book: "personal", pot: "savings", amt: 20000 }), move("asset", { book: "business", amt: 480000 })];
  const { state } = saved(list), n = I.netWorth({ state, items: [{ kind: "asset", amt: 480000, date: "2027-01-10", years: 4 }], today: "2027-01-20" });
  assert.equal(n.total, 1000000); assert.equal(n.debts, -15000); assert.equal(n.owed, 50000); assert.equal(n.equipment, 480000); assert.equal(n.prepaid, 40000); assert.equal(state.debt.biz, 20000);
  assert.deepEqual(I.trend({ 2027: { m: { "01": { nw: 5 }, "02": {} } } }, 9, "2027-03-02").map(x => x.value), [5, 9]);
});
test("bills: yearly ones are put aside monthly, and Living knows what is still due", () => {
  const costs = [{ amt: 18000, repeat: "yearly", due: "2027-09-03" }, { amt: 7000, repeat: "yearly", due: "2027-11-12" }, { amt: 12000, repeat: "monthly", due: "2027-05-20", book: "personal", pot: "living" }, { amt: 40000, repeat: "monthly", due: "2027-06-01", book: "personal", pot: "living" }];
  const s = I.setAside(costs, "business", "2027-05-14"); assert.equal(s.monthly, 2084); assert.equal(s.byNow, 18000 * 8 / 12 + 7000 * 6 / 12); assert.equal(I.setAside(costs, "personal", "2027-05-14").monthly, 0); assert.equal(I.livingBills(costs, "2027-05-14"), 12000);
});
test("weekly summary, against the usual week", () => {
  const list = []; for (let k = 0; k < 5; k++) for (let i = 0; i < 7; i++) list.push(own({ date: F.addDays("2027-01-04", k * 7 + i), amt: i === 4 ? 5000 : 1000, cat: i === 4 ? "transport" : "food" }));
  list.push(own({ date: "2027-02-05", amt: 3000, cat: "transport", kind: "want" })); const { years } = saved(list), w = I.week(years, "2027-02-01");
  assert.equal(w.total, 14000); assert.equal(w.usual, 11000); assert.equal(w.change, 3000); assert.deepEqual(w.up, [{ cat: "transport", by: 3000 }]); assert.deepEqual(w.kinds, { need: 11000, want: 3000, gave: 0 }); assert.equal(I.week(years, "2027-01-11").usual, null);
  const p = I.patterns(years, "2027-02-08"); assert.equal(p.days[0].day, "Fridays"); assert.equal(p.ready, false);
  const mail = I.weeklyMail(years, "2027-02-08"); assert.match(mail.subject, /140\.00/); assert.ok(mail.rows.some(r => r[0] === "Transport went up"));
});
test("forecast, rising categories and unusually large spends", () => {
  const list = [{ book: "personal", type: "opening", pot: "living", amt: 100000, date: "2027-01-01" }]; for (let i = 0; i < 28; i++) list.push(own({ date: F.addDays("2027-01-02", i), amt: 1000 }));
  let r = saved(list); assert.deepEqual(I.forecast(r.years, r.state, "2027-01-29"), { out: F.addDays("2027-01-29", 72), left: 72000, perDay: 1000 }); assert.equal(I.forecast({}, r.state, "2027-01-29"), null); assert.equal(I.forecast(r.years, r.state, "2027-01-03"), null);
  r = saved([["01", 100], ["02", 200], ["03", 300], ["04", 400]].flatMap(([m, n]) => [own({ date: `2027-${m}-05`, amt: n, cat: "transport" }), own({ date: `2027-${m}-06`, amt: 500 })])); const p = I.patterns(r.years, "2027-05-02"); assert.deepEqual(p.rising.map(x => x.cat), ["transport"]); assert.equal(p.ready, true);
  r = saved([1, 2, 3, 4].map(d => own({ date: `2027-01-0${d}`, cat: "clothing", amt: 3000 })).concat(own({ date: "2027-01-20", cat: "clothing", amt: 18000 }))); assert.deepEqual(I.patterns(r.years, "2027-01-25").large.map(x => [x.cat, x.date, x.amt]), [["clothing", "2027-01-20", 18000]]);
});
test("tithe due and given, including what was there at the start", () => {
  const r = saved([{ book: "personal", type: "opening", pot: "tithe", amt: 2000, date: "2027-01-01" }, ...salary("2027-01-05", 150000, "2027-01"), own({ cat: "church", pot: "tithe", kind: "gave", amt: 12000 })]); assert.deepEqual(I.tithe(r.state, r.years, "2027-01-30"), { due: 15000, given: 12000, short: 5000 });
});
test("limits: gifts and written-off loans count towards giving; church and tithe don't", () => {
  const r = saved([own({ cat: "family", kind: "gave", amt: 8000 }), own({ cat: "church", pot: "tithe", kind: "gave", amt: 5000 }), move("writeoff", { book: "personal", pot: "living", amt: 10000 }), move("lend", { book: "personal", pot: "living", amt: 7000 })]);
  assert.equal(I.giving(r.years, "2027-01-30"), 18000); assert.equal(I.lentIn(r.years, "2027-01-30"), 7000); assert.equal(I.overLimit(30000, 18000, 12000), null); assert.equal(I.overLimit(30000, 18000, 12001), 1); assert.equal(I.overLimit(0, 18000, 99999), null);
});
test("borrowing from the business is counted over the last 3 months", () => {
  const r = saved(["2027-01-02", "2027-03-05", "2027-03-05", "2027-04-20"].map(date => move("advance", { book: "business", date }))); assert.equal(I.advances(r.years, "2027-04-21"), 3); assert.equal(I.advances(r.years, "2027-04-01"), 3); assert.equal(r.state.debt.adv, 4000);
});
test("goals: progress and the monthly amount that gets there", () => {
  assert.deepEqual(I.goalView({ target: 240000, saved: 90000, by: "2027-12-31" }, "2027-05-14"), { left: 150000, share: 37, monthly: 18750, late: false }); assert.equal(I.goalView({ target: 100, saved: 100, by: "2027-01-01" }, "2027-05-14").late, false);
});
test("reminders: payday, bills at 7 days and 1 day, loans due, investments, and nothing before the start", () => {
  const state = { salary: [{ from: "2027-05", amt: 150000, day: 14 }], costs: [{ id: "a", name: "ECG", amt: 12000, due: "2027-05-21", repeat: "monthly", book: "personal" }, { id: "b", name: "Hosting", amt: 9500, due: "2027-05-15", repeat: "monthly" }, { id: "c", name: "Far", amt: 1, due: "2027-05-22", repeat: "no" }] };
  const items = [{ id: "k", kind: "loan", dir: "out", book: "personal", person: "Kojo", amt: 5000, date: "2027-04-01", due: "2027-05-10", type: "none", pot: "living" }, { id: "t", kind: "invest", name: "T-bill", amt: 1000, due: "2027-05-20", expect: 10 }];
  const r = I.reminders({ state, years: {}, items, today: "2027-05-14" }), ids = r.map(x => x.id); assert.deepEqual(ids, ["fx-pay-2027-05", "fx-bill-a-2027-05-21-7", "fx-bill-b-2027-05-15-1", "fx-loan-k-2027-05-10", "fx-inv-t-soon"]);
  assert.match(r[0].detail, /payday is today/); assert.match(r[2].title, /due tomorrow/); assert.match(r[3].title, /Kojo should repay you \(4 days late\)/); assert.deepEqual(I.reminders({ state, years: {}, items, today: "2026-12-31" }), []);
});
test("the monthly report keeps business and personal apart", () => {
  const r = saved([biz({ type: "income", source: "cash", cat: undefined, amt: 50000 }), biz({ amt: 20000 }), own()], { salary: [{ from: "2027-01", amt: 1000, day: 1 }], goals: { g: { name: "Laptop", target: 5000, saved: 100 } }, costs: [] }), m = I.monthlyMail({ ...r, items: [], today: "2027-02-01" }), g = k => m.rows.find(x => x[0] === k)[1];
  assert.equal(m.subject, "Your money in January 2027"); assert.equal(g("Profit"), "GH₵ 300.00"); assert.equal(g("Spent"), "GH₵ 10.00"); assert.equal(g("Salary paid"), "GH₵ 0.00 of GH₵ 10.00");
});
