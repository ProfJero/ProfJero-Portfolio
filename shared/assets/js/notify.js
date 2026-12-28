// Asks the portal service (workers/portal-api) to text and email the client about a record that just
// changed. Only the record's place is sent: the service reads it, decides which messages are due,
// respects the client's SMS and email switches and never sends the same one twice.
import { PORTAL_API_URL } from "./config.js";

export async function notifyClient(fb, collection, id) {
  if (!PORTAL_API_URL || fb.db?.demo) return;
  try {
    const token = await fb.auth.currentUser.getIdToken();
    await fetch(`${PORTAL_API_URL}/events`, { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ collection, id }) });
  } catch { /* an SMS is extra: never block the change itself */ }
}

/** A new account was just made: asks for the welcome email and SMS. If this never arrives, the hourly check sends them. */
export async function welcomeMe(fb) {
  if (!PORTAL_API_URL || fb.db?.demo) return;
  try { await fetch(`${PORTAL_API_URL}/welcome`, { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: `Bearer ${await fb.auth.currentUser.getIdToken()}` }, body: "{}" }); } catch { /* never in the way */ }
}

/**
 * Tells the team by push that a visitor or client saved something, or a client that the team replied in the chat. Only its place is sent: the service reads
 * the record itself and announces it once. If this never arrives, the hourly check finds the record.
 */
export async function pingTeam(fb, collection, id) {
  if (!PORTAL_API_URL || fb.db?.demo) return;
  try {
    const u = fb.auth?.currentUser, token = u && !u.isAnonymous ? await u.getIdToken() : "";
    await fetch(`${PORTAL_API_URL}/push/ping`, { method: "POST", keepalive: true, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ collection, id }) });
  } catch { /* never in the way of the visitor */ }
}

/** Admin only: something changed on an invoice that clients aren't told about (a test mark, the studio). */
export async function invoiceChanged(fb, invoice) {
  if (!PORTAL_API_URL || fb.db?.demo) return;
  try { await fetch(`${PORTAL_API_URL}/finance`, { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: `Bearer ${await fb.auth.currentUser.getIdToken()}` }, body: JSON.stringify({ invoice }) }); } catch { /* checked again every morning */ }
}

/** Admin only: the message log, or { retry: id } to send a failed message again. */
export async function portalMessages(fb, body = {}) {
  const token = await fb.auth.currentUser.getIdToken();
  const r = await fetch(`${PORTAL_API_URL}/messages`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || r.status), { shown: d.error });
  return d;
}
