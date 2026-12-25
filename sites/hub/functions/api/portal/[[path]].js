// Online payments and SMS for the client portal: /api/portal/… (code in workers/portal-api).
import { handle } from "../../../../../workers/portal-api/src/index.js";

export function onRequest({ request, env, params, waitUntil }) {
  const LIVE = new URL(request.url).hostname === "profjerohub.pages.dev";
  return handle(request, { ...env, LIVE }, [].concat(params.path || []).join("/"), p => waitUntil(p));
}
