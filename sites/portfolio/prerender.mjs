// Portfolio build hook: fills the <!--ssr:*--> markers in the built HTML with the
// default content so crawlers (and visitors without JavaScript) always get real,
// readable HTML, and writes static fallbacks for the feeds. Live Firestore content
// replaces it at runtime (browser) and at the edge (Pages Functions).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { CASE_STUDIES, isDraft, renderCaseCards, renderCasePage } from "./case-studies.mjs";

export default async function prerender(dist) {
  const mod = p => import(new URL(`assets/js/${p}`, dist));
  const [{ homeSections, fillMarkers, faqSchema, renderPostCard, byNewest, renderFooterServices }, D, { SEED_POSTS }, { readingTime }, P, { esc }, { SITE }] =
    await Promise.all([mod("render.js"), mod("defaults.js"), mod("seed-posts.js"), mod("utils.js"), mod("portfolio.js"), mod("utils.js"), mod("config.js")]);
  const posts = SEED_POSTS.map(p => ({ ...p, id: p.slug, views: 0, likes: 0, commentCount: 0, readingTime: readingTime(p.content) }));

  // {{email}}, {{phone}} and {{whatsapp}} come from CONTACT in shared/assets/js/config.js.
  const css = (await readFile(new URL("assets/css/portfolio.css", dist), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
  for (const f of ["index", "blog", "post", "profile"]) {
    const file = new URL(`${f}.html`, dist);
    // The small portfolio stylesheet is inlined so it adds no render-blocking request.
    const html = P.fillContact(await readFile(file, "utf8")).replace('<link rel="stylesheet" href="/assets/css/portfolio.css">', () => `<style>${css}</style>`);
    await writeFile(file, fillMarkers(html, { "footer-services": renderFooterServices(D.DEFAULT_STUDIOS), "case-studies": renderCaseCards() }));
  }
  const settings = P.portfolioSettings(D.DEFAULT_SETTINGS);

  const home = await readFile(new URL("index.html", dist), "utf8");
  let out = fillMarkers(home, homeSections({
    settings, skills: D.DEFAULT_SKILLS, studios: D.DEFAULT_STUDIOS, projects: D.DEFAULT_PROJECTS,
    testimonials: D.DEFAULT_TESTIMONIALS, experience: D.DEFAULT_EXPERIENCE, posts, team: P.portfolioCollection("team", D.DEFAULT_TEAM)
  }));
  out = out.replace(/(<script type="application\/ld\+json" id="faq-schema">)[\s\S]*?(<\/script>)/, `$1${faqSchema(settings.faqs)}$2`);
  await writeFile(new URL("index.html", dist), out);

  const blog = await readFile(new URL("blog.html", dist), "utf8");
  await writeFile(new URL("blog.html", dist), fillMarkers(blog, { "blog-list": [...posts].sort(byNewest).map(p => renderPostCard(p)).join("") }));

  // Case study pages reuse the blog page's <head>, header and footer.
  const shell = await readFile(new URL("blog.html", dist), "utf8");
  await mkdir(new URL("case-studies/", dist), { recursive: true });
  for (const c of CASE_STUDIES) {
    const url = `${SITE.url}/case-studies/${c.slug}`, title = `${c.title} case study | ProfJero`, image = SITE.url + c.cover;
    const schema = { "@context": "https://schema.org", "@type": "Article", headline: `${c.title} case study`, description: c.summary, url, image, author: { "@type": "Person", "@id": `${SITE.url}/#person`, name: "Benjamin Amoako" } };
    const page = shell
      .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)}</title>`)
      .replace(/(<meta (?:name="description"|property="og:description"|name="twitter:description") content=")[^"]*/g, (_, a) => a + esc(c.summary))
      .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*/g, (_, a) => a + esc(title))
      .replace(/(<meta (?:property="og:image"|name="twitter:image") content=")[^"]*/g, (_, a) => a + image)
      .replace(/(<link rel="canonical" href="|<meta property="og:url" content=")[^"]*/g, (_, a) => a + url)
      .replace(/(<meta name="robots" content=")[^"]*/, (m, a) => isDraft(c) ? `${a}noindex, follow` : m)
      .replace(/(<script type="application\/ld\+json">)[\s\S]*?(<\/script>)/, (_, a, b) => a + JSON.stringify(schema).replace(/</g, "\\u003c") + b)
      .replace(/<main id="main">[\s\S]*<\/main>/, () => renderCasePage(c))
      .replace("/assets/js/blog.js", "/assets/js/page.js");
    await writeFile(new URL(`case-studies/${c.slug}.html`, dist), page);
  }

  // Static fallbacks for the feeds (Pages Functions serve live versions).
  const { sitemap, rss, llms } = await import("./functions/_lib/feeds.js");
  const data = { settings, studios: D.DEFAULT_STUDIOS, projects: D.DEFAULT_PROJECTS, skills: D.DEFAULT_SKILLS, posts };
  await writeFile(new URL("sitemap.xml", dist), sitemap(posts));
  await writeFile(new URL("rss.xml", dist), rss(posts));
  await writeFile(new URL("llms.txt", dist), llms(data));
  await writeFile(new URL("llms-full.txt", dist), llms(data, true));
}
