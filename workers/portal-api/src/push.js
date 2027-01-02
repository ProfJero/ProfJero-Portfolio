// Push notifications for the admin and, further down, for clients. POST /api/portal/push/…
//   state {endpoint}                 the settings, and which devices are on
//   on {sub, name} · off {id}        this device, or remove one
//   prefs {types, quiet, details}    what to be told about, and quiet hours
//   test {type}                      a sample to the caller's own devices
//   ping {collection, id}            a visitor or client just saved something: look at the record and tell the team
// Everything is in collections only this server can open: pushAdmins/{uid} (settings, devices and what is held
// back overnight), pushClients/{uid} (a client's devices and SMS choice), pushDevices (who a browser belongs to)
// and pushLog (what was already announced, so nothing is sent twice).
import { now } from "./firestore.js";
import { flood } from "./admin.js";
import { readKey, goodEndpoint, goodKeys, sendPush } from "./webpush.js";
import { computeTotals, money } from "../../../shared/assets/js/invoice-doc.js";
import { FINANCE_UID, START, isoDay } from "../../../sites/portfolio/public/admin/js/finance-core.js";
import { reminders } from "../../../sites/portfolio/public/admin/js/finance-insights.js";
import { OWNER_UID, areasOf } from "../../../sites/portfolio/public/admin/js/areas.js";
import { PUSH_TYPES, PUSH_DEFAULTS, inQuiet } from "../../../sites/portfolio/public/admin/js/push-types.js";

const TYPE = Object.fromEntries(PUSH_TYPES.map(t => [t.key, t]));
const at = env => env.NOW || Date.now(), cut = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const hash = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 12).map(b => b.toString(16).padStart(2, "0")).join("");
export const pushKey = env => readKey(env.PUSH_KEY);
const prefsOf = a => ({ types: { ...PUSH_DEFAULTS.types, ...a?.types }, quiet: { ...PUSH_DEFAULTS.quiet, ...a?.quiet }, details: a?.details === true });
const list = a => Object.entries(a?.devices || {}).map(([id, d]) => ({ id, ...d }));

// ---------- who may get what ----------
/** May this admin still see this kind of thing? Asked again for every notification, so a removed admin gets nothing. */
async function mayGet(env, store, a, area) {
  if (a.demo) return !env.LIVE;
  if (a.owner) return a.email === env.OWNER && a.id === OWNER_UID;
  if (area === "finance" || area === "owner") return false;
  if (area === "hq") return !!await hqAlerts(env, store, a);
  const r = await store.get(`admins/${a.email}`);
  return [area].flat().some(x => areasOf(r).includes(x));
}

/** Someone else's HQ access, if it includes these alerts, is still running, and they have opened HQ with a code. */
async function hqAlerts(env, store, a) {
  const k = await store.getAll([`admins/${a.email}`, `hqAccess/${a.email}`]), r = k.get(`admins/${a.email}`), g = k.get(`hqAccess/${a.email}`);
  return r && r.disabled !== true && g?.alerts === true && g.firstVisit && !(g.until && g.until < isoDay(at(env))) && !(r.createdAt && Date.parse(r.createdAt) > Date.parse(g.grantedAt)) ? g : null;
}
/** The morning summary: each person hears only about the businesses they were given. `make(access, details)` writes it. */
export async function pushHq(env, store, key, make) {
  if (!pushKey(env)) return "off";
  const some = (await store.query("pushAdmins", [], { limit: 20 })).filter(a => !a.demo && prefsOf(a).types.hq && list(a).length); if (!some.length) return "nobody";
  try { await store.create("pushLog", { key, type: "hq", at: now() }, await hash(key)); } catch (e) { if (e.status === 409 || e.status === 400 && /exist/i.test(e.message)) return "already"; throw e; }
  const out = [];
  for (const a of some) { const g = a.owner ? { businesses: ["connect", "hub", "edupro"] } : await hqAlerts(env, store, a); if (g) out.push(await toAdmin(env, store, a, { type: "hq", key, tag: "hq", url: "/admin/#/hq/overview", ...make(g, prefsOf(a).details) })); }
  return out.join(",");
}

