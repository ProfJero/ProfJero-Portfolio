// Every figure on the dashboard and the Reports page is worked out here, from plain records, so it
// can be tested without a browser or a database (tests/admin-numbers.test.mjs).
// Days are Ghana days (the same as UTC). "Test" records never count.

const DAY = 864e5;
export const isoDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => isoDay(Date.parse(iso) + n * DAY);
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const lower = s => String(s || "").trim().toLowerCase();

// ============================ VISITS ============================
/** The days (oldest first) the dashboard needs: today, plus two full weeks before it. */
export const visitDays = (today = isoDay()) => Array.from({ length: 15 }, (_, i) => addDays(today, i - 14));

/**
 * One visit = one browser session on either website.
 *   daily     { "2026-12-28": 12, … }   both websites together
 *   totals    [portfolio, hub]          each website's running total
 *   firstDay  the first day ever counted
 */
export function visitStats({ daily = {}, totals = [], firstDay = "", today = isoDay() }) {
  const days = visitDays(today), n = d => Number(daily[d]) || 0, sum = list => list.reduce((t, d) => t + n(d), 0);
  const counted = Object.values(daily).reduce((t, v) => t + (Number(v) || 0), 0);
  const fullWeek = sum(days.slice(7, 14)), weekBefore = sum(days.slice(0, 7));   // both end before today, so both are whole weeks
  return {
    today: n(today), week: sum(days.slice(-7)), fortnight: sum(days.slice(-14)),
    // Never less than the days we can see, whatever happened to a running total.
    all: Math.max(totals.reduce((t, v) => t + (Number(v) || 0), 0), counted),
    series: days.slice(-14).map(date => ({ date, visits: n(date) })),
    fullWeek, weekBefore, trend: compare(fullWeek, weekBefore, { complete: !!firstDay && firstDay <= days[0], least: 20 })
  };
}

/**
 * A fair comparison: { kind: "none" | "new" | "same" | "up" | "down", pct }.
 * No percentage when the earlier period is incomplete or tiny, or when the change is too big for
 * a percentage to mean anything (then `pct` is null and the two numbers speak for themselves).
 */
export function compare(now, before, { complete = true, least = 0 } = {}) {
  if (!complete) return { kind: "none", pct: null };
  if (before <= 0 || before < least) return { kind: now > before ? "new" : "none", pct: null };
  const pct = Math.round(((now - before) / before) * 100);
  return { kind: pct > 0 ? "up" : pct < 0 ? "down" : "same", pct: Math.abs(pct) > 300 ? null : Math.abs(pct) };
}

/** The most visited pages of a month. */
export const topPages = (pages, max = 8) => [...pages].filter(p => p.path).sort((a, b) => (b.visits || 0) - (a.visits || 0)).slice(0, max);

// ============================ TEST DATA ============================
/** `accounts` = the email addresses marked as test in Clients. */
export function testFilter(accounts = []) {
  const set = new Set(accounts.map(lower).filter(Boolean));
  const isTest = r => !!r && (r.test === true || set.has(lower(r.email || r.clientEmail)));
  return { isTest, real: list => (list || []).filter(r => !isTest(r)) };
}

// ============================ MONEY ============================
export const STUDIOS = { digital: "Digital Studio", creative: "Creative Studio", other: "Other / not set" };
/** The studio chosen on the invoice, or a careful guess from what it is for. */
export function studioOf(i) {
  if (STUDIOS[i.studio]) return i.studio;
  if (i.projectId) return "digital";
  const items = i.items || [];
  if (items.some(x => lower(x.unit) === "pcs")) return "creative";
  if (items.some(x => /\b(website|web ?app|landing page|dashboard|mobile app|pwa|hosting|system|software|training)\b/i.test(`${x.description} ${i.subject || ""}`))) return "digital";
  return "other";
}
export const METHODS = { online: "Paid online", momo: "Mobile Money by hand", other: "Cash, bank and other" };
const methodOf = p => p.method === "paystack" ? "online" : p.method === "momo" ? "momo" : "other";

