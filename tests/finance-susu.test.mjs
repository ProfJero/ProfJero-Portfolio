// node --test tests/finance-susu.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { dates, susuView, compare, susuProblem, susuEntries, nextDates } from "../sites/portfolio/public/admin/js/finance-susu.js";
import * as F from "../sites/portfolio/public/admin/js/finance-core.js";
import { entriesFor, itemProblem, isOpen } from "../sites/portfolio/public/admin/js/finance-items.js";
import * as I from "../sites/portfolio/public/admin/js/finance-insights.js";

const G = o => ({ id: "g1", kind: "susu", name: "Market susu", collector: "Auntie Esi", amt: 5000, every: "week", date: "2027-01-04", count: 6, pot: "savings", turn: "2027-02-08", expect: 30000, pays: [], missed: [], got: [], ...o });
const pay = (id, ds, date = ds.at(-1), amt = ds.length * 5000) => ({ id, dates: ds, amt, date, pot: "savings" });
const totals = (...items) => F.delta(items.flatMap(i => Object.values(entriesFor(i))).map(after => ({ before: null, after })));
const bal = (t, k) => t[k] || 0;

test("the round's days: weekly, daily, and daily without Sundays", () => {
  assert.deepEqual(dates(G({ count: 3 })), ["2027-01-04", "2027-01-11", "2027-01-18"]);
  assert.deepEqual(dates(G({ every: "day", date: "2027-01-02", count: 4 })), ["2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"]);
  assert.deepEqual(dates(G({ every: "day", skipSun: true, date: "2027-01-02", count: 3 })), ["2027-01-02", "2027-01-04", "2027-01-05"]);
  assert.equal(dates(G({ every: "day", date: "2027-01-03", skipSun: true, count: 1 }))[0], "2027-01-04");
});
test("paid, missed, owed and still to come", () => {
  const v = susuView(G({ pays: [pay("p1", ["2027-01-04"])], missed: ["2027-01-11"] }), "2027-01-25");
  assert.deepEqual(v.list.map(x => x.status), ["Paid", "Missed", "Owed", "Due today", "Coming up", "Coming up"]);
  assert.deepEqual([v.put, v.owedAmt, v.left, v.position, v.full], [5000, 5000, 20000, 5000, 25000]); assert.equal(v.next.date, "2027-01-25");
});
test("contributions leave the pot without being spending, and the payout isn't income", () => {
  const all = dates(G()), t = totals(G({ pays: [pay("p1", all)], got: [{ id: "x1", amt: 30000, date: "2027-02-08", pot: "living" }] }));
  assert.deepEqual(t, { "bal.savings": -30000, "bal.living": 30000 });
});
test("nothing of it reaches the business", () => {
  const i = G({ pays: [pay("p1", dates(G()))], got: [{ id: "x1", amt: 29000, date: "2027-02-08", pot: "tithe" }], end: { date: "2027-02-09" } });
  for (const e of Object.values(entriesFor(i))) { assert.equal(e.book, "personal"); assert.equal(F.problem(e, F.START, "2027-03-01"), null); }
  assert.ok(!Object.keys(totals(i)).some(k => /business|\.b\.|tithe\.due/.test(k)));
});
test("the payout compared: same, less (a fee is a cost), more (income, not split)", () => {
  const all = dates(G()), g = (amt, o) => G({ pays: [pay("p1", all)], got: [{ id: "x1", amt, date: "2027-02-08", pot: "savings" }], ...o });
  assert.deepEqual(compare(g(30000)), { final: true, state: "same", by: 0, against: 30000 }); assert.equal(susuEntries(g(30000, { end: { date: "2027-02-09" } })).end, undefined);
  assert.deepEqual([compare(g(28000)).state, compare(g(28000)).by], ["less", 2000]);
  const less = totals(g(28000, { end: { date: "2027-02-09" } })); assert.equal(bal(less, "debt.susu"), 0); assert.equal(less["bal.savings"], -2000); assert.equal(less["y.2027.m.02.p.out"], 2000); assert.equal(less["y.2027.m.02.p.cat.other"], 2000);
  const more = totals(g(31000, { end: { date: "2027-02-09" } })); assert.equal(bal(more, "debt.susu"), 0); assert.equal(more["bal.savings"], 1000); assert.equal(more["y.2027.m.02.p.in"], 1000); assert.ok(!("tithe.due" in more));
});
test("an early turn: I owe the group, and the comparison isn't final", () => {
  const i = G({ pays: [pay("p1", ["2027-01-04", "2027-01-11"])], got: [{ id: "x1", amt: 30000, date: "2027-01-12", pot: "savings" }] }), v = susuView(i, "2027-01-13");
  assert.equal(v.position, -20000); assert.deepEqual(compare(i, v), { final: false, state: "same", by: 0, against: 30000 });
  const state = { bal: { savings: 20000 }, debt: { susu: -20000 } }; assert.equal(I.netWorth({ state }).total, 0); assert.equal(I.netWorth({ state }).susu, -20000); assert.ok(!("susu" in I.netWorth({ state: {} })));
});
test("a group from before Finance: what was already paid in doesn't touch the pots", () => {
  const i = G({ date: "2026-12-07", opening: true, pays: [{ ...pay("o", ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"], "2027-01-01"), opening: true }] });
  assert.equal(itemProblem(i, F.START, "2027-01-02"), null); assert.match(susuProblem({ ...i, opening: false }, F.START, "2027-01-02"), /before Finance/);
  assert.deepEqual(totals(i), { "debt.susu": 20000 }); assert.equal(susuView(i, "2027-01-02").position, 20000);
});
test("what can't be saved", () => {
  const bad = (o, r) => assert.match(susuProblem(G(o), F.START, "2027-03-01") || "", r);
  bad({ name: " " }, /name/); bad({ amt: 0 }, /contribution/); bad({ count: 401 }, /number/); bad({ pot: "business" }, /pot/); bad({ turn: "2027-01-01" }, /payout date/);
  bad({ pays: [pay("a", ["2027-01-05"])] }, /outside/); bad({ pays: [pay("a", ["2027-01-04"])], missed: ["2027-01-04"] }, /already/); bad({ pays: [pay("a", ["2027-01-04"]), pay("b", ["2027-01-04"])] }, /already/); bad({ pays: [pay("a", ["2027-01-04"], "2027-03-02")] }, /future/); bad({ count: 1, missed: ["2027-01-11"] }, /outside/);
  assert.equal(susuProblem(G(), F.START, "2027-03-01"), null); assert.equal(isOpen(G()), true); assert.equal(isOpen(G({ end: { date: "2027-02-09" } })), false);
  assert.deepEqual(nextDates(G({ missed: ["2027-01-04"] }), 2, "2027-01-04"), ["2027-01-11", "2027-01-18"]);
});
test("susu reminders: the day before for weekly, one for all daily groups, and my turn", () => {
  const ask = (items, today) => I.reminders({ state: {}, years: {}, items, today }).map(r => [r.id.replace(/^fx-/, ""), r.level, r.title]);
  assert.deepEqual(ask([G()], "2027-01-02"), []); assert.deepEqual(ask([G()], "2027-01-03"), [["susu-g1-2027-01-04-1", "warning", "Market susu: susu is due tomorrow"]]);
  assert.match(ask([G()], "2027-01-12")[0][2], /2 payments owed/); assert.deepEqual(ask([G({ end: { date: "2027-01-03" } })], "2027-01-12"), []);
  const d = (id, o) => G({ id, every: "day", count: 30, turn: "2027-03-01", ...o }), r = ask([d("a"), d("b")], "2027-01-04"); assert.equal(r.length, 1); assert.match(r[0][2], /today in 2 groups/);
  assert.deepEqual(ask([d("a", { skipSun: true, pays: [pay("p", ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"])] })], "2027-01-10"), [], "quiet on a Sunday");
  assert.ok(ask([G({ pays: [pay("p", dates(G()))] })], "2027-02-07").some(x => /payout is tomorrow/.test(x[2])));
});

// ---------- weekly bills ----------
const B = (o = {}) => ({ id: "w", name: "Cleaner", amt: 5000, due: "2027-01-04", repeat: "weekly", ...o });
test("weekly bills: the due day, the next date, and every date counted", () => {
  assert.equal(F.repeatText(B()), "Every Monday"); assert.equal(F.repeatText({ repeat: "no" }), "Once"); assert.equal(F.nextDue(B()), "2027-01-11"); assert.equal(F.nextDue(B({ due: "2027-12-27" })), "2028-01-03");
  assert.deepEqual(F.billsDue([B()], "2027-02-03"), { count: 5, amt: 25000 }); assert.deepEqual(F.billsDue([B()], "2027-02-01"), { count: 5, amt: 25000 }); assert.deepEqual(F.billsDue([B()], "2027-01-31"), { count: 4, amt: 20000 }); assert.deepEqual(F.billsDue([B()], "2027-01-03"), { count: 0, amt: 0 });
  assert.equal(F.overview({ state: { costs: [B()], bal: { business: 24000 } }, today: "2027-01-04" }).due, 25000); assert.equal(F.overview({ state: { costs: [B()], bal: { business: 24000 } }, today: "2027-01-04" }).warnings[0].short, 1000);
});
test("weekly bills in the insights, and monthly ones exactly as before", () => {
  const m = B({ id: "m", repeat: "monthly", amt: 9000, due: "2027-01-20" }), y = B({ id: "y", repeat: "yearly", amt: 52000, due: "2027-06-01" });
  assert.equal(I.weeklyCosts([B()]), 5000); assert.equal(I.weeklyCosts([m, y]), (9000 * 12 + 52000) / 52); assert.equal(I.payCheck({ balance: 60000, amt: 10000, costs: [B()], today: "2027-01-04" }).weeks, 10);
  const p = { book: "personal", pot: "living" }; assert.equal(I.livingBills([B(p)], "2027-01-10"), 20000); assert.equal(I.livingBills([B({ ...p, due: "2027-01-25" })], "2027-01-20"), 5000); assert.equal(I.livingBills([{ ...m, ...p }], "2027-01-10"), 9000);
  assert.equal(I.setAside([B(), y], "business", "2027-01-04").list.length, 1); assert.deepEqual(F.billsDue([m, y], "2027-02-03"), { count: 1, amt: 9000 });
  assert.match(I.monthlyMail({ state: { costs: [B()] }, years: {}, items: [], today: "2027-01-04" }).rows.at(-1).join(), /4 times.*200\.00/);
});
test("weekly bills remind the day before, not all week", () => {
  const ids = (c, today) => I.reminders({ state: { costs: [c] }, years: {}, today }).map(r => [r.id, r.level]);
  assert.deepEqual(ids(B({ due: "2027-01-11" }), "2027-01-09"), []); assert.deepEqual(ids(B({ due: "2027-01-11" }), "2027-01-10"), [["fx-bill-w-2027-01-11-1", "warning"]]); assert.equal(ids(B({ due: "2027-01-11" }), "2027-01-12")[0][1], "danger");
  assert.equal(ids(B({ repeat: "monthly", due: "2027-01-11" }), "2027-01-04").length, 1);
});
