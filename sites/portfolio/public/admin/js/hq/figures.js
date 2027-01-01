// What HQ shows, worked out from one saved snapshot. No imports and no page access, so the server
// (workers/portal-api/src/hq-data.js), the sample admin and the tests all use the same rules.
const r2 = n => Math.round((Number(n) || 0) * 100) / 100, s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cedis = n => `GH₵ ${r2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Why Connect gave no figures, in plain words. */
export const WHY = { key: "Connect refused the key: HQ_SUMMARY_KEY isn't the same on both sides.", off: "Connect has no HQ_SUMMARY_KEY, or it is too short.", try_later: "Connect is saving database reads today, so it isn't working out new totals. This clears by itself after 08:00.", unavailable: "Connect had an error while working out the totals.", refused: "Connect held its reply back because something in it looked personal.", unknown: "Connect didn't answer in time, or the reply wasn't as expected." };
export const whyText = x => WHY[x?.why?.sales || x?.why?.status] || "";
export const NAMES = { connect: "ProfJero Connect", hub: "ProfJero Hub", edupro: "ProfJero EduPro" };

/** Money in for one period ("month", "last" or "yesterday"), or null when that business gave no figure. */
const part = (x, k) => !x || x.off || !Number.isFinite(x[k]) ? null : x[k];
export function totals(snap, businesses) {
  const list = ["connect", "hub"].filter(b => businesses.includes(b)), sum = k => { const v = list.map(b => part(snap[b]?.money, k)); return { value: r2(v.reduce((t, x) => t + (x || 0), 0)), missing: list.filter((b, i) => v[i] === null) }; };
  return { month: sum("month"), last: sum("last"), yesterday: sum("yesterday") };
}

/** What needs a person, most serious first. Counts and amounts only, never who it is about. */
export function attention(snap, businesses, handled = {}) {
  const out = [], add = (biz, key, level, icon, title, note, href) => out.push({ id: `${biz}-${key}`, biz, level, icon, title, note, href });
  const c = snap.connect, h = snap.hub;
  if (businesses.includes("connect") && c?.failed) add("connect", "failed", "warning", "plug-circle-xmark", "Connect couldn't be reached", whyText(c), "#/hq/connect");
  if (businesses.includes("connect") && c && !c.off) {
    if (c.old || c.why) add("connect", "old", "warning", "plug-circle-xmark", "Some of Connect's figures couldn't be updated", whyText(c) || "The last ones are shown", "#/hq/connect");
    for (const a of c.alerts || []) if (a.level !== "info") {
      const w = (c.wallets || []).find(x => a.title === `${x.name.replace(/ \(.*$/, "")} wallet is low`);
      add("connect", a.title.toLowerCase().replace(/\d+/g, "").replace(/[^a-z]+/g, "-").replace(/^-|-$/g, ""), a.level === "error" ? "danger" : "warning", w || /wallet|balance/.test(a.title) ? "wallet" : /hold|order/.test(a.title) ? "box" : /refund|payment/.test(a.title) ? "money-bill-transfer" : "triangle-exclamation", w && w.balance !== null && w.unit === "GHS" ? `${a.title}: ${cedis(w.balance)}` : a.title, "", "#/hq/connect");
    }
  }
  if (businesses.includes("hub") && h) {
    if (h.old) add("hub", "old", "warning", "plug-circle-xmark", "The Hub's figures couldn't be updated", "The last ones are shown", "#/hq/hub");
    if (h.overdue?.count) add("hub", "overdue", "danger", "file-invoice-dollar", `${s(h.overdue.count, "invoice")} overdue: ${cedis(h.overdue.value)}`, h.overdue.days ? `Up to ${s(h.overdue.days, "day")} late` : "", "#/invoices");
    if (h.todo?.bookings) add("hub", "bookings", "warning", "calendar-check", `${s(h.todo.bookings, "booking")} to confirm`, "", "#/bookings");
    if (h.todo?.quotes) add("hub", "quotes", "warning", "file-signature", `${s(h.todo.quotes, "quote")} to prepare`, "", "#/orders");
    if (h.leads?.waiting) add("hub", "leads", "warning", "user-clock", `${s(h.leads.waiting, "lead")} waiting over 48 hours`, "Not followed up yet", "#/leads");
  }
  const rank = { danger: 0, warning: 1 };
  // "Handled" hides an item until it changes, so a new order on hold shows up again.
  return out.filter(x => handled[x.id] !== x.title).sort((a, b) => rank[a.level] - rank[b.level]);
}

/** The reply for one person: only the businesses and summaries they were given. */
export function forPerson(snap, access, { handled = {}, finance = {} } = {}) {
  const has = b => access.businesses.includes(b), out = { access, at: snap?.at || "", day: snap?.day || "" };
  if (!snap) return { ...out, empty: true, attention: [] };
  for (const b of ["connect", "hub", "edupro"]) if (has(b)) out[b] = snap[b] || { off: true };
  out.totals = totals(snap, access.businesses); out.attention = attention(snap, access.businesses, handled);
  if (access.business && finance.business) out.business = finance.business;
  if (access.personal && finance.personal) out.personal = finance.personal;
  return out;
}

/** The morning notification. Without `details` the lock screen shows no amount. */
export function morning(snap, access, { handled = {}, details = false } = {}) {
  const t = totals(snap, access.businesses).yesterday, n = attention(snap, access.businesses, handled).length, short = { connect: "Connect", hub: "the Hub" };
  const old = ["connect", "hub"].filter(b => access.businesses.includes(b) && (t.missing.includes(b) || snap[b]?.old)), money = ["connect", "hub"].filter(b => access.businesses.includes(b) && !old.includes(b));
  const sum = r2(money.reduce((x, b) => x + snap[b].money?.yesterday, 0)), need = n ? `${s(n, "item needs", "items need")} attention.` : access.businesses.includes("connect") && snap.connect?.alertsOff ? "Connect's alerts aren't available right now." : "Nothing needs attention.";
  return { title: details && money.length ? `Yesterday: ${cedis(sum)} ${money.length > 1 ? "across your businesses" : `in ${short[money[0]]}`}` : "Your HQ summary is ready", body: `${need}${old.length ? ` ${old.map(b => short[b]).join(" and ").replace(/^t/, "T")} couldn't be updated.` : ""}` };
}
