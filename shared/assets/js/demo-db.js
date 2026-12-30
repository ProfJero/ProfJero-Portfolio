// Test account for reviewing the client portal (Hub) or the admin (portfolio) on a PREVIEW address.
// The records come from each website's own demo-data.js.
// It stands in for ./firebase.js with a small database kept only in this browser, so nothing
// is read from or written to the real one. Loaded by store.js only when preview.js says so;
// scripts/build.mjs leaves this file out of the live site.
import { DEMO_USER, demoDocs } from "./demo-data.js";

const KEY = "pj_demo_db2";

export class Timestamp {
  constructor(ms) { this.ms = ms; }
  static now() { return new Timestamp(Date.now()); }
  static fromDate(d) { return new Timestamp(d.getTime()); }
  static fromMillis(ms) { return new Timestamp(ms); }
  get seconds() { return Math.floor(this.ms / 1000); }
  toMillis() { return this.ms; }
  toDate() { return new Date(this.ms); }
  valueOf() { return this.ms; }
}
const freeze = v => v instanceof Timestamp ? { __ts: v.ms } : Array.isArray(v) ? v.map(freeze) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, freeze(x)])) : v;
const thaw = v => v && typeof v === "object" ? (typeof v.__ts === "number" ? new Timestamp(v.__ts) : Array.isArray(v) ? v.map(thaw) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, thaw(x)]))) : v;

let docs;
const load = () => { try { docs = thaw(JSON.parse(localStorage.getItem(KEY))); } catch { docs = null; } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(freeze(docs))); } catch { /* full: keep in memory */ } };
load();
if (!docs) { docs = demoDocs(ms => new Timestamp(ms)); save(); }
export function resetDemo() { localStorage.removeItem(KEY); localStorage.removeItem("pj_demo_session"); }

// ---------- values that are worked out when they are written ----------
class Op { constructor(fn) { this.fn = fn; } }
export const serverTimestamp = () => new Op(() => Timestamp.now());
export const increment = n => new Op(old => (Number(old) || 0) + n);
export const arrayUnion = (...items) => new Op(old => [...(old || []), ...items]);
const GONE = Symbol("gone");
export const deleteField = () => new Op(() => GONE);

function put(target, path, value) {
  const last = path.length - 1;
  let o = target;
  for (let i = 0; i < last; i++) o = o[path[i]] = { ...(o[path[i]] || {}) };
  const next = value instanceof Op ? value.fn(o[path[last]]) : value;
  if (next === GONE) delete o[path[last]]; else o[path[last]] = next;
}

// ---------- references, queries and snapshots ----------
export const db = { demo: true };
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"[b % 56]).join("");
export const collection = (parent, ...seg) => ({ kind: "col", path: [parent.path, ...seg].filter(Boolean).join("/") });
export const collectionGroup = (_, name) => ({ kind: "col", group: name });
export const doc = (parent, ...seg) => { const path = [parent.path, ...(seg.length ? seg : [rid()])].filter(Boolean).join("/"); return { kind: "doc", path, id: path.split("/").pop() }; };
export const where = (f, op, v) => ({ where: [f, op, v] });
export const orderBy = (f, dir = "asc") => ({ orderBy: [f, dir] });
export const limit = n => ({ limit: n });
export const query = (q, ...parts) => ({ ...q, parts: [...(q.parts || []), ...parts] });

const snapOf = (path, value) => ({ id: path.split("/").pop(), ref: { kind: "doc", path, id: path.split("/").pop() }, exists: () => value !== undefined, data: () => value === undefined ? undefined : thaw(freeze(value)), metadata: { hasPendingWrites: false, fromCache: false } });
const field = (v, f) => f.split(".").reduce((o, k) => o?.[k], v);
const TEST = { "==": (a, b) => a === b, "!=": (a, b) => a !== b, in: (a, b) => b.includes(a), ">": (a, b) => a > b, ">=": (a, b) => a >= b, "<": (a, b) => a < b, "<=": (a, b) => a <= b };

function run(q) {
  let rows = Object.entries(docs).filter(([p]) => { const s = p.split("/"); s.pop(); return q.group ? s.at(-1) === q.group : s.join("/") === q.path; });
  for (const p of q.parts || []) {
    if (p.where) rows = rows.filter(([, v]) => TEST[p.where[1]](field(v, p.where[0]), p.where[2]));
    if (p.orderBy) rows.sort(([, a], [, b]) => { const [x, y] = [field(a, p.orderBy[0]), field(b, p.orderBy[0])].map(v => v instanceof Timestamp ? v.ms : v); return (x < y ? -1 : x > y ? 1 : 0) * (p.orderBy[1] === "desc" ? -1 : 1); });
    if (p.limit) rows = rows.slice(0, p.limit);
  }
  return rows.map(([p, v]) => snapOf(p, v));
}
const setSnap = (rows, before = new Map()) => {
  const now = new Map(rows.map(r => [r.ref.path, JSON.stringify(freeze(r.data()))]));
  const changes = rows.filter(r => before.get(r.ref.path) !== now.get(r.ref.path)).map(r => ({ type: before.has(r.ref.path) ? "modified" : "added", doc: r }));
  return { now, snap: { docs: rows, size: rows.length, empty: !rows.length, forEach: f => rows.forEach(f), docChanges: () => changes, metadata: { hasPendingWrites: false, fromCache: false } } };
};

