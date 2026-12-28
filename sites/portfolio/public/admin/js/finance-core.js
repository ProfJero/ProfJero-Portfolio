// Every Finance sum is worked out here, from plain records, so the admin and the Hub's server always
// agree and it can be tested without a browser or a database (tests/finance.test.mjs).
//
// Money is always whole pesewas (GH₵ 1 = 100). Days are Ghana days, the same as UTC.
// Where it is kept:  finance/{uid}                balances, percentages, wallets, known costs
//                    finance/{uid}/years/2027     totals per month, so the dashboard never rereads entries
//                    finance/{uid}/entries/{id}   one record per amount
//                    finance/{uid}/history/{id}   who changed what, before and after
//                    finance/{uid}/receipts/{id}  optional photos, read only when opened
//                    finance/{uid}/links/{id}     what the server already added for each invoice
export const FINANCE_UID = "jfN9Vmp4dcTP4zIiYhGIydqtj252";   // the only account that may see Finance (also in firestore.rules)
export const START = "2027-01-01";                            // nothing dated earlier is counted (also in firestore.rules)

export const isoDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => isoDay(Date.parse(iso) + n * 864e5);
export const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !isNaN(Date.parse(s)) && isoDay(Date.parse(s)) === s;

export const POTS = {
  tithe: { label: "Tithe", color: "#7C3AED", pct: 10 }, living: { label: "Living", color: "#0A60EE", pct: 45 },
  savings: { label: "Savings", color: "#0B7A5C", pct: 25 }, growth: { label: "Personal growth", color: "#C2570C", pct: 20 }
};
export const POT_KEYS = Object.keys(POTS);
export const DEFAULT_PCT = Object.fromEntries(POT_KEYS.map(k => [k, POTS[k].pct]));
export const STUDIO = { digital: "Digital Studio", creative: "Creative Studio", other: "Not set" };
export const CATS = {
  business: { hosting: ["Hosting", "server"], sms: ["SMS units", "comment-sms"], data: ["Data bundles for resale", "wifi"], domains: ["Domains", "globe"], equipment: ["Equipment", "laptop"], printing: ["Printing materials", "print"], transport: ["Transport for work", "bus"], marketing: ["Marketing", "bullhorn"], fees: ["Fees", "receipt"], other: ["Other", "ellipsis"] },
  personal: { food: ["Food", "utensils"], transport: ["Transport", "bus"], data: ["Data / airtime", "mobile-screen"], rent: ["Rent", "house"], family: ["Family and giving", "people-roof"], church: ["Church", "church"], clothing: ["Clothing", "shirt"], health: ["Health", "heart-pulse"], fun: ["Fun", "face-smile"], other: ["Other", "ellipsis"] }
};
export const KINDS = { need: "Need", want: "Want", gave: "Gave" };
export const SOURCES = {
  business: { invoice: "Hub invoice", onlinefee: "Online fee paid by client", connect: "ProfJero Connect", edupro: "EduPro", cash: "Cash job", other: "Other" },
  personal: { business: "From the business", gift: "Gift", salary: "Salary", other: "Other" }
};
/** A sensible first guess; the last choice for each category is remembered after that. */
export const guess = cat => ({ pot: cat === "church" ? "tithe" : "living", kind: ["church", "family"].includes(cat) ? "gave" : ["fun", "clothing"].includes(cat) ? "want" : "need" });

// ---------- amounts ----------
/** "1,500.55" → 150055. Null when it isn't an amount with at most two decimals. Never goes through a decimal number. */
export function toPesewas(text) {
  const m = /^(\d{1,8})(?:\.(\d{0,2}))?$|^\.(\d{1,2})$/.exec(String(text ?? "").replace(/GH₵|[\s,]/g, ""));
  return m ? Number(m[1] || 0) * 100 + Number((m[2] ?? m[3] ?? "").padEnd(2, "0")) : null;
}
/** An amount from an invoice, which is saved in cedis. */
export const fromCedis = n => Math.round((Number(n) || 0) * 100);
export const plain = p => { const a = Math.abs(p); return `${p < 0 ? "-" : ""}${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}`; };
export const money = p => { const a = Math.abs(p || 0); return `${p < 0 ? "− " : ""}GH₵ ${Math.floor(a / 100).toLocaleString("en-US")}.${String(a % 100).padStart(2, "0")}`; };

