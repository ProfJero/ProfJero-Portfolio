// Public invoice / quotation page: /invoice/?id=<id>. The id is long and random, so
// the link works like a hosted invoice page. Shows the document, lets the client pay online,
// print or save a PDF, and tells the admin it was opened.
//   &receipt=<payment id>  shows the receipt for one payment
//   &pay=<reference>       back from Paystack: confirm the payment (removed from the address at once)
import { updateBiz } from "./contact.js";
import { $, initTheme } from "./ui.js";
import { firebase } from "./store.js";
import { renderInvoiceDoc, renderReceiptDoc, paidWith, displayStatus, computeTotals, money, fmtDay, isRefund } from "./invoice-doc.js";
import { esc } from "./utils.js";
import { canPayOnline, openPay, confirmPayment, demoRefunds, owes } from "./pay.js";
import { isDemo } from "./preview.js";
import { canAsk } from "./client-push.js";

initTheme();
const root = $("#inv-root"), params = new URLSearchParams(location.search);
const id = params.get("id") || "", reference = params.get("pay") || "";
if (["pay", "trxref", "reference"].some(k => params.has(k))) history.replaceState(null, "", `/invoice/?id=${encodeURIComponent(id)}`);

const fail = (title, text) => {
  root.innerHTML = `<div class="inv-msg"><i class="fa-regular fa-file-lines"></i><h1>${esc(title)}</h1><p>${esc(text)}</p><a class="btn btn-primary" href="/portal/#/invoices">Open the client portal</a></div>`;
};
const receiptLink = p => `/invoice/?id=${encodeURIComponent(id)}&receipt=${encodeURIComponent(p.id)}`;

