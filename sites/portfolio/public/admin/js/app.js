import { migrateNotesOnce } from "./staff-notes.js";
import { $, $$, fb, state, toast, esc, openDialog } from "./core.js";
import { initTheme } from "/assets/js/ui.js";
import { CAN_DEMO, isDemo, startDemo } from "/assets/js/preview.js";
import { SITE } from "/assets/js/config.js";
import { avatar } from "/assets/js/render.js";
import { initPWA } from "/assets/js/pwa.js";
import { markTestInvoiceOnce } from "./views/invoices.js";
import { settleDevice, forgetRecords } from "./device.js";
import { NAV, ITEMS, FINANCE, SCOPES, accessFor, allowed, homeOf } from "./nav.js";
import { startAlerts, stopAlerts, popUp } from "./alerts.js";
import { refreshPush, stopPush } from "./push.js";
import { loadSecurity } from "./views/security.js";
import { hqCall } from "./hq-api.js";
import { needsCode, finishWithCode, codeError, askCodeWith, adminApi, enrolled, usedCode, setUp } from "./two-step.js";
import { FINANCE_UID } from "./finance-core.js";
import { idleMinutes, expired, startIdle, stopIdle, forget, idleNow } from "./idle.js";
import { trusted, isLocked, want, wanted, trustThis, untrustThis, forgetTrust, lockScreen, closeLock, onLocked } from "./trust.js";

initTheme();
// Previews: the sample admin keeps being the sample when it's added to a Home Screen (iPhone gives that copy its own storage).
if (isDemo()) document.querySelector('link[rel="manifest"]')?.setAttribute("href", "/admin/manifest-sample.webmanifest");
else if (CAN_DEMO) { $("#login-msg").insertAdjacentHTML("afterend", '<button type="button" class="btn btn-ghost btn-sm" id="l-sample">Open the sample admin</button>'); $("#l-sample").onclick = startDemo; }
initPWA({
  app: "admin", scope: "/admin/",
  synced: () => fb.waitForPendingWrites(fb.db).then(() => true),      // unsynced entries first, then the new version
  onIOSHelp: () => openDialog({ title: "Install the admin app", body: `<p>On iPhone or iPad, open this page in <b>Safari</b>, tap <b>Share</b> <i class="fa-solid fa-arrow-up-from-bracket"></i>, then <b>Add to Home Screen</b>.</p>` })
});

const VIEWS = {
  dashboard: () => import("./views/dashboard.js"), alerts: () => import("./views/alerts.js"), messages: () => import("./views/messages.js"),
  posts: () => import("./views/posts.js"), comments: () => import("./views/comments.js"),
  projects: () => import("./views/collections.js"), studios: () => import("./views/collections.js"), skills: () => import("./views/collections.js"),
  testimonials: () => import("./views/collections.js"), experience: () => import("./views/collections.js"), team: () => import("./views/collections.js"),
  bookings: () => import("./views/requests.js"), orders: () => import("./views/requests.js"), invoices: () => import("./views/invoices.js"), reports: () => import("./views/reports.js"), audit: () => import("./views/audit.js"),
  leads: () => import("./views/leads.js"), visits: () => import("./views/dashboard.js"), clients: () => import("./views/clients.js"), clientProjects: () => import("./views/collections.js"), chat: () => import("./views/chat.js"),
  reviews: () => import("./views/reviews.js"), products: () => import("./views/collections.js"), hub: () => import("./views/hubsettings.js"),
  profile: () => import("./views/profile.js"), media: () => import("./views/media.js"), subscribers: () => import("./views/subscribers.js"),
  ...Object.fromEntries(["overview", "connect", "hub", "edupro"].map(k => [`hq-${k}`, () => import("./hq/pages.js")])),
  ...Object.fromEntries(FINANCE.map(k => [k, () => import("./views/finance.js")])),
  admins: () => import("./views/admins.js"), settings: () => import("./views/settings.js"), account: () => import("./views/account.js")
};

let current = null;
export function guardLeave() {
  return !document.querySelector(".is-dirty") || confirm("You have unsaved changes. Leave this page?");
}

