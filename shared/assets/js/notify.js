// Asks the portal service (workers/portal-api) to text the client about a record that just
// changed. Only the record's place is sent: the service reads it, decides which SMS is due,
// respects the client's "SMS updates" switch and never sends the same one twice.
import { PORTAL_API_URL } from "./config.js";

export async function notifyClient(fb, collection, id) {
  if (!PORTAL_API_URL || fb.db?.demo) return;
  try {
    const token = await fb.auth.currentUser.getIdToken();
    await fetch(`${PORTAL_API_URL}/events`, { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ collection, id }) });
  } catch { /* an SMS is extra: never block the change itself */ }
}