// ---------- splitting ----------
export const pctOk = p => !!p && POT_KEYS.every(k => Number.isInteger(p[k]) && p[k] >= 0 && p[k] <= 100) && POT_KEYS.reduce((t, k) => t + p[k], 0) === 100;
/** Rounded down for every pot; what is left over goes to Savings, so the parts always add up exactly. */
export function split(amt, pct) {
  if (!Number.isInteger(amt) || amt <= 0) throw new Error("Enter an amount.");
  if (!pctOk(pct)) throw new Error("The percentages must total 100%.");
  const out = Object.fromEntries(POT_KEYS.map(k => [k, Math.floor(amt * pct[k] / 100)]));
  out.savings += amt - POT_KEYS.reduce((t, k) => t + out[k], 0);
  return out;
}
export const leftover = (amt, pct) => split(amt, pct).savings - Math.floor(amt * pct.savings / 100);

// ---------- what an entry does to the totals ----------
/** { "bal.business": n, "y.2027.m.01.b.in": n, … } for one entry. A deleted entry does nothing. */
export function effects(e) {
  const out = {}, add = (k, n) => { if (n) out[k] = (out[k] || 0) + n; };
  if (!e || e.deleted) return out;
  const n = e.amt, [y, mm, dd] = e.date.split("-"), b = k => add(`y.${y}.m.${mm}.b.${k}`, n), p = (k, v = n) => add(`y.${y}.m.${mm}.p.${k}`, v);
  if (e.type === "opening") add(`bal.${e.pot || "business"}`, n);
  else if (e.book === "business") {
    add("bal.business", e.type === "income" ? n : -n);
    if (e.type === "income") { b("in"); b(`src.${e.source}`); b(`st.${e.studio}.in`); }
    if (e.type === "expense") { b("out"); b(`cat.${e.cat}`); b(`st.${e.studio}.out`); }
    if (e.type === "pay") b("pay");
  } else if (e.type === "income") {
    p("in"); p(`src.${e.source}`);
    for (const k of POT_KEYS) { add(`bal.${k}`, e.split[k]); p(`pot.${k}.in`, e.split[k]); }
  } else {
    add(`bal.${e.pot}`, -n); p("out"); p(`cat.${e.cat}`); p(`kind.${e.kind}`); p(`pot.${e.pot}.out`); p(`day.${dd}.${e.kind}`);
  }
  return out;
}
/** The change in every total for a list of { before, after }. Undoing the old and adding the new keeps edits exact. */
export function delta(changes) {
  const out = {};
  for (const { before, after } of changes) {
    for (const [k, n] of Object.entries(effects(before))) out[k] = (out[k] || 0) - n;
    for (const [k, n] of Object.entries(effects(after))) out[k] = (out[k] || 0) + n;
  }
  return Object.fromEntries(Object.entries(out).filter(([, n]) => n));
}
/** The same changes as one set of increments per document: { state: {…}, years: { 2027: {…} } }, with dotted keys. */
export function perDocument(d) {
  const state = {}, years = {};
  for (const [k, n] of Object.entries(d)) {
    const m = /^y\.(\d{4})\.(.+)$/.exec(k);
    if (m) (years[m[1]] ||= {})[m[2]] = n; else state[k] = n;
  }
  return { state, years };
}
export function nest(flat, wrap = x => x) {
  const out = {};
  for (const [k, v] of Object.entries(flat)) { const p = k.split("."), last = p.pop(); let o = out; for (const x of p) o = o[x] ||= {}; o[last] = wrap(v); }
  return out;
}

// ---------- entries ----------
/** Null when the entry can be saved, otherwise what is wrong in plain words. The database rules check the same. */
export function problem(e, start = START, today = isoDay()) {
  if (!Number.isInteger(e.amt) || e.amt < 0 || (!e.amt && e.type !== "opening")) return "Enter an amount.";
  if (e.amt > 1e10) return "That amount is too large.";
  if (!isDay(e.date)) return "Choose a date.";
  if (e.date < start) return "Finance starts on " + longDay(start) + ". Choose that day or later.";
  if (e.date > today) return "The date can't be in the future.";
  if (String(e.note || "").length > 300) return "Keep the note under 300 characters.";
  if (e.type === "opening") return null;
  if (e.type === "income" && !SOURCES[e.book]?.[e.source]) return "Choose where the money came from.";
  if (e.type === "expense" && !CATS[e.book]?.[e.cat]) return "Choose a category.";
  if (e.book === "business" && e.type !== "pay" && !STUDIO[e.studio]) return "Choose a studio.";
  if (e.book === "personal" && e.type === "expense" && (!POTS[e.pot] || !KINDS[e.kind])) return "Choose a pot, and need, want or gave.";
  if (e.split && POT_KEYS.reduce((t, k) => t + e.split[k], 0) !== e.amt) return "The split doesn't add up.";
  return null;
}
export const longDay = d => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const shortDay = d => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const titleOf = e => e.type === "opening" ? `Opening amount: ${e.pot ? POTS[e.pot].label : "business"}`
  : e.type === "pay" ? "Paid to myself"
  : e.type === "expense" ? e.source === "invoice" ? `Paystack fee, ${e.number}` : CATS[e.book][e.cat]?.[0] || e.cat
  : e.source === "invoice" ? `${e.amt < 0 ? "Refund, " : "Invoice "}${e.number}` : e.source === "onlinefee" ? `${e.amt < 0 ? "Online fee refunded" : "Online fee paid by client"}, ${e.number}` : SOURCES[e.book][e.source] || e.source;
