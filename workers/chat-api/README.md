# ProfJero Chat API (Cloudflare Workers)

This Worker replaces Firebase Cloud Functions for the public AI chat. Firestore remains the conversation store and Firebase Authentication remains unchanged.

## Deploy

Cloudflare Workers Builds deploys this Worker from `main` whenever a file in `workers/chat-api/` changes.

| Setting | Value |
|---|---|
| Worker name | `profjero-chat-api` (must match `wrangler.toml`) |
| Root directory | `workers/chat-api` |
| Build command | none |
| Deploy command | `npx wrangler@4 deploy` |
| Build watch paths | `workers/chat-api/*` |

- The Worker needs no secrets. `wrangler.toml` sets the Workers AI binding `AI` and the variable `FACTS_URL`, so change them there: a deploy removes plain variables added in the dashboard.
- The website finds the Worker through `CHAT_API_URL` in `shared/assets/js/config.js`, used by both the Portfolio and Hub.
- `src/index.js` allows only the two production sites. The Hub preview runs its own copy (`sites/hub/functions/api/assistant.js`).
- To deploy by hand, run `npx wrangler@4 deploy` in this folder.

## Important

- The first deploy is not complete until the AI binding is available and the frontend API URL points to the deployed Worker.
- Worker AI usage is subject to Cloudflare account availability, limits and billing.
- Do not put provider secrets in browser JavaScript.