/** Every payment and refund on real invoices, one row each. A refund is a negative amount. */
export function moneyRows(invoices, isTest = () => false) {
  const rows = [];
  for (const i of invoices) {
    if (i.kind === "quote" || i.status === "draft" || isTest(i)) continue;
    for (const p of i.payments || []) {
      if (p.test === true || !/^\d{4}-\d{2}-\d{2}/.test(p.date || "")) continue;
      rows.push({ date: p.date.slice(0, 10), amount: r2(p.amount), refund: p.kind === "refund" || Number(p.amount) < 0, method: methodOf(p), studio: studioOf(i), invoice: i.id, number: i.number, client: i.clientName || i.email || "" });
    }
  }
  return rows;
}
export const total = (rows, from = "", to = "9999") => r2(rows.filter(r => r.date >= from && r.date <= to).reduce((t, r) => t + r.amount, 0));

/** The same day in an earlier month or year (31 March → 28 February). */
function sameDay(iso, { months = 0, years = 0 }) {
  const [y, m, d] = iso.split("-").map(Number), first = new Date(Date.UTC(y - years, m - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return isoDay(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last)));
}

export function businessStats({ invoices = [], orders = [], projects = [], bookings = [], waitlist = [], accounts = [], stageKey = s => s.name, today = isoDay() }) {
  const { isTest, real } = testFilter(accounts), rows = moneyRows(invoices, isTest);
  const month = `${today.slice(0, 7)}-01`, year = `${today.slice(0, 4)}-01-01`;
  const lastMonthDay = sameDay(today, { months: 1 }), lastYearDay = sameDay(today, { years: 1 });
  const thisMonth = total(rows, month, today), thisYear = total(rows, year, today);
  const lastMonth = total(rows, `${lastMonthDay.slice(0, 7)}-01`, lastMonthDay), lastYear = total(rows, `${lastYearDay.slice(0, 4)}-01-01`, lastYearDay);
  const inMonth = rows.filter(r => r.date >= month && r.date <= today);

  const owed = real(invoices).filter(i => i.kind !== "quote" && ["sent", "partial"].includes(i.status)).map(i => ({ ...i, left: r2(Math.max(0, (Number(i.total) || 0) - (Number(i.amountPaid) || 0))) })).filter(i => i.left > 0);
  const late = owed.filter(i => i.dueDate && i.dueDate < today);

  // Quotes: requests from the website (orders) and quotations written in Invoices.
  const since = Date.parse(today) - 90 * DAY, ms = v => v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : Date.parse(v) || 0;
  const quotes = [
    ...real(orders).map(o => ({ at: ms(o.createdAt), state: o.status === "requested" ? "prepare" : o.status === "quoted" ? "waiting" : ["approved", "in-production", "ready", "delivered"].includes(o.status) ? "yes" : o.status === "declined" ? "no" : "" })),
    ...real(invoices).filter(i => i.kind === "quote").map(i => ({ at: ms(i.createdAt), state: i.status === "sent" ? "waiting" : ["accepted", "converted"].includes(i.status) ? "yes" : i.status === "declined" ? "no" : "" }))
  ];
  const recent = quotes.filter(q => q.at >= since && ["waiting", "yes", "no"].includes(q.state)), yes = recent.filter(q => q.state === "yes").length;

  const active = real(projects).filter(p => !["completed", "cancelled"].includes(p.status));
  const approvals = active.flatMap(p => (p.stages || []).filter(s => s.review && !s.done && !(p.approvals || {})[stageKey(s)]).map(s => ({ project: p, stage: s })));
  const soon = real(bookings).filter(b => ["pending", "confirmed"].includes(b.status) && b.date >= today && b.date <= addDays(today, 6));
  const wait = real(waitlist).filter(m => m.status !== "archived"), named = w => wait.filter(m => lower(m.studio).includes(w)).length;

  return {
    month: { value: thisMonth, before: lastMonth, beforeTo: lastMonthDay, trend: compare(thisMonth, lastMonth) },
    year: { value: thisYear, before: lastYear, beforeTo: lastYearDay, trend: compare(thisYear, lastYear) },
    outstanding: { value: total(owed.map(i => ({ date: "1", amount: i.left }))), count: owed.length },
    overdue: { value: total(late.map(i => ({ date: "1", amount: i.left }))), count: late.length },
    quotes: { prepare: quotes.filter(q => q.state === "prepare").length, waiting: quotes.filter(q => q.state === "waiting").length, sent: recent.length, accepted: yes, share: recent.length ? Math.round((yes / recent.length) * 100) : null },
    projects: { active: active.length, approvals },
    bookings: soon.sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)),
    waitlist: { nourish: named("nourish"), agro: named("agro"), all: wait.length },
    methods: Object.fromEntries(Object.keys(METHODS).map(k => [k, total(inMonth.filter(r => r.method === k))]))
  };
}

