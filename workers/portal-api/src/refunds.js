// Refunds and disputes that Paystack reports for a Hub payment.
// A webhook only starts a check: the amounts come from Paystack's own list of refunds. Each completed
// refund is taken off its invoice once, in the same atomic commit as the payment record and the audit log.
import { computeTotals, money } from "../../../shared/assets/js/invoice-doc.js";
import { verify, listRefunds } from "./paystack.js";
import { settle } from "./payments.js";
import { now } from "./firestore.js";

const cedis = p => Math.round(p) / 100;
const words = s => String(s || "").replace(/[-_]+/g, " ").slice(0, 80);
const changed = e => e.status === 409 || e.status === 412 || (e.status === 400 && /FAILED_PRECONDITION|precondition|base version/i.test(e.message));
const pause = n => new Promise(r => setTimeout(r, 40 * n + Math.random() * 60));
/** One line in the audit log. The id is fixed by the event, so repeats don't add lines. */
export const audit = (id, p, kind, text) => ({ path: `auditLog/${id}`, data: { kind, text, invoice: p.invoice, number: p.number || "", ref: p.ref, by: "Paystack", at: now() } });

export const isRefundEvent = e => /^refund\./.test(e.event || "");
export const isDisputeEvent = e => /^charge\.dispute\./.test(e.event || "");
export const eventReference = e => String(e.data?.transaction_reference || e.data?.transaction?.reference || "");

/** Brings a payment and its invoice in line with Paystack's refunds. Safe to call any number of times. */
export async function checkRefunds(env, store, ref, { expectProcessed = false } = {}, after) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    let p = await store.get(`payments/${ref}`);
    if (!p) return "unknown";
    if (p.status === "started") { await settle(env, store, ref, after); p = await store.get(`payments/${ref}`); }
    const g = await verify(env, ref);
    if (!g?.id) throw new Error(`No Paystack transaction for ${ref}`);
    const list = (await listRefunds(env, g.id)).filter(x => !x.domain || x.domain === (env.LIVE ? "live" : "test")).sort((a, b) => a.id - b.id);
    const state = list.map(x => `${x.id}:${x.status}`).join(" ");
    const open = list.some(x => !["processed", "failed"].includes(x.status));
    if (!list.length || state === p.refundState) {
      if (expectProcessed && !list.some(x => x.status === "processed")) throw new Error(`Paystack doesn't list the refund for ${ref} yet`);   // 500: Paystack sends the event again
      if (!list.length) return "none";
      if (!!p.refundCheck !== open) await store.set(`payments/${ref}`, { refundCheck: open }, { merge: true });
      return "unchanged";
    }
    const before = new Set(String(p.refundState || "").split(" ")), who = p.clientName || p.email || "the client";
    const done = { ...(p.refunded || {}) }, writes = [], entries = [];
    let towards = Object.values(done).reduce((t, x) => t + x.towards, 0), fresh = 0;
    for (const x of list.filter(x => x.status === "processed" && !done[`r${x.id}`])) {
      // The invoice amount goes back first; anything above it is the online payment fee.
      const part = Math.min(Number(x.amount) || 0, Math.max(0, p.amount - towards));
      done[`r${x.id}`] = { amount: Number(x.amount) || 0, towards: part }; towards += part; fresh += Number(x.amount) || 0;
      entries.push({ id: `${ref}-RF${x.id}`, kind: "refund", refundOf: ref, amount: -cedis(part), charged: cedis(x.amount), date: String(x.refunded_at || x.updatedAt || now()).slice(0, 10), method: "paystack", channel: p.channel || "", reference: ref, note: "", recordedBy: "Paystack" });
    }
    const inv = entries.length ? await store.get(`invoices/${p.invoice}`) : null;
    let result = "";
    if (entries.length) {
      if (!inv) result = "The invoice no longer exists.";
      else if (!(inv.payments || []).some(x => x.id === ref)) result = "This payment isn't on the invoice, so the invoice was not changed. Please check it.";
      else {
        const add = entries.filter(x => x.amount < 0 && !inv.payments.some(y => y.id === x.id)), payments = [...inv.payments, ...add], t = computeTotals({ ...inv, payments });
        const data = { payments, amountPaid: t.paid, balance: t.balance, updatedAt: now() };
        if (inv.status !== "void") { data.status = t.balance <= 0 ? "paid" : t.paid > 0 ? "partial" : "sent"; if (t.balance > 0) data.paidAt = null; }
        writes.push({ path: `invoices/${p.invoice}`, data, merge: true, updateTime: inv._updateTime });
        result = `Invoice updated: ${money(t.paid)} paid, ${money(t.balance)} left.${inv.status !== "void" && t.balance > 0 ? " If the work is cancelled, void the invoice." : ""}`;
      }
    }
    for (const x of list) {
      if (before.has(`${x.id}:${x.status}`)) continue;
      const sum = money(cedis(x.amount));
      writes.push(audit(`refund_${x.id}_${x.status}`.replace(/[^\w-]/g, "_"), p, "refund", x.status === "processed" ? `Refund of ${sum} to ${who} completed. ${result}` : x.status === "failed" ? `Refund of ${sum} to ${who} failed.` : `Refund of ${sum} to ${who}: ${words(x.status)}.`));
    }
    const last = list.filter(x => !before.has(`${x.id}:${x.status}`)).at(-1) || list.at(-1), sum = money(cedis(last.amount));
    const notice = entries.length ? { danger: !inv || /not changed/.test(result), title: `${money(cedis(fresh))} refunded to ${who}`, detail: result }
      : last.status === "failed" ? { danger: true, title: `Refund to ${who} failed`, detail: `${sum} was not refunded. Check it in Paystack.` }
      : last.status === "needs-attention" ? { danger: true, title: `Refund to ${who} needs your attention`, detail: `${sum}: Paystack needs the client's account details.` }
      : { danger: false, title: `Refund to ${who} started`, detail: `${sum}. The invoice changes when Paystack completes it.` };
    writes.push({ path: `payments/${ref}`, data: { refunded: done, refundState: state, refundCheck: open, notice: { kind: "refund", ...notice }, bell: true, eventAt: now(), updatedAt: now() }, merge: true, updateTime: p._updateTime });
    try { await store.commit(writes); } catch (e) { if (changed(e)) { await pause(attempt); continue; } throw e; }
    if (notice.danger && env.onProblem) after?.(env.onProblem(p, `refund-${last.id}-${last.status}`, notice));
    if (entries.length && env.onMoney) after?.(env.onMoney(p.invoice));
    if (entries.length && env.onRefund) after?.(env.onRefund(p.invoice, entries.map(x => x.id)));
    if (expectProcessed && !list.some(x => x.status === "processed")) throw new Error(`Paystack still lists the refund for ${ref} as ${last.status}`);
    return entries.length ? "refunded" : last.status;
  }
  throw new Error(`Could not record the refund for ${ref}: the invoice kept changing`);
}

