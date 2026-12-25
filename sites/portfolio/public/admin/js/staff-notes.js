// Internal notes on bookings and quotes. They live in /staffNotes, which only admins with the
// "requests" permission can open, never on the booking or quote itself (the client can read that).
import { fb, state, toast } from "./core.js";

const at = (col, id) => fb.doc(fb.db, "staffNotes", `${col}_${id}`);
const entry = note => ({ note: note.slice(0, 5000), updatedAt: fb.serverTimestamp(), updatedBy: state.user?.email || "" });

export async function readNote(col, record) {
  const s = await fb.getDoc(at(col, record.id));
  return [s.exists() ? s.data().note : "", record.internalNote || ""].filter(Boolean).join("\n\n");
}
export const writeNote = (col, id, note) => note ? fb.setDoc(at(col, id), entry(note)) : fb.deleteDoc(at(col, id));
export const deleteNote = (col, id) => fb.deleteDoc(at(col, id)).catch(() => { });

/** Moves notes that were saved on the records themselves. Each is copied and removed in one step, so none can be lost. */
export async function migrateNotes() {
  let moved = 0;
  for (const col of ["bookings", "orders"]) {
    const found = await fb.getDocs(fb.query(fb.collection(fb.db, col), fb.orderBy("internalNote")));
    for (const d of found.docs) moved += await fb.runTransaction(fb.db, async tx => {
      const [rec, old] = [await tx.get(d.ref), await tx.get(at(col, d.id))], note = String(rec.data()?.internalNote ?? "").trim();
      if (!rec.exists() || !("internalNote" in rec.data())) return 0;
      const kept = old.exists() ? old.data().note : "";
      if (note && !kept.includes(note)) tx.set(at(col, d.id), entry([kept, note].filter(Boolean).join("\n\n")));
      tx.update(d.ref, { internalNote: fb.deleteField() });
      return note ? 1 : 0;
    });
  }
  return moved;
}
/** Runs when an admin opens the LIVE admin. Previews share the live database, so they never move anything. */
export async function migrateNotesOnce() {
  if (location.hostname !== "profjero.pages.dev") return;
  try { const n = await migrateNotes(); if (n) toast(`${n} internal note${n === 1 ? "" : "s"} moved to the admin-only area`); }
  catch (e) { console.warn("Internal notes not moved yet:", e.message); }
}
