// Public configuration shared by both sites (portfolio + ProfJero Hub), the admin
// dashboard and Cloudflare Pages Functions. The Firebase web config is safe to
// expose: access is enforced by Firestore security rules (see firestore.rules).
import { SITE_ID } from "./site.js";
import { IS_LOCAL, IS_PREVIEW } from "./preview.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCWY3uIJwE8Icl-L7GR4ueHKmzSxm2K3_8",
  authDomain: "jerohub-1.firebaseapp.com",
  projectId: "jerohub-1",
  storageBucket: "jerohub-1.firebasestorage.app",
  messagingSenderId: "345123605276",
  appId: "1:345123605276:web:016927fa42dfc79f6288d9",
  measurementId: "G-HGGPTYFB6B"
};

// CONTACT DETAILS for the portfolio and ProfJero Hub: the one place to change them.
// Every page, button, mailto/tel/WhatsApp link, llms.txt and the structured data on
// both sites is filled from here.
export const CONTACT = {
  email: "profjero.org@gmail.com",
  phone: "+233 55 136 5207"          // international format; the tel: and wa.me links are derived from it
};

// The name clients see on the Hub's SMS. It must be approved in ProfJero Connect and assigned to
// the project that owns the "Hub portal SMS" key (at most 11 characters).
export const SMS_SENDER = "PROFJERO";

const common = {
  hubUrl: "https://profjerohub.pages.dev",
  portfolioUrl: "https://profjero.pages.dev",
  ownerEmail: "profjero947@gmail.com"    // always treated as admin (must match firestore.rules)
};

// `id` tags shared data with the site it came from (messages.source, posts.sites, stats).
export const SITES = {
  portfolio: { ...common, id: "portfolio", name: "ProfJero", url: "https://profjero.pages.dev", adminUrl: "/admin/", blogBase: "" },
  hub: { ...common, id: "hub", name: "ProfJero Hub", url: "https://profjerohub.pages.dev", adminUrl: "https://profjero.pages.dev/admin/", blogBase: "https://profjero.pages.dev" }
};

export const SITE = SITES[SITE_ID] || SITES.portfolio;

// Set this to the deployed Cloudflare Worker URL ending in /api/chat.
// Example: "https://profjero-chat-api.<your-subdomain>.workers.dev/api/chat"
export const CHAT_API_URL = IS_PREVIEW ? "/api/assistant" : "https://profjero-chat-api.profjero947.workers.dev/api/chat";

// The Hub's own service for SMS updates and online payments (sites/hub/functions/api/portal).
// It does nothing until its keys are added in Cloudflare. A preview only talks to its own preview.
export const PORTAL_API_URL = IS_LOCAL ? "/api/portal" : `${IS_PREVIEW ? `https://${location.hostname.replace(/\.profjero\.pages\.dev$/, ".profjerohub.pages.dev")}` : common.hubUrl}/api/portal`;

// Firebase JS SDK served from Google's CDN (no bundler needed).
export const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/10.12.2";
