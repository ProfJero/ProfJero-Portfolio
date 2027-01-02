// Firestore security rules tests.
// Run:  npm i -D firebase-tools @firebase/rules-unit-testing firebase
//       npx firebase emulators:exec --only firestore "node tests/rules.test.mjs"
import * as fs from "firebase/firestore";
import { financeStore } from "../sites/portfolio/public/admin/js/finance-data.js";
import * as F from "../sites/portfolio/public/admin/js/finance-core.js";
import { audited } from "../sites/portfolio/public/admin/js/audit.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, increment, serverTimestamp, collection, getDocs, query, where, orderBy, limit, deleteField } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "jerohub-1",
  firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: Number(process.env.RULES_PORT) || 8080 }
});

const NOW = () => Math.floor(Date.now() / 1000);
{ const real = env.authenticatedContext.bind(env); env.authenticatedContext = (uid, o = {}) => real(uid, { auth_time: NOW(), ...o }); }   // like a real sign-in: the test library says 1970
const owner = env.authenticatedContext(F.FINANCE_UID, { email: "profjero947@gmail.com", email_verified: true, auth_time: NOW() }).firestore();
const fakeOwner = env.authenticatedContext("fake", { email: "profjero947@gmail.com", email_verified: false }).firestore();
const alice = env.authenticatedContext("alice").firestore();
const bob = env.authenticatedContext("bob").firestore();
const anon = env.unauthenticatedContext().firestore();

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓", name); }
  catch (e) { console.error("  ✗", name, "\n   ", e.message); process.exitCode = 1; }
}

await env.clearFirestore();
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "posts/hello"), { title: "Hello", status: "published", views: 0, likes: 0, shares: 0, commentCount: 0 });
  await setDoc(doc(db, "posts/secret"), { title: "Draft", status: "draft", views: 0 });
  await setDoc(doc(db, "settings/site"), { name: "x" });
  await setDoc(doc(db, "messages/m1"), { name: "A", email: "a@b.co", message: "hi", status: "new" });
});

console.log("Content");
await t("anyone reads settings", () => assertSucceeds(getDoc(doc(anon, "settings/site"))));
await t("visitor cannot write settings", () => assertFails(setDoc(doc(alice, "settings/site"), { name: "hack" })));
await t("owner writes settings", () => assertSucceeds(setDoc(doc(owner, "settings/site"), { name: "Benjamin" }, { merge: true })));
await t("unverified owner email is rejected", () => assertFails(setDoc(doc(fakeOwner, "settings/site"), { name: "x" })));
await t("visitor cannot write projects", () => assertFails(setDoc(doc(alice, "projects/p"), { title: "x" })));
await t("anyone reads team", () => assertSucceeds(getDoc(doc(anon, "team/benjamin"))));
await t("visitor cannot edit team", () => assertFails(setDoc(doc(alice, "team/benjamin"), { name: "x" })));
await t("owner edits team", () => assertSucceeds(setDoc(doc(owner, "team/benjamin"), { name: "Benjamin" })));
await t("private config hidden from public", () => assertFails(getDoc(doc(anon, "private/integrations"))));
await t("owner reads private config", () => assertSucceeds(getDoc(doc(owner, "private/integrations"))));

console.log("Posts");
await t("published post readable", () => assertSucceeds(getDoc(doc(anon, "posts/hello"))));
await t("draft hidden from public", () => assertFails(getDoc(doc(anon, "posts/secret"))));
await t("published query allowed", () => assertSucceeds(getDocs(query(collection(anon, "posts"), where("status", "==", "published")))));
await t("unfiltered list denied", () => assertFails(getDocs(collection(anon, "posts"))));
await t("view +1 allowed", () => assertSucceeds(updateDoc(doc(anon, "posts/hello"), { views: increment(1) })));
await t("view +5 denied", () => assertFails(updateDoc(doc(anon, "posts/hello"), { views: increment(5) })));
await t("cannot edit title", () => assertFails(updateDoc(doc(alice, "posts/hello"), { title: "pwned" })));
await t("share +1 allowed", () => assertSucceeds(updateDoc(doc(anon, "posts/hello"), { shares: increment(1) })));

console.log("Likes");
const like = (db, uid, on) => { const b = writeBatch(db); const r = doc(db, `posts/hello/likes/${uid}`); on ? b.set(r, { createdAt: serverTimestamp() }) : b.delete(r); b.update(doc(db, "posts/hello"), { likes: increment(on ? 1 : -1) }); return b.commit(); };
await t("alice likes", () => assertSucceeds(like(alice, "alice", true)));
await t("alice cannot like twice", () => assertFails(like(alice, "alice", true)));
await t("counter bump without like doc denied", () => assertFails(updateDoc(doc(bob, "posts/hello"), { likes: increment(1) })));
await t("bob cannot like as alice", () => assertFails(setDoc(doc(bob, "posts/hello/likes/alice"), { createdAt: serverTimestamp() })));
await t("alice unlikes", () => assertSucceeds(like(alice, "alice", false)));

console.log("Comments");
const comment = (db, uid, id, extra = {}) => {
  const b = writeBatch(db);
  b.set(doc(db, `posts/hello/comments/${id}`), { uid, name: "Alice", photo: "", text: "Great post!", parentId: null, likes: 0, pinned: false, isAuthor: false, deleted: false, createdAt: serverTimestamp(), ...extra });
  b.update(doc(db, "posts/hello"), { commentCount: increment(1), lastCommentId: id });
  return b.commit();
};
await t("signed-in visitor comments", () => assertSucceeds(comment(alice, "alice", "c1")));
await t("anonymous (no auth) cannot comment", () => assertFails(comment(anon, "x", "c2")));
await t("cannot impersonate uid", () => assertFails(comment(bob, "alice", "c3")));
await t("visitor cannot fake author badge", () => assertFails(comment(bob, "bob", "c4", { isAuthor: true })));
await t("visitor cannot pre-like / pin", () => assertFails(comment(bob, "bob", "c5", { likes: 99 })));
await t("owner can post as author", () => assertSucceeds(comment(owner, F.FINANCE_UID, "c6", { isAuthor: true })));
await t("bump commentCount without comment denied", () => assertFails(updateDoc(doc(bob, "posts/hello"), { commentCount: increment(1), lastCommentId: "nope" })));
await t("bob cannot delete alice's comment", () => assertFails(deleteDoc(doc(bob, "posts/hello/comments/c1"))));
await t("bob cannot pin", () => assertFails(updateDoc(doc(bob, "posts/hello/comments/c1"), { pinned: true })));
await t("bob likes alice's comment", async () => {
  const b = writeBatch(bob);
  b.set(doc(bob, "posts/hello/comments/c1/likes/bob"), { createdAt: serverTimestamp() });
  b.update(doc(bob, "posts/hello/comments/c1"), { likes: increment(1) });
  await assertSucceeds(b.commit());
});
await t("alice deletes own comment (count -1)", async () => {
  const b = writeBatch(alice);
  b.delete(doc(alice, "posts/hello/comments/c1"));
  b.update(doc(alice, "posts/hello"), { commentCount: increment(-1), lastCommentId: "c1" });
  await assertSucceeds(b.commit());
});
await t("comment on draft denied", async () => {
  const b = writeBatch(alice);
  b.set(doc(alice, "posts/secret/comments/z"), { uid: "alice", name: "Alice", photo: "", text: "hi there", parentId: null, likes: 0, pinned: false, isAuthor: false, deleted: false, createdAt: serverTimestamp() });
  await assertFails(b.commit());
});

console.log("Messages & subscribers");
const msg = { name: "Kofi Mensah", email: "kofi@example.com", phone: "", service: "Web Development", budget: "", subject: "", message: "I need a website.", source: "portfolio", page: "https://profjero.pages.dev/", status: "new", createdAt: serverTimestamp() };
await t("visitor sends contact form", () => assertSucceeds(setDoc(doc(anon, "messages/new1"), msg)));
await t("invalid email rejected", () => assertFails(setDoc(doc(anon, "messages/new2"), { ...msg, email: "nope" })));
await t("cannot pre-mark as replied", () => assertFails(setDoc(doc(anon, "messages/new3"), { ...msg, status: "replied" })));
await t("unknown fields rejected", () => assertFails(setDoc(doc(anon, "messages/new4"), { ...msg, admin: true })));
await t("visitor cannot read messages", () => assertFails(getDoc(doc(anon, "messages/m1"))));
await t("owner reads messages", () => assertSucceeds(getDoc(doc(owner, "messages/m1"))));
await t("subscribe", () => assertSucceeds(setDoc(doc(anon, "subscribers/kofi@example.com"), { email: "kofi@example.com", source: "portfolio", page: "/", createdAt: serverTimestamp() })));
await t("cannot overwrite subscriber", () => assertFails(setDoc(doc(anon, "subscribers/kofi@example.com"), { email: "kofi@example.com", source: "x", page: "/", createdAt: serverTimestamp() })));
await t("cannot read subscribers", () => assertFails(getDoc(doc(anon, "subscribers/kofi@example.com"))));

console.log("Admins & stats");
await t("visitor cannot make self admin", () => assertFails(setDoc(doc(alice, "admins/alice@x.com"), { role: "admin" })));
await t("owner adds admin", () => assertSucceeds(setDoc(doc(owner, "admins/editor@gmail.com"), { role: "admin" })));
const editor = env.authenticatedContext("ed", { email: "editor@gmail.com", email_verified: true }).firestore();
await t("added admin can edit content", () => assertSucceeds(setDoc(doc(editor, "projects/new"), { title: "New" })));
await t("added admin cannot add admins", () => assertFails(setDoc(doc(editor, "admins/x@gmail.com"), { role: "admin" })));
await t("visit counter create =1", () => assertSucceeds(setDoc(doc(anon, "stats/site"), { visits: increment(1) }, { merge: true })));
await t("visit counter +1", () => assertSucceeds(setDoc(doc(anon, "stats/site"), { visits: increment(1) }, { merge: true })));
await t("visit counter +100 denied", () => assertFails(setDoc(doc(anon, "stats/site"), { visits: increment(100) }, { merge: true })));
await t("stats hidden from public", () => assertFails(getDoc(doc(anon, "stats/site"))));

