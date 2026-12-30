// Whether this browser may keep a copy of the admin's records for working offline. Only the owner's own devices do:
// everyone else's admin keeps records in memory, gone when the tab closes. firebase.js has to know before anyone has
// signed in, so the answer is remembered from last time and the page reloads once if it was wrong.
const KEY = "pj_owner_device";
const get = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
/** True when the page is reloading to change how records are kept. */
export function settleDevice(fb, isOwner) {
  if (fb.db.demo || get() === isOwner) return false;
  try { isOwner ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); if (get() !== isOwner) return false; } catch { return false; }
  location.reload(); return true;
}
/** The owner signs out: deletes the offline copy, unless something in it hasn't reached the database yet. */
export async function forgetRecords(fb) {
  if (fb.db.demo || !get()) return true;
  const saved = await Promise.race([fb.waitForPendingWrites(fb.db).then(() => true, () => false), new Promise(r => setTimeout(r, 4000, false))]);
  if (!saved) return false;
  try { await fb.terminate(fb.db); await fb.clearIndexedDbPersistence(fb.db); } catch (e) { console.warn("[offline copy]", e.message); }
  try { localStorage.removeItem(KEY); } catch { }
  return true;
}
