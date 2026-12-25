// ProfJero Hub — homepage, studio pages and work page. The server already sends them with
// live data (functions/_lib/page.js); this refreshes it from Firestore and runs the page.
import { $, $$, reveal, bootCommon, initWater, setHeroImage, initProjectModals, initWorkFilters, initContactForm, initWaitlist, initQuotes } from "./hub-common.js";
import { loadCollection, loadPosts, DEFAULTS } from "./store.js";
import * as R from "./hub-render.js";
import { PRODUCT_CATEGORIES } from "./defaults.js";

const page = document.body.dataset.page;
const studioId = $("main[data-studio]")?.dataset.studio || null;
// The server also sends the page's projects as JSON, so their buttons work before the live data arrives.
const sent = $("#live-projects");
const state = { projects: sent ? JSON.parse(sent.textContent) : [], products: DEFAULTS.products, studios: DEFAULTS.studios };

initProjectModals(() => state.projects);
initWorkFilters();
initContactForm();
initWaitlist();
initQuotes(() => state.products);

/** Replace a container's HTML only when it changed, keeping revealed content visible. */
function put(sel, html) {
  const el = $(sel);
  if (!el || el.innerHTML === html) return;
  const seen = el.querySelector(".in-view");
  el.innerHTML = html;
  if (seen) el.querySelectorAll(".reveal, .bar").forEach(x => x.classList.add("in-view"));
}
const get = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);

// ---------- Products: category filter + search ----------
let pcat = "*", pq = "";
function filterProducts() {
  let shown = 0;
  $$("#product-grid .product-card").forEach(c => {
    const ok = (pcat === "*" || c.dataset.pcat === pcat) && (!pq || c.dataset.search.includes(pq));
    c.classList.toggle("hide", !ok);
    if (ok) shown++;
  });
  const empty = $("#product-empty");
  if (empty) empty.hidden = shown > 0;
}
document.addEventListener("click", e => {
  const chip = e.target.closest("#product-filters .chip");
  if (!chip) return;
  $$("#product-filters .chip").forEach(c => c.classList.toggle("active", c === chip));
  pcat = chip.dataset.pcat; filterProducts();
});
$("#product-search")?.addEventListener("input", e => { pq = e.target.value.trim().toLowerCase(); filterProducts(); });

// ---------- Paint ----------
// The server fills the page with live data and lists what it loaded in data-ssr on <html>.
// Anything that fails to load here then keeps the server's version.
const ssr = new Set((document.documentElement.dataset.ssr || "").split(" ").filter(Boolean));

function paint(data, failed) {
  const { hub, studios, projects, products } = data;
  Object.assign(state, { studios, products });
  if (!failed.has("projects")) state.projects = projects;
  const keep = n => failed.has(n) && (ssr.has(n) || n === "projects");
  for (const [id, needs, html] of R.pageSections(page, studioId, { ...data, categories: PRODUCT_CATEGORIES }))
    if (!needs.some(keep)) put("#" + id, html);
  if (failed.has("projects") && !ssr.has("projects") && $("#work-grid .work-note")) $("#work-grid .work-note").textContent = "Our projects could not be loaded just now. Please refresh the page to try again.";

  if (page === "home") {
    if (!keep("hub")) {
      setHeroImage(hub.heroBackground, hub.heroOverlay);
      window.__pjWater = hub.waterEffect !== false;
    }
    initWater(window.__pjWater);
  } else if (studioId) {
    const s = studios.find(x => x.id === studioId);
    if (s && !keep("studios")) {
      $$("[data-sf]").forEach(el => { const v = get(s, el.dataset.sf); if (typeof v === "string" && v) el.textContent = v; });
      if (s.heroImage) setHeroImage(s.heroImage);
    }
    if (!keep("projects") && $("#work")) $("#work").hidden = !R.studioProjects(projects, studioId).length;
    if ($("#product-grid")) { pcat = "*"; filterProducts(); }
    window.__pjWater = true;
    initWater(true);
  }
  reveal();
}

// ---------- Boot ----------
if (page === "home") { window.__pjWater = true; initWater(true); }
else if (studioId) initWater(true);

(async () => {
  const names = ["studios", "projects", "testimonials", "products"];
  const [{ site, hub }, posts, ...lists] = await Promise.all([bootCommon(), page === "home" ? loadPosts() : Promise.resolve([]), ...names.map(loadCollection)]);
  // loadCollection hands back the bundled list itself when there was nothing live to show.
  const failed = new Set(names.filter((n, i) => lists[i] === DEFAULTS[n]));
  if (site._failed) failed.add("site");
  if (hub._failed) failed.add("hub");
  if (posts.some(p => p._seed)) failed.add("posts");
  const [studios, projects, testimonials, products] = lists;
  paint({ site, hub, studios: R.mergeStudios(studios, DEFAULTS.studios), projects, testimonials, products, posts }, failed);
})();
