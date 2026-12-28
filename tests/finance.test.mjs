// Finance sums: splits, rounding, edits, refunds and test invoices.   npm run test:finance
import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../sites/portfolio/public/admin/js/finance-core.js";
import { wanted } from "../workers/portal-api/src/finance.js";
import { moneyRows, testFilter } from "../sites/portfolio/public/admin/js/numbers.js";

const sum = o => Object.values(o).reduce((t, n) => t + n, 0);
const add = (t, d) => { for (const [k, n] of Object.entries(d)) t[k] = (t[k] || 0) + n; return t; };
const clean = o => Object.fromEntries(Object.entries(o).filter(([, n]) => n));
const biz = o => ({ book: "business", type: "expense", amt: 1000, date: "2027-01-10", cat: "sms", studio: "digital", note: "", deleted: false, ...o });
const own = o => ({ book: "personal", type: "expense", amt: 1000, date: "2027-01-10", cat: "food", pot: "living", kind: "need", note: "", deleted: false, ...o });
const split = (amt, pct = F.DEFAULT_PCT, o = {}) => ({ book: "personal", type: "income", source: "business", amt, date: "2027-01-10", note: "", split: F.split(amt, pct), pct, ...o });

test("amounts are read as whole pesewas, never through a decimal number", () => {
  for (const [t, n] of [["25", 2500], ["1,500.55", 150055], ["GH₵ 0.07", 7], ["1.1", 110], [".5", 50], ["19.99", 1999], ["8.", 800], ["1000000.01", 100000001]]) assert.equal(F.toPesewas(t), n, t);
  for (const t of ["", "abc", "1.234", "-5", "1e3", "1.2.3", null]) assert.equal(F.toPesewas(t), null, String(t));
  assert.equal(F.fromCedis(1.005 * 100), 10050); assert.equal(F.fromCedis(0.1 + 0.2), 30); assert.equal(F.fromCedis(-2250), -225000);
  assert.equal(F.money(150055), "GH₵ 1,500.55"); assert.equal(F.money(-5), "− GH₵ 0.05"); assert.equal(F.plain(7), "0.07");
});

test("the agreed example splits exactly, with the leftover in Savings", () => {
  assert.deepEqual(F.split(150055, F.DEFAULT_PCT), { tithe: 15005, living: 67524, savings: 37515, growth: 30011 });
  assert.equal(F.leftover(150055, F.DEFAULT_PCT), 2);
});

test("every split adds up to the last pesewa", () => {
  const sets = [F.DEFAULT_PCT, { tithe: 33, living: 33, savings: 1, growth: 33 }, { tithe: 100, living: 0, savings: 0, growth: 0 }, { tithe: 17, living: 29, savings: 0, growth: 54 }];
  for (const p of sets) for (let n = 1; n < 6000; n++) { const s = F.split(n, p); assert.equal(sum(s), n); assert.ok(Object.values(s).every(x => Number.isInteger(x) && x >= 0)); for (const k of ["tithe", "living", "growth"]) assert.ok(s[k] <= n * p[k] / 100); }
  for (const n of [1e10, 9999999999, 123456789]) assert.equal(sum(F.split(n, F.DEFAULT_PCT)), n);
});

test("percentages must be whole numbers that total 100", () => {
  assert.ok(F.pctOk(F.DEFAULT_PCT));
  for (const p of [null, {}, { ...F.DEFAULT_PCT, tithe: 11 }, { ...F.DEFAULT_PCT, tithe: 10.5, living: 44.5 }, { tithe: -10, living: 65, savings: 25, growth: 20 }, { tithe: "10", living: 45, savings: 25, growth: 20 }]) assert.equal(F.pctOk(p), false);
  assert.throws(() => F.split(100, { ...F.DEFAULT_PCT, tithe: 9 })); assert.throws(() => F.split(0, F.DEFAULT_PCT)); assert.throws(() => F.split(10.5, F.DEFAULT_PCT));
});

test("business balance = income − expenses − pay myself, and personal stays separate", () => {
  const list = [biz({ type: "opening", amt: 50000 }), biz({ type: "income", source: "cash", amt: 300000 }), biz({ amt: 40000 }), biz({ type: "pay", amt: 100000 }), split(100000), own({ amt: 2500 })];
  const t = F.delta(list.map(after => ({ after })));
  assert.equal(t["bal.business"], 50000 + 300000 - 40000 - 100000);
  assert.equal(t["bal.living"], 45000 - 2500); assert.equal(t["bal.tithe"], 10000);
  assert.equal(t["y.2027.m.01.b.in"], 300000, "an opening amount isn't income"); assert.equal(t["y.2027.m.01.b.out"], 40000, "paying myself isn't an expense");
  assert.equal(t["y.2027.m.01.p.out"], 2500); assert.equal(t["y.2027.m.01.p.day.10.need"], 2500);
  const personal = F.delta([{ after: own() }]); assert.ok(Object.keys(personal).every(k => !k.includes(".b.") && k !== "bal.business"));
  const business = F.delta([{ after: biz() }]); assert.ok(Object.keys(business).every(k => !k.includes(".p.") && (!k.startsWith("bal.") || k === "bal.business")));
});

