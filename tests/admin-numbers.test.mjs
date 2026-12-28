// node --test tests/admin-numbers.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { visitStats, visitDays, compare, testFilter, moneyRows, total, businessStats, yearReport, reportCsv, studioOf, topPages } from "../sites/portfolio/public/admin/js/numbers.js";
import { computeTotals } from "../shared/assets/js/invoice-doc.js";

const today = "2026-12-28", D = visitDays(today);
const daily = Object.fromEntries(D.map((d, i) => [d, i < 7 ? 8 : 90]));   // a quiet week, then a busy one

test("visits: the four figures always add up", () => {
  const v = visitStats({ daily, totals: [346, 500], firstDay: "2026-01-01", today });
  assert.equal(v.today, 90); assert.equal(v.week, 630); assert.equal(v.fortnight, 6 * 8 + 8 * 90); assert.equal(v.all, 846);
  assert.ok(v.today <= v.week && v.week <= v.fortnight && v.fortnight <= v.all);
  assert.equal(v.series.length, 14); assert.equal(v.series.at(-1).date, today); assert.equal(v.series.reduce((t, d) => t + d.visits, 0), v.fortnight);
});
test("visits: the bug from the brief can't come back", () => {
  // 346 was the portfolio alone; the week and the chart counted both websites.
  const v = visitStats({ daily: { [today]: 657, [D[3]]: 57 }, totals: [346], firstDay: D[3], today });
  assert.ok(v.all >= v.fortnight && v.fortnight >= v.week); assert.equal(v.trend.pct, null);
});
test("visits: weeks are compared whole, without today", () => {
  const v = visitStats({ daily: { ...daily, [today]: 0 }, totals: [], firstDay: "2026-01-01", today });
  assert.equal(v.fullWeek, 630); assert.equal(v.weekBefore, 56); assert.deepEqual(v.trend, { kind: "up", pct: null });
});
test("comparisons: fair or hidden", () => {
  assert.deepEqual(compare(120, 100), { kind: "up", pct: 20 }); assert.deepEqual(compare(80, 100), { kind: "down", pct: 20 }); assert.deepEqual(compare(100, 100), { kind: "same", pct: 0 });
  assert.deepEqual(compare(657, 3, { least: 20 }), { kind: "new", pct: null }); assert.deepEqual(compare(10, 0), { kind: "new", pct: null }); assert.deepEqual(compare(0, 0), { kind: "none", pct: null });
  assert.deepEqual(compare(500, 400, { complete: false }), { kind: "none", pct: null });
});
test("top pages", () => assert.deepEqual(topPages([{ path: "/a", visits: 1 }, { path: "/b", visits: 9 }, { visits: 99 }], 1), [{ path: "/b", visits: 9 }]));

const pay = (amount, date, method = "momo", o = {}) => ({ amount, date, method, ...o });
const inv = o => ({ kind: "invoice", status: "paid", email: "a@x.co", clientName: "Ama", items: [{ description: "Business website", qty: 1, rate: 1 }], payments: [], total: 0, amountPaid: 0, issueDate: today, ...o });
const INV = [
  inv({ id: "1", total: 1000, amountPaid: 1000, payments: [pay(500, "2026-12-02"), pay(500, "2026-12-20", "paystack")] }),
  inv({ id: "2", status: "partial", total: 800, amountPaid: 200, dueDate: "2026-12-10", payments: [pay(200, "2026-11-10", "cash")], items: [{ description: "Mugs", unit: "pcs", qty: 9, rate: 1 }], clientName: "=Kofi" }),
  inv({ id: "3", status: "sent", total: 300, dueDate: today }),
  inv({ id: "4", payments: [pay(400, "2026-12-05", "paystack"), pay(-400, "2026-12-06", "paystack", { kind: "refund" })], status: "sent", total: 400, amountPaid: 0, dueDate: "2027-01-10" }),
  inv({ id: "5", payments: [pay(100, "2025-12-28"), pay(50, "2025-12-29")], total: 150, amountPaid: 150 }),
  inv({ id: "t1", test: true, status: "partial", total: 1.98, amountPaid: .99, dueDate: "2026-12-01", payments: [pay(.99, "2026-12-27", "paystack")] }),
  inv({ id: "t2", email: "Me@Test.co", status: "sent", total: 5000, dueDate: "2026-01-01", payments: [pay(9999, "2026-12-01")] }),
  inv({ id: "p", payments: [pay(77, "2026-12-03", "momo", { test: true })] }),
  inv({ id: "d", status: "draft", total: 9000 }), inv({ id: "v", status: "void", total: 600 }),
  inv({ id: "q1", kind: "quote", status: "converted", createdAt: "2026-12-01" }), inv({ id: "q2", kind: "quote", status: "sent", createdAt: "2026-12-01" }), inv({ id: "q3", kind: "quote", status: "declined", createdAt: "2026-06-01" }), inv({ id: "q4", kind: "quote", status: "sent", createdAt: "2026-12-01", test: true })
];
const accounts = ["me@test.co"], S = o => businessStats({ invoices: INV, accounts, today, ...o });

