import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../sites/portfolio/public/admin/js/finance-core.js";
import * as B from "../sites/portfolio/public/admin/js/finance-budget.js";
import * as R from "../sites/portfolio/public/admin/js/finance-report.js";
import * as M from "../sites/portfolio/public/admin/js/finance-import.js";
import { reminders } from "../sites/portfolio/public/admin/js/finance-insights.js";

const saved = list => { const { state, years } = C.perDocument(C.delta(list.map(after => ({ after })))); return { state: C.nest(state), years: Object.fromEntries(Object.entries(years).map(([y, v]) => [y, C.nest(v)])) }; };
const spend = (cat, amt, date, o = {}) => ({ book: "personal", type: "expense", pot: "living", kind: "need", cat, amt, date, note: "", sort: `${date}T10`, ...o });
// A random year of everything: every kind of entry, in both books.
let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n, pct = { tithe: 10, living: 50, savings: 25, growth: 15 };
const all = []; for (let i = 0; i < 1500; i++) {
  const date = C.addDays("2027-01-01", rnd(400)), amt = 1 + rnd(90000), base = { amt, date, note: i % 9 ? "" : `=note, "${i}"`, sort: `${date}T${String(i).padStart(5, "0")}`, deleted: i % 23 === 0 }, k = rnd(8), any = o => Object.keys(o)[rnd(Object.keys(o).length)];
  all.push(k < 3 ? { ...base, book: "personal", type: "expense", cat: any(C.CATS.personal), pot: any(C.POTS), kind: any(C.KINDS) } : k === 3 ? { ...base, book: "personal", type: "income", source: any(C.SOURCES.personal), split: C.split(amt, pct), pct } : k === 4 ? { ...base, book: "business", type: "income", source: "connect", studio: "digital", fee: Math.floor(amt / 50) } : k === 5 ? { ...base, book: "business", type: "expense", cat: any(C.CATS.business), studio: any(C.STUDIO) } : k === 6 ? { ...base, book: "business", type: "pay" } : (b => ({ ...base, book: b, type: "move", what: any(C.MOVES[b]), pot: b === "personal" ? "savings" : undefined, acct: "arkesel", plat: "edupro" }))(rnd(2) ? "personal" : "business"));
}
const { state, years } = saved(all), today = "2028-02-20";

test("every report equals a fresh count of its entries, to the pesewa", () => {
  for (const book of ["personal", "business"]) for (const period of [...R.periods("2027-01-01", today).months, "2027", "2028"]) {
    const r = R.report({ state, years, book, period, start: "2027-01-01", today }), rows = R.entryRows(all.filter(e => e.date.startsWith(period)), book), at = h => rows[0].indexOf(h), sum = h => rows.slice(1).reduce((t, x) => t + (x[at(h)] === "" ? 0 : Math.round(Number(x[at(h)]) * 100)), 0), t = (l, k = "now") => l.reduce((n, x) => n + x[k], 0);
    assert.equal(sum("In (GHS)"), r.in.now, `${book} ${period} in`); assert.equal(sum("Out (GHS)"), r.out.now, `${book} ${period} out`);
    assert.equal(t(r.income), r.in.now); assert.equal(t(r.spending), r.out.now); assert.equal(r.profit.now, r.in.now - r.out.now);
    if (book === "personal") assert.equal(t(r.kinds), r.out.now); else { assert.equal(t(r.studios, "in"), r.in.now); assert.equal(t(r.studios, "out"), r.out.now); }
    if (r.yearly) { assert.equal(t(r.months, "in"), r.in.now); assert.equal(t(r.months, "out"), r.out.now); }
    assert.equal(rows.length - 1, all.filter(e => e.book === book && !e.deleted && e.date.startsWith(period)).length);
  }
});
test("business and personal never mix, and a month shows the month before", () => {
  const s = saved([spend("food", 1000, "2027-01-05"), spend("food", 300, "2027-02-05"), { book: "business", type: "expense", cat: "sms", studio: "digital", amt: 7777, date: "2027-02-06", note: "" }]), p = R.report({ ...s, book: "personal", period: "2027-02", today: "2027-02-10" }), b = R.report({ ...s, book: "business", period: "2027-02", today: "2027-02-10" });
  assert.deepEqual(p.out, { now: 300, was: 1000 }); assert.deepEqual(b.out, { now: 7777, was: 0 }); assert.doesNotMatch(R.toCsv(R.summaryRows(p)), /77\.77/);
  assert.equal(R.report({ ...s, book: "personal", period: "2027-01", today: "2027-02-10" }).out.was, null); assert.deepEqual(R.periods("2027-01-01", "2026-12-30").months, []);
});
test("CSV files: no formulas, quotes kept, negative amounts stay numbers", () => {
  const t = R.toCsv([["a", "=1+1", 'say "hi", ok', "-5.00", "-x", "@x"]]); assert.equal(t, "\ufeffa,'=1+1,\"say \"\"hi\"\", ok\",-5.00,'-x,'@x\r\n");
});

