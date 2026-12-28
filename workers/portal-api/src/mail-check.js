// TEMPORARY: sends one made-up copy of each email to the Hub's own address. Removed after the check.
import { dueEmails } from "./emails.js";
import { emailAdmin, sendEmail, mailOn } from "./mail.js";
import { money } from "../../../shared/assets/js/invoice-doc.js";
import { CONTACT } from "../../../shared/assets/js/config.js";

const CODE = "21bd93f890ac5d94d7eabaa039c28aead56e3284c54a82f63e6df2499abd4b18", UNTIL = 1798440242000;
export async function mailCheck(request, env, now = Date.now()) {
  const given = request.headers.get("x-check") || "";
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(given)))].map(b => b.toString(16).padStart(2, "0")).join("");
  if (now > UNTIL || hash !== CODE) return null;
  if (!mailOn(env)) return { mail: "off" };
  const day = new Date(now).toISOString().slice(0, 10), site = "https://profjerohub.pages.dev";
  const inv = { id: "inv_EmailTestOnly0000000", number: "INV-TEST-0001", kind: "invoice", status: "sent", clientName: "Test Client", subject: "Sample website", issueDate: day, dueDate: day, items: [{ description: "Sample website", qty: 1, rate: 100, discountPct: 0 }], payments: [] };
  const paid = { id: "TESTPAY1", amount: 50, fee: 0.25, date: day, method: "paystack", channel: "mobile_money", reference: "HUB-TEST-ONLY" };
  const back = { id: "TESTREF1", kind: "refund", refundOf: "TESTPAY1", amount: -50, charged: 50.25, date: day, method: "paystack", reference: "HUB-TEST-ONLY" };
  const pick = (r, key) => dueEmails("invoices", r, { site }).find(m => m.key.startsWith(key));
  const list = { issued: pick(inv, "issued"), paid: pick({ ...inv, status: "partial", payments: [paid] }, "paid-"), refund: pick({ ...inv, payments: [paid, back] }, "refund-") };
  const out = { fromContact: env.GMAIL_USER.trim().toLowerCase() === CONTACT.email.toLowerCase() };
  for (const [k, m] of Object.entries(list)) {
    try { out[k] = await sendEmail(env, { ...m, to: CONTACT.email, subject: `[TEST] ${m.subject}` }); }
    catch (e) { out[k] = String(e.message).slice(0, 300); if (/^Sign-in/.test(out[k])) return out; }
  }
  try {
    out.admin = await emailAdmin(env, { to: CONTACT.email, subject: `[TEST] ${money(50)} received for invoice INV-TEST-0001`,
      text: [`Test Client paid ${money(50)} online for invoice INV-TEST-0001.`, [`Online payment fee paid by the client: ${money(0.25)}`, `Total charged: ${money(50.25)}`, "Paystack reference: HUB-TEST-ONLY", `Paid so far: ${money(50)} of ${money(100)}`, `Left to pay: ${money(50)}`].join("\n"), "This is only a test. No money moved and no invoice exists."].join("\n\n") });
  } catch (e) { out.admin = String(e.message).slice(0, 300); }
  return out;
}
