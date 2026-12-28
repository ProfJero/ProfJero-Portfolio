// Push on this device: what the browser can do, and turning it on or off. Needs the service worker from pwa.js.
import { isIOS, standalone } from "./pwa.js";

/** "ready", "install" (iPhone: open it from the Home Screen first), "old" or "blocked" */
export function pushState() {
  if (isIOS() && !standalone()) return "install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "old";
  return Notification.permission === "denied" ? "blocked" : "ready";
}
export function deviceName() {
  const u = navigator.userAgent, what = isIOS() ? (/ipad|macintosh/i.test(u) ? "iPad" : "iPhone") : /android/i.test(u) ? "Android phone" : /windows/i.test(u) ? "Windows computer" : /mac/i.test(u) ? "Mac" : /cros/i.test(u) ? "Chromebook" : "Computer";
  const app = /edg/i.test(u) ? "Edge" : /samsungbrowser/i.test(u) ? "Samsung Internet" : /opr\//i.test(u) ? "Opera" : /firefox|fxios/i.test(u) ? "Firefox" : /chrome|crios/i.test(u) ? "Chrome" : "Safari";
  return `${what}, ${standalone() ? "installed app" : app}`;
}
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const same = (a, b) => a && new Uint8Array(a).join() === b.join();
const soon = (p, ms = 15000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("This took too long. Refresh the page and try again.")), ms))]);

export async function currentPush() {
  if (pushState() === "install" || !("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration(location.pathname); return await reg?.pushManager?.getSubscription() || null;
}
/** Call straight from a tap: the browser only shows its question then. `getKey` is the key, or a function that fetches it. */
export async function subscribe(getKey) {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") throw new Error(answer === "denied" ? "Notifications are blocked for this site. Allow them in your browser's site settings, then try again." : "Notifications weren't allowed.");
  const key = typeof getKey === "function" ? await getKey() : getKey;
  const reg = await soon(navigator.serviceWorker.ready), k = bytes(key);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub.options?.applicationServerKey, k)) { await sub.unsubscribe(); sub = null; }   // made with an older key
  return (sub || await soon(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }))).toJSON();
}
export async function unsubscribe() { const s = await currentPush().catch(() => null); await s?.unsubscribe().catch(() => { }); }

/** A new key pair for the PUSH_KEY secret. Made and shown in this browser only. */
export async function makeKey() {
  const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]), j = await crypto.subtle.exportKey("jwk", privateKey);
  const raw = s => atob(s.replace(/-/g, "+").replace(/_/g, "/")), url = s => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${url("\x04" + raw(j.x) + raw(j.y))}.${j.d}`;
}

/** How to add the app on an iPhone, as pictures and words. `app` is its name on the Home Screen, `then` the last step. */
export const iphoneGuide = (app, then) => `<ol class="push-steps">
  <li><span aria-hidden="true"><i class="fa-solid fa-arrow-up-from-bracket"></i></span><div>Open this page in <b>Safari</b> and tap <b>Share</b>.</div></li>
  <li><span aria-hidden="true"><i class="fa-regular fa-square-plus"></i></span><div>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</div></li>
  <li><span aria-hidden="true"><i class="fa-solid fa-mobile-screen-button"></i></span><div>Open <b>${app}</b> from your Home Screen and sign in once more.</div></li>
  <li><span aria-hidden="true"><i class="fa-regular fa-bell"></i></span><div>${then}</div></li></ol>
  <p class="muted small">This needs iOS 16.4 or later. It's Apple's rule: a page in Safari can't send notifications.</p>`;
