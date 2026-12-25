import { getFacts } from "./facts.js";
import { INSTRUCTIONS } from "./instructions.js";
import { check } from "./guard.js";

const ALLOWED_ORIGINS = new Set([
  "https://profjero.pages.dev",
  "https://profjerohub.pages.dev",
]);

// Preview addresses may use only the preview copy of this Worker (sites/hub/functions/api/assistant.js).
const PREVIEW = /^https:\/\/[a-z0-9-]+\.(?:profjerohub|profjero)\.pages\.dev$|^http:\/\/localhost:\d+$/;
const allowed = (origin, env) => ALLOWED_ORIGINS.has(origin) || (env.PREVIEW === "1" && PREVIEW.test(origin));

const json = (body, status = 200, origin = "") => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "vary": "Origin",
  },
});

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const corsOrigin = allowed(origin, env) ? origin : "";
    if (request.method === "OPTIONS") {
      if (!corsOrigin) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: {
        "access-control-allow-origin": corsOrigin,
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type",
        "access-control-max-age": "86400",
        "vary": "Origin",
      }});
    }
    const url = new URL(request.url);
    if (url.pathname !== "/api/chat" || request.method !== "POST") return json({ error: "Not found" }, 404, corsOrigin);
    if (!corsOrigin) return json({ error: "Origin is not allowed" }, 403, "");
    if (!env.AI) return json({ error: "Cloudflare Workers AI is not configured. Bind the AI resource in this Worker." }, 503, corsOrigin);

    let body;
    try { body = await request.json(); } catch { return json({ error: "Send a valid JSON body." }, 400, corsOrigin); }
    const message = String(body?.message || "").trim().slice(0, 2000);
    if (!message) return json({ error: "A message is required." }, 400, corsOrigin);
    const history = Array.isArray(body?.history) ? body.history.slice(-8).map(m => ({
      role: m?.role === "assistant" ? "assistant" : "user",
      content: String(m?.content || "").slice(0, 1200),
    })) : [];

    let facts;
    try { facts = env.FACTS || await getFacts(env.FACTS_URL); } catch { return json({ error: "The assistant can't read the website's information right now. Please request a human reply." }, 503, corsOrigin); }
    const system = `${INSTRUCTIONS}\n\nFACTS\n${facts}`;

    try {
      const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: [
          { role: "system", content: system },
          ...history,
          { role: "user", content: message },
        ],
        max_tokens: 350,
        temperature: 0.1,
      });
      const answer = String(result?.response || result?.choices?.[0]?.message?.content || "").trim();
      if (!answer) return json({ error: "The AI returned an empty response. Please try again or request a human reply." }, 502, corsOrigin);
      const checked = check(answer, facts, message);
      if (checked.blocked.length) console.warn("reply replaced:", checked.blocked.join(", "));
      return json({ answer: checked.answer, handoff: checked.handoff, assistant: "ProfJero Assistant", ...(env.PREVIEW === "1" ? { blocked: checked.blocked, draft: answer } : {}) }, 200, corsOrigin);
    } catch (error) {
      return json({ error: "The AI service is temporarily unavailable. Please try again or request a human reply." }, 502, corsOrigin);
    }
  },
};
