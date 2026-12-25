// What ProfJero Assistant knows, as plain text. Public information only.
import { currentFacts } from "./_lib/assistant-facts.js";

export async function onRequestGet() {
  try { return new Response(await currentFacts(), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300", "x-robots-tag": "noindex" } }); }
  catch { return new Response("Facts are unavailable right now.", { status: 503, headers: { "cache-control": "no-store" } }); }
}