// ============================ YEARLY REPORT ============================
export function yearReport(invoices, year, { accounts = [], today = isoDay() } = {}) {
  const { isTest, real } = testFilter(accounts), all = moneyRows(invoices, isTest), rows = all.filter(r => r.date.startsWith(`${year}-`));
  const cells = list => ({
    ...Object.fromEntries(Object.keys(STUDIOS).map(s => [s, total(list.filter(r => r.studio === s))])),
    ...Object.fromEntries(Object.keys(METHODS).map(m => [`by_${m}`, total(list.filter(r => r.method === m))])),
    received: total(list.filter(r => !r.refund)), refunds: total(list.filter(r => r.refund)), total: total(list), payments: list.filter(r => !r.refund).length
  });
  const months = Array.from({ length: 12 }, (_, i) => { const month = `${year}-${String(i + 1).padStart(2, "0")}`; return { month, future: month > today.slice(0, 7), ...cells(rows.filter(r => r.date.startsWith(month))) }; });
  const best = months.reduce((a, m) => m.total > (a?.total || 0) ? m : a, null);
  const clients = {}; for (const r of rows) clients[r.client] = r2((clients[r.client] || 0) + r.amount);
  const issued = real(invoices).filter(i => i.kind !== "quote" && !["draft", "void"].includes(i.status) && String(i.issueDate || "").startsWith(`${year}-`));
  const years = [...new Set([today.slice(0, 4), ...all.map(r => r.date.slice(0, 4))])].sort().reverse();
  return { year: String(year), years, current: String(year) === today.slice(0, 4), months, sum: cells(rows), best, issued: { count: issued.length, value: total(issued.map(i => ({ date: "1", amount: i.total }))) }, clients: Object.entries(clients).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value })) };
}

/** Opens in Excel. The byte-order mark makes it read GH₵ and names correctly. */
export function reportCsv(r) {
  // A name starting with = + - @ would run as a formula in Excel, so it gets a leading apostrophe.
  const cell = v => { let s = String(v ?? ""); if (typeof v === "string" && /^[=+\-@\t]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }, line = a => a.map(cell).join(",");
  const cols = [...Object.keys(STUDIOS), ...Object.keys(METHODS).map(m => `by_${m}`), "received", "refunds", "total", "payments"];
  const heads = [...Object.values(STUDIOS), ...Object.values(METHODS), "Received", "Refunds", "Total", "Payments"];
  const name = m => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  return "\uFEFF" + [
    line([`ProfJero Hub yearly report ${r.year}${r.current ? " (so far)" : ""}`]), line(["Money received, by payment date, in GH₵. Test records and Paystack fees are left out."]), "",
    line(["Month", ...heads]), ...r.months.map(m => line([name(m.month), ...cols.map(c => m[c])])), line([`Total ${r.year}`, ...cols.map(c => r.sum[c])]), "",
    line(["Top clients", "GH₵"]), ...r.clients.map(c => line([c.name, c.value]))
  ].join("\r\n") + "\r\n";
}
