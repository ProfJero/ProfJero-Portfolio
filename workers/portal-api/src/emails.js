// Which emails a client should get about a record, and their wording. Pure functions, like messages.js.
import { computeTotals, isRefund, money, fmtDay, paidWith, ONLINE_FEE_PCT } from "../../../shared/assets/js/invoice-doc.js";
import { orderTitle } from "../../../shared/assets/js/utils.js";
import { CONTACT } from "../../../shared/assets/js/config.js";
import { firstNameOf } from "../../../shared/assets/js/leads.js";
import { isoDay } from "./messages.js";

const keyPart = t => String(t).replace(/[^A-Za-z0-9-]/g, "");
const first = r => String(r.clientName || r.name || "").trim().split(/\s+/)[0] || "there";

/** [{ key, subject, text, rows, button }]. Each key is sent once ever per record. `site` is the Hub's address. */
export function dueEmails(collection, r, { site, id = r.id, today = isoDay() } = {}) {
  const recent = d => String(d || today) >= isoDay(Date.parse(today) - 7 * 864e5);   // older records edited later don't count
  const link = extra => `${site}/invoice/?id=${encodeURIComponent(id)}${extra || ""}`;
  const mail = (key, subject, lines, rows, label, url) => ({
    key, subject, rows, button: { label, url },
    text: [`Hello ${first(r)},`, ...lines].filter(Boolean).join("\n\n"),
    foot: [`Questions? Reply to this email or WhatsApp ${CONTACT.phone}.`, r.uid ? `You can switch these emails off in your client portal: Profile, then Notifications. ${site}/portal/` : ""].filter(Boolean).join("\n\n")
  });
  if (collection === "orders" && r.status === "quoted" && Number(r.quoteAmount) > 0)
    return [mail(`quoted-${keyPart(Number(r.quoteAmount).toFixed(2).replace(".", "-"))}`, `Your quote is ready: ${r.ref || id}`,
      ["Your quote from ProfJero Hub is ready. You can approve or decline it in your client portal.", r.quoteNote && String(r.quoteNote).slice(0, 2000)],
      [["Quote for", orderTitle(r)], ["Reference", r.ref || id], ["Amount", money(r.quoteAmount)]], "Review your quote", `${site}/portal/#/orders`)];
  if (collection !== "invoices" || ["draft", "void", "converted"].includes(r.status)) return [];
  const t = computeTotals(r), n = r.number || "";
  if (r.kind === "quote") return r.status === "sent" && recent(r.issueDate)
    ? [mail("issued", `Your quotation ${n} is ready`, ["Your quotation from ProfJero Hub is ready."], [["Quotation", n], ["Total", money(t.total)], ...(r.dueDate ? [["Valid until", fmtDay(r.dueDate)]] : [])], "View your quotation", link())] : [];
  const list = r.payments || [], out = [];
  if (r.status === "sent" && !list.length && recent(r.issueDate))
    out.push(mail("issued", `Invoice ${n} from ProfJero Hub: ${money(t.balance)}`, ["Here is your invoice from ProfJero Hub. Open it to see the details, save it as a PDF, or pay."],
      [["Invoice", n], ...(r.subject ? [["For", r.subject]] : []), ["Amount due", money(t.balance)], ...(r.dueDate ? [["Due", r.terms === "receipt" ? "On receipt" : fmtDay(r.dueDate)]] : [])], "View your invoice", link()));
  const last = list.filter(p => !isRefund(p)).at(-1);
  if (last && recent(last.date) && !list.some(p => p.refundOf && p.refundOf === last.id)) {
    const fee = Number(last.fee) || 0;
    out.push(mail(`paid-${keyPart(last.id || last.reference || list.length)}`, `Receipt: ${money(last.amount)} for invoice ${n}`,
      [`Thank you! We've received your payment of ${money(last.amount)} for invoice ${n}.`, t.balance <= 0 && "Your invoice is now paid in full."],
      [["Date paid", fmtDay(last.date)], ["Paid with", paidWith(last)], ...(last.reference ? [["Reference", last.reference]] : []),
        ...(fee ? [[`Online payment fee (${ONLINE_FEE_PCT}%)`, money(fee)], ["Total charged", money(last.amount + fee)]] : []),
        ["Invoice total", money(t.total)], ["Paid so far", money(t.paid)], ["Left to pay", money(t.balance)]],
      last.id ? "View and download your receipt" : "View your invoice", link(last.id ? `&receipt=${encodeURIComponent(last.id)}` : "")));
  }
  for (const p of list.filter(p => isRefund(p) && recent(p.date)))
    out.push(mail(`refund-${keyPart(p.id || p.date)}`, `Refund completed for invoice ${n}`,
      [`Your refund for invoice ${n} is complete. Depending on your bank or network, it can take a little longer to show in your account.`],
      [["Refunded", money(p.charged || -p.amount)], ["Date", fmtDay(p.date)], ...(p.reference ? [["Payment reference", p.reference]] : []), ["Paid so far", money(t.paid)]], "View your invoice", link()));
  return out;
}

/** Sent once to a new account. */
export const welcomeEmail = (u, site) => ({
  key: "welcome", subject: "Welcome to ProfJero Hub", rows: [],
  text: [`Hello ${firstNameOf(u) || "there"},`, "Thank you for creating an account with ProfJero Hub. Your client portal keeps your bookings, quotes, projects, invoices and messages in one place.", "Here are three easy ways to start:"].join("\n\n"),
  button: { label: "Book a free consultation", url: `${site}/booking/` },
  links: [{ label: "Request a quote", url: `${site}/portal/#/orders/new` }, { label: "Message us", url: `${site}/portal/#/messages` }],
  foot: `Please also confirm your email address with the separate message we sent you, if you haven't yet.\n\nQuestions? Reply to this email or WhatsApp ${CONTACT.phone}.\n\nYou can switch these emails off in your client portal: Profile, then Notifications. ${site}/portal/`
});