test("after any number of edits and deletions the totals equal a fresh count", () => {
  let seed = 7; const r = n => (seed = (seed * 48271) % 2147483647) % n, pick = a => a[r(a.length)];
  const make = () => { const date = `2027-${pick(["01", "02", "12"])}-${String(1 + r(28)).padStart(2, "0")}`, amt = 1 + r(500000);
    return pick([() => biz({ amt, date, cat: pick(Object.keys(F.CATS.business)), studio: pick(["digital", "creative", "other"]) }), () => biz({ type: "income", source: pick(["cash", "edupro"]), amt, date }), () => own({ amt, date, pot: pick(F.POT_KEYS), kind: pick(["need", "want", "gave"]) }), () => split(amt, F.DEFAULT_PCT, { date })])(); };
  const all = [], t = {};
  for (let i = 0; i < 3000; i++) {
    if (all.length < 20 || r(3) === 0) { const e = make(); all.push(e); add(t, F.delta([{ after: e }])); continue; }
    const k = r(all.length), before = all[k], after = r(3) === 0 ? { ...before, deleted: !before.deleted } : make();
    all[k] = after; add(t, F.delta([{ before, after }]));
  }
  assert.deepEqual(clean(t), F.delta(all.map(after => ({ after }))));
});

test("deleting undoes an entry exactly, and putting it back redoes it", () => {
  const e = split(150055), gone = { ...e, deleted: true };
  assert.deepEqual(clean(add(F.delta([{ after: e }]), F.delta([{ before: e, after: gone }]))), {});
  assert.deepEqual(F.delta([{ before: gone, after: e }]), F.delta([{ after: e }]));
});

test("moving an entry to another year corrects both years", () => {
  const { years } = F.perDocument(F.delta([{ before: biz({ date: "2027-12-31" }), after: biz({ date: "2028-01-01" }) }]));
  assert.equal(years[2027]["m.12.b.out"], -1000); assert.equal(years[2028]["m.01.b.out"], 1000);
});

test("bad entries are refused in plain words", () => {
  const p = e => F.problem(e, F.START, "2027-01-15");
  assert.equal(p(biz()), null); assert.equal(p(own()), null); assert.equal(p(split(500)), null);
  assert.match(p(biz({ date: "2026-12-31" })), /starts on 1 January 2027/); assert.match(p(biz({ date: "2027-01-16" })), /future/); assert.match(p(biz({ date: "2027-02-31" })), /date/);
  assert.match(p(biz({ amt: 0 })), /amount/); assert.match(p(biz({ amt: 10.5 })), /amount/); assert.match(p(biz({ cat: "food" })), /category/); assert.match(p(own({ pot: "x" })), /pot/); assert.match(p({ ...split(500), amt: 501 }), /add up/);
});

