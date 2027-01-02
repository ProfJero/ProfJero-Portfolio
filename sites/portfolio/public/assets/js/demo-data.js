// Made-up records for the sample admin on a preview (/admin/?demo=1). Nobody here is real.
// Left out of the live site by scripts/build.mjs.
import { FINANCE_UID, DEFAULT_PCT, split, perDocument, nest, delta, addMonths } from "../../admin/js/finance-core.js";
import { entriesFor, isOpen } from "../../admin/js/finance-items.js";
import { netWorth } from "../../admin/js/finance-insights.js";
import { dates as susuDates } from "../../admin/js/finance-susu.js";
import { nextRef } from "../../admin/js/finance-share.js";
export const DEMO_USER = { uid: "demo-admin", email: "profjero947@gmail.com", emailVerified: true, displayName: "Sample Admin", photoURL: "" };

const DAY = 864e5, iso = ms => new Date(ms).toISOString().slice(0, 10);
const PEOPLE = [["Ama Sample", "ama.sample@example.com", "Sample Bakery"], ["Kojo Example", "kojo@example.com", "Example Motors"], ["Efua Demo", "efua@example.com", "Demo Academy"], ["Yaw Placeholder", "yaw@example.com", ""], ["Akosua Test", "akosua@example.com", "Test Fashion House"]];

