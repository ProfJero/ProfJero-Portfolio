// Client accounts with no activity ("leads"): the follow-up message, up to two follow-up dates, and the
// "Student (EduPro)" tag. Kept in /clientFlags/{uid}, which clients can't read. Shared rules: /assets/js/leads.js.
import { $, fb, esc, can, state, toast, openDialog, closeDialog, firstName, fmtDate, testData } from "./core.js";
import { toDate } from "/assets/js/utils.js";
import { activeAccounts, followUpText, interestLabel, MAX_FOLLOW_UPS, LEAD_HOURS } from "/assets/js/leads.js";

/** Working out who has no activity means looking in all of these, so it needs all their permissions. */
export const canLeads = () => ["clients", "requests", "invoices", "chat", "messages"].every(can);
export const STUDENT_BADGE = '<span class="student-badge" title="Left out of leads and client counts"><i class="fa-solid fa-graduation-cap" aria-hidden="true"></i> Student (EduPro)</span>';

const ask = async (c, field, values) => (await fb.getDocs(fb.query(fb.collection(fb.db, c), fb.where(field, "in", values)))).docs.map(d => d.data());
/** People with no activity, each with its flags. Only their name, contact, interest and sign-up date for someone with just the Leads section. */
export async function loadLeads() {
  const list = async c => (await fb.getDocs(fb.collection(fb.db, c))).docs.map(d => ({ id: d.id, ...d.data() }));
  if (!canLeads()) return withFlags(await list("leads"));
  const [users, flags, admins, test] = await Promise.all([list("users"), loadFlags(), list("admins").then(l => l.map(a => a.id)).catch(() => []), testData()]);
  const some = users.filter(u => !flags[u.id]?.student && !test.isTest(u) && !["profjero947@gmail.com", ...admins].includes(String(u.email || "").toLowerCase()) && !((toDate(u.createdAt)?.getTime() || 0) > Date.now() - LEAD_HOURS * 36e5)), active = await activeIds(some);
  return some.filter(u => !active.has(u.id)).map(u => ({ ...u, flags: flags[u.id] || {} }));
}
export const withFlags = list => Promise.all(list.map(async u => ({ ...u, flags: (await fb.getDoc(fb.doc(fb.db, "clientFlags", u.id)).then(s => s.data()).catch(() => null)) || {} })));
/** Ids of the accounts with any activity. Throws when it can't be checked, so nobody is called a lead by mistake. */
export const activeIds = users => users.length ? activeAccounts(users, ask) : Promise.resolve(new Set());

export async function loadFlags() { const s = await fb.getDocs(fb.collection(fb.db, "clientFlags")); return Object.fromEntries(s.docs.map(d => [d.id, d.data()])); }
async function save(u, change) {
  const next = { name: String(u.name || u.email || "").slice(0, 100), student: !!u.flags?.student, followUps: u.flags?.followUps || [], ...change };
  await fb.setDoc(fb.doc(fb.db, "clientFlags", u.id), { ...next, updatedAt: fb.serverTimestamp(), updatedBy: state.user.email });
  u.flags = next;
}
export const setStudent = (u, on) => save(u, { student: on });
export const addFollowUp = u => (u.flags?.followUps || []).length >= MAX_FOLLOW_UPS ? null : save(u, { followUps: [...(u.flags?.followUps || []), { at: new Date().toISOString(), by: state.user.email }] });
export const undoFollowUp = u => save(u, { followUps: (u.flags?.followUps || []).slice(0, -1) });

/** Two ticks with their dates. Only the next one can be ticked, and only the last one taken back. */
export function ticks(u) {
  const done = u.flags?.followUps || [];
  return `<div class="ld-ticks" role="group" aria-label="Followed up">${[0, 1].map(i => { const d = done[i], off = d ? i !== done.length - 1 : i !== done.length;
    return `<button type="button" class="ld-tick${d ? " on" : ""}" data-tick="${esc(u.id)}" data-n="${i}" aria-pressed="${!!d}" ${off ? "disabled" : ""}><i class="fa-${d ? "solid fa-square-check" : "regular fa-square"}" aria-hidden="true"></i> ${i ? "2nd" : "1st"} follow-up${d ? ` · ${esc(fmtDate(d.at))}` : ""}</button>`; }).join("")}</div>`;
}
export async function tick(u, n) {
  const on = !(u.flags?.followUps || [])[n];
  try { await (on ? addFollowUp(u) : undoFollowUp(u)); toast(on ? "Marked as followed up" : "Follow-up removed"); } catch (e) { toast(e.message, "error"); }
}

const waNumber = p => { const d = String(p || "").replace(/\D/g, "").replace(/^00/, "").replace(/^2330/, "233").replace(/^0(?=\d{9}$)/, "233"); return /^\d{9,15}$/.test(d) ? d : ""; };
/** An editable message. Nothing is sent until the admin presses send in WhatsApp. `onDone` runs when a follow-up was ticked. */
export function followUp(u, onDone = () => { }) {
  const n = (u.flags?.followUps || []).length, left = n < MAX_FOLLOW_UPS, to = waNumber(u.phone), by = firstName();
  openDialog({
    title: "Follow up on WhatsApp", actions: [],
    body: `<p class="ld-to"><b>${esc(u.name || u.email)}</b><br><span class="muted small">${to ? esc(u.phone) : "No phone number on this account. You can choose the person in WhatsApp, or copy the message into an email."}<br>${u.interest ? `Interested in: ${esc(interestLabel(u.interest))}` : "Didn't say what they're interested in"}</span></p>
      <div class="f full"><label for="ld-msg">Message</label><textarea id="ld-msg" rows="10" maxlength="1500">${esc(followUpText(u, { by: by === "there" ? "" : by, second: n > 0 }))}</textarea></div>
      ${left ? `<label class="ld-mark"><input type="checkbox" id="ld-mark" checked> Tick “${n ? "2nd" : "1st"} follow-up” with today's date</label>` : '<p class="muted small">Both follow-ups are already ticked.</p>'}
      <div class="ld-send"><a class="btn btn-primary" id="ld-wa" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Open WhatsApp</a><button type="button" class="btn btn-ghost" id="ld-copy"><i class="fa-regular fa-copy" aria-hidden="true"></i> Copy</button></div>
      <p class="muted small">Nothing is sent until you press send in WhatsApp.</p>`,
    onOpen: b => {
      const box = $("#ld-msg", b), wa = $("#ld-wa", b), link = () => { wa.href = `https://wa.me/${to}?text=${encodeURIComponent(box.value.trim())}`; }; link(); box.addEventListener("input", link);
      const done = async () => { const mark = $("#ld-mark", b)?.checked; closeDialog(); if (!mark) return; try { await addFollowUp(u); toast("Marked as followed up"); onDone(); } catch (e) { toast(e.message, "error"); } };
      wa.addEventListener("click", () => setTimeout(done, 300));
      $("#ld-copy", b).onclick = async () => { try { await navigator.clipboard.writeText(box.value.trim()); toast("Copied"); done(); } catch { box.select(); toast("Press copy on your keyboard", "info"); } };
    }
  });
}
