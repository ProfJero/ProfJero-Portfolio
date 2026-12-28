// Made-up records for the sample admin on a preview (/admin/?demo=1). Nobody here is real.
// Left out of the live site by scripts/build.mjs.
import { FINANCE_UID, DEFAULT_PCT, split, perDocument, nest, delta } from "../../admin/js/finance-core.js";
export const DEMO_USER = { uid: "demo-admin", email: "profjero947@gmail.com", emailVerified: true, displayName: "Sample Admin", photoURL: "" };

const DAY = 864e5, iso = ms => new Date(ms).toISOString().slice(0, 10);
const PEOPLE = [["Ama Sample", "ama.sample@example.com", "Sample Bakery"], ["Kojo Example", "kojo@example.com", "Example Motors"], ["Efua Demo", "efua@example.com", "Demo Academy"], ["Yaw Placeholder", "yaw@example.com", ""], ["Akosua Test", "akosua@example.com", "Test Fashion House"]];

export function demoDocs(ts) {
  const now = Date.now(), at = (d, h = 0) => ts(now + d * DAY + h * 36e5), on = d => iso(now + d * DAY), out = {};
  const who = i => { const [name, email, company] = PEOPLE[i % 5]; return { uid: `demo-${i % 5}`, clientName: name, name, email, clientPhone: "024 000 0000", phone: "024 000 0000", clientCompany: company, company }; };
  const y = new Date(now).getUTCFullYear(), startOfYear = Date.UTC(y, 0, 1), daysIn = Math.floor((now - startOfYear) / DAY);

  PEOPLE.forEach(([name, email, company], i) => { out[`users/demo-${i}`] = { name, email, phone: "024 000 0000", company, createdAt: at(-200 + i * 30) }; });
  out["users/demo-9"] = { name: "ProfJero", email: "my-test@example.com", phone: "024 000 0009", company: "", createdAt: at(-90) };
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
  out["admins/helper@example.com"] = { name: "Sample Helper", role: "support", perms: { requests: true, chat: true }, createdAt: at(-30) };
  out["private/security"] = { requireMfa: false, idleMinutes: 30 };
  // ---------- Finance: made-up amounts. Totals are worked out from the entries, as the admin does. ----------
  const F = `finance/${FINANCE_UID}`, entries = [], start = on(-60);
  const entry = (id, e) => { const x = { note: "", deleted: false, rev: 1, sort: `${e.date}T10:00:0${entries.length % 10}`, createdAt: ts(Date.parse(e.date)), updatedAt: ts(Date.parse(e.date)), ...e }; if (x.split) x.splitAt = x.sort; entries.push(x); out[`${F}/entries/${id}`] = x; };
  const biz = o => ({ book: "business", studio: "digital", ...o }), own = o => ({ book: "personal", type: "expense", pot: "living", kind: "need", ...o });
  entry("opening_business", { book: "business", type: "opening", amt: 120000, date: start });
  for (const [pot, amt] of [["tithe", 0], ["living", 18000], ["savings", 90000], ["growth", 12500]]) entry(`opening_${pot}`, { book: "personal", type: "opening", pot, amt, date: start });
  [["Sample Bakery website", 2250, -40, "digital", 11.25, 44.1], ["Branded polo shirts", 1800, -24, "creative"], ["School management system", 4500, -12, "digital", 22.5, 88.2], ["Logo and brand guide", 1500, -4, "creative"], ["Website changes", 850, 0, "digital"]].forEach(([, amount, d, studio, cfee, fee], i) => {
    const base = { ...biz({ studio }), auto: true, invoice: "inv_Demo", number: `INV-${on(d).slice(0, 4)}-00${i + 11}`, client: PEOPLE[i][0], date: on(d) };
    entry(`inv_${i}`, { ...base, type: "income", source: "invoice", amt: amount * 100 });
    if (cfee) { entry(`cfee_${i}`, { ...base, type: "income", source: "onlinefee", amt: cfee * 100 }); entry(`fee_${i}`, { ...base, type: "expense", source: "invoice", cat: "fees", amt: Math.round(fee * 100) }); }
  });
  entry("b1", biz({ type: "income", source: "connect", amt: 42000, date: on(-8), note: "Profit for the month" }));
  [["sms", 15000, -20, "SMS units top-up"], ["printing", 38000, -10, "Polo prints", "creative"], ["hosting", 9500, -6, ""], ["transport", 3000, -3, "Client meeting"], ["data", 12000, -2, ""], ["marketing", 5000, 0, "Flyers", "creative"]].forEach(([cat, amt, d, note, studio = "digital"], i) => entry(`x${i}`, biz({ type: "expense", cat, amt, note, studio, date: on(d) })));
  [[200000, -30], [150055, -7]].forEach(([amt, d], i) => { entry(`pay${i}`, { book: "business", type: "pay", amt, date: on(d), pair: `pay${i}_in` }); entry(`pay${i}_in`, { book: "personal", type: "income", source: "business", amt, date: on(d), pair: `pay${i}`, pct: DEFAULT_PCT, split: split(amt, DEFAULT_PCT), moved: { tithe: true, living: true, savings: !i, growth: !i } }); });
  [["food", 2500, 0], ["transport", 1200, 0], ["data", 2000, -1], ["food", 4850, -2], ["clothing", 18000, -3, "want"], ["fun", 6000, -4, "want"], ["family", 20000, -5, "gave"], ["rent", 80000, -6], ["church", 15005, -6, "gave", "tithe"], ["health", 7500, -9], ["food", 9000, -14], ["other", 30000, -5, "want", "growth", "Online course"]].forEach(([cat, amt, d, kind = "need", pot = "living", note = ""], i) => entry(`p${i}`, own({ cat, amt, kind, pot, note, date: on(d) })));
  const total = perDocument(delta(entries.map(after => ({ after }))));
  out[F] = { ...nest(total.state), start, opened: true, pct: DEFAULT_PCT, wallets: { tithe: "Church MoMo", living: "MTN MoMo", savings: "Bank savings", growth: "Telecel Cash" }, costs: [{ id: "c1", name: "Hosting", amt: 9500, due: on(9), repeat: "monthly", cat: "hosting", studio: "digital" }, { id: "c2", name: "Office laptop", amt: 950000, due: on(20), repeat: "no", cat: "equipment", studio: "digital" }, { id: "c3", name: "Domain renewal", amt: 18000, due: on(75), repeat: "yearly", cat: "domains", studio: "other" }] };
  for (const [yr, t] of Object.entries(total.years)) out[`${F}/years/${yr}`] = nest(t);
  out[`${F}/history/h1`] = { at: at(-2), by: DEMO_USER.email, action: "edited", entry: "p3", text: "Food", before: { ...own({ cat: "food", amt: 4580, date: on(-2) }) }, after: { ...own({ cat: "food", amt: 4850, date: on(-2) }) } };
  return out;
}
