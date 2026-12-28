// Reading and saving Finance records. Every change is one batch: the entry, the month's totals, the
// balances and the history are all saved, or none of them. A batch also works without a connection:
// it is kept in this browser and sent when the connection returns, so nothing here waits for the server.
import { FINANCE_UID, START, POT_KEYS, DEFAULT_PCT, delta, perDocument, nest, split, isoDay, titleOf, problem } from "./finance-core.js";

export function financeStore(fb, { uid = FINANCE_UID, onError = () => { }, email = () => fb.auth.currentUser?.email || "" } = {}) {
  const root = () => fb.doc(fb.db, "finance", uid), sub = (name, id) => fb.doc(fb.db, "finance", uid, name, id), col = name => fb.collection(fb.db, "finance", uid, name);
  const newId = () => fb.doc(col("entries")).id;
  const tidy = e => Object.fromEntries(Object.entries(e).filter(([k, v]) => v !== undefined && k !== "id"));
  let waiting = 0; const watchers = new Set(), tell = () => watchers.forEach(f => f(waiting));
  const send = batch => { waiting++; tell(); const p = batch.commit().finally(() => { waiting--; tell(); }); p.catch(onError); return p; };
  const history = (b, action, entry, text, before, after) => b.set(fb.doc(col("history")), { at: fb.serverTimestamp(), by: email(), action, entry, text: text.slice(0, 300), before: before ? bare(before) : null, after: after ? bare(after) : null });
  const bare = e => { const { id, createdAt, updatedAt, ...r } = e; return tidy(r); };

  /** `changes` = [{ id, before, after }] (before = null for a new one). `also(batch)` adds more to the same batch. */
  function save(changes, { action, also, start = START } = {}) {
    for (const c of changes) { const bad = !c.after.deleted && problem(c.after, start); if (bad) throw new Error(bad); if (c.before?.auto) throw new Error("This comes from an invoice. Change it there."); }
    const b = fb.writeBatch(fb.db), clock = new Date().toISOString().slice(11, 23);
    for (const c of changes) {
      const { before } = c, after = { ...c.after, note: String(c.after.note || "").trim(), deleted: !!c.after.deleted, rev: (before?.rev || 0) + 1 };
      after.sort = before && before.date === after.date ? before.sort : `${after.date}T${clock}`;
      // The newest entry with a split is found by this field; a deleted one no longer has it.
      if (after.split && !after.deleted) after.splitAt = after.sort; else delete after.splitAt;
      c.after = after;
      b.set(sub("entries", c.id), { ...tidy(after), createdAt: before?.createdAt || fb.serverTimestamp(), updatedAt: fb.serverTimestamp() });
      if (before) history(b, action || (after.deleted ? "deleted" : before.deleted ? "restored" : "edited"), c.id, titleOf(after), before, after);
    }
    const { state, years } = perDocument(delta(changes));
    if (Object.keys(state).length) b.set(root(), nest(state, n => fb.increment(n)), { merge: true });
    for (const [y, inc] of Object.entries(years)) b.set(sub("years", y), nest(inc, n => fb.increment(n)), { merge: true });
    also?.(b);
    return send(b);
  }
  const setSettings = (data, text, before) => { const b = fb.writeBatch(fb.db); b.set(root(), data, { merge: true }); history(b, "settings", "", text, before, Object.fromEntries(Object.entries(data))); return send(b); };
  const nobodyMoved = () => Object.fromEntries(POT_KEYS.map(k => [k, false]));

  return {
    save, newId, waiting: f => { watchers.add(f); f(waiting); return () => watchers.delete(f); },
    /** Adds one entry and returns its id. */
    add(e, o) { const id = newId(); save([{ id, before: null, after: e }], o); return id; },
    /** Money from the business to me: one business entry and one personal entry, saved together. */
    payMyself({ amt, date, note = "", pct }, o) {
      const id = newId(), other = `${id}_in`;
      save([{ id, before: null, after: { book: "business", type: "pay", amt, date, note, pair: other } },
        { id: other, before: null, after: { book: "personal", type: "income", source: "business", amt, date, note, pct: { ...pct }, split: split(amt, pct), moved: nobodyMoved(), pair: id } }], o);
      return other;
    },
    addPersonalIncome({ amt, date, note = "", source, pct }, o) { return this.add({ book: "personal", type: "income", source, amt, date, note, pct: { ...pct }, split: split(amt, pct), moved: nobodyMoved() }, o); },
    /** Changes entries that belong together the same way. `patch(entry)` returns the new version. */
    change(list, patch, o) { return save(list.map(e => { const { id, ...before } = e; return { id, before, after: patch(before) }; }), o); },
    /** A paid known cost becomes an expense; a repeating one moves to its next date, a single one leaves the list. */
    setCosts: (costs, text, before) => setSettings({ costs }, text, { costs: before }),
    withOpened: () => b => b.set(root(), { opened: true }, { merge: true }),
    withCosts: costs => b => b.set(root(), { costs }, { merge: true }),
    setPct: (pct, before) => setSettings({ pct }, "Percentages changed", { pct: before }),
    setWallets: (wallets, before) => setSettings({ wallets }, "Wallets changed", { wallets: before }),

    onState: f => fb.onSnapshot(root(), s => f({ pct: DEFAULT_PCT, wallets: {}, costs: [], bal: {}, start: START, ...(s.exists() ? s.data() : {}), saved: s.exists() }), onError),
    onYear: (y, f) => fb.onSnapshot(sub("years", String(y)), s => f(s.exists() ? s.data() : {}), onError),
    onSplits: (n, f) => fb.onSnapshot(fb.query(col("entries"), fb.where("splitAt", ">", ""), fb.orderBy("splitAt", "desc"), fb.limit(n)), s => f(s.docs.map(d => ({ id: d.id, ...d.data() }))), onError),
    onEntries: ({ from, to, max = 500 }, f) => fb.onSnapshot(fb.query(col("entries"), fb.where("sort", ">=", from), fb.where("sort", "<", to), fb.orderBy("sort", "desc"), fb.limit(max)), s => f(s.docs.map(d => ({ id: d.id, ...d.data() }))), onError),
    entry: async id => { const s = await fb.getDoc(sub("entries", id)); return s.exists() ? { id, ...s.data() } : null; },
    changes: async (n = 100) => (await fb.getDocs(fb.query(col("history"), fb.orderBy("at", "desc"), fb.limit(n)))).docs.map(d => ({ id: d.id, ...d.data() })),
    receiptInto: (id, r) => b => b.set(sub("receipts", id), { data: r.data, size: r.size, createdAt: fb.serverTimestamp() }),
    receipt: async id => { const s = await fb.getDoc(sub("receipts", id)); return s.exists() ? s.data() : null; },
    dropReceipt: id => b => b.delete(sub("receipts", id))
  };
}

/** Shrinks a photo to a JPEG of about 150 KB or less, on this device, before anything is saved. */
export const RECEIPT_MAX = 150 * 1024;
export async function shrinkReceipt(file, max = RECEIPT_MAX) {
  if (!/^image\//.test(file.type || "image/")) throw new Error("Choose a photo.");
  let img; try { img = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("This photo can't be opened. Try taking it again as a JPEG."); }
  const c = document.createElement("canvas"), g = c.getContext("2d");
  for (let side = 1500; side >= 500; side -= 250) {
    const k = Math.min(1, side / Math.max(img.width, img.height)); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [.8, .68, .56, .45]) { const data = c.toDataURL("image/jpeg", q), size = Math.floor((data.length - 23) * 3 / 4); if (size <= max) return { data, size }; }
  }
  throw new Error("This photo is too large to save.");
}
export { isoDay };
