# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Web["Web app (React, works offline)"]
    C[Citizen] ; O[Command centre] ; R[Responder] ; A[Admin]
  end
  Web -->|HTTPS| API[Express API]
  API -->|live events| Web
  API --> DB[(PostgreSQL + PostGIS)]
  API --> AG[Seven agents]
  AG --> DB
  AG -->|text and images only| G[Gemini]
  AG --> OSRM[OSRM routes]
  J[Background jobs] --> S[NDMA SACHET] & W[Open-Meteo]
  J --> DB
```

The browser never talks to Gemini or holds a secret key. Every request goes through the API, which checks the person's role in the database each time.

## From an SOS to a rescue

```mermaid
sequenceDiagram
  participant C as Citizen
  participant API
  participant T as Triage agent
  participant O as Officer
  participant R as Responder
  C->>API: SOS (saved on the phone first)
  API-->>C: Received
  API->>T: Assess
  T->>T: Safety rules, then Gemini, then nearby reports
  T->>O: Priority and suggested responder
  Note over O: Nothing is sent until a person approves
  O->>API: Approve, with a note
  API->>R: New assignment
  API-->>C: Who is coming
  R->>API: On the way, on site, resolved
  API-->>C: Each step, live
```

With no connection, the SOS waits on the phone and is sent when it returns. Each report carries its own key, so sending it twice creates one incident.

## How agents are kept under control

Every agent runs through one function, `apps/api/src/agents/runtime.ts`:

1. The input is validated.
2. The agent may only use the tools on its own list. Anything else is refused.
3. It has a time limit and a retry limit.
4. The output is validated before anything uses it.
5. The run and each step are stored, and officers can read them under **Agents**.

If the server stops in the middle, the next start closes unfinished runs and assesses any report that was missed.

### When Gemini is slow, wrong or unavailable

| Agent | What happens |
|---|---|
| Triage | Rules in three languages set a minimum priority first. Gemini may raise it, never lower it. It uses the fast model with a 12-second limit, because reports are assessed one at a time |
| Emergency voice | Rules read the category, number of people and urgency from the words |
| Vision | Shows reviewed safety steps and says the AI did not answer |
| Advisory | Uses the reviewed template. AI text that adds numbers or links, or uses the wrong script, is rejected |

Text and images from the public are treated as data. The model has no tools and no database access, so a message such as "ignore your rules" cannot make it act.

## Who can do what

| | Citizen | Responder | Officer | Administrator |
|---|---|---|---|---|
| Send an SOS, see their own reports | Yes | Yes | Yes | Yes |
| Update an assigned incident | | Yes | Yes | Yes |
| See incidents, approve, broadcast | | | In their area | Everywhere |
| Give officer or responder access | | | | Yes |

- The API checks roles on every request. Hiding a button is never the protection.
- PostgreSQL row level security applies the same limits to reads, in case the API has a mistake.
- Administrator access is granted only from the command line, never in the app.
- The audit log cannot be edited or deleted, even by the API.

## Emergency broadcasts

An officer writes an alert and confirms it. The server signs it (ECDSA P-256), and each device checks that signature before showing it. An alert counts as delivered only when a device sends back a receipt. Devices keep alerts for offline reading.

## Data

- **Migrations:** `supabase/migrations`, applied in order. The same files run on the built-in database and on Supabase.
- **Live updates:** the API's event stream locally, or Supabase Realtime with Supabase.
- **Jobs:** weather every 15 minutes, SACHET every 10, risk every 30.
