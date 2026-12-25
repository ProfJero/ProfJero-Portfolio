// Default ProfJero Hub content (Firestore document settings/hub overrides it — edit in the admin dashboard).
export const HUB_SETTINGS = {
  heroEyebrow: "Digital Studio and Creative Studio are open now",
  heroTitle: "Building Solutions. Empowering Lives.",
  heroIntro: "ProfJero Hub builds websites, apps and business systems, and brands products for businesses, schools and events across Ghana. We also run our own platforms: ProfJero Connect and ProfJero EduPro.",
  heroBackground: "/assets/img/hub/hero-wall.webp",
  heroOverlay: 80,
  waterEffect: true,
  aboutTitle: "Studios that deliver. Platforms you can use today.",
  about: [
    "ProfJero Hub was founded by Benjamin Amoako (ProfJero), a full-stack developer and IT trainer from Cape Coast, Ghana. It started with building websites and systems for local organisations.",
    "Today Digital Studio and Creative Studio deliver work for clients, while ProfJero Connect and ProfJero EduPro are platforms anyone can use. Nourish Studio and Agro Studio are coming soon."
  ],
  mission: "Building solutions: practical, well-made software, brands and tools that help people and businesses grow.",
  vision: "Empowering lives: communities across Ghana with the digital tools, skills and support to do more for themselves.",
  values: [
    { icon: "fa-solid fa-gem", title: "Quality first", text: "Every website, system and product is checked against a clear standard before it reaches you." },
    { icon: "fa-solid fa-handshake", title: "Honest pricing", text: "Written quotes, clear timelines and no hidden fees." },
    { icon: "fa-solid fa-bolt", title: "Fast & reliable", text: "We communicate quickly and deliver on the dates we promise." },
    { icon: "fa-solid fa-seedling", title: "Local impact", text: "Proudly Ghanaian — creating opportunities and training young talent." }
  ],
  steps: [
    { icon: "fa-regular fa-calendar-check", title: "Book or request a quote", text: "Choose a studio and service online in minutes — no account needed." },
    { icon: "fa-solid fa-comments", title: "Consult & plan", text: "We confirm details, agree scope and send a written quote." },
    { icon: "fa-solid fa-gears", title: "We create", text: "Track progress, approve milestones and chat with us in your client portal." },
    { icon: "fa-solid fa-circle-check", title: "Deliver & support", text: "Delivery, training and after-care so you get lasting results." }
  ],
  faqs: [
    { q: "What is ProfJero Hub?", a: "ProfJero Hub is a group of studios and platforms founded by Benjamin Amoako (ProfJero) in Cape Coast, Ghana. Two studios are open now: Digital Studio (software, websites and apps) and Creative Studio (product branding, design and printing). Nourish Studio (healthy eating) and Agro Studio (smart farming) are coming soon, and you can join their waitlists. We also run two platforms: ProfJero Connect and ProfJero EduPro." },
    { q: "How do I book a service?", a: "Use the online booking page: choose a studio, pick a service, select a date and time, and add your details. You get a booking reference instantly and can track it anytime — or sign in to the client portal to manage everything." },
    { q: "Do you work with clients outside Cape Coast?", a: "Yes. Digital Studio and many Creative Studio services are delivered online anywhere in Ghana and abroad, and branded products can be delivered nationwide." },
    { q: "How do payments work?", a: "You receive a written quote first. Projects usually start with a 50% deposit and the balance on delivery. We accept Mobile Money, bank transfer and card." },
    { q: "What is the client portal?", a: "A secure area where you can see your bookings, quotes and orders, approve quotes, follow project progress, download files and message the team directly." },
    { q: "Can I see your previous work?", a: "Yes. Our work page shows live demos you can try, video walkthroughs on YouTube and TikTok, and branding projects." }
  ],
  announcement: ""
};

export const HUB_SLOGAN = "Building Solutions. Empowering Lives.";

/** Products people use themselves (as opposed to studios, which deliver services). */
export const PLATFORMS = [
  { id: "connect", name: "ProfJero Connect", icon: "fa-solid fa-tower-broadcast", color: "#0A60EE", url: "https://profjeroconnect.pages.dev/", image: "/assets/img/hub/platform-connect.webp",
    tagline: "Data, SMS and result checkers", text: "A digital services platform for data bundles, bulk SMS and BECE/WASSCE result checkers, with an SMS API for developers.",
    links: [["Buy data", "https://profjeroconnect.pages.dev/data", "fa-solid fa-wifi"], ["Send bulk SMS", "https://profjeroconnect.pages.dev/messaging/bulk-sms", "fa-solid fa-comment-sms"], ["Result checkers", "https://profjeroconnect.pages.dev/checkers", "fa-solid fa-graduation-cap"]] },
  { id: "edupro", name: "ProfJero EduPro", icon: "fa-solid fa-book-open-reader", color: "#0B7F1C", url: "https://profjero-edupro.pages.dev/", image: "/assets/img/hub/platform-edupro.webp",
    tagline: "SHS learning platform", text: "A digital learning platform for Ghanaian SHS students, teachers and schools.",
    links: [["Visit EduPro", "https://profjero-edupro.pages.dev/", "fa-solid fa-arrow-up-right-from-square"]] }
];

export const PARTNER = { name: "Digital Bridge Initiative", url: "https://digitalbridgeinitiative.pages.dev/", logo: "/assets/img/people/dbi-logo.webp" };
