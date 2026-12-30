// Removes a client's Hub account: their sign-in and their records together. The owner only, and only on
// the live site: previews share the real sign-ins, so they must never do this.
//   POST admin/remove-account { uid }                          what would go, or why it can't
//   POST admin/remove-account { uid, email, remove: true }     removes it (email = the one shown, checked again)
// Refused for admins and for anyone with an invoice, quotation, payment or project. The sign-in goes first, then
// every record in one step with the audit log entry. jobs/remove_{uid} lets an interrupted removal be finished.
import { now } from "./firestore.js";
import { Stop, account, idp } from "./admin.js";
import { firebaseConfig } from "../../../shared/assets/js/config.js";

const low = s => String(s || "").trim().toLowerCase(), MAX = 450;
const chunks = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
const count = (n, one, many = `${one}s`) => n ? `${n} ${n === 1 ? one : many}` : "";

/** Everything that belongs to the account. Records made as a guest count only if the sign-in's email was confirmed. */
async function look(env, store, uid, owner) {
  const [found, known] = await Promise.all([account(env, { localId: [uid] }), store.getAll([`users/${uid}`, `jobs/remove_${uid}`, "private/testAccounts", `testimonials/review-${uid}`, `clientFlags/${uid}`])]);
  const user = known.get(`users/${uid}`), begun = known.get(`jobs/remove_${uid}`);
  if (!found && !user && !begun) throw new Stop(404, "This account no longer exists. Refresh the page.");
  const email = low(found ? found.email : begun ? begun.email : user?.email), confirmed = found ? found.emailVerified === true : begun?.confirmed === true;
  const spellings = [...new Set([email, String(found?.email || "").trim(), String(user?.email || "").trim(), low(user?.email)].filter(Boolean))];
  for (const e of new Set(spellings.map(low))) if (e === owner || await store.get(`admins/${e}`)) throw new Stop(409, "This is an admin's account, so it can't be removed here.");

  const ids = (c, field, value) => store.query(c, [[field, Array.isArray(value) ? "in" : "==", value]], { select: ["uid", "email", "service", "fileCount"] });
  const both = async c => { const l = (await Promise.all([ids(c, "uid", uid), spellings.length ? ids(c, "email", spellings) : []])).flat(); return [...new Map(l.map(x => [x.id, x])).values()]; };
  const [invoices, payments, projects, bookings, orders, messages, devices, chat, chatFiles, thread] = await Promise.all([
    both("invoices"), both("payments"), both("clientProjects"), both("bookings"), both("orders"),
    confirmed && email ? ids("messages", "email", [...new Set([email, String(found?.email || email)])]) : [], ids("pushDevices", "uid", uid),
    store.queryIn(`threads/${uid}`, "messages", [], { select: ["from"] }), store.queryIn(`threads/${uid}`, "files", [], { select: ["by"] }), store.get(`threads/${uid}`)
  ]);
  const why = [count(invoices.length, "invoice or quotation", "invoices or quotations"), count(payments.length, "online payment"), count(projects.length, "project")].filter(Boolean);
  // A record under another account's id is never this client's, even if the email matches.
  const own = x => x.uid === uid || !x.uid && confirmed && low(x.email) === email;
  const b = bookings.filter(own), o = orders.filter(own), kept = [...bookings, ...orders].filter(x => !x.uid && !own(x)).length;
  return { uid, user, found, email, confirmed, why, bookings: b, orders: o, kept, messages, devices, chat, chatFiles, thread, testimonial: known.get(`testimonials/review-${uid}`), flags: known.get(`clientFlags/${uid}`), tests: known.get("private/testAccounts") };
}

