// Single source of truth for the admin: every screen, which website it belongs to
// (scope), which permission it needs, and how the sidebar groups them.
// Permission areas are enforced again on the server by firestore.rules → can(area).

export const SCOPES = {
  hub: { label: "Hub", title: "ProfJero Hub (profjerohub.pages.dev)" },
  portfolio: { label: "Portfolio", title: "ProfJero portfolio (profjero.pages.dev)" },
  both: { label: "Both", title: "Used by both websites" }
};

import { AREAS, ROLES, areasOf, roleOf } from "./areas.js";
export { AREAS, ROLES };

// perm: null = any admin; a list = any one of these sections; "owner" and "finance" = the owner's own account only; "hq" = people with HQ access.
// href: a link to another website instead of a page here.
const WORK = ["requests", "clients", "projects", "invoices", "messages", "chat"];
export const NAV = [
  { id: "overview", label: "Overview", icon: "fa-solid fa-house", items: [
    { key: "dashboard", label: "Dashboard", icon: "fa-solid fa-gauge-high", scope: "both", perm: WORK },
    { key: "alerts", label: "Alerts", icon: "fa-regular fa-bell", scope: "both", perm: null, badge: "alerts" },
    { key: "messages", label: "Inbox", icon: "fa-solid fa-inbox", scope: "both", perm: "messages", badge: "messages" },
    { key: "visits", label: "Website visits", icon: "fa-solid fa-chart-line", scope: "both", perm: "visits" },
    { key: "coteachers", label: "Co-teachers (EduPro)", icon: "fa-solid fa-graduation-cap", scope: "both", perm: "coteachers", href: "https://profjero-edupro.pages.dev" }
  ] },
  // ProfJero HQ: the figures of all businesses, for the owner and people the owner gave access (the server decides,
  // workers/portal-api/src/hq.js), and Finance, which only one account ever sees (firestore.rules). The pages live under #/hq/…, and hq/gate.js asks who is there on the way in.
  { id: "hq", label: "HQ", private: true, icon: "fa-solid fa-building-shield", items: [
    { key: "hq-overview", label: "HQ overview", icon: "fa-solid fa-gauge-high", scope: "both", perm: "hq", sub: "Businesses" },
    { key: "hq-connect", label: "Connect", icon: "fa-solid fa-tower-broadcast", scope: "both", perm: "hq", biz: "connect", sub: "Businesses" },
    { key: "hq-hub", label: "Hub", icon: "fa-solid fa-cubes", scope: "both", perm: "hq", biz: "hub", sub: "Businesses" },
    { key: "hq-edupro", label: "EduPro", icon: "fa-solid fa-graduation-cap", scope: "both", perm: "hq", biz: "edupro", sub: "Businesses" },
    { key: "business", label: "Business money", icon: "fa-solid fa-chart-pie", scope: "both", perm: "finance", sub: "Business Finance" },
    { key: "prepaid", label: "Prepaid wallets", icon: "fa-solid fa-sim-card", scope: "both", perm: "finance", sub: "Business Finance" },
    { key: "money", label: "My money", icon: "fa-solid fa-wallet", scope: "both", perm: "finance", sub: "Personal, only you" },
    { key: "pay", label: "Salary", icon: "fa-solid fa-right-left", scope: "both", perm: "finance", sub: "Personal, only you" },
    { key: "loans", label: "Loans & debts", icon: "fa-solid fa-hand-holding-dollar", scope: "both", perm: "finance", sub: "Personal, only you" },
    { key: "susu", label: "Susu", icon: "fa-solid fa-people-group", scope: "both", perm: "finance", sub: "Personal, only you" },
    { key: "goals", label: "Goals & giving", icon: "fa-solid fa-bullseye", scope: "both", perm: "finance", sub: "Personal, only you" },
    { key: "owner", label: "Me & the business", icon: "fa-solid fa-handshake-angle", scope: "both", perm: "finance", sub: "Both books" },
    { key: "budgets", label: "Budgets", icon: "fa-solid fa-gauge", scope: "both", perm: "finance", sub: "Both books" },
    { key: "finance-reports", label: "Finance reports", icon: "fa-solid fa-chart-column", scope: "both", perm: "finance", sub: "Both books" },
    { key: "bills", label: "Bills & renewals", icon: "fa-solid fa-calendar-days", scope: "both", perm: "finance", sub: "Both books" },
    { key: "assets", label: "Assets & investments", icon: "fa-solid fa-laptop", scope: "both", perm: "finance", sub: "Both books" },
    { key: "insights", label: "Insights", icon: "fa-solid fa-lightbulb", scope: "both", perm: "finance", sub: "Both books" },
    { key: "entries", label: "All entries", icon: "fa-solid fa-list", scope: "both", perm: "finance", sub: "Both books" },
    { key: "pots", label: "Pots & settings", icon: "fa-solid fa-jar", scope: "both", perm: "finance", sub: "Both books" }
  ] },
  { id: "sales", label: "Clients & sales", icon: "fa-solid fa-handshake", items: [
    { key: "bookings", label: "Bookings", icon: "fa-regular fa-calendar-check", scope: "hub", perm: "requests", badge: "bookings" },
    { key: "orders", label: "Quotes & orders", icon: "fa-solid fa-file-signature", scope: "hub", perm: "requests", badge: "orders" },
    { key: "invoices", label: "Invoices", icon: "fa-solid fa-file-invoice-dollar", scope: "both", perm: "invoices", badge: "invoices" },
    { key: "reports", label: "Yearly reports", icon: "fa-solid fa-chart-column", scope: "hub", perm: "invoices" },
    { key: "clientProjects", label: "Client projects", icon: "fa-solid fa-bars-progress", scope: "hub", perm: "projects" },
    { key: "leads", label: "Leads", icon: "fa-solid fa-user-plus", scope: "hub", perm: ["leads", "clients"] },
    { key: "clients", label: "Clients", icon: "fa-solid fa-user-group", scope: "hub", perm: "clients" },
    { key: "chat", label: "Client chat", icon: "fa-regular fa-comments", scope: "hub", perm: "chat", badge: "chat" },
    { key: "reviews", label: "Client testimonials", icon: "fa-regular fa-star", scope: "both", perm: "clients", badge: "reviews" }
  ] },
  { id: "hubsite", label: "Hub website", icon: "fa-solid fa-cubes", items: [
    { key: "hub", label: "Hub homepage", icon: "fa-solid fa-cubes", scope: "hub", perm: "hub" },
    { key: "studios", label: "Studios & services", icon: "fa-solid fa-building", scope: "both", perm: "hub" },
    { key: "products", label: "Branded products", icon: "fa-solid fa-gift", scope: "hub", perm: "hub" }
  ] },
  { id: "portfolio", label: "Portfolio website", icon: "fa-solid fa-id-card", items: [
    { key: "profile", label: "Profile, pricing & site", icon: "fa-solid fa-id-card", scope: "both", perm: "portfolio" },
    { key: "projects", label: "Projects & demos", icon: "fa-solid fa-briefcase", scope: "both", perm: "portfolio" },
    { key: "skills", label: "Skills", icon: "fa-solid fa-bolt", scope: "portfolio", perm: "portfolio" },
    { key: "experience", label: "Experience", icon: "fa-solid fa-timeline", scope: "portfolio", perm: "portfolio" },
    { key: "team", label: "Team", icon: "fa-solid fa-people-group", scope: "portfolio", perm: "portfolio" },
    { key: "testimonials", label: "Testimonials", icon: "fa-solid fa-quote-left", scope: "both", perm: "portfolio" }
  ] },
  { id: "blog", label: "Blog", icon: "fa-solid fa-pen-nib", items: [
    { key: "posts", label: "Blog posts", icon: "fa-solid fa-pen-nib", scope: "both", perm: "blog" },
    { key: "comments", label: "Blog comments", icon: "fa-regular fa-message", scope: "both", perm: "blog" }
  ] },
  { id: "system", label: "Media & settings", icon: "fa-solid fa-gear", items: [
    { key: "media", label: "Media library", icon: "fa-regular fa-images", scope: "both", perm: "media" },
    { key: "subscribers", label: "Subscribers", icon: "fa-solid fa-users", scope: "both", perm: "messages" },
    { key: "admins", label: "Team & access", icon: "fa-solid fa-user-shield", scope: "both", perm: "owner" },
    { key: "audit", label: "Audit log", icon: "fa-solid fa-clock-rotate-left", scope: "both", perm: "owner" },
    { key: "settings", label: "Settings", icon: "fa-solid fa-sliders", scope: "both", perm: "settings" },
    { key: "account", label: "My account", icon: "fa-solid fa-user-gear", scope: "both", perm: null }
  ] }
];

