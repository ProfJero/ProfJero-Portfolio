// Makes a page an installable app (PWA): registers the shared service worker for
// this app's scope and wires every [data-install] button to the install prompt.
// It also watches for new versions and offers a refresh, which never loses unsynced or typed work.
// On iPhone/iPad (no prompt API) the button explains "Share → Add to Home Screen".
const VERSION = new URL(import.meta.url).searchParams.get("b") || "dev";
let deferred = null, storing = null;

export const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function paint() {
  const show = !standalone() && (deferred || isIOS());
  document.querySelectorAll("[data-install]").forEach(b => { b.hidden = !show; });
}

export function initPWA({ app, scope, onIOSHelp, synced }) {
  const secure = location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname);
  if ("serviceWorker" in navigator && secure) {
    storing = installed(app, scope, VERSION);
  }
  try { sessionStorage.removeItem("pj_boot"); } catch { }
  if (VERSION !== "dev") watch(app, scope, synced);
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; paint(); });
  addEventListener("appinstalled", () => { deferred = null; paint(); });
  document.addEventListener("click", async e => {
    const btn = e.target.closest("[data-install]");
    if (!btn) return;
    if (deferred) { deferred.prompt(); await deferred.userChoice.catch(() => { }); deferred = null; paint(); }
    else if (isIOS()) onIOSHelp?.();
  });
  paint();
  // Buttons rendered later (e.g. after sign-in) pick up the current state too.
  let raf;
  new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); }).observe(document.body, { childList: true, subtree: true });
}

// ---------- new versions ----------
// True once this version's service worker has stored all of its files (see pwa-sw.js); false if it couldn't yet.
async function installed(app, scope, v) {
  try {
    const path = `/assets/js/pwa-sw.js?app=${encodeURIComponent(app)}&v=${v}`;
    const reg = await navigator.serviceWorker.register(path, { scope, updateViaCache: "none" });
    const w = [reg.installing, reg.waiting, reg.active].find(x => x?.scriptURL.endsWith(path));
    if (!w) return false;
    return await new Promise(done => {
      const look = () => { if (w.state === "activated") done(true); else if (w.state === "redundant") done(false); };
      w.addEventListener("statechange", look); look(); setTimeout(() => done(false), 60000);
    });
  } catch { return false; }
}

// Asks the new service worker to open its own stored copy on the next load. Without one, a normal reload does it.
async function useStored(scope, v) {
  try {
    const w = (await navigator.serviceWorker.getRegistration(scope))?.active;
    if (!w?.scriptURL.endsWith(`&v=${v}`)) return;
    await new Promise(done => { const c = new MessageChannel(); c.port1.onmessage = done; w.postMessage({ use: v }, [c.port2]); setTimeout(done, 1500); });
  } catch { }
}

const EVERY = 5 * 60000, GAP = 60000, LATER = 4 * 3600000;
function watch(app, scope, synced = async () => true) {
  let next = "", last = 0, busy = false, failed = 0, quietUntil = 0, box = null, sure = false, step = "";
  const touched = new Set();
  document.addEventListener("input", e => { if (e.isTrusted && e.target.matches?.("textarea, input:not([type=search]):not([type=checkbox]):not([type=radio])")) touched.add(e.target); }, true);
  const typed = () => !!document.querySelector(".is-dirty") || [...touched].some(el => { if (!el.isConnected) touched.delete(el); return el.isConnected && el.value && el.offsetParent; });

  async function check() {
    if (busy || document.visibilityState === "hidden" || Date.now() - last < GAP) return;
    busy = true; last = Date.now();
    try {
      const res = await fetch("/version.json", { cache: "no-store" });
      const { version } = res.ok ? await res.json() : {};
      if (!version || version === VERSION) {
        failed = 0; if (version && !step) hide();
        if (version && storing && !await storing) storing = installed(app, scope, VERSION);      // e.g. opened in the middle of a deploy
        return;
      }
      next = version;
      // Offer it only when every new file is really there. If storing keeps failing (e.g. no space), offer it anyway.
      if ("serviceWorker" in navigator && !await installed(app, scope, version) && ++failed < 4) { setTimeout(check, GAP + 1000); return; }
      if (Date.now() > quietUntil && !box) show("ask");
    } catch { /* offline: try later */ } finally { busy = false; }
  }

  const TEXT = {
    ask: ["New version available", "Tap to refresh", "Later"],
    typed: ["You've typed something that isn't saved", "Refresh anyway", "Keep working"],
    sync: ["Saving your last changes…", "", ""],
    wait: ["Some changes are still waiting to sync. We'll refresh once they're saved.", "", "Not now"]
  };
  function show(s) {
    step = s === "ask" ? "" : s;
    if (!box) {
      box = document.createElement("div"); box.className = "pj-update"; box.setAttribute("role", "status");
      document.body.append(box); document.body.classList.add("has-update");
      box.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; b.dataset.up === "go" ? go() : later(); });
    }
    const [msg, yes, no] = TEXT[s];
    box.innerHTML = `<span>${msg}</span>${yes ? `<button type="button" data-up="go">${yes}</button>` : ""}${no ? `<button type="button" class="no" data-up="no">${no}</button>` : ""}`;
  }
  function hide() { box?.remove(); box = null; step = ""; sure = false; document.body.classList.remove("has-update"); }
  function later() { quietUntil = Date.now() + LATER; hide(); }

  // Nothing typed and nothing unsynced may be lost: the page reloads only after the database has confirmed every change.
  async function go() {
    if (typed() && !sure) { sure = true; return show("typed"); }
    show("sync"); const mine = box;
    const slow = setTimeout(() => { if (box === mine && step === "sync") { sure = false; show("wait"); } }, 6000);
    let ok = false; try { ok = await synced(); } catch { } clearTimeout(slow);
    if (box !== mine || !step) return;                              // "Not now" was tapped meanwhile
    if (!ok) { sure = false; return show("ask"); }
    if (typed() && !sure) { sure = true; return show("typed"); }    // something was typed while it waited
    document.querySelectorAll(".is-dirty").forEach(el => el.classList.remove("is-dirty"));
    await useStored(scope, next);
    location.reload();
  }

  setTimeout(check, 4000); setInterval(check, EVERY);
  for (const ev of ["focus", "online", "hashchange"]) addEventListener(ev, check);
  document.addEventListener("visibilitychange", check);
  // A page of this version that can no longer be fetched means a newer one is live: look straight away.
  addEventListener("unhandledrejection", e => { if (/dynamically imported module|importing a module/i.test(e.reason?.message || "")) { last = 0; check(); } });
  addEventListener("pj:stale", () => { last = 0; check(); });
}
