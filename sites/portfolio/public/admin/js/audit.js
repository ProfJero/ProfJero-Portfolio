// The admin audit log. Every change an admin makes to the records below is saved together with an
// entry in /adminLog saying who, what, when, and the values before and after: both are written, or
// neither. firestore.rules lets an admin add entries in their own name only, and lets nobody edit
// or delete one. (Online payments and refunds are logged by the Hub's server in /auditLog.)

const NOUN = { invoices: "Invoice", orders: "Quote", bookings: "Booking", clientProjects: "Client project", products: "Product", studios: "Studio", settings: "Settings", admins: "Admin", private: "Settings", reviews: "Client testimonial", clientFlags: "Client account" };
const DOCS = { "settings/site": "Profile, pricing & site", "settings/hub": "Hub homepage", "settings/invoice": "Business details", "private/alerts": "Alert settings", "private/chat": "Chat quick replies", "private/integrations": "Storage settings", "private/security": "Sign-in security", "private/testAccounts": "Test accounts" };
const SECRET = /^private\/(integrations|vault)/;             // logged as changed, never with values
// Bookkeeping that changes with every save, or that is worked out from other fields.
const NOISE = /(^|\.)(updatedAt|createdAt|sentAt|paidAt|viewedAt|viewCount|updatedBy|createdBy|subtotal|total|amountPaid|balance|taxLines|recordedBy|categories)(\.|$)/;
export const MAX_CHANGES = 40, MAX_VALUE = 200;

export function tracked(path) {
  const [col, id, more] = path.split("/");
  return !more && col in NOUN && path !== "private/vault" ? { col, id } : null;
}
const plain = v => v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;
const isDate = v => typeof v?.toDate === "function";
const show = v => v === undefined || v === null || v === "" ? "" : (isDate(v) ? v.toDate().toISOString() : typeof v === "object" ? (Array.isArray(v) || plain(v) ? JSON.stringify(v) : "") : String(v)).slice(0, MAX_VALUE);