/** The Finance pages' names. */
export const FINANCE = NAV.find(g => g.id === "hq").items.filter(i => i.perm === "finance").map(i => i.key);
export const ITEMS = Object.fromEntries(NAV.flatMap(g => g.items.map(i => [i.key, { ...i, group: g.id }])));

/** What the signed-in admin may do. `rec` is their /admins/{email} document. The owner is one account, by user ID too. */
export function accessFor(isOwner, rec) {
  if (isOwner) return { owner: true, role: "owner", roleLabel: "Owner", perms: new Set(Object.keys(AREAS)), name: rec?.name || "" };
  const role = roleOf(rec);
  return { owner: false, role, roleLabel: ROLES[role]?.label || "Admin", perms: new Set(areasOf(rec)), name: rec?.name || "" };
}

export const allowed = (access, item) => !item || item.perm === null || (item.perm === "hq" ? !!access.hq && (!item.biz || access.hq.businesses.includes(item.biz)) : item.perm === "owner" ? access.owner : item.perm === "finance" ? access.owner && access.finance === true : [item.perm].flat().some(p => access.perms.has(p)));
/** The page to open first: the dashboard, or the first page this person has. */
export const homeOf = access => { const mine = NAV.filter(g => !g.private).flatMap(g => g.items).filter(i => !i.href && i.key !== "alerts" && allowed(access, i)); return (mine[0] || ITEMS.alerts).key; };
