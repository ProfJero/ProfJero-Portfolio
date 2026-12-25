// Contact details for both sites, all derived from CONTACT in config.js.
import { CONTACT } from "./config.js";

const digits = CONTACT.phone.replace(/\D/g, "");
export const contact = { email: CONTACT.email, phone: CONTACT.phone, whatsapp: digits };
export const waLink = `https://wa.me/${digits}`;

/** Site settings with the contact details from config.js, whatever is saved in the database. */
export const withContact = s => ({ ...s, ...contact, socials: { ...s.socials, whatsapp: waLink } });

/** Fills {{email}}, {{phone}} and {{whatsapp}} in the site's HTML at build time. */
export const fillContact = html => html.replace(/\{\{(email|phone|whatsapp)\}\}/g, (_, k) => contact[k]);

// Invoice business details were saved in the database with these. Only the old values are
// replaced, so other details typed in the admin (Invoices → Business details) still win.
const OLD_PHONE = /(?:\+?233|0) ?53 ?120 ?7256/g, OLD_EMAIL = "profjero947@gmail.com";
export const updateContact = t => typeof t === "string" ? t.replace(OLD_PHONE, contact.phone).replaceAll(OLD_EMAIL, contact.email) : t;