const inv = o => ({ kind: "invoice", status: "partial", number: "INV-1", email: "ama@example.com", studio: "digital", payments: [{ id: "HUB-A", amount: 2250, fee: 11.25, date: "2027-01-05", method: "paystack", recordedBy: "Paystack" }, { id: "m1", amount: 100.1, date: "2027-01-06", method: "momo" }], ...o });
const none = () => false;
test("invoice income: online and by hand, with the client's fee kept apart", () => {
  assert.deepEqual(wanted(inv(), none), { "HUB-A": { amt: 225000, date: "2027-01-05", studio: "digital", cfee: 1125, online: "HUB-A" }, m1: { amt: 10010, date: "2027-01-06", studio: "digital" } });
});
test("invoice income leaves out quotes, drafts, test records and anything before the start date", () => {
  for (const x of [inv({ kind: "quote" }), inv({ status: "draft" }), null]) assert.deepEqual(wanted(x, none), {});
  assert.deepEqual(wanted(inv({ test: true }), testFilter([]).isTest), {}); assert.deepEqual(wanted(inv(), testFilter(["AMA@example.com"]).isTest), {});
  const i = inv(); i.payments[0].test = true; assert.deepEqual(Object.keys(wanted(i, none)), ["m1"]);
  i.payments.push({ id: "R", kind: "refund", refundOf: "HUB-A", amount: -2250, charged: 2261.25, date: "2027-01-07", method: "paystack" }); assert.deepEqual(Object.keys(wanted(i, none)), ["m1"], "the refund of a test payment is left out too");
  const old = inv(); old.payments[0].date = "2026-12-31"; assert.deepEqual(Object.keys(wanted(old, none)), ["m1"]);
});
test("a refund takes back the invoice amount and the client's fee", () => {
  const i = inv(); i.payments.push({ id: "HUB-A-RF1", kind: "refund", refundOf: "HUB-A", amount: -2250, charged: 2261.25, date: "2027-01-09", method: "paystack", recordedBy: "Paystack" });
  assert.deepEqual(wanted(i, none)["HUB-A-RF1"], { amt: -225000, date: "2027-01-09", studio: "digital", cfee: -1125 });
});
test("invoice income agrees with the yearly report", () => {
  const list = [inv(), inv({ status: "void", studio: "creative" }), inv({ test: true }), inv({ kind: "quote" })], { isTest } = testFilter([]);
  const mine = list.flatMap(i => Object.values(wanted(i, isTest))).reduce((t, r) => t + r.amt, 0);
  assert.equal(mine, moneyRows(list, isTest).reduce((t, r) => t + F.fromCedis(r.amount), 0));
});

test("dashboard: month, year, studios, week across a month end, and both warnings", () => {
  const list = [biz({ type: "opening", amt: 10000, date: "2027-01-01" }), biz({ type: "income", source: "cash", amt: 200000, date: "2027-01-20", studio: "creative" }), biz({ amt: 30000, date: "2027-02-01", cat: "hosting" }), biz({ type: "pay", amt: 100000, date: "2027-01-30" }), split(100000, F.DEFAULT_PCT, { date: "2027-01-30" }), own({ amt: 36100, date: "2027-01-31" }), own({ amt: 100, date: "2027-02-01", kind: "want", cat: "fun" }), own({ amt: 700, date: "2027-02-02", kind: "gave", cat: "church", pot: "tithe" })];
  const { state, years } = F.perDocument(F.delta(list.map(after => ({ after })))), st = F.nest(state), ys = Object.fromEntries(Object.entries(years).map(([y, v]) => [y, F.nest(v)]));
  st.costs = [{ id: "a", name: "Hosting", amt: 90000, due: "2027-02-05" }, { id: "b", name: "Later", amt: 500000, due: "2027-06-01" }];
  const o = F.overview({ state: st, years: ys, last: list[4], today: "2027-02-02" });
  assert.deepEqual(o.month, { in: 0, out: 30000, profit: -30000 }); assert.deepEqual(o.year, { in: 200000, out: 30000, profit: 170000 }); assert.equal(o.bal.business, 80000);
  assert.equal(o.week.from, "2027-02-01"); assert.equal(o.week.total, 800); assert.equal(F.overview({ state: st, years: ys, today: "2027-01-31" }).week.need, 36100);
  assert.deepEqual(o.warnings.map(w => w.key), ["costs", "living"]); assert.equal(o.warnings[0].short, 10000);   // living 45,000 → 8,800 left: under 20%
  assert.equal(F.overview({ state: { ...st, costs: [] }, years: ys, last: { split: { living: 40000 } }, today: "2027-02-02" }).warnings.length, 0);
  assert.equal(F.overview({}).month.profit, 0, "works before anything is saved");
});
test("a week that crosses New Year reads both years", () => {
  const { years } = F.perDocument(F.delta([{ after: own({ date: "2027-12-31" }) }, { after: own({ date: "2028-01-01", amt: 5 }) }]));
  assert.equal(F.overview({ years: Object.fromEntries(Object.entries(years).map(([y, v]) => [y, F.nest(v)])), today: "2028-01-01" }).week.total, 1005);
});
test("repeating costs keep their day of the month", () => {
  assert.equal(F.nextDue({ due: "2027-01-31", repeat: "monthly" }), "2027-02-28"); assert.equal(F.nextDue({ due: "2027-02-28", day: 31, repeat: "monthly" }), "2027-03-31");
  assert.equal(F.nextDue({ due: "2027-12-05", repeat: "monthly" }), "2028-01-05"); assert.equal(F.nextDue({ due: "2028-02-29", repeat: "yearly" }), "2029-02-28"); assert.equal(F.nextDue({ due: "2027-01-05", repeat: "no" }), null);
});
