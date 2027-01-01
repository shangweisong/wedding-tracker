# Wedding Tracker — User Guide

Full step-by-step setup and reference for the Wedding Tracker app.
For a feature overview, see the [README](../README.md).

---

## Table of contents

1. [Set up Supabase](#1-set-up-supabase)
2. [Configure environment variables](#2-configure-environment-variables)
3. [Deploy to Vercel](#3-deploy-to-vercel)
4. [Email automation](#4-email-automation)
5. [Finish up](#5-finish-up)
6. [Adding guests](#6-adding-guests)
7. [Workflow](#7-workflow)
8. [PayNow ang-bao QR](#8-paynow-ang-bao-qr)
9. [Disabling angbao tracking](#9-disabling-angbao-tracking)
10. [Security](#10-security)
11. [Troubleshooting](#11-troubleshooting)

Appendices:

- [A. Run locally](#appendix-a-run-locally)
- [B. Updating an existing database](#appendix-b-updating-an-existing-database)

---

## 1. Set up Supabase

### 1a. Database

Create a project at [supabase.com](https://supabase.com). Open its **SQL Editor**, paste all of
[`supabase/setup.sql`](../supabase/setup.sql) and run it once. If Supabase warns that
the script contains destructive operations, confirm: on a new project there is nothing
to lose. If the editor won't accept a script this long, run the files in
[Appendix B](#appendix-b-updating-an-existing-database) in order instead, leaving out `0007`.

If you have the [Supabase CLI](https://supabase.com/docs/guides/cli), you can skip the
paste: [`npm run setup`](#set-everything-with-one-command) in step 3 does it for you.

Updating a database you already use? See [Appendix B](#appendix-b-updating-an-existing-database).

### 1b. Auth accounts

The app uses two separate Supabase Auth users — one for the couple (full access) and one for the bridal team (D-Day only). Create both under **Authentication → Users**:

| Account | Example email | Access |
|---|---|---|
| Couple | `couple@wedding.local` | Full dashboard — RSVP, seating, setup, Wishes Wrapped, D-Day |
| Bridal Team | `helper@wedding.local` | D-Day only — guest check-in, angbao recording, lucky draw, read-only seating |

Give each a strong, unique password. The couple shares the **bridal team password** (not the email) with helpers — that's all they need to sign in.

Under **Authentication → Providers → Email**, turn off "Allow new users to sign up".

### 1c. API keys

Under **Project Settings → API**, copy your **Project URL**, **anon public key** and **service_role key**. The service_role key gives full access to your database, so never share it or put it in a `VITE_` variable.

---

## 2. Configure environment variables

Get the code and make your settings file, `.env`:

```bash
git clone https://github.com/shangweisong/wedding-tracker.git   # or your own fork
cd wedding-tracker
cp .env.example .env
```

Open `.env` and fill in the three keys from step 1c: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`. Everything else below is optional or comes up in a later step.

### Frontend variables (`VITE_` prefix — exposed to browser)

```
VITE_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...your anon key...

# Emails for the two Supabase Auth accounts (not secret — they ship in the bundle).
# The PASSWORDS are entered at the lock screen at runtime and verified server-side.
VITE_COUPLE_EMAIL=couple@wedding.local    # couple's account → full dashboard access
VITE_HELPER_EMAIL=helper@wedding.local   # bridal team account → D-Day controls only

# Optional — enables the PayNow ang-bao page (Singapore). Not secret.
VITE_PAYNOW_MOBILE=+6591234567            # the couple's PayNow-linked mobile
VITE_PAYNOW_NAME=The Happy Couple         # name shown to guests
VITE_SHOW_GIFT_LINK=true                  # "false" leaves the gift link off the wedding page and RSVP confirmation

# Optional — set to "false" to hide all ang-bao tracking. Default on.
VITE_ENABLE_ANGBAO=true

# Optional — set to "false" to hide the guest photowall everywhere. Default on;
# the wall only appears once you also enable it (and set its PIN) in Wedding Setup
# and configure a photo storage provider (see server vars below).
VITE_ENABLE_PHOTOWALL=true
```

> **Never set `VITE_COUPLE_PASSWORD` or `VITE_HELPER_PASSWORD`.** Any variable with a `VITE_` prefix is embedded in the JavaScript bundle and visible to anyone who inspects the page source. Setting an access code this way exposes it publicly, defeating the purpose of the lock screen entirely. Access codes are entered at the lock screen at runtime and verified server-side by Supabase — they never belong in any env file.

### Server-only variables (no `VITE_` — never expose to client)

These are only used by Vercel serverless functions. **Never add `VITE_` to these.**

```
SUPABASE_SERVICE_ROLE_KEY=eyJ...your service role key...
RESEND_API_KEY=re_xxxxxxxxxxxx            # if using Resend
GMAIL_FROM=yourname@gmail.com             # if using Gmail
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx   # if using Gmail
EMAIL_PROVIDER=gmail                      # "gmail" (default) or "resend"
RESEND_SENDING_DOMAIN=mail.yourdomain.com # if using Resend
RSVP_WEBHOOK_SECRET=a-random-secret      # shared between Supabase Vault and Vercel
SITE_URL=https://your-app.vercel.app     # base URL for token links in emails
HOST_EMAIL=your@email.com               # receives change-of-mind RSVP notifications + checklist reminder digests

# Optional — auto-translate (Wedding Page → Translations). Server-only.
DEEPL_API_KEY=                           # preferred; falls back to MyMemory if unset
DEEPL_API_URL=                           # leave blank for Free; set the Pro host for a paid key
MYMEMORY_EMAIL=you@email.com             # optional, raises the free MyMemory quota

# Optional — AI theme generation (Wedding Page → "Generate theme from an image").
THEME_AI_PROVIDER=anthropic              # "anthropic" (default) | "openai" | "nvidia"
ANTHROPIC_API_KEY=                       # set ONLY the key for your chosen provider
OPENAI_API_KEY=
NVIDIA_API_KEY=
THEME_AI_MODEL=                          # optional, override the default vision model
NVIDIA_MODEL=                            # optional, nvidia only — pin the NIM model to route to
COUPLE_EMAIL=                            # optional, server-side override of VITE_COUPLE_EMAIL for /api/generate-theme
HELPER_EMAIL=                            # optional, server-side override of VITE_HELPER_EMAIL for /api/generate-theme

# Optional — guest photowall file storage (#138). Photos guests upload are stored
# OUTSIDE Supabase; pick "r2" (Cloudflare R2, 10 GB free, zero egress) or
# "vercel-blob" (lowest setup effort). Unset = guest uploads disabled server-side.
PHOTO_STORAGE_PROVIDER=                  # "r2" | "vercel-blob"
R2_ACCOUNT_ID=                           # r2 only — Cloudflare account id
R2_ACCESS_KEY_ID=                        # r2 only — API token (Object Read & Write)
R2_SECRET_ACCESS_KEY=                    # r2 only
R2_BUCKET=                               # r2 only — bucket name
R2_PUBLIC_BASE_URL=                      # r2 only — e.g. https://pub-xxxx.r2.dev (no trailing slash)
BLOB_READ_WRITE_TOKEN=                   # vercel-blob only — auto-set when you connect a Blob store

# Optional — photowall originals archive (#142). Wall photos are downscaled in
# the guest's browser; set this to ALSO archive each guest's untouched original
# (≤40 MB, iPhone HEIC ok) to a separate PRIVATE R2 bucket, best-effort — a
# failed original never blocks the guest's upload. Originals keep full EXIF/GPS
# metadata, so the bucket must have NO public access. Reuses the R2_* creds above.
PHOTO_ORIGINALS_PROVIDER=                # "r2" | unset = off
R2_ORIGINALS_BUCKET=                     # separate PRIVATE bucket — never the public R2_BUCKET
```

> **R2 deployers:** full click-by-click walkthrough (Cloudflare account → buckets →
> API token → CORS → Vercel) in [`docs/R2_SETUP.md`](R2_SETUP.md). In short: the
> bucket needs a CORS rule allowing `PUT` from your site origin
> with the `Content-Type` header, and a public read surface (the r2.dev dev URL or a
> custom domain). A **custom** domain must also be added to the `img-src` CSP directive
> in `vercel.json`. Vercel Blob needs neither (walkthrough in
> [`docs/BLOB_SETUP.md`](BLOB_SETUP.md)) — see `.env.example` and `SECURITY.md`.
> The **originals bucket** (`R2_ORIGINALS_BUCKET`) needs the same CORS `PUT` rule but
> the **opposite** read setup: no r2.dev URL, no custom domain — keep it fully private.

> See [`.env.example`](../.env.example) for the full annotated list, including when to set `DEEPL_API_URL` (Pro vs Free) and `NVIDIA_MODEL`.

`.env` is gitignored — never commit it.

---

## 3. Deploy to Vercel

1. Import the repo at [vercel.com](https://vercel.com) and deploy it. It opens in demo mode until the next step is done.
2. Put its address in your `.env`, as `SITE_URL=https://your-app.vercel.app`.
3. Send your settings to Vercel, either [with one command](#set-everything-with-one-command) or by adding the variables from step 2 yourself under **Settings → Environment Variables**.
4. Redeploy, from the Vercel dashboard or with `vercel --prod`.

Security headers (CSP, HSTS, X-Frame-Options, etc.) are applied automatically via [`vercel.json`](../vercel.json).

### Set everything with one command

```bash
npm run setup
```

It asks once, then:

1. sets up the database, using the Supabase CLI. Without the CLI, it tells you which file to paste;
2. replaces your Vercel project's environment variables with the values in `.env`;
3. saves the email webhook's address and secret in Supabase Vault, which [email](#4-email-automation) needs.

It also fills in `RSVP_WEBHOOK_SECRET` and `CRON_SECRET` in `.env` if you haven't. At the end it lists what worked and what is left, and you can run it again at any time. `npm run setup -- --dry-run` shows what it would do without changing anything.

It needs [Node.js](https://nodejs.org/), and on Windows a [Git Bash](https://gitforwindows.org/) terminal. Install the two command-line tools and sign in once:

```bash
npm install -g vercel supabase
vercel login
supabase login
```

---

## 4. Email automation

When a guest submits the RSVP form, they receive a confirmation email with a `.ics` calendar invite attached. It's the same event as the **Add to Calendar** links (Apple / Outlook and Google) on the confirmation screen: it starts at the earlier of your solemnisation and meal times and ends 3 hours after the later one, or lasts all day if neither is set. With per-event RSVP on, the invite, the confirmation email and the 30-day reminder leave out the solemnisation or meal time (and the reminder the tea ceremony) for guests who aren't going to that event; for this to work, give the event the same start time as in Wedding Setup. Times use the **Wedding Timezone** on the Wedding Page tab (default `Asia/Singapore`), so set it if your wedding is elsewhere. Guests who haven't responded receive reminder emails 90 days and 30 days before the wedding. When a guest changes their RSVP status (confirmed ↔ declined), you receive a notification at `HOST_EMAIL`.

You can also attach email reminders to your planning-checklist tasks (Checklist tab → tap the task if you are on a phone → bell icon on any task with a due date — e.g. 1 week before due, on the due date). The daily cron emails a digest of every reminder firing that day to `HOST_EMAIL`; each reminder is sent once, and finished tasks are skipped.

A task's due date can be either a preset relative to the wedding date (e.g. "6 months before" — these shift automatically if the wedding date changes) or, via "Exact date…", a specific pinned calendar day for hard external deadlines like a vendor's booking cutoff. Pinned dates (marked 📌) deliberately stay put when the wedding date changes. Reminders work with both kinds — exact-date tasks can even fire reminders before you've set the wedding date.

Once the checklist grows, the category chips above the list (e.g. **Attire**, **Venue & Vendors**, plus **All** and **Uncategorized**) filter the visible tasks; the progress bar always reflects the whole checklist.

**Export CSV** (next to *Add task*) downloads the full checklist as a spreadsheet-ready CSV — task, category, assignee, resolved due date, how the deadline is configured, reminders, and done state — handy for sharing progress outside the app or printing a physical copy.

This is powered by a Supabase webhook trigger → Vercel serverless function.

### Set up Gmail

Gmail sends from your existing Google account. No domain purchase, no service approval, no IP restrictions. Limit is 500 emails/day — well above any wedding guest list.

**Step 1 — Enable 2-Step Verification on your Google account**

Go to [myaccount.google.com/security](https://myaccount.google.com/security) and turn on 2-Step Verification if it isn't already on. (App Passwords require this.)

**Step 2 — Create an App Password**

1. Go to [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords)
2. Under "App name", type `wedding tracker`
3. Click **Create** — Google generates a 16-character password
4. Copy it (you won't see it again)

**Step 3 — Add env vars to your `.env`**

```
EMAIL_PROVIDER=gmail
GMAIL_FROM=yourname@gmail.com
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx
```

---

<details>
<summary><strong>Advanced: send from your own domain with Resend instead</strong></summary>

Resend sends from `rsvp@yourdomain.com`. Better deliverability and a more professional appearance. Requires a domain you control so you can add DNS records.

**Step 1 — Buy a domain**

Any registrar works — [Cloudflare Registrar](https://www.cloudflare.com/products/registrar/) (~$8–12/yr) is recommended (no markup on wholesale prices).

**Step 2 — Verify the domain in Resend**

1. Sign up at [resend.com](https://resend.com) and go to **Domains → Add Domain**
2. Enter your domain (e.g. `mail.yourdomain.com`)
3. Resend gives you two DNS records to add — an SPF `TXT` record and a DKIM `TXT` record
4. Add them in your domain registrar's DNS settings
5. Click **Verify** in Resend — usually takes a few minutes

**Step 3 — Create an API key**

Go to **Resend → API Keys → Create API key**. Copy it.

**Step 4 — Add env vars to your `.env`**

```
EMAIL_PROVIDER=resend
RESEND_API_KEY=re_xxxxxxxxxxxx
RESEND_SENDING_DOMAIN=mail.yourdomain.com
```

</details>

---

### Turn emails on

Run the setup command again. It sends the new values to Vercel and connects Supabase to your site:

```bash
npm run setup
vercel --prod
```

Without the Supabase CLI, also run [`0007_email_automation.sql`](../supabase/migrations/0007_email_automation.sql) in the SQL Editor, then the SQL that `npm run setup` prints.

Guests can RSVP before this is done; emails just won't send yet.

<details>
<summary><strong>Do each part separately</strong></summary>

#### Push env vars to Vercel

Instead of adding variables one-by-one in the Vercel dashboard, use the included setup script. It reads your `.env`, detects which provider you've chosen, and pushes the right set of variables to Vercel (production + preview + development) in one command.

> **The Vercel project must exist first.** The script pushes vars to a linked project, so the repo has to be linked/deployed before it works. If you haven't imported the repo via the dashboard, run a first deploy from the CLI to create and link the project:
>
> ```bash
> vercel --prod --yes
> ```
>
> The `--yes` flag accepts the default project settings non-interactively. After this, the env-push script can find the project.

**Preview what will be pushed (no changes made):**
```bash
bash scripts/setup-vercel-env.sh --dry-run
```

**Push to Vercel:**
```bash
bash scripts/setup-vercel-env.sh
```

Then redeploy:
```bash
vercel --prod --yes
```

---

#### Wire up the Supabase webhook

This is a one-time step that tells Supabase where to call when a guest RSVPs.

**Step 1 — Apply the email automation migration** (if you haven't already):

Run [`0007_email_automation.sql`](../supabase/migrations/0007_email_automation.sql) in the SQL Editor.

**Step 2 — Register the webhook URL and secret in Supabase Vault:**

The included helper script reads your `.env` and either runs the SQL automatically (if the Supabase CLI is installed) or prints a pre-filled snippet you can paste into the SQL Editor:

```bash
bash scripts/setup-vault-secrets.sh
```

If you prefer to run it manually, open the **Supabase SQL Editor** and paste:

```sql
select vault.create_secret(
  'https://<your-app>.vercel.app/api/send-rsvp-email',
  'rsvp_email_webhook_url'
);

select vault.create_secret(
  '<same value as RSVP_WEBHOOK_SECRET in your .env>',
  'rsvp_email_webhook_secret'
);
```

Replace `<your-app>` with your Vercel project URL (e.g. `wedding-tracker-eight.vercel.app`).

The trigger silently no-ops until both secrets exist — guests can RSVP normally, emails just won't send yet.

</details>

---

## 5. Finish up

1. Open your live site and sign in as the **Couple**. If anything is still missing, a **Setup incomplete** panel at the top lists each step, with a link to the part of this guide that covers it. It goes away once everything is done.
2. Fill in **Wedding Setup**, which opens by itself the first time: your names, date and venue.
3. If you turned emails on, add yourself as a guest, RSVP with your own email address and check that the confirmation arrives. Delete the test guest afterwards.

That's the setup done. Next: [add your guests](#6-adding-guests).

---

## 6. Adding guests

### Via the app

Admin → **RSVP** tab → **Add Guest** or **Import CSV**. On the day, use D-Day → **Guest List** → **Manage guests**, which also shows Backup and each guest's edit and delete buttons. On a phone these are in the **⋯** menu beside the search.

### CSV format

Columns: `name, table, notes, vip, party` — only `name` is required.

> Not sure of the format? The **Import Guest List** dialog has a **Download template** button that saves a ready-to-fill `guest-import-template.csv` with these columns and two example rows. Fill it in, then upload it back.

| Column | Description | Example |
|---|---|---|
| `name` | Full name (**required**) | `Tan Wei Ming` |
| `table` | Number or label | `1` or `VIP 1` |
| `notes` | Dietary needs, relationship, etc. | `Vegetarian` |
| `vip` | `true` / `false` | `true` |
| `party` | `bride` or `groom` | `groom` |

```
name,table,notes,vip,party
Tan Wei Ming,1,Best man,true,groom
Ahmad Razif,2,Vegetarian,false,groom
Priya Nair,2,,false,bride
```

> **Partners and plus-ones:** add them as separate rows so they RSVP independently. Only add them if they are actually invited — not everyone needs a plus one.

> **Duplicates are skipped:** re-importing a file is safe. Rows whose name already exists in your guest list — or repeats within the same file — are skipped (names are compared case-insensitively, ignoring surrounding spaces), and the import toast tells you how many duplicates were skipped.

### Removing several guests at once

Planning → **RSVP** tab: each row has a tick-box, and **Select all** ticks everything in the
current filter (so you can search or filter to "declined" first and clear just those). A red bar
appears above the list with the count and a **Delete selected** button. The confirmation always
requires you to type `DELETE` when more than one guest is selected, whatever the *Require typing
DELETE* preference says.

Plus-ones a guest registered are deleted with them and are counted in the confirmation, so the
number you see is the number of rows that actually disappear. **Undo** on the toast restores the
guests you picked — not their plus-ones, which have to be re-added by hand.

---

## 7. Workflow

### Before the wedding

1. Fill in your wedding details in the **Wedding Setup tab** (couple names, date, venue, ceremony/dinner time) — do this first, since the RSVP confirmation email and calendar invite read from it
   - **Name order.** Right under the two name fields, **Name order** picks whose name reads first — *Bride's name first* (the default) or *Groom's name first*. It applies everywhere the pair appears: the public wedding page and runsheet, the RSVP form, the confirmation and reminder emails, the calendar invite, Wishes Wrapped, CSV export filenames and the browser tab title. A preview under the dropdown shows the result before you save. Changing it never rewrites a wedding-page URL you've already saved — the order only shapes the *suggested* slug while that field is still empty. Requires the `0003`–`0006` migrations at their round-4 versions (`weddings.name_order` lives in `0003_weddings_page.sql`).
   - Optional: under **Wedding Page**, flip **Fun RSVP options** on to add two playful choices to the guest RSVP form — *"It's complicated 😅"* (how they know you) and *"😏 It's a secret"* (friend type). Off by default.
   - Optional: under **Wedding Page → Note to Guests**, add **Parking**, **Smoking**, and/or a general **Extra Notice** — each shows on the RSVP form (to attending guests) only if filled, and each is translatable. Attending guests are also asked *"Would you like to give a speech?"*; the RSVP tab flags volunteers with a 🎤.
   - Optional: **Open RSVP** (Wedding Setup) lets guests who aren't on your list register themselves — they type their name free-text and enter the **RSVP PIN** you set (required; share it on the invitation). The PIN is checked server-side and the form locks temporarily after too many wrong attempts. Self-registered guests are flagged in the RSVP tab so you can vet them after the deadline.
     - **Possible duplicates.** Because open RSVP takes a free-text name, someone already on your list can register a second time under a slightly different spelling ("Wei-Ming Tan" vs "Wei Ming Tan"). When that happens, a **⚠️ Possible duplicate guests** panel appears at the top of the RSVP tab (it stays hidden when there's nothing to review). Each pair offers **Merge…** — which shows exactly what will change before you confirm — or **Not a duplicate**, which stops that pair being offered again. Merging keeps the guest already on your list and fills in only the blanks from the self-registered row; per-event answers take whichever was answered most recently, plus-ones move over, and check-in / ang-bao state is never cleared. The deleted row is copied into a `guest_merges` table first, so a mistaken merge can be recovered from the database by hand. Requires the `0010_guest_dedupe` migration.
   - If you use **smart per-event RSVP**, the form starts with a single *"Will you be attending?"* — a "No" declines every invited event at once, and a "Yes" needs at least one event that they or an additional guest will attend. Each event's editor has **Show to** checkboxes (family / friends / colleagues / other; none checked = everyone) to hide irrelevant events from the wrong crowd — note this only declutters the form, it is not access control (see `SECURITY.md`). A guest who changes how they know you is asked about the events again.
     - **Per-event attendance** counts every guest, additional guests included. Someone who has only given an overall yes or no counts that way for each event until they answer per event. Use the meal counts on the event card for catering; **Not set** is how many people coming have no meal recorded.
     - **Recording an answer yourself.** Click **Edit** on a guest in the RSVP tab and use **Per-event attendance**; changes there save straight away. The overall **RSVP Status** is worked out from these answers (any yes = confirmed, all no = declined, otherwise pending), so it becomes read-only once a guest has event answers. **Meal Choice** and **Dietary Notes** do too, once they have an answer for the meal event you chose in Wedding Setup; set them on that event instead.
   - **The guest list** is in name order, with each guest's additional guests indented directly underneath in their own name order. Search and filters still show only the people who match, so an additional guest can appear without their main guest.
   - **On a phone**, the RSVP tab opens on the guest list, and everything else is under **Totals and notes**. Three tabs stay in view; the others are under **More**.
   - **Invitations sent** (top of the RSVP tab) is a checklist of who you've sent an invitation to. Tick guests one by one, or filter and use **Mark … as sent**. Guests who registered themselves are ticked automatically. It's only a record: it sends nothing and changes no RSVP. If the tab says it needs a database update, see [Appendix B](#appendix-b-updating-an-existing-database).
   - **Dietary restrictions** (RSVP tab, above the guest list) lists the guests who stated one. Tap it to open. Answers that only say "none" (NIL, No, N/A and similar) are left out, and so are guests who declined. To change a note, use **Edit** on the guest.
   - After submitting, guests see a **Visit our wedding website** button, handy if they scanned the RSVP code first. It appears once your wedding page is published.
   - The **Runsheet tab** builds the day's programme (times show AM/PM); a **Gantt timeline** view visualises each item's start time and duration, on both the admin tab and the published public `/runsheet/:slug` page. On the wedding day, **D-Day → Runsheet** marks what is on now and what is next. It opens to read; tap **Edit runsheet** to change it.
   - **Meal choices** on the RSVP form come from **Meal Options** in the **Wedding Page** tab, separated by commas. Leave it blank for Halal, Vegetarian and Normal. Your own meals are shown as you type them in every language, and a guest who already chose a meal you remove keeps it until they change it.
   - The form asks every attending guest whether they'd like to give a speech, unless you untick groups under **Wedding Setup → Speeches**.
   - Attending guests can bring up to **6 additional guests**, and colleagues none, unless you change the limit for a group under **Wedding Setup → Additional guests**. Lowering a limit leaves replies you already have alone, but a guest who submits again keeps only as many as the new limit. Each additional guest becomes its own guest entry (seatable and checkable-in independently). In the **RSVP tab** these appear as rows labelled *"↳ additional guest of …"*; the confirmed **headcount** stat counts every body, while the confirmed/pending counts track invitations.
   - The public **Wedding page** and **RSVP form** offer a language selector (top-right) covering **English, 繁體中文 (Traditional Chinese), 简体中文 (Simplified Chinese), Bahasa Melayu, 日本語, and 한국어**. With more than three languages the toggle becomes a dropdown; the app's own labels are translated automatically, the guest's choice is remembered per browser, and the initial language is sniffed from the browser. The admin dashboard and emails stay in English.
   - To translate **your own text**, open **Wedding Setup → Wedding Page → Translations** and pick the target language: fill each field (or click **Auto-translate from English** to draft them, then edit). Blank fields fall back to English per-field on the public page. Auto-translate prefers **DeepL** for more natural output (set the server-only `DEEPL_API_KEY`; use `DEEPL_API_URL` for a Pro key) and falls back to **MyMemory** for languages DeepL doesn't cover (e.g. Malay) or when no DeepL key is set; the optional `MYMEMORY_EMAIL` raises MyMemory's daily limit.
   - Pick a **Page Theme** under **Wedding Page**. It sets the look of the wedding page, RSVP form, PayNow page and shared runsheet: **Garden** frames your names with leaves, **Traditional** has a large 囍 on red, and **Minimal** sets your names in very large type. A **Hero Photo** gets its own space beside or above your names; use the focus position to choose which part stays in view
   - Optional: under **Wedding Page**, add **section photo galleries** — photo bands inserted between the public page's sections (after the hero, Our Story, Fun Q&A, event details, or directions). Enable a slot, choose its column count (1–4), and paste the photo URLs (up to 12 per slot); they render as a masonry layout so tall and wide photos aren't cropped. (Schema support ships in `0003_weddings_page.sql`.)
   - Optional: **Guest photowall** (Wedding Setup) adds a section to the wedding page where guests upload their own photos — each upload needs the **Photowall PIN** you set (required; share it on the invitation, or only on a sign at the venue so the wall starts on the day). Photos are downscaled and stripped of location metadata in the guest's browser, appear on the wall immediately, and you can hide or delete any of them from the **📸 Photowall tab** (searchable by uploader name). Requires the `0009_photowall` migration and a photo storage provider (`PHOTO_STORAGE_PROVIDER` — see §2); files are stored in Cloudflare R2 or Vercel Blob, not Supabase. Optionally set `PHOTO_ORIGINALS_PROVIDER=r2` (see §2) to also archive each guest's **untouched original** to a private R2 bucket for after the wedding — note originals keep their location metadata (only the wall copy is stripped), which is why that bucket must stay private.
2. Import your guest list via CSV (or add guests one by one)
3. Share the RSVP link with your guests — a few ways, all in the **RSVP tab**:
   - Paste `https://your-app.vercel.app/rsvp` in your wedding group chat, or click the toolbar **RSVP QR** button to show that same generic link as a QR code (with a PNG download) for a slide or a sign
   - Under **More**, each guest row has a **Link** button that copies their *personalised* pre-filled RSVP link, and a **QR** button that shows it as a QR code
   - Sending physical invitations? Click **Print QR sheet** for a printable grid with one personalised QR card per guest (their name with **RSVP here**), plus a **Wedding Site** card for invites without a name (it opens the RSVP form instead until you save a wedding page URL) — cut them out and slip one into each envelope
   - Inviting guests by chat? Make a picture to send with **General invite** or **Invite** — see [Sending digital invites](#sending-digital-invites) below
4. Guests fill in the RSVP form — responses appear in the **RSVP tab** in real time
   - Optional: **Close RSVP after the deadline** (Wedding Page, right under **RSVP Deadline** — it only appears once a deadline is set). Off by default, in which case the deadline is only a printed suggestion and guests can keep changing their answer after you've arranged seating. Switch it on and, from the day *after* the deadline, guests see a notice asking them to contact you instead of the form, and the database itself refuses every RSVP submission — including open-RSVP self-registrations. The deadline day itself is inclusive, so guests get all of it. **Wedding Timezone** (just below) decides when that day ends. Confirmation and reminder emails drop their *Update RSVP* button while the lock is active rather than linking to a form that will refuse. You can still add and edit any guest's response yourself from the **RSVP tab** — the lock only applies to guests.
5. Once RSVPs are in, open the **Seating Plan tab** to assign confirmed guests to tables
6. Export the seating plan as CSV or print it

### Sending digital invites

Digital invites are portrait PNG pictures with your names, wedding date, meal time and venue, ready to send over WhatsApp or any other chat app.

| | **General invite** | **Invite** |
|---|---|---|
| Where | RSVP tab, above the guest list | RSVP tab, on the guest's row |
| Greeting | "Dear family and friends," | "Dear *guest's name*," |
| QR codes | **Wedding Site** | **Wedding Site** and **RSVP here** |

- **Wedding Site** opens your public wedding page, where guests can RSVP with the page's own button.
- **RSVP here** opens that guest's personalised, pre-filled RSVP form. It never asks for a PIN.
- **PINs are added automatically.** If **Open RSVP** is on, the **RSVP PIN** appears under the Wedding Site code; if the **Guest photowall** is on, so does the **Photowall PIN**. Turn a feature off and its PIN is left out.

1. In the **Wedding Page** tab, save your page URL and publish the page. An invite can't be made without the URL and both of your names; an unpublished page, or a missing date or venue, only shows a warning.
2. Open the app at the address your guests will use, not `localhost` or a Vercel preview link. The QR codes use whichever address you have open.
3. In the **RSVP** tab, click **General invite** or a guest's **Invite**, pick a **Language** and **Font**, and check the preview. On a slow connection a Chinese font can take a few seconds; the download is ready once it has loaded.
4. Click **Download PNG**, or **Share** on devices that support it.

| Font | Look |
|---|---|
| Classic Serif · 宋体 | Fine serif, printed Song-style Chinese |
| Calligraphy · 书法手写 | Flowing script, brush-written Chinese |
| Kaiti · 典雅文楷 | Light, handwritten Kai |
| Formal Kai · 端庄楷书 | Heavier printed Kai, like a traditional wedding card, with a book serif for English and numbers. Gold flourishes sit between the names, around 与 or 與 on Chinese invites and & on others |
| Editorial · 现代优雅 | Capitals and modern Chinese display type |
| Minimalist · 简约现代 | Plain sans-serif |

The special Chinese styles apply to Simplified and Traditional Chinese. Japanese and Korean invites use a matching serif or sans-serif.

Good to know:

- **Send a guest's invite only to that guest.** Anyone who scans their **RSVP here** code can see and change their RSVP.
- **Venue in English.** If you have translated your venue or address, invites in other languages use the translation. Tick **Show venue and address in English** to use the English version instead, for example so guests can paste it into a map. A bilingual invite then shows the venue once.
- The meal time comes from **Meal time** in Wedding Setup and is left out if that isn't set. Other event times are left out on purpose: with per-event RSVP they could reveal events a guest isn't invited to.
- Additional guests are covered by the main guest's invite, so their rows have no **Invite** button.
- Invites are made one at a time, and the app doesn't send them for you.
- To keep the photowall PIN for a sign at the venue, make your invites before you turn the photowall on.
- If you change your names, date, meal time, venue, page URL or a PIN, make the invites again. Pictures you've already sent don't update.

### On the wedding day

1. Switch to **💒 D-Day** mode in the header
2. Give helpers the URL — they check guests in as they arrive
   - The list and its counts cover guests who have confirmed. **Not arrived** shows who you are still waiting for.
   - The **search bar** filters guests by name or table number, and understands lucky-draw numbers: type `#123` to jump straight to a draw number, or a bare `#` to list everyone who has a draw number assigned.
3. Track angbaos directly on the **Guest List** — checking a guest in pops up a
   "🧧 Angbao received?" prompt, and every guest card carries the received
   toggle (helpers included; dollar amounts remain couple-only)
4. Put filler content on the projector straight from the D-Day tabs (helpers
   included, no couple login needed): **📸 Photowall** runs an auto-advancing
   fullscreen slideshow of approved guest photos, and **✨ Wishes** generates
   the Wishes Wrapped presentation from guests' RSVP messages
5. Export an attendance report afterwards

---

## 8. PayNow ang-bao QR

Guests can send a cash gift without any hassle: they open the public **#pay** page (linked as *"Send a gift · Ang-Bao →"* on the sign-in screen — no access code needed), type an amount, and get a PayNow QR pre-filled with that amount and **locked** so it can't be changed. Scanning it with any Singapore banking app fills in the payment ready to confirm.

- Set `VITE_PAYNOW_MOBILE` to the couple's PayNow-linked mobile and `VITE_PAYNOW_NAME` to the name guests should see. Without `VITE_PAYNOW_MOBILE`, the page shows a "not set up yet" notice.
- The QR is generated entirely in the browser (EMVCo/SGQR standard) — no backend, no payment provider, no fees. The mobile number is embedded in the QR and visible to anyone who decodes it (inherent to PayNow QR).
- **No automatic confirmation.** Singapore banks don't expose a payment webhook for personal accounts, so the app can't detect that a gift arrived — marking ang-bao as received in the helper tracker stays manual.

> **Test with a real banking app (e.g. a S$0.01 transfer) before the wedding.**

Once `VITE_PAYNOW_MOBILE` is set, guests find the page through a **Send a gift by PayNow** link at the bottom of your wedding page and after they RSVP. To leave those links out, set `VITE_SHOW_GIFT_LINK=false` and redeploy. You can also share `https://your-site.vercel.app/pay` directly.

---

## 9. Disabling angbao tracking

Not every event collects ang-bao. Set `VITE_ENABLE_ANGBAO=false` (in `.env` for local dev, or under **Settings → Environment Variables** in Vercel) to hide the entire ang-bao feature, then rebuild/redeploy.

When disabled, the app no longer shows:

- the **🧧 Angbaos** stat pill in the header
- the **Submissions** tab and the check-in "🧧 Angbao received?" prompt
- the **🧧 Gave** search filter
- the per-guest ang-bao toggle and amount field (on guest cards, in the table view, and in the quick-edit popup)
- the public **#pay** PayNow gift page and its *"Send a gift · Ang-Bao →"* link

The toggle is **build-time** and read once at startup — changing it requires a rebuild/redeploy, not a live flip. It is also **UI-only and non-destructive**: the `angbao_given` / `angbao_amount` columns and any values already recorded are left untouched in the database, so re-enabling the feature later brings every amount back exactly as it was.

---

## 10. Security

No backend of its own — the database is the trust boundary.

- **Role-based access** — two Supabase Auth accounts gate the dashboard. The couple account (`VITE_COUPLE_EMAIL`) gets full access. The bridal team account (`VITE_HELPER_EMAIL`) is locked to D-Day controls only: guest check-in, angbao recording, lucky draw, and a read-only seating chart. Planning tabs, guest add/delete/edit, exports, and financial totals are hidden. **The write side of this split is now enforced in the database, not just the browser.** RLS policies key off the signed-in email (via `is_helper()`): the helper account cannot insert, update, or delete guests, seating, events, or RSVPs, and has **no access to the financial `submissions` table at all** — its only guest writes are two narrow RPCs: check-in via `set_guest_checkin`, and the angbao-received **flag** via `set_guest_angbao_received` (which also assigns/releases the lucky-draw number and auto-checks-in; it can never set or reveal an amount). So a helper who bypasses the hidden buttons (DevTools/SDK) is refused by Postgres, not merely by the UI. **To activate this, the DB must know which email is the helper:** the `0001_core` migration seeds `public.app_config` with the default emails; a deployment using its own addresses overrides them with a service-role `update public.app_config …` (see `SECURITY.md`). Until configured, enforcement is fail-open (everyone keeps full access — the couple is never locked out). Direct guest *reads* are couple-only too (#99): the helper's D-Day views go through the `get_checkin_guests()` projection, which omits couple-only columns (private notes, ang-bao amounts, contact details, RSVP tokens; the angbao-received yes/no flag is included since the merged dashboard). The D-Day Wishes presentation reads through a second signed-in-only projection, `get_wishes_guests()` — guests' well-wish messages are shown on the projector but are never exposed to the anonymous public surface.
- **Never set access codes as env vars** — any variable with a `VITE_` prefix is embedded in the JavaScript bundle and visible to anyone who opens DevTools. Access codes are entered at the lock screen at runtime and verified server-side by Supabase. If you ever find `VITE_COUPLE_PASSWORD` or `VITE_HELPER_PASSWORD` in your env files, delete them and rotate both Supabase passwords immediately.
- **Public RSVP** — the `/rsvp` page has zero direct table access. It calls `security definer` RPC functions that expose only the minimum needed: name search and writing RSVP fields. The guest list is never returned to the browser.
- **Residual risk** — each account is a shared credential (one password per role), so anyone who knows the bridal team password can use D-Day features. The couple password should be kept private; only the bridal team password is shared with helpers.

See [`SECURITY.md`](../SECURITY.md) for the full threat model.

---

## 11. Troubleshooting

| Problem | Fix |
|---|---|
| RSVP form says "name not found" | Check that the database setup in [step 1a](#1a-database) has been run. Or, if your guest list isn't final, enable **Open RSVP** (requires the `0008_open_rsvp` migration) so guests can self-register with the PIN. |
| Open RSVP says the PIN is wrong / form is locked | PINs are checked server-side; after 20 wrong attempts in 15 minutes the form locks for everyone until attempts age out — wait a few minutes and re-share the exact PIN from Wedding Setup. |
| Digital invite shows a message instead of a preview | Both of your names and a wedding page URL must be saved. Add the names in **Wedding Setup** and save the URL in the **Wedding Page** tab. |
| No **Invite** button on a guest's row | Additional guests don't have one, because the main guest's invite covers them. It's also hidden for the helper account, which can't see personalised RSVP links. |
| An invite's QR code opens the wrong site or doesn't load | It was made while the app was open on `localhost` or a preview link. Open your live URL and make the invite again. |
| Not syncing across devices | Use the live Vercel URL, not `localhost`. Check env vars are set in Vercel. Devices poll every 5 seconds; the **Refresh** button (in the **⋯** menu on a phone) forces an immediate sync. |
| Supabase project paused | Free tier pauses after ~1 week idle — restore in the dashboard. Open the app the day before the wedding. |
| "Not saved — check connection" | A write failed (usually flaky WiFi). The optimistic change stays on screen and reconciles on next sync. Use JSON **Backup** as a safety net. |
| Import fails / 400 error | Check browser console. Verify env vars and that CSV columns match the format above. |
| Angbao tab / 🧧 buttons / #pay page are missing | The ang-bao feature is turned off. Set `VITE_ENABLE_ANGBAO=true` (or remove the variable) and rebuild/redeploy. No data is lost while it's off. |
| Confirmation email not arriving | Check Vercel function logs: `vercel logs --environment production --since 1h --source serverless --no-branch --expand`. A `500 Missing env vars` means the Vercel env vars weren't pushed — run `npm run setup`. No log at all means the Supabase Vault secrets aren't configured — `npm run setup` does that too. |
| Gmail — "Invalid login" error | Your regular Gmail password won't work. You must use a **Gmail App Password** (16-char code from [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords)). Also requires 2-Step Verification to be on. |
| Resend — emails only arrive to your own inbox | You're in Resend sandbox mode (no verified domain yet). Complete the Resend steps in [step 4](#4-email-automation) to send to real guests. |
| RSVP triggers email but guest doesn't receive it | Check spam/junk folder. Gmail-to-Gmail or Gmail-to-Outlook may land there occasionally. Ask the guest to mark it not-spam. |
| Photowall section missing from the wedding page | Enable **Guest Photowall** (and set its PIN) in Wedding Setup — requires the `0009_photowall` migration. Also confirm `VITE_ENABLE_PHOTOWALL` isn't `"false"`. |
| Photowall upload fails right after picking a photo (R2) | Almost always the missing **bucket CORS rule**: allow `PUT` from your site origin with the `Content-Type` header ([`R2_SETUP.md` Step 5](R2_SETUP.md#step-5--add-the-cors-rule-dont-skip) has the paste-ready JSON). Also check `PHOTO_STORAGE_PROVIDER`, the `R2_*` vars, and `SUPABASE_SERVICE_ROLE_KEY` are set in Vercel — a `500 photowall_disabled` in the function logs means one is missing. |
| Photowall says the PIN is wrong / "too many attempts" | Same server-side lockout as Open RSVP: 20 wrong PINs in 15 minutes locks uploads for everyone until attempts age out. Wait a few minutes and re-share the exact PIN from Wedding Setup. |
| Photowall photos upload but never appear | The confirm step is failing — check `vercel logs` for `/api/photowall`. For R2, verify `R2_PUBLIC_BASE_URL` points at the bucket's public r2.dev URL (or custom domain, which must also be in the CSP `img-src`). |
| Photo deleted in the Vercel Blob / R2 dashboard still shows on the wall | Deleting the file in the storage dashboard doesn't delete its database entry — the wall hides the broken image automatically once it fails to load, but the entry lingers. Delete photos from the admin **Photowall** tab instead: that removes both the file and the entry. |
| Photos appear on the wall but no originals land in the archive bucket | The originals upload is best-effort and silent by design. Check `PHOTO_ORIGINALS_PROVIDER=r2` and `R2_ORIGINALS_BUCKET` are set in Vercel (`bash scripts/setup-vercel-env.sh` pushes both), the `R2_*` API token covers the originals bucket too, and that bucket has its own CORS rule allowing `PUT` from your site origin with the `Content-Type` header. |

---

## Appendix A. Run locally

Only needed to try the app on your computer or change its code.

Install dependencies first (once, or whenever `package.json` changes), then start the dev server:

```bash
npm install
npm run dev
```

Open `http://localhost:5173` for the admin. Open `http://localhost:5173/rsvp` to see the guest RSVP form.

To produce an optimized production build (what Vercel runs on deploy), use `npm run build` — the output goes to `dist/`. Preview it locally with `npm run preview`.

To test multi-device sync on the same WiFi, use your computer's LAN IP instead of `localhost`.

To test Vercel serverless functions locally:

```bash
vercel dev
```

This requires the Vercel CLI and a local `.env` with the server-only variables filled in.

---

## Appendix B. Updating an existing database

When an update changes the database, paste all of
[`supabase/setup.sql`](../supabase/setup.sql) into the Supabase **SQL Editor** and run it
again. It adds whatever is missing and keeps your data. If you already have everything, it
changes nothing. Supabase CLI users can keep using `supabase db push`, which doesn't use
`setup.sql`.

`setup.sql` is made of these files, except `0007`:

| File | What it creates |
|---|---|
| [`0001_core.sql`](../supabase/migrations/0001_core.sql) | `guests` + `submissions` tables, `set_updated_at` trigger, reusable lucky-draw pool (lowest-free `assign_draw_number` + `release_draw_number`), private `receipts` storage bucket, role plumbing (`app_config` + `is_helper()`) |
| [`0002_rsvp_seating.sql`](../supabase/migrations/0002_rsvp_seating.sql) | `tables` table; all RSVP columns on guests (`rsvp_status`, `meal_choice`, `email`, etc.); relationship taxonomy columns; `invitation_sent_at` for the **Invitations sent** log; `submit_rsvp`; reminder-cron indexes |
| [`0003_weddings_page.sql`](../supabase/migrations/0003_weddings_page.sql) | Singleton `weddings` table with **all** columns (page content, AI theme tokens, section photos, hero focal point, budget/runsheet/checklist storage, extra notice, open-RSVP + photowall flags/pins, floorplans, `name_order`, RSVP deadline lock, limits on additional guests, who is asked about a speech); couple-only `SELECT` policy (the helper reads nothing off this row directly); `wedding-photos` bucket with couple-only write policies; `upsert_wedding_page` / `get_public_wedding` RPCs; `is_rsvp_locked`, which the RSVP write RPCs check |
| [`0004_smart_rsvp.sql`](../supabase/migrations/0004_smart_rsvp.sql) | Smart RSVP: `wedding_events` (incl. `audience_groups` targeting) + `guest_event_rsvps` tables, legacy-mirror trigger, `get_public_events` / `get_guest_by_rsvp_token` / `submit_rsvp_events`; final `get_wedding_config` / `upsert_wedding_config` |
| [`0005_roles_security.sql`](../supabase/migrations/0005_roles_security.sql) | Couple/helper RLS split for `guests` / `tables` / `wedding_events` / `guest_event_rsvps` / `submissions` / `receipts`; `set_guest_checkin` + helper-safe `get_checkin_guests` projection (incl. `angbao_given`); helper-callable `set_guest_angbao_received`; read-only `get_wishes_guests` projection; helper-safe `get_wedding_floorplans` projection; `auth_account_exists`, a couple-only check the dashboard uses to say when the bridal team account still has to be created |
| [`0006_planning_features.sql`](../supabase/migrations/0006_planning_features.sql) | `vendors` table + RLS; budget / runsheet / checklist / floorplans config RPCs (couple-gated); final `get_public_runsheet`; `checklist_reminder_log` table |
| [`0007_email_automation.sql`](../supabase/migrations/0007_email_automation.sql) | `pg_net` extension; RSVP status-change webhook trigger (with `old_rsvp_status` for host change-of-mind notifications, and the `app.suppress_rsvp_email` merge-suppression guard); `second_reminder_sent_at` column — **apply only after completing the email setup in step 4**; safe to apply out of order |
| [`0008_open_rsvp.sql`](../supabase/migrations/0008_open_rsvp.sql) | **Open RSVP** self-registration: `guests.self_registered` flag, `register_open_rsvp` RPC (PIN-gated), `open_rsvp_pin_attempts` rate-limit log, couple-only PIN readback, `find_guest_by_name` (returns nothing while open RSVP is on) (the `weddings` flag/pin columns live in `0003`) |
| [`0009_photowall.sql`](../supabase/migrations/0009_photowall.sql) | **Guest photowall** (#138): `photowall_photos` metadata table (files live in Cloudflare R2 / Vercel Blob, not Supabase), `photowall_pin_attempts` rate-limit log, anon `get_photowall_photos` read RPC, service-role-only upload RPCs, couple-only PIN readback (the `weddings` flag/pin columns live in `0003`) |
| [`0010_guest_dedupe.sql`](../supabase/migrations/0010_guest_dedupe.sql) | **Duplicate guest cleanup**: shared `normalize_guest_name` matching rule + trigram index, `guest_merges` audit table, `duplicate_dismissals`, couple-only `get_duplicate_candidates` / `dismiss_duplicate_pair` / `merge_guests` (depends on `guests.self_registered` from `0008`) |

All migrations are idempotent (`CREATE OR REPLACE`, `IF NOT EXISTS`) — safe to re-run,
including against a database that already ran the pre-consolidation files.

> **Supabase CLI users (existing deployments) — consolidation round 5 (January 2027):**
> the seven migrations `0011` to `0017` were folded back into the domain files, taking
> the folder from 17 files to 10. The database they create is the same. If you don't use
> `supabase db push` or `npm run setup` with the Supabase CLI, skip this.
>
> | Removed files | Consolidated into |
> |---|---|
> | `0011_rsvp_deadline_lock` | columns, `is_rsvp_locked` and `upsert_wedding_page` → `0003_weddings_page.sql`; guards in `submit_rsvp` → `0002`, `submit_rsvp_events` → `0004`, `register_open_rsvp` → `0008` |
> | `0012_events_for_all_guests` | `guests.invitation_sent_at` → `0002_rsvp_seating.sql`; `get_guest_by_rsvp_token` and `submit_rsvp_events` → `0004_smart_rsvp.sql` |
> | `0013_security_and_wishes_fixes` | `submit_rsvp_by_name` removal → `0002`; `get_wishes_guests` → `0005`; `find_guest_by_name` and `register_open_rsvp` → `0008_open_rsvp.sql` |
> | `0014_wishes_wrapped_metadata` | `get_wishes_guests` → `0005_roles_security.sql` |
> | `0015_drop_hidden_event_answers` | `submit_rsvp_events` → `0004_smart_rsvp.sql` |
> | `0016_rsvp_group_settings` | columns → `0003_weddings_page.sql`; `get_wedding_config` → `0004_smart_rsvp.sql` |
> | `0017_setup_checklist` | `auth_account_exists` → `0005_roles_security.sql` |
>
> Until you reset the tracking rows, `supabase db push` stops with an error about remote
> versions it can't find locally. Run this once in the **SQL Editor**, then push. It
> clears `0001`–`0010` too, because those files gained content but kept their numbers:
>
> ```sql
> -- Verify what you have first:  select * from supabase_migrations.schema_migrations;
> delete from supabase_migrations.schema_migrations
>   where version in (
>     '0001','0002','0003','0004','0005','0006','0007','0008','0009',
>     '0010','0011','0012','0013','0014','0015','0016','0017'
>   );
> ```
>
> Then run `supabase db push`. It replays all 10 files, which adds whatever your
> database is missing and leaves an up-to-date one unchanged. This cleanup also covers
> round 4 below.

> **Supabase CLI users (existing deployments) — consolidation round 4 (July 2026):**
> the three feature migrations `0010_weddings_helper_read_hardening`,
> `0011_guest_dedupe` and `0012_couple_name_order` were folded back into the
> domain files, taking the folder from 12 files to 10. Every object they created
> now appears exactly once, in its final form:
>
> | Removed files | Consolidated into |
> |---|---|
> | `0010_weddings_helper_read_hardening` | couple-only `weddings_select` policy → `0003_weddings_page.sql`; `get_wedding_floorplans` → `0005_roles_security.sql` |
> | `0011_guest_dedupe` | renumbered to **`0010_guest_dedupe.sql`** (it depends on `guests.self_registered` from `0008`, so it must stay after it); its RSVP-email suppression guard → `0007_email_automation.sql` |
> | `0012_couple_name_order` | `name_order` column + `get_public_wedding` → `0003`; `get_wedding_config` + `upsert_wedding_config` → `0004`; `get_public_runsheet` → `0006` |
>
> **This round also fixes a real bug, and re-pushing is how you get the fix.**
> `0007` is optional and applied *after* the numbered files, but it defined
> `notify_rsvp_status_change` **without** the `app.suppress_rsvp_email` guard that
> `0011` added. Applying `0007` last therefore silently reverted the guard, and
> every guest merge that flipped the canonical guest from pending to confirmed
> emailed that guest a confirmation they never asked for. `0007` now carries the
> guard as the single definition, so it is safe to apply at any point.
>
> Reset **all** tracking rows once, then push. Deleting `0001`–`0009` too matters:
> those files kept their version numbers but gained content in this round, so a
> push that still lists them as applied would skip them:
>
> ```sql
> -- Verify what you have first:  select * from supabase_migrations.schema_migrations;
> delete from supabase_migrations.schema_migrations
>   where version in (
>     '0001','0002','0003','0004','0005','0006',
>     '0007','0008','0009','0010','0011','0012'
>   );
> ```
>
> Then run `supabase db push` — it replays all 10 files, which are idempotent: a
> fully up-to-date schema is unchanged apart from the `0007` guard being restored.

Deployments that predate this round follow the round-2 note below as well — its
cleanup list covers the `0008`–`0013` versions retired in July 2026.

> **Supabase CLI users (existing deployments) — consolidation round 2 (July 2026):**
> the six feature migrations `0008_extra_notice`, `0009_open_rsvp`,
> `0010_event_audiences`, `0011_photowall`, `0012_dday_helper_features` and
> `0013_floorplans` were folded back into the domain files. Every object they
> created now appears exactly once, in its final form:
>
> | Removed files | Consolidated into |
> |---|---|
> | `0008_extra_notice` | `0003_weddings_page.sql` (column + final `upsert_wedding_page`); final `get_wedding_config` in `0004_smart_rsvp.sql` |
> | `0009_open_rsvp` | `weddings` columns → `0003`; config RPCs → `0004`; feature objects → **`0008_open_rsvp.sql`** |
> | `0010_event_audiences` | `0004_smart_rsvp.sql` |
> | `0011_photowall` | `weddings` columns → `0003`; `get_public_wedding` → `0003`; config RPCs → `0004`; feature objects → **`0009_photowall.sql`** |
> | `0012_dday_helper_features` | lucky-draw pool → `0001_core.sql`; helper RPCs/projections → `0005_roles_security.sql` |
> | `0013_floorplans` | column → `0003`; `upsert_floorplans` → `0006_planning_features.sql` |
>
> If your deployment applied any of the old files via `supabase db push`, reset
> **all** tracking rows once, then push. Deleting `0001`–`0007` too matters:
> those files gained new content in this round (columns, RPCs) but kept their
> version numbers, so a push that still lists them as applied would skip them —
> leaving a partially-migrated database missing objects (and the new
> `0008`/`0009` files would then fail on the missing `weddings` columns):
>
> ```sql
> -- Verify what you have first:  select * from supabase_migrations.schema_migrations;
> delete from supabase_migrations.schema_migrations
>   where version in (
>     '0001','0002','0003','0004','0005','0006','0007',
>     '0008','0009','0010','0011','0012','0013'
>   );
> ```
>
> Then run `supabase db push` — it replays all 10 current files, which are
> idempotent: a fully up-to-date schema is unchanged, and a partially-migrated
> one (e.g. a deployment that never ran `0013_floorplans`) gets exactly the
> missing pieces.

Deployments that predate the *first* consolidation (the original 19-file layout) follow the round-1 note below instead — its cleanup list covers the old `0001`–`0019` versions.

> **Supabase CLI users (pre-consolidation deployments, round 1):** the migration
> folder was originally consolidated from 19 files down to 7.
> If you applied the old files via `supabase db push`, the CLI's tracking table still
> lists the old versions — and because the new files reuse versions `0001`–`0007`,
> `db push` would wrongly treat them as already applied. Reset the tracking rows once,
> then push (the files are no-ops against an already-migrated schema):
>
> | Removed files | Consolidated into |
> |---|---|
> | `0001_init`, `0002_draw_and_submissions`, `0010_role_enforcement` (config/`is_helper`) | `0001_core.sql` |
> | `0003_rsvp_seating`, `0012_perf_indexes` | `0002_rsvp_seating.sql` |
> | `0004_weddings`, `0006_ai_theme`, `0007_section_photos`, `0008_hero_focal_point`, `0019_wedding_photos_policies` | `0003_weddings_page.sql` |
> | `0009_smart_rsvp`, `0015_guard_config_rpcs`, `0017_guard_runsheet` (RPC bodies) | `0004_smart_rsvp.sql` |
> | `0010_role_enforcement` (policies), `0016_helper_guest_projection` | `0005_roles_security.sql` |
> | `0011_vendors_budget`, `0013_runsheet`, `0014_planning_checklist`, `0018_checklist_reminders` | `0006_planning_features.sql` |
> | `0005_email_automation` | `0007_email_automation.sql` |
>
> ```sql
> -- One-time cleanup: drop every pre-consolidation tracking row (0001–0019).
> -- Verify what you have first:  select * from supabase_migrations.schema_migrations;
> delete from supabase_migrations.schema_migrations
>   where version in (
>     '0001','0002','0003','0004','0005','0006','0007','0008','0009','0010',
>     '0011','0012','0013','0014','0015','0016','0017','0018','0019'
>   );
> ```
>
> Then run `supabase db push` — it re-applies the new files, which change nothing
> on an up-to-date schema (one exception: they close a small grant gap on the
> checklist RPCs; see the changelog).

> Never use `for all using (true)` — that exposes the entire guest list to anyone with the public anon key.
