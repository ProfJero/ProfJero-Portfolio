// "Request a quote" in the client portal: branded products or a digital project.
import { $, esc, toast, openModal, closeModal, makeRef } from "./hub-common.js";
import { safeUrl } from "./utils.js";
import { SITE } from "./config.js";
import { pingTeam } from "./notify.js";

export const PROJECT_TYPES = ["Website", "Web app", "Business system", "Dashboard", "Mobile app / PWA", "Other"];
const BUDGETS = ["Not sure yet", "Under GH₵ 2,500", "GH₵ 2,500 – 5,000", "GH₵ 5,000 – 10,000", "GH₵ 10,000 – 25,000", "Over GH₵ 25,000"];
const TIMELINES = ["Flexible", "Within 2 weeks", "Within 1 month", "1–3 months", "More than 3 months"];
const MAX_FILES = 5, MAX_BYTES = 700000;

export function chooseQuote(fb, me, onSent) {
  const body = openModal("What do you need a quote for?", `
    <div class="quote-choice">
      <a href="/creative-studio#products"><i class="fa-solid fa-gift"></i><span><strong>Branded products</strong><small>Mugs, apparel, watches, awards and more</small></span><i class="fa-solid fa-chevron-right"></i></a>
      <button type="button" data-digital><i class="fa-solid fa-laptop-code"></i><span><strong>A digital project</strong><small>Website, web app, business system, dashboard or mobile app</small></span><i class="fa-solid fa-chevron-right"></i></button>
    </div>
    <p class="small muted" style="margin:16px 0 0">Nutrition and farming services are coming soon. Join the waitlist for <a href="/nourish-studio#waitlist">Nourish Studio</a> or <a href="/agro-studio#waitlist">Agro Studio</a>.</p>`, { wide: false, pad: true });
  $("[data-digital]", body).onclick = () => digitalForm(fb, me, onSent);
}

const readAs = file => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => bad(new Error("That file couldn't be read.")); r.readAsDataURL(file); });
// Photos are made smaller so they fit; other files are kept as they are.
async function prepare(file) {
  let blob = file, name = file.name.slice(0, 180);
  if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size > 300000) {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [.85, .7, .5, .35]) { blob = await new Promise(r => c.toBlob(r, "image/jpeg", q)); if (blob.size <= MAX_BYTES) break; }
    name = name.replace(/\.\w+$/, "") + ".jpg";
  }
  if (blob.size > MAX_BYTES) throw new Error(`${file.name} is too large. Files can be up to 700 KB; please add a link to bigger ones.`);
  return { name, mime: (blob.type || "application/octet-stream").slice(0, 100), size: blob.size, data: await readAs(blob) };
}

function digitalForm(fb, me, onSent) {
  const files = [];
  const options = list => list.map(x => `<option>${esc(x)}</option>`).join("");
  const body = openModal("Tell us about your project", `
    <form id="dq-form" novalidate><div class="form-grid">
      <div class="field full"><label for="dq-type">Project type <span class="req">*</span></label><select id="dq-type" required><option value="">Choose one</option>${options(PROJECT_TYPES)}</select></div>
      <div class="field full"><label for="dq-need">What do you need? <span class="req">*</span></label><textarea id="dq-need" rows="5" maxlength="3000" required placeholder="Who will use it, and what should it do?"></textarea></div>
      <div class="field"><label for="dq-budget">Budget range</label><select id="dq-budget">${options(BUDGETS)}</select></div>
      <div class="field"><label for="dq-time">Ideal timeline</label><select id="dq-time">${options(TIMELINES)}</select></div>
      <div class="field full"><label for="dq-links">Links <small class="muted">(optional, one per line)</small></label><textarea id="dq-links" rows="2" maxlength="1000" placeholder="Your current site, or sites you like"></textarea></div>
      <div class="field full"><label for="dq-files">Attachments <small class="muted">(optional, up to ${MAX_FILES} files of 700 KB)</small></label>
        <input id="dq-files" type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt">
        <ul class="files" id="dq-list"></ul></div>
      <div class="field"><label for="dq-phone">Phone / WhatsApp</label><input id="dq-phone" type="tel" maxlength="30" autocomplete="tel" value="${esc(me.phone)}"></div>
      <div class="field"><label for="dq-company">Company / organisation</label><input id="dq-company" maxlength="120" autocomplete="organization" value="${esc(me.company)}"></div>
    </div>
    <div class="form-foot"><small>We'll reply with a written quote.</small><button class="btn btn-primary" type="submit"><i class="fa-solid fa-paper-plane"></i> Send request</button></div></form>`, { wide: false, pad: true });
  const paint = () => { $("#dq-list", body).innerHTML = files.map((f, i) => `<li><i class="fa-regular fa-file"></i> ${esc(f.name)} <button type="button" class="linklike" data-rm="${i}" aria-label="Remove ${esc(f.name)}">Remove</button></li>`).join(""); };
  $("#dq-files", body).onchange = async e => {
    for (const f of e.target.files) {
      if (files.length >= MAX_FILES) { toast(`You can attach up to ${MAX_FILES} files.`, "error"); break; }
      try { files.push(await prepare(f)); } catch (err) { toast(err.message, "error", 6000); }
    }
    e.target.value = ""; paint();
  };
  $("#dq-list", body).onclick = e => { const b = e.target.closest("[data-rm]"); if (b) { files.splice(+b.dataset.rm, 1); paint(); } };
  $("#dq-form", body).onsubmit = async e => {
    e.preventDefault();
    const type = $("#dq-type", body), need = $("#dq-need", body);
    for (const [el, ok] of [[type, !!type.value], [need, need.value.trim().length >= 10]]) { el.setAttribute("aria-invalid", !ok); el.closest(".field").classList.toggle("invalid", !ok); }
    if (!type.value) { type.focus(); return toast("Choose a project type.", "error"); }
    if (need.value.trim().length < 10) { need.focus(); return toast("Tell us a little more about what you need.", "error"); }
    const btn = $("button[type=submit]", body); btn.disabled = true;
    const ref = makeRef("O"), v = id => $(id, body).value.trim();
    try {
      await fb.setDoc(fb.doc(fb.db, "orders", ref), {
        ref, productId: "digital-project", product: type.value === "Other" ? "Digital project" : `${type.value} project`, category: "Digital project", quantity: 1,
        projectType: type.value, budget: v("#dq-budget"), timeline: v("#dq-time"), notes: need.value.trim(), fileCount: files.length,
        links: v("#dq-links").split(/\s+/).map(safeUrl).filter(x => /^https?:/.test(x || "")).join("\n").slice(0, 1000),
        name: me.name.slice(0, 100), email: me.email.toLowerCase(), phone: v("#dq-phone"), company: v("#dq-company"), uid: me.uid,
        status: "requested", source: SITE.id, createdAt: fb.serverTimestamp()
      });
      pingTeam(fb, "orders", ref);
      const failed = [];
      for (const [i, f] of files.entries()) await fb.setDoc(fb.doc(fb.db, "orders", ref, "files", `f${i + 1}`), { ...f, createdAt: fb.serverTimestamp() }).catch(() => failed.push(f.name));
      closeModal();
      toast(failed.length ? `Request ${ref} sent, but ${failed.join(", ")} didn't upload. Please send it in Messages.` : `Request ${ref} sent. We'll prepare your quote.`, failed.length ? "error" : "success", 7000);
      onSent?.();
    } catch (err) { console.error(err); btn.disabled = false; toast("Couldn't send your request. Please try again or message us.", "error", 6000); }
  };
}
