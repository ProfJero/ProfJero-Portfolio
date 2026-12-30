// The two security cards: "Two-step sign-in" (My account) and "Sign-in rules" (Settings, the owner).
import { $, fb, esc, toast, state, confirmDialog, confirmIdentity } from "../core.js";
import { enrolled, usedCode, setUp, showCodes, codeError } from "../two-step.js";
import { idleMinutes, setIdle, DEFAULT_IDLE } from "../idle.js";

export async function loadSecurity() {
  try { const s = await fb.getDoc(fb.doc(fb.db, "private", "security")); return s.exists() ? s.data() : {}; } catch { return {}; }
}

export async function twoStepCard(box) {
  const u = fb.auth.currentUser, sample = !!fb.db.demo, on = !sample && enrolled(fb, u), required = (await loadSecurity()).requireMfa === true;
  const again = () => twoStepCard(box);
  box.innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-shield-halved" style="color:var(--brand)" aria-hidden="true"></i> Two-step sign-in</h3><p class="muted small" style="margin:4px 0 0">After your password or Google, you also enter a code from an app on your phone. A stolen password alone can't open the admin.</p></div>
    <div data-two><p><b class="${on ? "two-on" : ""}">${on ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> On' : "Off"}</b>${required ? " · required for every admin" : ""}</p>
    <div class="btn-row">${on ? `<button type="button" class="btn btn-ghost btn-sm" data-codes>New recovery codes</button>${required ? "" : '<button type="button" class="btn btn-ghost btn-sm danger" data-off>Turn off</button>'}` : `<button type="button" class="btn btn-primary btn-sm" data-setup ${sample ? "disabled" : ""}>Set up two-step sign-in</button>`}</div>${sample ? '<p class="muted small">Not available in the sample admin.</p>' : ""}</div>
    <div class="callout warn" style="margin-top:14px"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><div><b>Keep your recovery codes on paper or in a password manager, not only on your phone.</b> ${state.access.owner ? "If you lose both your phone and the codes, you're locked out of the admin, Finance included, until you remove the second step in the Firebase console with your Google account." : "If you lose both your phone and the codes, only the owner can let you back in."}</div></div>`;
  const area = box.querySelector("[data-two]");
  box.querySelector("[data-setup]")?.addEventListener("click", () => setUp(fb, area, { done: saved => { toast(saved ? "Two-step sign-in is on" : "It's on. Make your recovery codes soon."); again(); }, cancel: again }));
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