// ---------- live updates (also between tabs) ----------
const watchers = new Set();
let queued = false;
const announce = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; watchers.forEach(w => w()); }, 0); };
addEventListener("storage", e => { if (e.key === KEY && e.newValue) { load(); announce(); } });
export function onSnapshot(target, ...rest) {
  const next = rest.find(x => typeof x === "function");
  let last = null, before = new Map();
  const fire = () => {
    if (target.kind === "doc") {
      const s = JSON.stringify(freeze(docs[target.path])) ?? "none";
      if (s !== last) { last = s; next(snapOf(target.path, docs[target.path])); }
      return;
    }
    const { now, snap } = setSnap(run(target), before);
    const s = JSON.stringify([...now]);
    if (s !== last) { last = s; before = now; next(snap); }
  };
  watchers.add(fire); setTimeout(() => watchers.has(fire) && fire(), 0);
  return () => watchers.delete(fire);
}

// ---------- reads and writes ----------
const done = () => { save(); announce(); };
export const getDoc = async ref => snapOf(ref.path, docs[ref.path]);
export const getDocs = async q => setSnap(run(q)).snap;
export const getCountFromServer = async q => ({ data: () => ({ count: run(q).length }) });
export async function setDoc(ref, value, { merge } = {}) {
  // As in Firestore, a merge reaches into maps and also works out increments inside them.
  const into = (old, v) => { const o = { ...(old || {}) }; for (const [k, x] of Object.entries(v)) merge && x && Object.getPrototypeOf(x) === Object.prototype ? o[k] = into(o[k], x) : put(o, [k], x); return o; };
  docs[ref.path] = into(merge ? docs[ref.path] : null, value); done();
}
export async function updateDoc(ref, value) {
  if (!docs[ref.path]) throw Object.assign(new Error("No document to update"), { code: "not-found" });
  const out = { ...docs[ref.path] };
  for (const [k, v] of Object.entries(value)) put(out, k.split("."), v);
  docs[ref.path] = out; done();
}
export async function addDoc(col, value) { const ref = doc(col); await setDoc(ref, value); return ref; }
export async function deleteDoc(ref) { delete docs[ref.path]; done(); }
export function writeBatch() {
  const jobs = [];
  const b = { set: (...a) => (jobs.push(() => setDoc(...a)), b), update: (...a) => (jobs.push(() => updateDoc(...a)), b), delete: (...a) => (jobs.push(() => deleteDoc(...a)), b), commit: async () => { for (const j of jobs) await j(); } };
  return b;
}
export async function runTransaction(_, fn) { const b = writeBatch(); const out = await fn({ get: getDoc, set: b.set, update: b.update, delete: b.delete }); await b.commit(); return out; }

// ---------- the signed-in test client ----------
const user = { ...DEMO_USER, isAnonymous: false, reload: async () => { }, getIdToken: async () => "demo" };
export const auth = { currentUser: user };
export const app = {};
export const onAuthStateChanged = (_, cb) => { setTimeout(() => cb(user), 0); return () => { }; };
export const currentUser = async () => user;
export const signOut = async () => { localStorage.removeItem("pj_demo"); location.assign(location.pathname.startsWith("/admin") ? "/admin/" : "/portal/"); };
export const updateProfile = async (u, p) => { Object.assign(u, p); };
export const sendEmailVerification = async () => { };
export const sendPasswordResetEmail = async () => { };
const off = async () => { throw new Error("This isn't available in the test account."); };
export const signInAnonymously = off, signInWithPopup = off, signInWithEmailAndPassword = off, createUserWithEmailAndPassword = off, updatePassword = off, reauthenticateWithCredential = off, reauthenticateWithPopup = off, linkWithCredential = off;
// Two-step sign-in belongs to the real sign-in, so the sample account has none.
export const multiFactor = () => ({ enrolledFactors: [] }), getMultiFactorResolver = () => null, TotpMultiFactorGenerator = {};
export class GoogleAuthProvider { }
export class EmailAuthProvider { }
export const waitForPendingWrites = async () => { };
export const startAnalytics = () => { };