export function demoDocs(ts) {
  const now = Date.now(), at = (d, h = 0) => ts(now + d * DAY + h * 36e5), on = d => iso(now + d * DAY), out = {};
  const who = i => { const [name, email, company] = PEOPLE[i % 5]; return { uid: `demo-${i % 5}`, clientName: name, name, email, clientPhone: "024 000 0000", phone: "024 000 0000", clientCompany: company, company }; };
  const y = new Date(now).getUTCFullYear(), startOfYear = Date.UTC(y, 0, 1), daysIn = Math.floor((now - startOfYear) / DAY);

  PEOPLE.forEach(([name, email, company], i) => { out[`users/demo-${i}`] = { name, email, phone: "024 000 0000", company, createdAt: at(-200 + i * 30) }; });
  out["users/demo-9"] = { name: "ProfJero", email: "my-test@example.com", phone: "024 000 0009", company: "", createdAt: at(-90) };
  // New accounts, some with nothing yet (leads).
  [["Abena Sample", "abena@example.com", "website", 2.3, "024 000 0011"], ["Kwesi Example", "kwesi@example.com", "sms", 5, "020 000 0012"], ["Esi Demo", "esi@example.com", "branding", 9, ""], ["Yaa Placeholder", "yaa@example.com", "", .4, "055 000 0014"], ["Nana Student", "nana@example.com", "browsing", 6, "024 000 0015"]]
    .forEach(([name, email, interest, days, phone], i) => { out[`users/demo-new${i}`] = { name, email, phone, company: "", ...(interest ? { interest } : {}), createdAt: at(-days) }; });
  const flag = (id, name, x) => { out[`clientFlags/${id}`] = { name, student: false, followUps: [], updatedAt: at(-1), updatedBy: DEMO_USER.email, ...x }; };
  flag("demo-new2", "Esi Demo", { followUps: [{ at: new Date(now - 6 * DAY).toISOString(), by: DEMO_USER.email }] }); flag("demo-new4", "Nana Student", { student: true });
  out["private/testAccounts"] = { emails: ["my-test@example.com"] };

  // Invoices: two years of them, paid in different ways.
  let n = 0;
  const invoice = (o, id) => {
    n++; const c = who(o.who ?? n), total = o.total, paid = (o.payments || []).reduce((t, p) => t + p.amount, 0);
    out[`invoices/${id || `inv_Demo${String(n).padStart(18, "0")}`}`] = { ...c, kind: "invoice", number: `INV-${o.issueDate.slice(0, 4)}-${String(n).padStart(4, "0")}`, showPayment: true, taxMode: "none", taxLines: [], discount: { type: "percent", value: 0 }, subtotal: total, total, amountPaid: paid, balance: Math.max(0, total - paid), items: [{ description: o.subject, details: "", qty: 1, unit: o.unit || "project", rate: total }], currency: "GHS", terms: "net14", createdAt: ts(Date.parse(o.issueDate) + 9 * 36e5), ...o };
  };
  const pay = (date, amount, method, x = {}) => ({ id: `p${n}${date}${amount}`, date, amount, method, reference: method === "paystack" ? "PJH-SAMPLE" : "", note: "", recordedBy: method === "paystack" ? "Paystack" : DEMO_USER.email, ...x });
  const JOBS = [["Business website", 4500, "digital"], ["Branded polo shirts", 1800, "creative", "pcs"], ["School management system", 9000, "digital"], ["Logo and brand guide", 1500, "creative"], ["IT training, 4 sessions", 1200, "digital"], ["Landing page", 1500, "digital"], ["Event banners", 950, "creative", "pcs"]];
  for (let d = daysIn + 330, k = 0; d > 3; d -= 23, k++) {
    const [subject, total, studio, unit] = JOBS[k % JOBS.length], m = ["paystack", "momo", "momo", "bank", "paystack"][k % 5], day = on(-d);
    invoice({ subject, total, studio, unit, issueDate: day, dueDate: on(-d + 14), status: "paid", payments: [pay(day, total / 2, m), pay(on(-Math.max(1, d - 12)), total / 2, m)] });
  }
  invoice({ subject: "Business website", total: 4500, studio: "digital", who: 0, issueDate: on(-4), dueDate: on(10), status: "partial", payments: [pay(on(-1), 2250, "paystack")] }, "inv_DemoPartPaid00000001");
  invoice({ subject: "Branded aprons", total: 1250, studio: "creative", unit: "pcs", who: 1, issueDate: on(-30), dueDate: on(-16), status: "sent", payments: [] }, "inv_DemoOverdue000000001");
  invoice({ subject: "Training for teachers", total: 2400, studio: "digital", who: 2, issueDate: on(-2), dueDate: on(12), status: "sent", payments: [] });
  invoice({ subject: "Payment test", total: 1.98, items: [{ description: "Payment test", details: "", qty: 1.01, unit: "", rate: 2 }], discount: { type: "percent", value: 2 }, subtotal: 2.02, test: true, issueDate: on(-1), dueDate: on(13), status: "partial", payments: [pay(on(-1), 0.99, "paystack")], clientName: "ProfJero", email: "my-test@example.com" }, "inv_DemoTestInvoice00001");
  invoice({ kind: "quote", number: `QUO-${y}-0007`, subject: "Mobile app for deliveries", total: 12000, who: 3, issueDate: on(-6), dueDate: on(8), status: "sent", payments: [] });
  invoice({ kind: "quote", number: `QUO-${y}-0006`, subject: "Church website", total: 3500, who: 4, issueDate: on(-40), dueDate: on(-26), status: "accepted", payments: [] });

  const order = (ref, i, product, status, days) => { out[`orders/${ref}`] = { ...who(i), ref, product, category: "Apparel", quantity: 25, method: "Embroidery", notes: "", status, source: "hub", createdAt: at(days) }; };
  order("PJOSAMPLE1", 0, "Branded aprons", "quoted", -3); order("PJOSAMPLE2", 1, "Vehicle stickers", "requested", -1); order("PJOSAMPLE3", 2, "School T-shirts", "delivered", -50); order("PJOSAMPLE4", 4, "Tote bags", "declined", -30); order("PJOSAMPLE5", 3, "Business cards", "approved", -12);
  const booking = (ref, i, service, day, time, status) => { out[`bookings/${ref}`] = { ...who(i), ref, studio: "digital-studio", studioName: "Digital Studio", service, mode: "remote", date: on(day), time, notes: "", status, source: "hub", createdAt: at(-5) }; };
  booking("PJBSAMPLE1", 0, "Website review call", 1, "10:00", "confirmed"); booking("PJBSAMPLE2", 2, "First consultation", 3, "14:00", "pending"); booking("PJBSAMPLE3", 3, "First consultation", 5, "11:30", "confirmed");
  const project = (id, i, title, progress, stages) => { out[`clientProjects/${id}`] = { ...who(i), studio: "digital-studio", title, summary: "", status: "active", progress, startDate: on(-30), dueDate: on(25), stages, files: [], updates: [], createdAt: at(-30) }; };
  project("demo-1", 0, "Sample Bakery website", 60, [{ name: "Plan and content", due: on(-20), done: true }, { name: "Home page design", due: on(1), done: false, review: true }, { name: "Testing and launch", due: on(20), done: false }]);
  project("demo-2", 2, "Demo Academy portal", 30, [{ name: "Student records", due: on(4), done: false, review: true }, { name: "Reports", due: on(22), done: false }]);
  project("demo-3", 1, "Example Motors stock system", 80, [{ name: "Final training", due: on(9), done: false }]);

  const message = (id, i, service, text, hours, x = {}) => { const { name, email, phone } = who(i); out[`messages/${id}`] = { name, email, phone, service, message: text, status: "new", createdAt: at(0, -hours), ...x }; };
  message("w1", 0, "Waitlist", "Joined the Nourish Studio waitlist", 30, { studio: "Nourish Studio", status: "read" }); message("w2", 1, "Waitlist", "Joined the Agro Studio waitlist", 52, { studio: "Agro Studio", status: "read" }); message("w3", 4, "Waitlist", "Joined the Agro Studio waitlist", 75, { studio: "Agro Studio", status: "read" });
  message("m1", 3, "Website", "Hello, how much is a website for a small shop?", 5); message("m2", 2, "IT training", "Do you train teachers during the holidays?", 28, { status: "read" });
  ["a", "b", "c", "d"].forEach((x, i) => { out[`subscribers/${x}`] = { email: `reader${i + 1}@example.com`, createdAt: at(-i * 9) }; });

  // Visits: counting began 24 days ago.
  let sum = 0; for (let d = 24; d >= 0; d--) { const v = 14 + (d * 7) % 13 + (24 - d); sum += v; out[`stats_daily/${on(-d)}`] = { date: on(-d), visits: v }; }
  const hub = Math.round(sum * .4); out["stats/site"] = { visits: sum - hub + 120 }; out["stats/hub"] = { visits: hub + 45 };
  const month = on(0).slice(0, 7);
  [["portfolio", "/", 214], ["hub", "/", 168], ["hub", "/digital-studio", 61], ["portfolio", "/case-studies/profjero-connect", 48], ["portfolio", "/blog/sample-article", 37], ["hub", "/book", 29], ["hub", "/creative-studio", 22]].forEach(([site, path, visits]) => { out[`stats_pages/${month}_${site}_${path.replaceAll("/", "~")}`] = { site, path, visits, month }; });
  [["How to choose a website for your school", 412, 31], ["Five things every shop website needs", 268, 19], ["Mobile Money on your website", 151, 12]].forEach(([title, views, likes], i) => { out[`posts/sample-${i}`] = { title, slug: `sample-${i}`, status: "published", views, likes, commentCount: 3 - i, excerpt: "", content: "", tags: [], publishedAt: at(-20 * (i + 1)), createdAt: at(-20 * (i + 1)) }; });

  const log = (id, hours, action, area, record, text, changes = [], by = DEMO_USER.email) => { out[`adminLog/${id}`] = { by, ts: at(0, -hours), action, area, record, label: text, text, changes }; };
  log("l1", 2, "payment", "invoices", "inv_DemoPartPaid00000001", "Payment of GH₵ 1,800.00 recorded by hand on Invoice INV-2026-0014", [{ field: "payments.0.amount", from: "", to: "1800" }, { field: "payments.0.method", from: "", to: "momo" }]);
  log("l2", 26, "edited", "settings", "site", "Profile, pricing & site edited", [{ field: "pricing.0.plans.0.price", from: "GH₵ 1,400", to: "GH₵ 1,500" }]);
  log("l3", 49, "role", "admins", "helper@example.com", "Admin Sample Helper: role changed from editor to support", [{ field: "role", from: "editor", to: "support" }]);
  log("l4", 71, "exported", "export", "", "Exported the client list (5)");
  out["auditLog/a1"] = { at: new Date(now - DAY).toISOString(), by: "Paystack", invoice: "inv_DemoPartPaid00000001", number: "INV-SAMPLE", text: "Online payment of GH₵ 2,250.00 confirmed" };
  out["signinAlerts/s1"] = { kind: "failed", email: DEMO_USER.email, count: 4, lastAt: new Date(now - 3 * 36e5).toISOString(), country: "GH", bell: true };
  // Team & access: `sample` stands for what the server would say about each sign-in.
  const person = (email, name, role, areas, days, sample) => { out[`admins/${email}`] = { name, role, perms: Object.fromEntries(areas.map(a => [a, true])), createdAt: at(-days), sample }; };
  person("ama@example.com", "Ama Sample", "custom", ["leads", "visits", "blog", "coteachers"], 12, { twoStep: true, last: now - 3 * 36e5 });
  person("kojo@example.com", "Kojo Example", "accounts", ["invoices", "clients"], 40, { twoStep: true, last: now - 26 * 36e5 }); out["admins/kojo@example.com"].perms.projects = false;
  person("helper@example.com", "Sample Helper", "support", ["requests", "chat", "messages"], 30, { twoStep: false, last: 0 });
  out["hqAccess/kojo@example.com"] = { name: "Kojo Example", businesses: ["hub"], level: "view", business: true, personal: false, alerts: false, until: on(180), grantedAt: new Date(now - 5 * DAY).toISOString(), grantedBy: DEMO_USER.email, firstVisit: new Date(now - 4 * DAY).toISOString(), lastVisit: new Date(now - DAY).toISOString() };
  log("l5", 120, "access", "hqAccess", "kojo@example.com", "HQ access given: Kojo Example (kojo@example.com). Hub · view only · Business Finance summary");
  for (const [k, v] of Object.entries(out)) if (/^users\/demo-new[0-3]$/.test(k) && v.createdAt.ms < now - 2 * DAY) out[k.replace("users", "leads")] = { name: v.name, email: v.email, phone: v.phone, interest: v.interest || "", createdAt: v.createdAt };
  out["private/security"] = { requireMfa: false, idleMinutes: 30 };
  // ---------- Finance: made-up amounts. Totals are worked out from the entries, as the admin does. ----------
  const F = `finance/${FINANCE_UID}`, entries = [], start = on(-160), D = DEFAULT_PCT, thisMonth = on(0).slice(0, 7), mon = n => addMonths(`${thisMonth}-01`, n).slice(0, 7), later = (m, d) => `${m}-${String(d).padStart(2, "0")}`;
  const entry = (id, e) => { const x = { note: "", deleted: false, rev: 1, sort: `${e.date}T10:00:0${entries.length % 10}`, createdAt: ts(Date.parse(e.date)), updatedAt: ts(Date.parse(e.date)), ...e }; if (x.split) x.splitAt = x.sort; entries.push(x); out[`${F}/entries/${id}`] = x; return x; };
  const biz = o => ({ book: "business", studio: "digital", ...o }), own = o => ({ book: "personal", type: "expense", pot: "living", kind: "need", ...o }), moved = o => ({ type: "move", ...o });
  entry("opening_business", { book: "business", type: "opening", amt: 520000, date: start });
  for (const [pot, amt] of [["tithe", 0], ["living", 40000], ["savings", 380000], ["growth", 42500]]) entry(`opening_${pot}`, { book: "personal", type: "opening", pot, amt, date: start });
  [["", 4500, -128, "digital", 22.5, 88.2], ["", 3200, -98, "creative"], ["", 2250, -40, "digital", 11.25, 44.1], ["", 1800, -24, "creative"], ["", 4500, -12, "digital", 22.5, 88.2], ["", 1500, -4, "creative"], ["", 850, 0, "digital"]].forEach(([, amount, d, studio, cfee, fee], i) => {
    const base = { ...biz({ studio }), auto: true, invoice: "inv_Demo", number: `INV-${on(d).slice(0, 4)}-00${i + 11}`, client: PEOPLE[i % 5][0], date: on(d) };
    entry(`inv_${i}`, { ...base, type: "income", source: "invoice", amt: amount * 100 });
    if (cfee) { entry(`cfee_${i}`, { ...base, type: "income", source: "onlinefee", amt: cfee * 100 }); entry(`fee_${i}`, { ...base, type: "expense", source: "invoice", cat: "fees", amt: Math.round(fee * 100) }); }
  });
  // ProfJero Connect: one total a month. The provider wallets it uses are topped up and used up separately.
  [[-3, 184000, 3588], [-2, 207500, 4046], [-1, 231000, 4504]].forEach(([k, amt, fee]) => entry(`connect_${mon(k)}`, biz({ type: "income", source: "connect", amt, fee, month: mon(k), date: later(mon(k), 28) })));
  [["ordermart", "OrderMart", 180000, 141500, "data"], ["dataplug", "DataPlug", 90000, 61200, "data"], ["elitedata", "EliteDataGH", 60000, 60000, "data"], ["arkesel", "Arkesel", 45000, 32650, "sms"]].forEach(([acct, name, top, used, cat]) => { entry(`top_${acct}`, moved({ book: "business", what: "topup", acct, name, amt: top, date: on(-34) })); entry(`use_${acct}`, biz({ type: "expense", acct, name, cat, plat: "connect", amt: used, date: on(-3) })); });
  [["printing", 38000, -10, "Polo prints", "creative"], ["hosting", 9500, -6, ""], ["transport", 3000, -3, "Client meeting"], ["marketing", 5000, 0, "Flyers", "creative"], ["internet", 25000, -20, ""]].forEach(([cat, amt, d, note, studio = "digital"], i) => entry(`x${i}`, biz({ type: "expense", cat, amt, note, studio, date: on(d) })));
  entry("plat1", moved({ book: "business", what: "platform", plat: "edupro", name: "ProfJero EduPro", amt: 145000, date: on(-70), note: "Design and content" })); entry("plat2", moved({ book: "business", what: "platform", plat: "connect", name: "ProfJero Connect", amt: 220000, date: on(-110) })); entry("edu1", biz({ type: "income", source: "edupro", amt: 62000, date: on(-18) }));
  const cap = moved({ what: "capital", amt: 80000, date: on(-120) }); entry("cap", { ...cap, book: "business", pair: "cap_in" }); entry("cap_in", { ...cap, book: "personal", pot: "savings", pair: "cap" });
  // Salary: paid for earlier months, partly paid last month, and still to pay this month.
  const salary = (id, amt, date, period, extra) => { const more = { period, ...(extra ? { extra: true } : {}) }; entry(id, { book: "business", type: "pay", amt, date, pair: `${id}_in`, ...more }); entry(`${id}_in`, { book: "personal", type: "income", source: "business", amt, date, pair: id, pct: D, split: split(amt, D), moved: { tithe: true, living: true, savings: period < mon(-1), growth: period < mon(-1) }, ...more }); };
  [-4, -3, -2].forEach(k => salary(`pay${-k}`, 150000, later(mon(k), 2), mon(k))); salary("pay1", 100000, later(mon(-1), 3), mon(-1)); salary("payx", 40000, later(mon(-1), 12), mon(-1), true);
  // Everyday spending: a steady week, Fridays a bit higher, transport creeping up.
  for (let d = -150, i = 0; d <= 0; d++, i++) {
    const day = on(d), wd = new Date(day).getUTCDay(), k = Math.floor(i / 30), put = (n, o) => entry(`d${i}_${n}`, own({ date: day, ...o }));
    if (wd % 2) put("f", { cat: "food", amt: 1450 + (i * 37) % 600 }); if (wd === 5) put("w", { cat: "fun", kind: "want", amt: 2600 + (i * 53) % 900 }); if (wd === 1 || wd === 4) put("t", { cat: "transport", amt: 500 + k * 90 }); if (wd === 6 && i % 2) put("d", { cat: "data", amt: 1500 });
  }
  [["clothing", 9000, -3, "want"], ["family", 9000, -5, "gave"], ["church", 24000, -6, "gave", "tithe"], ["health", 4500, -9], ["other", 30000, -45, "want", "growth", "Online course"], ["family", 5000, -40, "gave"]].forEach(([cat, amt, d, kind = "need", pot = "living", note = ""], i) => entry(`p${i}`, own({ cat, amt, kind, pot, note, date: on(d) })));
  // Loans, equipment and investments make their own entries, exactly as the admin does.
  const items = [], refs = {}, item = i => { const n = i.kind === "loan" ? nextRef(i, refs) : null; if (n) { i.ref = n.ref; refs[n.group] = n.n; out[`${F}/refs/${n.ref}`] = { item: i.id }; } const x = { rev: 1, deleted: false, createdAt: ts(Date.parse(i.date)), updatedAt: ts(Date.parse(i.date)), ...i }, rows = {}; for (const [k, e] of Object.entries(entriesFor(x, start, on(0)))) { const y = entry(`${x.id}_${k}`, e); rows[k] = { ...y }; } x.rows = rows; x.open = isOpen(x, on(0)); const { id, ...rest } = x; items.push(x); out[`${F}/items/${id}`] = rest; };
  const loan = o => ({ kind: "loan", dir: "out", book: "personal", type: "none", rate: 0, fee: 0, per: "month", term: 0, due: "", phone: "", pot: "savings", pays: [], log: [], pen: { type: "none", grace: 0 }, terms: "", sms: false, opening: false, ...o }), back = (id, date, amt, pot = "savings") => ({ id, at: 1, date, amt, pot, pct: D });
  const kd = on(-68), k2 = addMonths(kd, 1);
  item(loan({ id: "demo_kojo", person: "Kojo (sample)", phone: "020 000 0001", amt: 120000, date: kd, type: "flat", rate: 500, term: 6, pen: { type: "fixed", amt: 1000, grace: 5 }, pays: [back("a", k2, 26000)], terms: "Six equal instalments by MoMo, on the same day each month.", sms: true }));
  item(loan({ id: "demo_esi", person: "Esi (sample)", amt: 8000, date: on(-20), due: on(9), pot: "living", pays: [back("a", on(-6), 3000, "living")] }));
  item(loan({ id: "demo_yaw", person: "Yaw (sample)", dir: "in", amt: 20000, date: on(-25), due: on(5), pot: "living", type: "fee", fee: 1000 }));
  item(loan({ id: "demo_biz", dir: "biz", amt: 100000, date: on(-80), due: on(60), pays: [back("a", on(-15), 35000)] }));
  item(loan({ id: "demo_adv", dir: "adv", amt: 30000, date: on(-14), due: on(16), pot: "living", deduct: true }));
  item({ id: "demo_laptop", kind: "asset", name: "Laptop (sample)", amt: 480000, date: later(mon(-14), 9), years: 4, use: "digital", opening: true }); item({ id: "demo_press", kind: "asset", name: "Heat press (sample)", amt: 185000, date: on(-52), years: 5, use: "creative", opening: false });
  item({ id: "demo_tbill", kind: "invest", name: "91-day treasury bill (sample)", type: "tbill", amt: 100000, date: on(-86), due: on(5), expect: 3900, pot: "savings", opening: false });
  const susu = (o, paid, more = {}) => { const g = { kind: "susu", collector: "", skipSun: false, pot: "savings", missed: [], got: [], opening: false, type: "end", fee: 0, ...o }, l = susuDates(g).filter(d => d <= on(0) && !(more.skip || []).includes(d)).slice(0, paid); item({ ...g, missed: more.skip || [], pays: l.map((d, n) => ({ id: `p${n}`, dates: [d], amt: g.amt, date: d, pot: g.pot })), got: more.got || [], ...(more.loans ? { loans: more.loans } : {}) }); };
  susu({ id: "demo_susu1", type: "turns", name: "Market women susu (sample)", collector: "Auntie Esi", amt: 5000, every: "week", date: on(-34), count: 12, turn: on(43), expect: 60000 }, 5);
  susu({ id: "demo_susu2", name: "Daily susu (sample)", collector: "Kwame Collector", amt: 1000, every: "day", skipSun: true, date: on(-13), count: 31, turn: on(23), expect: 30000, fee: 1000, pot: "living" }, 9, { loans: [{ id: "l1", amt: 4000, date: on(-4), pot: "living" }] });
  susu({ id: "demo_susu3", type: "turns", name: "Workers' susu (sample)", collector: "Ama Treasurer", amt: 10000, every: "week", date: on(-34), count: 8, turn: on(-7), expect: 80000 }, 5, { got: [{ id: "g1", amt: 80000, date: on(-7), pot: "savings" }] });
  const total = perDocument(delta(entries.map(after => ({ after }))));
  out[F] = { ...nest(total.state), start, opened: true, refs, momo: { number: "020 000 0009", name: "Sample Owner" }, pct: D, wallets: { tithe: "Church MoMo", living: "MTN MoMo", savings: "Bank savings", growth: "Telecel Cash" }, salary: [{ from: mon(-4), amt: 150000, day: 1 }], limits: { lend: 100000, give: 15000 }, budgets: { personal: { food: [{ from: mon(-3), amt: 20000 }, { from: mon(-1), amt: 26000 }], transport: [{ from: mon(-3), amt: 6000 }], clothing: [{ from: mon(-2), amt: 8000 }], fun: [{ from: mon(-3), amt: 12000 }], data: [{ from: mon(-3), amt: 5000 }] }, business: { printing: [{ from: mon(-2), amt: 45000 }], marketing: [{ from: mon(-2), amt: 20000 }], hosting: [{ from: mon(-2), amt: 15000 }] } }, emails: { weekly: false, monthly: false },
    prepaid: { ordermart: { checked: on(-3) }, dataplug: { checked: on(-3) }, elitedata: { checked: on(-3) }, arkesel: { checked: on(-3) } }, goals: { g1: { name: "Laptop", target: 240000, saved: 90000, by: addMonths(on(0), 8), done: false }, g2: { name: "Emergency fund", target: 150000, saved: 45000, by: "", done: false } },
    costs: [{ id: "c1", name: "Hosting", amt: 9500, due: on(9), repeat: "monthly", cat: "hosting", studio: "digital" }, { id: "c2", name: "SMS units", amt: 45000, due: on(6), repeat: "monthly", book: "business", acct: "arkesel", cat: "sms", studio: "digital" }, { id: "c3", name: "Domain renewal", amt: 18000, due: on(75), repeat: "yearly", cat: "domains", studio: "other" }, { id: "c4", name: "ORC business name renewal", amt: 7000, due: on(140), repeat: "yearly", book: "business", cat: "legal", studio: "other" }, { id: "c5", name: "ECG", amt: 6000, due: on(1), repeat: "monthly", book: "personal", cat: "utilities", pot: "living", kind: "need" }, { id: "c7", name: "Cleaner", amt: 5000, due: on(3), repeat: "weekly", book: "personal", cat: "utilities", pot: "living", kind: "need" }, { id: "c8", name: "Market stall space", amt: 3000, due: on(1), repeat: "weekly", book: "business", cat: "other", studio: "creative" }, { id: "c6", name: "Rent", amt: 40000, due: on(24), repeat: "monthly", book: "personal", cat: "rent", pot: "living", kind: "need" }] };
  const now0 = netWorth({ state: out[F], items, today: on(0) }).total;
  for (const [yr, t] of Object.entries(total.years)) out[`${F}/years/${yr}`] = nest(t);
  [-5, -4, -3, -2, -1].forEach((k, i) => { const m = mon(k), d = out[`${F}/years/${m.slice(0, 4)}`]; if (d) ((d.m ||= {})[m.slice(5)] ||= {}).nw = Math.round(now0 * (.72 + i * .055)); });
  out[`${F}/history/h1`] = { at: at(-2), by: DEMO_USER.email, action: "edited", entry: "d1", text: "Food", before: { ...own({ cat: "food", amt: 1450, date: on(-2) }) }, after: { ...own({ cat: "food", amt: 1540, date: on(-2) }) } };
  return out;
}

