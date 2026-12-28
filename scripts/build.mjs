// Builds one (or every) site of the monorepo into sites/<site>/dist:
//   1. copy shared/          (modules, styles, images used by both sites)
//   2. overlay sites/<site>/public/   (that site's own pages and files win)
//   3. run sites/<site>/<hook>.mjs    (pre-render HTML, sitemap, llms.txt …)
//   4. stamp every local .js/.css URL with ?b=<content hash> so browsers never
//      mix cached modules from two deployments (that silently breaks all JS)
//
//   node scripts/build.mjs portfolio | hub | all
//
// Cloudflare Pages: root directory sites/<site>, build command
// `node ../../scripts/build.mjs <site>`, output directory `dist`.
import { cp, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url);
const HOOKS = { portfolio: "prerender.mjs", hub: "pages.mjs" };
const skip = src => !/(^|[\\/])(\.DS_Store|\.wrangler|node_modules)$/.test(src);

// Every module we ship is syntax-checked first, so a typo fails the build
// instead of breaking a page in production.
async function checkSyntax(dirs) {
  const bad = [];
  for (const d of dirs) {
    let files = [];
    try { files = (await walk(fileURLToPath(new URL(d, ROOT)))).filter(f => /\.m?js$/.test(f)); } catch { continue; }
    for (const f of files) {
      const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
      if (r.status !== 0) bad.push(`${f}\n${(r.stderr || "").split("\n").slice(0, 5).join("\n")}`);
    }
  }
  if (bad.length) throw new Error(`Syntax errors:\n\n${bad.join("\n\n")}`);
}

async function build(site) {
  const t = Date.now();
  const siteDir = new URL(`sites/${site}/`, ROOT);
  const dist = new URL("dist/", siteDir);
  await rm(dist, { recursive: true, force: true });
  await cp(new URL("shared/", ROOT), dist, { recursive: true, filter: skip });
  await cp(new URL("public/", siteDir), dist, { recursive: true, filter: skip });
  // The preview's test accounts never ship with the live site.
  if (process.env.CF_PAGES_BRANCH === "main") for (const f of ["assets/js/demo-db.js", "assets/js/demo-data.js", "assets/demo", "admin/manifest-sample.webmanifest"]) await rm(new URL(f, dist), { recursive: true, force: true });
  const hook = await import(pathToFileURL(fileURLToPath(new URL(HOOKS[site], siteDir))));
  await hook.default(dist);
  const v = await stampVersions(fileURLToPath(dist));
  const files = await countFiles(fileURLToPath(dist));
  console.log(`✓ ${site}: ${files} files, assets v=${v} → ${fileURLToPath(dist)} (${Date.now() - t} ms)`);
}

async function walk(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    e.isDirectory() ? await walk(p, out) : out.push(p);
  }
  return out;
}

// Local module/style specifiers: ./x.js, ../x.js, /assets/x.js (not //cdn or https://).
const LOCAL = String.raw`(?:\.{1,2}/|/(?!/))[^"'?#\s]+\.(?:js|css)`;
const JS_SPEC = new RegExp(String.raw`(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(${LOCAL})\2`, "g");
const HTML_REF = new RegExp(String.raw`(\s(?:src|href)=)(["'])(${LOCAL})\2`, "g");

async function stampVersions(dir) {
  const files = await walk(dir);
  const code = files.filter(f => /\.(js|mjs|css|html)$/.test(f) && !/[\\/](sw|_worker)\.js$/.test(f));
  const hash = createHash("sha256");
  for (const f of code.filter(f => /\.(js|css)$/.test(f)).sort()) hash.update(await readFile(f));
  const v = hash.digest("hex").slice(0, 10);
  for (const f of code) {
    const src = await readFile(f, "utf8");
    const re = f.endsWith(".html") ? HTML_REF : JS_SPEC;
    // (?b= and not ?v=: service workers from before December 2026 stored any ?v= file without checking it.)
    // Each file also says which build it belongs to. While a deploy rolls out, a server can answer a new address with
    // an old file; the service worker (pwa-sw.js) uses this mark to refuse it.
    const out = src.replace(re, (_, pre, q, spec) => `${pre}${q}${spec}?b=${v}${q}`) + (f.endsWith(".html") ? "" : `\n/*pj-build:${v}*/\n`);
    if (out !== src) await writeFile(f, out);
  }
  // Guard: fail the build if any local module import was left unversioned.
  for (const f of code.filter(f => /\.js$/.test(f))) {
    const left = (await readFile(f, "utf8")).match(new RegExp(String.raw`(?:\bfrom\s*|\bimport\s*\(\s*)["']${LOCAL}["']`, "g"));
    if (left) throw new Error(`Unversioned import in ${f}: ${left[0]}`);
  }
  await writeAppFiles(dir, v);
  return v;
}

// version.json: the live version, and every file each installable app needs, so a new version is stored whole or not at all.
const APPS = { admin: "/admin/", portal: "/portal/" };
async function writeAppFiles(dir, v) {
  const apps = {};
  for (const [app, scope] of Object.entries(APPS)) {
    const seen = new Set();
    const visit = async path => {
      let src; try { src = await readFile(join(dir, path), "utf8"); } catch { return; }      // e.g. the sample data, removed from the live build
      if (seen.has(path)) return;
      seen.add(path);
      for (const m of src.matchAll(new RegExp(String.raw`(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\s(?:src|href)=)["']([^"'?#\s]+\.(?:js|css))\?b=${v}["']`, "g"))) await visit(new URL(m[1], `http://x${path}`).pathname);
    };
    await visit(`${scope}index.html`);
    seen.delete(`${scope}index.html`);
    if (seen.size) apps[app] = [...seen].sort();
  }
  await writeFile(join(dir, "version.json"), JSON.stringify({ version: v, apps }));
}

// Node 18-compatible recursive count (Cloudflare's default build image).
async function countFiles(dir) {
  let n = 0;
  for (const e of await readdir(dir, { withFileTypes: true })) n += e.isDirectory() ? await countFiles(join(dir, e.name)) : 1;
  return n;
}

const arg = process.argv[2] || "all";
const sites = arg === "all" ? Object.keys(HOOKS) : [arg];
await checkSyntax(["shared/assets/js/", ...sites.flatMap(s => [`sites/${s}/public/assets/js/`, `sites/${s}/public/admin/js/`, `sites/${s}/functions/`]), "scripts/"]);
for (const s of sites) {
  if (!HOOKS[s]) { console.error(`Unknown site "${s}". Use: ${Object.keys(HOOKS).join(" | ")} | all`); process.exit(1); }
  await build(s);
}
