// Case studies: one entry here = one card on the homepage + one page at
// /case-studies/<slug>. To fill a gap, replace the [placeholder: …] text.
//
// While an entry still contains a [placeholder], its page tells search engines not
// to index it and stays out of sitemap.xml and llms.txt; both switch on by themselves
// once the last placeholder is gone.
//
// Screenshots: put the image in public/assets/img/case-studies/ and set `src`.
// An entry without `src` shows a dashed placeholder box with its caption.
import { esc } from "../../shared/assets/js/utils.js";

const IMG = "/assets/img/case-studies/";

export const CASE_STUDIES = [
  {
    slug: "profjero-connect", title: "ProfJero Connect", kind: "SMS, data bundles and result checkers",
    summary: "A bulk SMS, data bundle and result checker platform with automatic payment confirmation, provider failover and an SMS API for developers.",
    url: "https://profjeroconnect.pages.dev", cover: IMG + "connect-home.webp",
    problem: [
      "Schools, churches and small businesses in Ghana need to reach people by SMS, buy data and get exam result checkers. ProfJero Connect brings the three together in one place, paid for with Mobile Money or card.",
      "[placeholder: who asked for this or what you saw that made you build it, and how people were doing it before]"
    ],
    built: [
      "Bulk SMS from a customer's own sender name, with personalised and scheduled messages",
      "Data bundles for MTN, Telecel and AirtelTigo, and BECE/WASSCE result checkers",
      "Paystack payments that are confirmed automatically",
      "Three data providers with automatic failover and a smart routing design, so an order does not depend on a single provider",
      "A refund and hold system for orders that cannot be delivered",
      "An admin dashboard with yearly reports",
      "An SMS API so developers can send messages from their own systems"
    ],
    tech: ["Cloudflare Workers", "Cloudflare Pages", "Firebase", "TypeScript", "Hono", "React", "Paystack"],
    results: [
      "Live and open to the public, with published prices and API documentation.",
      "[placeholder: numbers you can prove, such as messages sent, orders delivered, customers or delivery rate]"
    ],
    shots: [
      { src: IMG + "connect-home.webp", caption: "Homepage with instant data purchase" },
      { src: IMG + "connect-api.webp", caption: "SMS API documentation for developers" },
      { caption: "[placeholder: screenshot of the admin dashboard and yearly report, with customer details hidden]" }
    ]
  },
  {
    slug: "profjero-edupro", title: "ProfJero EduPro", kind: "Digital learning platform",
    summary: "A learning platform for Ghanaian SHS students, teachers and schools, with courses, live classes, coding and science labs and offline lessons.",
    url: "https://profjero-edupro.pages.dev", cover: IMG + "edupro-home.webp",
    problem: [
      "Many online learning platforms are filing cabinets: teachers upload PDFs and students download them. Learners need structure, practice and feedback, on the phones and data plans they actually have.",
      "[placeholder: the school, teacher or student experience that started this project]"
    ],
    built: [
      "Structured courses with timed assessments, assignments and certificates that can be verified online",
      "Live classes and class discussions that learners join with a code",
      "Labs in the browser: Python, JavaScript and SQL, plus science and maths simulations",
      "An AI study companion built around the GES/NaCCA curriculum",
      "Lightweight pages, an installable app and offline lessons for learners on limited data"
    ],
    tech: ["[placeholder: front end]", "[placeholder: back end and database]", "Cloudflare Pages"],
    results: [
      "Live, with free accounts open to learners and teachers.",
      "[placeholder: learners, teachers or schools using it, courses published, or feedback you have received]"
    ],
    shots: [
      { src: IMG + "edupro-home.webp", caption: "Homepage" },
      { src: IMG + "edupro-courses.webp", caption: "Course catalogue with subject filters" },
      { caption: "[placeholder: screenshot of a live class, a lab or the teacher dashboard]" }
    ]
  },
  {
    slug: "digital-bridge-initiative", title: "Digital Bridge Initiative", kind: "Website, assessment platform and admin portal",
    summary: "The website, assessment platform and admin portal behind a non-profit that teaches digital skills in underserved communities.",
    url: "https://digitalbridgeinitiative.pages.dev", cover: IMG + "dbi-events.webp",
    problem: [
      "Digital Bridge Initiative (formerly Rural Tech Hub) teaches IT skills to young people in underserved communities. It needed a public home for its programmes and events, and a better way to manage training, learners and assessments.",
      "[placeholder: how registration, assessments and records were handled before]"
    ],
    built: [
      "A public website for programmes, events, registration, volunteering and support",
      "An assessment platform for learners",
      "An admin portal for managing training, learners and assessments",
      "[placeholder: the two or three features the team uses most]"
    ],
    tech: ["HTML5", "CSS3", "JavaScript", "Bootstrap", "Firestore", "Cloudflare Pages"],
    results: [
      "The organisation reports that the systems “greatly improved how we manage training, learners, assessments and administration”.",
      "[placeholder: learners registered, assessments completed or hours saved]"
    ],
    shots: [
      { src: IMG + "dbi-home.webp", caption: "Public website" },
      { src: IMG + "dbi-events.webp", caption: "Events page with countdown and registration" },
      { caption: "[placeholder: screenshot of the assessment platform or admin portal, with learner details hidden]" }
    ]
  }
];

