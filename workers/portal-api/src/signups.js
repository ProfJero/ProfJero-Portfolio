// New client accounts: the welcome message, and a push to the team 48 hours later if nothing has happened yet.
// The wording is in emails.js, messages.js and shared/assets/js/leads.js. jobs/welcome_{uid} and jobs/lead_{uid}
// remember what was handled, so each happens once per account. Older accounts are never messaged.
import { now } from "./firestore.js";
import { announce } from "./push.js";
import { welcomeEmail } from "./emails.js";
import { welcomeSms, ghanaNumber, isoDay } from "./messages.js";
import { activeAccounts, firstNameOf, interestLabel, LEAD_HOURS } from "../../../shared/assets/js/leads.js";

const H = 36e5, at = env => env.NOW || Date.now(), MAX_SMS_A_DAY = 40;
const taken = e => e.status === 409 || e.status === 400 && /exist/i.test(e.message);
export const isNew = (u, env) => at(env) - Date.parse(u.createdAt || 0) < 24 * H;

export async function sendWelcome(env, store, u, { owner, send }) {
  const email = String(u.email || "").toLowerCase();
  if (!email || email === owner || await store.get(`admins/${email}`)) return "admin";
  try { await store.create("jobs", { at: now() }, `welcome_${u.id}`); } catch (e) { if (taken(e)) return "already"; throw e; }
  const record = { id: u.id, uid: u.id, email: u.email, phone: u.phone || "" };
  await send.email(record, welcomeEmail(u, send.site)).catch(e => console.error("[email]", e.message));
  const to = ghanaNumber(u.phone); if (!to) return "sent";
  // One welcome per phone number, and a daily limit, so nobody can use up the SMS units by making accounts.
  if ((await store.query("smsLog", [["to", "==", to], ["key", "==", "welcome"]], { limit: 1 })).length) return "sent";
  const today = isoDay(at(env)), n = await store.get("jobs/welcomeSms"), count = n?.day === today ? n.count : 0;
  if (count >= MAX_SMS_A_DAY) { console.error("[sign-ups] daily welcome SMS limit reached"); return "sent"; }
  await store.set("jobs/welcomeSms", { day: today, count: count + 1 });
  await send.sms(record, welcomeSms(u));
  return "sent";
}

/** From the timer, once an hour (in the second quarter, so it doesn't share the busy first one). */
export async function signUps(env, store, { owner, send }) {
  const t = at(env), minute = new Date(t).getUTCMinutes();
  if (minute >= 30 && minute < 45) return await leadsList(env, store, owner);
  if (minute < 15 || minute >= 30) return "";
  const between = (from, to) => store.query("users", [["createdAt", ">=", new Date(t - from)], ["createdAt", "<=", new Date(t - to)]], { orderBy: ["createdAt", "asc"], limit: 25 });
  const notYet = async (list, kind) => { const seen = await store.getAll(list.map(u => `jobs/${kind}_${u.id}`)); return list.filter(u => !seen.has(`jobs/${kind}_${u.id}`)); };
  const done = [];
  // The page was closed before it could ask for the welcome.
  for (const u of (await notYet(await between(3 * H, H / 12), "welcome")).slice(0, 3)) if (await sendWelcome(env, store, u, { owner, send }) === "sent") done.push("welcome");

  const due = (await notYet(await between((LEAD_HOURS + 6) * H, LEAD_HOURS * H), "lead")).slice(0, 5);
  if (due.length) {
    const low = u => String(u.email || "").toLowerCase(), known = await store.getAll(["private/testAccounts", ...due.flatMap(u => [`clientFlags/${u.id}`, ...(low(u) ? [`admins/${low(u)}`] : [])])]);
    const tests = known.get("private/testAccounts")?.emails || [], active = await activeAccounts(due, (c, f, values) => store.query(c, [[f, "in", values]], { limit: 200 }));
    for (const u of due) {
      const flags = known.get(`clientFlags/${u.id}`) || {}, skip = active.has(u.id) || flags.student || flags.followUps?.length || tests.includes(low(u)) || low(u) === owner || known.has(`admins/${low(u)}`);
      if (!active.has(u.id) && !flags.student && !tests.includes(low(u)) && low(u) !== owner && !known.has(`admins/${low(u)}`)) await store.set(`leads/${u.id}`, leadRecord(u));
      const r = skip ? "active" : await announce(env, store, leadNotice(u)); if (r === "failed") continue;
      await store.create("jobs", { at: now() }, `lead_${u.id}`).catch(e => { if (!taken(e)) throw e; });
      if (/sent|held/.test(r)) done.push("lead");
    }
  }
  return done.join(", ");
}
/** All that someone with only the Leads section ever sees of an account. */
const leadRecord = u => ({ name: String(u.name || "").slice(0, 100), email: String(u.email || "").slice(0, 150), phone: String(u.phone || "").slice(0, 30), interest: String(u.interest || ""), createdAt: new Date(u.createdAt) });
/**
 * Keeps /leads right, 30 accounts an hour, with a new round at most every 2 hours: adds who still has no activity, and takes
 * off who has been in touch, was tagged as a student, or changed. New activity also takes someone off at once (dropLead).
 */
