# ProfJero — Setup & Admin Guide

This guide covers the one-time setup (about 15 minutes) and everyday use of the admin dashboard at **https://profjero.pages.dev/admin/**.

---

## ✅ Go-live checklist (do these in order)

| # | Where | What to do | Why |
|---|---|---|---|
| 1 | Firebase → Firestore → **Rules** | Paste [`firestore.rules`](firestore.rules) and click **Publish**. **Do this again every time `firestore.rules` changes**, including this update (invoices, roles, chat, alerts) | Until this is done the database refuses everything, so the sites show only built-in content and the admin, bookings, portal, likes and comments can't save. With old rules, new screens show “Missing or insufficient permissions” |
| 2 | Firebase → Authentication → **Sign-in method** | Enable **Google**, **Email/Password** and **Anonymous** | Admin login, client-portal accounts, and likes/comments |
| 3 | Firebase → Authentication → Settings → **Authorized domains** | Add `profjero.pages.dev` and `profjerohub.pages.dev` | Sign-in only works on listed domains |
| 4 | https://profjero.pages.dev/admin/ | Click **Continue with Google** with **profjero947@gmail.com** | Your Google account is the owner. The *email + password* form only works if you set a password (step 4b) |
| 4b | *(optional)* Admin login page | Type your email, click **Forgot?**, and set a password from the email you receive | Gives you password sign-in too. Firebase's “400 Bad Request” on the password form just means no password exists yet |
| 5 | Admin → **Settings** → **Import default content** | Run it once | Copies your profile, studios, products, pricing, testimonials and the 9 blog posts into the database so you can edit them. It only adds what's missing and never overwrites your edits |
| 6 | Admin → **Settings** → **Cloudinary storage** | Enter your cloud name and unsigned upload preset (see 1.4) | Lets you upload images and videos |
| 7 | Cloudflare → each Pages project → Settings → **Build** | Use the settings in 1.5 | Builds each site from this one repository |
| 8 | Google Search Console | Add **profjerohub.pages.dev** as a property too, then submit `https://profjero.pages.dev/sitemap.xml` and `https://profjerohub.pages.dev/sitemap.xml` | Gets both sites, their logo and images into Google |
| 9 | Your phone | Open `/admin/` and the Hub's `/portal/`, then tap **Install app** (Android/Chrome) or Share → **Add to Home Screen** (iPhone) | Installs the admin and client-portal apps |

**Who can sign in where.**
- **Admin dashboard (`/admin/`):** only you (owner) and the people you add under **Team & access** (sidebar → Media & settings). Each person opens only the sections you tick. Anyone else is signed straight back out, and the database rules enforce the same thing on the server. Only you can add, change or remove admins.
- **Client portal (`profjerohub.pages.dev/portal/`):** open to anyone. Clients only ever see their own bookings, quotes, projects and messages.

---

## 1. One-time setup

### 1.1 Publish the Firestore security rules (required)

Your Firestore database is currently locked, so the website shows its built-in default content. To unlock it safely:

