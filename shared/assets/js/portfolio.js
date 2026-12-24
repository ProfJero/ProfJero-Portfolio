// What makes the portfolio different from ProfJero Hub. Both sites read the same
// Firestore database, so anything that should only change on the portfolio is
// applied here, on top of the saved data. Pure functions: used by the browser, the
// build and Cloudflare Pages Functions.
//
// The content fixes only replace the exact old value they were written for, so an
// edit made later in the admin dashboard always wins. Contact details are the
// exception: they always come from CONTACT in config.js.
import { CONTACT } from "./config.js";

const digits = CONTACT.phone.replace(/\D/g, "");
export const contact = { email: CONTACT.email, phone: CONTACT.phone, whatsapp: digits };

/** Fills {{email}}, {{phone}} and {{whatsapp}} in the site's HTML at build time. */
export const fillContact = html => html.replace(/\{\{(email|phone|whatsapp)\}\}/g, (_, k) => contact[k]);

// Entry option shown first under Pricing → Websites until that tab is edited in the admin.
export const LANDING_PLAN = {
  name: "One-page / Landing page", tagline: "One page that gets you enquiries.", prefix: "From", price: "GH₵ 1,500", period: "one-off", delivery: "3–7 days", featured: false,
  features: ["One mobile-first page", "Contact form", "WhatsApp button", "Basic SEO setup", "2 weeks of support"]
};
const withLandingPlan = groups => (groups || []).map(g =>
  g.name === "Websites" && !(g.plans || []).some(p => /landing|one-page/i.test(p.name)) ? { ...g, plans: [LANDING_PLAN, ...(g.plans || [])] } : g);

const OLD_FAQ = "A landing page usually takes 1–2 weeks.", NEW_FAQ = "A landing page usually takes 3–7 days.";

export function portfolioSettings(s) {
  return {
    ...s, ...contact,
    socials: { ...s.socials, whatsapp: `https://wa.me/${digits}` },
    education: s.education === "BSc. Information Technology" ? "BEd. Information Technology" : s.education,
    pricingGroups: withLandingPlan(s.pricingGroups),
    faqs: (s.faqs || []).map(f => ({ ...f, a: String(f.a || "").replace(OLD_FAQ, NEW_FAQ) }))
  };
}

// project id → [category saved in the database when this was written, categories to show]
const CATEGORY_FIXES = {
  "profjero-edupro": ["Web Apps, Educational", ["Web Apps", "Education"]],
  "ascension-bells-school-portal": ["Web Apps", ["Web Apps", "Education"]],
  "abel-create": ["Web Apps, Portfolio, E-Commerce", ["Web Apps", "E-Commerce"]],
  "gadgets-hub": ["Web Apps", ["Web Apps", "E-Commerce"]],
  "memories-night-club": ["Web Apps", ["Web Apps", "Booking Systems"]],
  "pjslotwise": ["Web Apps", ["Web Apps", "Booking Systems"]]
};
const fixCategories = p => {
  const [was, now] = CATEGORY_FIXES[p.id] || [];
  return now && p.category === was ? { ...p, category: now.join(", "), categories: now } : p;
};

const clientName = t => String(t || "").replace(/\bGadgets? Hub\b/g, "JAT Gadgets");

export function portfolioCollection(name, list = []) {
  if (name === "projects") return list.map(fixCategories);
  if (name === "testimonials") return list.map(t => ({ ...t, role: clientName(t.role), text: clientName(t.text) }));
  if (name === "team") return list.map(m => m.id === "benjamin-amoako" ? { ...m, socials: { ...m.socials, email: CONTACT.email } } : m);
  return list;
}
