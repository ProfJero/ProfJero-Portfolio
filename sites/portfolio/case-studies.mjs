// Case studies: one entry here = one card on the homepage + one page at
// /case-studies/<slug>. To fill a gap, replace the [placeholder: …] text.
//
// While an entry still contains a [placeholder] it is hidden completely: no card, no
// page, not in sitemap.xml or llms.txt. It appears by itself on the next deploy once
// the last placeholder is gone.
//
// Text: a string is a paragraph, a nested list is a bullet list, **bold** is bold.
// A site name such as example.pages.dev becomes a link.
// `tags`, `facts`, `challenges`, `quote` ({ text, name, role, photo }), `learned` and `shotsNote` are optional.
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
    slug: "profjero-edupro", title: "ProfJero Edu & EduPro", kind: "A digital classroom for Ghanaian SHS learners, teachers and schools",
    summary: "A learning platform with courses, live classes, in-browser coding and science labs, and an AI study companion grounded in the GES/NaCCA curriculum. It works on any phone, even on slow data, and offline.",
    tags: ["Web App", "Education", "PWA", "AI", "React", "Supabase"],
    url: "https://profjero-edupro.pages.dev", cover: IMG + "edupro-home.webp",
    facts: [["Client", "ProfJero Digital Studio (my own product). ProfJero Edu (free) and ProfJero EduPro (premium) are its two plans."], ["Role", "Founder, product designer and full-stack developer"], ["Timeline", "March 2026 – present"]],
    problem: [
      "Too many “online learning” platforms are filing cabinets: teachers upload PDFs and students download them. Real learning needs structure, practice, feedback and people.",
      "Ghanaian SHS learners face extra barriers:",
      ["expensive, limited data, which makes heavy learning platforms hard to use;", "few computers and little lab equipment, so practical subjects stay theoretical;", "teachers with large classes, who struggle to see who is falling behind until exams;", "platforms built for other countries' curricula."]
    ],
    built: [
      { title: "For learners", text: "ProfJero Edu brings the classroom online (a teacher, a board, a timetable, classmates, practical activities, assessments and honest feedback) and makes it work on the phones and data plans learners actually have.", items: [
        "**Self-paced and teacher-led courses** with worked examples, practical tasks, quizzes and projects. The first full course, “SHS 1 Computing (Year 1): Simplified Self-Study Course”, covers the full Year 1 Computing curriculum in simple language, with Python practice (18.2 hours).",
        "**Offline lessons** and an installable app that works on any phone, even on slow data.",
        "**EduLab:** a Code Lab (Python, JavaScript, SQL and web pages in the browser), a Science Lab (circuits, projectiles, titration) and a Math Lab (graphs, probability). Labs can sit inside lessons.",
        "**EduIntelligence:** an AI Companion that explains, guides, quizzes and summarises, grounded in the approved GES/NaCCA curriculum.",
        "**Challenge Arena:** optional levels, XP, streaks, badges and a leaderboard, with an opt-out.",
        "**Verifiable certificates** that anyone can check online."
      ] },
      { title: "For teachers", items: [
        "A block-based lesson builder with autosave, question banks, auto-graded quizzes and rubrics.",
        "Live classes on Google Meet, Zoom or Jitsi, with attendance recorded.",
        "A class board, “Raise your hand”, discussions and Q&A, a real timetable, and marked work with personal feedback.",
        "Early warnings that show who is falling behind.",
        "A Resource Studio for lesson plans, notes and question banks."
      ] },
      { title: "For schools", items: [
        "A private, isolated workspace for each school.",
        "Academic years, terms, classes and streams, bulk student import and teacher invites.",
        "Attendance, performance and completion reports."
      ] },
      { title: "For everyone", items: [
        "**One account, switchable roles:** no logging out to move between learner and teacher.",
        "**Free must mean useful:** the free plan includes the full learning journey. EduPro adds unlimited courses and classes, more AI requests (150 a day for learners instead of 15), premium courses, advanced analytics and priority support. It never holds learning hostage."
      ] },
      { title: "Design principles", items: [
        "**Built for low bandwidth:** lightweight pages, compressed media, an installable app and offline lessons.",
        "**Privacy by default:** only necessary data is collected, school data is isolated, and young learners' records are treated with special care.",
        "**Practical over passive:** every course is built around doing.",
        "**People at the centre:** teachers remain the heart of learning; technology gives them time back.",
        "**Local roots, global reach:** designed for Ghanaian classrooms, ready for institutions anywhere, across countries and time zones."
      ] }
    ],
    challenges: [
      ["Learning on expensive, unreliable data", "I kept pages light, compressed all media through Cloudinary, and made the platform an installable app that saves lessons for offline study. Progress syncs automatically when the learner reconnects."],
      ["Practicals without a lab", "The Code, Science and Math Labs run entirely in the browser, so a learner with only a phone can write Python, run a titration or plot a graph without installing anything."],
      ["Keeping AI helpful and safe for students", "The AI Companion looks up the approved GES/NaCCA curriculum, and the learner's own lesson when they are in one, before it answers, and it is instructed never to invent curriculum codes. It is set up to guide learners through graded work with hints instead of doing it for them, to keep answers age-appropriate, not to ask for personal details, and to point learners with a worry to a trusted adult. Daily request limits on each plan keep costs predictable."],
      ["Keeping each school's data private", "Every school gets its own isolated workspace, so learners and records never mix between schools."]
    ],
    tech: ["React", "TypeScript", "Vite", "Supabase (database and accounts)", "Cloudinary (media)", "Cloudflare Pages", "Installable PWA with offline lessons", "Google Gemini (AI Companion)"],
    results: ["ProfJero Edu is in its pilot phase, with public pricing to be announced."],
    learned: "Building for Ghanaian classrooms meant designing for real conditions first: slow data, shared phones and few lab resources. A feature only mattered if it still worked under those conditions.",
    shotsNote: "Taken from a test copy with made-up names.",
    shots: [
      { src: IMG + "edupro-home.webp", caption: "Home page with the classroom demo" },
      { src: IMG + "edupro-lab.webp", caption: "Science Lab: building and measuring a circuit in the browser" },
      { src: IMG + "edupro-ai.webp", caption: "AI Companion with its Explain, Guide me, Quiz me and Summarise modes" },
      { src: IMG + "edupro-editor.webp", caption: "The teacher's block-based lesson builder" },
      { src: IMG + "edupro-insights.webp", caption: "Course insights showing who may be falling behind" }
    ]
  },
  {
    slug: "digital-bridge-initiative", title: "Digital Bridge Initiative", kind: "Website, learning platform and admin tools for a rural tech non-profit",
    summary: "The digital home of a non-profit bringing IT skills to young people in underserved Ghanaian communities: programmes, events, registration, donations and a blog on the website, plus DBI Learn, a free offline-ready learning platform with verifiable certificates.",
    tags: ["Website", "E-learning", "Non-profit", "Firebase", "Supabase", "Cloudflare Pages"],
    url: "https://digitalbridgeinitiative.pages.dev", cover: IMG + "dbi-home.webp",
    facts: [["Client", "Digital Bridge Initiative (formerly Rural Tech Hub), a non-profit based in Ayeldu, Central Region, Ghana"], ["Role", "Co-founder and Executive Director; designed and built the website, the DBI Learn platform and the admin tools"], ["Timeline", "March 2025 – present"], ["Live", "digitalbridgeinitiative.pages.dev and dbi-learn.pages.dev"]],
    problem: [
      "Digital Bridge Initiative was founded by three friends, Benjamin, Abel and Godsway, who saw talented young people in rural communities being left behind because they had little access to digital tools or IT training. Its mission is to equip young students in underserved areas with essential IT skills, including programming, graphic design, digital marketing and tech innovation.",
      "The organisation started in March 2025 and held its first training on 4 July 2025, introducing students to computer basics and Microsoft Word and Excel. As it grew, it needed:",
      ["a credible public website to attract students, volunteers, partners and sponsors;", "online registration for programmes and events;", "a place for learners to keep learning between sessions, on phones and with little data;", "a way to prove what learners had achieved;", "simple tools for a small volunteer team to keep the site up to date."]
    ],
    built: [
      { title: "The public website", items: [
        "Programmes and courses (Software Development, Multimedia, Data Analysis, Digital Marketing & Branding, IT Solutions & Innovations), each showing students enrolled against a target, with its lead mentor.",
        "Events with Ongoing and Upcoming tabs, and online event registration.",
        "Programme registration, a “Support Us” donation page, and a volunteer sign-up on a dedicated site (dbi-impact.pages.dev).",
        "A blog with likes, comments and view counts, covering stories such as the BridgeCode26 web development bootcamp (28 July – 14 August 2026, at the Ayeldu ICT Centre) and an AI & Robotics training with Molex Foundation Africa and the Ghana Education Service (February 2026).",
        "A news and notification panel, a newsletter sign-up, impact figures, testimonials and the founders' story.",
        "Events, blog posts, notifications and figures load from Firestore, so the team updates them without touching code."
      ] },
      { title: "DBI Learn: the learning platform", items: [
        "Free courses across eight tracks: Digital Skills, Software Development, Data Analysis, Graphics & Multimedia, Cybersecurity, Digital Marketing, Networking & Cloud, and Artificial Intelligence.",
        "**Offline learning:** learners download whole courses, lessons and quizzes, study with zero data, and their progress syncs when they reconnect.",
        "Installable on Android, iPhone or desktop.",
        "Instant-feedback quizzes that explain why each answer is right.",
        "Streaks, XP, a weekly leaderboard and badges.",
        "**Verifiable certificates,** each with a unique ID and QR code that employers and schools can check without an account.",
        "Course discussions for questions to instructors and peers, and a “Teach” area for instructors."
      ] },
      { title: "Assessment platform and admin tools", items: [
        "**DBI Assess:** quizzes, tests and exams for students who attend DBI's programmes in person. It marks answers automatically where it can and sends written answers to a teacher's marking queue.",
        "**Admin tools** for managing events, blog posts, notifications, registrations, learners, courses and certificates."
      ] }
    ],
    challenges: [
      ["Learners with expensive data and shared phones", "DBI Learn downloads whole courses for offline study and syncs progress automatically when the learner is back online, so a learner can study a full lesson on zero data."],
      ["Making achievements count", "Certificates carry a unique ID and QR code, and a public verify page lets employers and schools confirm them in seconds, which gives rural learners proof that's taken seriously."],
      ["A small volunteer team running the site", "Events, blog posts, notifications and impact figures are stored in Firestore and managed from the admin side, so no one needs to edit code to keep the site current."]
    ],
    tech: ["HTML5", "CSS3", "JavaScript", "Bootstrap", "jQuery", "Firebase Firestore", "React (DBI Learn)", "Supabase (DBI Learn)", "Cloudflare Pages"],
    results: [
      [
        "The organisation reports 80+ students trained in IT skills, 8+ mentors and volunteers, and 6+ rural communities served.",
        "Partnerships with schools, the Ghana Education Service and Molex Foundation Africa, and sponsorship from Golden Apple Barbering Studio (GABS)."
      ]
    ],
    quote: { text: "ProfJero built a system that lets us manage registrations, send updates to students and run assessments online. It has made our work more organised.", name: "Abel", role: "System Admin, Digital Bridge Initiative" },
    learned: "Working with a non-profit taught me to build for the people who run it, not just those who visit it: tools a volunteer can update in minutes matter as much as the public pages.",
    shotsNote: "DBI Learn and DBI Assess are shown from test copies with made-up names.",
    shots: [
      { src: IMG + "dbi-home.webp", caption: "Public website" },
      { src: IMG + "dbi-programs.webp", caption: "Programmes, with students enrolled against each target" },
      { src: IMG + "dbi-quiz.webp", caption: "DBI Learn: a quiz explains why each answer is right" },
      { src: IMG + "dbi-certificate.webp", caption: "A verifiable certificate with its ID and QR code" },
      { src: IMG + "dbi-marking.webp", caption: "DBI Assess: the teacher's marking queue" }
    ]
  }
];

