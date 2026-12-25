// The only facts ProfJero Assistant may use, built from the same public website data visitors see.
// Served at /assistant-facts and read by workers/chat-api; the browser never supplies them.
import { hubSettings, plannedStudio, connectProject } from "../../../../shared/assets/js/content-fixes.js";
import { portfolioSettings } from "../../../../shared/assets/js/portfolio.js";
import { CONTACT, firebaseConfig } from "../../../../shared/assets/js/config.js";

const value = v => {
  if ("mapValue" in v) return fields(v.mapValue.fields);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(value);
  if ("integerValue" in v) return Number(v.integerValue);
  return "nullValue" in v ? null : Object.values(v)[0];
};
const fields = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, value(v)]));
const BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;
async function read(path) {
  const r = await fetch(`${BASE}/${path}${path.includes("?") ? "&" : "?"}key=${firebaseConfig.apiKey}`);
  if (!r.ok) throw new Error(`facts ${r.status}`);
  const j = await r.json();
  return j.documents ? j.documents.map(d => ({ id: d.name.split("/").pop(), ...fields(d.fields) })) : j.fields ? fields(j.fields) : [];
}

const clean = t => String(t || "").replace(/\s+/g, " ").trim();
const from = p => `from ${clean(p)}`;

export function buildFacts({ site, hub, studios, products, projects }) {
  const s = portfolioSettings(site), h = hubSettings(hub);
  const all = studios.map(plannedStudio).filter(x => x.active !== false), out = [];
  out.push("ABOUT", ...[].concat(h.about || []).map(clean),
    `Contact: email ${CONTACT.email}, phone and WhatsApp ${CONTACT.phone}. Based in ${clean(s.location)}.`,
    "Bookings: https://profjerohub.pages.dev/booking/ . Client portal (bookings, quotes, invoices, projects): https://profjerohub.pages.dev/portal/ .",
    "Portfolio with live demos: https://profjero.pages.dev .");
  out.push("", "PRICE LIST (every price is a starting price; the exact price is always a written quote)");
  for (const g of s.pricingGroups || []) for (const p of g.plans || []) out.push(`- ${g.name}: ${p.name}, ${/\d/.test(p.price) ? from(p.price) : clean(p.price)}${p.period && p.period !== "one-off" ? ` ${p.period}` : ""}. ${/day|week|month/i.test(p.delivery || "") ? "Usual timeline" : "Note"}: ${clean(p.delivery)}. Includes: ${(p.features || []).map(clean).join("; ")}.`);
  for (const st of all) {
    out.push("", `${st.name.toUpperCase()}${st.soon ? " (COMING SOON: not open. No bookings, quotes or prices. Visitors can only join the waitlist on its page.)" : ""}`, clean(st.description));
    for (const v of st.services || []) out.push(`- ${clean(v.title)}: ${clean(v.text)}`);
    if (st.soon || st.id === "digital-studio") continue;   // Digital Studio prices are in the price list
    for (const p of st.packages || []) out.push(`- Package: ${p.name}, ${from(p.price)} ${p.period && p.period !== "one-off" ? p.period : ""}. Includes: ${(p.features || []).map(clean).join("; ")}.`);
    for (const f of st.faqs || []) out.push(`Q: ${clean(f.q)} A: ${clean(f.a)}`);
  }
  out.push("", "BRANDED PRODUCTS (Creative Studio)");
  for (const p of products.filter(x => x.visible !== false)) out.push(`- ${p.name}: ${/\d/.test(p.priceFrom || "") ? `${from(p.priceFrom)} ${clean(p.unit)}` : "price on request"}${p.minQty > 1 ? `, minimum ${p.minQty}` : ""}${p.leadTime ? `, usually ready in ${clean(p.leadTime)}` : ""}.`);
  out.push("", "PROJECTS WE BUILT", ...projects.map(connectProject).slice(0, 25).map(p => `- ${clean(p.title)}: ${clean(p.summary).slice(0, 160)}`));
  out.push("", "FREQUENT QUESTIONS", ...[...(h.faqs || []), ...(s.faqs || [])].map(f => `Q: ${clean(f.q)} A: ${clean(f.a)}`));
  return out.join("\n");
}

/** Reads the public website data and writes the facts. Throws if the database is unreachable. */
export async function currentFacts() {
  const [site, hub, studios, products, projects] = await Promise.all([read("settings/site"), read("settings/hub"), read("studios?pageSize=20"), read("products?pageSize=60"), read("projects?pageSize=60")]);
  return buildFacts({ site, hub, studios, products, projects });
}
