// The Stage 2 Finance forms: loans, money between me and the business, prepaid wallets, equipment,
// investments, bills, goals and a ProfJero Connect month. The sums live in finance-items.js and finance-insights.js.
import { $, $$, fb, esc, toast } from "./core.js";
import { CONTACT } from "/assets/js/config.js";
import { shrinkReceipt } from "./finance-data.js";
import { fin, live, today, sheet, amountField, readAmount, choices, pick, options, dateNote, val, notYet, ready, savedNote, expense, prepaid, platforms } from "./finance-app.js";
import { POTS, POT_KEYS, STUDIO, CATS, KINDS, AUTO, money, plain, toPesewas, shortDay, longDay, monthName, addDays, addMonths, isDay, nextDue, weekdayOf } from "./finance-core.js";
import { INTEREST, INSTALMENTS, INVEST, loanView, loanProblem, summary, itemProblem } from "./finance-items.js";
import { HOW, phoneOf, waUrl, smsUrl, owing, requestText, receiptText, newToken, receiptUrl } from "./finance-share.js";
import { INVOICE_DEFAULTS } from "/assets/js/invoice-doc.js";
import { overLimit, lentIn, advances, salaryFor, averageMonth, changeSalary } from "./finance-insights.js";

export const F = (label, name, o = {}) => `<div class="f ${o.full ? "full" : ""}" ${o.wrap || ""}><label for="ff-${name}">${label}</label>${o.options ? `<select id="ff-${name}" name="${name}">${o.options}</select>` : `<input id="ff-${name}" name="${name}" type="${o.type || "text"}" ${o.attrs || ""} value="${esc(o.value ?? "")}">`}${o.help ? `<span class="help">${o.help}</span>` : ""}</div>`;
export const row = (l, r, cls = "") => `<div class="fx-row ${cls}"><span>${l}</span><b>${r}</b></div>`;
export const potOptions = on => POT_KEYS.map(k => `<option value="${k}" ${k === on ? "selected" : ""}>${POTS[k].label}: ${money(live.bal?.[k] || 0)}</option>`).join("");
export const dated = (label, name, value, max = today(), min = "") => F(label, name, { type: "date", value, attrs: `max="${max}" min="${min}"` });
export const had = on => `<label class="fx-check"><input type="checkbox" name="opening" ${on ? "checked" : ""}> I already had this when Finance started, on ${longDay(live.start)}</label>`;
const o = () => ({ start: live.start }), go = p => { location.hash = `#/${p}`; };
/** "5" or "2.5" percent → hundredths of a percent. */
const rateOf = t => { const n = toPesewas(String(t).replace("%", "")); return n === null ? NaN : n; };
export const whole = t => /^\d{1,4}$/.test(String(t).trim()) ? Number(t) : NaN;
export const cedis = (d, n, what) => { const v = val(d, n).trim(); if (!v) return 0; const x = toPesewas(v); if (x === null) throw new Error(`Check ${what}. Enter it like 25 or 25.50.`); return x; };
const said = r => String(r / 100);
const warnBox = t => t ? `<div class="callout warn"><i class="fa-solid fa-triangle-exclamation"></i><div>${t}</div></div>` : "";

// ---------- a photo kept privately, like a receipt ----------
const photoField = (label, has) => `<div class="f full"><label for="ff-photo">${label}</label><input id="ff-photo" name="photo" type="file" accept="image/*"><span class="help" data-photo>${has ? "A photo is saved. Choosing another replaces it." : "Private, and made smaller on your device before it is saved."}</span></div>`;
function photoReader(d) {
  let got = null, busy = false;
  $("[name=photo]", d).addEventListener("change", async e => { const tip = $("[data-photo]", d), f = e.target.files[0]; got = null; if (!f) return; busy = true; tip.textContent = "Making it smaller…"; try { got = await shrinkReceipt(f); tip.textContent = `Ready: ${Math.round(got.size / 1024)} KB`; } catch (x) { tip.textContent = x.message; e.target.value = ""; } busy = false; });
  return () => { if (busy) throw new Error("The photo is still being made smaller. Try again in a moment."); return got; };
}
export async function showPhoto(id, box, alt) {
  try { const r = await fin.receipt(id); box.innerHTML = r && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.data) ? `<img class="fx-photo" src="${r.data}" alt="${esc(alt)}">` : '<p class="muted small">The photo isn\'t there any more.</p>'; }
  catch { box.innerHTML = '<p class="muted small">The photo couldn\'t be loaded. Check your connection.</p>'; }
}