test("a budget warns at exactly 80% and 100%, once each, and again next month, without an amount", () => {
  const st = { budgets: { personal: { food: [{ from: "2027-01", amt: 9999 }] } } }, ids = (amt, day = "2027-01-15") => reminders({ state: st, years: saved([spend("food", amt, day)]).years, today: day }).filter(r => /budget/.test(r.id));
  assert.equal(ids(7999).length, 0); assert.equal(ids(8000)[0].id, "fx-budget-personal-food-2027-01-80"); assert.equal(ids(9998)[0].id, "fx-budget-personal-food-2027-01-80"); assert.equal(ids(9999)[0].id, "fx-budget-personal-food-2027-01-100"); assert.equal(ids(20000)[0].id, "fx-budget-personal-food-2027-01-100");
  assert.equal(ids(8000, "2027-02-03")[0].id, "fx-budget-personal-food-2027-02-80"); assert.equal(ids(9999)[0].title, "Food is at 100% of its January budget"); assert.equal(ids(12000)[0].title, "Food is over its January budget");
  for (const r of [...ids(8000), ...ids(12000)]) assert.doesNotMatch(`${r.title} ${r.detail}`, /GH₵|99\.99|\d\.\d/);
});
test("a new limit keeps earlier months, and giving has one limit", () => {
  const put = (s, ...a) => { const p = B.budgetPatch(s, ...a); return { ...s, limits: { ...s.limits, ...p.limits }, budgets: { ...s.budgets, [a[0]]: { ...s.budgets?.[a[0]], ...p.budgets[a[0]] } } }; };
  let s = put({}, "business", "sms", 5000, "2027-01"); s = put(s, "business", "sms", 8000, "2027-03"); s = put(s, "business", "sms", 9000, "2027-03"); s = put(s, "business", "sms", 0, "2027-05");
  assert.deepEqual(["2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-09"].map(m => B.limitOn(s, "business", "sms", m)), [0, 5000, 5000, 9000, 9000, 0, 0]);
  let g = { limits: { give: 15000, lend: 1 } }; assert.equal(B.limitOn(g, "personal", "family", "2027-01"), 15000); g = put(g, "personal", "family", 20000, "2027-04");
  assert.equal(g.limits.give, 20000); assert.equal(g.limits.lend, 1); assert.equal(B.limitOn(g, "personal", "family", "2027-03"), 15000); assert.equal(B.limitOn(g, "personal", "family", "2027-04"), 20000);
  assert.ok(!B.budgetCats("personal").includes("interest"));
});
test("a limit is suggested only after a full month", () => {
  const y = saved([spend("food", 20100, "2027-01-20"), spend("food", 30000, "2027-02-10")]).years;
  assert.equal(B.suggest(y, "personal", "food", "2027-01"), null); assert.deepEqual(B.suggest(y, "personal", "food", "2027-02"), { months: 1, avg: 20100, amt: 20500 }); assert.deepEqual(B.suggest(y, "personal", "food", "2027-03"), { months: 2, avg: 25050, amt: 25500 });
});

