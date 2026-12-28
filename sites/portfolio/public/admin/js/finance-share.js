// What a borrower may be told about their own loan: references, repayment requests, receipts, and the
// receipt page. Nothing here sends anything: the owner opens WhatsApp or SMS, or copies the text.
// Tested in tests/finance-share.test.mjs.
import { money, longDay, isoDay } from "./finance-core.js";
import { loanView } from "./finance-items.js";

export const HOW = { momo: "MoMo", cash: "Cash", bank: "Bank" };

// ---------- references: PJ + source + "-" + YYMM + "-" + number ----------
/** P = my own money, B = the business's money, O = between me and the business. */
export const sourceOf = l => ["biz", "adv"].includes(l.dir) ? "O" : l.book === "business" ? "B" : "P";
export const REF = /^PJ[PBO]-\d{2}(0[1-9]|1[0-2])-\d{3,4}$/;
/** The group a loan is numbered in, from the date it was made: "P2601". */
export const groupOf = l => `${sourceOf(l)}${l.date.slice(2, 4)}${l.date.slice(5, 7)}`;
/** `used` = the highest number ever given in each group. It only goes up, so a deleted loan's reference isn't given again. */
export function nextRef(l, used = {}) {
  const g = groupOf(l), n = (used[g] || 0) + 1;
  return { ref: `PJ${g[0]}-${g.slice(1)}-${String(n).padStart(3, "0")}`, group: g, n };
}
export const matches = (l, q) => { const t = q.trim().toLowerCase(), flat = x => String(x || "").toLowerCase().replace(/[\s-]/g, ""); return !t || flat(l.ref).includes(flat(t)) || String(l.person || "").toLowerCase().includes(t); };

// ---------- phone numbers and links ----------
/** "024 123 4567" or "+233 24…" → "233241234567". Empty when it can't be a phone number. */
export function phoneOf(t) {
  let n = String(t || "").replace(/[^\d+]/g, ""); if (/^0\d{9}$/.test(n)) n = `233${n.slice(1)}`; n = n.replace(/^\+|^00/, "");
  return /^[1-9]\d{8,14}$/.test(n) ? n : "";
}
export const waUrl = (phone, text) => `https://wa.me/${phoneOf(phone)}?text=${encodeURIComponent(text)}`;
/** The cedi sign turns a text into two or three, so SMS says GHS. "?&body=" is understood by Android and iPhone. */
export const smsText = t => t.replace(/GH₵\s?/g, "GHS ");
export const smsUrl = (phone, text) => `sms:${phoneOf(phone) ? `+${phoneOf(phone)}` : ""}?&body=${encodeURIComponent(smsText(text))}`;

// ---------- what to ask for ----------
/** { next: what is due now, or the next instalment; all: what would settle the loan today }. */
export function owing(l, today = isoDay()) {
  const v = loanView(l, today), due = v.schedule.filter(x => x.left && x.due <= today), first = due[0] || v.next, pen = v.owed.penalty;
  if (!v.open || !first) return null;
  const amt = Math.max(0, due.length ? due.reduce((t, x) => t + x.left, 0) : first.left) + pen;
  return { next: { amt, due: first.due, late: due.length > 0 && first.due < today, count: due.length, penalty: pen }, all: { amt: v.owed.total } };
}
export function requestText(l, { what = "next", pay, today = isoDay() }) {
  const o = owing(l, today); if (!o) return "";
  const n = o.next, many = n.count > 1, when = longDay(n.due);
  const ask = what === "all" ? `the full balance to settle your loan today is ${money(o.all.amt)}`
    : n.late ? many ? `your loan repayments of ${money(n.amt)} are overdue. The first was due on ${when}` : `your loan repayment of ${money(n.amt)} was due on ${when}`
    : `your loan repayment of ${money(n.amt)} is due ${n.due === today ? "today" : "on"}${n.due === today ? `, ${when}` : ` ${when}`}`;
  return `Hello ${l.person}, a friendly reminder: ${ask}.${what !== "all" && n.penalty ? ` This includes ${money(n.penalty)} in late penalties.` : ""}\n\nPlease pay by MoMo to ${pay.number} (${pay.name})${l.ref ? `, with the reference ${l.ref}` : ""}. If you have already paid, please ignore this message. Thank you.`;
}

// ---------- receipts ----------
const inOrder = l => l.pays.filter(p => !p.waive).sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0));
/** The loan as it stood right after one repayment. */
function after(l, pid) {
  const p = l.pays.find(x => x.id === pid), upTo = l.pays.filter(x => x.date < p.date || (x.date === p.date && (x.at || 0) <= (p.at || 0)));
  const { off, ...rest } = l; return { p, v: loanView({ ...rest, pays: upTo }, p.date) };
}
export function receiptText(l, pid, { link = "" } = {}) {
  const { p, v } = after(l, pid), how = [HOW[p.how], p.txn && `transaction ID ${p.txn}`].filter(Boolean).join(", ");
  return `Hello ${l.person}, thank you. I received your loan repayment of ${money(p.amt)} on ${longDay(p.date)}${how ? ` (${how})` : ""}.\n\n${l.ref ? `Reference: ${l.ref}\n` : ""}Balance left: ${money(v.all)}\n${v.open && v.next ? `Next payment: ${money(v.next.left + v.owed.penalty)}, due ${longDay(v.next.due)}` : "Your loan is fully repaid."}${link ? `\n\nYour receipt page: ${link}` : ""}`;
}
/** Everything the receipt page can show. Pots, notes, phone numbers, terms and how interest was counted stay out. */
export function publicReceipt(l, today = isoDay()) {
  const v = loanView(l, today), list = inOrder(l).filter(p => p.date <= today);
  return { ref: l.ref || "", person: String(l.person || "").slice(0, 80), amt: l.amt, repaid: v.repaid, left: v.all, day: today,
    next: v.open && v.next ? { amt: v.next.left + v.owed.penalty, due: v.next.due } : null,
    state: l.off ? "Closed" : v.open ? v.late.length ? "Overdue" : "Open" : "Fully repaid",
    changes: v.open && (["simple", "reducing", "compound"].includes(l.type) || !!(l.pen?.type && l.pen.type !== "none")),
    pays: list.slice(-150).reverse().map(p => ({ date: p.date, amt: p.amt, how: HOW[p.how] || "" })) };
}
/** 32 characters from 190 random bits: it can't be guessed. */
export function newToken() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789", out = [];
  while (out.length < 32) for (const b of crypto.getRandomValues(new Uint8Array(48))) if (b < 228 && out.length < 32) out.push(abc[b % 57]);
  return out.join("");
}
/** After the "#", so the secret part never reaches a server's log or another website. */
export const receiptUrl = (token, origin = globalThis.location?.origin || "") => `${origin}/loan-receipt/#${token}`;
