// Shared UI for all public pages: theme, navigation, reveal animations,
// toasts, settings bindings, newsletter and visit tracking.
import { esc, yearsSince, isEmail, safeUrl } from "./utils.js";
import { renderSocials } from "./render.js";
import { firebase, trackVisit } from "./store.js";
import { SITE } from "./config.js";
import { toggleMode, setSiteLook, initCustomizer, look } from "./appearance.js";

document.documentElement.classList.add("js");
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// ---------- Theme ----------
export function initTheme() {
  $$(".theme-toggle").forEach(btn => btn.addEventListener("click", toggleMode));
}

// ---------- Header / nav ----------
export function initNav() {
  const header = $(".site-header");
  const toggle = $(".nav-toggle");
  const bar = $(".progress-bar");
  const toTop = $(".to-top");
  toggle?.addEventListener("click", () => {
    const open = document.body.classList.toggle("nav-open");
    toggle.setAttribute("aria-expanded", open);
    toggle.innerHTML = open ? '<i class="fa-solid fa-xmark"></i>' : '<i class="fa-solid fa-bars"></i>';
  });
  $$(".nav-links a, .nav-links button").forEach(a => a.addEventListener("click", () => {
    document.body.classList.remove("nav-open");
    toggle?.setAttribute("aria-expanded", "false");
    if (toggle) toggle.innerHTML = '<i class="fa-solid fa-bars"></i>';
  }));
  let ticking = false, lastY = scrollY;
  const onScroll = () => {
    const y = scrollY;
    header?.classList.toggle("scrolled", y > 8);
    // Phones: tuck the floating buttons away while reading down, bring them back on scroll up or at the end.
    const atEnd = y + innerHeight >= document.documentElement.scrollHeight - 4;
    if (y - lastY > 8 && y > 240 && !atEnd) document.body.classList.add("floats-away");
    else if (lastY - y > 8 || y < 240) document.body.classList.remove("floats-away");
    if (Math.abs(y - lastY) > 8) lastY = y;
    toTop?.classList.toggle("show", y > 700);
    if (bar) {
      const h = document.documentElement.scrollHeight - innerHeight;
      bar.style.setProperty("--p", h > 0 ? Math.min(1, y / h).toFixed(4) : 0);
    }
    ticking = false;
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
  toTop?.addEventListener("click", () => scrollTo({ top: 0, behavior: "smooth" }));

  // Highlight the nav link of the section in view
  const links = $$('.nav-links a[href^="#"], .nav-links a[href^="/#"]');
  const map = new Map(links.map(a => [a.getAttribute("href").replace(/^\/?#/, ""), a]));
  const secs = [...map.keys()].map(id => document.getElementById(id)).filter(Boolean);
  if (secs.length && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          links.forEach(l => l.classList.remove("active"));
          map.get(e.target.id)?.classList.add("active");
        }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    secs.forEach(s => io.observe(s));
  }
}

// ---------- Reveal on scroll ----------
let revealObserver;
export function reveal(root = document) {
  const els = $$(".reveal:not(.in-view), .bar:not(.in-view)", root);
  if (!("IntersectionObserver" in window)) { els.forEach(e => e.classList.add("in-view")); return; }
  revealObserver ||= new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in-view"); revealObserver.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -8% 0px", threshold: .05 });
  els.forEach(e => revealObserver.observe(e));
}

// ---------- Toasts ----------
export function toast(msg, type = "success", ms = 3800) {
  let box = $(".toasts");
  if (!box) { box = document.createElement("div"); box.className = "toasts"; box.setAttribute("role", "status"); box.setAttribute("aria-live", "polite"); document.body.append(box); }
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  const icon = type === "error" ? "fa-circle-exclamation" : type === "info" ? "fa-circle-info" : "fa-circle-check";
  t.innerHTML = `<i class="fa-solid ${icon}"></i><span>${esc(msg)}</span>`;
  box.append(t);
  setTimeout(() => { t.style.opacity = "0"; t.style.transition = ".3s"; setTimeout(() => t.remove(), 300); }, ms);
}

// ---------- Settings bindings ----------
const get = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);

/**
 * Applies settings to elements:
 *  data-s="path"           -> textContent
 *  data-s-href="mailto:{email}" -> href built from a template
 *  data-years              -> years of experience (auto-calculated)
 *  data-socials            -> social icon links
 */
export function applySettings(s) {
  if (document.querySelector(".page-wrap")) {
    if (s._loaded) setSiteLook(s.appearance || {});   // only trust live settings, not the instant fallback paint
    initCustomizer({ enabled: look().panel !== false });
  }
  const years = yearsSince(s.careerStart);
  $$("[data-s]").forEach(el => {
    const v = get(s, el.dataset.s);
    if (v !== undefined && v !== null && v !== "") el.textContent = String(v).replace(/\{years\}/g, years);
  });
  $$("[data-s-href]").forEach(el => {
    const href = el.dataset.sHref.replace(/\{([\w.]+)\}/g, (_, k) => get(s, k) ?? "");
    const clean = el.dataset.sHref.startsWith("tel:") ? href.replace(/[^\d+:a-z]/gi, "") : href;
    el.setAttribute("href", clean);
  });
  $$("[data-years]").forEach(el => { el.textContent = years; });
  $$("[data-socials]").forEach(el => { el.innerHTML = renderSocials(s.socials); });
  $$("[data-hub]").forEach(el => { if (safeUrl(s.hubUrl)) el.href = s.hubUrl; });
  $$(".wa-float").forEach(el => { if (s.whatsapp) el.href = `https://wa.me/${String(s.whatsapp).replace(/\D/g, "")}`; });
  const ann = $(".announce");
  if (ann && s.announcement) {
    let dismissed = false;
    try { dismissed = localStorage.getItem("pj_ann") === s.announcement; } catch { }
    if (!dismissed) {
      ann.hidden = false;
      $("span", ann).textContent = s.announcement;
      $("button", ann).onclick = () => { ann.hidden = true; try { localStorage.setItem("pj_ann", s.announcement); } catch { } };
    }
  }
}

// ---------- Newsletter ----------
export function initNewsletter() {
  $$("form[data-newsletter]").forEach(form => form.addEventListener("submit", async e => {
    e.preventDefault();
    const input = $("input[type=email]", form);
    const email = input.value.trim().toLowerCase();
    if (!isEmail(email)) { toast("Please enter a valid email address.", "error"); input.focus(); return; }
    const btn = $("button", form);
    btn.disabled = true;
    try {
      const { db, doc, setDoc, serverTimestamp } = await firebase();
      await setDoc(doc(db, "subscribers", email), { email, source: SITE.id, page: location.pathname, createdAt: serverTimestamp() });
      toast("You're subscribed! Thanks for joining.");
      form.reset();
    } catch (err) {
      // A permission error here means the address already exists (rules forbid overwriting).
      if (err?.code === "permission-denied") toast("You're already subscribed. Thank you!", "info");
      else toast("Couldn't subscribe right now. Please try again.", "error");
    } finally { btn.disabled = false; }
  }));
}

// ---------- Code copy buttons (articles) ----------
export function initCopyButtons(root = document) {
  root.addEventListener("click", async e => {
    const btn = e.target.closest(".copy-code");
    if (!btn) return;
    const code = btn.closest(".code-block")?.querySelector("code")?.innerText || "";
    try { await navigator.clipboard.writeText(code); btn.innerHTML = '<i class="fa-solid fa-check"></i> Copied'; setTimeout(() => btn.innerHTML = '<i class="fa-regular fa-copy"></i> Copy', 1800); } catch { }
  });
}

/**
 * Pop-ups close only with their close button: clicking the empty space around them
 * never closes them (entries can't be lost by accident), and Esc asks first when
 * something has been typed. A gentle shake shows the click was noticed.
 */
export function guardModal(dialog, { onClose } = {}) {
  if (!dialog || dialog.dataset.guarded) return;
  dialog.dataset.guarded = "1";
  const dirty = () => dialog.dataset.dirty === "1";
  const close = () => { if (!dirty() || confirm("Discard what you've entered?")) { dialog.dataset.dirty = ""; onClose ? onClose() : dialog.close(); } };
  dialog.addEventListener("input", () => { dialog.dataset.dirty = "1"; });
  dialog.addEventListener("submit", () => { dialog.dataset.dirty = ""; });
  dialog.addEventListener("close", () => { dialog.dataset.dirty = ""; });
  dialog.addEventListener("click", e => {
    if (e.target.closest("[data-close]")) { close(); return; }
    if (e.target === dialog) { dialog.classList.remove("nudge"); void dialog.offsetWidth; dialog.classList.add("nudge"); }
  });
  dialog.addEventListener("cancel", e => { e.preventDefault(); close(); });
}

// Auto-sliding carousel for any [data-carousel] track (testimonials on both sites).
// Scroll-snap does the sliding, so swipe and keyboard scrolling work natively. It
// pauses on hover/focus, off-screen, in hidden tabs and for reduced-motion users,
// and it rebuilds its dots whenever the track's content is re-rendered.
export function initCarousels(root = document) {
  $$("[data-carousel]:not([data-carousel-ready])", root).forEach(track => {
    track.dataset.carouselReady = "1";
    const interval = Number(track.dataset.interval) || 5500;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nav = document.createElement("div");
    nav.className = "carousel-nav";
    nav.innerHTML = `<button type="button" class="carousel-btn" data-dir="-1" aria-label="Previous"><i class="fa-solid fa-arrow-left"></i></button>
      <div class="carousel-dots" role="tablist" aria-label="Choose slide"></div>
      <button type="button" class="carousel-btn" data-dir="1" aria-label="Next"><i class="fa-solid fa-arrow-right"></i></button>`;
    track.after(nav);
    const dots = $(".carousel-dots", nav);
    let timer = null, hovering = false, visible = false, pages = 1;

    const items = () => [...track.children].filter(el => el.offsetParent !== null || el.getClientRects().length);
    const perView = () => { const it = items()[0]; return it ? Math.max(1, Math.round(track.clientWidth / (it.getBoundingClientRect().width || 1))) : 1; };
    const current = () => Math.round(track.scrollLeft / Math.max(1, track.scrollWidth - track.clientWidth) * (pages - 1)) || 0;
    const go = i => {
      const max = track.scrollWidth - track.clientWidth;
      const idx = (i + pages) % pages;
      track.scrollTo({ left: pages > 1 ? max * idx / (pages - 1) : 0, behavior: still ? "auto" : "smooth" });
    };
    const paintDots = () => {
      pages = Math.max(1, items().length - perView() + 1);
      nav.hidden = pages <= 1;
      dots.innerHTML = Array.from({ length: pages }, (_, i) => `<button type="button" role="tab" aria-label="Slide ${i + 1}" data-i="${i}"></button>`).join("");
      markDot();
    };
    const markDot = () => { const c = current(); [...dots.children].forEach((d, i) => d.setAttribute("aria-selected", String(i === c))); };
    const stop = () => { clearInterval(timer); timer = null; };
    const start = () => { stop(); if (!still && visible && !hovering && !document.hidden && pages > 1) timer = setInterval(() => go(current() + 1), interval); };

    nav.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      go(b.dataset.dir ? current() + Number(b.dataset.dir) : Number(b.dataset.i));
      start();
    });
    let raf;
    track.addEventListener("scroll", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(markDot); }, { passive: true });
    for (const el of [track, nav]) {
      el.addEventListener("pointerenter", () => { hovering = true; stop(); });
      el.addEventListener("pointerleave", () => { hovering = false; start(); });
      el.addEventListener("focusin", () => { hovering = true; stop(); });
      el.addEventListener("focusout", () => { hovering = false; start(); });
    }
    document.addEventListener("visibilitychange", start);
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }, { threshold: .3 }).observe(track);
    new ResizeObserver(() => { paintDots(); start(); }).observe(track);
    new MutationObserver(() => { paintDots(); track.scrollLeft = 0; start(); }).observe(track, { childList: true });
    paintDots();
  });
}

export function initCommon() {
  initTheme();
  // Show the Customize gear right away (from the cached look); live settings may hide it later.
  if (document.querySelector(".page-wrap")) initCustomizer({ enabled: look().panel !== false });
  initNav();
  initNewsletter();
  reveal();
  initCarousels();
  $$("[data-year]").forEach(el => el.textContent = new Date().getFullYear());
  trackVisit();
  import("./firebase.js").then(m => m.startAnalytics()).catch(() => { });
}