console.log("Hub: bookings");
const booking = (extra = {}) => ({ ref: "PJB7K2M9QX", studio: "digital-studio", studioName: "Digital Studio", service: "Web Development", mode: "remote", date: "2026-11-02", time: "10:00", name: "Kofi Mensah", email: "kofi@example.com", phone: "0531207256", company: "", notes: "Need a site", uid: null, status: "pending", source: "hub", createdAt: serverTimestamp(), ...extra });
await t("guest books", () => assertSucceeds(setDoc(doc(anon, "bookings/PJB7K2M9QX"), booking())));
await t("guest tracks by ref", () => assertSucceeds(getDoc(doc(anon, "bookings/PJB7K2M9QX"))));
await t("guest cannot list bookings", () => assertFails(getDocs(collection(anon, "bookings"))));
await t("cannot pre-confirm booking", () => assertFails(setDoc(doc(anon, "bookings/PJBAAAAAAA"), booking({ ref: "PJBAAAAAAA", status: "confirmed" }))));
await t("ref must match id", () => assertFails(setDoc(doc(anon, "bookings/PJBBBBBBBB"), booking({ ref: "OTHER12345" }))));
await t("cannot book as someone else's uid", () => assertFails(setDoc(doc(bob, "bookings/PJBCCCCCCC"), booking({ ref: "PJBCCCCCCC", uid: "alice" }))));
await t("alice books with account", () => assertSucceeds(setDoc(doc(alice, "bookings/PJBDDDDDDD"), booking({ ref: "PJBDDDDDDD", uid: "alice" }))));
await t("alice lists own bookings", () => assertSucceeds(getDocs(query(collection(alice, "bookings"), where("uid", "==", "alice")))));
await t("bob cannot list alice's", () => assertFails(getDocs(query(collection(bob, "bookings"), where("uid", "==", "alice")))));
const kofi = env.authenticatedContext("kofi", { email: "kofi@example.com", email_verified: true }).firestore();
await t("verified email sees guest bookings", () => assertSucceeds(getDocs(query(collection(kofi, "bookings"), where("email", "==", "kofi@example.com")))));
await t("alice cancels own booking", () => assertSucceeds(updateDoc(doc(alice, "bookings/PJBDDDDDDD"), { status: "cancelled", updatedAt: serverTimestamp() })));
await t("client cannot confirm", () => assertFails(updateDoc(doc(kofi, "bookings/PJB7K2M9QX"), { status: "confirmed" })));
await t("bob cannot cancel others", () => assertFails(updateDoc(doc(bob, "bookings/PJB7K2M9QX"), { status: "cancelled" })));
await t("admin confirms", () => assertSucceeds(updateDoc(doc(owner, "bookings/PJB7K2M9QX"), { status: "confirmed", adminNote: "See you" })));

console.log("Hub: orders");
const order = (extra = {}) => ({ ref: "PJO4R8T2LV", productId: "custom-mugs", product: "Custom Mugs", category: "Drinkware", quantity: 50, method: "Sublimation", colors: "2", artworkUrl: "", deadline: "2026-11-20", budget: "", name: "Ama Owusu", email: "ama@example.com", phone: "", company: "Ama Ltd", notes: "", uid: "alice", status: "requested", source: "hub", createdAt: serverTimestamp(), ...extra });
await t("client requests quote", () => assertSucceeds(setDoc(doc(alice, "orders/PJO4R8T2LV"), order())));
await t("quantity must be int", () => assertFails(setDoc(doc(alice, "orders/PJO4R8T2LX"), order({ ref: "PJO4R8T2LX", quantity: "50" }))));
await t("client cannot set quote amount", () => assertFails(updateDoc(doc(alice, "orders/PJO4R8T2LV"), { quoteAmount: 1 })));
await t("client cannot approve before quote", () => assertFails(updateDoc(doc(alice, "orders/PJO4R8T2LV"), { status: "approved" })));
await t("admin quotes", () => assertSucceeds(updateDoc(doc(owner, "orders/PJO4R8T2LV"), { status: "quoted", quoteAmount: 1500 })));
await t("client approves quote", () => assertSucceeds(updateDoc(doc(alice, "orders/PJO4R8T2LV"), { status: "approved", updatedAt: serverTimestamp() })));
await t("client cannot mark delivered", () => assertFails(updateDoc(doc(alice, "orders/PJO4R8T2LV"), { status: "delivered" })));
const digital = o => order({ ref: "PJOD8G2T4L", productId: "digital-project", product: "Website project", category: "Digital project", quantity: 1, projectType: "Website", timeline: "1–3 months", links: "https://example.com", fileCount: 1, uid: "alice", ...o });
const file = o => ({ data: "data:text/plain;base64,aGk=", mime: "text/plain", name: "brief.txt", size: 2, createdAt: serverTimestamp(), ...o });
await t("client requests a digital project", () => assertSucceeds(setDoc(doc(alice, "orders/PJOD8G2T4L"), digital())));
await t("digital request keeps to 5 files", () => assertFails(setDoc(doc(alice, "orders/PJOD8G2T4M"), digital({ ref: "PJOD8G2T4M", fileCount: 9 }))));
await t("client attaches a file", () => assertSucceeds(setDoc(doc(alice, "orders/PJOD8G2T4L/files/f1"), file())));
await t("no sixth attachment", () => assertFails(setDoc(doc(alice, "orders/PJOD8G2T4L/files/f6"), file())));
await t("bob cannot attach to alice's request", () => assertFails(setDoc(doc(bob, "orders/PJOD8G2T4L/files/f2"), file())));
await t("bob cannot read alice's attachment", () => assertFails(getDoc(doc(bob, "orders/PJOD8G2T4L/files/f1"))));
await t("visitor cannot read the attachment", () => assertFails(getDoc(doc(anon, "orders/PJOD8G2T4L/files/f1"))));
await t("alice reads her attachment", () => assertSucceeds(getDoc(doc(alice, "orders/PJOD8G2T4L/files/f1"))));
await t("owner reads the attachment", () => assertSucceeds(getDoc(doc(owner, "orders/PJOD8G2T4L/files/f1"))));

console.log("Hub: portal");
await t("alice creates profile", () => assertSucceeds(setDoc(doc(alice, "users/alice"), { name: "Alice", email: "a@x.com", phone: "", company: "", createdAt: serverTimestamp() })));
await t("cannot set role", () => assertFails(setDoc(doc(alice, "users/alice"), { name: "Alice", role: "admin" })));
await t("interest: from the list only", async () => { await assertSucceeds(setDoc(doc(alice, "users/alice"), { name: "Alice", interest: "website" }, { merge: true })); await assertFails(setDoc(doc(alice, "users/alice"), { name: "Alice", interest: "hello" }, { merge: true })); });
await t("bob cannot read alice profile", () => assertFails(getDoc(doc(bob, "users/alice"))));
await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), "clientProjects/p1"), { uid: "alice", title: "School site", progress: 40 }); });
await t("alice reads her project", () => assertSucceeds(getDoc(doc(alice, "clientProjects/p1"))));
await t("bob cannot read alice project", () => assertFails(getDoc(doc(bob, "clientProjects/p1"))));
const approve = (o = {}) => ({ "approvals.home-page": { decision: "approved", note: "" }, approvalKey: "home-page", updatedAt: serverTimestamp(), ...o });
await t("alice approves a milestone", () => assertSucceeds(updateDoc(doc(alice, "clientProjects/p1"), approve())));
await t("alice asks for changes instead", () => assertSucceeds(updateDoc(doc(alice, "clientProjects/p1"), approve({ "approvals.home-page": { decision: "changes", note: "Bigger logo" } }))));
await t("bob cannot approve alice's milestone", () => assertFails(updateDoc(doc(bob, "clientProjects/p1"), approve())));
await t("approval cannot also change progress", () => assertFails(updateDoc(doc(alice, "clientProjects/p1"), approve({ progress: 100 }))));
await t("approval cannot touch a second milestone", () => assertFails(updateDoc(doc(alice, "clientProjects/p1"), approve({ "approvals.other": { decision: "approved", note: "" } }))));
await t("approval needs a known answer", () => assertFails(updateDoc(doc(alice, "clientProjects/p1"), approve({ "approvals.home-page": { decision: "paid", note: "" } }))));
await t("alice cannot edit project", () => assertFails(updateDoc(doc(alice, "clientProjects/p1"), { progress: 100 })));
await t("alice opens thread", () => assertSucceeds(setDoc(doc(alice, "threads/alice"), { uid: "alice", name: "Alice", email: "a@x.com", lastMessage: "Hi", lastAt: serverTimestamp(), lastFrom: "client", unreadAdmin: 1, unreadClient: 0 })));
await t("alice sends message", () => assertSucceeds(setDoc(doc(alice, "threads/alice/messages/m1"), { from: "client", text: "Hello", name: "Alice", createdAt: serverTimestamp() })));
await t("alice cannot fake admin message", () => assertFails(setDoc(doc(alice, "threads/alice/messages/m2"), { from: "admin", text: "Paid", createdAt: serverTimestamp() })));
await t("bob cannot read alice thread", () => assertFails(getDocs(collection(bob, "threads/alice/messages"))));
await t("admin replies", () => assertSucceeds(setDoc(doc(owner, "threads/alice/messages/m3"), { from: "admin", text: "Hi Alice", createdAt: serverTimestamp() })));
await t("AI reply is allowed in the client's own thread before handoff", () => assertSucceeds(setDoc(doc(alice, "threads/alice/messages/ai1"), { from: "ai", text: "Hello", name: "ProfJero AI", clientId: "profjero-ai", createdAt: serverTimestamp(), reactions: {} }))); 
await t("AI reply is blocked after human handoff is requested", async () => { await updateDoc(doc(alice, "threads/alice"), { handoffRequested: true, handoffRequestedAt: serverTimestamp(), handoffStatus: "requested", label: "pending" }); await assertFails(setDoc(doc(alice, "threads/alice/messages/ai2"), { from: "ai", text: "This should not send", name: "ProfJero AI", clientId: "profjero-ai", createdAt: serverTimestamp(), reactions: {} })); });
await t("anyone reads products", () => assertSucceeds(getDocs(collection(anon, "products"))));
await t("visitor cannot add product", () => assertFails(setDoc(doc(alice, "products/x"), { name: "x" })));

