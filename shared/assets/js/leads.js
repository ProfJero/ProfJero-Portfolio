// New client accounts: what they said they are interested in, who still has no activity (a "lead"), and the
// follow-up message. Used by the client portal, the admin and the server (workers/portal-api).
export const INTERESTS = [["website", "Website or app"], ["system", "Business system"], ["branding", "Branding/printing"], ["sms", "Bulk SMS or data"], ["browsing", "Just browsing"]];
export const interestLabel = k => INTERESTS.find(x => x[0] === k)?.[1] || "";
/** An account with nothing for this long is worth a follow-up. */
export const LEAD_HOURS = 48, MAX_FOLLOW_UPS = 2;

const low = s => String(s || "").trim().toLowerCase();
/** The first name, or "" when the account only has the start of an email address as its name. */
export function firstNameOf(u) {
  const name = String(u?.name || "").trim(), n = name.split(/\s+/)[0] || "";
  return !n || /[\d_@.]/.test(n) || low(name) === low(u.email).split("@")[0] ? "" : n;
}

/**
 * Of these accounts ([{ id, email }]), the ids of those with a booking, quote request, project, invoice or message.
 * `ask(collection, field, values)` answers with the matching records; at most 30 values are asked at a time.
 * A waitlist sign-up isn't a message.
 */
export async function activeAccounts(users, ask) {
  const active = new Set();
  for (let i = 0; i < users.length; i += 15) {
    const some = users.slice(i, i + 15), ids = some.map(u => u.id), emails = [...new Set(some.flatMap(u => [String(u.email || "").trim(), low(u.email)]).filter(Boolean))];
    const found = await Promise.all([
      ...["bookings", "orders", "clientProjects", "invoices"].flatMap(c => [ask(c, "uid", ids), emails.length ? ask(c, "email", emails) : []]),
      emails.length ? Promise.resolve(ask("messages", "email", emails)).then(l => l.filter(m => m.service !== "Waitlist")) : [],
      Promise.resolve(ask("threads", "uid", ids)).then(l => l.filter(t => t.lastAt))
    ]);
    for (const r of found.flat()) for (const u of some) if (r.uid === u.id || u.email && low(r.email) === low(u.email)) active.add(u.id);
  }
  return active;
}

const ABOUT = {
  website: "You mentioned you're interested in a website or app. What would you like it to do?",
  system: "You mentioned you're interested in a business system. What would you like it to handle for you?",
  branding: "You mentioned you're interested in branding or printing. What would you like made, and roughly how many?",
  sms: "You mentioned you're interested in bulk SMS or data. Is it for a business, a school or a church?",
  browsing: "I saw you're having a look around, so no rush at all. If you have an idea or a question, I'm happy to help."
};
/** The first message, or a shorter second one. `by` is the first name of the person writing. */
export function followUpText(u, { by = "", second = false } = {}) {
  const name = firstNameOf(u), hi = `Hello${name ? ` ${name}` : ""}, this is ${by ? `${by} from ` : ""}ProfJero Hub.`;
  if (second) return `${hi} I'm just checking in once more${u.interest && u.interest !== "browsing" ? ` about ${{ website: "your website or app", system: "your business system", branding: "your branding or printing", sms: "bulk SMS or data" }[u.interest]}` : ""}. If now isn't the right time, that's fine. You can reply here whenever you're ready.`;
  return `${hi} Thank you for creating an account with us!\n\n${ABOUT[u.interest] || "Is there something we can help you with, such as a website, a business system or branding?"}\n\nYou can reply here, or book a free consultation: https://profjerohub.pages.dev/booking/`;
}
