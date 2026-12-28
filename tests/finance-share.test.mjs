// Loan references, repayment requests, receipts and the receipt page.   npm run test:finance
import test from "node:test"; import assert from "node:assert/strict";
import * as S from "../sites/portfolio/public/admin/js/finance-share.js";
import { loanView } from "../sites/portfolio/public/admin/js/finance-items.js";
const D = { tithe: 10, living: 40, savings: 30, growth: 20 };
const loan = (o = {}) => ({ id: "k1", kind: "loan", dir: "out", book: "personal", person: "Kojo", phone: "024 123 4567", ref: "PJP-2703-001", amt: 120000, date: "2027-03-10", pot: "savings", type: "flat", rate: 500, per: "month", term: 6, pays: [], pen: { type: "fixed", amt: 1000, grace: 5 }, terms: "SECRET TERMS", ...o });
const pay = (id, date, amt, o = {}) => ({ id, date, amt, at: 1, pot: "savings", pct: D, note: "SECRET NOTE", ...o }), P = { number: "024 999 8888", name: "My Name" };

test("references: source, month, numbering", () => {
  const u = {}, give = l => { const r = S.nextRef(l, u); u[r.group] = r.n; assert.match(r.ref, S.REF); return r.ref; };
  assert.equal(give(loan({ date: "2026-01-05" })), "PJP-2601-001"); assert.equal(give(loan({ dir: "biz", date: "2026-01-09" })), "PJO-2601-001"); assert.equal(give(loan({ dir: "adv", date: "2026-01-09" })), "PJO-2601-002");
  assert.equal(give(loan({ dir: "in", date: "2026-01-31" })), "PJP-2601-002"); assert.equal(give(loan({ date: "2026-02-01" })), "PJP-2602-001"); u.B2602 = 2; assert.equal(give(loan({ book: "business", date: "2026-02-03" })), "PJB-2602-003");
  u.P2602 = 999; assert.equal(give(loan({ date: "2026-02-03" })), "PJP-2602-1000");
});
test("search by reference or name, however it is typed", () => { const l = loan(); for (const q of ["PJP-2703-001", "pjp2703", "2703-001", "kojo", " PJP 2703 001 ", ""]) assert.ok(S.matches(l, q), q); assert.ok(!S.matches(l, "PJO")); assert.ok(!S.matches({ dir: "biz", ref: "PJO-2703-001" }, "kojo")); });
test("phone numbers and links", () => {
  for (const n of ["024 123 4567", "+233 24 123 4567", "233241234567", "00233241234567"]) assert.equal(S.phoneOf(n), "233241234567", n); for (const n of ["", "12", "abc"]) assert.equal(S.phoneOf(n), "");
  assert.equal(S.waUrl("", "a b&c"), "https://wa.me/?text=a%20b%26c"); assert.match(S.smsUrl("0241234567", "GH₵ 5.00"), /^sms:\+233241234567\?&body=GHS%205\.00$/); assert.match(S.smsUrl("", "x"), /^sms:\?&body=x$/);
});
test("a request asks for what is due: next, today, late, several late, and with a penalty", () => {
  const t = (today, l = loan(), o = {}) => S.requestText(l, { pay: P, today, ...o });
  const a = t("2027-04-01"); assert.match(a, /Hello Kojo, .*GH₵ 260\.00 is due on 10 April 2027\./); assert.match(a, /024 999 8888 \(My Name\), with the reference PJP-2703-001/); assert.doesNotMatch(a, /penalt|055 136|Paystack|http/i);
  assert.match(t("2027-04-10"), /due today, 10 April 2027/); assert.match(t("2027-04-12"), /260\.00 was due on 10 April/);
  assert.match(t("2027-04-20"), /270\.00 was due on 10 April 2027\. This includes GH₵ 10\.00 in late penalties/); assert.match(t("2027-05-12"), /530\.00 are overdue\. The first was due on 10 April/);
  const all = S.owing(loan(), "2027-05-12").all.amt; assert.equal(all, loanView(loan(), "2027-05-12").owed.total); assert.match(t("2027-05-12", loan(), { what: "all" }), /settle your loan today/);
  assert.equal(t("2027-04-20", loan({ type: "none", term: 0, due: "2027-04-10", pen: { type: "none", grace: 0 }, pays: [pay("a", "2027-04-01", 120000)] })), "");
});
test("a receipt shows the loan as it stood after that repayment", () => {
  const l = loan({ pays: [pay("a", "2027-04-10", 26000, { how: "momo", txn: "TX1" }), pay("b", "2027-05-10", 20000, { how: "cash" })] }), a = S.receiptText(l, "a"), b = S.receiptText(l, "b", { link: "https://x/#t" });
  assert.match(a, /260\.00 on 10 April 2027 \(MoMo, transaction ID TX1\)/); assert.match(a, /Balance left: GH₵ 1,300\.00\nNext payment: GH₵ 260\.00, due 10 May 2027/); assert.doesNotMatch(a, /http|SECRET/);
  assert.match(b, /\(Cash\)/); assert.match(b, /Balance left: GH₵ 1,100\.00\nNext payment: GH₵ 60\.00, due 10 May/); assert.match(b, /receipt page: https:\/\/x\/#t/);
  assert.match(S.receiptText(loan({ type: "none", term: 0, due: "2027-05-10", pays: [pay("a", "2027-04-01", 120000)] }), "a"), /Balance left: GH₵ 0\.00\nYour loan is fully repaid/);
});
test("the receipt page holds only the repayment summary", () => {
  const l = loan({ sms: true, link: "x", log: [{ at: 1 }], pays: [pay("a", "2027-04-10", 26000, { how: "momo", txn: "TX1" }), pay("w", "2027-04-10", 100, { waive: true })] }), r = S.publicReceipt(l, "2027-04-20"), s = JSON.stringify(r);
  assert.deepEqual(Object.keys(r).sort(), ["amt", "changes", "day", "left", "next", "pays", "person", "ref", "repaid", "state"]); assert.deepEqual(r.pays, [{ date: "2027-04-10", amt: 26000, how: "MoMo" }]);
  assert.doesNotMatch(s, /SECRET|savings|024|TX1|rate|pct/); assert.equal(r.left, loanView(l, "2027-04-20").all); assert.equal(S.publicReceipt({ ...l, off: { date: "2027-04-15" } }, "2027-04-20").state, "Closed");
});
test("link tokens: 32 characters, all different", () => { const s = new Set(Array.from({ length: 500 }, S.newToken)); assert.equal(s.size, 500); for (const t of s) assert.match(t, /^[A-Za-z0-9]{32}$/); });
