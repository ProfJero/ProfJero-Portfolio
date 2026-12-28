// Which kind of address is this? Preview deployments (https://<branch>.profjerohub.pages.dev)
// and localhost can open the client portal with a test account that never touches the real
// database: add ?demo=1 to /portal/. The admin has a sample version too: /admin/?demo=1. The live
// sites can't.
import { SITE_ID } from "./site.js";

const host = globalThis.location?.hostname || "";
export const IS_LOCAL = ["localhost", "127.0.0.1"].includes(host);
export const IS_PREVIEW = IS_LOCAL || /\.(profjerohub|profjero)\.pages\.dev$/.test(host);
export const CAN_DEMO = IS_PREVIEW && (SITE_ID === "hub" || /^\/admin(\/|$)/.test(globalThis.location?.pathname || ""));

try { if (CAN_DEMO && new URLSearchParams(location.search).has("demo")) localStorage.setItem("pj_demo", "1"); } catch { }
export const isDemo = () => { try { return CAN_DEMO && localStorage.getItem("pj_demo") === "1"; } catch { return false; } };
export const startDemo = () => { localStorage.setItem("pj_demo", "1"); location.reload(); };