export async function removeAccount(env, store, b, { who, owner }) {
  const uid = String(b.uid || ""); if (!/^[\w-]{1,128}$/.test(uid)) throw new Stop(400, "Unknown account.");
  const a = await look(env, store, uid, owner), name = String(a.user?.name || a.thread?.name || a.found?.displayName || a.email || uid).slice(0, 100);
  if (a.why.length) throw new Stop(409, `This client has ${a.why.join(", ").replace(/, ([^,]*)$/, " and $1")}, so the account can't be removed.`, { blocked: a.why });
  const goes = [count(a.bookings.length, "booking"), count(a.orders.length, "quote request"), count(a.chat.length, "chat message"), count(a.messages.length, "contact or waitlist message"), a.testimonial ? "their testimonial, also from the website" : ""].filter(Boolean);
  if (b.remove !== true) return { name, email: a.email, goes, kept: a.kept };
  if (low(b.email) !== a.email) throw new Stop(409, "This account has changed. Close this and open the client again.");

  const files = (await Promise.all(a.orders.filter(o => o.fileCount).slice(0, 15).map(o => store.queryIn(`orders/${o.id}`, "files", [], { select: ["name"] }).then(l => l.map(f => `orders/${o.id}/files/${f.id}`))))).flat();
  if (a.orders.filter(o => o.fileCount).length > 15) throw new Stop(409, "This client has too many quote requests with files. Delete some first.");
  const records = [`users/${uid}`, ...a.bookings.map(x => `bookings/${x.id}`), ...a.orders.map(x => `orders/${x.id}`)];
  const logs = (await Promise.all(["smsLog", "emailLog"].flatMap(c => chunks(records, 30).map(l => store.query(c, [["record", "in", l]], { select: ["record"] }).then(r => r.map(x => `${c}/${x.id}`)))))).flat();
  const gone = [...a.chat.map(x => `threads/${uid}/messages/${x.id}`), ...a.chatFiles.map(x => `threads/${uid}/files/${x.id}`), ...files, ...logs, ...a.messages.map(x => `messages/${x.id}`), ...a.devices.map(x => `pushDevices/${x.id}`),
    ...a.bookings.map(x => `staffNotes/bookings_${x.id}`), ...a.orders.map(x => `staffNotes/orders_${x.id}`), ...records.slice(1)];
  const last = [`threads/${uid}`, `pushClients/${uid}`, `clientFlags/${uid}`, `leads/${uid}`, `reviews/${uid}`, `testimonials/review-${uid}`, `jobs/welcome_${uid}`, `jobs/lead_${uid}`, `jobs/remove_${uid}`, `users/${uid}`].map(p => ({ delete: p }));

  await store.set(`jobs/remove_${uid}`, { email: a.email, confirmed: a.confirmed, at: now() });
  if (a.found) await idp(env, `projects/${firebaseConfig.projectId}/accounts:delete`, { localId: uid }, true);
  const tests = a.tests?.emails || [], student = a.flags?.student ? ", Student (EduPro)" : "";
  if (tests.includes(a.email)) last.push({ path: "private/testAccounts", data: { emails: tests.filter(e => e !== a.email) }, merge: true, updateTime: a.tests._updateTime });
  last.push({ path: `adminLog/x_${crypto.randomUUID()}`, exists: false, data: { ts: now(), by: low(who.email), action: "deleted", area: "clientFlags", record: uid, label: `Client account ${name}`.slice(0, 200), text: `Client account removed: ${name} (${a.email || "no email"}${student}). Hub sign-in deleted${goes.length ? `, with ${goes.join(", ")}` : ". No bookings, quotes or messages"}.`.slice(0, 400), changes: [] } });
  try {
    const list = gone.map(p => ({ delete: p })), first = list.length + last.length > MAX ? list.splice(0, list.length - (MAX - last.length)) : [];
    for (const c of chunks(first, MAX)) await store.commit(c);
    await store.commit([...list, ...last]);
  } catch (e) { console.error("[remove]", e.message); throw new Stop(502, "The sign-in was removed, but some records are still there. Choose Remove account again to finish."); }
  return { ok: true, name, email: a.email };
}
