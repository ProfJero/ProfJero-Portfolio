// Online invoice payments through Paystack.
//   start   → works out the amount from the saved invoice and opens a Paystack checkout
//   settle  → asks Paystack itself whether a payment succeeded, then records it on the invoice.
// The webhook, the page the client returns to and the daily check all call settle(). The payment
// and the invoice change in one atomic commit that fails if either changed meanwhile, so a payment
// can only ever be added to its invoice once.
import { computeTotals, payOptions, customRange, withFee, ONLINE_FEE_PCT, money } from "../../../shared/assets/js/invoice-doc.js";
import { initialize, verify } from "./paystack.js";
import { emailAdmin } from "./mail.js";
import { now } from "./firestore.js";
import { audit } from "./refunds.js";

const cedis = p => Math.round(p) / 100, pesewas = n => Math.round(Number(n) * 100);
const code = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
const age = p => Date.now() - Date.parse(p.createdAt);
export class PayError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const payable = i => i && i.kind !== "quote" && !["draft", "void", "converted"].includes(i.status);

/** { url } to send the client to, or { paid, reference } when an earlier payment turns out to have gone through. */
export async function start(env, store, { key, publicId, option, amount: chosen, expect, origin }, after) {
  let inv = await store.get(`invoices/${key}`);
  if (!payable(inv)) throw new PayError(404, "This invoice can't be paid online.");
  // A payment may have gone through without the client coming back: never charge twice for it.
  const open = (await store.query("payments", [["invoice", "==", key]])).filter(p => p.status === "started" && age(p) < 3 * 864e5).sort((a, b) => age(a) - age(b)).slice(0, 4);
  const states = new Map();
  for (const p of open) {
    const r = await settle(env, store, p.ref, after); states.set(p.ref, r.gateway);
    if (r.state === "paid") return { paid: true, reference: p.ref };
    // Mobile Money prompt still on the client's phone.
    if (["ongoing", "pending", "processing", "queued"].includes(r.gateway) && age(p) < 10 * 6e4 && (p.option !== option || p.total !== Number(expect))) throw new PayError(409, "A payment for this invoice is still being confirmed. Please wait a few minutes, then refresh.");
  }
  let pick = payOptions(inv).find(o => o.key === option);
  if (option === "custom") {
    const range = customRange(inv), n = Number(chosen);
    if (!range) throw new PayError(409, "Please pay the full balance that is left.");
    if (!Number.isFinite(n) || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6 || n < range.min || n > range.max) throw new PayError(400, `Enter an amount from ${money(range.min)} to ${money(range.max)}.`);
    pick = { key: "custom", amount: n };
  }
  if (!pick) throw new PayError(409, "Nothing is left to pay for that option. Please refresh the page.");
  const cost = withFee(pick.amount), amount = pesewas(cost.amount), fee = pesewas(cost.fee), total = amount + fee;
  if (Number(expect) !== total) throw new PayError(409, "The amount has changed. Please refresh the page and check it.", { changed: true });
  const again = open.find(p => p.total === total && p.option === option && p.url && age(p) < 30 * 6e4 && !["failed", "reversed"].includes(states.get(p.ref)));
  if (again) return { url: again.url, reference: again.ref };

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(inv.email || "")) throw new PayError(409, "This invoice has no email address, so it can't be paid online. Please contact us.");
  const ref = `HUB-${String(inv.number || "INV").replace(/[^A-Za-z0-9-]/g, "").slice(0, 24)}-${code(10)}`;
  // Saved before Paystack hears about it, so no payment can arrive that we don't know.
  await store.create("payments", { ref, invoice: key, number: inv.number || "", clientName: inv.clientName || "", uid: inv.uid || null, email: inv.email, option, amount, fee, total, status: "started", bell: false, createdAt: now() }, ref);
  const back = `${origin}/invoice/?id=${encodeURIComponent(publicId)}`;
  const url = await initialize(env, {
    email: inv.email, amount: total, currency: "GHS", reference: ref, channels: ["mobile_money", "card"], callback_url: `${back}&pay=${ref}`,
    metadata: { app: "profjero-hub", invoice: inv.number, cancel_action: back, custom_fields: [
      { display_name: "Invoice", variable_name: "invoice", value: inv.number || "" },
      { display_name: "Towards the invoice", variable_name: "amount", value: money(cedis(amount)) },
      { display_name: `Online payment fee (${ONLINE_FEE_PCT}%)`, variable_name: "fee", value: money(cedis(fee)) }] }
  });
  await store.set(`payments/${ref}`, { url }, { merge: true });
  return { url, reference: ref };
}

