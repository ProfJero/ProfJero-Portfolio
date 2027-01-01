// The figures HQ shows. Twice a day (06:15 and 18:15, or "Refresh now") they are collected into one record,
// hqData/latest, that only this server can open. Each visit then reads that record, never every platform.
//   Hub      its own invoices, bookings, quotes, projects, chats and leads
//   Connect  GET /hq/summary, with HQ_SUMMARY_KEY. Only listed fields are kept.
//   EduPro   a function that returns whole numbers, with EDUPRO_HQ_KEY. Off until that is set up.
// Nothing here holds a client's name, phone number or email address. If one platform can't be reached, its last
// figures stay, marked as old: never a false zero.
import { now } from "./firestore.js";
import { Stop } from "./admin.js";
import { moneyRows, total, testFilter, isoDay, addDays } from "../../../sites/portfolio/public/admin/js/numbers.js";
import { FINANCE_UID, POTS, POT_KEYS } from "../../../sites/portfolio/public/admin/js/finance-core.js";
import { forPerson, attention } from "../../../sites/portfolio/public/admin/js/hq/figures.js";
import { stageKey } from "../../../shared/assets/js/utils.js";

const at = env => env.NOW || Date.now(), iso = env => new Date(at(env)).toISOString(), CONNECT = env => env.CONNECT_URL || "https://profjero-sms-api-prod.amoakob947.workers.dev";
const num = (v, max = 1e9) => { const n = typeof v === "number" ? v : NaN; return Number.isFinite(n) && Math.abs(n) <= max ? Math.round(n * 100) / 100 : null; }, count = v => Math.max(0, Math.round(num(v) ?? 0));
const PRIVATE = /[^\s@"]+@[^\s@"]+\.[a-z]{2,}|(?<!\d)(?:\+?233|0)[\s-]?[2-5]\d(?:[\s-]?\d){7}(?!\d)/i;
const words = (v, max) => { const t = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max); if (PRIVATE.test(t)) throw new Error("personal data refused"); return t; };
const when = v => typeof v === "string" && !isNaN(Date.parse(v)) ? new Date(v).toISOString() : "";
export const REFRESH_MINUTES = 10;

// ---------- Hub ----------
export async function hubFigures(env, store) {
  const today = isoDay(at(env)), week = new Date(at(env) - 7 * 864e5), month = `${today.slice(0, 7)}-01`, lastTo = addDays(month, -1), lastFrom = `${lastTo.slice(0, 7)}-01`, base = ["email", "test"];
  const recent = (c, f, more = []) => store.query(c, [[f, ">=", week]], { limit: 300, select: [...base, f, ...more] });
  const [test, invoices, bookings, orders, chats, messages, toConfirm, toPrepare, projects, joined, leads] = await Promise.all([
    store.get("private/testAccounts"), store.query("invoices", [], { limit: 2000, select: ["kind", "status", "total", "amountPaid", "dueDate", "payments", "email", "clientEmail", "test"] }),
    recent("bookings", "createdAt"), recent("orders", "createdAt"), recent("threads", "lastAt"), recent("messages", "createdAt", ["service"]),
    store.query("bookings", [["status", "==", "pending"]], { limit: 100, select: base }), store.query("orders", [["status", "==", "requested"]], { limit: 100, select: base }),
    store.query("clientProjects", [], { limit: 300, select: [...base, "status", "stages", "approvals"] }),
    store.query("users", [["createdAt", ">=", new Date(`${month}T00:00:00Z`)]], { limit: 300, select: base }), store.query("leads", [], { limit: 300, select: base })]);
  const { isTest, real } = testFilter(test?.emails || []), rows = moneyRows(invoices, isTest), sum = (a, b) => total(rows, a, b), n = l => real(l).length;
  const ids = [...new Set([...joined, ...leads].map(u => u.id))], flags = await store.getAll(ids.map(id => `clientFlags/${id}`)), flag = u => flags.get(`clientFlags/${u.id}`) || {};
  const owed = real(invoices).filter(i => i.kind !== "quote" && ["sent", "partial"].includes(i.status)).map(i => ({ due: i.dueDate || "", left: Math.max(0, (Number(i.total) || 0) - (Number(i.amountPaid) || 0)) })).filter(i => i.left > .004), late = owed.filter(i => i.due && i.due < today), add = l => num(l.reduce((t, i) => t + i.left, 0));
  const open = real(projects).filter(p => !["completed", "cancelled"].includes(p.status)), people = real(leads).filter(u => !flag(u).student);
  return {
    at: iso(env), money: { today: sum(today, today), yesterday: sum(addDays(today, -1), addDays(today, -1)), month: sum(month, today), last: sum(lastFrom, lastTo) },
    unpaid: { value: add(owed), count: owed.length }, overdue: { value: add(late), count: late.length, days: late.length ? Math.max(...late.map(i => Math.round((Date.parse(today) - Date.parse(i.due)) / 864e5))) : 0 },
    week: { bookings: n(bookings), quotes: n(orders), chats: n(chats), messages: real(messages).filter(m => m.service !== "Waitlist").length, waitlist: real(messages).filter(m => m.service === "Waitlist").length },
    projects: { active: open.length, approvals: open.reduce((t, p) => t + (p.stages || []).filter(s => s.review && !s.done && !(p.approvals || {})[stageKey(s)]).length, 0) },
    todo: { bookings: n(toConfirm), quotes: n(toPrepare) },
    leads: { joined: real(joined).filter(u => !flag(u).student).length, waiting: people.filter(u => !flag(u).followUps?.length).length, followed: people.filter(u => flag(u).followUps?.length).length }
  };
}

