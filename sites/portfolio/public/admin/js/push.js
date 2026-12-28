// The "Push notifications" card on the Alerts page: turn push on for this device, choose what to be told about,
// quiet hours, devices and a test. Settings are kept by the server (workers/portal-api/src/push.js).
import { $, $$, esc, toast, fb, state, can, fmtDate, confirmDialog } from "./core.js";
import { PORTAL_API_URL } from "/assets/js/config.js";
import { pushState, subscribe, unsubscribe, currentPush, deviceName, makeKey } from "/assets/js/push-client.js";
import { PUSH_TYPES } from "./push-types.js";

const FLAG = "pj_push";                                       // this device's push address, so a changed one is noticed
const flag = v => { try { return v === undefined ? localStorage.getItem(FLAG) || "" : v ? localStorage.setItem(FLAG, v) : localStorage.removeItem(FLAG); } catch { return ""; } };
export const pushOn = () => !!flag();

function demoName() {
  let s = localStorage.getItem("pj_demo_session");
  if (!s) localStorage.setItem("pj_demo_session", s = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join(""));
  return s;
}
async function call(path, body = {}) {
  const demo = !!fb.db.demo, headers = { "content-type": "application/json" };
  if (!demo) headers.authorization = `Bearer ${await fb.auth.currentUser.getIdToken()}`;
  const r = await fetch(`${PORTAL_API_URL}/push/${path}`, { method: "POST", headers, body: JSON.stringify(demo ? { ...body, demo: demoName() } : body) }), d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "The server couldn't be reached. Please try again.");
  return d;
}

