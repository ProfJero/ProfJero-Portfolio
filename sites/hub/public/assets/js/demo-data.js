// Made-up records for the preview test account (see demo-db.js). No real client appears here.
const EMAIL = "ama.sample@example.com";
export const DEMO_USER = { uid: "demo-client", email: EMAIL, emailVerified: true, displayName: "Ama Sample", photoURL: "" };

const DAY = 864e5;
const iso = ms => new Date(ms).toISOString().slice(0, 10);

export function demoDocs(ts) {
  const now = Date.now(), at = (days, hours = 0) => ts(now + days * DAY + hours * 36e5), on = days => iso(now + days * DAY);
  const who = { uid: DEMO_USER.uid, name: "Ama Sample", email: EMAIL, phone: "024 000 0000", company: "Sample Bakery" };
  const bill = { uid: who.uid, clientName: who.name, email: EMAIL, clientPhone: who.phone, clientCompany: who.company, clientAddress: "Cape Coast, Central Region", kind: "invoice", showPayment: true, taxMode: "none", taxLines: [], discount: { type: "percent", value: 0 }, viewCount: 0, termsText: "50% deposit is required to start work; the balance is due on delivery. Prices are in Ghana cedis (GH₵).", notes: "This is sample data for reviewing the portal." };
  const year = new Date(now).getFullYear();
  const msg = (from, name, text, hoursAgo) => ({ from, name, text, createdAt: at(0, -hoursAgo), reactions: {} });
  return {
    [`users/${who.uid}`]: { name: who.name, email: EMAIL, phone: who.phone, company: who.company, notify: { email: true, whatsapp: true, sms: true }, createdAt: at(-60) },

    "bookings/PJBSAMPLE1": { ...who, ref: "PJBSAMPLE1", studio: "digital-studio", studioName: "Digital Studio", service: "Website review call", mode: "remote", date: on(3), time: "10:00", notes: "", status: "confirmed", adminNote: "We'll send the video call link an hour before.", source: "hub", createdAt: at(-2) },
    "bookings/PJBSAMPLE2": { ...who, ref: "PJBSAMPLE2", studio: "digital-studio", studioName: "Digital Studio", service: "First consultation", mode: "in-person", date: on(-40), time: "14:00", notes: "", status: "completed", source: "hub", createdAt: at(-45) },

    "orders/PJOSAMPLE1": { ...who, ref: "PJOSAMPLE1", productId: "custom", product: "Branded aprons", category: "Apparel", quantity: 25, method: "Embroidery", colors: "2", artworkUrl: "", deadline: on(21), budget: "", notes: "Navy aprons with our logo on the chest.", status: "quoted", quoteAmount: 1875, quoteNote: "25 navy aprons with embroidered logo. Ready 7 days after approval.", source: "hub", createdAt: at(-1), updatedAt: at(0, -5) },

    "clientProjects/demo-project": {
      uid: who.uid, email: EMAIL, clientName: who.name, studio: "digital-studio", title: "Sample Bakery website", summary: "Five-page website with an online order form and Mobile Money payments.", status: "active", progress: 60, startDate: on(-30), dueDate: on(20), nextStep: "Your approval of the home page design",
      stages: [{ name: "Plan and content", due: on(-20), done: true }, { name: "Home page design", due: on(1), done: false, review: true }, { name: "Order form and payments", due: on(12), done: false }, { name: "Testing and launch", due: on(20), done: false }],
      files: [{ name: "Project plan (PDF)", url: "/assets/demo/sample-project-plan.pdf" }],
      updates: [{ date: on(-20), text: "Plan and page content agreed." }, { date: on(-1), text: "Home page design is ready for you to review." }], createdAt: at(-30)
    },

    "invoices/inv_DemoUnpaidInvoice001": { ...bill, number: `INV-${year}-0902`, subject: "Sample Bakery website", projectId: "demo-project", issueDate: on(-4), dueDate: on(10), terms: "net14", items: [{ description: "Business website", details: "Five pages, order form, Mobile Money payments", qty: 1, unit: "", rate: 4500, discountPct: 0 }], payments: [], status: "sent", total: 4500, sentAt: at(-4), createdAt: at(-4) },
    "invoices/inv_DemoPaidInvoice00001": { ...bill, number: `INV-${year}-0901`, subject: "Logo and brand guide", issueDate: on(-50), dueDate: on(-36), terms: "net14", items: [{ description: "Logo design", details: "Three concepts, final files", qty: 1, unit: "", rate: 600, discountPct: 0 }, { description: "Brand guide", details: "Colours, fonts and usage", qty: 1, unit: "", rate: 250, discountPct: 0 }], payments: [{ id: "p1", amount: 425, date: on(-48), method: "momo", reference: "SAMPLE-1" }, { id: "p2", amount: 425, date: on(-38), method: "momo", reference: "SAMPLE-2" }], status: "paid", total: 850, sentAt: at(-50), createdAt: at(-50) },

    [`threads/${who.uid}`]: { uid: who.uid, name: who.name, email: EMAIL, lastMessage: "Yes, the home page design is ready.", lastAt: at(0, -3), lastFrom: "admin", unreadAdmin: 0, unreadClient: 1 },
    [`threads/${who.uid}/messages/m1`]: msg("client", who.name, "Hello, is the home page design ready to look at?", 27),
    [`threads/${who.uid}/messages/m2`]: msg("ai", "ProfJero AI", "I can't see the status of your project from here. Tap **Talk to a person** and Benjamin will check for you.", 26.9),
    [`threads/${who.uid}/messages/m3`]: msg("admin", "Benjamin", "Yes, the home page design is ready. You can approve it under Projects, or tell me what to change.", 3)
  };
}
