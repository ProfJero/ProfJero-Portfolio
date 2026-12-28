// Adds invoice payments to the owner's private Finance books (admin → Finance).
// Nothing here ever sends finance data back to a page: callers only learn that it ran.
//
// links/{invoice} remembers exactly what was added for each invoice. Every run compares it with the
// invoice as it is now and corrects the difference in one atomic commit that fails if another run got
// there first, so a payment can't be counted twice, and refunds, removed payments and test marks
// put themselves right.
import { FINANCE_UID, START, delta, perDocument, fromCedis, isDay, isoDay } from "../../../sites/portfolio/public/admin/js/finance-core.js";
import { studioOf, testFilter } from "../../../sites/portfolio/public/admin/js/numbers.js";
import { verify } from "./paystack.js";
import { now } from "./firestore.js";

const ROOT = `finance/${FINANCE_UID}`, CHECK = `${ROOT}/links/_check`;
const clash = e => e.status === 409 || e.status === 412 || (e.status === 400 && /FAILED_PRECONDITION|precondition|base version|exist/i.test(e.message));
const startOf = env => env.FINANCE_START || START;
const started = env => isoDay(env.NOW || Date.now()) >= startOf(env);
const testEmails = async store => (await store.get("private/testAccounts"))?.emails || [];

/** What Finance should hold for an invoice: { paymentId: { amt, date, studio, cfee?, online? } }. */
export function wanted(inv, isTest, start = START) {
  const out = {};
  if (!inv || inv.kind === "quote" || inv.status === "draft" || isTest(inv)) return out;
  const studio = studioOf(inv), byId = new Map((inv.payments || []).map(p => [p.id, p]));
  for (const p of inv.payments || []) {
    const date = String(p.date || "").slice(0, 10), amt = fromCedis(p.amount);
    if (p.test === true || byId.get(p.refundOf)?.test === true || !isDay(date) || date < start || !amt) continue;
    let id = String(p.id || `${date}_${amt}`).replace(/[^\w-]/g, "_"); while (out[id]) id += "_2";
    out[id] = { amt, date, studio };
    if (p.method !== "paystack") continue;
    // The client's own fee: paid on top of the invoice amount, and handed back when a refund covers it.
    const cfee = p.kind === "refund" ? Math.min(0, -(fromCedis(p.charged) + amt)) : fromCedis(p.fee);
    if (cfee) out[id].cfee = cfee;
    if (p.kind !== "refund" && p.recordedBy === "Paystack") out[id].online = p.id;
  }
  return out;
}

/** The entries one payment turns into, by id. */
function entriesOf(key, inv, pid, row) {
  if (!row) return {};
  const base = { book: "business", amt: row.amt, date: row.date, studio: row.studio, note: "", auto: true, invoice: key, payment: pid, number: String(inv?.number || row.number || ""), client: String(inv?.clientName || row.client || "").slice(0, 120) };
  return {
    [`inv_${key}_${pid}`]: { ...base, type: "income", source: "invoice" },
    ...(row.cfee ? { [`cfee_${key}_${pid}`]: { ...base, type: "income", source: "onlinefee", amt: row.cfee } } : {}),
    ...(row.fee ? { [`fee_${key}_${pid}`]: { ...base, type: "expense", source: "invoice", cat: "fees", amt: row.fee } } : {})
  };
}
const same = (a, b) => !!a && !!b && ["amt", "date", "studio", "cfee", "fee"].every(k => (a[k] || 0) === (b[k] || 0));