/** After signing in: if the browser gave this device a new address, tell the server. Normally asks nothing. */
export async function refreshPush() {
  if (!pushOn() || pushState() !== "ready" || Notification.permission !== "granted") return;
  try {
    const now = await currentPush(); if (now?.endpoint === flag()) return;
    const { key } = await call("state"); if (!key) return;
    const sub = await subscribe(key); await call("on", { sub, name: deviceName() }); flag(sub.endpoint);
  } catch (e) { console.warn("[push]", e.message); }
}
/** "Sign out" also stops push on this device. Being signed out for inactivity doesn't. */
export async function stopPush() {
  const endpoint = flag(); if (!endpoint) return; flag("");
  await Promise.race([Promise.allSettled([call("off", { endpoint }), unsubscribe()]), new Promise(r => setTimeout(r, 4000))]);
}
/** A tap on a notification while the admin is already open. */
navigator.serviceWorker?.addEventListener("message", e => { const h = e.data?.open; if (typeof h === "string" && /^#\/[\w/-]*$/.test(h) && state.access) { location.hash = h; focus(); } });

const IPHONE = `<ol class="push-steps">
  <li><span aria-hidden="true"><i class="fa-solid fa-arrow-up-from-bracket"></i></span><div>Open this page in <b>Safari</b> and tap <b>Share</b>.</div></li>
  <li><span aria-hidden="true"><i class="fa-regular fa-square-plus"></i></span><div>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</div></li>
  <li><span aria-hidden="true"><i class="fa-solid fa-mobile-screen-button"></i></span><div>Open <b>PJ Admin</b> from your Home Screen and sign in once more.</div></li>
  <li><span aria-hidden="true"><i class="fa-regular fa-bell"></i></span><div>Come back to <b>Alerts</b> and tap <b>Turn on notifications</b>.</div></li></ol>
  <p class="muted small">This needs iOS 16.4 or later. It's Apple's rule: a page in Safari can't send notifications.</p>`;

export async function pushCard(box) {
  const demo = !!fb.db.demo;
  box.innerHTML = '<p class="muted small">Loading…</p>';
  let s, sub = null;
  try { sub = await currentPush().catch(() => null); s = await call("state", { endpoint: sub?.endpoint }); }
  catch (e) { if (box.isConnected) { box.innerHTML = `<p class="muted small">${esc(e.message)}</p><button type="button" class="btn btn-ghost btn-sm" data-again>Try again</button>`; $("[data-again]", box).onclick = () => pushCard(box); } return; }
  if (!box.isConnected) return;
  const here = !!sub && Notification.permission === "granted" && s.devices.some(d => d.id === s.here), can1 = pushState();
  if (!here && pushOn()) flag("");
  if (here) flag(sub.endpoint);

  if (!s.key) return setUp(box);
  const status = here ? `<div class="push-status on"><i class="fa-solid fa-circle-check" aria-hidden="true"></i><div><b>On for this device</b><small>You're told even when the admin is closed.</small></div></div>
      <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-test>Send a test</button><button type="button" class="btn btn-ghost btn-sm" data-off>Turn off</button></div>`
    : can1 === "install" ? `<div class="callout"><i class="fa-brands fa-apple" aria-hidden="true"></i><div><b>On iPhone, add the admin to your Home Screen first</b></div></div>${IPHONE}`
    : can1 === "blocked" ? '<div class="callout warn"><i class="fa-solid fa-bell-slash" aria-hidden="true"></i><div><b>Notifications are blocked for this site.</b> Open the site settings (the icon beside the web address, or your phone\'s Settings for the installed app), allow notifications, then refresh this page.</div></div>'
    : can1 === "old" ? '<div class="callout warn"><i class="fa-solid fa-circle-info" aria-hidden="true"></i><div>This browser can\'t receive notifications. Use Chrome on Android, or an iPhone with iOS 16.4 or later.</div></div>'
    : '<p class="small">Get a notification on this device as soon as something happens, even when the admin is closed.</p><button type="button" class="btn btn-primary" data-on><i class="fa-regular fa-bell" aria-hidden="true"></i> Turn on notifications</button>';
  const types = PUSH_TYPES.filter(t => t.area === "finance" ? state.access.finance : can(t.area)), any = s.devices.length > 0;
  box.innerHTML = `${status}
    ${any ? `<form class="push-form" novalidate>
      <fieldset><legend>Tell me about</legend>${types.map(t => `<label class="switch"><input type="checkbox" name="t-${t.key}" ${s.types[t.key] ? "checked" : ""}><span class="track"></span><span>${esc(t.label)}${t.urgent ? ' <span class="push-urgent">Urgent</span>' : ""}</span></label>`).join("")}
        ${state.access.finance ? `<label class="switch push-sub"><input type="checkbox" name="details" ${s.details ? "checked" : ""}><span class="track"></span><span>Show names and amounts in Finance reminders <small class="muted">Off: “A bill is due tomorrow”</small></span></label>` : ""}</fieldset>
      <fieldset><legend>Quiet hours</legend>
        <label class="switch"><input type="checkbox" name="quiet" ${s.quiet.on ? "checked" : ""}><span class="track"></span><span>Hold notifications at night</span></label>
        <div class="push-times"><label>From <input class="input" type="time" name="from" value="${esc(s.quiet.from)}" required></label><label>To <input class="input" type="time" name="to" value="${esc(s.quiet.to)}" required></label></div>
        <p class="muted small">Urgent ones still come through. The rest arrive as one summary when quiet hours end (Ghana time).${s.held ? ` <b>${s.held} waiting now.</b>` : ""}</p></fieldset>
      <p class="small push-saved" role="status"></p></form>
    <div class="push-devices"><h4>Your devices</h4><ul>${s.devices.map(d => `<li><span>${esc(d.name)}${d.id === s.here ? ' <span class="push-this">This device</span>' : ""}<small class="muted">Since ${esc(fmtDate(d.at))}</small></span><button type="button" class="btn btn-ghost btn-sm" data-remove="${esc(d.id)}" aria-label="Remove ${esc(d.name)}">Remove</button></li>`).join("")}</ul>
      <p class="muted small">Signing out turns push off on that device. Being signed out for inactivity doesn't.</p></div>` : ""}
    ${demo && any ? `<div class="push-samples"><h4>Try each kind</h4><p class="muted small">Preview only. Samples follow your switches and quiet hours.</p><div class="btn-row">${[...PUSH_TYPES, { key: "summary", label: "Morning summary" }].map(t => `<button type="button" class="btn btn-ghost btn-sm" data-sample="${t.key}">${esc(t.one ? t.one[0].toUpperCase() + t.one.slice(1) : t.label)}</button>`).join("")}</div></div>` : ""}`;

  const act = async (b, f) => { b.disabled = true; try { await f(); } catch (e) { toast(e.message, "error", 7000); } finally { b.disabled = false; } };
  const said = (r, until) => toast(r === "sent" ? "Sent. It should arrive in a few seconds." : r === "held" ? `Held because of quiet hours, until ${until}.` : r === "off" ? "That type is switched off." : r === "gone" ? "This device no longer accepts notifications. Turn them on again." : "The push service didn't take it. Try again in a minute.", r === "sent" ? "success" : "info", 5000);
  const on = $("[data-on]", box); if (on) on.onclick = () => act(on, async () => {
    const x = await subscribe(s.key); await call("on", { sub: x, name: deviceName() }); flag(x.endpoint);
    toast("Notifications are on for this device", "success"); await pushCard(box);
  });
  const test = $("[data-test]", box); if (test) test.onclick = () => act(test, async () => said((await call("test")).result));
  const off = $("[data-off]", box); if (off) off.onclick = () => act(off, async () => { await call("off", { endpoint: sub.endpoint }); await unsubscribe(); flag(""); toast("Notifications are off for this device"); await pushCard(box); });
  $$("[data-sample]", box).forEach(b => b.onclick = () => act(b, async () => { const r = await call("test", { type: b.dataset.sample }); said(r.result, r.until); }));
  $$("[data-remove]", box).forEach(b => b.onclick = () => act(b, async () => {
    if (!await confirmDialog("Stop notifications on this device?", { title: "Remove device", ok: "Remove" })) return;
    await call("off", { id: b.dataset.remove }); if (b.dataset.remove === s.here) { await unsubscribe(); flag(""); } toast("Removed"); await pushCard(box);
  }));
  const form = $(".push-form", box); if (!form) return;
  form.onsubmit = e => e.preventDefault();
  const times = () => { const q = form.elements.quiet.checked; form.elements.from.disabled = form.elements.to.disabled = !q; }; times();
  let chain = Promise.resolve();
  form.onchange = () => {
    times(); const el = form.elements, note = $(".push-saved", form), was = { ...s.types };
    const body = { types: { ...was, ...Object.fromEntries(types.map(t => [t.key, el[`t-${t.key}`].checked])) }, details: el.details ? el.details.checked : s.details, quiet: { on: el.quiet.checked, from: el.from.value, to: el.to.value } };
    if (!el.from.value || !el.to.value) { note.textContent = "Enter both times."; return; }
    note.textContent = "Saving…";
    chain = chain.then(() => call("prefs", body)).then(() => { Object.assign(s, body); note.textContent = "Saved"; }, e => { note.textContent = `Not saved: ${e.message}`; });
  };
}

/** Before the secret exists: only the super admin can do something about it. */
function setUp(box) {
  if (!state.access.owner) { box.innerHTML = '<p class="muted small">Push notifications aren\'t set up yet.</p>'; return; }
  box.innerHTML = `<p class="small">One secret is needed in Cloudflare first. The key is made in this browser and isn't sent anywhere.</p>
    <button type="button" class="btn btn-primary btn-sm" data-make><i class="fa-solid fa-key" aria-hidden="true"></i> Make the key</button><div data-out></div>`;
  $("[data-make]", box).onclick = async e => {
    e.currentTarget.hidden = true; const key = await makeKey();
    $("[data-out]", box).innerHTML = `<ol class="small push-setup"><li>Copy the key. It's shown only once.<div class="push-key"><input class="input" readonly aria-label="Push key" value="${esc(key)}"><button type="button" class="btn btn-ghost btn-sm" data-copy><i class="fa-regular fa-copy" aria-hidden="true"></i> Copy</button></div></li>
      <li>In Cloudflare, open <b>Workers &amp; Pages → profjerohub → Settings → Variables and Secrets</b>.</li><li>Add a <b>Secret</b> named <code>PUSH_KEY</code> with this value, under <b>Production</b> and <b>Preview</b>.</li><li>Redeploy the Hub, then refresh this page.</li></ol><p class="muted small">Don't share the key or paste it in a chat. Changing it later turns push off on every device.</p>`;
    $("[data-copy]", box).onclick = async () => { try { await navigator.clipboard.writeText(key); toast("Copied"); } catch { $("input", box).select(); toast("Press copy on your keyboard", "info"); } };
  };
}