console.log("Hub: client testimonials");
const review = (extra = {}) => ({ uid: "kofi", email: "kofi@example.com", name: "Kofi Mensah", role: "Head, Bright Future School", text: "ProfJero built our school system on time and trained our staff well.", rating: 5, studio: "digital-studio", photo: "", status: "pending", createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
const unverified = env.authenticatedContext("ama", { email: "ama@example.com", email_verified: false }).firestore();
await t("verified client submits testimonial", () => assertSucceeds(setDoc(doc(kofi, "reviews/kofi"), review())));
await t("unverified client cannot submit", () => assertFails(setDoc(doc(unverified, "reviews/ama"), review({ uid: "ama", email: "ama@example.com" }))));
await t("anonymous cannot submit", () => assertFails(setDoc(doc(anon, "reviews/anon"), review({ uid: "anon" }))));
await t("cannot self-approve", () => assertFails(setDoc(doc(kofi, "reviews/kofi"), review({ status: "approved" }))));
await t("cannot write for someone else", () => assertFails(setDoc(doc(kofi, "reviews/alice"), review({ uid: "alice" }))));
await t("rating must be 1-5", () => assertFails(setDoc(doc(kofi, "reviews/kofi"), review({ rating: 9 }))));
await t("text too short rejected", () => assertFails(setDoc(doc(kofi, "reviews/kofi"), review({ text: "Great" }))));
await t("bob cannot read kofi's review", () => assertFails(getDoc(doc(bob, "reviews/kofi"))));
await t("admin approves", () => assertSucceeds(updateDoc(doc(owner, "reviews/kofi"), { status: "approved" })));
await t("client edit goes back to pending", () => assertSucceeds(updateDoc(doc(kofi, "reviews/kofi"), { text: "Updated: fantastic work on our school system and staff training.", status: "pending", updatedAt: serverTimestamp() })));
await t("client cannot publish testimonial directly", () => assertFails(setDoc(doc(kofi, "testimonials/review-kofi"), { name: "Kofi", text: "x", visible: true })));
await t("admin publishes testimonial", () => assertSucceeds(setDoc(doc(owner, "testimonials/review-kofi"), { name: "Kofi", text: "x", visible: true })));

console.log("Roles & permissions");
await t("owner adds a blog-only admin", () => assertSucceeds(setDoc(doc(owner, "admins/writer@gmail.com"), { role: "custom", perms: { blog: true, media: true }, name: "Writer" })));
const writer = env.authenticatedContext("wr", { email: "writer@gmail.com", email_verified: true }).firestore();
await t("blog admin creates a post", () => assertSucceeds(setDoc(doc(writer, "posts/new-post"), { title: "New", status: "draft" })));
await t("blog admin cannot edit pricing/settings", () => assertFails(setDoc(doc(writer, "settings/site"), { name: "x" }, { merge: true })));
await t("blog admin cannot read contact messages", () => assertFails(getDoc(doc(writer, "messages/m1"))));
await t("blog admin cannot confirm bookings", () => assertFails(updateDoc(doc(writer, "bookings/PJB7K2M9QX"), { status: "confirmed" })));
await t("blog admin cannot create invoices", () => assertFails(setDoc(doc(writer, "invoices/abcdefghijklmnopqrstu"), { status: "draft" })));
await t("blog admin cannot read client accounts", () => assertFails(getDoc(doc(writer, "users/alice"))));
await t("admin may rename self", () => assertSucceeds(updateDoc(doc(writer, "admins/writer@gmail.com"), { name: "Ama Writer" })));
await t("admin cannot grant self permissions", () => assertFails(updateDoc(doc(writer, "admins/writer@gmail.com"), { perms: { blog: true, settings: true } })));
await t("disabled admin loses access", async () => {
  await setDoc(doc(owner, "admins/writer@gmail.com"), { disabled: true }, { merge: true });
  await assertFails(setDoc(doc(writer, "posts/another"), { title: "x", status: "draft" }));
  await setDoc(doc(owner, "admins/writer@gmail.com"), { disabled: false }, { merge: true });
});
await t("legacy 'admin' role keeps full access", () => assertSucceeds(setDoc(doc(editor, "settings/hub"), { heroTitle: "x" }, { merge: true })));

console.log("Invoices");
const INV = "inv_k3J9xQ2mZr8LpT5wYb7N";
const invoice = (extra = {}) => ({ number: "INV-2026-0001", status: "sent", uid: "alice", email: "a@x.com", clientName: "Alice", items: [], total: 1200, ...extra });
await t("owner creates invoice", () => assertSucceeds(setDoc(doc(owner, `invoices/${INV}`), invoice())));
await t("owner creates a draft", () => assertSucceeds(setDoc(doc(owner, "invoices/inv_DRAFTdraftDRAFTdraft1"), invoice({ status: "draft" }))));
await t("anyone with the link views a sent invoice", () => assertSucceeds(getDoc(doc(anon, `invoices/${INV}`))));
await t("drafts are private", () => assertFails(getDoc(doc(anon, "invoices/inv_DRAFTdraftDRAFTdraft1"))));
await t("viewer records a view", () => assertSucceeds(updateDoc(doc(anon, `invoices/${INV}`), { viewedAt: serverTimestamp(), viewCount: 1 })));
await t("viewer cannot mark it paid", () => assertFails(updateDoc(doc(anon, `invoices/${INV}`), { status: "paid" })));
await t("client lists own invoices", () => assertSucceeds(getDocs(query(collection(alice, "invoices"), where("uid", "==", "alice"), where("status", "in", ["sent", "paid", "partial", "overdue"])))));
await t("bob cannot list alice's invoices", () => assertFails(getDocs(query(collection(bob, "invoices"), where("uid", "==", "alice")))));
await t("owner uses invoice counter", () => assertSucceeds(setDoc(doc(owner, "counters/invoices"), { year: 2026, next: 2 })));
await t("visitor cannot touch counter", () => assertFails(setDoc(doc(alice, "counters/invoices"), { next: 1 })));

console.log("Chat: edit, delete, react, presence");
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "threads/alice/messages/old"), { from: "client", text: "Old", createdAt: new Date(Date.now() - 3 * 864e5) });
});
await t("client edits own message within 15 min", () => assertSucceeds(updateDoc(doc(alice, "threads/alice/messages/m1"), { text: "Hello (edited)", editedAt: serverTimestamp() })));
await t("client cannot edit admin's message", () => assertFails(updateDoc(doc(alice, "threads/alice/messages/m3"), { text: "x", editedAt: serverTimestamp() })));
await t("cannot edit after 15 minutes", () => assertFails(updateDoc(doc(alice, "threads/alice/messages/old"), { text: "late", editedAt: serverTimestamp() })));
await t("cannot delete for everyone after 48h", () => assertFails(updateDoc(doc(alice, "threads/alice/messages/old"), { text: "", attachment: null, replyTo: null, deleted: true, deletedAt: serverTimestamp() })));
await t("client deletes own message for everyone", () => assertSucceeds(updateDoc(doc(alice, "threads/alice/messages/m1"), { text: "", attachment: null, replyTo: null, deleted: true, deletedAt: serverTimestamp() })));
await t("client reacts to admin message", () => assertSucceeds(updateDoc(doc(alice, "threads/alice/messages/m3"), { reactions: { client: "👍" } })));
await t("client cannot react as admin", () => assertFails(updateDoc(doc(alice, "threads/alice/messages/m3"), { reactions: { client: "👍", admin: "❤️" } })));
await t("client sends a photo", () => assertSucceeds(setDoc(doc(alice, "threads/alice/messages/m4"), { from: "client", text: "", name: "Alice", createdAt: serverTimestamp(), attachment: { url: "https://res.cloudinary.com/x/image/upload/a.jpg", type: "image", name: "a.jpg" }, replyTo: { id: "m3", text: "Hi Alice", from: "admin" }, reactions: {} })));
await t("empty message rejected", () => assertFails(setDoc(doc(alice, "threads/alice/messages/m5"), { from: "client", text: "", name: "Alice", createdAt: serverTimestamp() })));
await t("client sets typing and read markers", () => assertSucceeds(updateDoc(doc(alice, "threads/alice"), { clientTyping: serverTimestamp(), clientReadAt: serverTimestamp(), clientOnline: true })));
await t("client cannot clear admin unread count", () => assertFails(updateDoc(doc(alice, "threads/alice"), { unreadAdmin: 0 })));
await t("client cannot set admin read marker", () => assertFails(updateDoc(doc(alice, "threads/alice"), { adminReadAt: serverTimestamp() })));
await t("blog-only admin cannot read chats", () => assertFails(getDocs(collection(writer, "threads/alice/messages"))));

console.log("Chat files & quick replies");
await t("client uploads a chat file", () => assertSucceeds(setDoc(doc(alice, "threads/alice/files/f1"), { data: "data:image/jpeg;base64,AAAA", mime: "image/jpeg", name: "a.jpg", size: 3, by: "client", createdAt: serverTimestamp() })));
await t("client sends a message pointing at the file", () => assertSucceeds(setDoc(doc(alice, "threads/alice/messages/m6"), { from: "client", text: "", name: "Alice", createdAt: serverTimestamp(), attachment: { fileId: "f1", type: "image", name: "a.jpg", size: 3, thumb: "data:image/jpeg;base64,AA" }, reactions: {} })));
await t("client cannot upload as admin", () => assertFails(setDoc(doc(alice, "threads/alice/files/f2"), { data: "x", mime: "image/jpeg", by: "admin", createdAt: serverTimestamp() })));
await t("oversized chat file rejected", () => assertFails(setDoc(doc(alice, "threads/alice/files/f3"), { data: "A".repeat(970000), mime: "application/pdf", by: "client", createdAt: serverTimestamp() })));
await t("bob cannot read alice's files", () => assertFails(getDoc(doc(bob, "threads/alice/files/f1"))));
await t("chat admin edits quick replies", () => assertSucceeds(setDoc(doc(owner, "private/chat"), { quickReplies: [{ key: "hi", text: "Hello!" }] })));
await t("blog admin cannot edit quick replies", () => assertFails(setDoc(doc(writer, "private/chat"), { quickReplies: [] })));

