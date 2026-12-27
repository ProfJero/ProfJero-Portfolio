// The Paystack calls the portal needs. All amounts are in pesewas (GH₵ 1 = 100).
const BASE = "https://api.paystack.co";
const enc = new TextEncoder();

/** Paystack signs each webhook: HMAC-SHA512 of the raw body with the secret key, as hex. */
export async function validSignature(raw, signature, secret) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const hex = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(raw)))].map(b => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== String(signature || "").length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

const call = async (env, path, init = {}) => {
  const r = await (env.FETCH || fetch)(BASE + path, { ...init, headers: { authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, "content-type": "application/json" }, signal: AbortSignal.timeout(15_000) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

export async function initialize(env, args) {
  const { status, body } = await call(env, "/transaction/initialize", { method: "POST", body: JSON.stringify(args) });
  if (!body?.status || !body.data?.authorization_url) throw new Error(`Paystack initialize ${status}: ${String(body?.message || "").slice(0, 160)}`);
  return body.data.authorization_url;
}

/** What Paystack says about a payment: its data, or null when it has no record of it. Throws when Paystack can't say. */
export async function verify(env, reference) {
  const { status, body } = await call(env, `/transaction/verify/${encodeURIComponent(reference)}`);
  if ((status === 400 || status === 404) && /not\s*found/i.test(body?.message || "")) return null;
  if (!body?.status || !body.data) throw new Error(`Paystack verify ${status}: ${String(body?.message || "").slice(0, 160)}`);
  return body.data;
}

/** Every refund Paystack has for one of its transactions (`id` is Paystack's own number, from verify). */
export async function listRefunds(env, id) {
  const { status, body } = await call(env, `/refund?transaction=${encodeURIComponent(id)}&perPage=100`);
  if (!body?.status || !Array.isArray(body.data)) throw new Error(`Paystack refunds ${status}: ${String(body?.message || "").slice(0, 160)}`);
  return body.data.filter(x => String(x.transaction?.id ?? x.transaction) === String(id));
}
