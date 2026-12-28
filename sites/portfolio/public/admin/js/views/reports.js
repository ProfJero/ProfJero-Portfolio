// Yearly reports: money received each month, by studio and by how it was paid. Test records never count.
import { $, fb, esc, num, download, exportData, canExport, testData, toast } from "../core.js";
import { yearReport, reportCsv, STUDIOS, METHODS } from "../numbers.js";
import { barChart } from "./dashboard.js";

const cedi = n => `GH₵ ${(Number(n) || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cell = n => n ? (Number(n)).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–";
const month = (m, how = "long") => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: how, timeZone: "UTC" });

export async function render(view, { params = [] }) {
  const [snap, test] = await Promise.all([fb.getDocs(fb.query(fb.collection(fb.db, "invoices"), fb.limit(2000))), testData()]);
  const invoices = snap.docs.map(d => ({ id: d.id, ...d.data() })), hidden = invoices.filter(i => i.kind !== "quote" && test.isTest(i)).length;
  let year = /^20\d\d$/.test(params[0]) ? params[0] : String(new Date().getUTCFullYear()), r;
  const paint = () => {
    r = yearReport(invoices, year, { accounts: test.list });
    const s = r.sum, kpi = (c, label, value, sub) => `<div class="kpi" style="--c:${c}"><small>${label}</small><strong>${value}</strong><span>${sub}</span></div>`;
    view.innerHTML = `
      <div class="toolbar no-print"><label class="rp-year" for="rp-year">Year</label><select id="rp-year" class="input">${r.years.map(y => `<option${y === r.year ? " selected" : ""}>${y}</option>`).join("")}</select><span class="spacer"></span>
        ${canExport() ? '<button class="btn btn-ghost btn-sm" id="rp-csv"><i class="fa-solid fa-file-csv" aria-hidden="true"></i> Export CSV</button><button class="btn btn-primary btn-sm" id="rp-pdf"><i class="fa-solid fa-file-pdf" aria-hidden="true"></i> Save as PDF</button>' : '<span class="muted small">Only the super admin can export reports.</span>'}</div>
      <div class="report">
        <header class="rp-head"><h2>Yearly report ${r.year}${r.current ? " (so far)" : ""}</h2><p class="muted small">ProfJero Hub. Money received by payment date, in GH₵, less refunds. Paystack fees and test records are left out${hidden ? ` (${hidden} test invoice${hidden === 1 ? "" : "s"})` : ""}.</p></header>
        <div class="kpis">
          ${kpi("#16A34A", "Total received", cedi(s.total), s.refunds ? `After ${cedi(-s.refunds)} in refunds` : "No refunds")}
          ${kpi("#0A60EE", "Best month", r.best ? month(r.best.month) : "—", r.best ? cedi(r.best.total) : "No payments yet")}
          ${kpi("#7C3AED", "Payments", num(s.payments), s.payments ? `${cedi(s.received / s.payments)} on average` : "None yet")}
          ${kpi("#0D9488", "Invoices issued", num(r.issued.count), cedi(r.issued.value))}
        </div>
        <section class="card"><h3>Received each month</h3>${barChart(r.months, { label: `Money received each month in ${r.year}`, name: m => month(m.month, "short"), value: m => m.total, say: cedi, every: 1 })}</section>
        <section class="card"><h3>By month, studio and payment method</h3><div class="table-wrap" tabindex="0" role="region" aria-label="Totals by month"><table class="table rp-table"><thead><tr><th scope="col">Month</th>${[...Object.values(STUDIOS), ...Object.values(METHODS), "Refunds", "Total"].map(h => `<th scope="col" class="num">${h}</th>`).join("")}</tr></thead>
          <tbody>${r.months.filter(m => !m.future).map(m => `<tr><th scope="row">${month(m.month)}</th>${[...Object.keys(STUDIOS), ...Object.keys(METHODS).map(k => `by_${k}`), "refunds"].map(k => `<td class="num">${cell(m[k])}</td>`).join("")}<td class="num"><b>${cell(m.total)}</b></td></tr>`).join("")}</tbody>
          <tfoot><tr><th scope="row">Total</th>${[...Object.keys(STUDIOS), ...Object.keys(METHODS).map(k => `by_${k}`), "refunds", "total"].map(k => `<td class="num"><b>${cell(s[k])}</b></td>`).join("")}</tr></tfoot></table></div>
          <p class="muted small">Studio and method columns already include refunds. An invoice's studio is the one chosen on it. If none was chosen, it is worked out from the project or items.</p></section>
        ${r.clients.length ? `<section class="card"><h3>Top clients</h3>${r.clients.map(c => `<div class="split-row"><span class="split-name">${esc(c.name)}</span><b>${cedi(c.value)}</b><span class="split-bar" aria-hidden="true"><i style="width:${Math.round((c.value / r.clients[0].value) * 100)}%"></i></span></div>`).join("")}</section>` : ""}
      </div>`;
  };
  paint();
  view.addEventListener("change", e => { if (e.target.id === "rp-year") { year = e.target.value; history.replaceState(null, "", `#/reports/${year}`); paint(); $("#rp-year").focus(); } });
  view.addEventListener("click", e => {
    if (e.target.closest("#rp-csv")) exportData(`the ${year} yearly report (CSV)`, "report", () => { download(`profjero-hub-report-${year}.csv`, reportCsv(r), "text/csv;charset=utf-8"); toast("Report downloaded"); });
    if (e.target.closest("#rp-pdf")) exportData(`the ${year} yearly report (PDF)`, "report", () => new Promise(done => setTimeout(() => { const t = document.title; document.title = `ProfJero Hub report ${year}`; window.print(); document.title = t; done(); }, 80)));
  });
}