/** HQ's made-up figures (admin/js/hq-api.js). `at` = when "Refresh now" was last pressed. */
export function demoHq(at = 0) {
  const now = new Date(), day = now.toISOString().slice(0, 10), t = new Date(at || (now.getUTCHours() * 60 + now.getUTCMinutes() >= 375 ? `${day}T06:15:00Z` : now.getTime() - 36e5)).toISOString();
  const p = (d, c, s, fees) => { const l = ([sales, profit, orders]) => ({ sales, profit, orders }), all = [d, c, s], sum = i => Math.round(all.reduce((n, x) => n + x[i], 0) * 100) / 100; return { data: l(d), checkers: l(c), sms: l(s), total: { sales: sum(0), profit: sum(1), orders: sum(2) }, fees }; };
  const periods = { today: p([42, 3.4, 3], [20, 3.6, 1], [0, -1.2, 0], 1.21), yesterday: p([186, 14.2, 21], [60, 11, 3], [50, 18, 1], 5.77), month: p([2260, 186.4, 268], [540, 98, 27], [620, 214, 14], 66.69), last: p([4120, 352.2, 489], [1060, 190, 53], [1000, 329, 22], 120.51) };
  return { at: t, day,
    connect: { at: t, periods, money: Object.fromEntries(Object.entries(periods).map(([k, x]) => [k, x.total.sales])), wallets: [["OrderMart", 420], ["DataPlug", 310.5], ["EliteDataGH", 38.2, true], ["Arkesel SMS", 1840]].map(([name, balance, low]) => ({ name, balance, low: !!low, unit: name === "Arkesel SMS" ? "credits" : "GHS", at: t })), sms: { left: 1840, held: 960 }, refunds: { data: 0, checkers: 0, owed: 1 }, held: { data: 2, checkers: 0 }, alerts: [{ level: "error", title: "2 paid data orders on hold" }, { level: "warning", title: "EliteDataGH wallet is low" }, { level: "info", title: "4 new customers this week" }] },
    hub: { at: t, money: { today: 0, yesterday: 216, month: 4250, last: 3900 }, unpaid: { value: 2900, count: 3 }, overdue: { value: 850, count: 1, days: 6 }, week: { bookings: 2, quotes: 1, chats: 4, messages: 3, waitlist: 2 }, projects: { active: 3, approvals: 1 }, todo: { bookings: 0, quotes: 1 }, leads: { joined: 5, waiting: 3, followed: 2 } },
    edupro: { at: t, classes: 4, activeStudents: 63, coTeachers: 2, liveClasses: 3, lessonsCompleted: 148, quizzesTaken: 57 } };
}