test("test records are left out of every figure", () => {
  const withThem = S(), without = S({ invoices: INV.filter(i => !i.id.startsWith("t") && i.id !== "p" && i.id !== "q4") });
  assert.deepEqual(withThem, without);
  const { isTest, real } = testFilter(accounts); assert.ok(isTest({ email: "ME@test.co " })); assert.ok(!isTest({ email: "" })); assert.equal(real([{ test: true }, {}]).length, 1);
  assert.deepEqual(yearReport(INV, 2026, { accounts, today }).sum.total, yearReport(INV.filter(i => !/^t|^p$/.test(i.id)), 2026, { today }).sum.total);
});
test("revenue, compared with the same days before", () => {
  const s = S(); assert.equal(s.month.value, 1000); assert.equal(s.month.before, 200); assert.equal(s.month.beforeTo, "2026-11-28");
  assert.equal(s.year.value, 1200); assert.equal(s.year.before, 100); assert.equal(s.year.beforeTo, "2025-12-28");
  assert.equal(businessStats({ invoices: [], today: "2026-03-31" }).month.beforeTo, "2026-02-28");
});
test("outstanding and overdue", () => {
  const s = S(); assert.deepEqual(s.outstanding, { value: 1300, count: 3 }); assert.deepEqual(s.overdue, { value: 600, count: 1 }, "an invoice due today isn't late yet");
});
test("online and manual payments add up to the month", () => { const s = S(); assert.deepEqual(s.methods, { online: 500, momo: 500, other: 0 }); assert.equal(s.methods.online + s.methods.momo + s.methods.other, s.month.value); });
test("quotes, projects, bookings and the waitlist", () => {
  const s = S({
    orders: [{ status: "requested", createdAt: "2026-12-20" }, { status: "quoted", createdAt: "2026-12-20" }, { status: "delivered", createdAt: "2026-11-01" }, { status: "declined", createdAt: "2026-11-01" }, { status: "approved", createdAt: "2026-12-20", email: "me@test.co" }],
    projects: [{ status: "active", stages: [{ name: "A", review: true }, { name: "B", review: true }, { name: "C", done: true, review: true }], approvals: { A: { decision: "approved" } } }, { status: "completed", stages: [{ name: "Z", review: true }] }, { status: "active", test: true }],
    bookings: [{ status: "confirmed", date: "2027-01-03", time: "09:00" }, { status: "pending", date: today, time: "10:00" }, { status: "confirmed", date: "2027-01-04" }, { status: "cancelled", date: today }, { status: "confirmed", date: "2026-12-27" }],
    waitlist: [{ studio: "ProfJero Nourish Studio" }, { studio: "Agro Studio" }, { studio: "Agro Studio", email: "me@test.co" }, { studio: "Agro Studio", status: "archived" }]
  });
  assert.deepEqual(s.quotes, { prepare: 1, waiting: 2, sent: 5, accepted: 2, share: 40 });
  assert.equal(s.projects.active, 1); assert.equal(s.projects.approvals.length, 1); assert.equal(s.projects.approvals[0].stage.name, "B");
  assert.equal(s.bookings.length, 2); assert.equal(s.bookings[0].date, today); assert.deepEqual(s.waitlist, { nourish: 1, agro: 1, all: 2 });
});
test("the yearly report adds up by month, studio and method", () => {
  const r = yearReport(INV, 2026, { accounts, today });
  assert.equal(r.sum.total, 1200); assert.equal(total(r.months.map(m => ({ date: "1", amount: m.total }))), 1200);
  assert.equal(r.sum.digital + r.sum.creative + r.sum.other, 1200); assert.equal(r.sum.by_online + r.sum.by_momo + r.sum.by_other, 1200);
  assert.equal(r.sum.received, 1600); assert.equal(r.sum.refunds, -400); assert.equal(r.sum.creative, 200); assert.equal(r.best.month, "2026-12"); assert.deepEqual(r.years, ["2026", "2025"]);
  const csv = reportCsv(r); assert.match(csv, /^\uFEFFProfJero Hub yearly report 2026 \(so far\)/); assert.match(csv, /Total 2026,1000,200,0,500,500,200,1600,-400,1200,4/); assert.match(csv, /'=Kofi,200/);
});
test("studios", () => { assert.equal(studioOf({ studio: "creative", projectId: "x" }), "creative"); assert.equal(studioOf({ projectId: "x" }), "digital"); assert.equal(studioOf({ items: [{ description: "Consulting" }] }), "other"); });
test("why INV-2026-0003 came to GH₵1.98", () => assert.equal(computeTotals({ items: [{ qty: 1.01, rate: 2 }], discount: { type: "percent", value: 2 } }).total, 1.98));