async function route() {
  let [name, ...rest] = (location.hash.replace(/^#\/?/, "") || homeOf(state.access)).split("/");
  if (name === "costs") name = "bills";                        // its old name
  if (name === "hq") { [name, ...rest] = rest; if (!FINANCE.includes(name)) [name, rest] = [ITEMS[`hq-${name}`] ? `hq-${name}` : "hq-overview", []]; }
  else if (FINANCE.includes(name) && state.access.finance) return location.replace(`#/hq/${[name, ...rest].join("/")}`);   // links from before Finance moved into HQ
  const key = VIEWS[name] ? name : homeOf(state.access);
  const item = ITEMS[key];
  markActive(key);
  document.body.classList.toggle("in-finance", item.perm === "finance"); document.body.classList.toggle("in-hq", item.group === "hq"); dispatchEvent(new Event("pj:page"));
  drawer(false, false);
  $("#page-group").textContent = NAV.find(g => g.id === item.group).label;
  $("#page-title").textContent = item.label; $("#view-title").textContent = item.label;
  document.title = `${item.label} · ProfJero Admin`;
  // Fresh element per route so listeners a view attached don't leak into the next one.
  const old = $("#view"), view = old.cloneNode(false);
  old.replaceWith(view);
  current?.destroy?.();
  current = null;
  if (["finance", "hq"].includes(item.perm) && !allowed(state.access, item)) { location.replace(`#/${homeOf(state.access)}`); return; }   // nobody else learns it exists
  if (!allowed(state.access, item)) {
    view.innerHTML = `<div class="empty-page"><i class="fa-solid fa-lock"></i><h2>You don't have access to ${esc(item.label)}</h2><p class="muted">Ask the owner to add this section for you.</p><a class="btn btn-primary" href="#/${homeOf(state.access)}">Back</a></div>`;
    return;
  }
  if (item.group === "hq") { const gate = await import("./hq/gate.js"); if (!view.isConnected || !await gate.enter(view, route) || !view.isConnected) return; }
  view.innerHTML = `<div class="kpis">${'<div class="kpi skeleton" style="height:110px"></div>'.repeat(4)}</div><div class="card skeleton" style="height:320px"></div>`;
  try {
    const mod = await VIEWS[key]();
    if (!view.isConnected) return; // superseded by a newer navigation
    current = mod;
    await mod.render(view, { name: key, params: rest });
  } catch (e) {
    console.error(e); dispatchEvent(new Event("pj:stale"));      // perhaps a newer version is live
    view.innerHTML = `<div class="callout warn"><i class="fa-solid fa-triangle-exclamation"></i><div><strong>Couldn't load this page.</strong><br>${esc(e.message)}<br><span class="small">If this says “Missing or insufficient permissions”, publish the security rules from <code class="k">firestore.rules</code> (see ADMIN-GUIDE.md).</span></div></div>`;
  }
  view.focus({ preventScroll: true });
  scrollTo(0, 0);
}

let lastHash = location.hash;
addEventListener("hashchange", () => {
  if (location.hash === lastHash || !state.access) return;
  if (!guardLeave()) { history.replaceState(null, "", lastHash); return; }
  lastHash = location.hash;
  route();
});
addEventListener("beforeunload", e => { if (document.querySelector(".is-dirty")) { e.preventDefault(); e.returnValue = ""; } });

// ---------- Menu ----------
// Sections (Overview, Clients & sales…) hold pages. One section is open at a time, and the one you are
// in opens by itself. On wide screens the menu can shrink to icons: a section's pages then open beside it.
// Below 960px it is a drawer.
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
const narrow = matchMedia("(max-width: 960px)"), snug = matchMedia("(max-width: 1180px)");
const badgeCounts = {};
const groups = () => $$("#side-nav .nav-group"), isRail = () => document.body.classList.contains("nav-rail-on");

function drawer(open, refocus = true) {
  const was = document.body.classList.contains("side-open"); if (was === open) return;
  document.body.classList.toggle("side-open", open);
  $("#menu-btn").setAttribute("aria-expanded", open);
  if (open) $("#side-close").focus({ preventScroll: true }); else if (refocus && narrow.matches) $("#menu-btn").focus({ preventScroll: true });
}
$("#menu-btn").addEventListener("click", () => drawer(true));
$("#side-close").addEventListener("click", () => drawer(false));
document.addEventListener("click", e => {
  if (!e.target.closest(".sidebar, #menu-btn")) drawer(false);
  if (!e.target.closest(".nav-group")) flyout(null);
});
$("#sidebar").addEventListener("keydown", e => {       // keep Tab inside the open drawer
  if (e.key !== "Tab" || !document.body.classList.contains("side-open") || !narrow.matches) return;
  const list = $$("a[href], button, input", $("#sidebar")).filter(x => x.offsetParent && getComputedStyle(x).visibility !== "hidden"), first = list[0], last = list.at(-1);
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

function renderNav() {
  const nav = $("#side-nav");
  nav.innerHTML = NAV.map(g => {
    const items = g.items.filter(i => allowed(state.access, i));
    if (!items.length) return "";
    return `<section class="nav-group" data-group="${g.id}" aria-label="${esc(g.label)}">
      <button class="nav-group-head" type="button" aria-expanded="false" aria-controls="ng-${g.id}" data-tip="${esc(g.label)}">
        <i class="${g.icon} g-icon" aria-hidden="true"></i><span class="g-label">${esc(g.label)}${g.private ? ' <i class="fa-solid fa-lock g-lock" aria-hidden="true"></i><span class="sr-only"> (private)</span>' : ""}</span>
        <span class="group-badge" data-gbadge="${g.id}" hidden></span><i class="fa-solid fa-chevron-down chev" aria-hidden="true"></i>
      </button>
      <div class="nav-group-body" id="ng-${g.id}"><div class="fly-title" aria-hidden="true">${esc(g.label)}</div><div class="nav-group-inner">
        ${items.map((i, n) => `${i.sub && i.sub !== items[n - 1]?.sub ? `<p class="nav-sub">${esc(i.sub)}</p>` : ""}<a class="side-link" ${i.href ? `href="${i.href}" target="_blank" rel="noopener noreferrer"` : `href="#/${g.private ? "hq/" : ""}${i.key.replace(/^hq-/, "")}"`} data-key="${i.key}" data-label="${esc(`${i.label} ${g.label} ${i.sub || ""}${i.perm === "finance" ? " finance" : ""}`.toLowerCase())}">
          <i class="${i.icon}" aria-hidden="true"></i><span class="l-text">${esc(i.label)}${i.href ? '<span class="sr-only"> (opens another website)</span>' : ""}</span>${i.href ? '<i class="fa-solid fa-arrow-up-right-from-square l-out" aria-hidden="true"></i>' : ""}
          ${["hubsite", "portfolio"].includes(g.id) ? `<span class="scope-tag ${i.scope}" title="${esc(SCOPES[i.scope].title)}">${SCOPES[i.scope].label}</span>` : ""}
          ${i.badge ? `<span class="side-badge" id="badge-${i.badge}" data-n="0"></span>` : ""}
        </a>`).join("")}
      </div></div>
    </section>`;
  }).join("") + '<p class="nav-empty small" role="status" hidden>No page matches.</p>';
  Object.entries(badgeCounts).forEach(([k, n]) => setBadge(k, n));
}

let shown = "dashboard";
function markActive(key) {
  shown = key;
  $$("#side-nav .side-link").forEach(a => { const on = a.dataset.key === key; a.classList.toggle("active", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  groups().forEach(g => g.classList.toggle("has-current", g.dataset.group === ITEMS[key].group));
  flyout(null); openOnly(ITEMS[key].group);
}
/** Opens one section and closes the others ("" closes all). */
function openOnly(id) {
  groups().forEach(g => { const on = g.dataset.group === id; g.classList.toggle("open", on); if (!isRail()) $(".nav-group-head", g).setAttribute("aria-expanded", on); });
}
/** Slim menu: shows one section's pages beside the icons (null hides them). */
function flyout(g) {
  groups().forEach(x => { x.classList.toggle("fly", x === g); if (isRail()) $(".nav-group-head", x).setAttribute("aria-expanded", x === g); });
  if (!g) return;
  tip.classList.remove("show");
  const body = $(".nav-group-body", g); body.style.setProperty("--fly-top", "12px");
  body.style.setProperty("--fly-top", `${Math.max(12, Math.min(g.getBoundingClientRect().top - 4, innerHeight - body.offsetHeight - 12))}px`);
}

$("#side-nav").addEventListener("click", e => {
  const g = e.target.closest(".nav-group-head")?.closest(".nav-group");
  if (!g) { if (e.target.closest(".side-link")) { flyout(null); drawer(false, false); } return; }
  if (isRail()) flyout(g.classList.contains("fly") ? null : g);
  else openOnly(g.classList.contains("open") ? "" : g.dataset.group);
});

// The choice is remembered; without one, smaller laptops and tablets start with the slim menu.
function applyRail() {
  const on = !narrow.matches && store.get("pj_nav_rail", snug.matches), b = $("#rail-btn");
  document.body.classList.toggle("nav-rail-on", on);
  b.setAttribute("aria-label", on ? "Expand menu" : "Collapse menu"); b.dataset.tip = on ? "Expand menu" : "Collapse menu";
  flyout(null);
  groups().forEach(g => $(".nav-group-head", g).setAttribute("aria-expanded", !on && g.classList.contains("open")));
}
function setRail(on) { store.set("pj_nav_rail", on); applyRail(); }
$("#rail-btn").addEventListener("click", () => setRail(!isRail()));
for (const m of [narrow, snug]) m.addEventListener("change", () => { drawer(false, false); applyRail(); });

// Find a page: filters the menu; Enter opens the first match. Ctrl/⌘+K focuses it.
$("#nav-q").addEventListener("input", e => {
  const q = e.target.value.trim().toLowerCase();
  let any = false; $$("#side-nav .nav-sub").forEach(p => p.hidden = !!q);
  groups().forEach(g => {
    let hit = false;
    $$(".side-link", g).forEach(a => { const m = !q || a.dataset.label.includes(q); a.hidden = !m; hit ||= m; });
    g.hidden = !hit; any ||= hit;
    if (q) { g.classList.toggle("open", hit); $(".nav-group-head", g).setAttribute("aria-expanded", hit); }
  });
  if (!q) openOnly($("#side-nav .has-current")?.dataset.group || "");
  $(".nav-empty").hidden = any;
});
$("#nav-q").addEventListener("keydown", e => {
  const clear = () => { e.target.value = ""; e.target.dispatchEvent(new Event("input")); };
  if (e.key === "Enter") { const a = $$("#side-nav .side-link").find(x => !x.hidden && !x.closest(".nav-group").hidden); if (a) { const to = a.getAttribute("href"); clear(); e.target.blur(); drawer(false, false); a.target ? a.click() : location.hash = to; } }
  if (e.key === "Escape" && e.target.value) { e.stopPropagation(); clear(); }
});
addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !$("#app").hidden) { e.preventDefault(); if (isRail()) setRail(false); if (narrow.matches) drawer(true); $("#nav-q").focus(); }
  if (e.key === "Escape") { const g = $("#side-nav .fly"); if (g) { flyout(null); $(".nav-group-head", g).focus(); } drawer(false); }
});

// Tooltips for the slim menu (a fixed element, so the scrolling sidebar can't clip it).
const tip = Object.assign(document.createElement("div"), { className: "nav-tip", ariaHidden: "true" });
document.body.append(tip);
$("#sidebar").addEventListener("pointerover", e => {
  const el = e.target.closest("[data-tip]");
  if (!el || !isRail() || el.closest(".fly")) return;
  const r = el.getBoundingClientRect();
  tip.textContent = el.dataset.tip;
  tip.style.left = `${r.right + 12}px`; tip.style.top = `${r.top + r.height / 2 - 15}px`;
  tip.classList.add("show");
});
$("#sidebar").addEventListener("pointerout", e => { if (!e.relatedTarget?.closest?.("[data-tip]")) tip.classList.remove("show"); });
$("#sidebar").addEventListener("scroll", () => { tip.classList.remove("show"); flyout(null); }, { passive: true });
applyRail();

export function setBadge(key, n) {
  badgeCounts[key] = n;
  const b = $(`#badge-${key}`);
  if (b) { b.textContent = n || ""; b.dataset.n = n; }
  $$("#side-nav .nav-group").forEach(g => {
    const sum = $$(".side-badge", g).reduce((t, x) => t + (Number(x.dataset.n) || 0), 0);
    const gb = $(".group-badge", g); gb.textContent = sum; gb.hidden = !sum;
  });
}

// ---------- Auth ----------
// Returns the admin record ({} for the owner) or null when this account isn't an admin.
async function adminRecord(u) {
  if (!u || u.isAnonymous || !u.email || !u.emailVerified) return null;
  const email = u.email.toLowerCase();
  let rec = null;
  try { const snap = await fb.getDoc(fb.doc(fb.db, "admins", email)); rec = snap.exists() ? snap.data() : null; } catch { }
  if (email === SITE.ownerEmail) return rec || {};
  return rec && rec.disabled !== true ? rec : null;
}

function showLogin(msg = "") {
  $("#boot").hidden = true;
  $("#app").hidden = true;
  $("#login").hidden = false;
  $("#login-main").hidden = false; $("#login-step").hidden = true; $("#login-step").innerHTML = "";
  $("#login-msg").innerHTML = msg;
}

// ---------- Two-step sign-in ----------
/** A second card in place of the sign-in form: a code, a recovery code, or first-time set-up. */
function loginStep(html) {
  $("#boot").hidden = true; $("#app").hidden = true; $("#login").hidden = false; $("#login-main").hidden = true;
  const box = $("#login-step"); box.hidden = false; box.innerHTML = html; box.querySelector("input")?.focus(); return box;
}
function askCode(error, first) {
  const mine = String(first().email || "").toLowerCase() === SITE.ownerEmail;
  const box = loginStep(`<h1>Enter your code</h1><p class="muted">Open your authenticator app and enter the 6-digit code for ProfJero Admin.</p>
    <form class="fields" style="grid-template-columns:1fr" novalidate><div class="f"><label for="l-code">Code</label><input id="l-code" class="two-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></div>${mine ? '<label class="fx-check trust-ask"><input type="checkbox" id="l-trust"><span>Trust this device for 30 days<small>Only on your own device. It then asks for your password, not a code.</small></span></label>' : ""}<button class="btn btn-primary btn-block" type="submit">Sign in</button></form>
    <p class="small muted" id="step-msg" style="margin-top:14px" role="alert"></p>
    <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-lost>Lost your phone?</button><button type="button" class="btn btn-ghost btn-sm" data-back>Back</button></div>`);
  $("[data-back]", box).onclick = () => showLogin(); $("[data-lost]", box).onclick = () => useRecovery(error, first);
  $("form", box).onsubmit = async e => {
    e.preventDefault(); const b = $("form button", box); b.disabled = true;
    want($("#l-trust")?.checked); try { await finishWithCode(fb, error, $("#l-code").value); } catch (err) { want(false); b.disabled = false; $("#step-msg").textContent = codeError(err); $("#l-code").select(); }
  };
}
function useRecovery(error, first) {
  const box = loginStep(`<h1>Use a recovery code</h1><p class="muted">Enter one of the codes you saved. It removes your old authenticator, and all ten recovery codes stop working. You then set up a new one and get ten new codes.</p>
    <form class="fields" style="grid-template-columns:1fr" novalidate><div class="f"><label for="l-rec">Recovery code</label><input id="l-rec" autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX-XXXX" required></div><button class="btn btn-primary btn-block" type="submit">Continue</button></form>
    <p class="small muted" id="step-msg" style="margin-top:14px" role="alert"></p><button type="button" class="btn btn-ghost btn-sm" data-back>Back</button>`);
  $("[data-back]", box).onclick = () => askCode(error, first);
  $("form", box).onsubmit = async e => {
    e.preventDefault(); const b = $("form button", box); b.disabled = true;
    try { await adminApi(fb, "recover", { ...first(), code: $("#l-rec").value }); showLogin("Your old authenticator was removed. Sign in again to set up a new one."); }
    catch (err) { b.disabled = false; $("#step-msg").textContent = err.message; }
  };
}
/** "Is it you?" checks inside the admin also need a code. */
askCodeWith(async finish => {
  let result = null;
  await openDialog({ title: "Enter your code", size: "narrow", body: '<div class="f"><label for="cid-code">6-digit code from your authenticator app</label><input id="cid-code" class="input two-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7"></div><p class="form-msg error" id="cid-msg" role="alert"></p>',
    onOpen: b => setTimeout(() => $("#cid-code", b)?.focus(), 50),
    actions: [{ label: "Cancel", value: null, cls: "btn-ghost" }, { label: "Confirm", value: "ok", cls: "btn-primary", handler: async b => { try { result = await finish($("#cid-code", b).value); } catch (e) { $("#cid-msg", b).textContent = codeError(e); return false; } } }] });
  return result;
});
/** Away for too long on a trusted device: covered until the password is right. */
async function lockNow(minutes) { stopIdle(); if (!await lockScreen(fb, { out: signOutHere })) return false; startIdle(minutes, timeUp(minutes), () => !!trusted()); return true; }
const signOutHere = async msg => { if (!msg) await untrustThis(fb); document.querySelectorAll(".is-dirty").forEach(e => e.classList.remove("is-dirty")); await leave(msg); };
const timeUp = minutes => () => { if (trusted()) return lockNow(minutes); document.querySelectorAll(".is-dirty").forEach(e => e.classList.remove("is-dirty")); leave("You were signed out because there was no activity."); };
const leave = async msg => { stopIdle(); stopAlerts(); finance?.stopFinance(); subs.splice(0).forEach(f => f()); forget(); state.access = null; pendingMsg = msg; closeLock(); await fb.signOut(fb.auth); };
addEventListener("pj:lock", () => state.access && trusted() && lockNow(idleNow()));
let watching = false, pendingMsg = "", finance = null;
/** True when this admin may go in. Otherwise shows what they have to do first. */
async function secondStep(u, sec) {
  if (sec.requireMfa !== true || await usedCode(u)) return true;
  if (enrolled(fb, u)) { await leave("Please sign in again with a code from your authenticator app."); return false; }
  const box = loginStep('<h1>Set up two-step sign-in</h1><p class="muted">Every admin needs it. It takes about two minutes.</p><div data-setup></div><button type="button" class="btn btn-ghost btn-sm" data-out style="margin-top:16px">Sign out</button>');
  $("[data-out]", box).onclick = () => leave("");
  setUp(fb, $("[data-setup]", box), { done: async () => { await u.getIdToken(true); if (await usedCode(u)) location.reload(); else leave("Two-step sign-in is on. Sign in again with a code from your app."); } });
  return false;
}

function paintUserChip() {
  const u = state.user, a = state.access;
  const name = a.name || u.displayName || u.email;
  $("#user-chip").innerHTML = `${avatar(name, u.photoURL)}<span>${esc(name)}<small class="muted">${esc(a.roleLabel)}</small></span>`;
}
export function refreshIdentity() { paintUserChip(); }

/** Sample admin only: looking at it as one of the made-up people. */
function sampleBar() {
  const b = Object.assign(document.createElement("div"), { className: "sample-as" }); b.innerHTML = `<span>Sample: this is what <b>${esc(state.access.name)}</b> sees.</span><button type="button" class="btn btn-ghost btn-sm">Back to the owner</button>`;
  b.querySelector("button").onclick = () => { sessionStorage.removeItem("pj_demo_as"); location.hash = "#/admins"; location.reload(); }; $("#view").before(b);
}
addEventListener("pj:hq-gone", () => { if (!state.access) return; renderNav(); toast("Your HQ access has ended.", "info", 6000); location.replace(`#/${homeOf(state.access)}`); });
const subs = [];
async function startApp(u, rec) {
  const sec = await loadSecurity(), minutes = idleMinutes(sec.idleMinutes);
  const known = trusted(u.uid);
  if (expired(minutes) || isLocked()) { if (!known) { forgetTrust(); return leave(`You were signed out after ${minutes} minutes without activity.`); } $("#boot").hidden = true; if (!await lockScreen(fb, { out: signOutHere })) return; $("#boot").hidden = false; forget(); }
  if (!await secondStep(u, sec)) return;
  if (!fb.db.demo && Date.now() - (Date.parse((await u.getIdTokenResult()).authTime) || 0) > 30 * 864e5) return leave("It has been 30 days, so please sign in again.");
  const sampleAs = fb.db.demo && sessionStorage.getItem("pj_demo_as"), isOwner = u.email.toLowerCase() === SITE.ownerEmail && (u.uid === FINANCE_UID || !!fb.db.demo) && !sampleAs;
  if (u.email.toLowerCase() === SITE.ownerEmail && !isOwner && !sampleAs) return leave("This isn't the owner's account.");
  if (settleDevice(fb, isOwner)) return;
  if (wanted()) { want(false); if (isOwner) trustThis(fb).then(() => toast("This device is trusted for 30 days")).catch(e => toast(`This device wasn't trusted: ${e.message}`, "error", 7000)); }
  state.user = u;
  state.access = accessFor(isOwner, sampleAs ? (await fb.getDoc(fb.doc(fb.db, "admins", sampleAs))).data() : rec);
  state.access.finance = isOwner; if (isOwner) state.access.hq = { owner: true, businesses: ["connect", "hub", "edupro"], level: "manage" };
  // Someone else may have been given HQ. The server knows; it is asked first only when the link opens an HQ page.
  else { const ask = hqCall("me").then(r => { if (r.access && state.access) { state.access.hq = r.access; renderNav(); } }).catch(() => { }); if (/^#\/hq(\/|$)/.test(location.hash)) await ask; else ask.then(() => { if (state.access?.hq) markActive(shown); }); }
  if (sampleAs) sampleBar();
  if (state.access.owner && !state.access.name) {
    try { const s = await fb.getDoc(fb.doc(fb.db, "settings", "site")); state.ownerName = s.exists() ? s.data().name || "" : ""; } catch { }
  }
  $("#boot").hidden = true;
  $("#login").hidden = true;
  $("#app").hidden = false;
  paintUserChip();
  renderNav();
  subs.splice(0).forEach(f => f());
  const can = area => state.access.perms.has(area);
  const count = (q, key, also) => subs.push(fb.onSnapshot(q, snap => { setBadge(key, snap.size); also?.(snap.size); }, () => { }));
  if (can("requests")) {
    count(fb.query(fb.collection(fb.db, "bookings"), fb.where("status", "==", "pending")), "bookings", n => state.pendingBookings = n);
    count(fb.query(fb.collection(fb.db, "orders"), fb.where("status", "==", "requested")), "orders", n => state.newOrders = n);
    migrateNotesOnce();
  }
  if (can("chat")) count(fb.query(fb.collection(fb.db, "threads"), fb.where("unreadAdmin", ">", 0)), "chat", n => state.unreadChats = n);
  if (can("chat")) {
    const seenHandoffs = new Set();
    subs.push(fb.onSnapshot(fb.query(fb.collection(fb.db, "threads"), fb.where("handoffRequested", "==", true)), snap => {
      snap.docChanges().forEach(change => {
        if (change.type === "removed") { seenHandoffs.delete(change.doc.id); return; }
        if (change.type !== "added" && change.type !== "modified") return;
        const t = change.doc.data();
        if (seenHandoffs.has(change.doc.id) || !t.handoffRequested) return;
        seenHandoffs.add(change.doc.id);
        if (!location.hash.startsWith("#/chat")) {
          toast(`Human support requested by ${t.name || t.email || "a client"}. Open Chat to reply.`, "info", 7000);
          popUp("ProfJero Chat: human reply requested", `${t.name || t.email || "A client"} is waiting for a human reply.`, `#/chat/${change.doc.id}`, `human-${change.doc.id}`);
        }
      });
      snap.docs.filter(d => !d.data().handoffRequested).forEach(d => seenHandoffs.delete(d.id));
    }, err => console.warn("Chat handoff notifications unavailable:", err.message)));
  }
  if (can("clients")) count(fb.query(fb.collection(fb.db, "reviews"), fb.where("status", "==", "pending")), "reviews", n => state.pendingReviews = n);
  if (can("messages")) count(fb.query(fb.collection(fb.db, "messages"), fb.where("status", "==", "new")), "messages", n => {
    state.unread = n;
    document.title = document.title.replace(/^\(\d+\) /, "");
    if (n) document.title = `(${n}) ${document.title}`;
  });
  startIdle(minutes, timeUp(minutes), () => !!trusted()); if (!watching) { watching = true; onLocked(() => state.access && trusted() && lockNow(idleNow())); }
  if (state.access.owner) markTestInvoiceOnce();
  startAlerts({ onCount: n => { setBadge("alerts", n); const c = $("#bell-count"); c.textContent = n > 99 ? "99+" : n; c.hidden = !n; } });
  route(); refreshPush();
  // Loaded early, together with its pages, so adding an expense also works when the connection is gone.
  if (state.access.finance) import("./finance-app.js").then(m => { finance = m; m.startFinance(); return Promise.all([import("./views/finance.js"), import("./hq/gate.js")]); }).catch(e => console.error("Finance:", e));
}

fb.onAuthStateChanged(fb.auth, async u => {
  if (!u || u.isAnonymous) { const m = pendingMsg; pendingMsg = ""; return showLogin(esc(m)); }
  const rec = await adminRecord(u);
  if (rec) return startApp(u, rec);
  if (!u.emailVerified && u.providerData.some(p => p.providerId === "password")) {
    showLogin(`Your email isn't verified yet. <a href="#" id="resend">Send verification email</a>, then sign in again.`);
    $("#resend").onclick = async e => { e.preventDefault(); try { await fb.sendEmailVerification(u); toast("Verification email sent"); } catch (err) { toast(err.message, "error"); } };
    return;
  }
  await fb.signOut(fb.auth);
  showLogin(`<span style="color:var(--red)"><i class="fa-solid fa-lock"></i> ${esc(u.email)} is not an admin.</span> Ask the owner to add you.`);
});

$("#login-google").addEventListener("click", async () => {
  try { forget(); await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider()); }
  catch (e) { if (needsCode(e)) return askCode(e, () => ({ email: e.customData?.email || e.customData?._tokenResponse?.email || "", googleToken: fb.GoogleAuthProvider.credentialFromError(e)?.idToken || "" })); if (e.code !== "auth/popup-closed-by-user") $("#login-msg").textContent = friendly(e); }
});
$("#login-form").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("#login-form button");
  btn.disabled = true;
  const email = $("#l-email").value.trim(), password = $("#l-pass").value;
  try {
    const { wait } = await adminApi(fb, "signin", { email }).catch(err => ({ wait: err.wait }));   // if the counter can't be reached, Firebase's own limit still applies
    if (wait) { $("#login-msg").textContent = tooMany(wait); return; }
    forget(); await fb.signInWithEmailAndPassword(fb.auth, email, password);
  }
  catch (err) {
    if (needsCode(err)) return askCode(err, () => ({ email, password }));
    $("#login-msg").textContent = friendly(err);
    if (["auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password", "auth/user-not-found", "auth/too-many-requests"].includes(err.code)) {
      const r = await adminApi(fb, "signin", { email, failed: true }).catch(() => ({}));
      if (r.wait) $("#login-msg").textContent = tooMany(r.wait); else if (r.left <= 2) $("#login-msg").textContent += ` ${r.left} ${r.left === 1 ? "try" : "tries"} left.`;
    }
  }
  finally { btn.disabled = false; }
});
$("#forgot").addEventListener("click", async e => {
  e.preventDefault();
  const email = $("#l-email").value.trim();
  if (!email) { $("#login-msg").textContent = "Enter your email above first."; return; }
  try { await fb.sendPasswordResetEmail(fb.auth, email); $("#login-msg").textContent = "Password reset email sent."; }
  catch (err) { $("#login-msg").textContent = friendly(err); }
});
$("#logout").addEventListener("click", async () => { if (guardLeave()) { document.querySelectorAll(".is-dirty").forEach(e => e.classList.remove("is-dirty")); await stopPush(); await untrustThis(fb); const mine = state.access?.owner; await leave(""); location.hash = ""; if (!mine) return; if (await forgetRecords(fb)) location.reload(); else $("#login-msg").textContent = "Signed out. Some entries hadn't been saved online yet, so they're kept on this device and will be sent when you sign in here again."; } });

const tooMany = s => `Too many wrong tries. Please wait ${Math.ceil(s / 60)} minute${s > 60 ? "s" : ""}, or use “Continue with Google”.`;
const WRONG_LOGIN = "Incorrect email or password. If you normally sign in with Google, use “Continue with Google”, or tap “Forgot?” to set a password.";

function friendly(e) {
  const m = {
    "auth/invalid-credential": WRONG_LOGIN,
    "auth/invalid-login-credentials": WRONG_LOGIN,
    "auth/wrong-password": WRONG_LOGIN,
    "auth/user-not-found": WRONG_LOGIN,
    "auth/too-many-requests": "Too many attempts. Try again later.",
    "auth/operation-not-allowed": "This sign-in method isn't enabled in Firebase Authentication.",
    "auth/unauthorized-domain": "This domain isn't authorised in Firebase Authentication → Settings → Authorized domains.",
    "auth/popup-blocked": "Your browser blocked the sign-in popup. Allow popups and try again."
  };
  return m[e.code] || e.message;
}