console.log("Online payments and internal notes");
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "payments/HUB-INV-2026-0001-ABCDEFGHJK"), { ref: "HUB-INV-2026-0001-ABCDEFGHJK", invoice: "inv_x", uid: "alice", email: "a@x.com", amount: 100, status: "paid", bell: true });
  await setDoc(doc(db, "auditLog/a1"), { invoice: "inv_x", text: "Refund", at: "2026-01-01" });
  await setDoc(doc(db, "bookings/PJBNOTE123"), booking({ ref: "PJBNOTE123", uid: "alice", internalNote: "private" }));
  await setDoc(doc(db, "admins/desk@gmail.com"), { role: "custom", perms: { requests: true }, name: "Desk" });
  await setDoc(doc(db, "admins/money@gmail.com"), { role: "custom", perms: { invoices: true }, name: "Money" });
  for (const c of ["smsLog/x", "jobs/daily", "preview_payments/x", "preview_invoices/x"]) await setDoc(doc(db, c), { a: 1 });
});
const as = (id, email) => env.authenticatedContext(id, { email, email_verified: true }).firestore();
const desk = as("desk", "desk@gmail.com"), cash = as("money", "money@gmail.com"), PAY = "payments/HUB-INV-2026-0001-ABCDEFGHJK";
await t("invoice admin sees payments", () => assertSucceeds(getDocs(query(collection(cash, "payments"), where("bell", "==", true)))));
await t("client cannot read payment records", () => assertFails(getDoc(doc(alice, PAY))));
await t("bookings admin cannot read payment records", () => assertFails(getDoc(doc(desk, PAY))));
await t("nobody can create a payment, not even the owner", () => assertFails(setDoc(doc(owner, "payments/HUB-FAKE"), { status: "paid", bell: true })));
await t("client cannot mark a payment paid", () => assertFails(updateDoc(doc(alice, PAY), { status: "paid" })));
await t("admin cannot change an amount", () => assertFails(updateDoc(doc(cash, PAY), { amount: 5 })));
await t("admin clears the bell", () => assertSucceeds(updateDoc(doc(cash, PAY), { bell: false })));
await t("invoice admin reads the audit log", () => assertSucceeds(getDocs(query(collection(cash, "auditLog"), where("invoice", "==", "inv_x")))));
for (const [who, db] of [["client", alice], ["visitor", anon], ["bookings admin", desk]]) await t(`${who} cannot read the audit log`, () => assertFails(getDoc(doc(db, "auditLog/a1"))));
await t("nobody can write to the audit log, not even the owner", async () => { await assertFails(setDoc(doc(owner, "auditLog/a2"), { text: "x" })); await assertFails(updateDoc(doc(owner, "auditLog/a1"), { text: "x" })); await assertFails(deleteDoc(doc(owner, "auditLog/a1"))); });
await t("admin cannot change refund details on a payment", () => assertFails(updateDoc(doc(cash, PAY), { refunded: {}, bell: false })));
await t("payments cannot be deleted", () => assertFails(deleteDoc(doc(owner, PAY))));
for (const c of ["smsLog/x", "jobs/daily", "preview_payments/x", "preview_invoices/x"]) await t(`${c} is closed to everyone`, async () => { await assertFails(getDoc(doc(owner, c))); await assertFails(setDoc(doc(owner, c), { a: 2 })); });
await t("admin writes an internal note", () => assertSucceeds(setDoc(doc(desk, "staffNotes/bookings_PJBNOTE123"), { note: "Late payer", updatedAt: serverTimestamp(), updatedBy: "desk@gmail.com" })));
await t("admin reads an internal note", () => assertSucceeds(getDoc(doc(desk, "staffNotes/bookings_PJBNOTE123"))));
for (const [who, db] of [["client", alice], ["visitor", anon], ["invoice-only admin", cash]]) await t(`${who} cannot read internal notes`, async () => { await assertFails(getDoc(doc(db, "staffNotes/bookings_PJBNOTE123"))); await assertFails(getDocs(collection(db, "staffNotes"))); await assertFails(getDoc(doc(db, "staffNotes/bookings_NONE"))); });
const flag = (o = {}) => ({ name: "Alice", student: true, followUps: [], updatedAt: serverTimestamp(), updatedBy: "profjero947@gmail.com", ...o });
await t("admin tags a student and notes follow-ups", async () => { await assertSucceeds(setDoc(doc(owner, "clientFlags/alice"), flag())); await assertSucceeds(setDoc(doc(owner, "clientFlags/alice"), flag({ student: false, followUps: [{ at: "x", by: "y" }, { at: "x", by: "y" }] }))); });
await t("no third follow-up, no other fields, no other name", async () => { for (const o of [{ followUps: [1, 2, 3] }, { other: 1 }, { updatedBy: "x@y.com" }, { student: "yes" }]) await assertFails(setDoc(doc(owner, "clientFlags/alice"), flag(o))); });
for (const [who, db] of [["the client", alice], ["visitor", anon], ["requests-only admin", desk]]) await t(`${who} cannot see or change the tag`, async () => { await assertFails(getDoc(doc(db, "clientFlags/alice"))); await assertFails(getDocs(collection(db, "clientFlags"))); await assertFails(setDoc(doc(db, "clientFlags/alice"), flag())); });
await t("client cannot write internal notes", () => assertFails(setDoc(doc(alice, "staffNotes/bookings_PJBNOTE123"), { note: "x" })));
await t("notes only under a booking or order", () => assertFails(setDoc(doc(desk, "staffNotes/other"), { note: "x" })));
await t("admin still updates a booking that has an old note", () => assertSucceeds(updateDoc(doc(desk, "bookings/PJBNOTE123"), { adminNote: "Hello" })));
await t("an old note cannot be changed on the booking", () => assertFails(updateDoc(doc(desk, "bookings/PJBNOTE123"), { internalNote: "new" })));
await t("the move: copy the note and take it off the booking", () => assertSucceeds((() => { const b = writeBatch(desk); b.set(doc(desk, "staffNotes/bookings_PJBNOTE123"), { note: "private", updatedAt: serverTimestamp(), updatedBy: "d" }); b.update(doc(desk, "bookings/PJBNOTE123"), { internalNote: deleteField() }); return b.commit(); })()));
await t("a note cannot be put back on the booking", () => assertFails(updateDoc(doc(desk, "bookings/PJBNOTE123"), { internalNote: "again" })));
await t("notes can be found for the move", () => assertSucceeds(getDocs(query(collection(desk, "bookings"), orderBy("internalNote")))));
await t("admin deletes a note", () => assertSucceeds(deleteDoc(doc(desk, "staffNotes/bookings_PJBNOTE123"))));

console.log("Photos");
const photo = "data:image/jpeg;base64," + "A".repeat(60000);
await t("client saves a profile photo (data URL)", () => assertSucceeds(setDoc(doc(alice, "users/alice"), { name: "Alice", email: "a@x.com", photo }, { merge: true })));
await t("oversized photo rejected", () => assertFails(setDoc(doc(alice, "users/alice"), { name: "Alice", photo: "data:image/jpeg;base64," + "A".repeat(210000) }, { merge: true })));

console.log("Admin portal: audit log, test data, top pages and two-step sign-in");
const log = (by, o = {}) => ({ by, ts: serverTimestamp(), action: "edited", area: "invoices", record: "x", label: "Invoice INV-1", text: "Invoice INV-1 edited", changes: [{ field: "a", from: "1", to: "2" }], ...o });
const OWNER = "profjero947@gmail.com", ownerCode = env.authenticatedContext(F.FINANCE_UID, { email: OWNER, email_verified: true, auth_time: NOW(), firebase: { sign_in_second_factor: "totp" } }).firestore();
const deskCode = env.authenticatedContext("desk", { ...{ email: "desk@gmail.com", email_verified: true }, firebase: { sign_in_second_factor: "totp" } }).firestore();
await t("a change and its log entry are saved together", () => assertSucceeds((() => { const b = writeBatch(owner); b.set(doc(owner, "products/p9"), { name: "Mug" }); b.set(doc(owner, "adminLog/l1"), log(OWNER, { area: "products" })); return b.commit(); })()));
await t("an admin logs under their own name", () => assertSucceeds(setDoc(doc(desk, "adminLog/l2"), log("desk@gmail.com"))));
await t("an admin cannot log as someone else", () => assertFails(setDoc(doc(desk, "adminLog/l3"), log(OWNER))));
await t("an admin cannot choose the time", () => assertFails(setDoc(doc(desk, "adminLog/l3"), log("desk@gmail.com", { ts: new Date(2020, 1, 1) }))));
await t("no unknown fields and no huge entries", async () => { await assertFails(setDoc(doc(desk, "adminLog/l3"), log("desk@gmail.com", { extra: 1 }))); await assertFails(setDoc(doc(desk, "adminLog/l3"), log("desk@gmail.com", { changes: Array(41).fill({}) }))); });
for (const [who, db] of [["client", alice], ["visitor", anon]]) await t(`${who} cannot write or read the log`, async () => { await assertFails(setDoc(doc(db, "adminLog/l4"), log("a@x.com"))); await assertFails(getDoc(doc(db, "adminLog/l1"))); });
await t("only the owner reads the log", async () => { await assertSucceeds(getDocs(query(collection(owner, "adminLog"), orderBy("ts", "desc")))); await assertFails(getDoc(doc(desk, "adminLog/l2"))); });
await t("nobody edits or deletes an entry, not even the owner", async () => { for (const [d, id] of [[owner, "l1"], [desk, "l2"]]) { await assertFails(updateDoc(doc(d, "adminLog/" + id), { text: "x" })); await assertFails(deleteDoc(doc(d, "adminLog/" + id))); } });
await t("test accounts: client managers and settings admins only", async () => { await assertSucceeds(setDoc(doc(owner, "private/testAccounts"), { emails: ["me@x.co"] })); await assertFails(setDoc(doc(desk, "private/testAccounts"), { emails: [] })); await assertFails(getDoc(doc(alice, "private/testAccounts"))); });
await t("the admin's own save code writes the change and its log entry", async () => {
  const fb = audited({ ...fs, db: owner }, () => OWNER), ref = doc(owner, "invoices/inv_AuditLogTest000000001"), last = async () => (await getDocs(query(collection(owner, "adminLog"), orderBy("ts", "desc"), limit(1)))).docs[0].data();
  const inv = { number: "INV-9", kind: "invoice", status: "draft", clientName: "Ama", email: "ama@x.co", total: 100, amountPaid: 0, payments: [], items: [{ description: "Site", qty: 1, rate: 100 }], createdAt: serverTimestamp() };
  await assertSucceeds(fb.setDoc(ref, inv)); assert.equal((await last()).text, "Invoice INV-9 created");
  await assertSucceeds(fb.updateDoc(ref, { status: "sent", sentVia: "email", updatedAt: serverTimestamp() })); assert.equal((await last()).action, "sent");
  await assertSucceeds(fb.runTransaction(owner, async tx => { const v = (await tx.get(ref)).data(); tx.update(ref, { payments: [...v.payments, { id: "p1", amount: 40, method: "momo", date: "2026-12-01" }], amountPaid: 40, status: "partial" }); }));
  const e = await last(); assert.equal(e.text, "Payment of GH₵ 40.00 recorded by hand on Invoice INV-9"); assert.ok(e.changes.some(c => c.field === "status" && c.from === "sent" && c.to === "partial"));
  await assertSucceeds(fb.setDoc(doc(owner, "admins/audit@gmail.com"), { role: "editor" })); await assertSucceeds(fb.updateDoc(doc(owner, "admins/audit@gmail.com"), { role: "support" })); assert.equal((await last()).action, "role");
  await assertSucceeds(fb.deleteDoc(doc(owner, "admins/audit@gmail.com"))); assert.equal((await last()).action, "deleted");
  await assertSucceeds(fb.logAction("exported", "export", "Exported the client list (3)")); assert.equal((await last()).area, "export");
  await assertSucceeds(fb.setDoc(doc(owner, "private/vault"), { a: 1 })); assert.equal((await last()).area, "export", "secrets are never logged");
  const n = (await getDocs(collection(owner, "adminLog"))).size; await fb.updateDoc(ref, { updatedAt: serverTimestamp() }); assert.equal((await getDocs(collection(owner, "adminLog"))).size, n, "a save that changes nothing adds nothing");
});
const month = new Date().toISOString().slice(0, 7), page = (path, o = {}) => ({ visits: increment(1), month, site: "hub", path, ...o });
await t("a page visit is counted", async () => { const r = doc(anon, `stats_pages/${month}_hub_~blog~my-post`); await assertSucceeds(setDoc(r, page("/blog/my-post"), { merge: true })); await assertSucceeds(setDoc(r, page("/blog/my-post"), { merge: true })); await assertSucceeds(setDoc(doc(anon, `stats_pages/${month}_hub_~`), page("/"), { merge: true })); });
await t("page counters cannot be faked", async () => { const r = `stats_pages/${month}_hub_~a`; await assertFails(setDoc(doc(anon, r), page("/a", { visits: 500 }))); await assertFails(setDoc(doc(anon, r), page("/b"))); await assertFails(setDoc(doc(anon, r), page("/a", { site: "x" }))); await assertFails(setDoc(doc(anon, r), page("/a", { note: "x" }))); await assertFails(setDoc(doc(anon, `stats_pages/${month}_hub_~blog~my-post`), { visits: 900 }, { merge: true })); await assertFails(getDoc(doc(anon, `stats_pages/${month}_hub_~`))); });
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), "signinAlerts/s1"), { email: OWNER, count: 3, bell: true }); await setDoc(doc(c.firestore(), "adminSecurity/owner"), { codes: ["x"] }); await setDoc(doc(c.firestore(), "signinLimits/a"), { n: 1 }); });
await t("sign-in alerts: the owner reads and clears them, nothing else", async () => { await assertSucceeds(getDocs(query(collection(owner, "signinAlerts"), where("bell", "==", true)))); await assertSucceeds(updateDoc(doc(owner, "signinAlerts/s1"), { bell: false })); await assertFails(updateDoc(doc(owner, "signinAlerts/s1"), { count: 0 })); await assertFails(getDoc(doc(desk, "signinAlerts/s1"))); });
for (const c of ["adminSecurity/owner", "signinLimits/a", "pushAdmins/owner", "hqData/snapshot", "pushLog/a", "pushClients/alice", "pushDevices/a"]) await t(`${c} is closed to everyone`, async () => { await assertFails(getDoc(doc(ownerCode, c))); await assertFails(setDoc(doc(ownerCode, c), { a: 1 })); });
const sec = o => ({ requireMfa: false, idleMinutes: 30, updatedAt: serverTimestamp(), updatedBy: OWNER, ...o });
await t("sign-in security: owner only, with sensible values", async () => { await assertSucceeds(setDoc(doc(owner, "private/security"), sec())); await assertFails(setDoc(doc(desk, "private/security"), sec())); await assertFails(setDoc(doc(owner, "private/security"), sec({ idleMinutes: 1 }))); await assertFails(deleteDoc(doc(owner, "private/security"))); });
await t("two-step can't be required by someone who hasn't used a code (no lock-out)", () => assertFails(setDoc(doc(owner, "private/security"), sec({ requireMfa: true }))));
await t("the owner requires it after using a code", () => assertSucceeds(setDoc(doc(ownerCode, "private/security"), sec({ requireMfa: true }))));
await t("then a sign-in without a code has no admin access", async () => { for (const d of [owner, desk]) { await assertFails(getDocs(collection(d, "bookings"))); await assertFails(setDoc(doc(d, "adminLog/l9"), log(d === owner ? OWNER : "desk@gmail.com"))); } await assertFails(setDoc(doc(owner, "settings/site"), { name: "x" }, { merge: true })); await assertFails(setDoc(doc(owner, "private/security"), sec())); await assertFails(getDocs(collection(owner, "invoices"))); });
await t("but can still see that it is required, and their own admin record", async () => { await assertSucceeds(getDoc(doc(owner, "private/security"))); await assertSucceeds(getDoc(doc(desk, "private/security"))); await assertSucceeds(getDoc(doc(desk, "admins/desk@gmail.com"))); await assertFails(getDoc(doc(alice, "private/security"))); });
await t("and with a code everything works", async () => { await assertSucceeds(getDocs(collection(ownerCode, "invoices"))); await assertSucceeds(getDocs(collection(deskCode, "bookings"))); await assertSucceeds(setDoc(doc(deskCode, "adminLog/l9"), log("desk@gmail.com"))); });
await t("visitors and clients are unaffected", async () => { await assertSucceeds(getDoc(doc(anon, "settings/site"))); await assertSucceeds(getDoc(doc(alice, "users/alice"))); });
await t("it can be turned off again by someone with a code", () => assertSucceeds(setDoc(doc(ownerCode, "private/security"), sec())));

