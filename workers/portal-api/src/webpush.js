// Standard Web Push with WebCrypto only: the text is encrypted for one device (RFC 8291), and each request is
// signed with our own key (VAPID, RFC 8292). Google, Apple, Mozilla or Microsoft deliver it but can't read it.
// The key is one secret, PUSH_KEY = "<public>.<private>", made in the admin under Alerts.
const enc = new TextEncoder();
export const b64 = b => { let s = ""; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export const unb64 = s => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const join = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { out.set(x, i); i += x.length; } return out; };

/** { pub, d } or null when the secret is missing or was pasted incompletely. */
export function readKey(secret) {
  const [pub, d, more] = String(secret || "").trim().split(".");
  try { return !more && unb64(pub).length === 65 && unb64(pub)[0] === 4 && unb64(d).length === 32 ? { pub, d } : null; } catch { return null; }
}

/** Only the real push services, so nobody can make the Hub send requests anywhere else. */
export function goodEndpoint(url) {
  try {
    const u = new URL(url), h = u.hostname;
    return u.protocol === "https:" && !u.port && !u.username && String(url).length <= 1000 &&
      (h === "fcm.googleapis.com" || h.endsWith(".push.apple.com") || h.endsWith(".push.services.mozilla.com") || h.endsWith(".notify.windows.com"));
  } catch { return false; }
}
export function goodKeys(p256dh, auth) { try { const p = unb64(p256dh); return p.length === 65 && p[0] === 4 && unb64(auth).length === 16; } catch { return false; } }

const hkdf = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), len * 8));

export async function encrypt(text, { p256dh, auth }) {
  const theirs = unb64(p256dh), salt = crypto.getRandomValues(new Uint8Array(16));
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []) }, pair.privateKey, 256));
  const ikm = await hkdf(unb64(auth), shared, join(enc.encode("WebPush: info\0"), theirs, ours), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]), join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), ours, sealed);   // salt, record size 4096, key length, key, text
}

const signed = new Map();   // one signature per push service lasts 12 hours
async function vapid(origin, key, contact, t) {
  const id = `${key.pub} ${origin}`, old = signed.get(id); if (old && old.exp > t + 36e5) return old.value;
  const p = unb64(key.pub), exp = t + 12 * 36e5, part = o => b64(enc.encode(JSON.stringify(o)));
  const k = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: b64(p.slice(1, 33)), y: b64(p.slice(33)), d: key.d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: origin, exp: Math.floor(exp / 1000), sub: `mailto:${contact}` })}`;
  const value = `vapid t=${head}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, enc.encode(head)))}, k=${key.pub}`;
  signed.set(id, { exp, value }); return value;
}

/** "sent" (the push service took it), "gone" (this device no longer has push) or "failed" (worth another try). */
export async function sendPush(env, key, device, message) {
  if (!goodEndpoint(device.endpoint)) return "gone";
  try {
    const r = await (env.PUSH_FETCH || fetch)(device.endpoint, { method: "POST", redirect: "manual", body: await encrypt(JSON.stringify(message), device),
      headers: { "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "86400", urgency: "high", authorization: await vapid(new URL(device.endpoint).origin, key, env.CONTACT_EMAIL, Date.now()) } });
    if (r.ok) return "sent";
    if (r.status === 404 || r.status === 410) return "gone";
    console.error("[push]", r.status, (await r.text().catch(() => "")).slice(0, 200)); return "failed";
  } catch (e) { console.error("[push]", e.message); return "failed"; }
}
