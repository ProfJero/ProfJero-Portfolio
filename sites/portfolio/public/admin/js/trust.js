// A trusted device (the owner's only): after a while without activity the admin locks instead of signing out, and the
// password or Google opens it again without a code, for up to 30 days. The Hub's server checks the password and
// keeps the list (workers/portal-api/src/trust.js); this device keeps only its own key.
import { adminApi, needsCode } from "./two-step.js";
import { esc } from "/assets/js/utils.js";

const KEY = "pj_trust", LOCKED = "pj_admin_locked", OPENED = "pj_trust_opened", WANT = "pj_trust_want";
const read = (k, s = localStorage) => { try { return s.getItem(k); } catch { return null; } }, write = (k, v, s = localStorage) => { try { v === null ? s.removeItem(k) : s.setItem(k, v); } catch { } };
/** This device's { id, key, until, uid }, while it is trusted. */
export function trusted(uid) { try { const t = JSON.parse(read(KEY)); return t && t.until > Date.now() && (!uid || t.uid === uid) ? t : null; } catch { return null; } }
export const device = () => { const t = trusted(); return t ? { id: t.id, key: t.key } : undefined; };
export const isLocked = () => !!read(LOCKED);
export const openedAt = () => trusted() ? Number(read(OPENED)) || 0 : 0;
export const want = on => write(WANT, on ? "1" : null, sessionStorage), wanted = () => read(WANT, sessionStorage) === "1";
export const forgetTrust = () => { for (const k of [KEY, LOCKED, OPENED]) write(k, null); };
/** "Chrome on Windows": only to recognise it in the list. */
export function deviceName(ua = navigator.userAgent) {
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${b} on ${/Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "another system"}`;
}
/** Needs a sign-in with a code in the last 30 minutes. */
export async function trustThis(fb) {
  const r = fb.db.demo ? { id: "sample", key: "sample", until: Date.now() + 30 * 864e5 } : await adminApi(fb, "trust", { name: deviceName() }, true);
  write(KEY, JSON.stringify({ id: r.id, key: r.key, until: r.until, uid: fb.auth.currentUser.uid })); return r;
}
export async function untrustThis(fb) { const d = device(); forgetTrust(); if (d && !fb.db.demo) await adminApi(fb, "untrust", { device: d }, true).catch(() => { }); }

async function check(fb, proof) {
  if (!fb.db.demo) await adminApi(fb, "unlock", { device: device(), ...proof }, true);
  write(OPENED, String(Date.now())); write(LOCKED, null);
}
/** Google says who it is, but leaves the code out: the answer "a code is needed" already carries the proof. */
async function googleProof(fb) {
  try { await fb.reauthenticateWithPopup(fb.auth.currentUser, new fb.GoogleAuthProvider()); await fb.auth.currentUser.getIdToken(true); return null; }   // no code was needed: a full sign-in, and only ever the same account
  catch (e) { const t = needsCode(e) && fb.GoogleAuthProvider.credentialFromError(e)?.idToken; if (!t) throw e; return { googleToken: t }; }
}

let box = null;
export const closeLock = () => { const b = box; box = null; document.body.classList.remove("app-locked"); b?.close(); b?.remove(); };
/**
 * Covers everything until the password is right. What was being typed stays underneath. Resolves true when it opens, and
 * false when they chose to sign out or this device isn't trusted any more (`out(message)` has then been called).
 */
export function lockScreen(fb, { out, why = "", cancel = false } = {}) {
  if (box) return box.done;
  const u = fb.auth.currentUser, has = p => (u.providerData || []).some(x => x.providerId === p), pass = has("password") || fb.db.demo, google = has("google.com") && !fb.db.demo, d = document.createElement("dialog");
  if (!cancel) { write(LOCKED, String(Date.now())); document.body.classList.add("app-locked"); }
  d.className = `lock-screen ${cancel ? "small" : ""}`; d.setAttribute("aria-labelledby", "lock-t");
  d.innerHTML = `<div class="lock-card"><i class="fa-solid fa-lock" aria-hidden="true"></i><h2 id="lock-t">${cancel ? "Unlock HQ" : "The admin is locked"}</h2><p class="muted">${esc(why || "You were away for a while. This is a trusted device, so you don't need a code.")}</p><p class="small muted">${esc(u.email)}</p>
    ${pass ? '<form novalidate><div class="f"><label for="lock-p">Password</label><input id="lock-p" class="input" type="password" autocomplete="current-password"></div><button class="btn btn-primary btn-block" type="submit">Unlock</button></form>' : ""}${google ? `<button type="button" class="btn btn-ghost btn-block" data-google><i class="fa-brands fa-google" aria-hidden="true"></i> Unlock with Google</button>` : ""}
    <p class="form-msg error" role="alert"></p><button type="button" class="btn btn-ghost btn-sm" data-out>${cancel ? "Cancel" : "Sign out instead"}</button></div>`;
  box = d; const msg = t => { d.querySelector(".form-msg").textContent = t; };
  d.done = new Promise(resolve => {
    const end = ok => { removeEventListener("storage", other); if (box === d) closeLock(); resolve(ok); };
    const other = e => { if (e.key === LOCKED && !e.newValue && !cancel) end(true); }; addEventListener("storage", other);      // opened in another tab
    const open = async get => {
      if (navigator.onLine === false && !fb.db.demo) return msg("You're offline, so your password can't be checked. Anything you added is safe on this device.");
      const all = d.querySelectorAll("button"); all.forEach(b => b.disabled = true); msg("");
      try { const proof = await get(); if (proof === null) { write(OPENED, String(Date.now())); write(LOCKED, null); } else await check(fb, proof); end(true); }
      catch (e) {
        if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") return;
        if (e.data?.gone || e.data?.ended || ["auth/user-token-expired", "auth/user-disabled", "auth/id-token-revoked"].includes(e.code)) { forgetTrust(); end(false); return out?.("This device isn't trusted any more. Please sign in with a code."); }
        msg(e.code === "auth/network-request-failed" ? "The connection failed. Try again." : e.message); d.querySelector("#lock-p")?.select();
      } finally { all.forEach(b => b.disabled = false); }
    };
    d.querySelector("form")?.addEventListener("submit", e => { e.preventDefault(); const password = d.querySelector("#lock-p").value; password ? open(async () => ({ password })) : msg("Enter your password."); });
    d.querySelector("[data-google]")?.addEventListener("click", () => open(() => googleProof(fb)));
    d.querySelector("[data-out]").onclick = () => { end(false); if (!cancel) out?.(""); };
    d.addEventListener("cancel", e => { e.preventDefault(); if (cancel) end(false); });
    d.addEventListener("close", () => { if (box === d && d.isConnected) d.showModal(); });       // a second Escape can close a dialog by itself
  });
  document.body.append(d); d.showModal(); d.querySelector("#lock-p, [data-google]")?.focus(); return d.done;
}
/** Another tab locked the admin. */
export const onLocked = f => addEventListener("storage", e => { if (e.key === LOCKED && e.newValue) f(); });
