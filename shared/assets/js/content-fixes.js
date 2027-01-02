// Text saved in the shared Firestore database before the December 2026 Hub update.
// Only a value that is still exactly the old one is replaced (recognised by its length and
// a short checksum), so anything edited in the admin afterwards always wins.
import { HUB_SETTINGS as H } from "./hub-defaults.js";
import { DEFAULT_STUDIOS, DEFAULT_TESTIMONIALS } from "./defaults.js";

const sum = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (Math.imul(h, 33) ^ t.charCodeAt(i)) >>> 0; return `${t.length}.${h.toString(16)}`; };
const answer = q => H.faqs.find(f => f.q === q).a;

const HUB_TEXT = {
  "35.fe0ffa1c": H.heroEyebrow,
  "27.6ef281f": H.heroTitle,
  "282.d052bcae": H.heroIntro,
  "31.3553f150": H.heroBackground,
  "50.4f3746dd": H.aboutTitle,
  "114.328934fd": H.mission,
  "131.65f6cf99": H.vision,
  "277.bf0f6de0": H.about[0],
  "241.d871a9a3": H.about[1],
  "90.3937e787": H.values[0].text,
  "286.95e86f84": answer("What is ProfJero Hub?"),
  "193.3f89954e": answer("Do you work with clients outside Cape Coast?")
};
const swap = (map, v) => typeof v === "string" ? map[sum(v)] ?? v
  : Array.isArray(v) ? v.map(x => swap(map, x))
  : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(map, x)])) : v;

/** settings/hub with the new wording. */
export const hubSettings = s => swap(HUB_TEXT, s);

const CONNECT = {
  "147.5a7bf645": "A digital services platform for data bundles, bulk SMS and BECE/WASSCE result checkers, with an SMS API for developers.",
  "1217.3e7d61f": `ProfJero Connect is a digital services platform for data bundles, bulk SMS and BECE/WASSCE result checkers, with an SMS API for developers.

Data bundles: Buy MTN, Telecel and AirtelTigo bundles, paid by Mobile Money or card.

Bulk SMS: Send messages from your own sender ID to customers, members or parents.

Result checkers: Buy BECE and WASSCE checkers and get the serial and PIN right after payment.

SMS API: Developers can send messages from their own apps, with keys and documentation.`,
  "141.4ca1e389": "ProfJero Connect is live. Buy data, send bulk SMS or get a result checker."
};
export const connectProject = p => p.id === "profjero-connect" ? swap(CONNECT, p) : p;

/** The client's shop is JAT Gadgets; the saved testimonial calls it "Gadget(s) Hub". */
const clientName = t => String(t || "").replace(/\bGadgets? Hub\b/g, "JAT Gadgets");
const jatTestimonial = t => ({ ...t, role: clientName(t.role), text: clientName(t.text) });

/** Digital Bridge Initiative's first quote had no name on it; Abel's replaced it. The admin also saves this (views/collections.js). */
export const ABEL = (({ name, role, avatar, rating, text }) => ({ name, role, avatar, rating, text }))(DEFAULT_TESTIMONIALS.find(t => t.id === "dbi"));
export const isOldDbi = t => t.id === "dbi" && t.name === "Digital Bridge Initiative" && String(t.text).startsWith("ProfJero played a key role in building");
export const savedTestimonial = t => isOldDbi(t) ? { ...t, ...ABEL } : jatTestimonial(t);

/** A studio that has not opened: its saved record predates `soon` and describes services as if they were running. */
export const plannedStudio = s => {
  const d = DEFAULT_STUDIOS.find(x => x.id === s.id);
  return d?.soon && s.soon === undefined ? { ...d, active: s.active, order: s.order ?? d.order } : s;
};

export function hubCollection(name, list = []) {
  if (name === "projects") return list.map(connectProject);
  if (name === "testimonials") return list.map(savedTestimonial);
  if (name === "studios") return list.map(plannedStudio);
  return list;
}
