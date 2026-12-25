// Fills the Hub's pages with live Firestore content on the server, so visitors never see
// placeholder content first and search engines get the current data.
// Imports from dist/ because the build puts the shared and Hub modules together there
// (Cloudflare runs the build before it bundles these functions).
import { getDoc, listDocs, publishedPosts } from "../../../portfolio/functions/_lib/firestore.js";
import * as R from "../../dist/assets/js/hub-render.js";
import { DEFAULT_SETTINGS, DEFAULT_STUDIOS, DEFAULT_TESTIMONIALS, DEFAULT_PRODUCTS, PRODUCT_CATEGORIES } from "../../dist/assets/js/defaults.js";
import { HUB_SETTINGS } from "../../dist/assets/js/hub-defaults.js";
import { withContact } from "../../dist/assets/js/contact.js";
import { hubSettings, hubCollection } from "../../dist/assets/js/content-fixes.js";
import { img, readingTime } from "../../dist/assets/js/utils.js";

const FRESH = 120e3;       // read the database at most this often
const KEEP = 86400;        // seconds an older copy may stand in while a new one loads
const PATIENCE = 3000;     // longest a visitor waits for the database when there is no copy yet

const memory = new Map();
const wait = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), ms))]);

/** The latest copy straight away, refreshed in the background once it is old. Undefined if there is none in time. */
async function live(ctx, name, load) {
  const req = new Request(`https://cache.profjerohub.internal/${name}`);
  let copy = memory.get(name);
  if (!copy || Date.now() - copy.at > FRESH) {
    try { const hit = await caches.default.match(req); if (hit) { const c = await hit.json(); if (!copy || c.at > copy.at) copy = c; } } catch { /* no cache */ }
  }
  if (copy && Date.now() - copy.at < FRESH) { memory.set(name, copy); return copy.value; }
  const refresh = (async () => {
    const value = await load();
    const fresh = { at: Date.now(), value };
    memory.set(name, fresh);
    await caches.default.put(req, new Response(JSON.stringify(fresh), { headers: { "cache-control": `public, max-age=${KEEP}` } })).catch(() => {});
    return value;
  })();
  ctx.waitUntil(refresh.catch(() => {}));
  if (copy) return copy.value;
  try { return await wait(refresh, PATIENCE); } catch { return undefined; }
}

const get = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);
const text = v => typeof v === "string" && v;
const json = v => JSON.stringify(v).replace(/</g, "\\u003c");

function heroStyle(url, overlay) {
  const out = [];
  if (url && !/\/assets\/img\/hub\/hero-wall\.webp$/.test(url)) out.push(`--hero-bg:url('${img(url, 1920)}')`, `--hero-bg-sm:url('${img(url, 900)}')`);
  if (overlay !== undefined) out.push(`--hero-overlay:${Math.min(1, Math.max(0, Number(overlay) / 100))}`);
  return out.join(";");
}

/** Handler for one page: "home", "work" or a studio id. */
export const hubPage = page => async context => {
  const asset = await context.env.ASSETS.fetch(context.request);
  if (!asset.ok || !(asset.headers.get("content-type") || "").includes("text/html")) return asset;
  try {
    const studioId = page === "home" || page === "work" ? null : page;
    const home = page === "home";
    const load = {
      site: () => live(context, "site", () => getDoc("settings/site")),
      hub: () => home ? live(context, "hub", () => getDoc("settings/hub")) : null,
      studios: () => live(context, "studios", () => listDocs("studios")),
      projects: () => live(context, "projects", () => listDocs("projects")),
      testimonials: () => home ? live(context, "testimonials", () => listDocs("testimonials")) : null,
      products: () => home || page === "creative-studio" ? live(context, "products", () => listDocs("products")) : null,
      posts: () => home ? live(context, "posts", publishedPosts) : null
    };
    const names = Object.keys(load);
    const got = Object.fromEntries(await Promise.all(names.map(async n => [n, await load[n]()])));
    // null: not used on this page, or nothing saved yet, so the defaults are right. undefined: not loaded in time.
    const have = new Set(names.filter(n => got[n] !== undefined && (n !== "projects" || got[n]?.length)));
    const list = (n, fallback) => hubCollection(n, got[n]?.length ? got[n] : [...fallback]);

    const site = withContact({ ...DEFAULT_SETTINGS, ...got.site, socials: { ...DEFAULT_SETTINGS.socials, ...got.site?.socials } });
    const hub = { ...HUB_SETTINGS, ...hubSettings(got.hub) };
    const studios = R.mergeStudios(list("studios", DEFAULT_STUDIOS), DEFAULT_STUDIOS);
    const projects = list("projects", []);
    const posts = (got.posts || []).filter(p => !p.sites || p.sites.includes("hub"))
      .map(p => ({ views: 0, likes: 0, commentCount: 0, tags: [], ...p, slug: p.slug || p.id, readingTime: p.readingTime || readingTime(p.content || "") }));

    let rw = new HTMLRewriter().on("html", { element(el) { el.setAttribute("data-ssr", [...have].join(" ")); } });
    const fill = (sel, html) => { rw = rw.on(sel, { element(el) { el.setInnerContent(html, { html: true }); } }); };
    const sections = R.pageSections(page, studioId, { site, hub, studios, projects, posts, testimonials: list("testimonials", DEFAULT_TESTIMONIALS), products: list("products", DEFAULT_PRODUCTS), categories: PRODUCT_CATEGORIES });
    for (const [id, needs, html] of sections) if (needs.every(n => have.has(n))) fill(`#${id}`, html);

    rw = rw.on("[data-h]", { element(el) { const v = hub[el.getAttribute("data-h")]; if (text(v)) el.setInnerContent(v); } })
      .on('[data-s="location"]', { element(el) { if (text(site.location)) el.setInnerContent(site.location); } });
    if (home) rw = rw.on("#home", { element(el) { el.setAttribute("style", heroStyle(hub.heroBackground, hub.heroOverlay)); } });

    const studio = studios.find(s => s.id === studioId);
    if (studio) {
      rw = rw.on("[data-sf]", { element(el) { const v = get(studio, el.getAttribute("data-sf")); if (text(v)) el.setInnerContent(v); } });
      if (studio.heroImage) rw = rw.on("#home.hero-water", { element(el) { el.setAttribute("style", `${el.getAttribute("style") || ""};${heroStyle(studio.heroImage)}`); } });
    }
    if (have.has("projects")) {
      const mine = studioId ? R.studioProjects(projects, studioId) : projects;
      if (studioId && mine.length) rw = rw.on("#work", { element(el) { el.removeAttribute("hidden"); } });
      rw = rw.on("#main", { element(el) { el.append(`<script type="application/json" id="live-projects">${json(mine)}</script>`, { html: true }); } });
    }
    const res = rw.transform(asset);
    const headers = new Headers(res.headers);
    headers.set("cache-control", "public, max-age=0, must-revalidate");
    headers.delete("etag"); // the page changes with the database, not only with each deployment
    return new Response(res.body, { status: 200, headers });
  } catch {
    return context.env.ASSETS.fetch(context.request);
  }
};
