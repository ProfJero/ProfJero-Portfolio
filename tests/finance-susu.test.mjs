// node --test tests/finance-susu.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { dates, susuView, compare, susuProblem, susuEntries, nextDates, typeOf, closed, payoutNote } from "../sites/portfolio/public/admin/js/finance-susu.js";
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
  assert.deepEqual(ask([G()], "2027-01-02"), []); assert.deepEqual(ask([G()], "2027-01-03"), [["susu-g1-2027-01-04-1", "warning", "Susu contribution due tomorrow: Market susu"]]);
  assert.match(ask([G()], "2027-01-12")[0][2], /^2 susu contributions overdue: Market susu$/); assert.deepEqual(ask([G({ end: { date: "2027-01-03" } })], "2027-01-12"), []);
  const d = (id, o) => G({ id, every: "day", count: 30, turn: "2027-03-01", ...o }), r = ask([d("a"), d("b")], "2027-01-04"); assert.equal(r.length, 1); assert.match(r[0][2], /^Susu contributions due today: Market susu, Market susu$/);
  assert.deepEqual(ask([d("a", { skipSun: true, pays: [pay("p", ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"])] })], "2027-01-10"), [], "quiet on a Sunday");
  assert.ok(ask([G({ pays: [pay("p", dates(G()))] })], "2027-02-07").some(x => /^Susu payout due tomorrow: Market susu$/.test(x[2])));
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

// ---------- types, loans and closing ----------
const T = o => G({ type: "turns", ...o }), got = (amt, date = "2027-02-08") => [{ id: "x1", amt, date, pot: "savings" }], loan = (amt, date = "2027-01-12") => [{ id: "l1", amt, date, pot: "living" }];
const change = (a, b, today) => susuProblem(b, F.START, today, a), some = [pay("p1", ["2027-01-04", "2027-01-11"])];
test("a group from before there were types pays out at the end, untouched", () => {
  const old = G({ pays: some }); assert.equal(typeOf(old), "end"); assert.equal(susuProblem(old, F.START, "2027-01-12"), null); assert.ok(!("type" in old));
  assert.match(change(old, { ...old, type: "turns" }, "2027-01-12"), /type can't change/); assert.equal(change(old, { ...old, type: "end" }, "2027-01-12"), null);
  assert.match(change(T({ missed: ["2027-01-04"] }), G({ missed: ["2027-01-04"] }), "2027-01-12"), /type can't change/); assert.equal(change(G(), T(), "2027-01-12"), null, "nothing recorded yet"); assert.match(susuProblem(G({ type: "x" }), F.START, "2027-01-12"), /type/);
});
test("end of the round: the payout is locked until everything is paid or the date comes", () => {
  const i = G({ pays: some }), w = { ...i, got: got(30000, "2027-01-12") }; assert.equal(payoutNote(i), "Payout opens after 6 of 6 contributions, or on 8 February 2027.");
  assert.equal(susuView(i, "2027-02-07").payoutOpen, false); assert.match(change(i, w, "2027-01-12"), /Payout opens after 6 of 6/); assert.equal(susuView(i, "2027-02-08").payoutOpen, true); assert.equal(change(i, { ...i, got: got(30000) }, "2027-02-08"), null);
  const all = G({ pays: [pay("p1", dates(G()), "2027-01-12")] }); assert.equal(change(all, { ...all, got: got(30000, "2027-01-13") }, "2027-01-13"), null, "paid up early");
});
test("taking turns: collected on my turn, then still to pay, with the reminders going on", () => {
  const i = T({ pays: some, turn: "2027-01-18" }); assert.match(change(i, { ...i, got: got(30000, "2027-01-12") }, "2027-01-12"), /on your turn/);
  const c = { ...i, got: got(30000, "2027-01-18") }; assert.equal(change(i, c, "2027-01-18"), null); const v = susuView(c, "2027-01-18"); assert.deepEqual([v.collected, v.todo.length, v.left, v.done], [true, 4, 20000, false]); assert.equal(closed(c, "2027-01-18").end, undefined);
  const r = I.reminders({ state: {}, years: {}, items: [c], today: "2027-01-24" }).map(x => x.id); assert.ok(r.some(x => /^fx-susu-/.test(x))); assert.ok(!r.some(x => /^fx-susut-/.test(x)));
  assert.match(change(i, { ...i, loans: loan(100) }, "2027-01-18"), /Only a susu/); assert.match(susuProblem(T({ fee: 100 }), F.START, "2027-01-18"), /fee/);
});
test("one payout per round", () => { const i = G({ pays: some, got: got(30000) }); assert.match(change(i, { ...i, got: [...i.got, { id: "x2", amt: 5, date: "2027-02-09", pot: "savings" }] }, "2027-02-09"), /only one payout/); assert.match(change(i, { ...i, loans: loan(5, "2027-02-09") }, "2027-02-09"), /already recorded/); });
test("a loan is money I owe: in the pot, not income, apart from other debts and never the business's", () => {
  const i = G({ pays: some, loans: loan(4000) }), t = totals(i); assert.deepEqual(t, { "bal.savings": -10000, "bal.living": 4000, "debt.susu": 10000, "debt.susul": 4000 }); assert.equal(susuView(i, "2027-01-12").loan, 4000); assert.equal(susuView(i, "2027-01-12").put, 10000);
  const n = I.netWorth({ state: { bal: { savings: -10000, living: 4000 }, debt: { susu: 10000, susul: 4000 } } }); assert.deepEqual([n.total, n.debts, n.susu], [0, -4000, 10000]);
  for (const e of Object.values(entriesFor(i))) { assert.equal(e.book, "personal"); assert.equal(F.problem(e, F.START, "2027-03-01"), null); }
  assert.deepEqual(totals({ ...i, loans: [{ ...loan(4000)[0], opening: true }], opening: true })["bal.living"] || 0, 0, "one from before Finance leaves the pots alone");
  assert.match(change(i, { ...i, backs: [{ id: "b", amt: 4001, date: "2027-01-12", pot: "living" }] }, "2027-01-12"), /more than you owe/); assert.match(change({ ...i, backs: [{ id: "b", amt: 1, date: "2027-01-12", pot: "living" }] }, { ...i, loans: [], backs: [{ id: "b", amt: 1, date: "2027-01-12", pot: "living" }] }, "2027-01-12"), /more than you owe/);
});
test("the loan comes out of the payout, the fee is a cost, and the round closes by itself", () => {
  const i = G({ fee: 1000, expect: 29000, pays: [pay("p1", dates(G()))], loans: loan(4000) }), after = closed({ ...i, got: got(29000, "2027-02-09"), backs: [{ id: "b1", amt: 4000, date: "2027-02-09", pot: "savings", via: "x1" }] }, "2027-02-09");
  assert.deepEqual(after.end, { date: "2027-02-09" }); assert.equal(change(i, after, "2027-02-09"), null); assert.equal(isOpen(after), false); const t = totals(after);
  assert.deepEqual([t["bal.savings"], t["bal.living"], bal(t, "debt.susu"), bal(t, "debt.susul"), t["y.2027.m.02.p.out"]], [-30000 + 29000 - 4000, 4000, 0, 0, 1000]); assert.equal(t["bal.savings"] + t["bal.living"], -1000, "only the fee is gone");
});
test("it stays open while anything is missing", () => {
  const all = [pay("p1", dates(G()))]; for (const [x, why] of [[{ pays: all }, "no payout"], [{ pays: some, got: got(30000) }, "contributions left"], [{ pays: all, got: got(30000), loans: loan(5) }, "a loan left"]]) { const i = G(x); assert.equal(closed(i, "2027-02-09").end, undefined, why); if (why !== "no payout") assert.match(change(i, { ...i, end: { date: "2027-02-09" } }, "2027-02-09"), /closes once/, why); }
  const lost = G({ pays: all }); assert.match(change(lost, { ...lost, end: { date: "2027-02-08" } }, "2027-02-08"), /closes once/); assert.equal(change(lost, { ...lost, end: { date: "2027-02-20" } }, "2027-02-20"), null, "never paid out: a loss");
  const turn = T({ pays: [...some, pay("p2", dates(G()).slice(2, 5))], got: got(30000) }), last = closed({ ...turn, pays: [...turn.pays, pay("p3", ["2027-02-08"], "2027-02-10")] }, "2027-02-10"); assert.deepEqual(last.end, { date: "2027-02-10" }); assert.equal(susuEntries(last).end, undefined);
});

test("a missed contribution comes off the expected payout, and undoing it puts it back", () => {
  const i = G({ expect: 30000 }), at = missed => susuView({ ...i, missed }, "2027-01-20"); assert.equal(at([]).expect, 30000); assert.equal(at(["2027-01-04", "2027-01-11"]).expect, 20000); assert.equal(at([]).expect, 30000);
  assert.equal(susuView(G({ expect: 3000, missed: ["2027-01-04"] }), "2027-01-20").expect, 0, "never below zero"); assert.equal(i.expect, 30000, "what was entered stays");
});
test("susu reminders name the group and never show an amount", () => {
  const day = G({ id: "d1", name: "Daily", every: "day" }), all = ["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-20", "2027-02-07", "2027-02-20"].flatMap(today => [[G()], [day], [day, { ...day, id: "d2", name: "Two" }]].flatMap(items => I.reminders({ state: {}, years: {}, items, today })));
  const s = all.filter(r => /^fx-susu/.test(r.id)); assert.ok(s.length > 8); for (const r of s) { assert.doesNotMatch(`${r.title} ${r.detail}`, /GH₵|\d\.\d\d/); assert.match(r.title, /^(\d+ susu|Susu) (contributions?|payout) .*: .+/); }
});
