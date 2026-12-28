// Loans, equipment and investments: every interest type, rounding, repayments, penalties.   npm run test:finance
import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../sites/portfolio/public/admin/js/finance-core.js";
import * as L from "../sites/portfolio/public/admin/js/finance-items.js";

const PCT = F.DEFAULT_PCT, T = "2028-12-31";
const loan = (o = {}) => ({ id: "k1", kind: "loan", dir: "out", book: "personal", person: "Kojo", amt: 120000, date: "2027-03-10", pot: "savings", type: "flat", rate: 500, per: "month", term: 6, pays: [], ...o });
const pay = (id, date, amt, o = {}) => ({ id, date, amt, pct: PCT, ...o });
const rows = (i, today = T) => Object.values(L.entriesFor(i, F.START, today));
const totals = (i, today) => F.delta(rows(i, today).map(after => ({ after })));
const sum = (a, k) => a.reduce((t, x) => t + x[k], 0);

test("flat rate: the agreed example, and what it really costs", () => {
  const s = L.summary(loan());
  assert.equal(s.total, 156000); assert.equal(s.interest, 36000); assert.equal(s.each, 26000); assert.equal(s.first, "2027-04-10"); assert.equal(s.list.length, 6);
  assert.equal((s.monthly * 100).toFixed(2), "8.05");
});
test("reducing balance: interest only on what is left", () => {
  const s = L.summary(loan({ type: "reducing" }));
  assert.equal(s.each, 23642); assert.equal((s.monthly * 100).toFixed(2), "5.00"); assert.equal(s.list[0].int, 6000); assert.equal(s.list[1].int, 5118);
  assert.ok(Math.abs(s.interest - 21853) <= 2, String(s.interest)); assert.equal(s.total, sum(s.list, "amt"));
});
test("simple, fixed fee, compound and none", () => {
  const due = "2027-09-10";
  assert.equal(L.summary(loan({ type: "simple", due })).interest, 36000);
  assert.equal(L.summary(loan({ type: "compound", due })).interest, 40812, "rounded to a whole pesewa every month");
  assert.equal((L.summary(loan({ type: "compound", due })).monthly * 100).toFixed(2), "5.00");
  const f = L.summary(loan({ type: "fee", amt: 50000, fee: 5000, due: "2027-04-10" })); assert.equal(f.total, 55000); assert.equal((f.monthly * 100).toFixed(2), "10.00");
  const n = L.summary(loan({ type: "none", due })); assert.equal(n.total, 120000); assert.equal(n.monthly, 0);
});
test("a yearly rate is a twelfth of it each month, and part months count by days", () => {
  assert.equal(L.summary(loan({ type: "simple", rate: 1200, per: "year", due: "2028-03-10" })).interest, 14400);
  assert.equal(L.summary(loan({ type: "simple", rate: 500, due: "2027-03-25" })).interest, Math.round(6000 * 15 / 31));
  assert.equal(L.span("2027-01-31", "2027-02-28"), 377580); assert.equal(L.span("2027-01-31", "2027-03-31"), 2 * 377580); assert.equal(L.span("2027-03-10", "2027-03-10"), 0);
});
test("rounding: every plan adds up, with leftover pesewas on the last instalment", () => {
  let seed = 11; const r = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 1500; k++) {
    const l = loan({ type: r(2) ? "flat" : "reducing", amt: 1 + r(9000000), rate: 1 + r(2500), per: r(2) ? "month" : "year", term: 1 + r(36) }), list = L.plan(l);
    assert.equal(sum(list, "amt") - sum(list, "int"), l.amt); assert.ok(list.every(x => Number.isInteger(x.amt) && x.amt >= 0 && x.int >= 0 && x.amt >= x.int));
    if (l.type === "flat") { assert.ok(list.slice(0, -1).every(x => x.amt === list[0].amt)); assert.ok(list.at(-1).amt - list[0].amt < l.term); }
  }
  assert.deepEqual(L.plan(loan({ amt: 10000, rate: 333, term: 3 })).map(x => x.amt), [3666, 3666, 3667]);
});
test("paying every instalment on its day clears every type to exactly nothing", () => {
  let seed = 5; const r = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 300; k++) for (const type of ["flat", "reducing"]) {
    const l = loan({ type, amt: 100 + r(5000000), rate: 1 + r(1500), term: 1 + r(18), date: `2027-0${1 + r(9)}-${String(1 + r(28)).padStart(2, "0")}` }), list = L.plan(l);
    l.pays = list.filter(x => x.amt).map((x, i) => pay(`p${i}`, x.due, x.amt)); const v = L.loanView(l, "2030-01-01");
    assert.equal(v.over, 0); assert.equal(v.owed.total, 0, `${type} ${l.amt} ${l.rate} ${l.term}`); assert.equal(v.status, "Repaid"); assert.equal(sum(v.pays, "principal"), l.amt); assert.equal(sum(v.pays, "interest"), sum(list, "int"));
  }
});
test("a repayment covers penalties, then interest, then the original amount", () => {
  const l = loan({ pen: { type: "fixed", amt: 2000, grace: 5 }, pays: [pay("a", "2027-04-10", 26000), pay("b", "2027-05-20", 26000)] });
  const v = L.loanView(l, "2027-05-20");
  assert.deepEqual([v.pays[0].penalty, v.pays[0].interest, v.pays[0].principal], [0, 6000, 20000]);
  assert.deepEqual([v.pays[1].penalty, v.pays[1].interest, v.pays[1].principal], [2000, 6000, 18000]);
  assert.equal(v.schedule[1].left, 2000); assert.equal(v.schedule[1].status, "Late");
});
test("the penalty starts after the days of grace, once per instalment", () => {
  const l = loan({ pen: { type: "fixed", amt: 2000, grace: 5 }, pays: [pay("a", "2027-04-10", 26000)] });
  assert.equal(L.loanView(l, "2027-05-14").owed.penalty, 0); assert.equal(L.loanView(l, "2027-05-14").late.length, 1); assert.equal(L.loanView(l, "2027-05-15").owed.penalty, 0);
  assert.equal(L.loanView(l, "2027-05-16").owed.penalty, 2000); assert.equal(L.loanView(l, "2027-06-09").owed.penalty, 2000); assert.equal(L.loanView(l, "2027-06-16").owed.penalty, 4000);
  const p = loan({ pen: { type: "pct", rate: 1000, grace: 0 }, pays: [pay("a", "2027-04-10", 16000)] }); assert.equal(L.loanView(p, "2027-04-11").owed.penalty, 1000, "10% of the GH₵ 100 still missing");
  assert.equal(L.loanView({ ...l, pays: [pay("a", "2027-04-10", 26000), pay("b", "2027-05-15", 26000)] }, "2027-05-20").owed.penalty, 0, "paid on the last day of grace");
  const one = loan({ type: "none", due: "2027-04-01", pen: { type: "fixed", amt: 500, grace: 0 } }); assert.equal(L.loanView(one, "2027-04-01").owed.total, 120000); assert.equal(L.loanView(one, "2027-06-01").owed.total, 120500);
});
test("reducing balance: an early repayment lowers the interest, a late one raises it", () => {
  const base = loan({ type: "reducing" }), planned = L.summary(base).interest, full = (l, d) => L.loanView(l, d);
  const early = { ...base, pays: [pay("a", "2027-04-10", 60000)] }, v = full(early, "2027-04-10"); assert.equal(v.pays[0].interest, 6000); assert.equal(v.owed.principal, 66000); assert.ok(v.toCome < planned - 6000);
  assert.equal(full(early, "2027-05-10").owed.interest, 3300, "5% of the GH₵ 660 left");
  const late = { ...base, pays: [pay("a", "2027-04-25", 23642)] }; assert.equal(full(late, "2027-04-25").pays[0].interest, 6000 + Math.round(6000 * 15 / 30));
  const off = { ...base, pays: [pay("a", "2027-03-10", 120000)] }; assert.equal(full(off, "2027-03-11").status, "Repaid");
});
test("the total still to come on a reducing loan is what clears it", () => {
  for (const pays of [[], [pay("a", "2027-04-10", 60000)], [pay("a", "2027-04-10", 23642), pay("b", "2027-05-10", 10000)]]) {
    const l = loan({ type: "reducing", pays }), today = pays.at(-1)?.date || l.date, v = L.loanView(l, today), left = v.schedule.filter(x => x.left);
    assert.equal(sum(left, "left"), v.owed.principal + v.toCome); const more = left.map((x, i) => pay(`z${i}`, x.due < today ? today : x.due, x.left)), end = L.loanView({ ...l, pays: [...pays, ...more] }, "2028-06-01");
    assert.equal(end.over, 0); assert.equal(end.owed.total, 0, JSON.stringify(left));
  }
});
test("simple interest stays on the original amount and stops when it is repaid", () => {
  const l = loan({ type: "simple", due: "2027-09-10", pays: [pay("a", "2027-04-10", 66000)] }), v = L.loanView(l, "2027-05-10");
  assert.deepEqual([v.pays[0].interest, v.pays[0].principal], [6000, 60000]); assert.equal(v.owed.interest, 6000); assert.equal(v.owed.principal, 60000);
  assert.equal(L.loanView({ ...l, pays: [...l.pays, pay("b", "2027-05-10", 66000)] }, T).owed.total, 0);
});
test("compound: unpaid interest joins the balance, but still counts as interest when repaid", () => {
  const l = loan({ type: "compound", due: "2027-09-10", pays: [pay("a", "2027-05-10", 20000)] }), v = L.loanView(l, "2027-05-10");
  assert.equal(v.pays[0].interest, 6000 + 6300); assert.equal(v.pays[0].principal, 20000 - 12300); assert.equal(L.loanView(l, "2027-06-10").owed.interest, Math.round((120000 - 7700) * .05));
});
test("fixed fee and flat rate stay the same when repaid early, unless reduced", () => {
  const f = loan({ type: "fee", amt: 50000, fee: 5000, due: "2027-06-10", pays: [pay("a", "2027-03-20", 10000)] }), v = L.loanView(f, "2027-03-20"); assert.deepEqual([v.pays[0].interest, v.pays[0].principal, v.owed.total], [5000, 5000, 45000]);
  const l = loan({ pays: [pay("a", "2027-04-10", 26000), pay("w", "2027-04-20", 24000, { waive: true }), pay("b", "2027-04-20", 106000, { at: 2 })] }), w = L.loanView(l, "2027-04-20");
  assert.equal(w.over, 0); assert.equal(w.owed.total, 0); assert.equal(sum(w.pays, "interest"), 12000); assert.equal(w.status, "Repaid");
});
test("too much, too early or too vague is refused in plain words", () => {
  const p = (o, d = "2027-06-01") => L.loanProblem(loan(o), F.START, d);
  assert.equal(p({}), null); assert.match(p({ pays: [pay("a", "2027-04-10", 200000)] }), /more than is owed/); assert.match(p({ pays: [pay("a", "2027-03-01", 5)] }), /after the loan started/);
  assert.match(p({ date: "2026-12-01" }), /already had/); assert.equal(p({ date: "2026-12-01", opening: true }), null); assert.match(p({ person: " " }), /name/); assert.match(p({ rate: 0 }), /rate/); assert.match(p({ term: 0 }), /months/); assert.match(p({ type: "none" }), /when it should/); assert.match(p({ pot: "" }), /pot/); assert.match(p({ type: "fee", due: "2027-05-01" }), /fee/);
});