(async () => {
  if (!/^inv_[A-Za-z0-9]{20}$/.test(id)) return fail("Invoice link not valid", "Please check the link you received, or sign in to the client portal to see your invoices.");
  const fb = await firebase();
  let inv, biz = {}, payOn = false, note = "";
  const load = async () => { const s = await fb.getDoc(fb.doc(fb.db, "invoices", id)); inv = s.exists() ? { id, ...s.data() } : null; };
  try {
    const [, b] = await Promise.all([load(), fb.getDoc(fb.doc(fb.db, "settings", "invoice")).catch(() => null)]);
    if (!inv) return fail("Invoice not found", "This invoice may have been withdrawn. Please contact us if you think this is a mistake.");
    biz = updateBiz(b?.exists() ? b.data() : {});
  } catch { return fail("Invoice not available", "This invoice isn't available yet. Please contact us if you were expecting one."); }

  const test = isDemo() ? `<div class="inv-banner no-print"><i class="fa-solid fa-flask"></i> Test account with made-up data. No real money moves.</div>` : "";
  $("#inv-actions").hidden = false;
  $("#inv-print").addEventListener("click", () => window.print());

  const receipt = params.get("receipt") && (inv.payments || []).find(p => p.id === params.get("receipt"));
  if (receipt) {
    document.title = `Receipt for ${inv.number} — ${biz.businessName || "ProfJero Hub"}`;
    root.innerHTML = `${test}<div class="inv-due no-print"><span>Receipt for ${esc(inv.number)}</span><a class="btn btn-ghost btn-sm" href="/invoice/?id=${encodeURIComponent(id)}"><i class="fa-solid fa-arrow-left"></i> Back to the invoice</a></div>` + renderReceiptDoc(inv, receipt, biz, { origin: location.origin });
    return;
  }

  const paint = () => {
    const quote = inv.kind === "quote", st = displayStatus(inv), t = computeTotals(inv);
    document.title = `${quote ? "Quotation" : "Invoice"} ${inv.number} — ${biz.businessName || "ProfJero Hub"}`;
    const banner = st === "paid" ? `<div class="inv-banner ok no-print"><i class="fa-solid fa-circle-check"></i> Paid in full. Thank you!</div>`
      : st === "overdue" ? `<div class="inv-banner bad no-print"><i class="fa-solid fa-triangle-exclamation"></i> This invoice was due on ${fmtDay(inv.dueDate)}. Balance: <b>${money(t.balance)}</b></div>`
      : st === "void" ? `<div class="inv-banner no-print"><i class="fa-solid fa-ban"></i> This ${quote ? "quotation" : "invoice"} has been cancelled.</div>`
      : owes(inv) ? `<div class="inv-banner no-print"><i class="fa-regular fa-clock"></i> <b>${money(t.balance)}</b> due ${inv.terms === "receipt" ? "on receipt" : `by ${fmtDay(inv.dueDate)}`}.</div>` : "";
    const due = owes(inv) ? `<div class="inv-due no-print"><span>Paid <b>${money(t.paid)}</b> of ${money(t.total)}</span><span>Left to pay <b>${money(t.balance)}</b></span><div class="inv-due-btns">${payOn ? `<button type="button" class="btn btn-primary btn-sm" id="inv-pay"><i class="fa-solid fa-lock"></i> Pay now</button>` : ""}<a class="btn btn-ghost btn-sm" href="/portal/#/invoices/${id}"><i class="fa-solid fa-mobile-screen"></i> I've paid by MoMo</a></div></div>` : "";
    const paid = !quote && inv.payments?.length ? `<ul class="inv-paid no-print" aria-label="Payments">${inv.payments.map(p => `<li><span><b>${isRefund(p) ? "− " : ""}${money(Math.abs(p.amount))}</b> ${fmtDay(p.date)} · ${esc(paidWith(p))}</span>${p.id && !isRefund(p) ? `<a href="${receiptLink(p)}"><i class="fa-solid fa-receipt"></i> Receipt</a>` : ""}</li>`).join("")}</ul>` : "";
    root.innerHTML = test + `<div id="pay-note" role="status">${note}</div>` + (note && st === "paid" ? "" : banner) + due + paid + renderInvoiceDoc(inv, biz, { origin: location.origin });
    if ($("#inv-pay")) $("#inv-pay").onclick = () => openPay(inv);
  };
  const say = (cls, icon, html) => { note = `<div class="inv-banner ${cls} no-print"><i class="fa-solid ${icon}"></i> ${html}</div>`; paint(); };

  if (/^HUB-[A-Za-z0-9-]{8,60}$/.test(reference)) {
    say("", "fa-spinner fa-spin", "Confirming your payment. If you used Mobile Money, approve the prompt on your phone.");
    const state = await confirmPayment(fb, id, reference);
    await load().catch(() => { });
    const p = (inv.payments || []).find(x => x.id === reference);
    if (state === "paid" && p) say("ok", "fa-circle-check", `Payment received: <b>${money(p.amount)}</b>. Thank you! <a href="${receiptLink(p)}">View and download your receipt</a>${canAsk() && (isDemo() || fb.auth.currentUser && !fb.auth.currentUser.isAnonymous) ? `<br><a href="/portal/#/profile/notifications"><i class="fa-regular fa-bell" aria-hidden="true"></i> Get told about your next invoice or payment</a>` : ""}`);
    else if (state === "failed") say("bad", "fa-circle-xmark", "That payment didn't go through. Nothing was added to your invoice. Please try again.");
    else if (state === "review") say("", "fa-magnifying-glass", `We've received something from Paystack and are checking it. Please don't pay again. Your reference is <b>${esc(reference)}</b>.`);
    else say("", "fa-clock", `We haven't had confirmation yet. If money left your account, please don't pay again: this page updates once Paystack confirms it. Your reference is <b>${esc(reference)}</b>.`);
  }
  paint();
  if (isDemo() && await demoRefunds(fb, inv)) { await load(); paint(); }
  canPayOnline().then(v => { if (v !== payOn) { payOn = v; paint(); } });
  // Let the admin know it was opened (once per browser session).
  try {
    if (!sessionStorage.getItem(`pj_inv_seen_${id}`)) {
      await fb.updateDoc(fb.doc(fb.db, "invoices", id), { viewedAt: fb.serverTimestamp(), viewCount: (inv.viewCount || 0) + 1 });
      sessionStorage.setItem(`pj_inv_seen_${id}`, "1");
    }
  } catch { }
})();