// ---------- loans: with other people, and with the business ----------
const TITLES = { out: "Lend to someone", in: "Borrow from someone", biz: "Lend to the business", adv: "Borrow from the business" };
const pct2 = n => `${(n * 100).toFixed(2)}%`;
export function loanSummary(l) {
  const s = summary(l), inst = INSTALMENTS.includes(l.type), last = s.list.at(-1), mine = l.dir === "out" || l.dir === "biz";
  return `<div class="fx-split">${row("To be repaid", money(s.total))}${row("Total interest", money(s.interest))}${inst ? row("Instalments", `${s.list.length} × ${money(s.each)}`) + (last.amt !== s.each ? row("Last instalment", money(last.amt)) : "") + row("First due", longDay(s.first)) : row("Due", longDay(s.last))}${row("Effective monthly rate", pct2(s.monthly), "fx-total")}</div>
    ${l.type === "flat" && l.term > 1 ? `<p class="muted small">It looks like ${said(l.rate)}% a ${l.per}, but really costs ${pct2(s.monthly)} a month, because interest is charged on the full amount even as it is paid back.</p>` : ""}
    ${l.type === "compound" ? warnBox(`This debt can grow quickly: unpaid interest is added every month, and earns interest too.${mine ? "" : " It keeps growing until you repay it."}`) : ["simple", "reducing"].includes(l.type) ? '<p class="muted small">Interest keeps running until it is repaid, so paying late costs more and paying early costs less.</p>' : ""}
    ${inst ? `<details class="fx-more"><summary><span>All ${s.list.length} instalments</span><b>Show</b></summary>${s.list.map(x => row(`${x.n}. ${longDay(x.due)}`, money(x.amt))).join("")}</details>` : ""}`;
}
export const loanForm = (dir, edit) => ready(() => {
  if (!edit && notYet()) return;
  const e = edit || { dir, book: "personal", type: "none", per: "month", pot: dir === "biz" ? "savings" : "living", date: today(), pays: [], pen: { type: "none", grace: 0 } }, d0 = e.dir, own = ["biz", "adv"].includes(d0), pen = e.pen || { type: "none", grace: 0 }, id = edit?.id || fin.newId(); let photo;
  const potLabel = { out: "From pot", in: "Goes into pot", biz: "From pot", adv: "Goes to pot" }[d0];
  sheet(edit ? "Edit this loan" : TITLES[d0], `${amountField(edit ? plain(e.amt) : "")}
    ${own ? "" : `<div class="fields">${F("Person", "person", { value: e.person, attrs: 'maxlength="80" autocomplete="off"' })}${F("Phone (optional)", "phone", { value: e.phone, type: "tel", attrs: 'maxlength="30" autocomplete="off"', help: "Used only when you choose to send a request or receipt." })}</div>`}
    ${own || edit ? "" : choices("book", { personal: "My money", business: "Business money" }, e.book, "small")}
    <div class="fields">${F(potLabel, "pot", { options: potOptions(e.pot), wrap: `data-pot ${e.book === "business" && !own ? "hidden" : ""}` })}${dated(d0 === "out" || d0 === "biz" ? "Date lent" : "Date borrowed", "date", e.date)}</div>
    ${edit ? "" : had(false)}
    <fieldset class="fx-set"><legend>Interest</legend>${choices("type", Object.fromEntries(Object.entries(INTEREST).map(([k, v]) => [k, v[0]])), e.type, "wrap small")}<p class="muted small" data-what></p>
      <div class="fields">${F("Agreed fee (GH₵)", "fee", { value: e.fee ? plain(e.fee) : "", attrs: 'inputmode="decimal" placeholder="0.00"', wrap: "data-for=\"fee\"" })}${F("Rate (%)", "rate", { value: e.rate ? said(e.rate) : "", attrs: 'inputmode="decimal" placeholder="e.g. 5"', wrap: 'data-for="simple flat reducing compound"' })}${F("Each", "per", { options: options({ month: "Month", year: "Year" }, e.per), wrap: 'data-for="simple flat reducing compound"' })}${F("Number of monthly instalments", "term", { value: e.term || "", attrs: 'inputmode="numeric" maxlength="3" placeholder="e.g. 6"', wrap: 'data-for="flat reducing"' })}${F("Repay by", "due", { type: "date", value: e.due || "", wrap: 'data-for="none fee simple compound"' })}</div></fieldset>
    <div data-sum aria-live="polite"></div>
    <details class="fx-more" ${edit && (pen.type !== "none" || e.terms || e.note) ? "open" : ""}><summary><span>Late penalty, terms and photo</span><b>Add</b></summary><div class="fields">
      ${F("Late penalty", "pen", { options: options({ none: "None", fixed: "A fixed amount", pct: "A percentage of what is overdue" }, pen.type) })}${F(pen.type === "pct" ? "Penalty (%)" : "Penalty", "penv", { value: pen.type === "fixed" ? plain(pen.amt) : pen.type === "pct" ? said(pen.rate) : "", attrs: 'inputmode="decimal"', wrap: "data-pen" })}${F("Days of grace", "grace", { value: pen.grace || 0, attrs: 'inputmode="numeric" maxlength="2"', wrap: "data-pen", help: "Charged once for each late instalment, after these days." })}
      <div class="f full"><label for="ff-terms">Agreed terms (optional)</label><textarea id="ff-terms" name="terms" rows="3" maxlength="1000">${esc(e.terms || "")}</textarea></div>${photoField("Photo of the agreement (optional)", e.photo)}</div></details>
    <label class="fx-check"><input type="checkbox" name="sms" ${e.sms ? "checked" : ""}> Also text me on each due date</label>
    ${d0 === "adv" ? `<label class="fx-check"><input type="checkbox" name="deduct" ${e.deduct ? "checked" : ""}> Deduct from my next salary</label>` : ""}<div data-warn></div>`, {
    onOpen: d => {
      photo = photoReader(d); $("[name=amt]", d).focus();
      const paint = () => {
        const t = pick(d, "type"), biz = pick(d, "book") === "business"; $("[data-what]", d).textContent = INTEREST[t][1]; $$("[data-for]", d).forEach(x => { x.hidden = !x.dataset.for.split(" ").includes(t); }); $$("[data-pen]", d).forEach(x => { x.hidden = val(d, "pen") === "none"; }); if (!own && !edit) $("[data-pot]", d).hidden = biz;
        $("label[for=ff-penv]", d).textContent = val(d, "pen") === "pct" ? "Penalty (%)" : "Penalty (GH₵)";
        let l = null; try { l = read(d, true); } catch { /* not finished yet */ }
        $("[data-sum]", d).innerHTML = l && !loanProblem({ ...l, person: "x", pays: [], off: null }, live.start) ? loanSummary(l) : "";
        const n = toPesewas(val(d, "amt")) || 0, w = [], when = val(d, "date") || today();
        if (d0 === "out" && !$("[name=opening]", d)?.checked) { const over = overLimit(live.limits?.lend, lentIn(live.years, when) - (edit && edit.date.slice(0, 7) === when.slice(0, 7) ? edit.amt : 0), n); if (over) w.push(`<b>This goes ${money(over)} over your monthly lending limit</b> of ${money(live.limits.lend)}.`); }
        if (d0 === "adv" && !edit) { const c = advances(live.years, today()), s = salaryFor(live.salary, today().slice(0, 7))?.amt || 0, owe = (live.debt?.adv || 0) + n; if (c >= 2) w.push(`<b>You have already borrowed from the business ${c} times in the last 3 months.</b>`); if (s && owe > s) w.push(`<b>You would owe ${money(owe)}, more than one month's salary</b> (${money(s)}).`); }
        if (!edit && n && (d0 === "adv" || (biz && d0 === "out")) && n > (live.bal?.business || 0)) w.push(`That is more than the business has (${money(live.bal?.business || 0)}).`);
        if (!edit && n && !biz && ["out", "biz"].includes(d0) && n > (live.bal?.[val(d, "pot")] || 0) && !$("[name=opening]", d)?.checked) w.push(`That is more than ${POTS[val(d, "pot")].label} has.`);
        $("[data-warn]", d).innerHTML = warnBox(w.join("<br>"));
      };
      d.addEventListener("input", paint); d.addEventListener("change", paint); paint();
    },
    onSubmit: d => {
      readAmount(d); const l = read(d), bad = loanProblem(l, live.start); if (bad) throw new Error(bad); const p = photo();
      const b = fbBatch(); fin.itemInto(b.batch, edit || null, { ...l, photo: p ? true : e.photo }, { ...o(), note: edit && { text: `${name(l)} changed` } }); if (p) fin.receiptInto(id, p)(b.batch); b.send();
      savedNote(l.amt); if (!edit) go(own ? "owner" : "loans");
    }
  });
  function read(d, soft) {
    const t = pick(d, "type"), biz = own ? "personal" : pick(d, "book") || e.book, pt = val(d, "pen"), v = val(d, "penv");
    const { rows, ...rest } = e; return { ...rest, id, kind: "loan", dir: d0, book: biz, amt: toPesewas(val(d, "amt")) || 0, ...(own ? {} : { person: val(d, "person").trim(), phone: val(d, "phone").trim() }), pot: biz === "business" ? "" : val(d, "pot"), date: val(d, "date"), opening: edit ? !!e.opening : $("[name=opening]", d).checked,
      type: t, fee: t === "fee" ? toPesewas(val(d, "fee")) : 0, rate: ["none", "fee"].includes(t) ? 0 : rateOf(val(d, "rate")), per: val(d, "per"), term: INSTALMENTS.includes(t) ? whole(val(d, "term")) : 0, due: INSTALMENTS.includes(t) ? "" : val(d, "due"),
      pen: pt === "none" ? { type: "none", grace: 0 } : { type: pt, grace: whole(val(d, "grace") || "0"), ...(pt === "fixed" ? { amt: toPesewas(v) || 0 } : { rate: rateOf(v) || 0 }) }, terms: val(d, "terms").trim(), sms: $("[name=sms]", d).checked, ...(d0 === "adv" ? { deduct: $("[name=deduct]", d).checked } : {}), pays: e.pays || [] };
  }
});
export const name = l => l.kind !== "loan" ? l.name : l.dir === "out" ? `Loan to ${l.person}` : l.dir === "in" ? `Loan from ${l.person}` : l.dir === "biz" ? "Loan to the business" : "Loan from the business";
const fbBatch = () => { const batch = fb.writeBatch(fb.db); return { batch, send: () => fin.send(batch) }; };