await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "private/security"), { requireMfa: false, idleMinutes: 30 }));

console.log("Team & access: each person opens only their sections");
{
  const E = "@team.example", person = id => env.authenticatedContext(id, { email: id + E, email_verified: true, auth_time: NOW() }).firestore(), all = p => Object.fromEntries(p.map(k => [k, true]));
  const TEAM = {
    helper: { role: "custom", perms: all(["leads", "visits", "blog", "coteachers"]) }, coteacher: { role: "custom", perms: { coteachers: true } }, viewer: { role: "custom", perms: { visits: true } }, nothing: { role: "custom", perms: {} },
    old: { role: "custom", perms: { clients: true } }, split: { role: "custom", perms: { clients: true, projects: false } }, builder: { role: "custom", perms: { projects: true } }, books: { role: "custom", perms: { invoices: true } }, bookings: { role: "custom", perms: { requests: true } },
    talk: { role: "custom", perms: { chat: true } }, inbox: { role: "custom", perms: { messages: true } }, site: { role: "custom", perms: { portfolio: true } }, sets: { role: "custom", perms: { settings: true } }, full: { role: "full" }, paused: { role: "full", disabled: true } };
  await env.withSecurityRulesDisabled(async c => { const d = c.firestore(), put = (p, v) => setDoc(doc(d, p), v);
    for (const [id, r] of Object.entries(TEAM)) await put(`admins/${id}${E}`, { name: id, ...r });
    for (const [p, v] of Object.entries({ "users/zed": { name: "Zed", email: "zed@example.com" }, "clientProjects/zp": { uid: "zed", title: "x" }, "invoices/zzzzzzzzzzzzzzzzzzzzz": { uid: "zed", status: "draft" }, "bookings/ZB": { uid: "zed" }, "orders/ZO": { uid: "zed" }, "threads/zed": { uid: "zed" }, "messages/zm": { name: "Z" }, "subscribers/zs": { email: "z@example.com" },
      "stats_daily/2027-01-01": { visits: 1 }, "stats_pages/2027-01_hub_~": { visits: 1 }, "clientFlags/zed": { name: "Zed", student: false, followUps: [] }, "leads/zed": { name: "Zed", email: "zed@example.com" }, "clientFlags/far": { name: "Far", student: true, followUps: [] }, "media/zz": { url: "x" }, "private/integrations": { enc: 1 }, "private/vault": { k: 1 }, "private/chat": { a: 1 }, "private/alerts": { a: 1 }, "private/testAccounts": { emails: [] },
      [`hqAccess/books${E}`]: { businesses: ["hub"] }, "hqLog/a": { a: 1 }, "hqData/snapshot": { a: 1 }, "payments/PZ": { invoice: "z" }, "auditLog/z": { a: 1 }, "staffNotes/bookings_ZB": { note: "x" } })) await put(p, v); });
  const READS = {   // who may read what. Everyone not named is refused.
    "users/zed": ["old", "split", "builder", "books", "full"], "clientProjects/zp": ["old", "builder", "full"], "invoices/zzzzzzzzzzzzzzzzzzzzz": ["books", "full"], "threads/zed": ["talk", "full"], "messages/zm": ["inbox", "full"],
    "stats_daily/2027-01-01": ["helper", "viewer", "full"], "stats_pages/2027-01_hub_~": ["helper", "viewer", "full"], "stats/site": ["helper", "viewer", "full"], "leads/zed": ["helper", "old", "split", "full"], "clientFlags/zed": ["helper", "old", "split", "full"], "clientFlags/far": ["old", "split", "full"], "media/zz": ["helper", "old", "builder", "site", "sets", "full"],
    "private/integrations": ["helper", "old", "builder", "site", "sets", "full"], "private/vault": ["helper", "old", "builder", "site", "sets", "full"], "private/chat": ["talk", "sets", "full"], "private/testAccounts": ["old", "split", "books", "bookings", "sets", "full"], "private/alerts": Object.keys(TEAM).filter(k => k !== "paused"),
    "payments/PZ": ["books", "full"], [`hqAccess/books${E}`]: [], "hqLog/a": [], "hqData/snapshot": [], [`admins/full${E}`]: ["full"], [`finance/${F.FINANCE_UID}`]: [], [`finance/${F.FINANCE_UID}/entries/a`]: [] };
  for (const id of Object.keys(TEAM)) await t(`${id}: reads only what goes with ${TEAM[id].role === "full" ? "a full admin" : Object.keys(TEAM[id].perms).join(", ") || "nothing"}${id === "paused" ? " (paused: nothing at all)" : ""}`, async () => {
    const db = person(id); for (const [p, who] of Object.entries(READS)) await (who.includes(id) ? assertSucceeds : assertFails)(getDoc(doc(db, p))).catch(e => { throw new Error(`${p}: ${e.message}`); });
    for (const c of ["admins", "hqAccess", "hqLog", "finance"]) await assertFails(getDocs(collection(db, c)));
    for (const [c, p] of [["bookings", "ZB"], ["orders", "ZB"], ["users", "users/zed"], ["clientProjects", "clientProjects/zp"], ["invoices", "invoices/zzzzzzzzzzzzzzzzzzzzz"], ["leads", "leads/zed"], ["clientFlags", "clientFlags/far"], ["stats_daily", "stats_daily/2027-01-01"]]) await ((p === "ZB" ? ["bookings", "full"] : READS[p]).includes(id) ? assertSucceeds : assertFails)(getDocs(collection(db, c))).catch(e => { throw new Error(`list ${c}: ${e.message}`); });
  });
  for (const id of Object.keys(TEAM)) await t(`${id}: can't change roles, their own or anyone's, or touch HQ and Finance`, async () => {
    const db = person(id), mine = `admins/${id}${E}`;
    for (const [p, v] of [[mine, { role: "admin" }], [mine, { perms: { settings: true, invoices: true } }], [mine, { disabled: false, role: "owner" }], ["admins/friend@example.com", { role: "full" }], [`hqAccess/${id}${E}`, { businesses: ["hub"] }], [`hqAccess/books${E}`, { personal: true }], ["hqData/snapshot", { a: 2 }], ["hqLog/a", { a: 2 }], [`finance/${F.FINANCE_UID}`, { a: 1 }], ["leads/zed", { name: "x" }]]) await assertFails(setDoc(doc(db, p), v, { merge: true })).catch(e => { throw new Error(`${p}: ${e.message}`); });
    await assertFails(deleteDoc(doc(db, `admins/viewer${E}`))); await assertFails(deleteDoc(doc(db, `hqAccess/books${E}`)));
    if (id !== "full" && id !== "sets") await assertFails(setDoc(doc(db, "private/security"), { requireMfa: false, idleMinutes: 30, updatedAt: serverTimestamp(), updatedBy: id + E }));
  });
  const flag = (id, o) => ({ name: "Zed", student: false, followUps: [{ at: "x", by: id + E }], updatedAt: serverTimestamp(), updatedBy: id + E, ...o });
  await t("Leads: ticks a follow-up for a lead, but can't tag a student or touch anyone else", async () => { const h = person("helper");
    await assertSucceeds(setDoc(doc(h, "clientFlags/zed"), flag("helper"))); await assertFails(setDoc(doc(h, "clientFlags/zed"), flag("helper", { student: true }))); await assertFails(setDoc(doc(h, "clientFlags/far"), flag("helper", { student: true }))); await assertFails(deleteDoc(doc(h, "clientFlags/zed"))); await assertFails(deleteDoc(doc(h, "leads/zed")));
    await env.withSecurityRulesDisabled(c => deleteDoc(doc(c.firestore(), "clientFlags/zed"))); await assertSucceeds(getDoc(doc(h, "clientFlags/zed"))); await assertFails(setDoc(doc(h, "clientFlags/zed"), flag("helper", { student: true }))); await assertSucceeds(setDoc(doc(h, "clientFlags/zed"), flag("helper"))); });
  await t("client projects: only that section saves them", async () => { await assertSucceeds(updateDoc(doc(person("builder"), "clientProjects/zp"), { title: "y" })); await assertSucceeds(updateDoc(doc(person("old"), "clientProjects/zp"), { title: "z" })); for (const id of ["split", "helper", "books", "bookings"]) await assertFails(updateDoc(doc(person(id), "clientProjects/zp"), { title: "n" })); });
  await t("uploads: only sections with files", async () => { await assertSucceeds(setDoc(doc(person("helper"), "media/n1"), { url: "x" })); for (const id of ["viewer", "coteacher", "inbox", "bookings"]) await assertFails(setDoc(doc(person(id), "media/n2"), { url: "x" })); });
  const at = (uid, o) => env.authenticatedContext(uid, { email: OWNER, email_verified: true, auth_time: NOW(), ...o }).firestore(), role = d => setDoc(doc(d, `admins/viewer${E}`), { perms: { visits: true } }, { merge: true });
  await t("the owner changes roles only soon after entering their password", async () => { await assertSucceeds(role(at(F.FINANCE_UID))); await assertFails(role(at(F.FINANCE_UID, { auth_time: NOW() - 31 * 60 }))); await assertFails(deleteDoc(doc(at(F.FINANCE_UID, { auth_time: NOW() - 7200 }), `admins/viewer${E}`))); await assertSucceeds(getDocs(collection(at(F.FINANCE_UID, { auth_time: NOW() - 7200 }), "admins"))); await assertSucceeds(getDocs(collection(owner, "hqAccess"))); });
  await t("a sign-in lasts 30 days at most, for the owner and for staff", async () => {
    const days = n => NOW() - n * 86400, read = d => getDoc(doc(d, `finance/${F.FINANCE_UID}`)), helper = n => env.authenticatedContext("viewer", { email: `viewer${E}`, email_verified: true, auth_time: days(n) }).firestore();
    await assertSucceeds(read(at(F.FINANCE_UID, { auth_time: days(29) }))); await assertFails(read(at(F.FINANCE_UID, { auth_time: days(31) }))); await assertFails(getDocs(collection(at(F.FINANCE_UID, { auth_time: days(31) }), "bookings")));
    await assertFails(getDocs(collection(helper(31), "bookings")));
  });
  await t("trusted devices can't be opened by any browser, the owner's included", async () => { for (const d of [at(F.FINANCE_UID), person("full"), person("viewer")]) { const r = doc(d, `trustedDevices/${F.FINANCE_UID}`); await assertFails(getDoc(r)); await assertFails(setDoc(r, { list: [] })); } });
  await t("the owner can always set their own display name", async () => { const d = at(F.FINANCE_UID, { auth_time: NOW() - 7200 }), mine = doc(d, `admins/${OWNER}`); await assertSucceeds(setDoc(mine, { name: "Benjamin", updatedAt: serverTimestamp() }, { merge: true })); await assertSucceeds(setDoc(mine, { name: "Ben", updatedAt: serverTimestamp() }, { merge: true })); });
  await t("the owner's email on another account is nobody", async () => { const d = at("someone-else"); await assertFails(role(d)); for (const p of ["users/zed", "admins/full" + E, "hqAccess/books" + E, "clientFlags/zed", "private/chat"]) await assertFails(getDoc(doc(d, p))); await assertFails(setDoc(doc(d, "settings/site"), { name: "x" }, { merge: true })); });
}

