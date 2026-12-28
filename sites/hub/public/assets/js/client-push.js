// Push notifications in the client portal: the card in Profile, and the small question asked at a helpful moment.
// The browser's own question only ever follows a tap on "Turn on". Settings are kept by the server (workers/portal-api/src/push.js).
import { esc, formatDate } from "./utils.js";
import { toast, openModal } from "./hub-common.js";
import { pushState, subscribe, unsubscribe, currentPush, deviceName, iphoneGuide } from "./push-client.js";
import { isDemo } from "./preview.js";
import { demoSession } from "./pay.js";

const API = "/api/portal/push/client", FLAG = "pj_client_push", LATER = "pj_push_later";
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) || "" : v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { return ""; } };
export const pushOn = () => !!store(FLAG);
const GUIDE = iphoneGuide("ProfJero", "Open <b>Profile</b> (under <b>More</b> on a phone) and tap <b>Turn on notifications</b>.");

let fb = null;
async function call(path, body = {}) {
  const headers = { "content-type": "application/json" };
  if (!isDemo()) headers.authorization = `Bearer ${await fb.auth.currentUser.getIdToken()}`;
  const r = await fetch(`${API}/${path}`, { method: "POST", headers, body: JSON.stringify({ ...body, demo: demoSession() }) }), d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "We couldn't reach the server. Please try again.");
  return d;
}
async function turnOn() {
  const sub = await subscribe(async () => { const { key } = await call("state"); if (!key) throw new Error("Notifications aren't available right now. SMS and email carry on as usual."); return key; });
  await call("on", { sub, name: deviceName() }); store(FLAG, sub.endpoint); store(LATER, "");
  toast("Notifications are on for this device");
}