// ---------- Connect ----------
async function ask(env, url, init) {
  const r = await (env.FETCH || fetch)(url, { ...init, signal: AbortSignal.timeout(20000) });
  if (!r.ok) {
    // Connect says why in one word. Only known words are kept.
    const said = await r.json().then(d => d?.error, () => ""), why = r.status === 401 ? "key" : r.status === 404 ? "off" : ["try_later", "unavailable", "refused"].includes(said) ? said : said?.code === "temporarily_unavailable" ? "try_later" : "";
    throw Object.assign(new Error(`answered ${r.status} ${why}`), { why });
  }
  return r.json();
}
const line = x => ({ sales: num(x?.sales) ?? 0, profit: num(x?.profit), orders: count(x?.orders) });
const period = p => { if (!p?.total || num(p.total.sales) === null) throw new Error("unexpected reply"); return { data: line(p.data), checkers: line(p.checkers), sms: line(p.sms), total: line(p.total), fees: num(p.paystackFees) ?? 0 }; };
/** Sales and status are asked for separately, so when one fails the other still shows, next to the last figures of the first. */
export async function connectFigures(env, last) {
  const get = part => ask(env, `${CONNECT(env)}/hq/summary?part=${part}`, { headers: { authorization: `Bearer ${env.HQ_SUMMARY_KEY}` } });
  const both = [], why = {};
  for (const [part, read] of [["sales", salesOf], ["status", statusOf]]) try { both.push(read(await get(part))); } catch (e) { console.error("[hq] connect", part, e.message); why[part] = e.why || "unknown"; both.push(null); }
  const [sales, status] = both; if (!sales && !status) throw Object.assign(new Error("both parts failed"), { why: why.sales, logged: true });
  const keep = (...keys) => Object.fromEntries(keys.filter(k => last?.[k] !== undefined).map(k => [k, last[k]]));
  return { ...(sales || { at: "", ...keep("at", "periods", "money", "incomplete"), ...(last?.periods ? { old: true } : {}) }), ...(status || keep("statusAt", "wallets", "sms", "refunds", "held", "alerts", "alertsOff")), ...(Object.keys(why).length ? { why } : {}) };
}
function salesOf(a) {
  const p = { today: period(a.today), yesterday: period(a.yesterday), month: period(a.thisMonth), last: period(a.lastMonth) };
  return { at: when(a.at), incomplete: a.incomplete === true, periods: p,
    money: { today: p.today.total.sales, yesterday: p.yesterday.total.sales, month: p.month.total.sales, last: p.last.total.sales } };
}
function statusOf(b) {
  return {
    statusAt: when(b.at),
    wallets: (b.wallets || []).slice(0, 12).map(w => ({ name: words(w.name, 40), balance: num(w.balance), unit: w.unit === "credits" ? "credits" : "GHS", low: w.low === true, at: when(w.checkedAt) })),
    sms: { left: num(b.smsUnits?.withArkesel), held: num(b.smsUnits?.heldByCustomers) },
    refunds: { data: num(b.openRefunds?.data), checkers: num(b.openRefunds?.checkers), owed: count(b.openRefunds?.owedByProviders) }, held: { data: count(b.heldOrders?.data), checkers: count(b.heldOrders?.checkers) },
    alerts: (b.alerts || []).slice(0, 30).map(x => ({ level: ["error", "warning"].includes(x.level) ? x.level : "info", title: words(x.title, 90) })),
    alertsOff: b.alertsAvailable === false
  };
}

// ---------- EduPro ----------
// The publishable key only names the project; it is in EduPro's own web page. EDUPRO_HQ_KEY is the secret one.
const EDUPRO = "https://nhfrjayhywzsfhacftdj.supabase.co/rest/v1/rpc/hq_counts", EDUPRO_PUBLIC = "sb_publishable_f5LQkpaqQloUvdh-SQfqkQ_Do8BCZ_c";
export const EDUPRO_COUNTS = ["classes", "activeStudents", "coTeachers", "liveClasses", "lessonsCompleted", "quizzesTaken"];
/** Whole numbers from a fixed list; anything else in the reply is dropped. */
export async function eduproFigures(env) {
  const d = await ask(env, EDUPRO, { method: "POST", headers: { apikey: EDUPRO_PUBLIC, "content-type": "application/json" }, body: JSON.stringify({ p_key: env.EDUPRO_HQ_KEY }) });
  return { at: iso(env), ...Object.fromEntries(EDUPRO_COUNTS.map(k => { if (!Number.isInteger(d[k]) || d[k] < 0) throw new Error("unexpected reply"); return [k, d[k]]; })) };
}

