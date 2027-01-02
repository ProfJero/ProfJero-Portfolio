// The way into HQ. It asks for the password (or Google) when that was last done over 30 minutes ago, and closes
// after 10 minutes without activity. This protects a screen left open: who may read the data is decided by
// firestore.rules. An expense can be added while it's locked, so one made without a connection is never refused.
import { $, fb, confirmIdentity } from "../core.js";
import { hqCall } from "../hq-api.js";
import { trusted, openedAt, lockScreen } from "../trust.js";
import { mayOpen, IDLE } from "./lock.js";

const OPEN = "pj_hq_open", LOCK = "pj_hq_locked";
const get = (s, k) => { try { return Number(s.getItem(k)) || 0; } catch { return 0; } }, set = (s, k, v) => { try { s.setItem(k, String(v)); } catch { } };
const inside = () => document.body.classList.contains("in-hq") && !document.body.classList.contains("hq-locked");
let again = null, wrote = 0, until = get(sessionStorage, OPEN);
const stay = () => { until = Date.now() + IDLE; if (Date.now() - wrote > 5000) { wrote = Date.now(); set(sessionStorage, OPEN, until); } };
const shutNow = on => document.body.classList.toggle("hq-locked", on);

/** When they last entered their password or used Google, unlocking a trusted device included. Unknown (for example offline for hours) counts as long ago. */
async function signedIn() {
  if (fb.db.demo) return get(sessionStorage, "pj_demo_in") || (set(sessionStorage, "pj_demo_in", Date.now()), Date.now());
  try { return Math.max(Date.parse((await fb.auth.currentUser.getIdTokenResult()).authTime) || 0, openedAt()); } catch { return openedAt(); }
}

/** True when HQ may be shown. Otherwise shows the lock in `view`; `reopen` draws the page once it's open. */
export async function enter(view, reopen) {
  again = reopen;
  if (Date.now() < until) { shutNow(false); stay(); return true; }
  if (mayOpen({ now: Date.now(), until, signedIn: await signedIn(), locked: get(localStorage, LOCK) })) { opened(); return true; }
  shutNow(true);
  view.innerHTML = `<section class="card hq-gate"><i class="fa-solid fa-lock" aria-hidden="true"></i><h3>HQ is locked</h3>
    <p class="muted">${document.body.classList.contains("in-finance") ? "Confirm it's you to see your money. You can still add an expense." : "Confirm it's you to see the figures."}</p>
    <button type="button" class="btn btn-primary btn-block" data-unlock>Unlock HQ</button><p class="form-msg error" role="alert"></p></section>`;
  const b = $("[data-unlock]", view), say = t => { $(".form-msg", view).textContent = t; };
  b.onclick = async () => {
    say(""); if (navigator.onLine === false && !fb.db.demo) return say("You're offline, so HQ can't check it's you.");
    b.disabled = true;
    try {
      if (trusted() && !fb.db.demo) { if (!await lockScreen(fb, { cancel: true, why: "Enter your password to open HQ. This is a trusted device, so you don't need a code.", out: () => location.reload() })) return; }
      else if (!fb.db.demo) { if (!await confirmIdentity("Enter your password to open HQ.")) return; await fb.auth.currentUser.getIdToken(true); }
      opened(); reopen();
    } catch (e) {
      if (e.code !== "auth/popup-closed-by-user") say(/wrong-password|invalid-credential|invalid-login/.test(e.code) ? "That password isn't right." : e.code === "auth/too-many-requests" ? "Too many tries. Wait a few minutes, then try again." : e.code === "auth/network-request-failed" ? "The connection failed. Try again." : e.message);
    } finally { b.disabled = false; }
  };
  return false;
}
function opened() {
  wrote = 0; stay(); shutNow(false);
  hqCall("me", { visit: true }).catch(() => { });      // one line in the audit log
}
/** Closes HQ now, with anything of it that is open on the screen. */
export function lock() {
  until = 0; set(sessionStorage, OPEN, 0); set(localStorage, LOCK, Date.now());
  document.querySelectorAll("dialog[open]:not(.lock-screen)").forEach(d => { d.close(); d.remove(); });
  dispatchEvent(new Event("pj:hq-lock"));
  if (document.body.classList.contains("in-hq")) again?.();
}

for (const e of ["pointerdown", "keydown", "scroll", "touchstart", "input"]) addEventListener(e, () => { if (inside() && Date.now() < until) stay(); }, { passive: true, capture: true });
const check = () => { if (inside() && Date.now() >= until) lock(); };
setInterval(check, 5000); document.addEventListener("visibilitychange", check);
document.addEventListener("click", e => { if (e.target.closest("[data-hq-lock]")) lock(); });
