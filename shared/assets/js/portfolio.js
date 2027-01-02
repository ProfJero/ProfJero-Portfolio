// What makes the portfolio different from ProfJero Hub. Both sites read the same
// Firestore database, so anything that should only change on the portfolio is
// applied here, on top of the saved data. Pure functions: used by the browser, the
// build and Cloudflare Pages Functions.
//
// The content fixes only replace the exact old value they were written for, so an
// edit made later in the admin dashboard always wins. Contact details are the
// exception: they always come from CONTACT in config.js.
import { CONTACT } from "./config.js";
import { withContact } from "./contact.js";
import { connectProject, jatTestimonial } from "./content-fixes.js";

// Entry option shown first under Pricing → Websites until that tab is edited in the admin.
export const LANDING_PLAN = {
  name: "One-page / Landing page", tagline: "One page that gets you enquiries.", prefix: "From", price: "GH₵ 1,500", period: "one-off", delivery: "3–7 days", featured: false,
  features: ["One mobile-first page", "Contact form", "WhatsApp button", "Basic SEO setup", "2 weeks of support"]
};
const withLandingPlan = groups => (groups || []).map(g =>
  g.name === "Websites" && !(g.plans || []).some(p => /landing|one-page/i.test(p.name)) ? { ...g, plans: [LANDING_PLAN, ...(g.plans || [])] } : g);

// Lines that described the individual studios → wording about ProfJero Hub as a whole.
const REWORDED = [
  ["the Founder of ProfJero Hub, where our studios combine technology, creativity, nutrition and agriculture to create impact.", "the Founder of ProfJero Hub, which brings skilled people together to solve practical problems for businesses and communities."],
  ["Leading Digital, Creative, Nourish and Agro studios that deliver software, design, wellness and agri-tech solutions.", "Leading ProfJero Hub, from strategy and client work to the software behind it."],
  ["Full-stack development, IT training and creative studios from Cape Coast to the world.", "Full-stack development and IT training from Cape Coast to the world. Part of ProfJero Hub."],
  ["The team behind the studios", "The team behind ProfJero Hub"]
];
const reword = t => REWORDED.reduce((out, [was, now]) => out.replace(was, now), String(t || ""));

const OLD_FAQ = "A landing page usually takes 1–2 weeks.", NEW_FAQ = "A landing page usually takes 3–7 days.";

export function portfolioSettings(s) {
  return {
    ...withContact(s),
    education: s.education === "BSc. Information Technology" ? "BEd. Information Technology" : s.education,
    about: Array.isArray(s.about) ? s.about.map(reword) : reword(s.about),
    footerText: reword(s.footerText),
    teamTitle: reword(s.teamTitle),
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

/** Abel's testimonial: in the Digital Bridge Initiative case study, and on the home page in place of the unnamed one. */
export const ABEL = {
  name: "Abel", role: "Co-founder and System Admin, Digital Bridge Initiative", avatar: "/assets/img/case-studies/dbi-abel.webp", rating: 0,   // no star rating was given
  text: "ProfJero built a system that lets us manage registrations, send updates to students and run assessments online. It has made our work more organised."
};
const abelTestimonial = t => t.id === "dbi" && t.name === "Digital Bridge Initiative" && String(t.text).startsWith("ProfJero played a key role in building") ? { ...t, ...ABEL } : t;

export function portfolioCollection(name, list = []) {
  if (name === "projects") return list.map(p => connectProject(fixCategories(p)));
  if (name === "experience") return list.map(x => ({ ...x, text: reword(x.text) }));
  if (name === "testimonials") return list.map(t => abelTestimonial(jatTestimonial(t)));
  if (name === "team") return list.map(m => m.id === "benjamin-amoako" ? { ...m, socials: { ...m.socials, email: CONTACT.email } } : m);
  return list;
}