const read = (rows, o = {}) => M.readFile(M.template() + rows.join("\n"), { today: "2027-01-15", ...o }), st = f => f.rows.map(r => r.status).join(" ");
test("reads dates, amounts and names, and says what is wrong", () => {
  const f = read(["2027-01-05,GH₵ 12.50,personal,Food,,,rice", "5/1/2027,1;250,personal,Food", "31/2/2027,5,personal,Food", "16/1/2027,5,personal,Food", "6 Jan 2027,0,personal,Food", "6/1/2027,5,personal,Snacks", "6/1/2027,5,,Transport", "6/1/2027,\"25,50\",personal,Food", "6/1/2027,-5,personal,Food", "6/1/2027,4,,Tithe", "6/1/2027,4,personal,food,savings,want", "6/1/2027,4,personal,food,bank"]);
  assert.equal(st(f), "ready fix fix fix fix fix fix fix fix ready ready fix"); assert.deepEqual(f.rows[0].entry, { book: "personal", type: "expense", amt: 1250, date: "2027-01-05", cat: "food", note: "rice", pot: "living", kind: "need" });
  assert.match(f.rows[2].why, /isn't a date/); assert.match(f.rows[3].why, /future/); assert.match(f.rows[6].why, /Business or personal/); assert.match(f.rows[7].why, /full stop/); assert.equal(f.rows[9].entry.pot, "tithe"); assert.equal(f.rows[10].entry.pot, "savings"); assert.equal(f.rows[10].entry.kind, "want");
  assert.throws(() => M.readFile("a,b\n1,2"), /Missing: Date, Amount, Category/); assert.throws(() => M.readFile(""), /empty/); assert.throws(() => read(Array(301).fill("2027-01-05,1,personal,food")), /up to 300/); assert.throws(() => M.readFile(M.template()), /no rows/);
});
test("semicolons, tabs, quotes and month-first dates", () => {
  const f = M.readFile('Date;Amount;Category;Note;Business or personal\r\n1/13/2027;5;Food;"two\nlines; ok";me\r\n', { today: "2027-01-15" }); assert.equal(f.order, false); assert.equal(f.rows[0].entry.date, "2027-01-13"); assert.equal(f.rows[0].entry.note, "two\nlines; ok");
  const a = read(["5/1/2027,5,personal,Food"]); assert.equal(a.order, null); assert.equal(a.rows[0].entry.date, "2027-01-05"); assert.equal(read(["1/5/2027,5,personal,Food"], { monthFirst: true }).rows[0].entry.date, "2027-01-05");
});
test("rows from before the start are never ready, only added up", () => {
  const f = read(["20/12/2026,5,personal,Food", "22/12/2026,7.5,personal,Food", "21/12/2026,3,business,Transport", "1/1/2027,2,personal,Food"]); assert.equal(st(f), "early early early ready");
  const e = M.early(f.rows); assert.equal(e.count, 3); assert.equal(e.days, 3); assert.deepEqual(e.rows.map(r => [r.book, r.cat, r.amt]), [["personal", "food", 1250], ["business", "transport", 300]]); assert.deepEqual(M.impact(f.rows.filter(r => r.on)), { living: -200 });
});
test("duplicates: an entry already saved, the same file again, and twice in one file", () => {
  const rows = ["5/1/2027,5,personal,Food", "6/1/2027,6,personal,Food", "7/1/2027,7,personal,Food", "7/1/2027,7,personal,Food"], f = read(rows), one = { id: "x", ...spend("food", 500, "2027-01-05") };
  const c = M.compare(f, [one]); assert.equal(st(c), "copy ready ready ready"); assert.equal(c.rows[0].on, false); assert.match(c.rows[2].why, /more than once/); assert.equal(st(M.compare(f, [{ ...one, deleted: true }])), "ready ready ready ready");
  assert.equal(read(rows).hash, f.hash); assert.notEqual(read(rows.slice(1)).hash, f.hash); assert.equal(st(M.compare(read(rows), [{ ...one, id: M.idOf(f.hash, 3), amt: 1 }], new Set([2]))), "done done ready ready");
  for (const n of [2, 301]) assert.match(M.idOf(f.hash, n), /^[A-Za-z0-9_-]{1,40}$/);
});
