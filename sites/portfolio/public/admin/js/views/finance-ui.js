// Small pieces shared by the Finance pages.
import { esc } from "../core.js";
import { live } from "../finance-app.js";
import { POTS, STUDIO, CATS, KINDS, MOVES, money, signed, titleOf, shortDay, longDay } from "../finance-core.js";

let offs = [];
export function destroy() { offs.forEach(f => f?.()); offs = []; }
export const keep = f => { offs.push(f); return f; };
export const row = (l, r, cls = "") => `<div class="fx-row ${cls}"><span>${l}</span><b>${r}</b></div>`;
export const bar = (label, amt, max, color) => `<div class="fx-bar"><div><span>${esc(label)}</span><b>${money(amt)}</b></div><div class="fx-track" aria-hidden="true"><i style="width:${max && amt ? Math.max(2, Math.round(amt / max * 100)) : 0}%;--c:${color}"></i></div></div>`;
export const none = t => `<p class="muted small" style="margin:0">${t}</p>`;
export const early = () => `<div class="callout"><i class="fa-regular fa-calendar"></i><div><b>Finance starts on ${longDay(live.start)}.</b> You can already set your <a href="#/hq/pots">pots and percentages</a> and <a href="#/hq/bills">bills</a>. On that day, enter your opening amounts.</div></div>`;
export const entryRow = e => `<button type="button" class="fx-entry ${e.deleted ? "gone" : ""}" data-e="${esc(e.id)}"><span class="fx-ico ${e.book}"><i class="fa-solid fa-${e.type === "expense" ? CATS[e.book][e.cat]?.[1] || "ellipsis" : e.type === "pay" ? "right-left" : e.type === "opening" || e.opening ? "flag" : e.type === "move" ? "arrows-turn-to-dots" : e.auto ? "file-invoice-dollar" : "arrow-down"}" aria-hidden="true"></i></span>
  <span class="grow"><b>${esc(titleOf(e))}</b><small>${[shortDay(e.date), e.book === "business" ? "Business" : "Personal", e.auto ? "Automatic" : "", e.client, e.studio && e.studio !== "other" ? STUDIO[e.studio] : "", ["expense", "move"].includes(e.type) && e.pot ? POTS[e.pot].label : "", e.kind ? KINDS[e.kind] : "", e.receipt ? "Receipt" : "", e.note].filter(Boolean).map(esc).join(" · ")}</small></span>
  <b class="fx-n ${signed(e) > 0 ? "in" : ""}">${signed(e) > 0 ? "+ " : ""}${money(signed(e))}</b>${e.deleted ? '<span class="status">Deleted</span>' : ""}</button>`;
export const kpi = (l, v, s) => `<div class="kpi"><small>${l}</small><strong>${money(v)}</strong><span>${s}</span></div>`;
export const warn = html => `<div class="callout warn" role="status"><i class="fa-solid fa-triangle-exclamation"></i><div>${html}</div></div>`;
export const statusOf = t => `<span class="status ${{ Paid: "published", Repaid: "published", "Coming up": "", Owed: "", Due: "pending", "Part paid": "active", "Partly paid": "pending", Late: "cancelled", Overdue: "cancelled", "Written off": "" }[t] || ""}">${t}</span>`;
export const card = (title, body, extra = "") => `<section class="card"><div class="card-head"><h3>${title}</h3>${extra}</div>${body}</section>`;
