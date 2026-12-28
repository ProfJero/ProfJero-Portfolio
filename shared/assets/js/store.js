// Client-side data access with graceful fallbacks to bundled defaults, so the
// site always renders even before Firestore is populated or when offline.
import { DEFAULT_SETTINGS, DEFAULT_SKILLS, DEFAULT_STUDIOS, DEFAULT_PROJECTS, DEFAULT_TESTIMONIALS, DEFAULT_EXPERIENCE, DEFAULT_TEAM, DEFAULT_PRODUCTS } from "./defaults.js";
import { SITE } from "./config.js";
import { isDemo, IS_PREVIEW } from "./preview.js";
import { portfolioSettings, portfolioCollection } from "./portfolio.js";
import { withContact } from "./contact.js";
import { hubSettings, hubCollection } from "./content-fixes.js";
import { SEED_POSTS } from "./seed-posts.js";
import { readingTime } from "./utils.js";

export const DEFAULTS = {
  skills: DEFAULT_SKILLS, studios: DEFAULT_STUDIOS, projects: DEFAULT_PROJECTS,
  testimonials: DEFAULT_TESTIMONIALS, experience: DEFAULT_EXPERIENCE, team: DEFAULT_TEAM, products: DEFAULT_PRODUCTS
};

let fb; // lazily imported firebase module
export async function firebase() {
  if (!fb) fb = isDemo() ? await import("./demo-db.js") : await import("./firebase.js");
  return fb;
}

/** Deep-merges saved settings over defaults so newly added fields always exist. */
export function mergeSettings(saved = {}) {
  const out = { ...DEFAULT_SETTINGS, ...saved };
  out.socials = { ...DEFAULT_SETTINGS.socials, ...(saved.socials || {}) };
  out.seo = { ...DEFAULT_SETTINGS.seo, ...(saved.seo || {}) };
  out.appearance = { ...DEFAULT_SETTINGS.appearance, ...(saved.appearance || {}) };
  if (!Array.isArray(saved.pricingGroups) || !saved.pricingGroups.length) out.pricingGroups = DEFAULT_SETTINGS.pricingGroups;
  return out;
}

export function normalizePost(p, id) {
  const post = { views: 0, likes: 0, shares: 0, commentCount: 0, status: "published", tags: [], ...p };
  post.slug = post.slug || id;
  post.id = id || post.slug;
  post.readingTime = post.readingTime || readingTime(post.content || "");
  post.author = post.author || { name: "Benjamin Amoako (ProfJero)", avatar: "/assets/img/people/benjamin-amoako.webp" };
  return post;
}

// The portfolio shows a tidied view of the shared database (see portfolio.js); the Hub takes
// its contact details from config.js and its new wording from content-fixes.js.
const forSite = s => SITE.id === "portfolio" ? portfolioSettings(s) : withContact(s);
const listFor = (name, list) => SITE.id === "portfolio" ? portfolioCollection(name, list) : hubCollection(name, list);

export const seedPosts = () => SEED_POSTS.map(p => normalizePost({ ...p, _seed: true }, p.slug));

const withTimeout = (p, ms = 6000) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), ms))]);

export async function loadSettings() {
  try {
    const { db, doc, getDoc } = await firebase();
    const snap = await withTimeout(getDoc(doc(db, "settings", "site")));
    return { ...forSite(mergeSettings(snap.exists() ? snap.data() : {})), _loaded: true };
  } catch (e) {
    console.warn("[settings] using defaults:", e.message);
    return { ...forSite(mergeSettings()), _loaded: true, _failed: true };
  }
}

export async function loadCollection(name) {
  try {
    const { db, collection, getDocs } = await firebase();
    const snap = await withTimeout(getDocs(collection(db, name)));
    if (snap.empty) return DEFAULTS[name] || [];
    return listFor(name, snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (e) {
    console.warn(`[${name}] using defaults:`, e.message);
    return DEFAULTS[name] || [];
  }
}

/** Published posts, newest first. Falls back to the bundled launch posts. */
export async function loadPosts() {
  try {
    const { db, collection, getDocs, query, where } = await firebase();
    const snap = await withTimeout(getDocs(query(collection(db, "posts"), where("status", "==", "published"))));
    if (snap.empty) return seedPosts();
    return snap.docs.map(d => normalizePost(d.data(), d.id)).filter(p => !p.sites || p.sites.includes(SITE.id));
  } catch (e) {
    console.warn("[posts] using bundled posts:", e.message);
    return seedPosts();
  }
}

export async function loadPost(slug) {
  try {
    const { db, doc, getDoc } = await firebase();
    const snap = await withTimeout(getDoc(doc(db, "posts", slug)));
    if (snap.exists()) return normalizePost(snap.data(), snap.id);
  } catch (e) {
    console.warn("[post] fallback:", e.message);
  }
  return seedPosts().find(p => p.slug === slug) || null;
}

/**
 * Visitor numbers for the admin. One VISIT = one browser session on either website (not page views,
 * and not unique people). Each page is also counted once per visit, for "Top pages".
 * Previews and automated browsers (tests, screenshots) are never counted.
 */
export async function trackVisit() {
  if (IS_PREVIEW || navigator.webdriver) return;
  let first, path = "";
  try {
    first = !sessionStorage.getItem("pj_visit"); sessionStorage.setItem("pj_visit", "1");
    const link = document.querySelector('link[rel="canonical"]'), seen = JSON.parse(sessionStorage.getItem("pj_pages") || "[]");
    const page = link ? new URL(link.href).pathname.toLowerCase().replace(/(.)\/$/, "$1") : "";   // no canonical link = a 404 or private page
    if (/^\/[a-z0-9/_-]{0,99}$/.test(page) && !/^\/(admin|portal|invoice|track)/.test(page) && !seen.includes(page)) { path = page; sessionStorage.setItem("pj_pages", JSON.stringify([...seen, page].slice(-60))); }
  } catch { return; }
  if (!first && !path) return;
  try {
    const { db, doc, setDoc, increment } = await firebase();
    const day = new Date().toISOString().slice(0, 10), month = day.slice(0, 7);
    await Promise.allSettled([
      ...(first ? [
        setDoc(doc(db, "stats", SITE.id === "portfolio" ? "site" : SITE.id), { visits: increment(1) }, { merge: true }),
        setDoc(doc(db, "stats_daily", day), { visits: increment(1), date: day }, { merge: true })
      ] : []),
      ...(path ? [setDoc(doc(db, "stats_pages", `${month}_${SITE.id}_${path.replaceAll("/", "~")}`), { visits: increment(1), month, site: SITE.id, path }, { merge: true })] : [])
    ]);
  } catch { /* stats are best-effort */ }
}

const fixDoc = (path, d) => path === "settings/hub" ? hubSettings(d) : d;
/** A single settings document (e.g. settings/hub) merged over defaults. */
export async function loadDoc(path, defaults = {}) {
  try {
    const { db, doc, getDoc } = await firebase();
    const snap = await withTimeout(getDoc(doc(db, ...path.split("/"))));
    return { ...defaults, ...fixDoc(path, snap.exists() ? snap.data() : {}), _loaded: true };
  } catch (e) {
    console.warn(`[${path}] using defaults:`, e.message);
    return { ...defaults, _loaded: true, _failed: true };
  }
}
