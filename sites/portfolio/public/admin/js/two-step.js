// Two-step sign-in with an authenticator app (TOTP), recovery codes and sign-in limits.
// Firebase checks the codes. The Hub's server (workers/portal-api/src/admin.js) keeps the recovery
// codes, only as fingerprints, and counts failed sign-ins.
import { PORTAL_API_URL } from "/assets/js/config.js";
import { esc } from "/assets/js/utils.js";
import qrcode from "./vendor/qrcode.js";

const NEEDS_CODE = "auth/multi-factor-auth-required";
export const needsCode = e => e?.code === NEEDS_CODE;
const digits = v => String(v || "").replace(/\D/g, "");

export function codeError(e) {
  return ({
    "auth/invalid-verification-code": "That code isn't right. Wait for the next one and try again.", "auth/code-expired": "That code has expired. Enter the newest one.",
    "auth/totp-challenge-timeout": "This took too long. Please sign in again.", "auth/too-many-requests": "Too many attempts. Please wait a few minutes.",
    "auth/operation-not-allowed": "Two-step sign-in isn't switched on in Firebase yet. See “Two-step sign-in” in ADMIN-GUIDE.md.",
    "auth/unverified-email": "Verify your email address first, then set up two-step sign-in.", "auth/requires-recent-login": "For your safety, sign out and in again first."
  })[e?.code] || e?.message || "Something went wrong. Please try again.";
}

/** Finishes a sign-in (or an "is it you?" check) with a code from the app. */
export async function finishWithCode(fb, error, code) {
  const r = fb.getMultiFactorResolver(fb.auth, error), hint = r.hints.find(h => h.factorId === fb.TotpMultiFactorGenerator.FACTOR_ID) || r.hints[0];
  return r.resolveSignIn(fb.TotpMultiFactorGenerator.assertionForSignIn(hint.uid, digits(code)));
}

// core.js supplies the dialog that asks for a code when an identity check needs one.
let ask = async () => null;
export const askCodeWith = f => { ask = f; };
export function withSecondStep(fb) {
  const retry = fn => async (...a) => { try { return await fn(...a); } catch (e) { if (!needsCode(e)) throw e; const done = await ask(code => finishWithCode(fb, e, code)); if (!done) throw Object.assign(new Error("Cancelled"), { code: "auth/popup-closed-by-user" }); return done; } };
  return { ...fb, reauthenticateWithCredential: retry(fb.reauthenticateWithCredential), reauthenticateWithPopup: retry(fb.reauthenticateWithPopup) };
}

export async function adminApi(fb, path, body = {}, signedIn = false) {
  const headers = { "content-type": "application/json" };
  if (signedIn) headers.authorization = `Bearer ${await fb.auth.currentUser.getIdToken(true)}`;
  const r = await fetch(`${PORTAL_API_URL}/admin/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || "The server couldn't be reached. Please try again."), { wait: d.wait, status: r.status, data: d });
  return d;
}

export const enrolled = (fb, u) => fb.multiFactor ? fb.multiFactor(u).enrolledFactors.length > 0 : false;
/** Did this sign-in use the second step? */
export const usedCode = async u => !!(await u.getIdTokenResult?.())?.signInSecondFactor;

const qrSvg = text => { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); };

const sample = { secretKey: "SAMPLEKEYONLYNOTAREALONE22222222", generateQrCodeUrl: (who, app) => `otpauth://totp/${encodeURIComponent(`${app}:sample`)}?secret=SAMPLEKEYONLYNOTAREALONE22222222&issuer=${encodeURIComponent(app)}` };
/** Firebase may allow only one authenticator at a time; these are its answers when there already is one. */
const oneOnly = e => ["auth/second-factor-already-in-use", "auth/maximum-second-factor-count-exceeded"].includes(e?.code) || /SECOND_FACTOR_EXISTS|SECOND_FACTOR_LIMIT/.test(e?.message || "");

/**
 * Draws the set-up steps into `box`. Calls done() once the recovery codes have been saved. `again` replaces an
 * authenticator that still works: the new one is added and tested first, and only then is the old one removed.
 * `full()` is called if Firebase refuses a second one, before anything has changed.
 */
export async function setUp(fb, box, { done, cancel, again = false, full } = {}) {
  const u = fb.auth.currentUser, demo = !!fb.db.demo;
  box.innerHTML = '<p class="muted">Preparing…</p>';
  let secret;
  try { secret = demo ? sample : await fb.TotpMultiFactorGenerator.generateSecret(await fb.multiFactor(u).getSession()); }
  catch (e) { if (again && oneOnly(e)) return full(); box.innerHTML = `<div class="callout warn"><i class="fa-solid fa-triangle-exclamation"></i><div>${esc(codeError(e))}</div></div>${cancel ? '<button type="button" class="btn btn-ghost btn-sm" data-cancel style="margin-top:14px">Close</button>' : ""}`; box.querySelector("[data-cancel]")?.addEventListener("click", cancel); return; }
  const uri = secret.generateQrCodeUrl(u.email, "ProfJero Admin");
  box.innerHTML = `${again ? '<p class="small"><b>Your old authenticator keeps working until you finish.</b> Then delete its old “ProfJero Admin” entry, because those codes stop working.</p>' : ""}<ol class="two-steps">
      <li>Open an authenticator app. Any standard one works, for example Google Authenticator, Microsoft Authenticator, Ente Auth or KeePassXC.</li>
      <li>Add an account and scan this code.<div class="two-qr" role="img" aria-label="QR code for your authenticator app">${qrSvg(uri)}</div>
        <span class="small muted">Can't scan it? <a href="${esc(uri)}">Open the app on this device</a>, or enter this key: <code class="k two-key">${esc(secret.secretKey.replace(/(.{4})/g, "$1 ").trim())}</code> <button type="button" class="btn btn-ghost btn-sm" data-key>Copy key</button></span></li>
      <li><b>Want codes on a second device too?</b> Add it now: scan the same QR code, or enter the same key, in the second app. Both then show the same codes. The QR code and key are shown only here. Keep the key as private as a password.</li>
      <li><label for="two-new">Enter the 6-digit code the app shows.</label><input id="two-new" class="input two-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"></li>
    </ol>
    <p class="form-msg" role="alert"></p>
    <div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-on>${again ? "Use the new authenticator" : "Turn on two-step sign-in"}</button>${cancel ? '<button type="button" class="btn btn-ghost btn-sm" data-cancel>Cancel</button>' : ""}</div>`;
  box.querySelector("[data-cancel]")?.addEventListener("click", cancel);
  box.querySelector("[data-key]").onclick = async e => { const b = e.currentTarget; try { await navigator.clipboard.writeText(secret.secretKey); b.textContent = "Copied"; } catch { b.textContent = "Select the key and copy it"; } };
  const input = box.querySelector("#two-new"), btn = box.querySelector("[data-on]"), msg = box.querySelector(".form-msg");
  input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); btn.click(); } });
  btn.addEventListener("click", async () => {
    if (digits(input.value).length !== 6) { msg.textContent = "Enter the 6-digit code from the app."; msg.className = "form-msg error"; return input.focus(); }
    btn.disabled = true; msg.textContent = "";
    if (demo) return showCodes(fb, box, done);
    const old = again ? [...fb.multiFactor(u).enrolledFactors] : [];
    try { if (again) await adminApi(fb, "again", {}, true); await fb.multiFactor(u).enroll(fb.TotpMultiFactorGenerator.assertionForEnrollment(secret, digits(input.value)), "Authenticator app"); }
    catch (e) { if (again && oneOnly(e)) return full(); btn.disabled = false; msg.textContent = codeError(e); msg.className = "form-msg error"; return input.select(); }
    // The new one works, so the old one goes. If that fails, both work and it can be tried again.
    for (const f of old) try { await fb.multiFactor(u).unenroll(f); } catch (e) { console.error("[two-step] the old authenticator stayed:", e.code); if (e.code === "auth/user-token-expired") return location.reload(); }
    await showCodes(fb, box, done);
  });
}