/** Records a repayment, or changes one. */
export function repayForm(l, old) {
  const pid = old?.id || `p${Date.now().toString(36)}`, others = (l.pays || []).filter(p => p.id !== pid), needsPot = !(l.book === "business" && ["out", "in"].includes(l.dir)), mine = ["out", "biz"].includes(l.dir), people = ["out", "in"].includes(l.dir), base = { ...l, pays: others };
  const next = loanView(base, today()), suggest = old ? old.amt : Math.min(next.owed.total, (next.next?.left || next.owed.total) + next.owed.penalty);
  const build = d => ({ id: pid, at: old?.at || Date.now(), amt: toPesewas(val(d, "amt")) || 0, date: val(d, "date"), pot: needsPot ? val(d, "pot") : "", note: val(d, "note").trim(), ...(people ? { how: pick(d, "how"), txn: pick(d, "how") === "cash" ? "" : val(d, "txn").trim() } : {}), pct: old?.pct || { ...live.pct }, ...(old?.moved ? { moved: old.moved } : {}) });
  sheet(old ? "Edit repayment" : mine ? "Record a repayment to you" : "Record what you repaid", `${amountField(suggest ? plain(suggest) : "")}<p class="muted small" data-now></p>${people ? `${choices("how", HOW, old?.how || "momo", "small")}<div class="fields">${F("Transaction ID (optional)", "txn", { value: old?.txn, attrs: 'maxlength="40" autocomplete="off"', wrap: "data-txn" })}</div>` : ""}<div class="fields">${needsPot ? F(mine ? "Goes back to pot" : "From pot", "pot", { options: potOptions(old?.pot || l.pot) }) : ""}${dateNote(old || {})}</div><div data-sum aria-live="polite"></div>`, {
    danger: old ? "Remove" : "",
    onOpen: d => { $("[name=amt]", d).select(); const paint = () => { const p = build(d); if (people) $("[data-txn]", d).hidden = pick(d, "how") === "cash"; if (!isDay(p.date) || p.date > today()) return; const now = loanView({ ...base, pays: others.filter(x => x.date <= p.date) }, p.date).owed; $("[data-now]", d).textContent = `Owed on ${shortDay(p.date)}: ${money(now.total)}.`; const bad = p.amt && loanProblem({ ...base, pays: [...others, p] }, live.start), v = p.amt && !bad && loanView({ ...base, pays: [...others, p] }, today()).pays.find(x => x.id === pid); $("[data-sum]", d).innerHTML = v ? `<div class="fx-split">${row("Penalty", money(v.penalty))}${row(`Interest <small>${mine ? "income" : "expense"}</small>`, money(v.interest))}${row("Original amount", money(v.principal))}</div>` : bad ? `<p class="bad small">${bad}</p>` : ""; }; d.addEventListener("input", paint); d.addEventListener("change", paint); paint(); },
    onSubmit: d => { readAmount(d); const p = build(d), after = { ...l, pays: [...others, p] }; if (p.txn && others.some(x => x.txn && x.txn.toLowerCase() === p.txn.toLowerCase())) throw new Error("A repayment with this transaction ID is already recorded on this loan."); const bad = loanProblem(after, live.start); if (bad) throw new Error(bad); fin.saveItem(l, after, { ...o(), note: old && { text: `${name(l)}: repayment changed` } }); savedNote(p.amt); if (!old && l.dir === "out") setTimeout(() => receiptForm(after, pid)); },
    onDanger: () => { if (!confirm(`Remove this repayment of ${money(old.amt)}? The balances are corrected.`)) return false; const after = { ...l, pays: others }, bad = loanProblem(after, live.start); if (bad) { toast(bad, "error"); return false; } fin.saveItem(l, after, { ...o(), note: { text: `${name(l)}: repayment of ${money(old.amt)} removed` } }); toast("Removed. The balances are corrected."); }
  });
}
// ---------- asking for a repayment, and receipts: always sent by hand ----------
const latest = async id => live.items.find(i => i.id === id) || await fin.item(id);
/** Adds a line to the loan's own history, and saves anything that goes with it. */
export async function noteOn(id, line, more = {}) {
  const l = await latest(id); if (!l) return;
  fin.saveItem(l, { ...l, ...more, log: [...(l.log || []), { at: Date.now(), ...line }].slice(-100) }, o());
}
export const myMomo = () => live.momo?.number && live.momo?.name ? live.momo : null;
export const momoForm = then => sheet("Your MoMo for repayments", `<p class="muted">Your personal number, shown only in repayment requests for loans from your own money. Invoices keep the business details.</p><div class="fields">${F("MoMo number", "num", { type: "tel", value: live.momo?.number, attrs: 'maxlength="20" autocomplete="off" placeholder="024 123 4567"' })}${F("Name on the account", "who", { value: live.momo?.name, attrs: 'maxlength="80" autocomplete="off"' })}</div>`, {
  onOpen: d => $("[name=num]", d).focus(),
  onSubmit: d => { const n = val(d, "num").trim(), who = val(d, "who").trim(); if (!/^233\d{9}$/.test(phoneOf(n))) throw new Error("Enter a Ghana number, like 024 123 4567."); if (who.length < 2) throw new Error("Enter the name on the account."); const momo = { number: `0${phoneOf(n).slice(3)}`.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1 $2 $3"), name: who }; fin.set({ momo }, "Repayment MoMo changed", { momo: live.momo || null }); toast("Saved"); if (then) setTimeout(() => then(momo)); }
});
/** Business loans are repaid to the business number on invoices, so the two kinds of money stay apart. */
async function payTo(l) {
  if (l.book !== "business") return myMomo();
  const s = await fb.getDoc(fb.doc(fb.db, "settings", "invoice")).catch(() => null), m = [...(s?.data()?.payment?.momo || []), ...INVOICE_DEFAULTS.payment.momo].find(x => x.number);
  return { number: m.number, name: m.name || "ProfJero Hub" };
}
/** The message, ready to change, with the three ways to share it. `make(d)` writes it again when a choice changes. */
function shareSheet(title, top, l, make, note) {
  let text = "", busy = Promise.resolve();
  sheet(title, `${top}<div class="f full"><label for="ff-msg">Message</label><textarea id="ff-msg" name="msg" rows="9" maxlength="1500"></textarea></div>
    <div class="fx-share"><a class="btn btn-primary" data-via="whatsapp" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> WhatsApp</a><a class="btn btn-ghost" data-via="sms"><i class="fa-solid fa-comment-sms" aria-hidden="true"></i> SMS</a><button type="button" class="btn btn-ghost" data-via="copy"><i class="fa-regular fa-copy" aria-hidden="true"></i> Copy</button></div>
    <p class="muted small">Nothing is sent until you press send in WhatsApp or SMS.${phoneOf(l.phone) ? "" : " There is no phone number on this loan, so you choose the person there."}</p>`, {
    submit: "",
    onOpen: (d, close) => {
      const box = $("[name=msg]", d), links = () => { text = box.value.trim(); $("[data-via=whatsapp]", d).href = waUrl(l.phone, text); $("[data-via=sms]", d).href = smsUrl(l.phone, text); };
      const write = () => { box.value = make(d); links(); }; write(); box.addEventListener("input", links); d.addEventListener("change", e => { if (e.target !== box) write(); });
      d.addEventListener("click", async e => {
        const b = e.target.closest("[data-via]"); if (!b) return; const via = b.dataset.via; if (!text) { e.preventDefault(); return void ($(".fx-err", d).textContent = "Write a message first."); }
        if (via === "copy") { try { await navigator.clipboard.writeText(text); toast("Copied. Paste it where you want to send it."); } catch { box.select(); return toast("It couldn't be copied. Copy the selected text yourself.", "error"); } }
        busy = busy.then(() => note(d, via)).catch(x => toast(x.message, "error")); if (via !== "copy") setTimeout(close, 400);
      });
    }
  });
}
export const VIA = { whatsapp: "opened in WhatsApp", sms: "opened in SMS", copy: "copied" };
export async function requestForm(l, momo) {
  const w = owing(l, today()); if (!w) return toast("Nothing is owed on this loan.", "info");
  const pay = momo || await payTo(l); if (!pay) return momoForm(m => requestForm(l, m));
  const same = w.next.amt === w.all.amt, asked = d => pick(d, "ask") || "next";
  shareSheet("Request repayment", `${same ? "" : choices("ask", { next: `${w.next.late || w.next.count ? "Due now" : "Next payment"}: ${money(w.next.amt)}`, all: `Settle today: ${money(w.all.amt)}` }, "next", "small")}<p class="muted small">Paid to ${esc(pay.number)} (${esc(pay.name)}), ${l.book === "business" ? "the business number on your invoices, because this is business money" : "your own MoMo"}.</p>`, l,
    d => requestText(l, { what: asked(d), pay, today: today() }), (d, via) => noteOn(l.id, { what: "request", via, amt: asked(d) === "all" ? w.all.amt : w.next.amt }));
}
export function receiptForm(l, pid) {
  const p = l.pays.find(x => x.id === pid); if (!p || p.waive) return; let token = l.link || newToken(), on = !!l.link; const wants = d => $("[name=page]", d).checked;
  shareSheet("Send receipt", `<label class="fx-check"><input type="checkbox" name="page" ${on ? "checked" : ""}> Add a link to a receipt page for this loan</label>`, l,
    d => receiptText(l, pid, { link: wants(d) ? receiptUrl(token) : "" }), async (d, via) => { const add = wants(d) && !on; if (add) on = true; await noteOn(l.id, { what: "receipt", via, amt: p.amt }, add ? { link: token } : {}); });
}
export async function linkSwitch(id, on) { await noteOn(id, { what: on ? "link-on" : "link-off" }, { link: on ? newToken() : undefined }); toast(on ? "Receipt page is on" : "Receipt page is off. The old link no longer works."); }

/** Lets go of some interest or penalties: "unless you choose to reduce it". */
export function waiveForm(l) {
  const v = loanView(l, today()), most = v.owed.penalty + v.owed.interest;
  if (!most) return toast("There is no interest or penalty to reduce.", "info");
  sheet("Reduce the interest", `<p class="muted">Penalties are reduced first, then interest. The original amount stays. Up to ${money(most)} now.</p>${amountField(plain(most))}<div class="fields">${dateNote({})}</div>`, {
    onSubmit: d => { const amt = readAmount(d); if (amt > most) throw new Error(`Enter up to ${money(most)}.`); const after = { ...l, pays: [...(l.pays || []), { id: `w${Date.now().toString(36)}`, at: Date.now(), waive: true, amt, date: val(d, "date"), note: val(d, "note").trim() }] }, bad = loanProblem(after, live.start); if (bad) throw new Error(bad); fin.saveItem(l, after, { ...o(), note: { text: `${name(l)}: ${money(amt)} of interest let go` } }); toast("Reduced"); }
  });
}
export function closeForm(l) {
  const v = loanView(l, today()), what = l.dir === "out" ? ["Write off this loan", l.book === "business" ? "It counts as a business expense." : "It moves to “Gave” in your spending and counts towards your giving limit. The pot isn't reduced again."] : l.dir === "in" ? ["They cancelled this debt", "You no longer owe it. It isn't counted as income."] : ["Turn into capital", "The business no longer owes you this. It becomes money you have put in for good."];
  sheet(what[0], `<p>${money(v.owed.principal)} of the original amount is still owed. ${what[1]}</p><div class="fields">${dated("Date", "date", today(), today(), live.start)}</div>`, {
    submit: what[0].startsWith("Write") ? "Write off" : "Confirm",
    onSubmit: d => { const after = { ...l, off: { date: val(d, "date") } }, bad = loanProblem(after, live.start); if (bad) throw new Error(bad); fin.saveItem(l, after, { ...o(), note: { text: `${name(l)}: ${what[0].toLowerCase()}` } }); toast("Saved"); }
  });
}
export function removeItem(i) {
  if (!confirm(`Delete “${name(i)}” and every entry it made? The balances are corrected. Use this only for a mistake.`)) return false;
  fin.saveItem(i, { ...i, deleted: true }, { ...o(), note: { action: "deleted", text: name(i) } }); toast("Deleted. The balances are corrected."); return true;
}

// ---------- capital ----------
export const capitalForm = () => ready(() => { if (notYet()) return;
  sheet("Put in capital", `<p class="muted">Your own money, put into the business for good. The business doesn't owe it back.</p>${amountField()}<div class="fields">${F("From pot", "pot", { options: potOptions("savings"), wrap: "data-pot" })}${dateNote({})}</div>${had(false)}`, {
    onOpen: d => $("[name=amt]", d).focus(),
    onSubmit: d => { const amt = readAmount(d), opening = $("[name=opening]", d).checked; fin.addCapital({ amt, pot: val(d, "pot"), date: opening ? live.start : val(d, "date"), note: val(d, "note"), opening }, o()); savedNote(amt); }
  }); });

// ---------- prepaid wallets ----------
export const topupForm = (key, bill) => ready(() => { if (notYet()) return; const list = prepaid();
  sheet("Top up a wallet", `${amountField(bill ? plain(bill.amt) : "")}<p class="muted small">Business cash goes down and the wallet goes up. It isn't an expense until it is used.</p><div class="fields">${F("Wallet", "acct", { options: list.map(p => `<option value="${esc(p.key)}" ${p.key === key ? "selected" : ""}>${esc(p.name)}: ${money(p.left)}</option>`).join("") })}${dateNote(bill ? { note: bill.name } : {})}</div>${bill ? "" : had(false)}`, {
    onOpen: d => $("[name=amt]", d).focus(),
    onSubmit: d => { const amt = readAmount(d), acct = val(d, "acct"), opening = !!$("[name=opening]", d)?.checked; fin.add({ book: "business", type: "move", what: "topup", acct, name: list.find(p => p.key === acct).name, amt, date: opening ? live.start : val(d, "date"), note: val(d, "note"), ...(opening ? { opening: true } : {}) }, { ...o(), also: bill && (b => paidBill(bill)(b)) }); savedNote(amt); }
  }); });
/** Either what was used, or what the provider's app shows now: the difference is the cost of sales. */
export const useForm = p => ready(() => { if (notYet()) return;
  sheet(`Update ${p.name}`, `${choices("how", { now: "Balance in the app", used: "Amount used" }, "now", "small")}${amountField("", "Amount in GH₵")}<div class="fx-split" data-sum aria-live="polite"></div><div class="fields">${dateNote({})}</div>`, {
    onOpen: d => { $("[name=amt]", d).focus(); const paint = () => { const n = toPesewas(val(d, "amt")), used = n === null ? null : pick(d, "how") === "now" ? p.left - n : n; $("[data-sum]", d).innerHTML = row("In Finance now", money(p.left)) + (used === null ? "" : used < 0 ? row("More than Finance has", money(-used), "fx-total") : row("Counted as cost of sales", money(used), "fx-total")); }; d.addEventListener("input", paint); paint(); },
    onSubmit: d => {
      const n = toPesewas(val(d, "amt")); if (n === null) throw new Error("Enter the amount like 25 or 25.50."); const used = pick(d, "how") === "now" ? p.left - n : n, at = { prepaid: { [p.key]: { checked: val(d, "date") } } };
      if (used < 0) throw new Error(`The app shows ${money(-used)} more than Finance. Record the missing top-up first.`);
      if (used > p.left) throw new Error(`Only ${money(p.left)} is left in this wallet. Record the missing top-up first.`);
      if (used) fin.add({ book: "business", type: "expense", acct: p.key, name: p.name, cat: p.cat || "data", studio: "digital", plat: p.plat || undefined, amt: used, date: val(d, "date"), note: val(d, "note") }, { ...o(), also: b => b.set(fin.root(), at, { merge: true }) }); else fin.set(at, `${p.name}: balance checked`);
      toast(used ? `${money(used)} counted as cost of sales` : "The balance matches");
    }
  }); });
export function walletForm(p) {
  sheet(p ? "Edit wallet" : "Add a wallet", `<div class="fields">${F("Name", "name", { value: p?.name, attrs: 'maxlength="40"', full: true })}${F("Counted under", "cat", { options: options({ data: CATS.business.data[0], sms: CATS.business.sms[0], other: "Other" }, p?.cat || "data") })}${F("Platform", "plat", { options: options({ "": "None", ...platforms() }, p?.plat || "") })}</div>`, {
    danger: p && !p.left ? "Remove" : "", onOpen: d => $("[name=name]", d).focus(),
    onSubmit: d => { const n = val(d, "name").trim(); if (!n) throw new Error("Enter a name."); fin.set({ prepaid: { [p?.key || fin.newId()]: { name: n, cat: val(d, "cat"), plat: val(d, "plat"), gone: false } } }, `Wallet ${p ? "changed" : "added"}: ${n}`); toast("Saved"); },
    onDanger: () => { fin.set({ prepaid: { [p.key]: { gone: true } } }, `Wallet removed: ${p.name}`); toast("Removed"); }
  });
}

// ---------- a ProfJero Connect month, in one entry ----------
export const connectMonth = m0 => ready(() => { if (notYet()) return;
  const months = []; for (let m = today().slice(0, 7); m >= live.start.slice(0, 7) && months.length < 24; m = addMonths(`${m}-01`, -1).slice(0, 7)) months.push(m);
  let old = null, load = 0;
  sheet("ProfJero Connect month", `<p class="muted">One total for the month: all sales, and the Paystack fees taken from them. The fees count as an expense.</p><div class="fields">${F("Month", "month", { options: months.map(m => `<option value="${m}" ${m === m0 ? "selected" : ""}>${monthName(m)}</option>`).join(""), full: true })}</div><p class="muted small" data-old></p>${amountField("", "Total sales in GH₵")}<div class="fields">${F("Paystack fees (GH₵)", "fee", { attrs: 'inputmode="decimal" placeholder="0.00" autocomplete="off"' })}${F("Note (optional)", "note", { attrs: 'maxlength="300"' })}</div><div data-sum aria-live="polite"></div><p class="muted small">Record sales, not profit. What you use from the provider wallets is counted as a cost separately.</p>`, {
    onOpen: d => {
      const paint = () => { const n = toPesewas(val(d, "amt")) || 0, f = toPesewas(val(d, "fee") || "0") || 0; $("[data-sum]", d).innerHTML = n ? `<div class="fx-split">${row("Sales", money(n))}${row("Paystack fees", money(-f))}${row("Added to business cash", money(n - f), "fx-total")}</div>` : ""; };
      const look = async () => { const m = val(d, "month"), k = ++load; old = undefined; $("[data-old]", d).textContent = "Checking this month…"; const e = await fin.entry(`connect_${m}`).catch(() => undefined); if (k !== load) return; old = e; const has = e && !e.deleted; $("[data-old]", d).textContent = e === undefined ? "This month couldn't be checked. Look at your connection." : has ? "This month is already recorded. Saving replaces its totals." : m === today().slice(0, 7) ? "You can record the sales so far, and update them later." : ""; $("[name=amt]", d).value = has ? plain(e.amt) : ""; $("[name=fee]", d).value = has ? plain(e.fee || 0) : ""; $("[name=note]", d).value = has ? e.note : ""; paint(); };
      $("[name=month]", d).addEventListener("change", look); d.addEventListener("input", paint); look();
    },
    onSubmit: d => {
      if (old === undefined) throw new Error("Still checking this month. Try again in a moment.");
      const amt = readAmount(d), m = val(d, "month"), fee = cedis(d, "fee", "the fees"), end = addDays(addMonths(`${m}-01`, 1), -1), { id, ...before } = old || {}, after = { ...before, book: "business", type: "income", source: "connect", studio: "digital", amt, fee, month: m, date: end < today() ? end : today(), note: val(d, "note"), deleted: false };
      fin.save([{ id: `connect_${m}`, before: old ? before : null, after }], o()); savedNote(amt);
    }
  }); });

// ---------- equipment, platforms and investments ----------
export const assetForm = edit => ready(() => { if (!edit && notYet()) return; const e = edit || { date: today(), years: 4, use: "digital" };
  sheet(edit ? "Edit equipment" : "Add equipment", `${amountField(edit ? plain(e.amt) : "", "What it cost, in GH₵")}<div class="fields">${F("What it is", "name", { value: e.name, attrs: 'maxlength="80" placeholder="e.g. Laptop"', full: true })}${dated("Date bought", "date", e.date)}${F("Useful life (years)", "years", { value: e.years, attrs: 'inputmode="numeric" maxlength="2"' })}${F("Used by", "use", { options: options({ digital: STUDIO.digital, creative: STUDIO.creative, ...platforms(), other: "Not set" }, e.use), full: true })}</div>${edit ? "" : had(false)}<p class="muted small">Paid from business cash, and kept out of your monthly expenses. Its value goes down by the same amount every month.</p>`, {
    danger: edit ? "Delete" : "", onOpen: d => $("[name=amt]", d).focus(),
    onSubmit: d => { const { rows, ...rest } = e, a = { ...rest, id: e.id || fin.newId(), kind: "asset", amt: readAmount(d), name: val(d, "name").trim(), date: val(d, "date"), years: whole(val(d, "years")), use: val(d, "use"), opening: edit ? !!e.opening : $("[name=opening]", d).checked }, bad = itemProblem(a, live.start); if (bad) throw new Error(bad); fin.saveItem(edit || null, a, { ...o(), note: edit && { text: `${a.name} changed` } }); savedNote(a.amt); },
    onDanger: () => removeItem(edit)
  }); });
export function sellForm(a) {
  sheet(`${a.name}: sold or retired`, `<p class="muted">Enter 0 if you got nothing for it. The money goes back into business cash and isn't counted as income.</p>${amountField("", "What you got for it, in GH₵")}<div class="fields">${dated("Date", "date", today(), today(), live.start)}</div>`, {
    onSubmit: d => { const n = toPesewas(val(d, "amt") || "0"); if (n === null) throw new Error("Enter the amount like 25 or 25.50."); const x = { ...a, sold: { date: val(d, "date"), amt: n } }, bad = itemProblem(x, live.start); if (bad) throw new Error(bad); fin.saveItem(a, x, { ...o(), note: { text: `${a.name}: sold or retired` } }); toast("Saved"); }
  });
}
export const platformForm = () => ready(() => { if (notYet()) return;
  sheet("Money spent building a platform", `${amountField()}<div class="fields">${F("Platform", "plat", { options: options({ ...platforms(), "+": "Add another…" }, ""), full: true })}${F("Its name", "newname", { attrs: 'maxlength="40" placeholder="e.g. BridgeConnect"', full: true, wrap: "data-new hidden" })}${dateNote({}, "What it was for")}</div>${had(false)}<p class="muted small">It leaves business cash, but isn't a monthly expense. Running costs such as hosting still belong under Add expense.</p>`, {
    onOpen: d => { $("[name=amt]", d).focus(); $("[name=plat]", d).addEventListener("change", e => { $("[data-new]", d).hidden = e.target.value !== "+"; }); },
    onSubmit: d => { const amt = readAmount(d), nm = val(d, "newname").trim(), add = val(d, "plat") === "+"; if (add && !nm) throw new Error("Enter the platform's name."); const plat = add ? fin.newId() : val(d, "plat"), opening = $("[name=opening]", d).checked; fin.add({ book: "business", type: "move", what: "platform", plat, name: add ? nm : platforms()[plat], amt, date: opening ? live.start : val(d, "date"), note: val(d, "note"), ...(opening ? { opening: true } : {}) }, { ...o(), also: add && (b => b.set(fin.root(), { platforms: { [plat]: nm } }, { merge: true })) }); savedNote(amt); }
  }); });
export const investForm = edit => ready(() => { if (!edit && notYet()) return; const e = edit || { date: today(), type: "tbill", pot: "savings", expect: 0 };
  sheet(edit ? "Edit investment" : "Add an investment", `${amountField(edit ? plain(e.amt) : "")}<div class="fields">${F("Name", "name", { value: e.name, attrs: 'maxlength="80" placeholder="e.g. 91-day treasury bill"', full: true })}${F("Type", "type", { options: options(INVEST, e.type) })}${F("From pot", "pot", { options: potOptions(e.pot) })}${dated("Date invested", "date", e.date)}${F("Matures on", "due", { type: "date", value: e.due })}${F("Return you expect (GH₵)", "expect", { value: e.expect ? plain(e.expect) : "", attrs: 'inputmode="decimal" placeholder="0.00"', help: "Only the extra, not the amount you put in." })}</div>${edit ? "" : had(false)}`, {
    danger: edit ? "Delete" : "", onOpen: d => $("[name=amt]", d).focus(),
    onSubmit: d => { const { rows, ...rest } = e, i = { ...rest, id: e.id || fin.newId(), kind: "invest", amt: readAmount(d), name: val(d, "name").trim(), type: val(d, "type"), pot: val(d, "pot"), date: val(d, "date"), due: val(d, "due"), expect: cedis(d, "expect", "the return"), opening: edit ? !!e.opening : $("[name=opening]", d).checked }, bad = itemProblem(i, live.start); if (bad) throw new Error(bad); fin.saveItem(edit || null, i, { ...o(), note: edit && { text: `${i.name} changed` } }); savedNote(i.amt); },
    onDanger: () => removeItem(edit)
  }); });
export function matureForm(i) {
  sheet(`${i.name}: money received`, `<p class="muted">Enter everything you got back. ${money(i.amt)} returns to ${POTS[i.pot].label}; anything above it is income, split into your pots.</p>${amountField(plain(i.amt + (i.expect || 0)), "Total received in GH₵")}<div class="fields">${dated("Date", "date", today(), today(), live.start)}</div>`, {
    onSubmit: d => { const n = toPesewas(val(d, "amt") || "0"); if (n === null) throw new Error("Enter the amount like 25 or 25.50."); const x = { ...i, done: { date: val(d, "date"), got: n, pct: { ...live.pct } } }, bad = itemProblem(x, live.start); if (bad) throw new Error(bad); fin.saveItem(i, x, { ...o(), note: { text: `${i.name}: ${money(n)} received` } }); savedNote(n); }
  });
}

// ---------- bills ----------
export const REPEAT = { no: "Once", weekly: "Every week", monthly: "Every month", yearly: "Every year" };
export const SUGGEST = [["Rent", "personal", "rent", "monthly"], ["ECG", "personal", "utilities", "monthly"], ["Internet", "business", "internet", "monthly"], ["Phone and data", "personal", "data", "monthly"], ["SMS units", "business", "topup:arkesel", "monthly"], ["Domains", "business", "domains", "yearly"], ["Hosting", "business", "hosting", "yearly"], ["ORC business name renewal", "business", "legal", "yearly", 7000]];
const paidBill = c => { const next = nextDue(c), costs = live.costs.flatMap(x => x.id !== c.id ? [x] : next ? [{ ...x, due: next, day: x.day || Number(x.due.slice(8)) }] : []); return b => fin.withCosts(costs)(b); };
export const payBill = c => c.acct ? topupForm(c.acct, c) : expense({ cost: { ...c, next: nextDue(c) } });
export function billForm(c, start) {
  const e = c || start || {}, at0 = e.book || "business";
  const more = b => b === "personal" ? `${F("Category", "cat", { options: options(Object.fromEntries(Object.entries(CATS.personal).filter(([k]) => !AUTO.cats.includes(k)).map(([k, v]) => [k, v[0]])), b === at0 ? e.cat : "utilities") })}${F("Paid from pot", "pot", { options: options(Object.fromEntries(POT_KEYS.map(k => [k, POTS[k].label])), e.pot || "living") })}${F("Need or want", "kind", { options: options(KINDS, e.kind || "need") })}`
    : `${F("Category", "cat", { options: options({ ...Object.fromEntries(Object.entries(CATS.business).filter(([k]) => !AUTO.cats.includes(k)).map(([k, v]) => [k, v[0]])), ...Object.fromEntries(prepaid().map(p => [`topup:${p.key}`, `Top-up: ${esc(p.name)}`])) }, e.acct ? `topup:${e.acct}` : e.cat || "hosting") })}${F("Studio", "studio", { options: options(STUDIO, e.studio || "other") })}`;
  sheet(c ? "Edit bill" : "Add a bill", `${amountField(e.amt ? plain(e.amt) : "")}${choices("book", { business: "Business", personal: "Personal" }, at0, "book")}<div class="fields">${F("Name", "name", { value: e.name, attrs: 'maxlength="60" placeholder="e.g. Rent"', full: true })}${F("Next due", "due", { type: "date", value: e.due })}${F("How often", "repeat", { options: options(REPEAT, e.repeat || "monthly") })}</div><p class="muted small" data-week hidden></p><div class="fields" data-more>${more(at0)}</div>`, {
    danger: c ? "Remove" : "", onOpen: d => { $(e.amt && !e.due ? "[name=due]" : "[name=amt]", d).focus(); const week = () => { const p = $("[data-week]", d), due = val(d, "due"); p.hidden = val(d, "repeat") !== "weekly"; p.textContent = isDay(due) ? `Due every ${weekdayOf(due)}. You're reminded the day before.` : "Choose the next due date. It sets the day of the week."; }; d.addEventListener("input", week); d.addEventListener("change", week); week(); d.addEventListener("change", x => { if (x.target.name === "book") $("[data-more]", d).innerHTML = more(x.target.value); }); },
    onSubmit: d => {
      const amt = readAmount(d), n = val(d, "name").trim(), due = val(d, "due"), book = pick(d, "book"), cat = val(d, "cat"), top = cat.startsWith("topup:") ? cat.slice(6) : ""; if (!n) throw new Error("Enter a name."); if (!isDay(due)) throw new Error("Choose when it is due.");
      const x = { id: c?.id || fin.newId(), name: n, amt, due, day: c && c.due === due && c.day ? c.day : Number(due.slice(8)), repeat: val(d, "repeat"), book, ...(book === "personal" ? { cat, pot: val(d, "pot"), kind: val(d, "kind") } : top ? { cat: prepaid().find(p => p.key === top)?.cat || "data", acct: top, studio: "digital" } : { cat, studio: val(d, "studio") }) };
      fin.setCosts([...(live.costs || []).filter(i => i.id !== x.id), x], `Bill ${c ? "changed" : "added"}: ${n}`, live.costs || []); toast("Bill saved");
    },
    onDanger: () => { if (!confirm(`Remove “${c.name}”?`)) return false; fin.setCosts(live.costs.filter(i => i.id !== c.id), `Bill removed: ${c.name}`, live.costs); toast("Removed"); }
  });
}

// ---------- goals and limits ----------
export function goalForm(id) {
  const g = id ? live.goals[id] : {}, avg = averageMonth(live.years, today(), live.start);
  sheet(id ? "Edit goal" : "Add a savings goal", `${amountField(id ? plain(g.target) : "", "Target in GH₵")}${id ? "" : `<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-em ${avg ? "" : "disabled"}>Emergency fund${avg ? `: ${money(avg * 3)}` : ""}</button></div>${avg ? '<p class="muted small">3 months of your average living costs.</p>' : '<p class="muted small">It fills in 3 months of your living costs, once you have one full month of spending.</p>'}`}<div class="fields">${F("Name", "name", { value: g.name, attrs: 'maxlength="60" placeholder="e.g. Laptop"' })}${F("Deadline (optional)", "by", { type: "date", value: g.by })}</div>`, {
    danger: id ? "Remove" : "", onOpen: d => { $("[name=amt]", d).focus(); $("[data-em]", d)?.addEventListener("click", () => { $("[name=amt]", d).value = plain(avg * 3); $("[name=name]", d).value = "Emergency fund"; }); },
    onSubmit: d => { const target = readAmount(d), n = val(d, "name").trim(); if (!n) throw new Error("Enter a name."); fin.set({ goals: { [id || fin.newId()]: { name: n, target, by: val(d, "by"), saved: g.saved || 0, done: false } } }, `Goal ${id ? "changed" : "added"}: ${n}`); toast("Goal saved"); },
    onDanger: () => { if (!confirm(`Remove “${g.name}”? The money stays in Savings.`)) return false; fin.set({ goals: { [id]: { done: true } } }, `Goal removed: ${g.name}`); toast("Removed"); }
  });
}
export function goalMoney(id) {
  const g = live.goals[id], used = Object.values(live.goals).filter(x => !x.done).reduce((t, x) => t + x.saved, 0), free = Math.max(0, (live.bal?.savings || 0) - used);
  sheet(g.name, `<p class="muted">Goals share your Savings pot. This marks part of it for this goal; no money moves. ${money(free)} of Savings isn't set aside yet.</p>${amountField(plain(g.saved), "Set aside for this goal, in GH₵")}`, {
    onOpen: d => $("[name=amt]", d).select(),
    onSubmit: d => { const n = toPesewas(val(d, "amt") || "0"); if (n === null) throw new Error("Enter the amount like 25 or 25.50."); if (n - g.saved > free) throw new Error(`Only ${money(free)} more is free in Savings.`); fin.set({ goals: { [id]: { saved: n } } }, `${g.name}: ${money(n)} set aside`, { goals: { [id]: { saved: g.saved } } }); toast("Saved"); }
  });
}
export function limitForm(key) {
  const [t, help] = key === "lend" ? ["Monthly lending limit", "You're warned before a new loan goes over it."] : ["Monthly giving limit", "For helping family and friends. Gifts and written-off loans count; tithe and church don't."];
  sheet(t, `<p class="muted">${help} Leave it empty for no limit.</p>${amountField(live.limits?.[key] ? plain(live.limits[key]) : "")}`, { onOpen: d => $("[name=amt]", d).focus(), onSubmit: d => { const n = toPesewas(val(d, "amt") || "0"); if (n === null) throw new Error("Enter the amount like 25 or 25.50."); fin.set({ limits: { [key]: n } }, `${t}: ${n ? money(n) : "none"}`, { limits: { [key]: live.limits?.[key] || 0 } }); toast("Limit saved"); } });
}
export function salaryForm() {
  const now = salaryFor(live.salary, "9999-12"), first = !live.salary?.length, m = today().slice(0, 7), from = live.salary?.some(s => s.from <= m) ? addMonths(`${m}-01`, 1).slice(0, 7) : m;
  sheet(first ? "Set your salary" : "Change your salary", `${amountField(now ? plain(now.amt) : "", "Monthly salary in GH₵")}<div class="fields">${F("Payday (day of the month)", "day", { value: now?.day || 1, attrs: 'inputmode="numeric" maxlength="2"', help: "31 means the last day in shorter months." })}</div><p class="muted small">It starts with ${monthName(from)}.${first ? "" : " Earlier months keep their amount."}</p>`, {
    onOpen: d => $("[name=amt]", d).focus(),
    onSubmit: d => { const amt = readAmount(d), day = whole(val(d, "day")); if (!(day >= 1 && day <= 31)) throw new Error("Enter a day from 1 to 31."); fin.set({ salary: changeSalary(live.salary, { amt, day }, today() < live.start ? live.start : today()) }, `Salary set to ${money(amt)}, payday ${day}`); toast("Salary saved"); }
  });
}
export function phoneForm() {
  sheet("Texts to you", `<p class="muted">Loan reminders go to this number only, on the morning they are due. Each text uses one of your ProfJero Connect units.</p><div class="fields">${F("Your number", "phone", { type: "tel", value: live.smsTo || CONTACT.phone, attrs: 'maxlength="20"', full: true })}</div>`, { onSubmit: d => { const n = val(d, "phone").replace(/[^\d+]/g, ""); if (!/^(\+?233|0)\d{9}$/.test(n)) throw new Error("Enter a Ghana number, like 055 136 5207."); fin.set({ smsTo: n }, "Reminder number changed"); toast("Saved"); } });
}
