# DR AZREN FINANCE

A private, self-hosted personal finance command centre for Malaysia (MYR / RM): income and expense
tracking, monthly and yearly commitments, subscriptions, budgets, goals, an LHDN tax-relief organiser,
a receipt vault with Google Drive filing, reports, and an AI financial advisor that answers from your
own recorded figures in English or Bahasa Melayu.

It is a real application, not a mock-up: one owner account, a persistent database, encrypted
credentials, and server-side integrations.

## Contents

- [Quick start](#quick-start)
- [First run](#first-run)
- [Configuration](#configuration)
- [AI Advisor (Anthropic)](#ai-advisor-anthropic)
- [Google Drive receipt vault](#google-drive-receipt-vault)
- [Tax Manager and relief limits](#tax-manager-and-relief-limits)
- [How the figures are calculated](#how-the-figures-are-calculated)
- [Backup, restore and your data](#backup-restore-and-your-data)
- [Security](#security)
- [Deploying](#deploying)
- [Development](#development)

## Quick start

Requires Node.js 20.9 or newer.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Open <http://localhost:3000>. No configuration is needed to start: the database is created in
`./data` on first use.

For development with hot reload, run `npm run dev` instead of build + start.

## First run

1. **Create the owner account.** The first visit opens `/setup`. There is exactly one account; once
   it exists, setup is closed. There is no password recovery, so keep the password somewhere safe.
2. **Explore with demo data (optional).** The empty dashboard offers *Explore with demo data*, which
   loads a sample profile. Every sample record carries a **Demo** badge and a **DEMO DATA** banner
   stays on screen until you press *Remove demo data* (banner, or Settings → Data & backup). Removing
   it deletes only the sample records; anything you entered yourself is kept.
3. **Record your own figures.** The floating **+** button (bottom right, every page) adds income, an
   expense, a commitment, a subscription or a receipt in one step.
4. **Optional integrations.** Add an Anthropic API key and connect Google Drive in Settings. The app
   is fully usable without either; nothing is faked when they are absent.

## Configuration

Everything is optional. Copy `.env.example` to `.env.local` to set values, or use real environment
variables in production. None of them is ever sent to the browser.

| Variable | Purpose |
| --- | --- |
| `DATA_DIR` | Where the database, receipt files and generated secret are stored. Default `./data`. |
| `APP_SECRET` | Master secret (32+ characters) used to sign sessions and encrypt stored credentials. If unset, one is generated on first start and saved to `DATA_DIR/.app-secret`. |
| `APP_URL` | Public address of the app, e.g. `https://finance.example.com`. Used for the Google OAuth redirect URI and to decide whether the session cookie is marked `Secure`. |
| `ANTHROPIC_API_KEY` | Enables the AI features. Can instead be entered in Settings → AI Advisor. |
| `AI_MODEL` | Optional model override. Default `claude-opus-5-5`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth client for Drive. Can instead be entered in Settings → Google Drive. |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | Optional hosted libSQL / Turso database instead of the local SQLite file. |

Keys entered in Settings are encrypted (AES-256-GCM) before they are stored, and only a masked hint
(for example `sk-ant-…a1b2`) is ever shown again.

## AI Advisor (Anthropic)

Create an API key in the Anthropic Console and paste it into **Settings → AI Advisor** (or set
`ANTHROPIC_API_KEY`). This switches on:

- **Chat** — ask in English or Bahasa Melayu; answers stream in and conversations are saved.
- **Reviews and plans** — monthly review, savings plan, emergency-fund target, debt strategy,
  spending optimisation, annual projection, purchase affordability, budget recommendations and a
  subscription review. Each is saved so you can reread it.
- **Receipt reading** — merchant, date, total, likely category and a possible tax relief category.
- **Tax relief suggestions** — a scan of untagged expenses for possible reliefs.

How it behaves:

- Each request sends a briefing built from your records. Recorded figures, calculated figures and
  estimates are labelled separately, and the advisor is instructed to use only those figures, to say
  so when something has not been recorded, to show its working, and to present advice as educational
  rather than as a guaranteed outcome.
- Your data goes to Anthropic's API only when you use an AI feature. Nothing is sent in the background.
- **Refusal fallback is enabled.** Requests use the `server-side-fallback-2026-07-01` beta with
  `fallbacks: "default"`: if the model declines a request for policy reasons, Anthropic's API retries
  it on its default fallback model. To turn this off, remove the `betas` and `fallbacks` options in
  `src/lib/server/ai.ts`.
- Without a key the Advisor page says so and shows only figures the app calculates itself. The
  health score, budget recommendations, unusual-spending detection and subscription checks are
  rule-based and work without AI.

## Google Drive receipt vault

Receipts are always stored in the app (`DATA_DIR/receipts`). Connecting Google Drive additionally
files a copy of each original in your own Drive:

```
DR AZREN FINANCE/
├── 2026/
│   ├── January/
│   ├── February/
│   └── …
├── 2027/
└── TAX DOCUMENTS/
```

The year and month come from the receipt's transaction date.

### Connecting

Google requires you to create your own OAuth client; it takes about ten minutes. The same steps are
shown in **Settings → Google Drive**, including the exact redirect address to copy.

1. In the [Google Cloud Console](https://console.cloud.google.com/), create a project.
2. **APIs & Services → Library** → enable **Google Drive API**.
3. **APIs & Services → OAuth consent screen** → user type **External**; add your own Google account
   under **Test users**. No extra scopes need to be added there.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID** → application type
   **Web application**.
5. Under **Authorised redirect URIs** add exactly `{APP_URL}/api/drive/callback`
   (for example `http://localhost:3000/api/drive/callback`).
6. Paste the client ID and client secret into Settings → Google Drive, save, then press
   **Connect Google Drive** and approve access.

While the consent screen's publishing status is *Testing*, Google expires the connection after about
seven days and you will have to connect again; switching the status to *In production* avoids that.

### What the app can and cannot do in your Drive

- It never sees or stores your Google password. Sign-in happens on Google's own page (OAuth).
- It requests only the `drive.file` permission: it can create and manage the files and folders **it
  created itself**, and cannot read anything else in your Drive.
- The refresh token is stored encrypted on the server and never reaches the browser.
- A receipt is shown as **In Google Drive** only after Google returns the uploaded file's ID.
  Otherwise it is marked **Not in Drive** or **Drive upload failed**, with a *Send to Drive* action,
  and Settings has a *Sync* button to retry everything that is missing.
- Deleting a receipt moves its Drive copy to the Drive bin. Changing a receipt's date moves the Drive
  file to the matching month folder.

## Tax Manager and relief limits

The Tax Manager organises expenses that **may** qualify for individual income tax relief. It is a
record-keeping aid, not tax advice.

- Categories and limits belong to an **assessment year** and are stored in the database, not in code.
  Add a year, and edit, add or remove categories and limits under **Categories & limits**.
- The starting set for each year was prepared from published LHDN and Budget information and **may be
  out of date or, for future years, not yet gazetted**. Every limit starts as *Limit not verified* and
  the page says how many are unverified. Check each against the official LHDN guidance for that year,
  correct it if needed and mark it verified.
- Every record carries a status: **Potential**, **Confirmed** or **Needs verification**. Suggestions
  from the keyword rules or from AI only ever create *Potential* records for you to review.
- Summaries export to PDF, Excel and CSV, with the disclaimer included.

Final eligibility depends on the LHDN rules in force for the year of assessment and on your
supporting documents.

## How the figures are calculated

- **Monthly cash flow** = recorded income − recorded expense transactions − commitments − subscriptions.
- **Commitments and subscriptions** count on a reserve basis: each month carries the monthly
  equivalent of every recurring item, so an annual RM 2,400 policy counts RM 200 a month. One-time
  commitments count in the month they fall due.
- **Total savings** = the *other savings* balance in Settings + the current balance of every goal.
  You maintain these figures; there is no bank feed.
- **Estimated yearly expenses** = average recorded monthly expenses (up to six months) × 12 + the
  yearly cost of commitments and subscriptions. It is always labelled as an estimate.
- **Month in progress.** Until most of a typical month's income has been recorded, "share of income"
  ratios, the savings-rate tile and the health score are measured against the average of the last
  complete months, and are labelled that way. The recorded figures themselves are never altered.
- **Financial health score (0–100)** is a weighted, rule-based score over seven factors: savings
  ratio, debt-to-income, commitment burden, spending patterns, emergency fund, subscription burden
  and cash-flow stability. Each factor shows its own value and benchmark.
- Commitments paid by **Auto Debit** are treated as paid once their due date has passed. Others stay
  unpaid until you mark them paid.

Dates and reminders use Malaysia time (Asia/Kuala_Lumpur).

## Backup, restore and your data

- **Settings → Data & backup → Download backup** saves one JSON file with all financial records,
  settings, tax categories and saved AI reports. **Restore from backup** replaces the current records
  with the file's contents.
- The backup does **not** contain receipt files or credentials (API key, Google access). To back up
  everything, copy the whole `DATA_DIR` folder while the app is stopped: it holds the database
  (`finance.db`), `receipts/` and `.app-secret`.
- Keep `.app-secret` (or your `APP_SECRET`) with the database. Without it, the stored API key and
  Google connection cannot be decrypted and must be entered again; financial records are unaffected.
- Reports, transactions and tax summaries export to PDF, Excel and CSV from their own pages.
  PDF files use a standard Latin font, so characters outside it (for example Chinese, Tamil or Jawi
  merchant names) print as `?`; Excel and CSV keep every character.

## Security

- One owner account; passwords are stored as salted scrypt hashes. Sign-in attempts are throttled.
- The session is an httpOnly, SameSite cookie holding a signed token; changing the password signs out
  every other device. Every page and API route requires the session, and every record is tied to the
  account.
- State-changing requests from another origin are rejected.
- API keys, the Google client secret and the Google refresh token are encrypted at rest and are never
  included in any response to the browser.
- Uploaded files are checked by content (JPG, PNG or PDF only, up to 15 MB), stored outside the web
  root with owner-only permissions, and served only to the signed-in owner.
- The database file itself is not encrypted. Protect the server and `DATA_DIR` as you would any
  folder of financial documents, and use full-disk encryption where you can.
- **Use HTTPS for anything other than `localhost`.** Put the app behind a reverse proxy with TLS and
  set `APP_URL` to the `https://` address, which also marks the session cookie `Secure`.

## Deploying

### Docker

```bash
docker build -t drazren-finance .
```

```bash
docker run -d --name drazren-finance -p 3000:3000 -v drazren-data:/data -e APP_URL=http://localhost:3000 drazren-finance
```

or `docker compose up -d` with the included `docker-compose.yml`. All state lives in the `/data`
volume.

### Node

Run `npm run build` and `npm start` under a process manager, with `DATA_DIR` pointing at a persistent
folder and `PORT` set if 3000 is taken.

Serverless platforms with a read-only or ephemeral filesystem are not suitable as-is, because receipt
files are stored on disk.

## Development

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run typecheck
```

| Path | Contents |
| --- | --- |
| `src/app/(app)/` | The eleven pages: dashboard, transactions, commitments, subscriptions, budgets, tax, receipts, goals, advisor, reports, settings |
| `src/app/api/` | Route handlers: auth, generic CRUD (`data/[resource]`), receipts, Drive, AI, backup, demo data |
| `src/lib/finance/` | Pure calculation modules (summaries, recurrence, health score, insights, tax, notifications) and their tests |
| `src/lib/server/` | Server-only code: auth, encryption vault, AI client, Drive client, receipt storage, demo seed |
| `src/db/`, `drizzle/` | Drizzle schema and SQL migrations (applied automatically at start-up) |
| `src/components/` | Design system, app shell, forms and charts |

After changing `src/db/schema.ts`, run `npm run db:generate` to create a migration.

Adding a feature usually means: a table in the schema, an entry in `src/lib/server/resources.ts` for
validated CRUD, a calculation module in `src/lib/finance/`, and a page.