async function leadsList(env, store, owner) {
  const job = await store.get("jobs/leadsList"), cursor = job?.after || "", hour = new Date(at(env)).getUTCHours();
  // HQ counts this list, so without anyone in the Leads section it is still gone through once a day, from 2:00.
  if (!cursor && (hour % 2 || job && hour !== 2 && !(await store.query("admins", [["perms.leads", "==", true]], { limit: 1 })).length)) return "";
  const until = new Date(at(env) - LEAD_HOURS * H), low = u => String(u.email || "").toLowerCase(), STEP = 30;
  const some = await store.query("users", [["createdAt", "<=", until], ...(cursor ? [["createdAt", ">", new Date(cursor)]] : [])], { orderBy: ["createdAt", "asc"], limit: STEP });
  const writes = [];
  if (some.length) {
    const [known, active] = await Promise.all([store.getAll(["private/testAccounts", ...some.flatMap(u => [`clientFlags/${u.id}`, `leads/${u.id}`]), ...new Set(some.map(low).filter(Boolean).map(e => `admins/${e}`))]), activeAccounts(some, (c, f, values) => store.query(c, [[f, "in", values]], { limit: 300, select: ["uid", "email", "service", "lastAt"] }))]);
    const tests = known.get("private/testAccounts")?.emails || [], same = (a, b) => ["name", "email", "phone", "interest"].every(k => a[k] === b[k]);
    for (const u of some) {
      const old = known.get(`leads/${u.id}`), lead = !active.has(u.id) && !known.get(`clientFlags/${u.id}`)?.student && !tests.includes(low(u)) && low(u) !== owner && !known.has(`admins/${low(u)}`);
      if (lead && !(old && same(old, leadRecord(u)))) writes.push({ path: `leads/${u.id}`, data: leadRecord(u) });
      if (!lead && old) writes.push({ delete: `leads/${u.id}` });
    }
  }
  const after = some.length < STEP ? "" : some.at(-1).createdAt;
  if (after !== cursor || !job) writes.push({ path: "jobs/leadsList", data: { after, at: now() } });
  if (writes.length) await store.commit(writes);
  return writes.some(w => w.path?.startsWith("leads/") || w.delete) ? "leads list" : "";
}
/** Someone has been in touch: off the list straight away. */
export const dropLead = (store, uid) => store.commit([{ delete: `leads/${uid}` }]).catch(e => console.error("[leads]", e.message));
export const leadNotice = u => ({
  type: "leads", key: `users/${u.id}/no-activity`, title: `New sign-up, no activity yet: ${firstNameOf(u) ? u.name : u.email}`,
  body: `${u.interest ? `Interested in: ${interestLabel(u.interest)}` : "No interest chosen"} · signed up 2 days ago`, url: `/admin/#/leads/${u.id}`,
  action: { title: "Follow up on WhatsApp", url: `/admin/#/leads/${u.id}/follow` }
});
