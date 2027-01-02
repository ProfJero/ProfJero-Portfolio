// Reads a filled-in notebook file (CSV) on this device and checks every row. Nothing is saved here.
// Tested in tests/finance-stage3.test.mjs.
import { POTS, POT_KEYS, CATS, KINDS, AUTO, START, guess, toPesewas, isDay, isoDay, problem, effects } from "./finance-core.js";

export const MAX_ROWS = 300;
export const COLUMNS = ["Date", "Amount", "Business or personal", "Category", "Pot", "Need, want or gave", "Note"];
export const template = () => `\ufeff${COLUMNS.map(c => c.includes(",") ? `"${c}"` : c).join(",")}\r\n`;
const slim = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const HEADS = { date: ["date", "day"], amt: ["amount", "amountghs", "amountgh", "cost", "price"], book: ["businessorpersonal", "book", "type", "for"], cat: ["category"], pot: ["pot"], kind: ["needwantorgave", "needwantgave", "kind"], note: ["note", "notes", "description", "details", "item"] };
const ALSO = { business: { bundles: "data", databundles: "data", print: "printing", adverts: "marketing", ads: "marketing", registration: "legal", renewals: "legal", fuel: "transport" }, personal: { airtime: "data", tithe: "church", offering: "church", giving: "family", gift: "family", gifts: "family", light: "utilities", electricity: "utilities", water: "utilities", clothes: "clothing", medicine: "health", fuel: "transport" } };
const names = {}; for (const [b, l] of Object.entries(CATS)) { names[b] = { ...ALSO[b] }; for (const [k, [t]] of Object.entries(l)) { if (AUTO.cats.includes(k)) continue; names[b][k] = names[b][slim(t)] = k; } }

/** Splits a CSV file into rows of cells. Commas, semicolons or tabs; quoted cells may hold any of them and new lines. */
export function parseCsv(text) {
  const t = String(text).replace(/^\ufeff/, "").replace(/\r\n?/g, "\n"), first = t.slice(0, (t.indexOf("\n") + 1 || t.length + 1) - 1).replace(/"[^"]*"/g, ""), sep = [";", "\t", ","].map(s => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; } else if (c === sep) { row.push(cell); cell = ""; } else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((cells, n) => ({ line: n + 1, cells: cells.map(x => x.trim()) })).filter(r => r.cells.some(Boolean));
}
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], two = n => String(n).padStart(2, "0");
/** "2027-01-05", "5/1/2027", "5 Jan 2027" → "2027-01-05". `monthFirst` reads 1/5/2027 as 5 January. "" when it isn't a date. */
export function readDate(s, monthFirst = false) {
  const t = String(s).trim(); let m, y, mo, d;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t))) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/.exec(t))) { [, d, mo, y] = m; if (monthFirst) [d, mo] = [mo, d]; }
  else if ((m = /^(?:[a-z]+,? )?(\d{1,2})(?:st|nd|rd|th)?[-/ ]([a-z]{3,9})\.?,?[-/ ](\d{4}|\d{2})$/i.exec(t))) { [, d, mo, y] = m; mo = MONTHS.indexOf(mo.slice(0, 3).toLowerCase()) + 1; }
  else return "";
  const iso = `${String(y).length === 2 ? `20${y}` : y}-${two(mo)}-${two(d)}`; return isDay(iso) ? iso : "";
}
/** Whether dates like 5/1/2027 in the file are day first (true), month first (false), or could be either (null). */
export function dayFirst(list) { let day = false, month = false, any = false; for (const s of list) { const m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}$/.exec(String(s).trim()); if (!m) continue; any = true; if (m[1] > 12) day = true; if (m[2] > 12) month = true; } return !any ? undefined : day === month ? null : day; }
/** A short name for a file's contents, so the same file is recognised. */
export function fingerprint(rows) { let a = 0xdeadbeef, b = 0x41c6ce57; const s = JSON.stringify(rows.map(r => r.cells)); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }

const readAmt = s => { const t = String(s).replace(/^(ghs|gh₵|ghc|gh¢|¢|₵)\s*/i, "").trim(); return /^\d+,\d{1,2}$/.test(t) ? null : toPesewas(t); };   // 25,50 could be read as 2,550
/**
 * Every row of the file: { n, entry, raw, status, why, on }. status: "ready", "fix", "copy" (looks like one already saved),
 * "done" (this file's row was imported before) or "early" (before Finance started, never saved).
 */
