// The sections an admin can be given, and who the owner is. Used by the admin, by the Hub's server
// (workers/portal-api/src/access.js) and, with the same meaning, by firestore.rules → can(area).
// HQ and Finance aren't sections: HQ is given separately (/hqAccess), and Finance records are the owner's alone.
export const OWNER_UID = "jfN9Vmp4dcTP4zIiYhGIydqtj252";

export const AREAS = {
  leads: { label: "Leads", icon: "fa-solid fa-user-plus", desc: "New sign-ups with no activity: name, contact, interest and follow-ups only" },
  clients: { label: "Clients", icon: "fa-solid fa-user-group", desc: "Client accounts and testimonials" },
  projects: { label: "Client projects", icon: "fa-solid fa-bars-progress", desc: "Projects, milestones and files. Can pick from the client list" },
  requests: { label: "Bookings & quotes", icon: "fa-regular fa-calendar-check", desc: "Confirm bookings, send quotes and update orders" },
  invoices: { label: "Invoices", icon: "fa-solid fa-file-invoice-dollar", desc: "Create, send and record payments. Can pick from the client list" },
  chat: { label: "Client chat", icon: "fa-regular fa-comments", desc: "Read and reply to client chats" },
  messages: { label: "Inbox & subscribers", icon: "fa-solid fa-inbox", desc: "Contact-form messages and newsletter subscribers" },
  visits: { label: "Website visits", icon: "fa-solid fa-chart-line", desc: "Visitor numbers and top pages" },
  blog: { label: "Blog", icon: "fa-solid fa-pen-nib", desc: "Write posts and moderate comments" },
  portfolio: { label: "Portfolio website", icon: "fa-solid fa-id-card", desc: "Profile & site, pricing, projects, skills, experience, team, testimonials" },
  hub: { label: "Hub website", icon: "fa-solid fa-cubes", desc: "Hub homepage, studios & services, branded products" },
  media: { label: "Media library", icon: "fa-regular fa-images", desc: "Manage uploaded images, videos and files" },
  coteachers: { label: "Co-teachers", icon: "fa-solid fa-graduation-cap", desc: "A link to EduPro, which has its own sign-in and permissions" },
  settings: { label: "Settings", icon: "fa-solid fa-sliders", desc: "Integrations, alert thresholds, import & backup" }
};

export const ROLES = {
  full: { label: "Full admin", desc: "Every section. Never HQ, Finance or this page", perms: Object.keys(AREAS) },
  editor: { label: "Content editor", desc: "Blog, both websites' content and media", perms: ["blog", "portfolio", "hub", "media"] },
  manager: { label: "Hub manager", desc: "Bookings, quotes, clients, projects, invoices, chat and the inbox", perms: ["leads", "requests", "clients", "projects", "invoices", "chat", "messages", "hub", "media"] },
  support: { label: "Support", desc: "Client chat, inbox and bookings", perms: ["chat", "messages", "requests"] },
  accounts: { label: "Accounts", desc: "Invoices and the client list", perms: ["invoices", "clients"] },
  portal: { label: "Portal", desc: "Bookings, client projects and chat", perms: ["requests", "projects", "chat"] },
  custom: { label: "Custom", desc: "Pick exactly what they can open", perms: [] }
};

export const roleOf = rec => rec?.role === "admin" || !rec?.role ? "full" : rec.role;
/** The sections of a saved /admins record. */
export function areasOf(rec) {
  if (!rec || rec.disabled === true) return [];
  if (roleOf(rec) === "full") return Object.keys(AREAS);
  const p = rec.perms || {};
  // Client projects used to be part of "clients": a person saved before the split keeps them.
  return Object.keys(AREAS).filter(k => p[k] === true || k === "projects" && p.clients === true && !("projects" in p));
}
