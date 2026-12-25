// ProfJero Assistant for PREVIEW addresses only, so new instructions can be tried without
// touching the live Worker (workers/chat-api). Same code, same facts.
import worker from "../../../../workers/chat-api/src/index.js";
import { currentFacts } from "../_lib/assistant-facts.js";

let facts, until = 0;
export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  if (!/^[a-z0-9-]+\.profjerohub\.pages\.dev$/.test(url.hostname)) return new Response("Not found", { status: 404 });
  if (until < Date.now()) try { facts = await currentFacts(); until = Date.now() + 30 * 60_000; } catch { /* use the last copy */ }
  if (!facts) return Response.json({ error: "The assistant can't read the website's information right now. Please request a human reply." }, { status: 503 });
  return worker.fetch(new Request(`${url.origin}/api/chat`, request), { AI: env.AI, PREVIEW: "1", FACTS: facts });
}
