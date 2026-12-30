// Who is asking, and what they may do here: the same rules as firestore.rules. The owner is one account, by
// user ID and verified email. Everyone else has only the sections ticked for them (admin/js/areas.js).
import { OWNER_UID, areasOf } from "../../../sites/portfolio/public/admin/js/areas.js";
import { secondStepOk } from "./admin.js";
export { OWNER_UID };

export const OWNER = "profjero947@gmail.com", RECENT = 30 * 60;
export const emailOf = who => who?.email_verified ? String(who.email || "").toLowerCase() : "";
export const isOwner = async (store, who) => who?.sub === OWNER_UID && emailOf(who) === OWNER && await secondStepOk(store, who);
/** Did they enter their password (or Google) in the last 30 minutes? */
export const justSignedIn = (who, ms) => ms / 1000 - (Number(who?.auth_time) || 0) < RECENT;

/** { owner, areas } for an active admin, or null. */
export async function staff(store, who) {
  const email = emailOf(who); if (!email) return null;
  if (email === OWNER) return await isOwner(store, who) ? { owner: true, can: () => true } : null;
  const a = await store.get(`admins/${email}`); if (!a || a.disabled === true || !await secondStepOk(store, who)) return null;
  const areas = areasOf(a); return { owner: false, can: area => [area].flat().some(x => areas.includes(x)) };
}
export const staffCan = async (store, who, area) => !!(await staff(store, who))?.can(area);
