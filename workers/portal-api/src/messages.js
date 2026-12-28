// Which SMS is due for a record, and its wording. Pure functions, so they are easy to test.
// "GHS" is used instead of "GH₵": the cedi sign would cut an SMS from 160 to 70 characters.
import { computeTotals, money as cedis } from "../../../shared/assets/js/invoice-doc.js";
import { stageKey } from "../../../shared/assets/js/utils.js";
import { firstNameOf } from "../../../shared/assets/js/leads.js";

const PORTAL = "profjerohub.pages.dev/portal";
const GSM = /[^A-Za-z0-9 \n@$_!"#%&'()*+,\-./:;<=>?]/g;
const plain = (t, max) => { const s = String(t || "").replace(/[’‘]/g, "'").replace(/[–—]/g, "-").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(GSM, "").replace(/\s+/g, " ").trim(); return s.length > max ? s.slice(0, max - 2).replace(/[^A-Za-z0-9]+$/, "") + ".." : s; };
const money = n => `GHS ${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;
export const isoDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);   // Ghana is on UTC
const day = d => new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
const keyPart = t => String(t).replace(/[^A-Za-z0-9-]/g, "");
const slot = b => keyPart(`${b.date}T${b.time}`);

/** Ghana mobile number as 233XXXXXXXXX, or "" when it isn't one. Of several numbers in one box, the first that fits. */
export function ghanaNumber(phone) {
  for (const part of String(phone || "").split(/[\/,;|&]| or /i)) {
    const d = part.replace(/\D/g, "").replace(/^00/, "").replace(/^2330/, "233").replace(/^0(?=\d{9}$)/, "233").replace(/^(?=[25]\d{8}$)/, "233");
    if (/^233[25]\d{8}$/.test(d)) return d;
  }
  return "";
}

/**
 * Notices due for a record right now: [{ key, text, push }]. The key names the event, and each key is
 * sent once ever. `push` is the same event worded as a notification, for the ones clients get by push.
 * `sent` lists keys already used for this record.
 */
export function dueNotices(collection, r, { sent = [], today = isoDay() } = {}) {
  const ref = r.ref || r.number || "";
  if (collection === "bookings") {
    if (String(r.date) < today) return [];
    const what = plain(r.service, 40), when = `${day(r.date)}, ${r.time}`;
    if (r.status === "confirmed") {
      const moved = sent.some(k => k.startsWith("confirmed-") && k !== `confirmed-${slot(r)}`);
      return [{ key: `confirmed-${slot(r)}`, text: moved ? `ProfJero Hub: your booking has moved to ${when}. ${what}. Ref ${ref}.` : `ProfJero Hub: your booking is confirmed for ${when}. ${what}. Ref ${ref}.` }];
    }
    if (r.status === "cancelled") return [{ key: "cancelled", text: `ProfJero Hub: your booking for ${when} is cancelled. ${what}. Ref ${ref}.` }];
  }
  if (collection === "orders" && r.status === "quoted" && Number(r.quoteAmount) > 0)
    return [{ key: `quoted-${keyPart(Number(r.quoteAmount).toFixed(2).replace(".", "-"))}`, text: `ProfJero Hub: your quote for ${plain(r.product, 40)} is ready: ${money(r.quoteAmount)}. Review it at ${PORTAL} Ref ${ref}.` }];
  if (collection === "invoices" && r.kind !== "quote" && !["draft", "void", "converted"].includes(r.status)) {
    const t = computeTotals(r), out = [];
    // Older invoices edited later don't count as newly issued.
    if (r.status === "sent" && !r.payments?.length && String(r.issueDate || "") >= isoDay(Date.parse(today) - 7 * 864e5))
      out.push({ key: "issued", text: `ProfJero: invoice ${ref} for ${money(t.balance)} is ready${r.dueDate ? `, due ${day(r.dueDate)}` : ""}. View it at ${PORTAL}`,
        push: { type: "invoice", title: `Invoice ${ref} is ready`, body: `${cedis(t.balance)}${r.dueDate ? ` · due ${day(r.dueDate)}` : ""}`, url: "/portal/#/invoices" } });
    const last = (r.payments || []).filter(p => p.kind !== "refund").at(-1), back = last?.id && r.payments.some(p => p.refundOf === last.id);
    if (last && !back && String(last.date || today) >= isoDay(Date.parse(today) - 7 * 864e5))
      out.push({ key: `paid-${keyPart(last.id || last.reference || r.payments.length)}`, text: `ProfJero: we received ${money(last.amount)} for invoice ${ref}. ${t.balance > 0 ? `Left to pay: ${money(t.balance)}.` : "Paid in full."} Thank you.`,
        push: { type: "paid", title: `Payment received: ${cedis(last.amount)}`, body: `Invoice ${ref} · ${t.balance > 0 ? `${cedis(t.balance)} left to pay` : "paid in full"}. Thank you!`, url: "/portal/#/invoices" } });
    return out;
  }
  if (collection === "clientProjects" && !["completed", "cancelled"].includes(r.status))
    return (r.stages || []).filter(s => s.review && !s.done && !(r.approvals || {})[stageKey(s)])
      .map(s => ({ key: `review-${stageKey(s)}`, text: `ProfJero: "${plain(s.name, 32)}" is ready for your approval (${plain(r.title, 26)}). See Projects at ${PORTAL}`,
        push: { type: "review", title: "Ready for your approval", body: `${s.name} · ${r.title}`, url: "/portal/#/projects" } }));
  return [];
}

/** Sent once to a new account that gave a phone number. */
export const welcomeSms = u => ({ key: "welcome", text: `Welcome to ProfJero Hub${firstNameOf(u) ? `, ${plain(firstNameOf(u), 20)}` : ""}! Book a free consultation, request a quote or message us at ${PORTAL}` });

export const reminder = {
  bookings: r => ({ key: `tomorrow-${slot(r)}`, text: `ProfJero Hub reminder: ${plain(r.service, 40)} tomorrow, ${day(r.date)} at ${r.time}. Ref ${r.ref}.` }),
  invoices: r => ({ key: `due-${keyPart(r.dueDate)}`, text: `ProfJero reminder: invoice ${r.number} is due ${day(r.dueDate)}. Left to pay: ${money(computeTotals(r).balance)}. See ${PORTAL}` })
};
export const owes = r => r.kind !== "quote" && !["draft", "void", "converted", "paid"].includes(r.status) && computeTotals(r).balance > 0;
