// Case studies: one entry here = one card on the homepage + one page at
// /case-studies/<slug>. To fill a gap, replace the [placeholder: …] text.
//
// While an entry still contains a [placeholder] it is hidden completely: no card, no
// page, not in sitemap.xml or llms.txt. It appears by itself on the next deploy once
// the last placeholder is gone.
//
// Text: a string is a paragraph, a nested list is a bullet list, **bold** is bold.
// `tags`, `facts`, `challenges` and `learned` are optional.
//
// Screenshots: put the image in public/assets/img/case-studies/ and add it to `shots`.
import { esc } from "../../shared/assets/js/utils.js";

const IMG = "/assets/img/case-studies/";

export const CASE_STUDIES = [
  {
    slug: "profjero-connect", title: "ProfJero Connect", kind: "Bulk SMS, data bundles and result checkers for Ghana",
    summary: "A payments-first platform where customers buy data, send bulk SMS and get BECE/WASSCE result checker PINs in seconds, with three data providers behind it and automatic failover when one goes down.",
    tags: ["Web App", "Payments", "Cloudflare Workers", "Firebase", "Paystack"],
    url: "https://profjeroconnect.pages.dev", cover: IMG + "connect-home.webp",
    facts: [["Client", "ProfJero Digital Studio (my own product)"], ["Role", "Founder, product designer and full-stack developer"], ["Timeline", "2026 – present"]],
    problem: [
      "In Ghana, small businesses, churches and schools need cheap, reliable ways to reach people: bulk SMS for announcements, and data bundles for staff and customers. Existing options often meant:",
      ["unclear pricing and hidden fees;", "payments that went through while the order never arrived, with no easy refund;", "depending on a single data supplier, so when it went down, sales stopped;", "no simple way for developers to send SMS from their own apps."],
      "I wanted one platform where a customer pays with Mobile Money and gets what they paid for within minutes, or gets their money back automatically."
    ],
    built: [
      { title: "For customers", items: [
        "Data bundles for MTN and other networks, paid by Mobile Money or card through Paystack.",
        "Bulk SMS with custom sender IDs, contact groups, scheduled campaigns and delivery reports.",
        "BECE and WASSCE result checker PINs, delivered instantly by SMS and stored securely in the customer's account.",
        "An SMS API so developers can send messages from their own systems, with API keys and documentation.",
        "A clean dashboard with wallet, order history, notifications and light/dark mode."
      ] },
      { title: "Behind the scenes", items: [
        "**Multi-provider routing:** orders go to one of three wholesale data providers. If one refuses an order or goes offline, the next takes over automatically, with a limit of two providers per order, so a customer is never charged twice.",
        "**Safety guards per provider:** rate limits, a circuit breaker that pauses a failing provider, and a full log of every request.",
        "**Number pre-check:** MTN numbers are checked before payment, so customers can't pay for a number that can't receive data.",
        "**Hold instead of refund:** if delivery fails, the order is held and retried, and refunded automatically after 24 hours if it still can't be delivered.",
        "**Payment confirmation that can't be missed:** the platform confirms payment three independent ways (Paystack's webhook, the checkout page's own check, and a scheduled background check), and each order can be claimed only once, so nothing is delivered twice.",
        "**An admin dashboard covering every service:** sales, profit and success rate by service; a “Needs action” list; provider wallet balances; yearly reports with Excel and PDF export; and alerts that stay visible until the problem is fixed.",
        "**Encrypted checker PINs** (AES-GCM) and secrets stored only in Cloudflare's secret store."
      ] }
    ],
    challenges: [
      ["Payments confirmed too slowly", "Paystack's webhook waited 9.4 seconds for the order to reach the provider before replying, which risked timeouts and duplicate notifications. I changed it to record the payment and reply at once (about 1 second), then process the order in the background, with a scheduled job as a backup."],
      ["Staying inside free-plan limits", "Cloudflare's free plan allows 50 outside requests per run. A payment that hit a refusing provider used 46. I merged database steps, removed repeated reads and queued admin emails for later, bringing the worst case down to 34, with a permanent test that fails if it ever goes above 35."],
      ["A database outage, fixed in a day", "One morning the platform used up Firestore's free daily quota and went offline until the reset. By tracing every read, I found the causes: an admin notification bell rebuilding from whole collections every minute, and a statistics job rereading 30 days of orders every 15 minutes. After caching, smarter scheduling and pausing refreshes when nobody is looking, daily usage dropped to about 15% of the free quota. The platform now warns at 70% and protects payments and deliveries automatically at 85%."],
      ["A supplier locking the account", "An early retry bug resent orders a supplier had already rejected, and the supplier locked the account for spam. I made rejections final, added rate limits and a circuit breaker per provider, and built the multi-provider routing so sales continue even when one supplier is down."]
    ],
    tech: ["React", "TypeScript", "Cloudflare Pages", "Cloudflare Workers", "Cloudflare KV", "Firebase Auth", "Firestore", "Paystack (Mobile Money and card)", "SMS gateway", "Wholesale data provider APIs"],
    results: [[
      "Payments confirm automatically, usually within seconds, with no manual checking needed.",
      "Payment webhook reply time: 9.4 s → about 1 s.",
      "Worst-case requests per payment: 46 → 34 (limit 50).",
      "Database usage: from exceeding the free quota to about 15% of it.",
      "Three data providers with automatic failover, so one supplier's outage doesn't stop sales.",
      "Lighthouse scores for the home page: 100 for accessibility, and 100 on desktop and 97 on mobile for performance."
    ]],
    learned: "Building a payments platform taught me to design for failure first: every outside service will eventually be slow, down or wrong, so every step needs a backup, a limit and a log. It also taught me to measure before optimising. The biggest savings came from finding the real cause in the numbers, not from guessing.",
    shots: [
      { src: IMG + "connect-home.webp", caption: "Homepage with instant data purchase" },
      { src: IMG + "connect-data.webp", caption: "Buying a data bundle" },
      { src: IMG + "connect-api.webp", caption: "SMS API documentation for developers" }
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

const text = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
const list = items => `<ul>${items.map(i => `<li>${text(i)}</li>`).join("")}</ul>`;
const blocks = arr => arr.map(b => Array.isArray(b) ? list(b) : `<p>${text(b)}</p>`).join("");
const tags = arr => `<div class="tags">${arr.map(t => `<span>${esc(t)}</span>`).join("")}</div>`;
// "What I built" is either one list or titled groups of lists.
const built = arr => typeof arr[0] === "string" ? list(arr) : arr.map(g => `<h3>${esc(g.title)}</h3>${list(g.items)}`).join("");

export const renderCaseCards = () => publishedCaseStudies().map(c => `
          <article class="case-card reveal">
            <img src="${c.cover}" alt="${esc(c.title)} website" width="1280" height="800" loading="lazy" decoding="async">
            <div class="case-body">
              <span class="case-kind">${esc(c.kind)}</span>
              <h3>${esc(c.title)}</h3>
              <p>${esc(c.summary)}</p>
              ${c.tags ? tags(c.tags) : ""}
              <a class="service-link" href="/case-studies/${c.slug}">Read the case study<span class="sr-only">: ${esc(c.title)}</span> <i class="fa-solid fa-arrow-right"></i></a>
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
      ${c.facts ? `<section><h2>Overview</h2><dl class="case-facts">${c.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></section>` : ""}
      <section><h2>The problem</h2>${blocks(c.problem)}</section>
      <section><h2>What I built</h2>${built(c.built)}</section>
      <section><h2>Technology</h2>${tags(c.tech)}</section>
      ${c.challenges ? `<section><h2>Challenges and how I solved them</h2>${c.challenges.map(([t, d]) => `<h3>${esc(t)}</h3><p>${text(d)}</p>`).join("")}</section>` : ""}
      <section><h2>Results</h2>${blocks(c.results)}</section>
      ${c.learned ? `<section><h2>What I learned</h2><p>${text(c.learned)}</p></section>` : ""}
      <section><h2>Screenshots</h2><div class="case-shots">${c.shots.map(s => `
        <figure><a href="${s.src}" target="_blank" rel="noopener"><img src="${s.src}" alt="${esc(c.title)}: ${esc(s.caption)}" width="1280" height="800" loading="lazy" decoding="async"></a><figcaption>${esc(s.caption)}</figcaption></figure>`).join("")}</div></section>
      <div class="cta-band">
        <div><h2>Need something like this?</h2><p>Tell me what you want to build and I'll reply with a clear scope and quote.</p></div>
        <a class="btn btn-white" href="/#contact">Start a project <i class="fa-solid fa-arrow-right"></i></a>
      </div>
    </div>
  </main>`;
