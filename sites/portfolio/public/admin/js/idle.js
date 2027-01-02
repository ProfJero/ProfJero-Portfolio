// Automatic sign-out after a time without activity, with a one-minute warning. Activity in one tab
// counts for every tab, and time away with the admin closed counts too.
const KEY = "pj_admin_active", WARN = 60e3;
export const DEFAULT_IDLE = 30;
export const idleMinutes = v => { const n = Math.round(Number(v)); return n >= 5 && n <= 480 ? n : DEFAULT_IDLE; };
const last = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
const mark = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { } };
export const forget = () => { try { localStorage.removeItem(KEY); } catch { } };

/** True when the last activity is longer ago than allowed (checked before the admin opens). */
export const expired = minutes => { const t = last(); return !!t && Date.now() - t > minutes * 6e4; };

let stop = null, limit = DEFAULT_IDLE;
export const idleNow = () => limit;
export const setIdle = m => { limit = idleMinutes(m); };
/** `locks()` is true on a trusted device, where the admin locks instead of signing out. */
export function startIdle(minutes, onTimeout, locks = () => false) {
  stop?.(); limit = idleMinutes(minutes); mark();
  let wrote = Date.now(), box = null, fallback = Date.now();
  const active = () => { if (box) return; fallback = Date.now(); if (Date.now() - wrote > 5000) { wrote = Date.now(); mark(); } };   // while warned, only the button counts
  const close = () => { box?.remove(); box = null; };
  const tick = () => {
    const left = limit * 6e4 - (Date.now() - (last() || fallback));
    if (left <= 0) { close(); end(); forget(); return onTimeout(); }
    if (left > WARN) return close();
    if (!box) {
      box = document.createElement("dialog"); box.className = "a-dialog narrow idle-box"; box.setAttribute("aria-labelledby", "idle-t");
      box.innerHTML = `<div class="modal-box"><div class="modal-head"><h3 id="idle-t">Are you still there?</h3></div><div class="modal-body"><p style="margin:0">${locks() ? "For your clients' safety, the admin will lock in <b data-left></b>. Your password opens it again." : "For your clients' safety, you'll be signed out in <b data-left></b>. Anything you haven't saved will be lost."}</p></div><div class="modal-foot"><button type="button" class="btn btn-ghost" data-out>${locks() ? "Lock now" : "Sign out now"}</button><button type="button" class="btn btn-primary" data-stay>Stay signed in</button></div></div>`;
      const stay = () => { mark(); wrote = fallback = Date.now(); close(); };
      box.addEventListener("cancel", e => { e.preventDefault(); stay(); });
      box.querySelector("[data-stay]").onclick = stay; box.querySelector("[data-out]").onclick = () => { close(); end(); forget(); onTimeout(true); };
      document.body.append(box); box.showModal(); box.querySelector("[data-stay]").focus();
    }
    const s = Math.ceil(left / 1000); box.querySelector("[data-left]").textContent = `${s} second${s === 1 ? "" : "s"}`;
  };
  const EVENTS = ["pointerdown", "keydown", "scroll", "touchstart", "input"];
  EVENTS.forEach(e => addEventListener(e, active, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", tick);
  const timer = setInterval(tick, 1000);
  const end = () => { clearInterval(timer); EVENTS.forEach(e => removeEventListener(e, active, { capture: true })); document.removeEventListener("visibilitychange", tick); stop = null; };
  stop = () => { close(); end(); };
}
export const stopIdle = () => stop?.();