/** Sends to every device of one admin. Dead devices are removed. True when at least one push service took it. */
async function toDevices(env, store, a, message, col = "pushAdmins") {
  const results = await Promise.all(list(a).map(async d => [d.id, await sendPush(env, pushKey(env), d, message)])), gone = results.filter(r => r[1] === "gone");
  if (gone.length) await store.commit([{ path: `${col}/${a.id}`, data: Object.fromEntries(gone.map(([id]) => [`devices.${id}`, undefined])), merge: true, exists: true }]).catch(e => console.error("[push]", e.message));
  return { sent: results.some(r => r[1] === "sent"), retry: results.some(r => r[1] === "failed") && !results.some(r => r[1] === "sent"), gone: gone.length };
}

const shape = n => ({ ...(n.action ? { action: n.action } : {}), title: cut(n.title, 90), body: cut(n.body, 180), url: n.url, tag: cut(n.tag || n.key, 80), type: n.type, urgent: !!TYPE[n.type]?.urgent, quiet: !!n.quiet });
async function toAdmin(env, store, a, n) {
  const p = prefsOf(a), t = TYPE[n.type]; if (!t || !p.types[n.type] || !list(a).length || !await mayGet(env, store, a, t.area)) return "off";
  const hold = () => store.commit([{ path: `pushAdmins/${a.id}`, merge: true, exists: true, append: { held: [{ ...shape(n), at: new Date(at(env)).toISOString() }] } }]);
  if (!t.urgent && inQuiet(p.quiet, at(env))) { if ((a.held || []).length < 60) await hold(); return "held"; }
  const r = await toDevices(env, store, a, shape(n));
  if (r.retry && (a.held || []).length < 60) await hold();   // the push service is down: the timer tries again
  return r.sent ? "sent" : r.retry ? "held" : "gone";
}

/** Announces something once. `key` names the event; a second call with the same key does nothing. */
export async function announce(env, store, n) {
  if (!pushKey(env)) return "off";
  try {
    const admins = await store.query("pushAdmins", [], { limit: 20 }); if (!admins.some(a => list(a).length)) return "nobody";
    try { await store.create("pushLog", { key: cut(n.key, 150), type: n.type, at: now() }, await hash(n.key)); }
    catch (e) { if (e.status === 409 || e.status === 400 && /exist/i.test(e.message)) return "already"; throw e; }
    return (await Promise.all(admins.map(a => toAdmin(env, store, a, n).catch(e => (console.error("[push]", e.message), "failed"))))).join(",");
  } catch (e) { console.error("[push]", n.type, e.message); return "failed"; }
}

