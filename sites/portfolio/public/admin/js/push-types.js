// What the admin can be told about by push. Used by the Alerts page and by the server (workers/portal-api/src/push.js).
// `area` is the section an admin needs ("owner" and "finance": only the owner; "hq": people with HQ access). Urgent ones come through during quiet hours.
export const PUSH_TYPES = [
  { key: "payments", area: "invoices", label: "Payments received", one: "payment", many: "payments" },
  { key: "problem", area: "invoices", label: "Payments that need checking", one: "payment to check", many: "payments to check", urgent: true },
  { key: "leads", area: ["leads", "clients"], label: "New sign-ups with no activity after 48 hours", one: "new sign-up to follow up", many: "new sign-ups to follow up" },
  { key: "disputes", area: "invoices", label: "Disputes and refund problems", one: "dispute or refund problem", many: "disputes or refund problems", urgent: true },
  { key: "momo", area: "chat", label: "“I've paid by MoMo” messages", one: "MoMo claim", many: "MoMo claims" },
  { key: "bookings", area: "requests", label: "New bookings, and changes by clients", one: "booking", many: "bookings" },
  { key: "quotes", area: "requests", label: "Quote and project requests", one: "quote request", many: "quote requests" },
  { key: "chat", area: "chat", label: "Client chat messages", one: "chat message", many: "chat messages" },
  { key: "human", area: "chat", label: "A client asks for a person", one: "request for a person", many: "requests for a person" },
  { key: "contact", area: "messages", label: "Contact form messages", one: "contact message", many: "contact messages" },
  { key: "waitlist", area: "messages", label: "Waitlist sign-ups", one: "waitlist sign-up", many: "waitlist sign-ups" },
  { key: "access", area: "owner", label: "HQ access given, used or removed", one: "change to HQ access", many: "changes to HQ access", urgent: true },
  { key: "hq", area: "hq", label: "HQ summary every morning, about 06:15", one: "HQ summary", many: "HQ summaries" },
  { key: "finance", area: "finance", label: "Finance reminders (payday, bills, loans)", one: "Finance reminder", many: "Finance reminders" }
];
export const PUSH_DEFAULTS = { types: Object.fromEntries(PUSH_TYPES.map(t => [t.key, !["finance", "hq"].includes(t.key)])), quiet: { on: true, from: "22:00", to: "06:00" }, details: false };

/** Is this moment inside quiet hours? Ghana is on UTC. Works across midnight. */
export function inQuiet(q, ms) {
  if (!q?.on || q.from === q.to) return false;
  const t = new Date(ms).toISOString().slice(11, 16);
  return q.from < q.to ? t >= q.from && t < q.to : t >= q.from || t < q.to;
}
