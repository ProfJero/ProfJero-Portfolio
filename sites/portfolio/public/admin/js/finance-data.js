// Reading and saving Finance records. Every change is one batch: the entry, the month's totals, the
// balances and the history are all saved, or none of them. A batch also works without a connection:
// it is kept in this browser and sent when the connection returns, so nothing here waits for the server.
import { FINANCE_UID, START, POT_KEYS, DEFAULT_PCT, delta, perDocument, nest, split, isoDay, titleOf, problem } from "./finance-core.js";
import { entriesFor, itemProblem, isOpen } from "./finance-items.js";
import { nextRef, publicReceipt } from "./finance-share.js";

export function financeStore(fb, { uid = FINANCE_UID, onError = () => { }, email = () => fb.auth.currentUser?.email || "", refs = () => ({}) } = {}) {
  const given = {};                                      // references given on this page, before the saved totals come back
  const root = () => fb.doc(fb.db, "finance", uid), sub = (name, id) => fb.doc(fb.db, "finance", uid, name, id), col = name => fb.collection(fb.db, "finance", uid, name);
  const newId = () => fb.doc(col("entries")).id;
  const tidy = e => Object.fromEntries(Object.entries(e).filter(([k, v]) => v !== undefined && k !== "id"));
  let waiting = 0; const watchers = new Set(), tell = () => watchers.forEach(f => f(waiting));
  const send = batch => { waiting++; tell(); const p = batch.commit().finally(() => { waiting--; tell(); }); p.catch(onError); return p; };
  const history = (b, action, entry, text, before, after) => b.set(fb.doc(col("history")), { at: fb.serverTimestamp(), by: email(), action, entry, text: text.slice(0, 300), before: before ? bare(before) : null, after: after ? bare(after) : null });
  const bare = e => { const { id, createdAt, updatedAt, ...r } = e; return tidy(r); };

  const totals = (b, changes) => {
    const { state, years } = perDocument(delta(changes));
    if (Object.keys(state).length) b.set(root(), nest(state, n => fb.increment(n)), { merge: true });
    for (const [y, inc] of Object.entries(years)) b.set(sub("years", y), nest(inc, n => fb.increment(n)), { merge: true });
  };
  const order = v => Array.isArray(v) ? v.map(order) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, order(v[k])])) : v;
  const sameRow = (a, b) => { const c = ({ rev, sort, splitAt, ...r }) => JSON.stringify(order({ ...tidy(r), deleted: !!r.deleted })); return c(a) === c(b); };
  /**
   * Saves a loan, equipment or an investment together with the entries it makes. The item keeps a copy of those
   * entries (`rows`), so a change corrects exactly what was counted before, without reading anything.
   * `note` = { action, text } adds a line to the history (corrections only; a new repayment isn't one).
   */
  function itemInto(b, before, after, { start = START, note } = {}) {
    const i = { ...after, deleted: !!after.deleted, rev: (before?.rev || 0) + 1 };
    const bad = !i.deleted && itemProblem(i, start); if (bad) throw new Error(bad);
    // A loan gets its reference once. The database refuses one that was ever used before.
    if (i.kind === "loan" && !i.ref && !i.deleted) {
      const saved = refs(), r = nextRef(i, Object.fromEntries([...new Set([...Object.keys(saved), ...Object.keys(given)])].map(k => [k, Math.max(saved[k] || 0, given[k] || 0)]))); i.ref = r.ref; given[r.group] = r.n;
      b.set(sub("refs", r.ref), { item: i.id, at: fb.serverTimestamp() }); b.set(root(), { refs: { [r.group]: r.n } }, { merge: true });
    }
    // The borrower's receipt page is its own small record, kept up to date with the loan and removed when it is switched off.
    if (i.deleted) delete i.link; const page = t => fb.doc(fb.db, "loanReceipts", t);
    if (before?.link && before.link !== i.link) b.delete(page(before.link));
    if (i.link) b.set(page(i.link), { ...publicReceipt(i), at: fb.serverTimestamp() });
    const old = before?.rows || {}, now = i.deleted ? {} : entriesFor(i, start), rows = { ...old }, changes = [], clock = new Date().toISOString().slice(11, 23);
    for (const k of new Set([...Object.keys(old), ...Object.keys(now)])) {
      const was = old[k], next = { ...(now[k] ? tidy(now[k]) : was), deleted: !now[k] }; if (was && sameRow(was, next)) continue; if (!was && next.deleted) continue;
      const wrong = !next.deleted && problem(next, start); if (wrong) throw new Error(wrong);
      next.rev = (was?.rev || 0) + 1; next.sort = was && was.date === next.date ? was.sort : `${next.date}T${clock}`; if (next.split) next.splitAt = next.deleted ? null : next.sort;
      rows[k] = next; changes.push({ before: was, after: next });
      b.set(sub("entries", `${i.id}_${k}`), { ...next, ...(was ? {} : { createdAt: fb.serverTimestamp() }), updatedAt: fb.serverTimestamp() }, was ? { merge: true } : {});
    }
    const { id, createdAt, updatedAt, ...rest } = i; rest.open = !i.deleted && isOpen(i); rest.rows = rows;
    b.set(sub("items", id), { ...tidy(rest), createdAt: before?.createdAt || fb.serverTimestamp(), updatedAt: fb.serverTimestamp() });
    totals(b, changes);
    if (note) { const slim = x => { if (!x) return null; const { rows: _, id: __, createdAt: ___, updatedAt: ____, ...r } = x; return tidy(r); }; b.set(fb.doc(col("history")), { at: fb.serverTimestamp(), by: email(), action: note.action || "edited", entry: id, text: note.text.slice(0, 300), before: slim(before), after: slim(rest) }); }
  }
  /** `changes` = [{ id, before, after }] (before = null for a new one). `also(batch)` adds more to the same batch.
   *  `log` = { action, text } writes one line in the history for all of them, instead of one each. */
  function save(changes, { action, also, log, start = START } = {}) {
    for (const c of changes) { const bad = !c.after.deleted && problem(c.after, start); if (bad) throw new Error(bad); if (c.before?.auto) throw new Error("This comes from an invoice. Change it there."); if (c.before?.item) throw new Error("This belongs to a loan or investment. Change it there."); }
    const b = fb.writeBatch(fb.db), clock = new Date().toISOString().slice(11, 23);
    for (const c of changes) {
      const { before } = c, after = { ...c.after, note: String(c.after.note || "").trim(), deleted: !!c.after.deleted, rev: (before?.rev || 0) + 1 };
      after.sort = before && before.date === after.date ? before.sort : `${after.date}T${clock}`;
      // The newest entry with a split is found by this field; a deleted one no longer has it.
      if (after.split && !after.deleted) after.splitAt = after.sort; else delete after.splitAt;
      c.after = after;
      b.set(sub("entries", c.id), { ...tidy(after), createdAt: before?.createdAt || fb.serverTimestamp(), updatedAt: fb.serverTimestamp() });
      if (before && !log) history(b, action || (after.deleted ? "deleted" : before.deleted ? "restored" : "edited"), c.id, titleOf(after), before, after);
    }
    if (log) history(b, log.action, "", log.text, null, null);
    totals(b, changes);
    also?.(b);
    return send(b);
  }
  const setSettings = (data, text, before) => { const b = fb.writeBatch(fb.db); b.set(root(), data, { merge: true }); history(b, "settings", "", text, before, Object.fromEntries(Object.entries(data))); return send(b); };
  const nobodyMoved = () => Object.fromEntries(POT_KEYS.map(k => [k, false]));

  return {
    save, newId, send, root, waiting: f => { watchers.add(f); f(waiting); return () => watchers.delete(f); },
    /** Adds one entry and returns its id. */
    add(e, o) { const id = newId(); save([{ id, before: null, after: e }], o); return id; },
    /** Money from the business to me: one business entry and one personal entry, saved together. */
    payMyself({ amt, date, note = "", pct, period, extra }, o) {
      const id = newId(), other = `${id}_in`, when = period ? { period, ...(extra ? { extra: true } : {}) } : {};
      save([{ id, before: null, after: { book: "business", type: "pay", amt, date, note, pair: other, ...when } },
        { id: other, before: null, after: { book: "personal", type: "income", source: "business", amt, date, note, pct: { ...pct }, split: split(amt, pct), moved: nobodyMoved(), pair: id, ...when } }], o);
      return other;
    },
    /** My own money into the business for good: one half in each book, never owed back. */
    addCapital({ amt, date, note = "", pot, opening }, o) {
      const id = newId(), other = `${id}_in`, e = { type: "move", what: "capital", amt, date, note, ...(opening ? { opening: true } : {}) };
      save([{ id, before: null, after: { book: "business", ...e, pair: other } }, { id: other, before: null, after: { book: "personal", pot, ...e, pair: id } }], o);
    },
    itemInto,
    saveItem(before, after, o) { const b = fb.writeBatch(fb.db); itemInto(b, before, after, o); return send(b); },
    onItems: f => fb.onSnapshot(fb.query(col("items"), fb.where("open", "==", true)), s => f(s.docs.map(d => ({ id: d.id, ...d.data() }))), onError),
    closedItems: async () => (await fb.getDocs(fb.query(col("items"), fb.where("open", "==", false)))).docs.map(d => ({ id: d.id, ...d.data() })).filter(i => !i.deleted),
    /** Follows one loan or asset, open or finished. */
    onItem: (id, f) => fb.onSnapshot(sub("items", id), s => f(s.exists() ? { id, ...s.data() } : null), onError),
    /** Gives a reference to loans saved before there were any, oldest first. */
    giveRefs(list, o) { for (const l of list.filter(i => i.kind === "loan" && !i.ref && !i.deleted).sort((a, b) => a.date.localeCompare(b.date))) this.saveItem(l, l, o); },
    item: async id => { const s = await fb.getDoc(sub("items", id)); return s.exists() ? { id, ...s.data() } : null; },
    /** Settings kept with the balances. `patch` is merged, so two devices can change different ones. */
    set: (patch, text, before = {}) => setSettings(patch, text, before),
    addPersonalIncome({ amt, date, note = "", source, pct }, o) { return this.add({ book: "personal", type: "income", source, amt, date, note, pct: { ...pct }, split: split(amt, pct), moved: nobodyMoved() }, o); },
    /** Changes entries that belong together the same way. `patch(entry)` returns the new version. */
    change(list, patch, o) { return save(list.map(e => { const { id, ...before } = e; return { id, before, after: patch(before) }; }), o); },
    /**
     * Saves the chosen rows of a notebook file in one go. Each row's id comes from the file, so the database itself
     * refuses a second copy. `prior` = what is saved about this file, if it was imported before.
     */
    async importRows({ hash, file, list, prior }, { start = START } = {}) {
      const ids = list.map(r => `im-${hash}-${r.n}`), old = prior ? await Promise.all(ids.map(id => this.entry(id))) : [];
      if (old.some(e => e && !e.deleted)) throw new Error("Some of these rows were already imported.");
      const changes = list.map((r, i) => { const { id, ...before } = old[i] || {}; return { id: ids[i], before: old[i] ? before : null, after: { ...r.entry, deleted: false } }; });
      return { done: save(changes, { start, log: { action: "imported", text: `${list.length} ${list.length === 1 ? "entry" : "entries"} from ${file}` },
        also: b => b.set(root(), { imports: { [hash]: { file, at: new Date().toISOString(), rows: [...(prior && !prior.undone ? prior.rows : []), ...list.map(r => r.n)], undone: false } } }, { merge: true }) }) };
    },
    /** Takes a whole import back: its entries are marked as deleted and every balance is corrected. */
    async undoImport(hash, prior, { start = START } = {}) {
      const list = (await Promise.all(prior.rows.map(n => this.entry(`im-${hash}-${n}`)))); if (list.some(e => !e)) throw new Error("Some of these entries couldn't be loaded. Check your connection and try again.");
      const changes = list.filter(e => !e.deleted).map(({ id, ...before }) => ({ id, before, after: { ...before, deleted: true } }));
      return { n: changes.length, done: save(changes, { start, log: { action: "undone", text: `${changes.length} ${changes.length === 1 ? "entry" : "entries"} from ${prior.file}` }, also: b => b.set(root(), { imports: { [hash]: { undone: true } } }, { merge: true }) }) };
    },
    /** A paid known cost becomes an expense; a repeating one moves to its next date, a single one leaves the list. */
    setCosts: (costs, text, before) => setSettings({ costs }, text, { costs: before }),
    withOpened: () => b => b.set(root(), { opened: true }, { merge: true }),
    withCosts: costs => b => b.set(root(), { costs }, { merge: true }),
    setPct: (pct, before) => setSettings({ pct }, "Percentages changed", { pct: before }),
    setWallets: (wallets, before) => setSettings({ wallets }, "Wallets changed", { wallets: before }),

    onState: f => fb.onSnapshot(root(), s => f({ pct: DEFAULT_PCT, wallets: {}, costs: [], bal: {}, debt: {}, pre: {}, prepaid: {}, plat: {}, platforms: {}, goals: {}, limits: {}, budgets: {}, imports: {}, emails: {}, tithe: {}, salary: [], inv: 0, start: START, ...(s.exists() ? s.data() : {}), saved: s.exists() }), onError),
    onYear: (y, f) => fb.onSnapshot(sub("years", String(y)), s => f(s.exists() ? s.data() : {}), onError),
    onSplits: (n, f) => fb.onSnapshot(fb.query(col("entries"), fb.where("splitAt", ">", ""), fb.orderBy("splitAt", "desc"), fb.limit(n)), s => f(s.docs.map(d => ({ id: d.id, ...d.data() }))), onError),
    onEntries: ({ from, to, max = 500 }, f) => fb.onSnapshot(fb.query(col("entries"), fb.where("sort", ">=", from), fb.where("sort", "<", to), fb.orderBy("sort", "desc"), fb.limit(max)), s => f(s.docs.map(d => ({ id: d.id, ...d.data() }))), onError),
    /** Every entry from one day to another, or of a month ("2027-01") or a year, read once. */
    list: async (from, to = from) => (await fb.getDocs(fb.query(col("entries"), fb.where("sort", ">=", from), fb.where("sort", "<", `${to}~`), fb.orderBy("sort", "asc")))).docs.map(d => ({ id: d.id, ...d.data() })),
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
