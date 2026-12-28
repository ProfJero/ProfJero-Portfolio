// One loan's repayment summary, for the person who has its private link. It reads a single record that
// holds only this summary (loanReceipts), and nothing from Finance. No visit is counted.
import { firebaseConfig } from "./config.js";
import { IS_PREVIEW } from "./preview.js";
import { esc } from "./utils.js";

const box = document.getElementById("r");
const money = n => `GH₵ ${(n / 100).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = d => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const say = text => { box.innerHTML = `<h1>Loan repayment summary</h1><p>${text}</p>`; };
const read = v => "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, read(x)])) : "arrayValue" in v ? (v.arrayValue.values || []).map(read) : "integerValue" in v ? Number(v.integerValue) : "nullValue" in v ? null : Object.values(v)[0];

async function find(token) {
  if (!/^[A-Za-z0-9]{32}$/.test(token)) return null;
  // The sample admin on a preview keeps its made-up records in this browser.
  if (IS_PREVIEW) try { const d = JSON.parse(localStorage.getItem("pj_demo_db"))?.[`loanReceipts/${token}`]; if (d) return d; } catch { }
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/loanReceipts/${token}?key=${firebaseConfig.apiKey}`, { cache: "no-store", referrerPolicy: "no-referrer" });
  if (r.status === 404 || r.status === 403) return null; if (!r.ok) throw new Error(r.status);
  return read({ mapValue: { fields: (await r.json()).fields } });
}
async function show() {
  let d; try { d = await find(location.hash.slice(1)); } catch { return say("It couldn't be loaded. Check your connection and refresh the page."); }
  if (!d) return say("This link isn't available. It may have been switched off. Please ask the person who sent it.");
  box.innerHTML = `<h1>Loan repayment summary</h1><p>${esc(d.person)}${d.ref ? ` · ${esc(d.ref)}` : ""}</p>
    <div class="big"><p>${d.state === "Fully repaid" ? "Fully repaid" : d.state === "Closed" ? "This loan is closed" : "Balance left"}</p><b>${money(d.left)}</b>${d.next ? `<p>Next payment: ${money(d.next.amt)}, ${d.next.due < d.day ? "was due" : "due"} ${day(d.next.due)}</p>` : ""}</div>
    <dl><div><dt>Amount lent</dt><dd>${money(d.amt)}</dd></div><div><dt>Repaid so far</dt><dd>${money(d.repaid)}</dd></div></dl>
    <h2>Payments received</h2>${d.pays.length ? `<ul>${d.pays.map(p => `<li><span>${day(p.date)}${p.how ? `, ${esc(p.how)}` : ""}</span><b>${money(p.amt)}</b></li>`).join("")}</ul>` : "<p>None yet.</p>"}
    <button type="button">Print or save as PDF</button>
    <p class="note">Updated ${day(d.day)}.${d.left && !d.changes ? "" : d.changes ? " The balance includes the agreed interest to come, and can change if a payment is late or early." : ""}</p>`;
  box.querySelector("button").onclick = () => print();
}
addEventListener("hashchange", show); show();