export function readFile(text, { start = START, today = isoDay(), monthFirst = null } = {}) {
  const all = parseCsv(text); if (!all.length) throw new Error("This file is empty.");
  const head = all[0].cells.map(slim), col = Object.fromEntries(Object.entries(HEADS).map(([k, l]) => [k, head.findIndex(h => l.includes(h))]));
  const missing = [["date", "Date"], ["amt", "Amount"], ["cat", "Category"]].filter(([k]) => col[k] < 0).map(x => x[1]); if (missing.length) throw new Error(`The first row must have the column names. Missing: ${missing.join(", ")}. Start from the template.`);
  const rows = all.slice(1); if (!rows.length) throw new Error("There are no rows under the column names."); if (rows.length > MAX_ROWS) throw new Error(`This file has ${rows.length} rows. Import up to ${MAX_ROWS} at a time.`);
  const order = dayFirst(rows.map(r => r.cells[col.date] || "")), mf = monthFirst ?? order === false, get = (r, k) => col[k] < 0 ? "" : r.cells[col[k]] || "";
  return { hash: fingerprint(rows), order, monthFirst: mf, rows: rows.map(r => {
    const raw = Object.fromEntries(Object.keys(HEADS).map(k => [k, get(r, k)])), b = slim(raw.book), c = slim(raw.cat);
    const book = /^(b|biz|business)$/.test(b) ? "business" : /^(p|me|own|personal)$/.test(b) ? "personal" : b ? "" : c in names.personal && !(c in names.business) ? "personal" : c in names.business && !(c in names.personal) ? "business" : "";
    const cat = book ? names[book][c] || "" : "", g = guess(cat), p = slim(raw.pot), k = slim(raw.kind);
    const e = { book, type: "expense", amt: readAmt(raw.amt), date: readDate(raw.date, mf), cat, note: raw.note.slice(0, 300) };
    if (book === "business") e.studio = "other"; else Object.assign(e, { pot: p ? POT_KEYS.find(x => x === p || slim(POTS[x].label) === p) || "" : cat ? g.pot : "", kind: k ? Object.keys(KINDS).find(x => x === k || (x === "gave" && k === "give")) || "" : cat ? g.kind : "" });
    return check({ n: r.line, raw, entry: e }, start, today);
  }) };
}
/** Works out a row's status again, after it was read or fixed. */
export function check(r, start = START, today = isoDay()) {
  const e = r.entry, { raw } = r, why = !e.date ? raw.date ? `“${raw.date}” isn't a date` : "No date" : !e.amt ? raw.amt ? /^\D*\d+,\d{1,2}$/.test(raw.amt) ? `Write ${raw.amt} with a full stop` : `“${raw.amt}” isn't an amount` : "No amount" : !e.book ? "Business or personal?" : !e.cat ? raw.cat ? `“${raw.cat}” isn't a ${e.book} category` : "No category" : e.book === "personal" && !e.pot ? `“${raw.pot}” isn't a pot` : e.book === "personal" && !e.kind ? `“${raw.kind}” isn't need, want or gave` : "";
  if (why) return { ...r, status: "fix", why, on: false };
  if (e.date < start) return { ...r, status: "early", why: "", on: false };
  const bad = problem(e, start, today); return bad ? { ...r, status: "fix", why: bad, on: false } : { ...r, status: "ready", why: "", on: true };
}
export const idOf = (hash, n) => `im-${hash}-${n}`;
/** Marks rows that are already saved: this same file's (`had`, or by id), or an entry with the same day, amount, book and category. */
export function compare(file, saved, had = new Set()) {
  const live = saved.filter(e => !e.deleted), ids = new Set(live.map(e => e.id)), key = e => [e.book, e.date, e.amt, e.cat].join("|"), have = new Set(live.filter(e => e.type === "expense").map(key)), seen = {};
  for (const r of file.rows) if (r.status === "ready" || r.status === "copy") seen[key(r.entry)] = (seen[key(r.entry)] || 0) + 1;
  return { ...file, rows: file.rows.map(r => had.has(r.n) || ids.has(idOf(file.hash, r.n)) ? { ...r, status: "done", why: "Already imported", on: false } : r.status !== "ready" ? r : have.has(key(r.entry)) ? { ...r, status: "copy", why: "Looks like an entry you already have", on: false } : seen[key(r.entry)] > 1 ? { ...r, why: "The same row is in your file more than once" } : r) };
}
/** What the chosen rows do to the business balance and each pot. */
export function impact(rows) { const out = {}; for (const r of rows) for (const [k, n] of Object.entries(effects(r.entry))) if (k.startsWith("bal.")) out[k.slice(4)] = (out[k.slice(4)] || 0) + n; return out; }
/** Rows from before Finance started, added up, only to help set the first budgets. */
export function early(rows) {
  const l = rows.filter(r => r.status === "early"), days = [...new Set(l.map(r => r.entry.date))].sort(), sums = {}; for (const r of l) { const k = `${r.entry.book}|${r.entry.cat}`; sums[k] = (sums[k] || 0) + r.entry.amt; }
  return { count: l.length, days: days.length ? Math.round((Date.parse(days.at(-1)) - Date.parse(days[0])) / 864e5) + 1 : 0, from: days[0], to: days.at(-1), rows: Object.entries(sums).map(([k, amt]) => { const [book, cat] = k.split("|"); return { book, cat, label: CATS[book][cat][0], amt }; }).sort((a, b) => b.amt - a.amt) };
}