/** + for money in, − for money out, as it should be shown. */
export const signed = e => ["income", "opening"].includes(e.type) ? e.amt : -e.amt;

// ---------- dashboard ----------
const at = (o, path) => path.split(".").reduce((x, k) => x?.[k], o) || 0;
const top = (o, n) => Object.entries(o || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n);
export const LOW = .2, COST_DAYS = 30;
/** Costs due in the next 30 days, late ones first. */
export const dueCosts = (costs, today) => (costs || []).filter(c => c.due <= addDays(today, COST_DAYS)).sort((a, b) => a.due.localeCompare(b.due));
/** The next time a repeating cost is due (31 January → 28 February → 31 March: `day` keeps the original day). */
export function nextDue(c) {
  if (!["monthly", "yearly"].includes(c.repeat)) return null;
  const [y, m] = c.due.split("-").map(Number), day = c.day || Number(c.due.slice(8)), n = c.repeat === "monthly" ? m : m + 11;
  const last = new Date(Date.UTC(y, n + 1, 0)).getUTCDate();
  return isoDay(Date.UTC(y, n, Math.min(day, last)));
}
/** Everything the Money overview shows. `years` = { 2027: that year's totals }, `last` = the latest entry with a split. */
export function overview({ state = {}, years = {}, last = null, today = isoDay() }) {
  const y = today.slice(0, 4), mm = today.slice(5, 7), months = years[y]?.m || {}, m = months[mm] || {}, sum = path => Object.values(months).reduce((t, x) => t + at(x, path), 0);
  const line = (i, o) => ({ in: i, out: o, profit: i - o });
  const bal = Object.fromEntries(["business", ...POT_KEYS].map(k => [k, at(state, `bal.${k}`)]));
  const monday = addDays(today, -((new Date(today).getUTCDay() + 6) % 7)), week = { need: 0, want: 0, gave: 0 };
  for (let d = monday; d <= today; d = addDays(d, 1)) for (const k of Object.keys(week)) week[k] += at(years[d.slice(0, 4)], `m.${d.slice(5, 7)}.p.day.${d.slice(8)}.${k}`);
  const costs = dueCosts(state.costs, today), due = costs.reduce((t, c) => t + c.amt, 0), warnings = [];
  if (due > bal.business) warnings.push({ book: "business", key: "costs", due, short: due - bal.business });
  const pots = POT_KEYS.map(k => { const given = last?.split?.[k] || 0, low = given > 0 && bal[k] < given * LOW; if (low || bal[k] < 0) warnings.push({ book: "personal", key: k, left: bal[k], given }); return { key: k, left: bal[k], given, low: low || bal[k] < 0, share: given > 0 ? Math.max(0, Math.min(100, Math.round(bal[k] / given * 100))) : null }; });
  return {
    bal, pots, warnings, costs, due,
    month: line(at(m, "b.in"), at(m, "b.out")), year: line(sum("b.in"), sum("b.out")), paidMonth: at(m, "b.pay"),
    studios: Object.keys(STUDIO).map(k => ({ key: k, ...line(at(m, `b.st.${k}.in`), at(m, `b.st.${k}.out`)) })).filter(s => s.in || s.out),
    topBusiness: top(m.b?.cat, 5), topPersonal: top(m.p?.cat, 5),
    week: { ...week, total: week.need + week.want + week.gave, from: monday },
    kinds: Object.fromEntries(Object.keys(KINDS).map(k => [k, at(m, `p.kind.${k}`)])), personalMonth: { in: at(m, "p.in"), out: at(m, "p.out") }
  };
}