/** A dispute (chargeback) stays in the bell until Paystack says it is resolved. It never changes the invoice by itself: a refund does. */
export async function recordDispute(env, store, ref, e, after) {
  const d = e.data || {}, closed = e.event === "charge.dispute.resolve" || d.status === "resolved";
  for (let attempt = 1; attempt <= 6; attempt++) {
    const p = await store.get(`payments/${ref}`);
    if (!p) return "unknown";
    const state = `${d.id}:${closed ? "resolved" : d.status || "open"}`;
    if (p.disputeState === state || (!closed && p.disputeState === `${d.id}:resolved`)) break;   // repeated, or arrived late
    const who = p.clientName || p.email || "A client", sum = money(cedis(d.refund_amount || p.total)), due = d.dueAt || d.due_at;
    const by = due && !isNaN(Date.parse(due)) ? new Date(due).toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    const outcome = d.resolution ? words(d.resolution) : "resolved";
    const info = closed ? { title: `Dispute from ${who} closed`, detail: `${sum}: ${outcome}.` } : { title: `${who} disputed a payment`, detail: `${sum}. Answer it in Paystack${by ? ` by ${by} (Ghana time)` : " soon"}.` };
    const unread = p.bell && p.notice?.kind === "refund" ? p.notice : null;
    try {
      await store.commit([
        { path: `payments/${ref}`, data: { disputeState: state, dispute: { id: String(d.id || ""), open: !closed, ...info }, notice: closed ? { kind: "dispute", danger: false, ...info } : unread, bell: true, eventAt: now(), updatedAt: now(), ...(closed ? { refundCheck: true } : {}) }, merge: true, updateTime: p._updateTime },
        audit(`dispute_${state}`.replace(/[^\w-]/g, "_"), p, "dispute", closed ? `Dispute from ${who} closed (${sum}): ${outcome}.` : `${who} disputed a payment of ${money(cedis(p.total))}: ${words(d.status || "open")}.`)
      ]);
      if (!closed && env.onProblem) after?.(env.onProblem(p, `dispute-${d.id}`, info));
    } catch (x) { if (changed(x)) { await pause(attempt); if (attempt === 6) throw x; continue; } throw x; }
    break;
  }
  // An accepted dispute is paid back as a refund, which may not be reported separately.
  if (closed) await checkRefunds(env, store, ref, {}, after);
  return closed ? "resolved" : "open";
}

/** Daily: refunds that weren't finished, in case Paystack's message never arrived. */
export async function sweepRefunds(env, store, after) {
  for (const p of await store.query("payments", [["refundCheck", "==", true]], { limit: 10 })) {
    const r = await checkRefunds(env, store, p.ref, {}, after).catch(e => console.error("[refund]", e.message));
    if (r === "none" && Date.now() - Date.parse(p.eventAt) > 30 * 864e5) await store.set(`payments/${p.ref}`, { refundCheck: false }, { merge: true });
  }
}