export const isDraft = c => JSON.stringify(c).includes("[placeholder");
export const publishedCaseStudies = () => CASE_STUDIES.filter(c => !isDraft(c));

const text = t => esc(t).replace(/\[placeholder[^\]]*\]/g, m => `<mark class="ph">${m}</mark>`);

export const renderCaseCards = () => CASE_STUDIES.map(c => `
          <article class="case-card reveal">
            <img src="${c.cover}" alt="${esc(c.title)} website" width="1280" height="800" loading="lazy" decoding="async">
            <div class="case-body">
              <span class="case-kind">${esc(c.kind)}</span>
              <h3>${esc(c.title)}</h3>
              <p>${esc(c.summary)}</p>
              <a class="service-link" href="/case-studies/${c.slug}" aria-label="Read the ${esc(c.title)} case study">Read the case study <i class="fa-solid fa-arrow-right"></i></a>
            </div>
          </article>`).join("");

/** The page's <main>, placed inside the shared header and footer by prerender.mjs. */
export const renderCasePage = c => `<main id="main">
    <section class="page-hero">
      <div class="container case-page">
        <nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/#case-studies">Case studies</a><span>/</span><span>${esc(c.title)}</span></nav>
        <h1>${esc(c.title)}</h1>
        <p>${esc(c.summary)}</p>
        <div class="btn-row"><a class="btn btn-primary" href="${c.url}" target="_blank" rel="noopener">Visit the live site <i class="fa-solid fa-arrow-up-right-from-square"></i></a></div>
      </div>
    </section>
    <div class="container case-page case-sections">
      <section><h2>The problem</h2>${c.problem.map(p => `<p>${text(p)}</p>`).join("")}</section>
      <section><h2>What I built</h2><ul>${c.built.map(p => `<li>${text(p)}</li>`).join("")}</ul></section>
      <section><h2>Technology</h2><div class="tags">${c.tech.map(t => `<span>${text(t)}</span>`).join("")}</div></section>
      <section><h2>Results</h2>${c.results.map(p => `<p>${text(p)}</p>`).join("")}</section>
      <section><h2>Screenshots</h2><div class="case-shots">${c.shots.map(s => `
        <figure>${s.src ? `<a href="${s.src}" target="_blank" rel="noopener"><img src="${s.src}" alt="${esc(c.title)}: ${esc(s.caption)}" width="1280" height="800" loading="lazy" decoding="async"></a><figcaption>${esc(s.caption)}</figcaption>` : `<div class="ph-box">${text(s.caption)}</div>`}</figure>`).join("")}</div></section>
      <div class="cta-band">
        <div><h2>Need something like this?</h2><p>Tell me what you want to build and I'll reply with a clear scope and quote.</p></div>
        <a class="btn btn-white" href="/#contact">Start a project <i class="fa-solid fa-arrow-right"></i></a>
      </div>
    </div>
  </main>`;