export const isDraft = c => JSON.stringify(c).includes("[placeholder");
export const publishedCaseStudies = () => CASE_STUDIES.filter(c => !isDraft(c));

const text = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
  .replace(/\b[\w-]+\.pages\.dev\b/g, h => `<a href="https://${h}" target="_blank" rel="noopener">${h}</a>`);
const list = items => `<ul>${items.map(i => `<li>${text(i)}</li>`).join("")}</ul>`;
const blocks = arr => arr.map(b => Array.isArray(b) ? list(b) : `<p>${text(b)}</p>`).join("");
const tags = arr => `<div class="tags">${arr.map(t => `<span>${esc(t)}</span>`).join("")}</div>`;
// "What I built" is either one list or titled groups of lists.
const built = arr => typeof arr[0] === "string" ? list(arr) : arr.map(g => `<h3>${esc(g.title)}</h3>${g.text ? `<p>${text(g.text)}</p>` : ""}${list(g.items)}`).join("");

const quote = q => `<figure class="case-quote"><blockquote>“${esc(q.text)}”</blockquote><figcaption>${q.photo ? `<img src="${q.photo}" alt="" width="64" height="64" loading="lazy" decoding="async">` : ""}<div><strong>${esc(q.name)}</strong><span>${esc(q.role)}</span></div></figcaption></figure>`;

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
      ${c.facts ? `<section><h2>Overview</h2><dl class="case-facts">${c.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${text(v)}</dd></div>`).join("")}</dl></section>` : ""}
      <section><h2>The problem</h2>${blocks(c.problem)}</section>
      <section><h2>What I built</h2>${built(c.built)}</section>
      <section><h2>Technology</h2>${tags(c.tech)}</section>
      ${c.challenges ? `<section><h2>Challenges and how I solved them</h2>${c.challenges.map(([t, d]) => `<h3>${esc(t)}</h3><p>${text(d)}</p>`).join("")}</section>` : ""}
      <section><h2>Results</h2>${blocks(c.results)}${c.quote ? quote(c.quote) : ""}</section>
      ${c.learned ? `<section><h2>What I learned</h2><p>${text(c.learned)}</p></section>` : ""}
      <section><h2>Screenshots</h2>${c.shotsNote ? `<p>${esc(c.shotsNote)}</p>` : ""}<div class="case-shots">${c.shots.map(s => `
        <figure><a href="${s.src}" target="_blank" rel="noopener"><img src="${s.src}" alt="${esc(c.title)}: ${esc(s.caption)}" width="1280" height="800" loading="lazy" decoding="async"></a><figcaption>${esc(s.caption)}</figcaption></figure>`).join("")}</div></section>
      <div class="cta-band">
        <div><h2>Need something like this?</h2><p>Tell me what you want to build and I'll reply with a clear scope and quote.</p></div>
        <a class="btn btn-white" href="/#contact">Start a project <i class="fa-solid fa-arrow-right"></i></a>
      </div>
    </div>
  </main>`;
