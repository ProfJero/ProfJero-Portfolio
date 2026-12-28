// One service worker for both installable apps (client portal and admin), each
// registered with its own scope:  /assets/js/pwa-sw.js?app=portal&v=<build>
// It makes the app open instantly and keeps working on a flaky connection, without ever mixing two versions:
//  • installing stores every file of one version (list in /version.json), each checked for its build mark; if one
//    isn't right yet, nothing is installed and the page tries again later
//  • pages: always from the network; the stored page only when there is no connection
//  • JS/CSS (?b=…): the stored copy of exactly that version, or the network, checked for the mark
//  • images: kept per version; fonts and the Firebase SDK (their addresses never change content): kept for good
//  • everything else (Firestore, Auth, uploads): straight to the network
// Unsynced database changes live in Firestore's own storage (IndexedDB). Nothing here touches it.
const params = new URL(self.location).searchParams;
const APP = params.get("app") || "app";
const VERSION = params.get("v") || "0";
const SCOPE = new URL(self.registration.scope).pathname;           // "/portal/" or "/admin/"
const NAME = `pj2-${APP}-`, LIB = `${NAME}lib`, cacheOf = v => NAME + v, CACHE = cacheOf(VERSION);
const wait = ms => new Promise(r => setTimeout(r, ms));

// One JS/CSS file of version v, or null while the server still answers with another version's.
async function verified(url, v) {
  const res = await fetch(url, { cache: "no-cache", credentials: "same-origin" });
  if (!res.ok || !(await res.clone().text()).trimEnd().endsWith(`/*pj-build:${v}*/`)) return null;
  await caches.open(cacheOf(v)).then(c => c.put(url, res.clone())).catch(() => { });        // storage full: still usable
  return res;
}

// The same, asking again for a few seconds while a deploy rolls out. null: still not there.
async function patient(url, v) {
  for (const ms of [0, 1000, 2000, 4000]) { await wait(ms); const res = await verified(url, v).catch(e => { if (ms === 4000) throw e; }); if (res) return res; }
  return null;
}

async function install() {
  const live = await (await fetch("/version.json", { cache: "no-store" })).json();
  if (live.version !== VERSION) throw new Error("another version is live");
  const c = await caches.open(CACHE);
  await Promise.all((live.apps[APP] || []).map(async path => {
    const url = new URL(`${path}?b=${VERSION}`, self.location.origin).href;
    if (!await c.match(url) && !await patient(url, VERSION)) throw new Error(`${path} isn't ready`);
  }));
  const page = await fetch(SCOPE, { cache: "no-store" });
  if (!page.ok || !(await page.clone().text()).includes(`?b=${VERSION}"`)) throw new Error("the page isn't ready");
  await c.put(SCOPE, page);
}
self.addEventListener("install", e => e.waitUntil(install().then(() => self.skipWaiting())));

// Tabs still open on the version before this one keep its files, so they work until they are refreshed.
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => {
    const before = keys.filter(k => k.startsWith(NAME) && k !== CACHE && k !== LIB).slice(0, -1);
    return Promise.all([...before, ...keys.filter(k => k.startsWith(`pj-${APP}-`))].map(k => caches.delete(k)));
  }).then(() => self.clients.claim()));
});

async function code(url, v) {
  const hit = await caches.open(cacheOf(v)).then(c => c.match(url)).catch(() => null);
  if (hit) return hit;
  return await patient(url, v) || Response.error();                 // better no file than another version's
}
async function kept(req, name) {
  const hit = await caches.open(name).then(c => c.match(req)).catch(() => null);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(name).then(c => c.put(req, copy)).catch(() => { }); }
    return res;
  } catch (e) { const old = await caches.match(req); if (old) return old; throw e; }
}

// "Tap to refresh": the next page comes from this version's stored copy, because a server that is still catching up
// could answer with the old page.
let fromStore = 0;
self.addEventListener("message", e => { if (e.data?.use === VERSION) { fromStore = Date.now() + 15000; e.ports[0]?.postMessage("ok"); } });
const stored = () => caches.open(CACHE).then(c => c.match(SCOPE));

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url), own = url.origin === self.location.origin;

  if (req.mode === "navigate" && own && url.pathname.startsWith(SCOPE)) {
    const now = Date.now() < fromStore; fromStore = 0;
    e.respondWith((async () => (now && await stored()) || fetch(req))().catch(async () => (await stored()) || new Response("<h1>You're offline</h1><p>Reconnect and try again.</p>", { headers: { "content-type": "text/html" } })));
  } else if (own && /\.(js|css)$/.test(url.pathname) && url.searchParams.has("b") && !url.pathname.endsWith("/pwa-sw.js")) {
    e.respondWith(code(url.href, url.searchParams.get("b")));
  } else if (own && url.pathname.startsWith("/assets/img/")) {
    e.respondWith(kept(req, CACHE));
  } else if ((own && /^\/assets\/(fonts|vendor)\//.test(url.pathname)) || /^https:\/\/(www\.gstatic\.com\/firebasejs|fonts\.(googleapis|gstatic)\.com)\//.test(url.href)) {
    e.respondWith(kept(req, LIB));
  }
});

// ---------- push notifications ----------
self.addEventListener("push", e => {
  let m = {}; try { m = e.data.json(); } catch { }
  e.waitUntil(reading(m).then(yes => yes || self.registration.showNotification(m.title || "ProfJero", {
    body: m.body || "", tag: m.tag || undefined, renotify: !!m.tag && !m.quiet, requireInteraction: !!m.urgent,
    icon: `/assets/img/brand/app-${APP}-192.png`, badge: "/assets/img/brand/badge-96.png", data: { url: m.url || SCOPE, act: m.action?.url }, actions: m.action ? [{ action: "act", title: m.action.title }] : []
  })));
});
// A chat reply while the client has the portal in front of them: the page shows it. Apple stops push for apps that stay
// silent, so there it is always shown.
async function reading(m) {
  if (APP !== "portal" || m.type !== "chat" || !/chrome|firefox/i.test(self.navigator.userAgent)) return false;
  return (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).some(c => c.visibilityState === "visible" && new URL(c.url).pathname.startsWith(SCOPE));
}
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const to = new URL((e.action === "act" && e.notification.data?.act) || e.notification.data?.url || SCOPE, self.location.origin);
  const url = to.origin === self.location.origin && to.pathname.startsWith(SCOPE) ? to : new URL(SCOPE, self.location.origin);
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async all => {
    const open = all.find(c => new URL(c.url).pathname.startsWith(SCOPE));
    if (!open) return self.clients.openWindow(url.href);
    open.postMessage({ open: url.hash });          // the page changes itself, so it can warn about unsaved work
    return open.focus();
  }));
});