function leaves(v, at, out) {
  if (Array.isArray(v) || plain(v)) { const e = Object.entries(v); if (!e.length) out[at] = ""; for (const [k, x] of e) leaves(x, at ? `${at}.${k}` : k, out); }
  else if (typeof v === "function" || v && typeof v === "object" && !isDate(v)) return out;   // "server time" and other write-time values
  else out[at] = show(v);
  return out;
}
/** [{ field, from, to }] for every value that differs. */
export function diff(before = {}, after = {}) {
  const a = leaves(before, "", {}), b = leaves(after, "", {}), out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (k && !NOISE.test(k) && (a[k] || "") !== (b[k] || "")) out.push({ field: k.slice(0, 120), from: a[k] || "", to: b[k] || "" });
  return out;
}
/** What the record looks like after a write (dotted keys reach into maps, as in updateDoc). */
export function applied(before, data, { merge = false, update = false } = {}) {
  const out = update || merge ? { ...(before || {}) } : {};
  for (const [k, v] of Object.entries(data)) {
    const path = update ? k.split(".") : [k], last = path.pop(); let o = out;
    for (const p of path) o = o[p] = { ...(o[p] || {}) };
    if (v?._methodName === "deleteField") delete o[last];
    else o[last] = merge && plain(v) && plain(o[last]) ? { ...o[last], ...v } : v;
  }
  return out;
}
const cedi = n => `GH₵ ${Math.abs(Number(n) || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** One plain sentence. */
export function describe({ col, id }, before, after) {
  const r = after || before || {}, quote = col === "invoices" && r.kind === "quote", noun = quote ? "Quotation" : NOUN[col];
  const name = DOCS[`${col}/${id}`] || `${noun} ${r.number || r.ref || r.title || r.name || r.product || id}`.trim();
  if (col === "clientFlags") {
    const was = before || {}, n = (r.followUps || []).length, m = (was.followUps || []).length;
    return { action: "edited", label: name, text: !!was.student !== !!r.student ? `${name}: ${r.student ? "marked as Student (EduPro)" : "no longer marked as a student"}` : n > m ? `${name}: followed up (${n} of 2)` : n < m ? `${name}: follow-up removed` : `${name} edited` };
  }
  if (!before) return { action: "created", label: name, text: `${name} created` };
  if (!after) return { action: "deleted", label: name, text: `${name} deleted` };
  if (col === "invoices") {
    const was = before.payments || [], is = after.payments || [], more = is.find(p => !was.some(x => x.id ? x.id === p.id : JSON.stringify(x) === JSON.stringify(p))), gone = was.find(p => !is.some(x => x.id ? x.id === p.id : JSON.stringify(x) === JSON.stringify(p)));
    if (is.length > was.length && more) return { action: "payment", label: name, text: `Payment of ${cedi(more.amount)} recorded by hand on ${name}` };
    if (is.length < was.length && gone) return { action: "payment", label: name, text: `Payment of ${cedi(gone.amount)} removed from ${name}` };
    if (after.status === "void" && before.status !== "void") return { action: "voided", label: name, text: `${name} voided` };
    if (before.status === "draft" && after.status === "sent") return { action: "sent", label: name, text: `${name} sent${after.sentVia ? ` by ${after.sentVia}` : ""}` };
    if (!!before.test !== !!after.test) return { action: "test", label: name, text: `${name} ${after.test ? "marked as test" : "no longer marked as test"}` };
  }
  if (col === "admins") {
    if (!!before.disabled !== !!after.disabled) return { action: "edited", label: name, text: `${name}: access ${after.disabled ? "paused" : "restored"}` };
    if (before.role !== after.role) return { action: "role", label: name, text: `${name}: role changed from ${before.role || "full"} to ${after.role || "full"}` };
  }
  if (["orders", "bookings", "clientProjects"].includes(col) && before.status !== after.status) return { action: "edited", label: name, text: `${name}: ${before.status || "new"} → ${after.status}` };
  return { action: "edited", label: name, text: `${name} edited` };
}

/** The entry for a change, or null when nothing worth recording changed. */
export function entryFor(path, before, after, who) {
  const at = tracked(path); if (!at) return null;
  const secret = SECRET.test(path), changes = secret ? [] : diff(before || {}, after || {});
  if (before && after && !changes.length && !secret) return null;
  const d = describe(at, before, after);
  return { ...who(), action: d.action, area: at.col, record: at.id, label: d.label.slice(0, 200), text: d.text.slice(0, 300) + (changes.length > MAX_CHANGES ? ` (${changes.length} values, first ${MAX_CHANGES} shown)` : ""), changes: changes.slice(0, MAX_CHANGES) };
}

/** The Firebase module with every write to a tracked record also writing its log entry. */
export function audited(raw, email) {
  const who = () => ({ by: email(), ts: raw.serverTimestamp() });
  const spot = () => raw.doc(raw.collection(raw.db, "adminLog"));
  const read = async ref => { const s = await raw.getDoc(ref); return s.exists() ? s.data() : null; };
  const both = async (ref, before, after, write, plainWrite) => {
    const e = entryFor(ref.path, before, after, who);
    if (!e) return plainWrite();
    const b = raw.writeBatch(raw.db); write(b); b.set(spot(), e); await b.commit();
  };
  return {
    ...raw,
    async setDoc(ref, data, opts) {
      if (!tracked(ref.path)) return raw.setDoc(ref, data, ...(opts ? [opts] : []));
      const before = await read(ref);
      return both(ref, before, applied(before, data, { merge: !!opts?.merge }), b => opts ? b.set(ref, data, opts) : b.set(ref, data), () => raw.setDoc(ref, data, ...(opts ? [opts] : [])));
    },
    async updateDoc(ref, data) {
      if (!tracked(ref.path)) return raw.updateDoc(ref, data);
      const before = await read(ref);
      return both(ref, before || {}, applied(before, data, { update: true }), b => b.update(ref, data), () => raw.updateDoc(ref, data));
    },
    async deleteDoc(ref) {
      if (!tracked(ref.path)) return raw.deleteDoc(ref);
      const before = await read(ref);
      return before ? both(ref, before, null, b => b.delete(ref), () => raw.deleteDoc(ref)) : raw.deleteDoc(ref);
    },
    runTransaction: (db, fn) => raw.runTransaction(db, async tx => {
      const seen = new Map(), log = (ref, after) => { const e = entryFor(ref.path, seen.get(ref.path) ?? null, after, who); if (e) tx.set(spot(), e); };
      const t = {
        get: async ref => { const s = await tx.get(ref); if (tracked(ref.path)) seen.set(ref.path, s.exists() ? s.data() : null); return s; },
        set: (ref, data, opts) => { opts ? tx.set(ref, data, opts) : tx.set(ref, data); if (tracked(ref.path)) log(ref, applied(seen.get(ref.path), data, { merge: !!opts?.merge })); return t; },
        update: (ref, data) => { tx.update(ref, data); if (tracked(ref.path)) log(ref, applied(seen.get(ref.path), data, { update: true })); return t; },
        delete: ref => { tx.delete(ref); if (tracked(ref.path)) log(ref, null); return t; }
      };
      return fn(t);
    }),
    /** For things that aren't one record: exports, imports, sign-in security. */
    logAction: (action, area, text) => raw.setDoc(spot(), { ...who(), action, area, record: "", label: text.slice(0, 200), text: text.slice(0, 300), changes: [] })
  };
}