1. Open the [Firebase console](https://console.firebase.google.com/) → project **jerohub-1** → **Firestore Database** → **Rules**.
2. Replace everything with the contents of [`firestore.rules`](firestore.rules) from this repository.
3. Click **Publish**.

The rules allow:
- **Anyone:** read published content, send contact forms, subscribe to the newsletter, and add +1 to views/shares.
- **Visitors who are signed in** (silently and anonymously, or with Google): like posts and comments, comment, reply, and delete their own comments. Each person can like something only once.
- **Admins only:** read messages and subscribers, and change content, each limited to the areas their role allows (see *Team & access*).

> The rules come with 280 automated checks ([`tests/rules.test.mjs`](tests/rules.test.mjs)). Run them with `npm run test:rules`.

### 1.2 Turn on sign-in methods

Firebase console → **Authentication** → **Sign-in method**. Enable these:

| Provider | Why |
|---|---|
| **Google** | Admin login, and optional comment sign-in for visitors |
| **Anonymous** | Lets visitors like and comment without creating an account |
| **Email/Password** | Client-portal accounts on ProfJero Hub, and optional admin login with a password |

Then go to **Authentication → Settings → Authorized domains** and add:
- `profjero.pages.dev`
- `profjerohub.pages.dev`

### 1.3 Sign in and import your content

1. Open **https://profjero.pages.dev/admin/** and choose **Continue with Google** using **profjero947@gmail.com**. This owner account is always an admin.
2. Go to **Settings → Import default content**. This copies your profile, skills, studios, projects, testimonials, timeline and the 9 launch blog posts into Firestore.
3. You can now edit everything, and readers can like and comment.

### 1.4 Connect Cloudinary (media storage)

1. Create a free account at [cloudinary.com](https://cloudinary.com/).
2. Find your **Cloud name** on the Cloudinary **Dashboard**.
3. Go to **Settings → Upload → Upload presets → Add upload preset**:
   - Signing mode: **Unsigned**
   - Folder: `profjero` (optional)
   - Recommended: restrict **Allowed formats** to `jpg, png, webp, gif, mp4, pdf` and set a **max file size**.
4. In the admin, go to **Settings → Cloudinary storage**, enter the cloud name and preset name, then click **Save**. Use **Test upload** to check that it works.

Once saved, the cloud name, preset and folder are **stored encrypted** and shown as dots (••••). To see them, click **Show values** and confirm it's you (your password, or a Google pop-up). They hide again after 60 seconds. Click **Change** to replace them.

Uploads from any image field, the blog editor or the **Media library** go to Cloudinary. Images are served automatically as WebP/AVIF and resized for speed.

### 1.5 Cloudflare Pages deployment (both sites from this one repo)

Both websites build from this repository, so a change to shared code or the dashboard updates both sites at once. In Cloudflare go to **Workers & Pages → your project → Settings → Build**. Set:

| Setting | Portfolio (`profjero`) | Hub (`profjerohub`) |
|---|---|---|
| Build command | `node ../../scripts/build.mjs portfolio` | `node ../../scripts/build.mjs hub` |
| Build output directory | `dist` | `dist` |
| Root directory | `sites/portfolio` | `sites/hub` |

**Moving the Hub project over.** The `profjerohub` project is currently connected to the old `ProfJero-Hub` repository.
- If its settings let you switch the repository, choose this repository and enter the settings above.
- If not, delete the old project first, then create a new Pages project named **`profjerohub`** from this repository with the settings above. The name must be exactly `profjerohub` so the address stays `profjerohub.pages.dev`.
- After that, archive the old `ProfJero-Hub` repository on GitHub.

**Server-side functions.** The portfolio's `sites/portfolio/functions/` folder is deployed automatically. It server-renders the homepage and the blog articles, and generates `sitemap.xml`, `rss.xml`, `llms.txt` and `llms-full.txt` from live data. This matters for Google and AI crawlers. The Hub's pages are pre-rendered by its build instead.

**Deploying by hand.** Without Git, run `npm run build`, then `cd sites/portfolio && npx wrangler pages deploy dist --project-name profjero`. Do the same for `sites/hub` with `--project-name profjerohub`.

### 1.6 Optional hardening

In Google Cloud console → **APIs & Services → Credentials**, open the Browser API key. Restrict it under **Website restrictions** to these referrers:
- `profjero.pages.dev/*`
- `profjerohub.pages.dev/*`
- `localhost/*`

### 1.7 Two-step sign-in for admins

Do steps 1 and 2 once. They cost nothing on Firebase's free plan.

1. Firebase console → `jerohub-1` → **Authentication → Settings**: upgrade to **Firebase Authentication with Identity Platform**. Check the limits it shows before you accept.
2. Switch on authenticator apps. Firebase has no button for this. Open [Google Cloud Shell](https://shell.cloud.google.com) with the owner's Google account and run:

   ```bash
   curl -X PATCH "https://identitytoolkit.googleapis.com/admin/v2/projects/jerohub-1/config?updateMask=mfa" -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "Content-Type: application/json" -H "X-Goog-User-Project: jerohub-1" -d '{"mfa":{"providerConfigs":[{"state":"ENABLED","totpProviderConfig":{"adjacentIntervals":5}}]}}'
   ```
3. In the admin: **My account → Set up two-step sign-in**. Scan the code, then save the ten recovery codes away from your phone.
4. Sign out and in again with a code. Then **Settings → Sign-in security → Require two-step sign-in for every admin**. The database refuses anyone who didn't use a code.

> **Save the ten recovery codes on paper or in a password manager, not only on your phone.** If the owner loses both the phone and the codes, nobody can open the owner's admin, Finance included, until the second step is removed in the Firebase console with the owner's Google account. Protect that Google account, and the Cloudflare and GitHub accounts, with two-step sign-in too: anyone who can open them can get around the admin.

**Which app:** any standard authenticator works, for example Google Authenticator, Microsoft Authenticator, Ente Auth or KeePassXC. To have codes on two devices, add the same QR code or key to both apps while the set-up screen is open. The key is shown only then. Both apps show the same codes.

**Set up again** (My account → Two-step sign-in): for adding a second app later, or moving to another one. It asks for your password and a code, shows a new QR code, and gives ten new recovery codes. The old authenticator works until the new one has been tested. If Firebase refuses two at once, the page says so before changing anything and offers to remove the old one first.

**Trusted devices (owner only):** tick **Trust this device for 30 days** when you enter a code, or use **My account → Trusted devices → Trust this device**. On that device the admin locks when you're away and asks for your password or Google, without a code. Changing HQ access, recovery codes, a new authenticator, trusting a device and removing a client account still need a code. After 30 days you sign in with a code again. Five devices at most; **Sign out** stops trusting that device. **Remove** signs you out on every device, because Firebase can't end one device's sign-in alone; a page already open elsewhere can keep reading for up to an hour, but HQ's figures stop at once. Trust only your own devices, each with its own screen lock.

Every admin sign-in ends after 30 days, trusted or not.

**Lost phone:** on the code screen choose **Lost your phone?** and enter a recovery code. It removes the old authenticator and cancels all ten codes, then you set up a new one and get ten new codes. Use it for a lost phone, not one left at home. **No phone and no codes:** someone with access to the Firebase project has to remove the second step from the account (Authentication → Users, or the Admin SDK).

---

## 2. Everyday use

| I want to… | Where |
|---|---|
| Read form submissions, reply by email/WhatsApp, archive, export CSV | **Messages** (a red badge shows unread count) |
| Write or edit a blog post (Markdown, live preview, images, YouTube/TikTok embeds, SEO preview) | **Blog posts → New post** |
| Pin, delete or reply to comments as the author | **Comments** |
| Add a project with a **live demo** and a **YouTube/TikTok video** | **Projects & demos → Add project** |
| Change studios, their services and the **Visit studio** links | **Studios & services** |
| Update skills, testimonials, timeline | **Skills / Testimonials / Experience** |
| Change name, photo, intro, availability, contact, socials, pricing, FAQ, SEO, announcement bar | **Profile & site** |
| Change the hero photo, overlay darkness or turn the water ripple off | **Profile & site → Hero & profile** |
| Set the default theme colour, layout (full/boxed), colour mode, background, or hide the visitor Customize panel | **Profile & site → Appearance** |
| Edit pricing tabs, plans, GH₵/US$ prices and payment terms | **Profile & site → Pricing** |
| Add, hide or reorder team members, or hide the whole Team section | **Team** and **Profile & site → Team** |
| Upload and reuse files | **Media library** |
| Manage newsletter subscribers | **Subscribers** |
| Create, send and track **invoices and quotations**, record payments | **Invoices** |
| See what needs attention (deadlines, unanswered chats, overdue invoices) and set how early to be warned | **Alerts** (and the 🔔 bell at the top) |
| Add a person and tick what they can open, or give HQ access (owner only) | **Team & access** |
| Follow up people who signed up but haven't been in touch | **Leads** |
| See visitor numbers and top pages | **Website visits** |
| Change your display name or your password | **My account** (click your name at the top right) |
| Import content, download a backup, Cloudinary settings | **Settings** |
| See money received by month, studio and payment method, and save it as CSV or PDF | **Yearly reports** |
| Leave a test invoice, payment or client out of every figure | The **Test** switch on the invoice, the flask button on a payment, or **Clients → (client) → Mark as test** |
| See who changed what, with the values before and after (owner only) | **Audit log** |
| Set how long before an inactive admin is signed out | **Settings → Sign-in security** (30 minutes by default) |

**Dashboard figures.** Paid figures are money received by payment date, less refunds, without test records, compared up to the same day last month or last year. A *visit* is one browsing session: not a page view and not a unique person. *This week* is the last 7 days including today. Its percentage compares full weeks only, and is replaced by "New" or hidden when the earlier week is too small or incomplete.

**Exports** (clients, invoices, subscribers, messages, bookings, quotes, reports, backup) are for the owner only. Each one asks first and is recorded in the audit log.

### ProfJero Hub: bookings, quotes, clients and chat

The **ProfJero Hub** group in the sidebar manages the Hub:

| Screen | What you do there |
|---|---|
| **Bookings** | Review appointments from the Hub booking wizard. Confirm, complete or cancel them, change the date and time with the date and time pickers, add a note the client sees, and accept or decline reschedule requests. You can also reply by WhatsApp or email, or click **Invoice this**. |
| **Quotes & orders** | Product quote requests (mugs, shirts, awards and so on). Enter an amount and a note, then click **Send quote**. The client approves or declines it in their portal. After that, move the order through *in production → ready → delivered*. Digital Studio project requests from the client portal appear here too, with their links and attachments. |
| **Client chat** | WhatsApp-style live chat with signed-in clients (see *Client chat* below). Badges show unread messages. |
| **Client testimonials** | Testimonials that clients write in their portal (**Testimonial** tab). **Approve & publish** adds one to the auto-sliding testimonial carousel on both websites. **Unpublish** takes it down again. If a client edits their testimonial it comes back here for approval, and the live version stays until you approve the new one. |
| **Clients** | Everyone who has a portal account, booked or requested a quote, with their full history. |
| **Client projects** | Projects that clients follow in their portal: status, progress %, start date and deadline (date pickers), milestones with due dates, next step, files and updates. **Choose the client** by typing their name: you can pick someone who already has a portal account, or click **New client** and enter the name, email and phone of someone who hasn't signed up yet. When they later create an account with that email (and verify it), the project appears in their portal automatically. Money is handled in **Invoices**, and linked invoices show on the project. |
| **Branded products** | The Creative Studio product catalogue (prices, MOQ, delivery time, images). |
| **Hub homepage** | The Hub hero (photo, overlay, water effect), about section, values, process steps and FAQ. |

Studios (services, packages, FAQs and highlights for each studio page) are edited in **Studios & services**.

### Invoices and quotations

**Invoices** in the sidebar (Clients & sales). Everything is in Ghana cedis (GH₵).

1. First, open **Invoices → Business details** once and enter your business name, logo, address, TIN, Mobile Money and bank details, default notes and terms. These appear on every invoice.
2. Click **New invoice** (or **New quotation**). Choose the client (registered or new, same picker as projects), the payment terms (due date fills in by itself), and add items. **Add from your services & products** pulls in your pricing plans, studio packages and products.
3. Pick the tax: **No tax**, **Ghana VAT 2026** (VAT 15% + NHIL 2.5% + GETFund 2.5% = 20%, under the VAT Act 2025), **VAT only**, or **Custom**. Add a discount if you want. The preview on the right updates as you type. Choose a design (Modern, Classic, Minimal) and colour.
4. Click **Save & send**. Send it by **WhatsApp**, **email**, or copy the link. The client opens a clean, printable page (they can save it as PDF) and you can see when they viewed it. Registered clients also see it in the **Invoices** tab of their portal.
5. When money comes in, click **Record a payment** (Mobile Money, bank, cash, card…). The status changes by itself: *Sent → Part paid → Paid*. Past the due date it shows **Overdue**.

Other actions: **Duplicate**, **Convert quotation to invoice**, mark a quote **Accepted/Declined**, **Void** (numbers are never reused), **Print/PDF**, and **Export CSV** of the list. Numbers look like `INV-2026-0001` and `QT-2026-0001` and restart each year.

> These are professional invoices, but they are **not GRA E-VAT certified invoices**. If you are VAT-registered and issue an E-VAT invoice through GRA's system, put its number in the **E-VAT invoice no.** field.

### Finance (private: only the owner's account)

Finance holds your business and personal money. The database rules open it for **one account only, by its user ID**. No other admin can read or write it, whatever their role, and it is left out of the backup, the exports, the general audit log and the public sites. This browser keeps a copy so that it works offline, so sign in only on devices that are yours.

- **Where it is:** the **HQ** section of the menu, under *Business Finance*, *Personal, only you* and *Both books*. Old links and saved reminders still open the right page. Nothing in the records moved.
- **The lock:** HQ asks for your password (or Google) when you last entered it more than 30 minutes ago. It closes after 10 minutes without activity, or when you press **Lock HQ** (on computers), and then always asks. While it's locked you can still add an expense, even offline, but no balances are shown. Each time HQ opens, the **Audit log** gets a line. The lock protects an unattended screen; the database rules are what keep other people out.
- **Start date:** 1 January 2027. Nothing dated earlier counts. On that day, enter what the business and each pot has under **Pots & settings → Opening amounts**. Loans, equipment and investments you already had are added on their own pages with "I already had this when Finance started" ticked.
- **Add expense** is on every Finance page: at the bottom on phones, at the top right of the page on computers. Enter the amount, choose business or personal and a category, then save. The category you used last comes first. Without a connection it is saved on the device and sent later; you'll see "waiting to sync".
- **Invoices come in by themselves**, online or recorded by hand. Refunds, edits, removed payments and test marks correct themselves: straight away, when you open Finance, and every morning. Don't add invoice payments by hand.
- **Online payments make three entries:** the invoice amount, the 0.5% fee the client paid on top, and Paystack's actual fee as an expense. Together they equal what Paystack pays you.
- **Salary:** each month shows as paid, partly paid or overdue. Before you pay yourself, the page shows what stays in the business and how many weeks of known costs that covers. The amount is split by your percentages; pots are rounded down and leftover pesewas go to Savings. A salary change starts from the month you choose. "Take back what I owe the business" splits the full salary first, then repays the business from the pot that received the money.
- **Me & the business:** lending to the business, putting in capital and borrowing from it. None of it is income or spending.
- **Loans & debts:** money you lend or borrow, with six kinds of interest and a schedule. Only interest and penalties count as income (or cost), and only on the day they are paid. Writing off a loan counts as "Gave". You are reminded; the other person gets a message only when you send one.
- **Loan references** look like PJP-2701-001: P for your own money, B for the business's money, O for loans between you and the business, then the year and month the loan was made, then a number that starts again each month. They are given automatically, never change, and are never used twice, even after a loan is deleted. Search by reference on **Loans & debts** or **All entries**.
- **Request repayment** and **Send receipt** write a message you can change, then open WhatsApp or SMS, or copy it. Nothing is sent by itself. Each one is noted on the loan as opened or copied, because the admin can't see whether you pressed send. Requests for loans from your own money show **Your MoMo for repayments** (on Loans & debts); loans from business money show the business number on your invoices.
- **Receipt page:** a private link for one loan, off until you switch it on. It shows only what was lent, repaid and is left, and updates when the loan is saved. Switching it off removes the page, and that link never works again.
- **Susu** (HQ → Personal, only you): one page per group. Contributions leave the pot you choose but aren't spending, and the payout isn't income, split or tithed, because it's your own money. Mark one or several contributions as paid, or as missed. Amounts are hidden until you press **Show amounts**, and hide again when you leave Susu or HQ locks. Each group has a **type**, which can't change once contributions are recorded: **Payout at the end of the round** (also for a collector) keeps **Record payout** locked until every contribution is settled or the payout date comes, and money you get earlier is a **loan from this susu**, repaid from the payout or separately; **Take turns** opens the payout on your turn, and you keep paying and being reminded afterwards. Each missed contribution takes one contribution off the expected payout. There is one payout per round. The round closes by itself once every contribution and the payout are recorded and any loan is repaid; then anything the collector kept is counted as a cost, or anything extra as income. What you've saved counts in your net worth, and a susu loan counts as a debt. Nothing of it is in business totals, in the personal summary someone else may be given, or visible to staff. Reminders: the day before for weekly groups, one on the day for all daily groups, and the day before your payout. They name the group but never show an amount.
- **Budgets:** a monthly limit per category, separate for business and personal. It repeats until you change it, earlier months keep the limit they had, and nothing unused is carried over. You're told once at 80% and once at 100%, in the bell and by push if Finance reminders are on, with a percentage and never an amount. **Family and giving** is the same limit as your monthly giving limit on Goals & giving. A limit is suggested after one full month of spending.
- **Finance reports:** a month (next to the month before) or a year, business or personal, never both together. **Summary CSV** has the figures on the page, **Every entry CSV** has each entry with its note and people's names, and **Save as PDF** opens your browser's print window. Money that only moved (loans, susu contributions, investments, top-ups) isn't counted. Each export is noted in the audit log without the figures. Downloaded files aren't protected by the admin.
- **Import from a file** (All entries): for expenses in a notebook. Download the template, fill in one row per expense (up to 300), save it as CSV and choose it. Every row is checked first, possible duplicates are unticked, and nothing is saved until you press Import. The same file can't be imported twice. Rows from before Finance started are only added up, because your opening amounts already have them taken off. **Undo this import** removes the whole file and corrects the balances.
- **Bills & renewals:** a bill can repeat every week, month or year. You're reminded 7 days and 1 day before, or only the day before for weekly bills. Totals count every date a weekly bill falls on. **Mark paid** records the expense and moves a repeating bill to its next date.
- **Prepaid wallets:** a top-up is not a cost. When you enter the balance from the provider's app, the difference is counted as cost of sales.
- **ProfJero Connect month:** one entry with the month's sales and its Paystack fees. Choose a month again to correct it. Enter sales, not profit, because what you use from the wallets is already a cost.
- **Assets & investments:** equipment and platform money stay out of monthly expenses and appear as "Invested this month". Equipment loses value evenly over its life. Platform money isn't in net worth.
- **Goals & giving:** goals share the Savings pot. The giving limit covers family, friends and written-off loans, not tithe or church.
- **Insights:** last week, what's ahead, patterns, and switches for the weekly and monthly email. The emails go to the admin login address and stay off until you switch them on. The 9:00 morning job sends them, saves the month's net worth, and sends your own loan texts.
- **All entries:** open an entry to edit, delete or put it back. **History of changes** keeps the values before and after.
- **Receipt photos** are optional and made smaller than about 150 KB on your device before they are saved.

For developers: the sums are in `admin/js/finance-core.js`, loans and assets in `finance-items.js`, references and messages in `finance-share.js`, forecasts and net worth in `finance-insights.js`, saving in `finance-data.js`, and the server part is `workers/portal-api/src/finance.js` and `finance-morning.js`. The user ID and the start date are in `finance-core.js` **and** `firestore.rules`. Run `npm run test:finance`, `npm run test:finance-server` and `npm run test:rules`.

### HQ overview (all businesses on one page)
- **Pages:** *HQ overview*, *Connect*, *Hub* and *EduPro*, at the top of the **HQ** section. Same lock as Finance. Someone you gave HQ access sees only the businesses and summaries you ticked.
- **When figures change:** they are collected at 06:15 and 18:15, and when you press **Refresh now** (at most once every 10 minutes). The page says which time they are from. If a platform can't be reached, its last figures stay, marked as old.
- **Money in isn't profit.** Connect counts delivered orders and paid SMS top-ups. The Hub counts payments received, less refunds.
- **Needs attention:** the tick hides an item until it changes. It doesn't change anything on the platform itself.
- **EduPro:** whole numbers only. No money, names or scores.
- **Morning notification:** switch on *HQ summary every morning* under **Alerts → Push settings**. It starts off, and hides the amount unless you switch details on.
- **Keys:** `HQ_SUMMARY_KEY` (Connect) and `EDUPRO_HQ_KEY` (EduPro) are secrets of the `profjerohub` Pages project, Production only. A card says "isn't connected yet" while its key is missing. Previews never call either platform.

### Alerts (deadlines and things waiting on you)

The 🔔 bell at the top and the **Alerts** page list what needs your attention: bookings starting soon or not yet confirmed, quote requests not answered, quotes to follow up, invoices due soon or overdue, drafts not sent, project deadlines and milestones, client chats waiting for a reply, unread inbox messages and testimonials waiting for approval. Each alert has a **Snooze** button.

**Set your thresholds** on the Alerts page, for example “warn me **3 days** before an invoice is due” or “a chat waiting more than **30 minutes**”. On the same page you can turn on **desktop notifications** and a **sound** for this device. Alerts are checked while the admin dashboard is open (in a browser tab or the installed app); they are not sent when it is closed.

**Push notifications** on the same page do work when the admin is closed. Tap **Turn on notifications** on each phone or computer you use. Choose what to be told about, set quiet hours (22:00 to 06:00 at first; only urgent ones come through, the rest arrive as one summary), and use **Send a test**. On iPhone (iOS 16.4 or later), add the admin to your Home Screen first and turn it on there. It needs one secret, `PUSH_KEY`, in the `profjerohub` Pages project: the page makes the key for you. Changing the key later turns push off on every device.

**Clients** can turn on notifications in the portal (Profile) for new invoices, confirmed payments, milestones to approve and your chat replies. If a client chooses "Skip the SMS when I get a notification", the Message log shows "Sent as a notification, no SMS" for those.

### New sign-ups and leads
- **At sign-up** a client can say what they're interested in. They get one welcome email, and one SMS if they gave a Ghana mobile number: one per account, one SMS per phone number, and at most 40 welcome SMS a day. Accounts made before this feature get nothing.
- **Clients → Leads** lists accounts with no booking, quote, project, invoice or message. A waitlist sign-up doesn't count as a message. Test accounts, students and admins are left out. Sort by sign-up date.
- **48 hours after sign-up** the bell and a push say "New sign-up, no activity yet". The bell alert goes once you tick a follow-up, the client gets in touch, or 14 days have passed.
- **Follow up** opens an editable WhatsApp message with their name and interest, and can tick the follow-up with today's date (up to 2).
- **Mark as student** on a client's page adds "Student (EduPro)": left out of leads and client counts. Clients can't see it. Their invoices still count as income.
- **Remove account** (owner only, at the bottom of a client's page) deletes their Hub sign-in with their profile, bookings, quote requests, chat, contact messages, message log entries, testimonial and push devices. It is refused for admins and for anyone with an invoice or quotation (drafts and voided ones too), an online payment or a project. It can't be undone, and the audit log keeps the name, email and date. Public blog comments and newsletter sign-ups stay. It works only on the live site (`workers/portal-api/src/remove.js`).
- Leads and the bell alert need the Requests, Clients, Invoices, Chat and Messages permissions together, because all of those are checked.
- The tag and dates are in `clientFlags/{uid}`. The server part is `workers/portal-api/src/signups.js` (tests: `npm run test:signups`).

### Client chat

Works like WhatsApp, for you and the client:
- **Who said what is always clear.** Your own messages are solid blue bubbles on the right; the other person's are white bubbles on the left with their photo. Messages from the same person in a row are grouped.
- **ProfJero Assistant** (the automated AI reply) has its own violet bubble with an **Automated reply** badge. In the admin it sits on your side (right), because it answers for the business. Clients see your replies under your name with a **ProfJero team** badge.
- The assistant answers clients instantly, but stays quiet once you've replied (for 2 hours) and as soon as the client taps **Talk to a person**. A handoff shows a banner and a **Human requested** tag in the chat list; click **Mark handled** when you've taken over.
- **Formatting:** click the **A** button for bold, italic, underline, strikethrough, 7 text colours, bullet and numbered lists, quotes and code. Ctrl+B / Ctrl+I / Ctrl+U work too, and a preview shows the result before you send.
- ✓ sent, ✓✓ delivered, blue ✓✓ read; “typing…”; online / last seen.
- Reply to a specific message, react with an emoji, edit your message (within 15 minutes), delete for everyone (within 48 hours).
- Send photos, documents (PDF, Word, Excel…) and **voice notes** (tap the mic). Paste or drag images straight in.
- Search inside a conversation, jump to the newest message, unread divider.
- Label each conversation **New / Open / Waiting on client / Resolved** and filter by label.
- **Quick replies:** type `/` to insert a saved answer (e.g. `/pay` for payment details). Edit them with the ⚡ button.

Files sent in chat are stored in the database itself (about 680 KB each after compression), so keep large files to email or Cloudinary links.

### Team & access (owner only)

Click **Add person**, enter the exact email they sign in with, start from a preset if one fits, then tick the sections they may open. You're asked for your password first.

| Preset | Sections |
|---|---|
| Full admin | Every section, but never HQ, Finance or this page |
| Content editor | Blog, both websites, media |
| Hub manager | Leads, clients, projects, bookings and quotes, invoices, chat, inbox, Hub website, media |
| Support | Client chat, inbox, bookings and quotes |
| Accounts | Invoices and clients |
| Portal | Bookings and quotes, client projects, chat |
| Custom | Exactly what you tick. For an advertising helper: Leads, Website visits, Blog, Co-teachers |

- **Leads** alone shows only a person's name, contact, interest, sign-up date and follow-ups. The list is refreshed by the timer, so it can take a few hours to fill after you first give someone this section.
- **Co-teachers** is only a link to EduPro. What they can do there is set in EduPro.
- **Client projects** and **Invoices** can also look up client accounts, to pick the right client.
- **Pause access** (inside Sections) stops someone at once without removing them.
- **HQ access** is separate: which businesses, view or manage, optional Finance summaries, and an end date. It works only for someone signed in with a two-step code, and **Revoke** works on their next request. You get a push when it is given, first used or removed.
- Only the owner's devices keep an offline copy of the admin. **Sign out** deletes it, unless an entry hasn't been saved online yet.

### Your account

Click your name at the top right (**My account**): change the name used in the greeting (“Good morning, Benjamin”), **change your password** (you confirm the current one first), or, if you only use Google, **add a password** so you can also sign in with email.

### Small things that save mistakes
- Pop-up forms close **only** with their **×** or **Cancel** button. Clicking outside won't close them, and if you typed something you're asked before it's discarded.
- All dates use a **date picker** (with quick buttons like *Today* or *+2 weeks*). Times use a time picker.
- **Skills → Group**: pick an existing group from the list (so “Frontend” isn't added again as “Front-end”); type a new name to create a new group.
- The sidebar groups open and close, the « button shrinks it to icons, and **Ctrl K** (⌘K on Mac) jumps to any page. The coloured tags show which site a page affects: **HUB**, **PORTFOLIO** or **BOTH**.

Clients can track a booking or quote without an account at `https://profjerohub.pages.dev/booking/#track` by entering the reference code (PJB… or PJO…).

### Years of experience (automatic)
Your years of experience are calculated from **Profile & site → Experience & stats → Career start** (currently January 2021). The number goes up by itself every January, everywhere on the site. In text such as the About paragraphs, write `{years}` and it is replaced with the live number.

### Adding a project demo video
Paste any of these into **Demo video**:
- YouTube: `https://www.youtube.com/watch?v=…`, `https://youtu.be/…` or `https://www.youtube.com/shorts/…`
- TikTok: `https://www.tiktok.com/@profjero/video/1234567890`. Use the full link from the browser, not the short `vm.tiktok.com` link.

A preview appears right away. Visitors see a play button on the project card and can watch without leaving your site.

### Testimonials carousel

Testimonials on both websites slide automatically. Each slide stays for about 5 seconds, and the carousel pauses while a visitor hovers, taps or reads. Visitors can also swipe, or use the arrows and dots. There's no limit on how many testimonials you can add: add them yourself under **Testimonials**, or approve the ones clients send from the portal under **Client testimonials**. Use **order** to choose which come first, and **visible** to hide one without deleting it.

### Water effect, Customize panel & appearance
The hero shows a full-width photo with an interactive **water ripple**: it reacts to the mouse or touch, and adds gentle ripples on its own.
- **Visitors:** the gear button on the left edge opens **Customize**. There they can pick a theme colour, light/dark/auto mode, full or boxed layout, a background pattern or image with an optional overlay, and switch the ripple off. Their choices are remembered on their device.
- **You:** set the defaults everyone starts with in **Profile & site → Appearance**.
- **Fallback:** the ripple runs only on devices that support it, and never for visitors who have turned on "reduce motion".

### Pricing
Pricing is organised in tabs: Websites, Web Apps & Systems, Care & Hosting, and Training.
- **Currency:** each plan has a GH₵ price and an optional US$ price. Visitors in Ghana see GH₵ by default and everyone else sees US$; anyone can switch.
- **Get a quote:** this button fills in the contact form's subject, budget range and service.
- **Starting prices:** these are suggestions for an experienced full-stack developer in Ghana in 2026. Adjust them any time.

### Live demos
Set **Live demo URL** to open the real system inside your portfolio, with desktop, tablet and mobile views. Use **Demo note** for demo login details.

> Some sites block being embedded. If that happens, visitors can still click **New tab**.

### Blog images

Every article opens with a full-width **hero**: its *Cover image* behind the title. Without a cover it uses a branded colour. To put pictures *inside* an article, click the **image button** in the editor toolbar and upload, pick from the Media library or paste a link. Then add alt text, an optional caption and a layout (normal, wide, small, left or right). You can also **drag an image onto the text** or **paste** one from your clipboard. Readers can tap any image to view it full screen.

### Prices

All prices are in **Ghana cedis (GH₵)**. Type “GH₵ 9,500” or just “9500”, which shows as “GH₵ 9,500”. Edit them in:
- **Profile & site → Pricing**: portfolio packages (Websites, Systems, Care plans, Training).
- **Studios & services → (a studio) → Packages**: each Hub studio's packages.
- **Branded products → Price from**: the Creative Studio catalogue.

### Blog formatting cheatsheet
```
## Heading            ### Subheading
**bold**  *italic*    `code`
- bullet              1. numbered
> quote               ---  (divider)
[link text](https://…)
![image description](https://…)                          ← image inside the text
![alt text](https://… "Caption under the image"){wide}   ← figure; layouts: wide, small, left, right
@[video](https://www.youtube.com/watch?v=…)   ← embeds a YouTube/TikTok video
| Table | Header |
|---|---|
| a | b |
```

---

## 3. SEO & AI visibility checklist

- Your sitemap is generated live at **https://profjero.pages.dev/sitemap.xml**. In **Google Search Console → Sitemaps**, submit `sitemap.xml`. Search Console is already verified.
- Also add the site to **[Bing Webmaster Tools](https://www.bing.com/webmasters)**. You can import it from Search Console. Bing's index feeds Copilot and other AI search engines.
- The site includes:
  - Structured data: Person, WebSite, ProfessionalService, FAQPage, BlogPosting and BreadcrumbList.
  - Open Graph and Twitter cards.
  - An RSS feed at `/rss.xml`.
  - `llms.txt` and `llms-full.txt` for AI assistants.
  - A `robots.txt` that welcomes GPTBot, ClaudeBot, PerplexityBot, Google-Extended and other crawlers.
- Every new post appears in the sitemap and RSS feed within about 2 minutes. After publishing an important post, use **URL Inspection → Request indexing** in Search Console.
- Fill in **SEO title** and **Meta description** for each post, and update **Profile & site → SEO & sharing**.
- Use the same name, photo and links on Facebook, TikTok, LinkedIn and GitHub, and add them in **Profile & site → Contact & social**. Consistent profiles help both Google and AI assistants recognise you.

---

## 4. Local development

```bash
npm install
npm run emulators          # Firestore + Auth emulators (needs Java)
npm run dev:portfolio      # builds, then http://localhost:8788  (add ?emulator=1 to use the emulators)
npm run dev:hub            # builds, then http://localhost:8789
npm run test:rules         # 141 security-rule tests
```

## Online payments and SMS (client portal)

The service runs inside the Hub at `/api/portal`. Its keys are secrets in Cloudflare: **Workers & Pages → profjerohub → Settings → Variables and Secrets**. Choose **Preview** or **Production** first; each has its own list. A new secret works from the next deployment.

| Name | What it is |
|---|---|
| `PAYSTACK_SECRET_KEY` | Preview: `sk_test_…` only. Production: `sk_live_…` only. The wrong kind is refused. |
| `FIREBASE_SERVICE_ACCOUNT` | The whole contents of the key file for `jerohub-1`. |
| `CONNECT_API_KEY` | ProfJero Connect API key "Hub portal SMS". |
| `HQ_SUMMARY_KEY` | The same value as on ProfJero Connect's Worker. Production only. HQ reads Connect's totals with it. |
| `EDUPRO_HQ_KEY` | Made in EduPro's database when its activity counts are switched on. Production only. |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | The Gmail address that sends emails to you and to clients, and a Google app password for it. Until both are set, emails are skipped and nothing else changes. |
| `SMS_TEST_TO` | Preview only, optional: the one phone number that preview SMS may go to. |

The sender name on every portal SMS is `SMS_SENDER` in `shared/assets/js/config.js`. It must be approved in ProfJero Connect and assigned to the project that owns the key.

- **Fee:** clients pay 0.5% when they pay online (`ONLINE_FEE_PCT` in `shared/assets/js/invoice-doc.js`). Mobile Money sent directly has no fee.
- **Custom amount:** clients can also pay any amount from GH₵ 50 (`CUSTOM_MIN` in the same file) up to what is left. When GH₵ 50 or less is left, only the full balance is offered.
- **Emails to clients:** invoice issued, quote ready, payment receipt (online, or when you record a payment) and refund completed. Each is sent once, unless the client switched emails off in their profile. Previews only ever email `GMAIL_USER`.
- **Message log:** **Invoices → Message log** lists every SMS and email, whether it arrived, and why any failed, with a **Send again** button. It also shows whether Connect accepts the key and how many SMS units are left.
- **Webhook:** Paystack → Settings → API Keys & Webhooks → `https://<hub address>/api/portal/pay/webhook`. Payments are also confirmed when the client returns, and by the morning job.
- **Alerts:** a payment stays in the bell until you open its invoice. "Check an online payment" means the amount did not match, so nothing was added to the invoice.
- **Refunds:** make them in the Hub's Paystack business. When Paystack completes one, the invoice's paid amount goes down automatically (once), the bell rings and it is added to **Invoices → Audit log**. The invoice then shows money owed again, so void it if the work is cancelled. Clients get no automatic "due soon" SMS for an invoice that had a refund.
- **Disputes:** the bell rings until Paystack closes the dispute. Answer it in Paystack before the date shown. The invoice changes only if money is refunded.
- **Previews** keep their own test records (`preview_…`) and can never change a real invoice.
- **Tests:** `npm run test:portal-api`, `npm run test:payments`, `npm run test:rules`.

## New versions of the admin and the client portal
- Both check for a new version every 5 minutes, and when you come back to the tab. When every new file has arrived, a bar says **New version available: Tap to refresh**. "Later" hides it for 4 hours. Opening or reloading the page always gets the newest version.
- **Nothing is lost.** The refresh waits until the database has confirmed every change. If you're offline, it says so and refreshes once they're saved. If you've typed something that isn't saved, it asks first.
- **Don't clear site data while the admin says "waiting to sync".** Those entries are stored in the browser until they sync, and clearing removes them. A normal reload is safe.
- For developers: `scripts/build.mjs` marks each JS/CSS file with its build and writes `version.json`; `pwa-sw.js` stores a version only when every file carries the right mark; `pwa.js` shows the bar.
