# SafeSOS

[![checks](https://github.com/hetviigajeraa/SafeSoS/actions/workflows/checks.yml/badge.svg)](https://github.com/hetviigajeraa/SafeSoS/actions/workflows/checks.yml)

An AI-assisted emergency platform for floods and other disasters. A citizen asks for help, agents assess the report and propose a response, an officer decides, and a responder is sent.

[Live site](https://safesos.pages.dev/)

![SafeSOS home page](docs/screenshots/home.webp)

**The main rule: agents propose, people decide.** No responder is sent, no group of reports is escalated and no public message goes out until an officer approves it.

| Command centre during a practice drill | Approvals |
|---|---|
| ![Command centre](docs/screenshots/command-overview.webp) | ![Approvals](docs/screenshots/command-approvals.webp) |

| Escape plan | Voice SOS |
|---|---|
| <img src="docs/screenshots/citizen-escape-plan-mobile.webp" alt="Walking route to a shelter" width="240"> | <img src="docs/screenshots/citizen-sos-mobile.webp" alt="Send an SOS by voice" width="240"> |

## The problem

In a flood, reports arrive faster than people can read them, several describe the same place, and the network drops when it is needed most. Automation can sort that quickly, but it should not be the one deciding who gets a boat.

## What it does

| For | Main features |
|---|---|
| **Citizens** | SOS that works offline, a voice SOS, walking routes to shelters, local risk, safety guides, official alerts, and a camera and voice helper in English, Hindi and Marathi |
| **Officers** | Live map, approvals, incidents, grouped reports, risk, shelters, signed emergency broadcasts, audit log, practice drill |
| **Responders** | Assignments, directions, status updates, sharing a position |
| **Administrators** | Everything above in one place, and control over who can be an officer or responder |

## Run it

You need Node.js 22 or newer. No database or account is needed: a PostgreSQL + PostGIS database is built in.

```powershell
npm install
```
```powershell
Copy-Item apps/api/.env.example apps/api/.env
```
```powershell
npm run dev
```

Open http://localhost:5190.

| Account | How to sign in |
|---|---|
| Citizen | Click **Citizen** on the sign-in page |
| Administrator | http://localhost:5190/admin. The ID and password are written to `apps/api/.data/admin-login.txt` the first time the API starts. Set `ADMIN_PASSWORD` in `apps/api/.env` to choose your own |
| Officer, responder | `demo.authority@safesos.test` and `demo.responder@safesos.test`. Passwords are in `apps/api/.data/demo-accounts.json` |

The `.data` folder and `.env` are ignored by git. Do not share them.

### Turn on the AI

Put a [Gemini API key](https://aistudio.google.com/apikey) in `GEMINI_API_KEY` in `apps/api/.env` and restart. Without a key everything still works on rules and templates, and the screens say so.

## The seven agents

| Agent | What it does | Uses Gemini? |
|---|---|---|
| Triage and command | Sets a priority, groups related reports, suggests a responder | Yes. Safety rules set a minimum priority that the AI can raise but never lower |
| Vision copilot | Describes what the camera sees and answers spoken questions | Yes. Exits and routes come from stored plans and reviewed sentences, never from the model |
| Advisory | Drafts a warning in three languages | Yes, checked against a reviewed template |
| Escape and evacuation | Ranks walking routes to open shelters by the hazards they cross | No |
| Predictive risk | Scores each area from 0 to 100 and checks which could be cut off | No. A weighted formula, not a trained model |
| Emergency voice | Turns a spoken or typed description into an SOS for the citizen to check and send | Yes. Rules read the same words when there is no key |
| Offline resilience | Records late reports and ignores repeats | No |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how they work together, and [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) for a five-minute demo.

## What is real and what is simulated

| Part | Status |
|---|---|
| NDMA SACHET official alerts, Open-Meteo weather | Real, live |
| Walking routes and maps (OSRM, OpenStreetMap) | Real |
| Hospitals, police and fire stations across India | Real, from OpenStreetMap. A saved copy, not a live feed |
| Rainfall history | Real ERA5 reanalysis, 2016 to 2025. It is a weather model, not a rain gauge |
| Gemini image and text analysis | Real, when a key is set |
| Signed broadcasts and delivery receipts | Real inside the app. A device must have SafeSOS open and be online to receive one |
| Shelters, crews, area outlines and the sample building | Demo data, labelled in the app |
| Practice drill | Simulated, labelled everywhere |
| Bluetooth mesh | Simulation only. A web app cannot relay messages over Bluetooth |
| Push notifications, SMS, cell broadcast | Not built |

## Known limits

- Risk scores cover six areas around Bandra. Reports elsewhere are accepted and shown as "Unmapped area".
- The Vision copilot has not been tested with a real phone camera or microphone. Testing it on a phone needs an https address.
- Gemini's free plan limits how many calls can be made. When it refuses one, agents fall back to rules or reviewed text.
- SafeSOS is a prototype. It is not connected to 112 or to any authority.

## Tests

```powershell
npm run check
```
```powershell
npm run test:e2e
```

`check` runs types, lint, unit and integration tests, and the production build. `test:e2e` drives a real browser through a full rescue, an offline SOS, access control and phone layouts. Both use temporary databases, never your data. The first browser run may need `npx playwright install chromium`.

## Put it online

**Cloudflare:** `npm run build:cloudflare` prepares the website for Pages and the API for a Worker, using the settings in [cloudflare/](cloudflare/). The steps below are for Render.

One [Render](https://render.com) service runs the API, the background jobs and the website. Supabase holds the database and the accounts.

> The database steps have been run on a real Supabase project, and the server has been started against it in production mode. Real accounts, live updates through Supabase and the Render step have **not been tested yet.**

1. Create `apps/api/.env.online` with `DATABASE_URL` (Supabase **Connect**, **Session pooler**), `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GEMINI_API_KEY` and `BROADCAST_SIGNING_KEY`. Git ignores this file. To make the signing key:

   ```powershell
   node -e "console.log(require('crypto').generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({type:'pkcs8',format:'der'}).toString('base64'))"
   ```

   On Windows, this saves the database address with a hidden password and tests it:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\apps\api\set-online-database.ps1
   ```

2. Create the tables, then the demo shelters and crews:

   ```powershell
   npm run online -w @safesos/api -- migrate
   ```
   ```powershell
   npm run online -w @safesos/api -- seed
   ```

3. Push the code to GitHub. In Render choose **New, Blueprint**, pick the repository and enter the same five values. [render.yaml](render.yaml) sets the rest.
4. In Supabase, under **Authentication, URL Configuration**, set the Site URL to the Render address.
5. Create your account on the site, then make it the administrator:

   ```powershell
   npm run online -w @safesos/api -- grant you@example.com ADMIN
   ```

   Use **Admin, People and access** for everyone else.

- Render's free plan sleeps after 15 minutes without visitors and takes about a minute to wake. Open the site shortly before a demo.
- There is no demo sign-in online. Everyone creates an account.
- Set `DATABASE_CA_CERT` to Supabase's certificate to have the database connection fully verified. Without it the connection is encrypted, but the server's identity is not checked.
- The Supabase service-role key is not used anywhere.

## Folders

```
apps/api            Express API, agents, database access
apps/web            React app (installable, works offline)
packages/shared     Types and validation used by both
supabase/migrations Database schema and access rules
tests               Unit, integration and browser tests
```

## Author

**Hetvi Gajera** · [Portfolio](https://hetvi-gajera.vercel.app/) · [LinkedIn](https://www.linkedin.com/in/hetvi-gajera-687953258/) · [GitHub](https://github.com/hetviigajeraa)

Released under the [MIT License](LICENSE).
