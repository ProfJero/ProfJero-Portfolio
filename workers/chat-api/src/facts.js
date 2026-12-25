// The only facts ProfJero Assistant may use. The Hub site writes them from its public data
// (sites/hub/functions/assistant-facts.js); the browser never supplies them.
let cache = null;

/** Read again every 30 minutes. If the site is unreachable, the last copy is used. */
export async function getFacts(url) {
  if (cache && cache.until > Date.now()) return cache.text;
  try {
    const r = await fetch(url), text = await r.text();
    if (!r.ok || !text.startsWith("ABOUT")) throw new Error(`facts ${r.status}`);
    cache = { text: text.slice(0, 30000), until: Date.now() + 30 * 60_000 };
  } catch (e) { if (!cache) throw e; cache.until = Date.now() + 60_000; }
  return cache.text;
}