// ---------- collecting ----------
/** Collects everything into hqData/latest. `slot` names a scheduled run, so the same one never runs twice. */
export async function collect(env, store, { slot = "" } = {}) {
  const old = await store.get("hqData/latest"), today = isoDay(at(env)); if (slot && old?.slot === slot) return { done: false, snap: old };
  const one = async (name, on, get) => {
    if (!on) return { off: true };
    try { return await get(); } catch (e) { if (!e.logged) console.error("[hq]", name, e.message); const last = old?.[name], why = e.why ? { why: { sales: e.why, status: e.why } } : {}; return last && !last.off ? { ...last, old: true, ...why } : { off: true, failed: true, ...why }; }
  };
  const [hub, connect, edupro] = await Promise.all([one("hub", true, () => hubFigures(env, store)), one("connect", env.LIVE && env.HQ_SUMMARY_KEY, () => connectFigures(env, old?.connect?.off ? null : old?.connect)), one("edupro", env.LIVE && env.EDUPRO_HQ_KEY, () => eduproFigures(env))]);
  // Yesterday is over, so "yesterday" from an older collection would be the wrong day.
  for (const x of [hub, connect]) if (x.old && x.money && x.at && String(x.at).slice(0, 10) !== today) x.money = { ...x.money, today: null, yesterday: null, ...(String(x.at).slice(0, 7) !== today.slice(0, 7) ? { last: null, month: null } : {}) };
  const snap = { at: iso(env), day: today, slot: slot || old?.slot || "", hub, connect, edupro }, y = addDays(today, -1), writes = [{ path: "hqData/latest", data: snap }];
  // One small record per finished day, for fair comparisons later on.
  const days = { hub: hub.off || hub.old ? undefined : hub.money.yesterday, connect: connect.off || connect.old || !connect.money ? undefined : connect.money.yesterday };
  if (slot.endsWith("T06") && Object.values(days).some(v => v !== undefined)) writes.push({ path: `hqData/day_${y}`, data: { ...Object.fromEntries(Object.entries(days).filter(([, v]) => v !== undefined)), at: now() } });
  await store.commit(writes);
  return { done: true, snap };
}

// ---------- what one person sees ----------
/** Totals from Finance, read when asked and never stored again. Only for someone it was ticked for. */
async function financeFor(env, store, access) {
  if (!access.business && !access.personal) return {};
  const f = await store.get(`finance/${FINANCE_UID}`), soon = addDays(isoDay(at(env)), 7), bal = f?.bal || {}, int = v => Number.isInteger(v) ? v : 0; if (!f) return {};
  const bills = book => { const l = (f.costs || []).filter(c => (c.book || "business") === book && c.due <= soon); return { count: l.length, amt: l.reduce((t, c) => t + int(c.amt), 0) }; };
  return {
    business: { cash: int(bal.business), prepaid: Object.values(f.pre || {}).reduce((t, v) => t + int(v), 0), bills: bills("business") },
    personal: { pots: POT_KEYS.map(k => ({ label: POTS[k].label, left: int(bal[k]) })), owed: int(f.debt?.pout), debts: int(f.debt?.pin), bills: bills("personal") }
  };
}
export async function summary(env, store, access) {
  const [docs, finance] = await Promise.all([store.getAll(["hqData/latest", "hqData/handled"]), financeFor(env, store, access)]), snap = docs.get("hqData/latest");
  return forPerson(snap && Object.fromEntries(Object.entries(snap).filter(([k]) => !k.startsWith("_"))), access, { handled: docs.get("hqData/handled")?.items || {}, finance });
}
export async function refresh(env, store) {
  const old = await store.get("hqData/latest"), wait = old ? Math.ceil(REFRESH_MINUTES - (at(env) - Date.parse(old.at)) / 6e4) : 0;
  if (wait > 0) throw new Stop(429, `These figures are less than ${REFRESH_MINUTES} minutes old. Try again in ${wait} minute${wait === 1 ? "" : "s"}.`);
  await collect(env, store);
}
/** Hides one item for everyone until it changes. Only something that is really on this person's list. */
export async function handle(env, store, access, id) {
  const docs = await store.getAll(["hqData/latest", "hqData/handled"]), snap = docs.get("hqData/latest"), items = docs.get("hqData/handled")?.items || {}, x = snap && attention(snap, access.businesses, items).find(i => i.id === id); if (!x) return;
  const all = new Set(attention(snap, ["connect", "hub"]).map(i => i.id));
  await store.commit([{ path: "hqData/handled", data: { items: { ...Object.fromEntries(Object.entries(items).filter(([k]) => all.has(k))), [id]: x.title } } }]);
}