/** After signing in: if the browser gave this device a new address, tell the server. Never asks anything. */
export async function startPush(firebase) {
  fb = firebase;
  if (!pushOn() || pushState() !== "ready" || Notification.permission !== "granted") return;
  try { const s = await currentPush(); if (s?.endpoint === store(FLAG)) return; const sub = await subscribe(async () => (await call("state")).key); await call("on", { sub, name: deviceName() }); store(FLAG, sub.endpoint); }
  catch (e) { console.warn("[push]", e.message); }
}
/** Signing out also stops notifications on this device. */
export async function stopPush() {
  const endpoint = store(FLAG); if (!endpoint) return; store(FLAG, "");
  await Promise.race([Promise.allSettled([call("off", { endpoint }), unsubscribe()]), new Promise(r => setTimeout(r, 4000))]);
}
/** A tap on a notification while the portal is already open. */
navigator.serviceWorker?.addEventListener("message", e => { const h = e.data?.open; if (typeof h === "string" && /^#\/[\w/-]*$/.test(h)) { location.hash = h; focus(); } });

// ---------- the question, at a helpful moment ----------
const ASK = { chat: "Get told when we reply?", paid: "Get told when a payment is confirmed or a new invoice arrives?", project: "Get told when a milestone is ready for your approval?" };
/** Worth asking? Not when it's on, blocked, impossible here, or they said "Not now" in the last 30 days. */
export const canAsk = () => !pushOn() && ["ready", "install"].includes(pushState()) && Date.now() - Number(store(LATER) || 0) > 30 * 864e5;
export const askCard = why => canAsk() ? `<div class="push-ask" role="region" aria-label="Notifications"><i class="fa-regular fa-bell" aria-hidden="true"></i><p><b>${ASK[why]}</b> We'll send a notification to this device.</p>
  <div class="push-ask-btns"><button type="button" class="btn btn-primary btn-sm" data-push-yes>${pushState() === "install" ? "Show me how" : "Turn on"}</button><button type="button" class="btn btn-ghost btn-sm" data-push-later>Not now</button></div></div>` : "";
document.addEventListener("click", async e => {
  const yes = e.target.closest("[data-push-yes]"), no = e.target.closest("[data-push-later]"), box = e.target.closest(".push-ask"); if (!box || !yes && !no) return;
  if (no) { store(LATER, String(Date.now())); box.remove(); return; }
  if (pushState() === "install") { openModal("Notifications on your iPhone", GUIDE, { wide: false, pad: true }); return; }
  yes.disabled = true;
  try { await turnOn(); box.remove(); } catch (x) { toast(x.message, "error"); yes.disabled = false; if (pushState() === "blocked") box.remove(); }
});

// ---------- Profile → Notifications ----------
export async function pushCard(box) {
  box.innerHTML = '<p class="muted small">Loading…</p>';
  let s, sub = null;
  try { sub = await currentPush().catch(() => null); s = await call("state", { endpoint: sub?.endpoint }); }
  catch (e) { if (box.isConnected) { box.innerHTML = `<p class="muted small">${esc(e.message)}</p><button type="button" class="btn btn-ghost btn-sm" data-again>Try again</button>`; box.querySelector("[data-again]").onclick = () => pushCard(box); } return; }
  if (!box.isConnected) return;
  const $ = q => box.querySelector(q), can = pushState(), here = !!sub && Notification.permission === "granted" && s.devices.some(d => d.id === s.here), any = s.devices.length > 0;
  store(FLAG, here ? sub.endpoint : "");
  if (!s.key) { box.innerHTML = '<p class="muted small">Notifications aren\'t available right now. SMS and email carry on as usual.</p>'; return; }
  box.innerHTML = `${here ? `<div class="push-status on"><i class="fa-solid fa-circle-check" aria-hidden="true"></i><div><b>On for this device</b><small>You're told even when the portal is closed.</small></div></div>
      <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-test>Send a test</button><button type="button" class="btn btn-ghost btn-sm" data-off>Turn off</button></div>`
    : can === "install" ? `<div class="callout"><i class="fa-brands fa-apple" aria-hidden="true"></i><div><b>On iPhone and iPad, add the portal to your Home Screen first.</b></div></div>${GUIDE}<p class="muted small">On an older iPhone, SMS and email carry on as usual.</p>`
    : can === "blocked" ? '<div class="callout warn"><i class="fa-solid fa-bell-slash" aria-hidden="true"></i><div><b>Notifications are blocked for this site.</b> Allow them in your browser\'s site settings (or your phone\'s Settings, for the installed app), then refresh this page.</div></div>'
    : can === "old" ? '<p class="muted small">This browser can\'t receive notifications. SMS and email carry on as usual.</p>'
    : `<p class="small">Get told on this device when an invoice arrives, a payment is confirmed, a milestone is ready for your approval, or we reply in the chat.</p><button type="button" class="btn btn-primary" data-on><i class="fa-regular fa-bell" aria-hidden="true"></i> Turn on notifications</button>`}
    ${any ? `<div class="push-part"><label class="switch"><input type="checkbox" data-skip ${s.skipSms ? "checked" : ""} aria-describedby="push-skip-note"><span class="track"></span><span>Skip the SMS when I get a notification</span></label>
      <p class="muted small" id="push-skip-note">For invoices, payments and milestones. SMS about bookings, quotes and reminders still come. We skip the SMS once the notification is accepted for delivery, but that doesn't prove you saw it: your phone may be off or muted.</p><p class="small push-saved" role="status"></p></div>
    <div class="push-part"><h3>Your devices</h3><ul class="push-devices">${s.devices.map(d => `<li><span>${esc(d.name)}${d.id === s.here ? ' <b class="push-this">This device</b>' : ""}<small class="muted">Since ${esc(formatDate(d.at))}</small></span><button type="button" class="btn btn-ghost btn-sm" data-remove="${esc(d.id)}" aria-label="Remove ${esc(d.name)}">Remove</button></li>`).join("")}</ul>
      <p class="muted small">Signing out turns notifications off on that device.</p></div>` : ""}
    ${isDemo() && any ? `<div class="push-part"><h3>Try each kind</h3><p class="muted small">Preview only.</p><div class="btn-row">${[["invoice", "New invoice"], ["paid", "Payment confirmed"], ["review", "Milestone ready"], ["chat", "Chat reply"]].map(([k, l]) => `<button type="button" class="btn btn-ghost btn-sm" data-sample="${k}">${l}</button>`).join("")}</div></div>` : ""}`;
  const act = async (b, f) => { b.disabled = true; try { await f(); } catch (e) { toast(e.message, "error"); } finally { b.disabled = false; } };
  const said = r => toast(r === "sent" ? "Sent. It should arrive in a few seconds." : r === "gone" ? "This device no longer accepts notifications. Turn them on again." : "It couldn't be sent. Try again in a minute.", r === "sent" ? undefined : "error");
  const on = (q, f) => box.querySelectorAll(q).forEach(b => b.onclick = () => act(b, () => f(b)));
  on("[data-on]", async () => { await turnOn(); await pushCard(box); });
  on("[data-test]", async () => said((await call("test")).result));
  on("[data-sample]", async b => said((await call("test", { type: b.dataset.sample })).result));
  on("[data-off]", async () => { await call("off", { endpoint: sub.endpoint }); await unsubscribe(); store(FLAG, ""); toast("Notifications are off for this device"); await pushCard(box); });
  on("[data-remove]", async b => { if (!confirm("Stop notifications on this device?")) return; await call("off", { id: b.dataset.remove }); if (b.dataset.remove === s.here) { await unsubscribe(); store(FLAG, ""); } toast("Removed"); await pushCard(box); });
  const skip = $("[data-skip]"); if (skip) skip.onchange = async () => {
    const note = $(".push-saved"); note.textContent = "Saving…";
    try { await call("prefs", { skipSms: skip.checked }); note.textContent = "Saved"; } catch (e) { skip.checked = !skip.checked; note.textContent = `Not saved: ${e.message}`; }
  };
}