/** Brings Finance in line with one invoice. `fees` = Paystack's charges already known, by payment reference. */
export async function syncInvoice(env, store, key, { fees = {}, tests, seen } = {}) {
  if (!started(env)) return "not started";
  const { isTest } = testFilter(tests || await testEmails(store));
  for (let attempt = 1; attempt <= 5; attempt++) {
    // The link is read before the invoice: then whoever commits last has also seen the newest invoice.
    // `seen` = copies a check already has. They are only good for noticing that nothing changed.
    const link = seen ? seen.link : await store.get(`${ROOT}/links/${key}`), inv = seen ? seen.inv : await store.get(`invoices/${key}`);
    const old = link?.rows || {}, rows = wanted(inv, isTest, startOf(env));
    if (seen) {
      if (new Set([...Object.keys(old), ...Object.keys(rows)]).size === Object.keys(old).length && !link?.feeMissing && Object.keys(old).every(id => rows[id] && same(old[id], { ...rows[id], fee: old[id].fee }))) return "unchanged";
      seen = null; attempt--; continue;
    }
    let missing = false;
    for (const [pid, r] of Object.entries(rows)) {
      if (!r.online) continue;
      const known = old[pid]?.fee ?? fees[r.online] ?? await verify(env, r.online).then(g => g?.fees, e => { console.error("[finance] fee", e.message); });
      if (Number.isInteger(known)) r.fee = known; else missing = true;      // the income still counts; the fee is asked for again at the next check
      delete r.online;
    }
    const ids = [...new Set([...Object.keys(old), ...Object.keys(rows)])].filter(id => !same(old[id], rows[id]));
    if (!ids.length && !!link?.feeMissing === missing) return "unchanged";
    const changes = [], writes = [], at = now();
    for (const pid of ids) {
      const before = entriesOf(key, inv, pid, old[pid]), after = entriesOf(key, inv, pid, rows[pid]);
      for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
        const b = before[id], a = after[id];
        changes.push({ before: b, after: a });
        writes.push({ path: `${ROOT}/entries/${id}`, data: { ...(a || b), deleted: !a, sort: `${(a || b).date}T${at.__ts.slice(11, 19)}`, by: "Hub", updatedAt: at, ...(b ? {} : { createdAt: at }) }, merge: true });
        // A new payment isn't a correction, so only changes and removals go in the history.
        if (b) writes.push({ path: `${ROOT}/history/${id}_${Date.parse(at.__ts)}`, data: { at, by: "Hub (automatic)", action: a ? "edited" : "deleted", entry: id, text: a ? `Invoice ${b.number} changed` : `Invoice ${b.number}: payment removed, or marked as test`, before: b, after: a || null }, exists: false });
      }
      if (rows[pid]) Object.assign(rows[pid], { number: String(inv.number || ""), client: String(inv.clientName || "").slice(0, 120) });
    }
    for (const id of Object.keys(rows)) if (same(old[id], rows[id])) rows[id] = old[id];
    const { state, years } = perDocument(delta(changes));
    if (Object.keys(state).length) writes.push({ path: ROOT, increment: state });
    for (const [y, inc] of Object.entries(years)) writes.push({ path: `${ROOT}/years/${y}`, increment: inc });
    writes.push({ path: `${ROOT}/links/${key}`, data: { rows, feeMissing: missing, updatedAt: at }, ...(link ? { updateTime: link._updateTime } : { exists: false }) });
    try { await store.commit(writes); return "updated"; }
    catch (e) { if (!clash(e)) throw e; await new Promise(r => setTimeout(r, 40 * attempt + Math.random() * 60)); }
  }
  throw new Error(`Finance could not be updated for ${key}: it kept changing`);
}
/** For use after a payment: a problem here never affects the payment, and the next check puts it right. */
export const syncQuietly = (env, store, key, o) => syncInvoice(env, store, key, o).catch(e => { console.error("[finance]", e.message); return "error"; });

/**
 * Checks the invoices that changed since the last check (when Finance opens, and every morning).
 * Starts again from the first day when the list of test accounts changed. At most 12 corrections at a time;
 * the next check carries on where this one stopped.
 */
export async function checkFinance(env, store, { force = false } = {}) {
  if (!started(env)) return "not started";
  const last = await store.get(CHECK), at = env.NOW || Date.now();
  if (!force && last?.ran && at - Date.parse(last.ran) < 5 * 6e4 && !last.more) return "recent";
  const tests = await testEmails(store), key = [...tests].sort().join(",");
  const from = last?.upTo && last.tests === key ? last.upTo : `${startOf(env)}T00:00:00.000Z`, LIMIT = 40;
  const list = await store.query("invoices", [["updatedAt", ">=", { __ts: new Date(Date.parse(from) - 1).toISOString() }]], { orderBy: ["updatedAt", "asc"], limit: LIMIT });
  const links = new Map();
  for (const [path, d] of await store.getAll(list.map(i => `${ROOT}/links/${i.id}`))) links.set(path.split("/").pop(), d);
  let upTo = from, fixed = 0, more = list.length === LIMIT, failed = false;
  for (const i of list) {
    if (fixed >= 12) { more = true; break; }
    const r = await syncQuietly(env, store, i.id, { tests, seen: { inv: i, link: links.get(i.id) } });
    if (r === "updated") fixed++;
    if (r === "error") failed = true;
    if (!failed) upTo = i.updatedAt;           // stay before one that failed, so it is tried again
  }
  // Paystack fees that weren't known yet.
  if (!fixed) for (const l of await store.queryIn(ROOT, "links", [["feeMissing", "==", true]], { limit: 5 })) await syncQuietly(env, store, l.id, { tests });
  await store.set(CHECK, { ran: new Date(at).toISOString(), upTo, tests: key, more }, { merge: true });
  return fixed ? "updated" : "unchanged";
}
