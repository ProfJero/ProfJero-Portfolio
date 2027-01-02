// When HQ opens without asking for the password, and where Finance's pages live.
import test from "node:test";
import assert from "node:assert/strict";
import { mayOpen, RECENT, IDLE } from "../sites/portfolio/public/admin/js/hq/lock.js";
import { NAV, ITEMS, FINANCE, accessFor, allowed, homeOf } from "../sites/portfolio/public/admin/js/nav.js";
const now = Date.parse("2027-01-04T10:00:00Z"), min = 6e4;

test("a recent sign-in opens HQ; an old or unknown one doesn't", () => {
  assert.equal(RECENT, 30 * min); assert.equal(IDLE, 10 * min);
  assert.ok(mayOpen({ now, signedIn: now - 29 * min })); assert.ok(!mayOpen({ now, signedIn: now - 30 * min })); assert.ok(!mayOpen({ now })); assert.ok(!mayOpen({ now, signedIn: NaN }));
});
test("while in use it stays open, however old the sign-in is", () => { assert.ok(mayOpen({ now, until: now + 1, signedIn: now - 5 * 60 * min })); assert.ok(!mayOpen({ now, until: now, signedIn: now - 31 * min })); });
test("once it has locked, only confirming again opens it", () => { assert.ok(!mayOpen({ now, signedIn: now - 12 * min, locked: now - min })); assert.ok(mayOpen({ now, signedIn: now - min, locked: now - 2 * min })); });
test("every Finance page is in HQ, once, and only for the owner's own account", () => {
  assert.deepEqual([...FINANCE].sort(), ["assets", "bills", "budgets", "business", "entries", "finance-reports", "goals", "insights", "loans", "money", "owner", "pay", "pots", "prepaid", "susu"]);
  assert.ok(FINANCE.every(k => ITEMS[k].group === "hq" && ITEMS[k].sub)); assert.equal(NAV.filter(g => g.items.some(i => i.perm === "finance")).length, 1);
  const owner = { ...accessFor(true, {}), finance: true }, full = accessFor(false, { role: "full" }), fake = { ...full, finance: true };
  for (const k of FINANCE) { assert.ok(allowed(owner, ITEMS[k])); assert.ok(!allowed(full, ITEMS[k])); assert.ok(!allowed(fake, ITEMS[k])); } assert.ok(!FINANCE.includes(homeOf(owner)));
});
