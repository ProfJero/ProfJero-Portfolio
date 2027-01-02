// The two security cards: "Two-step sign-in" (My account) and "Sign-in rules" (Settings, the owner).
import { $, fb, esc, toast, state, confirmDialog, confirmIdentity } from "../core.js";
import { enrolled, usedCode, setUp, showCodes, codeError } from "../two-step.js";
import { trusted, trustThis, untrustThis, forgetTrust, device, deviceName, lockScreen } from "../trust.js";
import { adminApi } from "../two-step.js";
import { idleMinutes, setIdle, DEFAULT_IDLE } from "../idle.js";

export async function loadSecurity() {
  try { const s = await fb.getDoc(fb.doc(fb.db, "private", "security")); return s.exists() ? s.data() : {}; } catch { return {}; }
}

export async function twoStepCard(box) {
  const u = fb.auth.currentUser, sample = !!fb.db.demo, on = !sample && enrolled(fb, u), required = (await loadSecurity()).requireMfa === true;
  const again = () => twoStepCard(box);
  box.innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-shield-halved" style="color:var(--brand)" aria-hidden="true"></i> Two-step sign-in</h3><p class="muted small" style="margin:4px 0 0">After your password or Google, you also enter a code from an authenticator app. A stolen password alone can't open the admin.</p></div>
    <div data-two><p><b class="${on ? "two-on" : ""}">${on ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> On' : "Off"}</b>${required ? " · required for every admin" : ""}</p>
    <div class="btn-row">${on ? `<button type="button" class="btn btn-ghost btn-sm" data-again>Set up again</button><button type="button" class="btn btn-ghost btn-sm" data-codes>New recovery codes</button>${required ? "" : '<button type="button" class="btn btn-ghost btn-sm danger" data-off>Turn off</button>'}` : `<button type="button" class="btn btn-primary btn-sm" data-setup ${sample ? "disabled" : ""}>Set up two-step sign-in</button>`}</div>${sample ? '<p class="muted small">In the sample admin you can only look at the steps. <button type="button" class="btn btn-ghost btn-sm" data-look>See the set-up screen</button></p>' : on ? '<p class="muted small">“Set up again” shows a new QR code, so you can add it to more than one app or move to another one. You need a code from your present app first.</p>' : ""}</div>
    <div class="callout warn" style="margin-top:14px"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><div><b>Keep your recovery codes on paper or in a password manager, not only on your phone.</b> ${state.access.owner ? "If you lose both your authenticator and the codes, you're locked out of the admin, Finance included, until you remove the second step in the Firebase console with your Google account." : "If you lose both your authenticator and the codes, only the owner can let you back in."}</div></div>`;
  const area = box.querySelector("[data-two]");
  box.querySelector("[data-setup]")?.addEventListener("click", () => setUp(fb, area, { done: saved => { toast(saved ? "Two-step sign-in is on" : "It's on. Make your recovery codes soon."); again(); }, cancel: again }));
  box.querySelector("[data-look]")?.addEventListener("click", () => setUp(fb, area, { again: true, done: again, cancel: again }));
  box.querySelector("[data-again]")?.addEventListener("click", async () => {
    try { if (!await confirmIdentity("Confirm it's you to set up your authenticator again.")) return; } catch (e) { if (e.code !== "auth/popup-closed-by-user") toast(codeError(e), "error"); return; }
    setUp(fb, area, { again: true, cancel: again, full: () => oneAtATime(area, again), done: async saved => { toast(saved ? "Your new authenticator is on" : "It's on. Make your recovery codes soon."); await u.getIdToken(true).catch(() => { }); await usedCode(u).catch(() => false) ? again() : location.reload(); } });
  });
  box.querySelector("[data-codes]")?.addEventListener("click", async () => { if (await confirmDialog("Make ten new recovery codes? The old ones stop working.", { title: "New recovery codes", ok: "Make new codes", danger: false })) showCodes(fb, area, again); });
  box.querySelector("[data-off]")?.addEventListener("click", async () => {
    if (!await confirmDialog("Turn off two-step sign-in for your account?", { ok: "Turn off" })) return;
    try {
      if (!await confirmIdentity("Confirm it's you to turn off two-step sign-in.")) return;
      await fb.logAction("security", "admins", "Two-step sign-in turned off");
      await fb.multiFactor(u).unenroll(fb.multiFactor(u).enrolledFactors[0]); toast("Two-step sign-in is off"); again();
    } catch (e) { if (e.code === "auth/user-token-expired") return location.reload(); if (e.code !== "auth/popup-closed-by-user") toast(codeError(e), "error"); }
  });
}

/** Firebase refused a second authenticator, so the old one has to go first. Nothing has changed yet. */
function oneAtATime(area, back) {
  area.innerHTML = `<div class="callout warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><div><b>Firebase allows one authenticator at a time.</b> To continue, your old one is removed first and your recovery codes stop working. You're signed out, and setting up the new one is the first step when you sign in again. Do it now, in one go, with your authenticator apps ready.</div></div><div class="btn-row" style="margin-top:14px"><button type="button" class="btn btn-primary btn-sm" data-go>Remove the old one and continue</button><button type="button" class="btn btn-ghost btn-sm" data-no>Cancel</button></div>`;
  area.querySelector("[data-no]").onclick = back;
  area.querySelector("[data-go]").onclick = async e => { e.target.disabled = true; try { await adminApi(fb, "reset", {}, true); await fb.signOut(fb.auth); location.reload(); } catch (x) { e.target.disabled = false; toast(x.message, "error"); } };
}

// ---------- trusted devices (the owner) ----------
const day = t => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const sampleDevices = () => [{ id: "sample", name: deviceName(), at: Date.now() - 4 * 864e5, used: Date.now(), until: Date.now() + 26 * 864e5, here: true }, { id: "s2", name: "Chrome on Android", at: Date.now() - 20 * 864e5, used: Date.now() - 2 * 864e5, until: Date.now() + 10 * 864e5 }];
export async function devicesCard(box) {
  const sample = !!fb.db.demo, again = () => devicesCard(box), head = '<div class="card-head"><h3><i class="fa-solid fa-laptop" style="color:var(--brand)" aria-hidden="true"></i> Trusted devices</h3><p class="muted small" style="margin:4px 0 0">On these, the admin locks when you\'re away and asks for your password or Google, without a code, for up to 30 days. Changing who has access still needs a code.</p></div>';
  box.innerHTML = `${head}<p class="muted small">Loading…</p>`; let list;
  try { list = sample ? sampleDevices() : (await adminApi(fb, "devices", { device: device() }, true)).devices; } catch (e) { box.innerHTML = `${head}<p class="muted small">The list couldn't be loaded. ${esc(e.message)}</p>`; return; }
  const here = list.some(d => d.here), on = !sample && enrolled(fb, fb.auth.currentUser); if (!here && !sample && trusted()) forgetTrust();
  box.innerHTML = `${head}${list.map(d => `<div class="fx-cost"><span class="grow"><b>${esc(d.name)}</b>${d.here ? ' <span class="status published">This device</span>' : ""}<small>Trusted ${day(d.at)} · last used ${day(d.used)} · until ${day(d.until)}</small></span><button type="button" class="btn btn-ghost btn-sm danger" data-drop="${esc(d.id)}">Remove<span class="sr-only">: ${esc(d.name)}</span></button></div>`).join("") || '<p class="muted small">No trusted devices.</p>'}
    <div class="btn-row" style="margin-top:14px">${!here && on ? '<button type="button" class="btn btn-primary btn-sm" data-trust>Trust this device</button>' : ""}${here ? '<button type="button" class="btn btn-ghost btn-sm" data-lock>Lock now</button>' : ""}</div>
    <p class="muted small" style="margin:14px 0 0">Trust only your own devices, each with its own screen lock. Removing one signs you out everywhere, because Firebase can't end one device's sign-in alone. A page that's already open elsewhere can keep reading for up to an hour.</p>`;
  $("[data-trust]", box)?.addEventListener("click", async () => { try { if (!await confirmIdentity("Confirm it's you to trust this device.")) return; await trustThis(fb); toast("This device is trusted for 30 days"); again(); } catch (e) { if (e.code !== "auth/popup-closed-by-user") toast(codeError(e), "error"); } });
  $("[data-lock]", box)?.addEventListener("click", async () => { if (!sample) return dispatchEvent(new Event("pj:lock")); await trustThis(fb); await lockScreen(fb, { out: () => { }, why: "This is the lock screen on a trusted device. In the sample, any password opens it." }); forgetTrust(); });
  box.querySelectorAll("[data-drop]").forEach(b => b.onclick = async () => {
    const d = list.find(x => x.id === b.dataset.drop); if (!await confirmDialog(`Remove ${d.name}? You'll be signed out on every device, this one included, and sign in again with a code.`, { title: "Remove a trusted device", ok: "Remove and sign out" })) return; if (sample) return toast("In the sample admin nothing is removed.", "info");
    try { await adminApi(fb, "trust-remove", { id: d.id }, true); forgetTrust(); await fb.signOut(fb.auth); location.reload(); } catch (e) { toast(codeError(e), "error"); }
  });
}

export async function rulesCard(box) {
  if (!state.access.owner) return;
  const s = await loadSecurity(), u = fb.auth.currentUser, ready = !fb.db.demo && await usedCode(u).catch(() => false);
  box.innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-user-lock" style="color:var(--brand)" aria-hidden="true"></i> Sign-in security</h3><p>These apply to every admin.</p></div>
    <form id="sec-form" novalidate>
      <label class="switch"><input type="checkbox" id="sec-mfa" ${s.requireMfa ? "checked" : ""} ${ready || s.requireMfa ? "" : "disabled"}><span class="track"></span>Require two-step sign-in for every admin</label>
      <p class="muted small" style="margin:6px 0 16px">${ready || s.requireMfa ? "Admins who haven't set it up are asked to at their next sign-in, and see nothing until they do." : 'First set it up for yourself in <a href="#/account">My account</a>, then sign out and in again with a code. This stops you locking yourself out.'}</p>
      <div class="f"><label for="sec-idle">Sign out after this many minutes without activity</label><input id="sec-idle" class="input" type="number" min="5" max="480" step="1" style="max-width:140px" value="${idleMinutes(s.idleMinutes ?? DEFAULT_IDLE)}"><span class="help">From 5 to 480. A warning shows for the last minute.</span></div>
      <button class="btn btn-primary btn-sm" type="submit" style="margin-top:14px"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save</button>
    </form>`;
  $("#sec-form", box).addEventListener("submit", async e => {
    e.preventDefault();
    const n = Number($("#sec-idle", box).value), requireMfa = $("#sec-mfa", box).checked;
    if (!Number.isInteger(n) || n < 5 || n > 480) return toast("Enter a whole number from 5 to 480.", "error");
    if (requireMfa && !s.requireMfa && !await confirmDialog("Require two-step sign-in? Every admin, including you, will need a code from their app to sign in. Have you saved your recovery codes away from your phone? Without your phone and the codes you would be locked out.", { title: "Require two-step sign-in", ok: "Require it", danger: false })) return;
    try { await fb.setDoc(fb.doc(fb.db, "private", "security"), { requireMfa, idleMinutes: n, updatedAt: fb.serverTimestamp(), updatedBy: state.user.email }); setIdle(n); toast("Sign-in security saved"); rulesCard(box); }
    catch (err) { toast(err.message, "error"); }
  });
}