// ---------- what to say ----------
const when = b => `${new Date(`${b.date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })}, ${b.time}`;
const day = 864e5, fresh = (env, r, field = "createdAt") => at(env) - Date.parse(r[field] || 0) < 2 * day;
/** What a saved record means for the team. `client` is true when its own signed-in client asked. */
export function noticesFor(env, collection, r, client = false) {
  const out = [], add = (type, key, title, body, url, more) => out.push({ type, key: `${collection}/${r.id}/${key}`, title, body, url: `/admin/#/${url}`, ...more }), who = r.name || r.email || "A client";
  if (collection === "bookings") {
    if (r.status === "pending" && fresh(env, r)) add("bookings", "new", `New booking: ${who}`, `${r.service} · ${when(r)}`, "bookings");
    if (client && r.status === "cancelled") add("bookings", "cancelled", `${who} cancelled a booking`, `${r.service} · ${when(r)}`, "bookings");
    if (client && r.rescheduleRequest?.date && ["pending", "confirmed"].includes(r.status)) add("bookings", `move-${r.rescheduleRequest.date}-${r.rescheduleRequest.time}`, `${who} wants to move a booking`, `${r.service} · to ${when(r.rescheduleRequest)}`, "bookings");
  }
  if (collection === "orders") {
    if (r.status === "requested" && fresh(env, r)) add("quotes", "new", r.productId === "digital-project" ? `New project request: ${who}` : `New quote request: ${who}`, r.productId === "digital-project" ? r.product : `${r.quantity} × ${r.product}`, "orders");
    if (client && ["approved", "declined"].includes(r.status)) add("quotes", r.status, `${who} ${r.status} a quote`, r.product, "orders");
  }
  if (collection === "messages" && r.status === "new" && fresh(env, r))
    r.service === "Waitlist" ? add("waitlist", "new", `Waitlist: ${who}`, `Joined for ${r.studio || "a studio"}`, "messages/waitlist") : add("contact", "new", `New message from ${who}`, r.subject || r.message, "messages");
  if (collection === "threads") {
    const url = `chat/${r.id}`, tag = `chat-${r.id}`;
    if (r.handoffRequested && r.handoffRequestedAt && fresh(env, r, "handoffRequestedAt")) add("human", `human-${r.handoffRequestedAt}`, `${who} asked for a person`, "Open the chat to reply.", url, { tag: `human-${r.id}` });
    if (r.lastFrom === "client" && r.lastAt && fresh(env, r, "lastAt")) /^I've paid GH.{1,20} by MoMo for invoice /.test(r.lastMessage || "")
      ? add("momo", `momo-${r.lastAt}`, `${who} says they paid by MoMo`, String(r.lastMessage).replace(/^I've paid /, "").replace(/ Please confirm\.$/, ""), url, { tag: `momo-${r.id}-${r.lastAt}` })
      : add("chat", `chat-${r.lastAt}`, who, r.lastMessage, url, { tag });
  }
  return out;
}

/** Called by payments.js once a payment is safely recorded, or doesn't match its invoice. */
export async function pushPayment(env, store, p, inv) {
  const who = p.clientName || p.email || "A client", url = `/admin/#/invoices/${p.invoice}`, sum = money(p.amount / 100), t = inv && computeTotals(inv);
  if (p.status === "review" || p.problem) return announce(env, store, { type: "problem", key: `pay/${p.ref}/problem`, title: `Check a payment from ${who}`, body: `${sum} for ${p.number}. ${p.problem || ""}`, url });
  return announce(env, store, { type: "payments", key: `pay/${p.ref}/paid`, title: `${sum} received`, body: `${who} · ${p.number}${t ? t.balance > 0 ? ` · ${money(t.balance)} left` : " · paid in full" : ""}`, url });
}
/** Called by refunds.js: an open dispute, or a refund that failed or needs attention. */
export const pushProblem = (env, store, p, key, info) => announce(env, store, { type: "disputes", key: `pay/${p.ref}/${key}`, title: info.title, body: info.detail, url: `/admin/#/invoices/${p.invoice}` });

// ---------- the timer (every 15 minutes) ----------
export async function tick(env, store) {
  if (!pushKey(env)) return "off";
  const t = at(env), d = new Date(t), hour = d.getUTCHours(), minute = d.getUTCMinutes(), done = [];
  for (const a of await store.query("pushAdmins", [], { limit: 20 })) {
    const p = prefsOf(a), held = a.held || []; if (!held.length || inQuiet(p.quiet, t)) continue;
    // Taken off the list first (only if nothing changed meanwhile), so two runs can't both send it.
    try { await store.commit([{ path: `pushAdmins/${a.id}`, data: { held: [] }, merge: true, updateTime: a._updateTime }]); } catch { continue; }
    const may = []; for (const n of held) if (TYPE[n.type] && t - Date.parse(n.at) < 2 * day && await mayGet(env, store, a, TYPE[n.type].area)) may.push(n);
    if (!may.length || !list(a).length) continue;
    const r = await toDevices(env, store, a, may.length === 1 ? may[0] : summary(may));
    if (r.retry) await store.commit([{ path: `pushAdmins/${a.id}`, merge: true, append: { held: may } }]);
    done.push(r.sent ? "summary" : "waiting");
  }
  if (hour === 7 && minute < 30) done.push(await financeReminders(env, store));
  // Once an hour: anything saved whose page was closed before it could tell us.
  if (minute < 15) {
    const since = new Date(t - 2 * 36e5);
    for (const [c, f] of [["bookings", "createdAt"], ["orders", "createdAt"], ["messages", "createdAt"], ["threads", "lastAt"]])
      for (const r of await store.query(c, [[f, ">=", since]], { orderBy: [f, "desc"], limit: 20 })) {
        for (const n of noticesFor(env, c, r)) if (await announceOnceSoon(env, store, n)) done.push(n.type);
        if (c === "threads" && (await clientChat(env, store, r)).result === "sent") done.push("reply");
      }
  }
  return done.filter(Boolean).join(", ") || "nothing to do";
}
/** For the hourly check: looks first, so what was already sent costs one read and no write. A chat is only repeated for a newer message. */
async function announceOnceSoon(env, store, n) { return !await store.get(`pushLog/${await hash(n.key)}`) && /sent|held/.test(await announce(env, store, n)); }

export function summary(items) {
  const n = {}; for (const x of items) n[x.type] = (n[x.type] || 0) + 1;
  const parts = Object.entries(n).map(([k, c]) => `${c} ${c === 1 ? TYPE[k].one : TYPE[k].many}`);
  return { title: `${items.length} things while it was quiet`, body: cut(parts.join(", "), 180), url: "/admin/#/alerts", tag: "summary", type: "summary", urgent: false };
}

/** Payday, bills, loans and budgets, only to the owner. Without `details` the lock screen shows no name or amount. */
async function financeReminders(env, store) {
  const today = isoDay(at(env)), start = env.FINANCE_START || START; if (!env.LIVE || today < start) return "";
  const a = await store.get(`pushAdmins/${FINANCE_UID}`); if (!a || !prefsOf(a).types.finance || !await mayGet(env, store, a, "finance")) return "";
  const root = `finance/${FINANCE_UID}`, state = await store.get(root); if (!state) return "";
  const y = today.slice(0, 4), years = {}; for (const x of [String(y - 1), y]) if (x >= start.slice(0, 4)) years[x] = (await store.get(`${root}/years/${x}`)) || {};
  const due = [];
  for (const r of reminders({ state, years, items: await store.queryIn(root, "items", [["open", "==", true]]), today, start }).filter(r => /^fx-(pay|bill|loan|susud?|susut|budget)-/.test(r.id))) {
    try { await store.create("pushLog", { key: "finance", type: "finance", at: now() }, await hash(r.id)); due.push(r); } catch (e) { if (e.status !== 409 && !(e.status === 400 && /exist/i.test(e.message))) throw e; }
  }
  if (!due.length) return "";
  const plain = r => { const n = Math.round((Date.parse(r.date) - Date.parse(today)) / day), w = n < 0 ? "is overdue" : n === 0 ? "is due today" : n === 1 ? "is due tomorrow" : `is due in ${n} days`; return /^fx-budget/.test(r.id) ? /-100$/.test(r.id) ? "A budget is used up" : "A budget is nearly used up" : /^fx-pay/.test(r.id) ? "It's payday" : /^fx-bill/.test(r.id) ? `A bill ${w}` : /^fx-susut/.test(r.id) ? `A susu payout ${n < 0 ? "was due" : w}` : /^fx-susu/.test(r.id) ? `A susu payment ${w}` : `A loan repayment ${w}`; };
  const show = prefsOf(a).details, page = String(due[0].href || "#/money").replace(/^#/, "");
  await toAdmin(env, store, a, due.length === 1 ? { type: "finance", key: due[0].id, tag: "finance", title: show ? due[0].title : plain(due[0]), body: show ? due[0].detail : "Open Finance to see it.", url: `/admin/#${page}` }
    : { type: "finance", key: `finance-${today}`, tag: "finance", title: `${due.length} Finance reminders`, body: [...new Set(due.map(r => show ? r.title : plain(r)))].join(" · "), url: "/admin/#/money" });
  return "finance";
}

// ---------- requests ----------
const SAMPLES = {
  access: ["HQ access given: Kojo Example", "Hub · view only · until 2027-06-30", "admins"],
  payments: ["GH₵ 1,500.00 received", "Ama Mensah · INV-2026-0902 · GH₵ 1,500.00 left", "invoices"], problem: ["Check a payment from Ama Mensah", "GH₵ 50.00 for INV-2026-0902. The amount doesn't match.", "invoices"],
  momo: ["Ama Mensah says they paid by MoMo", "GH₵ 500.00 by MoMo for invoice INV-2026-0902. Transaction ID: 0123456789.", "chat"], bookings: ["New booking: Kofi Boateng", "Website review call · Fri 8 Jan, 10:00", "bookings"],
  quotes: ["New project request: Esi Owusu", "Website project", "orders"], chat: ["Ama Mensah", "Hello, is the new logo ready?", "chat"], human: ["Ama Mensah asked for a person", "Open the chat to reply.", "chat"],
  contact: ["New message from Yaw Darko", "Question about a school website", "messages"], waitlist: ["Waitlist: Abena Asare", "Joined for Agro Studio", "messages/waitlist"],
  leads: ["New sign-up, no activity yet: Abena Asare", "Interested in: Website or app", "clients/leads"],
  hq: ["Your HQ summary is ready", "2 items need attention.", "hq/overview"],
  disputes: ["Ama Mensah disputed a payment", "GH₵ 1,507.50. Answer it in Paystack soon.", "invoices"], finance: ["A bill is due tomorrow", "Open Finance to see it.", "bills"]
};
const bad = m => [400, { error: m }];

/** `who` is the signed-in admin (or { demo } for the sample admin on a preview). */
export async function push(env, store, path, b, { who, ip, mayUse, inTouch }) {
  const key = pushKey(env);
  if (path === "ping") {
    if (!key) return [200, { ok: true }];
    if (flood(`push ${ip}`, at(env))) return [429, { error: "Too many requests" }];
    const c = b.collection, id = String(b.id || ""); if (!["bookings", "orders", "messages", "threads"].includes(c) || !/^[\w-]{1,128}$/.test(id)) return bad("Unknown record");
    const staff = c === "threads" && who?.sub !== id; if (staff && !(who && await mayUse("chat"))) return [404, { error: "Unknown record" }];
    const r = await store.get(`${c}/${id}`); if (!r) return [404, { error: "Unknown record" }];
    if (staff) { await clientChat(env, store, r); return [200, { ok: true }]; }   // the team wrote: tell the client
    const account = c === "threads" ? id : r.uid; if (account && inTouch) await inTouch(account);   // no longer a lead
    for (const n of noticesFor(env, c, r, !!who && r.uid === who.sub)) {
      if (n.type === "chat") n.quiet = await chatty(env, store, id);
      await announce(env, store, n);
    }
    return [200, { ok: true }];
  }
  if (path.startsWith("client/")) return clientPush(env, store, path.slice(7), b, who);
  if (!await mayUse()) return [403, { error: "You don't have access to this." }];
  const uid = who.demo ? `demo_${who.demo}` : who.sub, me = `pushAdmins/${uid}`, a = await store.get(me);
  const view = async (x, endpoint) => ({ key: key?.pub || "", ...prefsOf(x), held: (x?.held || []).length, devices: list(x).map(d => ({ id: d.id, name: d.name, at: d.at })), here: endpoint ? await hash(endpoint) : "" });
  if (path === "state") return [200, await view(a, b.endpoint)];
  if (!key) return [503, { error: "Push isn't set up yet. The key is missing in Cloudflare." }];
  if (path === "on") {
    const s = b.sub || {}, k = s.keys || {}; if (!goodEndpoint(s.endpoint) || !goodKeys(k.p256dh, k.auth)) return bad("This browser gave an address we can't use. Please try another browser.");
    const id = await hash(s.endpoint), device = { endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth, name: cut(b.name || "This device", 60), at: now() };
    if (list(a).filter(d => d.id !== id).length >= 8) return bad("You already have 8 devices. Remove one first.");
    // The same browser may have been used by someone else before: it only ever belongs to the last person who signed in.
    for (const o of await store.query("pushAdmins", [], { limit: 50 })) if (o.id !== uid && o.devices?.[id]) await store.commit([{ path: `pushAdmins/${o.id}`, data: { [`devices.${id}`]: undefined }, merge: true }]);
    const base = { email: who.demo ? "" : who.email, owner: !who.demo && who.sub === OWNER_UID && who.email === env.OWNER, updatedAt: now(), ...(who.demo ? { demo: true } : {}) };
    await store.commit([{ path: me, data: { ...base, [`devices.${id}`]: device }, merge: true }]);
    return [200, await view(await store.get(me), s.endpoint)];
  }
  if (!a) return bad("Turn on notifications first.");
  if (path === "off") {
    const id = b.id || (b.endpoint ? await hash(b.endpoint) : ""); if (!/^[0-9a-f]{24}$/.test(id)) return bad("Unknown device");
    if (a.devices?.[id]) await store.commit([{ path: me, data: { [`devices.${id}`]: undefined, updatedAt: now() }, merge: true }]);
    return [200, await view(await store.get(me), b.endpoint)];
  }
  if (path === "prefs") {
    const time = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v || ""), q = b.quiet || {}; if (!b.types || !time(q.from) || !time(q.to)) return bad("Please check the quiet hours.");
    const types = Object.fromEntries(PUSH_TYPES.map(t => [t.key, b.types[t.key] === true]));
    if (types.finance && !who.demo && (who.sub !== FINANCE_UID || who.email !== env.OWNER)) types.finance = false;
    await store.commit([{ path: me, data: { types, quiet: { on: q.on === true, from: q.from, to: q.to }, details: b.details === true, updatedAt: now() }, merge: true }]);
    return [200, { ok: true }];
  }
  if (path === "test") {
    if (flood(`test ${uid}`, at(env), 30)) return [429, { error: "That's a lot of tests. Please wait 10 minutes." }];
    if (b.type === "summary") { const r = await toDevices(env, store, a, { ...summary(["bookings", "bookings", "payments", "chat"].map(type => ({ type }))), tag: "test" }); return [200, { result: r.sent ? "sent" : r.gone ? "gone" : "failed" }]; }
    const s = SAMPLES[b.type];
    if (s) return [200, { result: await toAdmin(env, store, a, { type: b.type, key: `test-${b.type}`, tag: `test-${b.type}`, title: s[0], body: s[1], url: `/admin/#/${s[2]}` }), until: prefsOf(a).quiet.to }];
    const r = await toDevices(env, store, a, { title: "Notifications are working", body: "This is a test from ProfJero Admin.", url: "/admin/#/alerts", tag: "test", type: "test" });
    return [200, { result: r.sent ? "sent" : r.gone ? "gone" : "failed" }];
  }
  return [404, { error: "Not found" }];
}
/** Several messages in a row update one notification; only the first in 5 minutes makes a sound. */
async function chatty(env, store, id) {
  const path = `pushLog/chat_${id}`, old = await store.get(path), t = at(env); if (old && t - Date.parse(old.at) < 5 * 6e4) return true;
  await store.commit([{ path, data: { key: "chat", type: "chat", at: new Date(t).toISOString() } }]); return false;
}

// ==================== CLIENTS ====================
// push/client/state · on · off · prefs {skipSms} · test. Told about: an invoice issued, a payment confirmed, a milestone
// to approve (the wording is in messages.js) and a reply in the chat. No quiet hours: these follow what the team or client does.
const clientShape = n => ({ title: cut(n.title, 90), body: cut(n.body, 180), url: n.url, tag: cut(n.tag, 80), type: n.type, urgent: false, quiet: !!n.quiet });

/** Whose devices a record belongs to: its account, else the account whose verified email it carries. */
async function clientOf(env, store, r) {
  const demo = !env.LIVE && /^demo_([a-z0-9]{16})_/.exec(r.id || ""); if (demo) return store.get(`pushClients/demo_${demo[1]}`);
  if (r.uid) return store.get(`pushClients/${r.uid}`);
  const email = String(r.email || "").trim().toLowerCase(); return email ? (await store.query("pushClients", [["email", "==", email]], { limit: 1 }))[0] || null : null;
}
/**
 * Tells a client once. { result, skip }: result is "sent", "failed", "busy" (another request is sending it now) or
 * "off"; skip is true when the client prefers push and a push service took this one, so no SMS is needed.
 */
export async function tellClient(env, store, record, key, n, { again = false } = {}) {
  if (!pushKey(env) || !n) return { result: "off" };
  try {
    const a = await clientOf(env, store, record); if (!a || !list(a).length) return { result: "off" };
    const path = `pushLog/${await hash(`client/${key}`)}`, entry = { key: cut(key, 150), type: n.type, at: new Date(at(env)).toISOString(), status: "sending" }, done = result => ({ result, skip: result === "sent" && a.skipSms === true });
    try { await store.create("pushLog", entry, path.slice(8)); }
    catch (e) {
      if (e.status !== 409 && !(e.status === 400 && /exist/i.test(e.message))) throw e;
      const old = await store.get(path); if (old?.status === "sending" && at(env) - Date.parse(old.at) < 6e4) return { result: "busy" };
      if (!again || old?.status === "sent") return done(old?.status === "sent" ? "sent" : "failed");
    }
    const r = await toDevices(env, store, a, clientShape({ tag: key, ...n }), "pushClients"), status = r.sent ? "sent" : "failed";
    await store.commit([{ path, data: { ...entry, status } }]);
    return done(status);
  } catch (e) { console.error("[push] client", n.type, e.message); return { result: "failed" }; }
}
/** A reply from the team the client hasn't read. One notification per chat, which updates. */
async function clientChat(env, store, t) {
  if (t.lastFrom !== "admin" || !t.lastAt || !(t.unreadClient > 0) || !fresh(env, t, "lastAt")) return { result: "off" };
  const key = `threads/${t.id}/reply-${t.lastAt}`, old = await store.get(`pushLog/${await hash(`client/${key}`)}`); if (old?.status === "sent") return { result: "already" };
  const a = await store.get(`pushClients/${t.id}`); if (!a || !list(a).length) return { result: "off" };
  return tellClient(env, store, { uid: t.id }, key, { type: "chat", tag: "chat", title: "New message from ProfJero Hub", body: t.lastMessage, url: "/portal/#/messages", quiet: await chatty(env, store, `to_${t.id}`) }, { again: true });
}

const CLIENT_SAMPLES = {
  invoice: ["Invoice INV-2026-0902 is ready", "GH₵ 3,000.00 · due Fri 8 Jan", "invoices"], paid: ["Payment received: GH₵ 1,500.00", "Invoice INV-2026-0902 · GH₵ 1,500.00 left to pay. Thank you!", "invoices"],
  review: ["Ready for your approval", "Homepage design · Sample Bakery website", "projects"], chat: ["New message from ProfJero Hub", "Good morning! The new page is ready for you to look at.", "messages"]
};
async function clientPush(env, store, path, b, who) {
  if (!who?.demo && !who?.email) return [401, { error: "Please sign in." }];
  const key = pushKey(env), uid = who.demo ? `demo_${who.demo}` : who.sub, me = `pushClients/${uid}`, a = await store.get(me);
  const view = async (x, endpoint) => ({ key: key?.pub || "", skipSms: x?.skipSms === true, devices: list(x).map(d => ({ id: d.id, name: d.name, at: d.at })), here: endpoint ? await hash(endpoint) : "" });
  if (path === "state") return [200, await view(a, b.endpoint)];
  if (!key) return [503, { error: "Notifications aren't available right now. SMS and email carry on as usual." }];
  if (flood(`client ${uid}`, at(env), 60)) return [429, { error: "That's a lot of changes. Please wait 10 minutes." }];
  if (path === "on") {
    const s = b.sub || {}, k = s.keys || {}; if (!goodEndpoint(s.endpoint) || !goodKeys(k.p256dh, k.auth)) return bad("This browser can't receive our notifications. Please try another browser.");
    const id = await hash(s.endpoint); if (list(a).filter(d => d.id !== id).length >= 8) return bad("You already have 8 devices. Remove one first.");
    // A shared phone or computer only ever belongs to the last client who turned it on.
    const was = (await store.get(`pushDevices/${id}`))?.uid;
    if (was && was !== uid) await store.commit([{ path: `pushClients/${was}`, data: { [`devices.${id}`]: undefined }, merge: true, exists: true }]).catch(e => console.error("[push]", e.message));
    await store.commit([{ path: `pushDevices/${id}`, data: { uid, at: now() } },
      { path: me, data: { email: !who.demo && who.email_verified ? String(who.email).toLowerCase() : "", updatedAt: now(), [`devices.${id}`]: { endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth, name: cut(b.name || "This device", 60), at: now() } }, merge: true }]);
    return [200, await view(await store.get(me), s.endpoint)];
  }
  if (!a) return bad("Turn on notifications first.");
  if (path === "off") {
    const id = b.id || (b.endpoint ? await hash(b.endpoint) : ""); if (!/^[0-9a-f]{24}$/.test(id)) return bad("Unknown device");
    if (a.devices?.[id]) await store.commit([{ path: me, data: { [`devices.${id}`]: undefined, updatedAt: now() }, merge: true }]);
    return [200, await view(await store.get(me), b.endpoint)];
  }
  if (path === "prefs") { await store.commit([{ path: me, data: { skipSms: b.skipSms === true, updatedAt: now() }, merge: true }]); return [200, { ok: true }]; }
  if (path === "test") {
    const s = who.demo && CLIENT_SAMPLES[b.type], n = s ? { type: b.type, title: s[0], body: s[1], url: `/portal/#/${s[2]}`, tag: `test-${b.type}` } : { type: "test", title: "Notifications are working", body: "This is a test from ProfJero Hub.", url: "/portal/#/profile", tag: "test" };
    const r = await toDevices(env, store, a, clientShape(n), "pushClients"); return [200, { result: r.sent ? "sent" : r.gone ? "gone" : "failed" }];
  }
  return [404, { error: "Not found" }];
}