/** Records a payment if Paystack confirms it. Safe to call any number of times, from anywhere. */
export async function settle(env, store, ref, after = () => { }) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const p = await store.get(`payments/${ref}`);
    if (!p) return { state: "unknown" };
    if (p.status === "paid") { if (p.notices !== "done") after(notices(env, store, ref)); return { state: "paid", payment: p }; }
    if (p.status === "review") return { state: "review", payment: p };
    const g = await verify(env, ref);
    if (g?.status !== "success") return { state: ["failed", "reversed"].includes(g?.status) ? "failed" : "pending", gateway: g?.status || "not started", payment: p };
    if (Number(g.amount) !== p.total || String(g.currency).toUpperCase() !== "GHS" || g.reference !== ref || g.domain !== (env.LIVE ? "live" : "test")) {
      await store.set(`payments/${ref}`, { status: "review", bell: true, problem: `Paystack reported ${g.currency} ${cedis(g.amount)} (${g.domain}); expected GHS ${cedis(p.total)}`, updatedAt: now() }, { merge: true });
      if (env.onPush) after(env.onPush({ ...p, status: "review", problem: "The amount or account doesn't match." }));
      continue;
    }
    const inv = await store.get(`invoices/${p.invoice}`);
    const paid = { status: "paid", bell: true, notices: "due", channel: String(g.channel || ""), paidAt: now(), updatedAt: now() };
    const writes = [];
    if (inv && !(inv.payments || []).some(x => x.id === ref)) {
      const entry = { id: ref, amount: cedis(p.amount), fee: cedis(p.fee), date: String(g.paid_at || new Date().toISOString()).slice(0, 10), method: "paystack", channel: paid.channel, reference: ref, note: "", recordedBy: "Paystack" };
      const payments = [...(inv.payments || []), entry], t = computeTotals({ ...inv, payments });
      const data = { payments, amountPaid: t.paid, balance: t.balance, updatedAt: now() };
      if (inv.status !== "void") { data.status = t.balance <= 0 ? "paid" : "partial"; if (t.balance <= 0) data.paidAt = now(); }
      const extra = Math.round((t.paid - t.total) * 100) / 100;
      if (inv.status === "void") paid.problem = "This invoice was cancelled before the payment arrived.";
      else if (extra > 0) paid.problem = `The client has now paid ${money(extra)} more than the invoice total.`;
      writes.push({ path: `invoices/${p.invoice}`, data, merge: true, updateTime: inv._updateTime });
    } else if (!inv) paid.problem = "The invoice no longer exists.";
    writes.push({ path: `payments/${ref}`, data: paid, merge: true, updateTime: p._updateTime });
    writes.push(audit(`paid_${ref}`, p, "payment", `${p.clientName || p.email} paid ${money(cedis(p.amount))} online${p.fee ? ` (plus a ${money(cedis(p.fee))} fee)` : ""}.${paid.problem ? ` ${paid.problem}` : ""}`));
    try { await store.commit(writes); }
    catch (e) {   // someone else changed the invoice or recorded this payment first: look again
      if (e.status === 409 || e.status === 412 || (e.status === 400 && /FAILED_PRECONDITION|precondition|base version/i.test(e.message))) { await new Promise(r => setTimeout(r, 40 * (attempt + 1) + Math.random() * 60)); continue; }
      throw e;
    }
    if (env.onMoney) after(env.onMoney(p.invoice, Number.isInteger(g.fees) ? { [ref]: g.fees } : {}));
    after(notices(env, store, ref));
    return { state: "paid", payment: { ...p, ...paid } };
  }
  throw new Error(`Could not record ${ref}: the invoice kept changing`);
}

/** Email to the admin and SMS to the client, once per payment. Tried again daily if one fails. */
export async function notices(env, store, ref) {
  const p = await store.get(`payments/${ref}`);
  if (!p || p.status !== "paid" || p.notices === "done" || (p.noticeTries || 0) >= 6) return;
  if (p.notices === "sending" && Date.now() - Date.parse(p.updatedAt) < 5 * 6e4) return;
  try { await store.commit([{ path: `payments/${ref}`, data: { notices: "sending", noticeTries: (p.noticeTries || 0) + 1, updatedAt: now() }, merge: true, updateTime: p._updateTime }]); }
  catch { return; }                                      // another request is doing it
  const inv = await store.get(`invoices/${p.invoice}`), out = { mail: p.mail || "", mailError: "" };
  if (env.onPush) await env.onPush(p, inv);
  if (inv && env.onPaid) {
    const r = await env.onPaid(inv, ref).catch(e => ({ sms: "failed", smsError: String(e.message).slice(0, 200) }));
    if (r?.sms && r.sms !== "already sent") Object.assign(out, { sms: r.sms, smsError: r.smsError || "" });
  }
  if (out.mail !== "sent") {
    const t = inv ? computeTotals(inv) : null, amount = money(cedis(p.amount));
    try {
      out.mail = await emailAdmin(env, {
        to: env.CONTACT_EMAIL, subject: `${env.LIVE ? "" : "[TEST] "}${amount} received for invoice ${p.number}`,
        text: [`${p.clientName || p.email} paid ${amount} online for invoice ${p.number}.`,
          [`Online payment fee paid by the client: ${money(cedis(p.fee))}`, `Total charged: ${money(cedis(p.total))}`, `Paystack reference: ${ref}`, t && `Paid so far: ${money(t.paid)} of ${money(t.total)}`, t && (t.balance > 0 ? `Left to pay: ${money(t.balance)}` : "The invoice is paid in full.")].filter(Boolean).join("\n"),
          p.problem && `Please check: ${p.problem}`, env.LIVE ? `https://profjero.pages.dev/admin/#/invoices/${p.invoice}` : "This was a test payment. No money moved and no real invoice changed."].filter(Boolean).join("\n\n")
      });
    } catch (e) { out.mail = "failed"; out.mailError = String(e.message).slice(0, 200); console.error("[email]", out.mailError); }
  }
  await store.set(`payments/${ref}`, { ...out, notices: out.mail === "failed" ? "due" : "done", updatedAt: now() }, { merge: true });
}

/** Daily: payments whose client never came back, and emails that failed. */
export async function sweep(env, store) {
  const jobs = [], after = j => jobs.push(j);
  for (const p of (await store.query("payments", [["status", "==", "started"]], { limit: 200 })).sort((a, b) => age(b) - age(a)).slice(0, 15)) {
    const r = await settle(env, store, p.ref, after).catch(e => ({ state: "error", error: e.message }));
    if (["pending", "failed"].includes(r.state) && age(p) > 3 * 864e5) await store.set(`payments/${p.ref}`, { status: "expired", updatedAt: now() }, { merge: true });
  }
  await Promise.allSettled(jobs);
  for (const p of await store.query("payments", [["notices", "==", "due"]], { limit: 5 })) await notices(env, store, p.ref);
}
