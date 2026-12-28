// "Pay now" for invoices: choose the deposit, the full amount or an amount of your own, see the fee, then go to Paystack.
// The browser never decides whether something was paid: the server asks Paystack (workers/portal-api).
import { esc } from "./utils.js";
import { computeTotals, payOptions, customRange, withFee, ONLINE_FEE_PCT, money } from "./invoice-doc.js";
import { isDemo, IS_LOCAL } from "./preview.js";

const API = "/api/portal";
const saveDemo = (fb, inv, payments) => { const t = computeTotals({ ...inv, payments }); return fb.updateDoc(fb.doc(fb.db, "invoices", inv.id), { payments, amountPaid: t.paid, balance: t.balance, status: t.balance <= 0 ? "paid" : t.paid > 0 ? "partial" : "sent" }); };
export const demoSession = () => {
  if (!isDemo()) return undefined;
  let s = localStorage.getItem("pj_demo_session");
  if (!s) localStorage.setItem("pj_demo_session", s = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join(""));
  return s;
};
async function post(path, body) {
  const r = await fetch(`${API}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, demo: demoSession() }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || "Something went wrong. Please try again."), d, { shown: !!d.error });
  return d;
}

let on;
/** Is online payment switched on? The test account always shows the button. */
export const canPayOnline = () => on ||= isDemo() ? Promise.resolve(true) : fetch(`${API}/status`).then(r => r.json()).then(d => d.pay === "live").catch(() => false);
export const owes = inv => inv.kind !== "quote" && !["void", "draft", "converted"].includes(inv.status) && computeTotals(inv).balance > 0;

/** Radio buttons for how much to pay (also used by "I've paid by MoMo"). */
export const amountChoices = (inv, name, extra = "") => payOptions(inv).map((o, i) => `<label class="radio"><input type="radio" name="${name}" value="${o.key}" data-amount="${o.amount}"${i ? "" : " checked"}> <span>${o.label}: <b>${money(o.amount)}</b></span></label>`).join("") + extra;

export function openPay(inv) {
  const t = computeTotals(inv), range = customRange(inv), box = document.createElement("dialog");
  box.className = "modal pay-modal"; box.setAttribute("aria-labelledby", "pay-title");
  box.innerHTML = `<div class="modal-box"><div class="modal-head"><h2 id="pay-title">Pay ${esc(inv.number)}</h2><button type="button" class="icon-btn" data-x aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="modal-body pad"><form novalidate>
      <dl class="inv"><div><dt>Total</dt><dd>${money(t.total)}</dd></div><div><dt>Paid</dt><dd>${money(t.paid)}</dd></div><div><dt>Left to pay</dt><dd class="due">${money(t.balance)}</dd></div></dl>
      <fieldset class="field full"><legend>How much do you want to pay?</legend>${amountChoices(inv, "pay", range ? '<label class="radio"><input type="radio" name="pay" value="custom"> <span>Custom amount</span></label>' : "")}</fieldset>
      ${range ? `<div class="field full pay-own" hidden><label for="pay-own">Amount towards the invoice (GH₵)</label><input id="pay-own" type="number" inputmode="decimal" min="${range.min}" max="${range.max}" step="0.01" autocomplete="off" aria-describedby="pay-own-help"><small id="pay-own-help" class="muted">From ${money(range.min)} to ${money(range.max)}</small></div>` : ""}
      <table class="pay-sum" aria-live="polite"><tbody></tbody></table>
      <p class="pay-err" role="alert" hidden></p>
      <button class="btn btn-primary btn-block" type="submit"></button>
      <p class="muted small">You pay with Mobile Money or card on Paystack's secure page. Paying by Mobile Money directly to our number has no fee.</p></form></div></div>`;
  document.body.append(box);
  const $ = s => box.querySelector(s), btn = $("[type=submit]"), err = $(".pay-err");
  const own = $("#pay-own");
  const pick = () => {
    const i = $("input[name=pay]:checked"), n = i.value === "custom" ? Math.round((Number(own.value) || 0) * 100) / 100 : Number(i.dataset.amount);
    return { option: i.value, ok: i.value !== "custom" || n >= range.min && n <= range.max, ...withFee(n) };
  };
  const wrong = say => { own.setAttribute("aria-invalid", "true"); err.textContent = say || `Enter an amount from ${money(range.min)} to ${money(range.max)}.`; err.hidden = false; };
  const paint = () => {
    const c = pick(); err.hidden = true;
    if (own) { $(".pay-own").hidden = c.option !== "custom"; own.removeAttribute("aria-invalid"); if (c.option === "custom" && Number(own.value) > range.max) wrong(`That's more than the ${money(range.max)} left to pay.`); }
    if (!c.ok) { $("tbody").innerHTML = `<tr><th>Towards the invoice</th><td>—</td></tr><tr><th>Online payment fee (${ONLINE_FEE_PCT}%)</th><td>—</td></tr><tr class="sum"><th>You pay now</th><td>—</td></tr>`; btn.textContent = "Enter an amount"; return; }
    $("tbody").innerHTML = `<tr><th>Towards the invoice</th><td>${money(c.amount)}</td></tr><tr><th>Online payment fee (${ONLINE_FEE_PCT}%)</th><td>${money(c.fee)}</td></tr><tr class="sum"><th>You pay now</th><td>${money(c.total)}</td></tr>`;
    btn.innerHTML = `<i class="fa-solid fa-lock"></i> Pay ${money(c.total)}`;
  };
  $("fieldset").onchange = () => { paint(); if (pick().option === "custom") own.focus(); }; if (own) own.oninput = paint; paint();
  const close = () => { box.close(); box.remove(); };
  $("[data-x]").onclick = close; box.oncancel = e => { e.preventDefault(); close(); };
  box.onclick = e => { if (e.target === box) close(); };
  $("form").onsubmit = async e => {
    e.preventDefault(); const c = pick(); if (!c.ok) { wrong(); own.focus(); return; } btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Opening Paystack…';
    try {
      const r = await post("pay/start", { invoice: inv.id, option: c.option, amount: c.amount, expect: Math.round(c.total * 100) });
      if (r.paid) return location.assign(`/invoice/?id=${encodeURIComponent(inv.id)}&pay=${encodeURIComponent(r.reference)}`);
      if (new URL(r.url).origin !== "https://checkout.paystack.com" && !IS_LOCAL) throw new Error("bad address");
      location.assign(r.url);
    } catch (x) { console.error(x); paint(); btn.disabled = false; err.textContent = x.shown ? x.message : "We couldn't open the payment page. You have not been charged. Please try again."; err.hidden = false; }
  };
  // Coming back with the browser's Back button: make the button usable again.
  addEventListener("pageshow", ev => { if (ev.persisted && box.isConnected) { btn.disabled = false; paint(); } });
  box.showModal();
}

/** Asks the server about a payment until it is settled. Mobile Money can take a minute or two. */
export async function confirmPayment(fb, invoice, reference) {
  let r = { state: "pending" };
  for (const wait of [0, 2, 3, 4, 5, 6, 10, 15, 15, 20, 20, 20]) {
    if (wait) await new Promise(ok => setTimeout(ok, wait * 1000));
    try { r = await post("pay/confirm", { invoice, reference }); } catch (e) { if (e.shown) console.warn(e.message); }
    if (r.state !== "pending") break;
  }
  if (r.payment && isDemo()) {   // the test account's records live in this browser
    const ref = fb.doc(fb.db, "invoices", invoice), inv = { id: invoice, ...(await fb.getDoc(ref)).data() };
    if (!(inv.payments || []).some(p => p.id === r.payment.id)) {
      await saveDemo(fb, inv, [...(inv.payments || []), r.payment]);
    }
  }
  return r.state;
}

/** Test account only: brings refunds made in Paystack's test dashboard into this browser's copy. */
export async function demoRefunds(fb, inv) {
  let payments = inv.payments || [], n = payments.length;
  for (const p of payments.filter(p => /^HUB-/.test(p.id || "") && p.kind !== "refund")) {
    const r = await post("pay/confirm", { invoice: inv.id, reference: p.id }).catch(() => ({}));
    payments = [...payments, ...(r.refunds || []).filter(x => !payments.some(y => y.id === x.id))];
  }
  if (payments.length > n) await saveDemo(fb, inv, payments);
  return payments.length > n;
}