console.log("Finance (the owner's private money)");
{
  const U = F.FINANCE_UID, as = (uid, email, more = {}) => env.authenticatedContext(uid, { email, email_verified: true, ...more }).firestore(), me = as(U, OWNER);
  await env.withSecurityRulesDisabled(async c => { const d = c.firestore(); await setDoc(doc(d, "admins/second@example.com"), { role: "full" }); await setDoc(doc(d, "admins/books@example.com"), { role: "accounts", perms: { invoices: true, clients: true, settings: true } });
    await setDoc(doc(d, `finance/${U}`), { bal: { business: 0 } }); await setDoc(doc(d, `finance/${U}/entries/inv_auto`), { book: "business", type: "income", source: "invoice", amt: 500, date: "2027-01-01", sort: "2027-01-01T00", studio: "digital", note: "", auto: true, deleted: false, createdAt: new Date(), updatedAt: new Date() });
    for (const x of ["years/2027", "history/h1", "receipts/r1", "links/l1", "items/i1"]) await setDoc(doc(d, `finance/${U}/${x}`), { a: 1 }); });
  const others = { "a second full admin": as("second", "second@example.com"), "an accounts admin": as("books", "books@example.com"), "a client": alice, "a visitor": anon, "the owner's email on another account": as("other-uid", OWNER), "the owner's ID without a verified email": env.authenticatedContext(U, { email: OWNER, email_verified: false }).firestore(), "the owner's ID with another email": as(U, "second@example.com") };
  for (const [who, d] of Object.entries(others)) await t(`${who} can't read or write anything in Finance`, async () => {
    for (const x of ["", "/entries/inv_auto", "/years/2027", "/history/h1", "/receipts/r1", "/links/l1", "/items/i1", "/items/new", "/refs/PJP-2701-001"]) { const r = doc(d, `finance/${U}${x}`); await assertFails(getDoc(r)); await assertFails(setDoc(r, { a: 2 })); await assertFails(updateDoc(r, { a: 2 })); await assertFails(deleteDoc(r)); }
    for (const x of ["entries", "years", "history", "receipts", "links", "items", "refs"]) await assertFails(getDocs(collection(d, `finance/${U}/${x}`)));
    await assertFails(getDocs(fs.collectionGroup(d, "entries"))); await assertFails(getDocs(fs.collectionGroup(d, "items"))); await assertFails(getDocs(collection(d, "finance"))); await assertFails(setDoc(doc(d, "finance/second"), { a: 1 }));
  });
  await t("the owner can't write what the server keeps, or open the preview's books", async () => { await assertFails(setDoc(doc(me, `finance/${U}/links/l1`), { a: 2 })); await assertFails(getDoc(doc(me, `finance/${U}/links/l1`))); await assertFails(updateDoc(doc(me, `finance/${U}/entries/inv_auto`), { amt: 1, rev: 1, updatedAt: serverTimestamp() })); await assertFails(getDoc(doc(me, `preview_finance/${U}`))); });
  // The admin's own saving code, against the real rules.
  let failed = null, used = {}; const today = "2027-03-10", st = financeStore({ ...fs, db: me, auth: {} }, { email: () => OWNER, refs: () => used, onError: e => { failed = e; } }), realNow = Date.now;
  const done = async () => { await fs.waitForPendingWrites(me); await new Promise(r => setTimeout(r, 30)); const e = failed; failed = null; if (e) throw e; };
  const list = async () => (await getDocs(collection(me, `finance/${U}/entries`))).docs.map(d => ({ id: d.id, ...d.data() })), one = async id => (await list()).find(e => e.id === id);
  const exact = async () => { const want = F.delta((await list()).filter(e => !e.auto).map(after => ({ after }))), got = {}, walk = (o, at) => { for (const [k, v] of Object.entries(o || {})) typeof v === "number" ? v && k !== "a" && (got[`${at}.${k}`] = v) : v && typeof v === "object" && walk(v, `${at}.${k}`); }; const root = (await getDoc(doc(me, `finance/${U}`))).data(), yr = (await getDoc(doc(me, `finance/${U}/years/2027`))).data(); for (const k of ["bal", "debt", "pre", "plat", "tithe"]) walk(root[k], k); if (root.inv) got.inv = root.inv; walk(yr.m, "y.2027.m"); walk(yr.s, "y.2027.s"); assert.deepEqual(got, want); };
  Date.now = () => Date.parse(`${today}T12:00:00Z`);
  try {
    let pay, food;
    await t("add income, an expense, opening amounts, and pay myself", async () => {
      for (const [id, pot, amt] of [["opening_business", null, 100000], ["opening_tithe", "tithe", 0]]) st.save([{ id, before: null, after: { book: pot ? "personal" : "business", type: "opening", ...(pot ? { pot } : {}), amt, date: F.START } }]);
      st.add({ book: "business", type: "income", source: "cash", studio: "digital", amt: 250000, date: today }); st.add({ book: "business", type: "expense", cat: "sms", studio: "digital", amt: 30000, date: today, note: "Top up" });
      pay = st.payMyself({ amt: 150055, date: today, pct: F.DEFAULT_PCT }); food = st.add({ book: "personal", type: "expense", cat: "food", pot: "living", kind: "need", amt: 2500, date: today }); st.addPersonalIncome({ amt: 333, date: today, source: "gift", pct: F.DEFAULT_PCT });
      await done(); assert.equal((await getDoc(doc(me, `finance/${U}`))).data().bal.business, 100000 + 250000 - 30000 - 150055); await exact();
    });
    await t("edit, delete and put back: balances stay exact and the history is kept", async () => {
      st.change([await one(food)], e => ({ ...e, amt: 9999, date: "2027-02-28", kind: "want" })); await done(); await exact();
      st.change([await one(food)], e => ({ ...e, deleted: true })); await done(); await exact(); st.change([await one(food)], e => ({ ...e, deleted: false })); await done(); await exact();
      const both = [await one(pay), await one((await one(pay)).pair)]; st.change(both, e => ({ ...e, amt: 777, ...(e.split ? { split: F.split(777, e.pct) } : {}) })); await done(); await exact(); assert.equal((await one(pay)).split.savings, 777 - 77 - 349 - 155);
      st.change([await one(pay)], e => ({ ...e, moved: { ...e.moved, tithe: true } }), { action: "moved" }); await done(); await exact();
      const h = (await getDocs(collection(me, `finance/${U}/history`))).docs.map(d => d.data()).filter(x => x.by); assert.equal(h.length, 6); const x = h.find(y => y.entry === food && y.action === "edited"); assert.equal(x.before.amt, 2500); assert.equal(x.after.amt, 9999); assert.equal(x.by, OWNER); assert.ok(x.at);
    });
    await t("a change based on an old copy is refused as a whole", async () => { const old = await one(food); st.change([old], e => ({ ...e, amt: 1 })); await done(); st.change([old], e => ({ ...e, amt: 5000 })); await assert.rejects(done, /permission/i); await exact(); assert.equal((await one(food)).amt, 1); });
    await t("a notebook file: 300 rows at once, never twice, and undone as a whole", async () => {
      const rootOf = async () => (await getDoc(doc(me, `finance/${U}`))).data(), before = await rootOf(), n0 = (await list()).length;
      const rows = Array.from({ length: 300 }, (_, i) => ({ n: i + 2, entry: i % 3 ? { book: "personal", type: "expense", cat: "food", pot: i % 2 ? "living" : "savings", kind: "need", amt: 101 + i, date: F.addDays("2027-01-01", i % 60), note: "" } : { book: "business", type: "expense", cat: "sms", studio: "other", amt: 77 + i, date: F.addDays("2027-01-01", i % 60), note: "x" } }));
      const go = async (r, prior) => { const x = await st.importRows({ hash: "abc123", file: "notebook.csv", list: r, prior }); x.done.catch(() => { }); await done(); };
      await go(rows.slice(0, 299)); await exact(); assert.equal((await list()).length, n0 + 299); await go(rows.slice(299), (await rootOf()).imports.abc123); await exact(); let now = await rootOf(); assert.equal(now.imports.abc123.rows.length, 300);
      await assert.rejects(go(rows), /permission/i); await assert.rejects(go(rows, now.imports.abc123), /already imported/); await exact(); assert.deepEqual((await rootOf()).bal, now.bal);   // another device that doesn't know about it, and this one
      st.change([await one("im-abc123-3")], e => ({ ...e, amt: 5000, date: "2027-03-01" })); await done(); await exact();
      const u = await st.undoImport("abc123", now.imports.abc123); u.done.catch(() => { }); await done(); await exact(); assert.equal(u.n, 300); now = await rootOf(); assert.deepEqual(now.bal, before.bal); assert.equal(now.imports.abc123.undone, true);
      await go(rows.slice(0, 2), now.imports.abc123); await exact(); now = await rootOf(); assert.equal(now.imports.abc123.rows.length, 2); const v = await st.undoImport("abc123", now.imports.abc123); v.done.catch(() => { }); await done(); await exact(); assert.deepEqual((await rootOf()).bal, before.bal);
      const h = (await getDocs(collection(me, `finance/${U}/history`))).docs.map(d => d.data()).filter(x => ["imported", "undone"].includes(x.action)); assert.equal(h.length, 5); assert.ok(h.every(x => x.before === null && x.after === null && !/5000|50\.00/.test(x.text)));
    });
    await t("budgets are saved with the balances and leave every total alone", async () => { const a = (await getDoc(doc(me, `finance/${U}`))).data(); st.set({ budgets: { personal: { food: [{ from: "2027-01", amt: 5000 }] } } }, "Food budget"); st.set({ budgets: { personal: { fun: [{ from: "2027-02", amt: 100 }] } } }, "Fun budget"); await done(); const b = (await getDoc(doc(me, `finance/${U}`))).data(); assert.deepEqual(b.bal, a.bal); assert.deepEqual(Object.keys(b.budgets.personal).sort(), ["food", "fun"]); await exact(); });
    const D = F.DEFAULT_PCT, items = async () => Object.fromEntries((await getDocs(collection(me, `finance/${U}/items`))).docs.filter(d => d.data().kind).map(d => [d.id, { id: d.id, ...d.data() }]));
    const L = o => ({ kind: "loan", dir: "out", book: "personal", person: "Kojo", amt: 120000, date: "2027-01-10", pot: "savings", type: "flat", rate: 500, per: "month", term: 6, pays: [], ...o });
    await t("salary, extra pay, capital, top-ups, platform spending and a Connect month", async () => {
      st.payMyself({ amt: 50001, date: today, pct: D, period: "2027-03" }); st.payMyself({ amt: 700, date: today, pct: D, period: "2027-02", extra: true }); st.addCapital({ amt: 9000, date: today, pot: "savings" });
      st.add({ book: "business", type: "move", what: "topup", acct: "ordermart", name: "OrderMart", amt: 40000, date: today }); st.add({ book: "business", type: "expense", acct: "ordermart", name: "OrderMart", cat: "data", studio: "digital", plat: "connect", amt: 15000, date: today }); st.add({ book: "business", type: "move", what: "platform", plat: "edupro", amt: 6000, date: today });
      st.save([{ id: "connect_2027-02", before: null, after: { book: "business", type: "income", source: "connect", studio: "digital", amt: 231000, fee: 4504, month: "2027-02", date: "2027-02-28", note: "", deleted: false } }]); await done(); await exact();
      const { id, ...b } = await one("connect_2027-02"); st.save([{ id, before: b, after: { ...b, amt: 240000, fee: 4600 } }]); await done(); await exact(); assert.equal((await getDoc(doc(me, `finance/${U}`))).data().debt.cap, 9000);
    });
    await t("every kind of loan, equipment and investment: changes, late corrections and deletion stay exact", async () => {
      const make = { k1: L(), k2: L({ dir: "in", type: "reducing", pot: "living" }), k3: L({ dir: "biz", type: "simple", due: "2027-09-01", term: 0 }), k4: L({ dir: "adv", type: "fee", fee: 500, due: "2027-03-01", term: 0, pot: "living", pen: { type: "fixed", amt: 100, grace: 2 } }), k5: L({ book: "business", pot: "", type: "compound", due: "2027-09-01", term: 0 }), k6: L({ date: "2026-10-10", opening: true, type: "none", due: "2027-06-01", term: 0 }), a1: { kind: "asset", name: "Laptop", amt: 480000, date: "2027-01-15", years: 4 }, v1: { kind: "invest", name: "T-bill", type: "tbill", amt: 30000, date: "2027-01-05", due: "2027-03-05", expect: 900, pot: "savings" } };
      for (const [id, x] of Object.entries(make)) st.saveItem(null, { id, ...x }); await done(); await exact();
      let all = await items(); for (const k of ["k1", "k2", "k3", "k4", "k5", "k6"]) { const pay = (id, date, amt) => ({ id, date, amt, at: 1, pot: all[k].pot, pct: D }); st.saveItem(all[k], { ...all[k], pays: [pay("p2", "2027-03-05", 20000)] }); await done(); await exact(); all = await items(); st.saveItem(all[k], { ...all[k], pays: [...all[k].pays, pay("p1", "2027-02-20", 7001)] }); await done(); await exact(); }
      all = await items(); st.saveItem(all.k1, { ...all.k1, rate: 300 }, { note: { text: "changed" } }); await done(); await exact(); all = await items();
      st.saveItem(all.k1, { ...all.k1, off: { date: today } }); st.saveItem(all.k3, { ...all.k3, off: { date: today } }); st.saveItem(all.a1, { ...all.a1, sold: { date: today, amt: 1000 } }); st.saveItem(all.v1, { ...all.v1, done: { date: "2027-03-05", got: 30900, pct: D } }); await done(); await exact();
      all = await items(); assert.deepEqual(["k1", "k3", "a1", "v1", "k2"].map(k => all[k].open), [false, false, false, false, true]); for (const k of ["k2", "k5", "v1"]) st.saveItem(all[k], { ...all[k], deleted: true }, { note: { action: "deleted", text: k } }); await done(); await exact();
    });
    await t("an old copy of a loan is refused as a whole, and one entry of it can't be edited alone", async () => { const a = await items(), k = a.k6; st.saveItem(k, { ...k, note: "x" }); await done(); st.saveItem(k, { ...k, amt: 130000 }); await assert.rejects(done, /permission/i); await exact(); const e = await one("k6_0"); assert.throws(() => st.change([e], x => ({ ...x, amt: 1 })), /belongs to a loan/); await assertFails(deleteDoc(doc(me, `finance/${U}/items/k6`))); });
    await t("loan references: given once, reserved, never changed or given again", async () => {
      const a = await items(), refs = ["k1", "k2", "k3", "k4", "k5", "k6"].map(k => a[k].ref); assert.deepEqual(refs, ["PJP-2701-001", "PJP-2701-002", "PJO-2701-001", "PJO-2701-002", "PJB-2701-001", "PJP-2610-001"]); assert.equal(a.a1.ref, undefined);
      const root = (await getDoc(doc(me, `finance/${U}`))).data(); assert.deepEqual(root.refs, { P2701: 2, O2701: 2, B2701: 1, P2610: 1 }); used = root.refs;
      const at = `finance/${U}/items`, k = a.k6, base = { kind: "loan", amt: 5, open: true, deleted: false, rows: {}, rev: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
      const second = financeStore({ ...fs, db: me, auth: {} }, { email: () => OWNER, refs: () => ({}), onError: e => { failed = e; } }); second.saveItem(null, { id: "dup", ...L() }); await assert.rejects(done, /permission/i); await exact();            // another device with an old count
      await assertFails(updateDoc(doc(me, `${at}/k6`), { ref: "PJP-2610-009", rev: k.rev + 1, updatedAt: serverTimestamp() })); await assertFails(updateDoc(doc(me, `${at}/k6`), { ref: fs.deleteField(), rev: k.rev + 1, updatedAt: serverTimestamp() }));
      await assertFails(setDoc(doc(me, `${at}/z1`), { ...base, ref: "PJP-2701-050" })); await assertFails(setDoc(doc(me, `${at}/z1`), { ...base, ref: "PJP-2701-002" })); await assertFails(updateDoc(doc(me, `finance/${U}/refs/PJP-2701-001`), { item: "x" })); await assertFails(deleteDoc(doc(me, `finance/${U}/refs/PJP-2701-001`)));
      await assertSucceeds(setDoc(doc(me, `${at}/old`), base)); await assertSucceeds(updateDoc(doc(me, `${at}/old`), { amt: 6, rev: 2, updatedAt: serverTimestamp() })); await deleteDoc(doc(me, `${at}/old`)).catch(() => { });
      st.saveItem(null, { id: "k7", ...L() }); await done(); assert.equal((await items()).k7.ref, "PJP-2701-003"); await exact();
    });
    await t("receipt page: opened by its link only, follows the loan, and gone when switched off or deleted", async () => {
      const T = "a".repeat(32), T2 = "b".repeat(32), page = (d, x = T) => getDoc(doc(d, `loanReceipts/${x}`)), k = async () => (await items()).k7;
      st.saveItem(await k(), { ...await k(), link: T }); await done(); assert.equal((await page(anon)).data().left, 156000); await assertFails(getDocs(collection(anon, "loanReceipts"))); await assertFails(getDocs(collection(me, "loanReceipts")));
      st.saveItem(await k(), { ...await k(), pays: [{ id: "a", at: 1, date: today, amt: 26000, pot: "savings", pct: D, how: "momo", txn: "9" }] }); await done(); const r = (await page(alice)).data(); assert.equal(r.left, 130000); assert.equal(r.pays.length, 1); assert.doesNotMatch(JSON.stringify(r), /savings|txn/); await exact();
      const { at, ...good } = r; for (const [who, d] of Object.entries(others)) { await assertFails(setDoc(doc(d, `loanReceipts/${T2}`), { ...good, at: serverTimestamp() })); await assertFails(updateDoc(doc(d, `loanReceipts/${T}`), { left: 0, at: serverTimestamp() })); await assertFails(deleteDoc(doc(d, `loanReceipts/${T}`))); }
      await assertFails(setDoc(doc(me, "loanReceipts/short"), { ...good, at: serverTimestamp() })); await assertFails(setDoc(doc(me, `loanReceipts/${T2}`), { ...good, phone: "024", at: serverTimestamp() }));
      const { link, ...off } = await k(); st.saveItem(await k(), off); await done(); assert.equal((await page(anon)).exists(), false); st.saveItem(await k(), { ...await k(), link: T2 }); await done(); assert.equal((await page(anon, T2)).exists(), true);
      st.saveItem(await k(), { ...await k(), deleted: true }); await done(); assert.equal((await page(anon, T2)).exists(), false); assert.equal((await k()).ref, "PJP-2701-003"); await exact();
    });
    await t("deduct from salary: the pay and the repayment save together or not at all", async () => { let k = (await items()).k4; const was = k; st.payMyself({ amt: 100000, date: today, pct: D, period: "2027-03" }, { also: b => st.itemInto(b, k, { ...k, pays: [...k.pays, { id: "s1", at: 2, amt: 5000, date: today, pot: "living", pct: D }] }) }); await done(); await exact(); st.payMyself({ amt: 100, date: today, pct: D }, { also: b => st.itemInto(b, was, { ...was, note: "old" }) }); await assert.rejects(done, /permission/i); await exact(); });
    await t("percentages must total 100", async () => { st.setPct({ tithe: 10, living: 40, savings: 30, growth: 20 }, F.DEFAULT_PCT); await done(); st.setPct({ tithe: 10, living: 40, savings: 30, growth: 21 }, F.DEFAULT_PCT); await assert.rejects(done, /permission/i); });
    await t("susu: saved with its entries, only in personal pots, and refused for anything else", async () => {
      const G = { kind: "susu", name: "Market susu", collector: "Esi", amt: 5000, every: "week", date: "2027-01-04", count: 10, pot: "savings", turn: "2027-03-08", expect: 50000, pays: [], missed: [], got: [], deleted: false }, pay = (id, ds, date) => ({ id, dates: ds, amt: ds.length * 5000, date, pot: "savings" }), bal = async () => (await getDoc(doc(me, `finance/${U}`))).data(), before = await bal();
      st.saveItem(null, { id: "s1", ...G }); await done(); let g = (await items()).s1; assert.equal(g.open, true);
      st.saveItem(g, { ...g, pays: [pay("p1", ["2027-01-04", "2027-01-11"], "2027-01-11")], missed: ["2027-01-18"] }); await done(); await exact(); g = (await items()).s1;
      st.saveItem(g, { ...g, got: [{ id: "x1", amt: 9000, date: "2027-03-08", pot: "living" }] }); await done(); g = (await items()).s1; st.saveItem(g, { ...g, end: { date: "2027-03-09" } }); await done(); await exact();
      const after = await bal(), d = k => (after.bal[k] || 0) - (before.bal[k] || 0); assert.deepEqual([d("savings"), d("living"), d("business"), after.debt.susu], [-10000, 9000, 0, 0]); assert.equal((await items()).s1.open, false);
      g = (await items()).s1; st.saveItem(g, { ...g, deleted: true }); await done(); await exact(); assert.equal((await bal()).bal.savings, before.bal.savings);
      const at = `finance/${U}/items`, base = { ...G, open: true, rows: {}, rev: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
      await assertSucceeds(setDoc(doc(me, `${at}/s2`), base)); for (const [i, o] of [{ pot: "business" }, { book: "business" }, { every: "month" }, { count: 401 }, { count: 0 }].entries()) await assertFails(setDoc(doc(me, `${at}/s3${i}`), { ...base, ...o }));
      const e = { type: "move", what: "susuin", amt: 5, date: today, sort: `${today}T1`, note: "", deleted: false, rev: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, to = (id, o) => setDoc(doc(me, `finance/${U}/entries/${id}`), { ...e, ...o });
      for (const [i, what] of ["susuin", "susuout", "susufee", "susugain"].entries()) { await assertFails(to(`sb${i}`, { book: "business", what })); await assertFails(to(`sn${i}`, { book: "personal", what })); }
      for (const w of [as("second", "second@example.com"), as("books", "books@example.com"), alice, anon]) { await assertFails(getDoc(doc(w, `${at}/s2`))); await assertFails(setDoc(doc(w, `${at}/s9`), base)); }
    });
    await t("susu v11: a loan and its repayment, and a type that is fixed once contributions are recorded", async () => {
      const G = { kind: "susu", name: "S", collector: "", amt: 1000, every: "week", date: "2027-01-04", count: 2, pot: "savings", turn: "2027-03-08", expect: 2000, pays: [], missed: [], got: [], deleted: false }, pays = [{ id: "p1", dates: ["2027-01-04"], amt: 1000, date: "2027-01-04", pot: "savings" }], read = async () => (await items()).t1, root = async () => (await getDoc(doc(me, `finance/${U}`))).data();
      st.saveItem(null, { id: "t1", ...G }); await done(); let g = await read(); st.saveItem(g, { ...g, type: "turns" }); await done(); g = await read(); assert.equal(g.type, "turns"); st.saveItem(g, { ...g, type: "end", fee: 100 }); await done(); g = await read();
      st.saveItem(g, { ...g, pays, loans: [{ id: "l1", amt: 700, date: "2027-01-05", pot: "living" }] }); await done(); await exact(); g = await read(); assert.equal((await root()).debt.susul, 700);
      const at = `finance/${U}/items`, next = o => { const { id, ...r } = g; return { ...r, ...o, rev: g.rev + 1, updatedAt: serverTimestamp() }; }; await assertFails(setDoc(doc(me, `${at}/t1`), next({ type: "turns" }))); await assertFails(setDoc(doc(me, `${at}/t1`), next({ type: "other" })));
      st.saveItem(g, { ...g, backs: [{ id: "b1", amt: 700, date: "2027-01-06", pot: "living" }] }); await done(); await exact(); assert.equal((await root()).debt.susul, 0);
      const old = { ...G, pays, open: true, rows: {}, rev: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }; await assertSucceeds(setDoc(doc(me, `${at}/t2`), old)); const o2 = (await items()).t2; delete o2.id;      // saved before there were types
      await assertFails(setDoc(doc(me, `${at}/t2`), { ...o2, type: "turns", rev: 2, updatedAt: serverTimestamp() })); await assertSucceeds(setDoc(doc(me, `${at}/t2`), { ...o2, type: "end", rev: 2, updatedAt: serverTimestamp() }));
      const e = { type: "move", amt: 5, date: today, sort: `${today}T1`, note: "", deleted: false, rev: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }; for (const what of ["susuloan", "susurepay"]) await assertFails(setDoc(doc(me, `finance/${U}/entries/v${what}`), { ...e, what, book: "business" }));
    });
    await t("receipts: small photos only", async () => { const b = writeBatch(me); st.receiptInto("r9", { data: "data:image/jpeg;base64," + "A".repeat(200000), size: 150000 })(b); await assertSucceeds(b.commit()); await assertSucceeds(getDoc(doc(me, `finance/${U}/receipts/r9`))); await assertFails(setDoc(doc(me, `finance/${U}/receipts/r9`), { data: "data:image/jpeg;base64," + "A".repeat(400000), size: 1, createdAt: serverTimestamp() })); await assertFails(setDoc(doc(me, `finance/${U}/receipts/r9`), { data: "data:text/html;base64," + "A".repeat(40), size: 1, createdAt: serverTimestamp() })); });
    const ok = { book: "business", type: "expense", cat: "sms", studio: "digital", amt: 5, date: today, sort: `${today}T1`, note: "", deleted: false, rev: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, put = (o, id = "bad") => setDoc(doc(me, `finance/${U}/entries/${id}`), { ...ok, ...o });
    await t("the rules refuse decimals, early dates, wrong splits, fake invoice income and changed history", async () => {
      await assertSucceeds(put({}, "good")); const s = { book: "personal", type: "income", source: "gift", split: F.split(5, F.DEFAULT_PCT), pct: F.DEFAULT_PCT }, noBiz = o => { const e = { ...ok, ...s, ...o }; delete e.cat; delete e.studio; return setDoc(doc(me, `finance/${U}/entries/${o.id || "bad"}`), (delete e.id, e)); };
      await assertSucceeds(noBiz({ id: "good2" })); await assertFails(noBiz({ amt: 6 })); await assertFails(noBiz({ pct: { ...F.DEFAULT_PCT, tithe: 9 } }));
      for (const o of [{ amt: 5.5 }, { amt: 0 }, { amt: -5 }, { date: "2026-12-31", sort: "2026-12-31T1" }, { book: "both" }, { cat: "food" }, { auto: true }, { type: "income", source: "invoice" }, { rev: 2 }, { foo: 1 }, { type: "move", what: "steal" }, { type: "move", what: "topup" }, { acct: "a b" }, { fee: 1 }, { period: "x" }, { name: "x".repeat(81) }]) await assertFails(put(o));
      await assertFails(deleteDoc(doc(me, `finance/${U}/entries/good`))); await assertFails(updateDoc(doc(me, `finance/${U}/history/h1`), { a: 2 })); await assertFails(deleteDoc(doc(me, `finance/${U}/history/h1`)));
    });
  } finally { Date.now = realNow; }
}

await env.cleanup();
console.log(`\n${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