/** Makes ten new recovery codes (older ones stop working) and shows them once. */
export async function showCodes(fb, box, done) {
  box.innerHTML = '<p class="muted">Making your recovery codes…</p>';
  let codes;
  try { ({ codes } = fb.db.demo ? { codes: Array.from({ length: 10 }, (_, i) => `SAMP-LE${i}X-CODE`) } : await adminApi(fb, "codes", {}, true)); }
  catch (e) {
    box.innerHTML = `<div class="callout warn"><i class="fa-solid fa-triangle-exclamation"></i><div>Your recovery codes couldn't be made: ${esc(e.message)}</div></div><div class="btn-row" style="margin-top:14px"><button type="button" class="btn btn-primary btn-sm" data-retry>Try again</button><button type="button" class="btn btn-ghost btn-sm" data-later>Do this later</button></div>`;
    box.querySelector("[data-retry]").onclick = () => showCodes(fb, box, done); box.querySelector("[data-later]").onclick = () => done?.(false); return;
  }
  const text = `ProfJero Admin recovery codes for ${fb.auth.currentUser.email}\nMade ${new Date().toLocaleDateString("en-GB")}. If you lose your authenticator: sign in, choose “Lost your phone?” and enter one code. It removes the old authenticator and cancels all ten codes, then you set up a new one.\n\n${codes.join("\n")}\n`;
  box.innerHTML = `<h4 style="margin-top:0">Save your recovery codes</h4><p class="small">If you lose your authenticator, one of these codes lets you remove it and set up a new one. <b>They are shown only once</b>, and older ones no longer work. Keep them somewhere safe, away from your phone.</p>
    <ul class="two-codes">${codes.map(c => `<li><code>${esc(c)}</code></li>`).join("")}</ul>
    <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-copy><i class="fa-regular fa-copy"></i> Copy</button><button type="button" class="btn btn-ghost btn-sm" data-save><i class="fa-solid fa-download"></i> Download</button></div>
    <label class="two-ok"><input type="checkbox"> I've saved my recovery codes</label><button type="button" class="btn btn-primary btn-sm" data-done disabled>Finish</button>`;
  const q = s => box.querySelector(s);
  q("[data-copy]").onclick = async e => { await navigator.clipboard.writeText(text); e.target.closest("button").textContent = "Copied"; };
  q("[data-save]").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = "profjero-admin-recovery-codes.txt"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  q(".two-ok input").onchange = e => { q("[data-done]").disabled = !e.target.checked; };
  q("[data-done]").onclick = () => done?.(true);
}