test("lending is not spending; only the interest is income, split into pots", () => {
  const l = loan({ pays: [pay("a", "2027-04-10", 26000)] }), t = totals(l);
  assert.equal(t["y.2027.m.03.p.out"], undefined); assert.equal(t["debt.pout"], 100000); assert.equal(t["y.2027.m.04.p.in"], 6000); assert.equal(t["y.2027.m.04.p.src.interest"], 6000);
  assert.equal(t["bal.savings"], -120000 + 20000 + 1500); assert.equal(t["bal.tithe"], 600); assert.equal(t["tithe.due"], 600); assert.equal(t["y.2027.m.03.p.lent"], 120000);
  assert.equal(t["bal.business"], undefined, "business money isn't touched");
});
test("written off: moves to Gave, without reducing the pot twice", () => {
  const t = totals(loan({ type: "none", due: "2027-04-10", pays: [pay("a", "2027-04-10", 20000)], off: { date: "2027-06-01" } }));
  assert.equal(t["bal.savings"], -100000); assert.equal(t["debt.pout"], undefined); assert.equal(t["y.2027.m.06.p.kind.gave"], 100000); assert.equal(t["y.2027.m.06.p.cat.family"], 100000); assert.equal(t["y.2027.m.06.p.pot.savings.out"], undefined);
  assert.equal(L.loanView(loan({ off: { date: "2027-06-01" } }), "2027-06-02").status, "Written off");
});
test("borrowed money is a debt, not income; its interest is an expense", () => {
  const t = totals(loan({ dir: "in", type: "fee", fee: 1000, amt: 15000, due: "2027-04-10", pot: "living", pays: [pay("a", "2027-04-10", 16000)] }));
  assert.equal(t["y.2027.m.03.p.in"], undefined); assert.equal(t["tithe.due"], undefined); assert.equal(t["bal.living"], -1000); assert.equal(t["debt.pin"], undefined); assert.equal(t["y.2027.m.04.p.cat.interest"], 1000);
});
test("a business loan to someone earns business income", () => {
  const t = totals(loan({ book: "business", pot: "", pays: [pay("a", "2027-04-10", 26000)] })); assert.equal(t["bal.business"], -120000 + 26000); assert.equal(t["y.2027.m.04.b.in"], 6000); assert.equal(t["debt.bout"], 100000); assert.ok(!Object.keys(t).some(k => k.includes(".p.")));
});
test("me and the business: both halves agree and nothing is earned or spent except interest", () => {
  const b = totals(loan({ dir: "biz", type: "none", due: "2027-09-01", amt: 100000, pays: [pay("a", "2027-04-10", 20000, { pot: "living" })] }));
  assert.equal(b["bal.business"], 80000); assert.equal(b["debt.biz"], 80000); assert.equal(b["bal.savings"], -100000); assert.equal(b["bal.living"], 20000); assert.ok(!Object.keys(b).some(k => /\.(in|out)$/.test(k)));
  const a = totals(loan({ dir: "adv", type: "fee", fee: 500, due: "2027-04-01", amt: 30000, pot: "living", pays: [pay("a", "2027-04-01", 30500)] }));
  assert.equal(a["bal.business"], 500); assert.equal(a["bal.living"], -500); assert.equal(a["debt.adv"], undefined); assert.equal(a["y.2027.m.04.b.in"], 500); assert.equal(a["y.2027.m.04.p.out"], 500); assert.equal(a["y.2027.m.03.b.adv.10"], 1);
  const c = totals(loan({ dir: "biz", type: "none", due: "2027-09-01", amt: 100000, off: { date: "2027-05-01" } })); assert.equal(c["debt.biz"], undefined); assert.equal(c["debt.cap"], 100000);
});
test("what I already had on the first day changes net worth only, not cash or spending", () => {
  const t = totals(loan({ date: "2026-11-10", opening: true })); assert.deepEqual(t, { "debt.pout": 120000 }); assert.ok(rows(loan({ date: "2026-11-10", opening: true })).every(e => e.date === "2027-01-01"));
});
test("equipment loses the same value every month and is kept out of expenses", () => {
  const a = { id: "a", kind: "asset", name: "Laptop", amt: 480000, date: "2027-01-15", years: 4 };
  assert.equal(L.assetValue(a, "2027-02-14"), 480000); assert.equal(L.assetValue(a, "2027-05-20"), 440000); assert.equal(L.assetValue(a, "2031-01-15"), 0); assert.equal(L.assetValue(a, "2040-01-01"), 0);
  const t = totals(a); assert.equal(t["bal.business"], -480000); assert.equal(t["y.2027.m.01.b.inv"], 480000); assert.equal(t["y.2027.m.01.b.out"], undefined);
  assert.equal(totals({ ...a, sold: { date: "2027-06-01", amt: 300000 } })["bal.business"], -180000); assert.deepEqual(totals({ ...a, opening: true, date: "2025-01-01" }), {});
});
test("an investment comes back to its pot; only the return is income; a loss is not hidden", () => {
  const i = { id: "i", kind: "invest", name: "T-bill", type: "tbill", amt: 100000, date: "2027-05-05", due: "2027-08-04", expect: 4500, pot: "savings" };
  assert.equal(totals(i).inv, 100000); assert.equal(totals(i)["y.2027.m.05.p.out"], undefined);
  const t = totals({ ...i, done: { date: "2027-08-04", got: 104500, pct: PCT } }); assert.equal(t.inv, undefined); assert.equal(t["y.2027.m.08.p.src.return"], 4500); assert.equal(t["bal.savings"], 1125);
  const bad = totals({ ...i, done: { date: "2027-08-04", got: 90000, pct: PCT } }); assert.equal(bad.inv, undefined); assert.equal(bad["bal.savings"], -10000);
});
test("every entry an item makes passes the same checks as one typed by hand", () => {
  const all = [loan({ pen: { type: "fixed", amt: 100, grace: 0 }, pays: [pay("a", "2027-04-20", 26000)] }), loan({ dir: "in", pays: [pay("a", "2027-04-20", 26000)] }), loan({ dir: "biz", pays: [pay("a", "2027-04-20", 26000)] }), loan({ dir: "adv", pays: [pay("a", "2027-04-20", 26000)] }), loan({ book: "business", pot: "", off: { date: "2027-05-01" } })];
  for (const i of all) for (const e of rows(i)) assert.equal(F.problem(e, F.START, T), null, JSON.stringify(e));
});
