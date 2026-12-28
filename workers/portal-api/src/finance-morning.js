// The owner's private Finance, every morning: keeps the month's net worth, texts the owner about loans due
// (only where they switched it on), and sends the Monday and monthly emails (only when switched on).
// Everything goes to the owner. Borrowers and lenders are never messaged. Nothing private is written to the
// message or email logs, because other admins can open those: `links/_morning` holds what was already sent.
import { FINANCE_UID, START, isoDay, addDays } from "../../../sites/portfolio/public/admin/js/finance-core.js";
import { loanView } from "../../../sites/portfolio/public/admin/js/finance-items.js";
import { netWorth, weeklyMail, monthlyMail, monday, nextMonth } from "../../../sites/portfolio/public/admin/js/finance-insights.js";
import { CONTACT } from "../../../shared/assets/js/config.js";
import { ghanaNumber } from "./messages.js";
import { sendEmail, mailOn } from "./mail.js";

const ROOT = `finance/${FINANCE_UID}`, SENT = `${ROOT}/links/_morning`, ADMIN = "https://profjero.pages.dev/admin/#/";
/** The Connect network only takes plain letters in one SMS, so GHS instead of GH₵. */
const ghs = p => `GHS ${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`, plain = s => String(s || "").normalize("NFKD").replace(/[^\x20-\x7e]/g, "").trim().slice(0, 40) || "someone";

export async function financeMorning(env, store, { sms, owner }) {
  const today = isoDay(env.NOW || Date.now()), start = env.FINANCE_START || START; if (today < start) return "not started";
  const state = await store.get(ROOT); if (!state) return "nothing yet";
  const sent = (await store.get(SENT)) || {}, items = await store.queryIn(ROOT, "items", [["open", "==", true]]), y = today.slice(0, 4), years = {};
  // Last year is only needed while its last weeks are part of a comparison.
  for (const x of new Set([y, addDays(today, -70).slice(0, 4), nextMonth(today.slice(0, 7), -1).slice(0, 4)])) if (x >= start.slice(0, 4)) years[x] = (await store.get(`${ROOT}/years/${x}`)) || {};
  const mark = data => store.commit([{ path: SENT, data, merge: true }]), done = [];
  if (sent.net !== today) {
    const nw = netWorth({ state, items, today }).total;
    if (years[y]?.m?.[today.slice(5, 7)]?.nw !== nw) await store.commit([{ path: `${ROOT}/years/${y}`, data: { [`m.${today.slice(5, 7)}.nw`]: nw }, merge: true }]);
    await mark({ net: today }); done.push("net worth");
  }
  if (env.CONNECT_API_KEY) for (const l of items) {
    if (l.kind !== "loan" || !l.sms) continue;
    const v = loanView(l, today), n = v.schedule.find(x => x.left && x.due <= today && x.due >= addDays(today, -2)); if (!n) continue;
    const key = `s_${l.id}_${n.due.replace(/-/g, "")}`; if (sent[key]) continue;
    const to = ghanaNumber(state.smsTo) || ghanaNumber(CONTACT.phone), who = plain(l.person), what = { out: `${who} should repay you`, in: `Repay ${who}`, biz: "The business should repay you", adv: "Repay the business" }[l.dir];
    // The same key every time, so Connect can't send it twice even if this run stops halfway.
    try { const r = await sms(`fx-${l.id}-${n.due}`, to, `ProfJero Finance: ${what} ${ghs(n.left)}, due ${n.due === today ? "today" : n.due}.`); if (r.ok) { await mark({ [key]: true }); done.push("text"); } else console.error("[finance] text refused", r.status); }
    catch (e) { console.error("[finance] text", e.message); }
  }
  const mails = [];
  const to = String(state.emails?.to || owner), week = monday(today), month = today.slice(0, 7);
  // Up to two days late still counts, in case the job didn't run that morning.
  if (state.emails?.weekly && sent.week !== week && today <= addDays(week, 2) && addDays(week, -7) >= start) mails.push(["week", week, weeklyMail(years, today, start), "insights"]);
  if (state.emails?.monthly && sent.month !== month && Number(today.slice(8)) <= 3 && `${nextMonth(month, -1)}-01` >= start) mails.push(["month", month, monthlyMail({ state, years, items, today }), "money"]);
  if (mailOn(env)) for (const [k, v, m, page] of mails) {
    await mark({ [k]: v });                      // first, so a crash can't send it again and again
    try { await sendEmail(env, { to, ...m, button: { label: "Open Finance", url: ADMIN + page }, foot: "Only you receive this. Switch it off in Finance, Insights." }); done.push(k); }
    catch (e) { console.error("[finance] email", e.message); await mark({ [k]: "" }); }
  }
  return done.join(", ") || "nothing to do";
}
