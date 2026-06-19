# ATATS — AI-Powered Applicant Tracking System

An end-to-end Applicant Tracking System that automates recruitment, from resume upload and **AI voice screening** to interview scheduling and offer management. Candidates are screened by AI phone calls (via Bolna or Subverse), evaluated automatically, and advanced through hiring stages — with full Google Workspace (Calendar, Meet, Gmail) integration.

![Node](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?logo=supabase&logoColor=white)

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Database Migrations](#database-migrations)
- [Running the App](#running-the-app)
- [API Overview](#api-overview)
- [User Roles](#user-roles)
- [Deployment](#deployment)
- [Documentation](#documentation)

---

## Features

- **Candidate & job management** — Upload candidates (CSV/Excel or manual), manage job openings and profiles.
- **AI voice screening** — Trigger automated phone screening calls through Bolna or Subverse; results are parsed from webhooks.
- **Automated decisioning** — Extracted call fields are aggregated and run through `evaluateHrFinalStatus()` to compute an HR screening status.
- **Hiring pipeline** — Candidates advance through stages: Resume Review → AI Call → Human Call → R1 → R2 → Selected.
- **Retry state machine** — Handles no-answer/busy outcomes with scheduled retries or escalation to a human call.
- **Interview scheduling** — Create interviews backed by Google Calendar events and Google Meet links.
- **Email sync** — Sync candidate correspondence via the Gmail API; capture feedback via inbound email webhooks.
- **Exports** — Generate CSV/Excel exports of pipeline data via background jobs.
- **Role-based access control** — Five roles (admin, recruiter_lead, recruiter, interviewer, ai_specialist).
- **Audit logging & notifications** — Track record changes and surface events to users.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 22, Express.js |
| Database | PostgreSQL (via Supabase) |
| Auth | JWT + Google OAuth 2.0 |
| Queue | BullMQ + Redis |
| AI Calling | Bolna, Subverse |
| Email | Gmail API, SendGrid (inbound) |
| Frontend | React 18, Vite, Tailwind CSS, React Router |
| Deployment | Vercel (frontend + serverless API), Docker (backend) |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                          Frontend (React)                        │
│  Dashboard │ Applications │ Candidates │ Bots │ Job Openings     │
└───────────────────────┬─────────────────────────────────────────┘
                        │ REST API (JWT)
┌───────────────────────▼─────────────────────────────────────────┐
│                       Backend (Express)                          │
│   Routes → Middleware (Auth + Role) → Services → Supabase DB     │
│                                                                  │
│   Calling Orchestrator → State Machine → AI Decision Engine      │
│                          │                                        │
│              BullMQ + Redis (background jobs)                     │
└──────────────────────────┬──────────────────────────────────────┘
                           │ Webhooks
                 ┌─────────┴─────────┐
            ┌────▼────┐         ┌─────▼─────┐
            │  Bolna  │         │  Subverse │
            │ AI Calls│         │  AI Calls │
            └─────────┘         └───────────┘
```

### Call flow (end to end)

1. HR triggers a call → **Calling Orchestrator** validates eligibility (attempt limit, `do_not_call`, no active call), resolves bot config, and calls the vendor API.
2. A `call_log` row is created with outcome `triggered`; the candidate's phone rings.
3. On completion, the **vendor webhook** fires → extracted fields are merged into `aggregated_ai_fields`.
4. `evaluateHrFinalStatus()` computes the HR status, then the **state machine** routes the outcome:
   - `no_answer` / `busy` → schedule a retry or escalate to a human call
   - `answered` + shortlisted → advance to the human-call stage
   - `answered` + rejected → move to rejected
   - `answered` + callback requested → move to callback-requested

---

## Project Structure

```
.
├── src/                      # Express backend
│   ├── app.js                # App entry point & route mounting
│   ├── config/               # Supabase + Redis clients
│   ├── middleware/           # auth, requireRole
│   ├── jobs/                 # BullMQ queue worker
│   ├── routes/               # REST endpoints (+ webhooks/)
│   └── services/             # Calling orchestrator, state machine, AI decision, etc.
├── api/                      # Vercel serverless entry (wraps src/app.js)
├── frontend/                 # React + Vite + Tailwind SPA
│   └── src/{pages,components,contexts,lib}
├── migrations/               # Sequential SQL migrations (Supabase/Postgres)
├── samples/                  # CSV upload templates & examples
├── scripts/                  # One-off maintenance scripts
├── docs/                     # Additional schema docs
├── DOCUMENTATION.md          # Full system documentation
├── Dockerfile                # Backend container image
└── vercel.json               # Frontend + API rewrites
```

---

## Getting Started

### Prerequisites

- **Node.js 22**
- A **Supabase** project (PostgreSQL)
- A **Redis** instance (for BullMQ background jobs — optional in dev; the worker is skipped if unavailable)
- API credentials for **Bolna** and/or **Subverse** (for AI calling)
- A **Google Cloud** OAuth client (for login + Workspace integration)

### 1. Clone and install

```bash
git clone <your-repo-url>
cd ats-master

# Backend deps
npm install

# Frontend deps
npm install --prefix frontend
```

### 2. Configure environment

Create a `.env` file in the project root (see [Environment Variables](#environment-variables)).

### 3. Set up the database

Run the SQL files in [`migrations/`](migrations/) in order against your Supabase/Postgres database (see [Database Migrations](#database-migrations)).

---

## Environment Variables

Create a `.env` file in the project root. `.env` files are gitignored.

| Variable | Required | Description |
|---|---|---|
| `PORT` | No | Backend port (default `3000`) |
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_SERVICE_KEY` | Yes | Supabase service-role key (server-side) |
| `JWT_SECRET` | Yes | Secret used to sign/verify auth tokens |
| `REDIS_URL` | No | Redis connection URL for BullMQ (worker skipped if absent) |
| `BOLNA_API_KEY` | * | Bolna AI calling API key |
| `BOLNA_WEBHOOK_SECRET` | * | Validates incoming Bolna webhooks |
| `SUBVERSE_API_KEY` | * | Subverse AI calling API key |
| `SUBVERSE_API_URL` | * | Subverse API base URL |
| `SUBVERSE_WEBHOOK_SECRET` | * | Validates incoming Subverse webhooks |
| `AI_CALL_RETRY_DELAY_MINUTES` | No | Delay between AI call retries |
| `GOOGLE_CLIENT_ID` | * | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | * | Google OAuth client secret |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | * | Key used to encrypt stored Google tokens |
| `APP_BASE_URL` | * | Backend base URL (OAuth redirect) |
| `PUBLIC_APP_URL` | * | Public frontend URL (OAuth redirect) |
| `FEEDBACK_EMAIL_DOMAIN` | No | Domain for inbound feedback-email parsing |
| `STRAPI_WEBHOOK_SECRET` | No | Validates inbound Strapi webhooks |

> `*` = required only if you use the corresponding feature (AI calling vendor, Google Workspace integration).

The frontend reads its API base URL from a Vite env var — create `frontend/.env` if you need to override it (see [`frontend/src/lib/api.js`](frontend/src/lib/api.js)).

---

## Database Migrations

Migrations live in [`migrations/`](migrations/) as numbered SQL files (`001_initial_schema.sql` → `029_fix_cascade_deletes.sql`). Apply them **in order** using the Supabase SQL editor or `psql`:

```bash
psql "$DATABASE_URL" -f migrations/001_initial_schema.sql
# ...continue sequentially through the highest-numbered file
```

The `/v1/health` endpoint verifies connectivity to all core tables once migrations are applied.

---

## Running the App

### Backend (API)

```bash
npm run dev          # nodemon src/app.js  →  http://localhost:3000
```

Health check: `GET http://localhost:3000/v1/health`

### Frontend (SPA)

```bash
npm run dev --prefix frontend     # Vite dev server
npm run build --prefix frontend   # Production build → frontend/dist
```

---

## API Overview

All authenticated routes are mounted under `/v1` and require a JWT (`Authorization: Bearer <token>`). Webhooks and auth routes are public (secrets validated per route).

| Prefix | Purpose |
|---|---|
| `/v1/health` | Service & DB health check (public) |
| `/v1/auth` | Login, signup, Google OAuth (public) |
| `/v1/candidates` | Candidate CRUD & uploads |
| `/v1/applications` | Applications, calls, feedback, follow-ups, emails, interviews |
| `/v1/calling` | Bulk call triggering |
| `/v1/follow-ups` | Follow-up tracking |
| `/v1/job-openings` | Job vacancy management |
| `/v1/bots` | AI bot configuration |
| `/v1/export` | Data exports (CSV/Excel) |
| `/v1/users` | User management |
| `/v1/settings` | App settings |
| `/v1/support-tickets` | Support tickets |
| `/v1/dashboard` | Dashboard metrics |
| `/v1/integrations/google` | Google Workspace OAuth (public) |
| `/v1/webhooks/{bolna,subverse,email-feedback}` | Vendor & email webhooks (public) |

See [DOCUMENTATION.md](DOCUMENTATION.md) for the full endpoint reference.

---

## User Roles

| Role | Capabilities |
|---|---|
| **admin** | Full access: users, jobs, candidates, bots, settings, exports, all tickets |
| **recruiter_lead** | Manage jobs/candidates/applications/bots; approve users; view all data |
| **recruiter** | Create/edit candidates & applications, trigger calls, schedule interviews |
| **interviewer** | View assigned applications, submit interview feedback |
| **ai_specialist** | Configure bots, manage AI settings, bulk-trigger calls, repair call logs |

New users register via Google OAuth with status `pending`; an admin or recruiter_lead approves them to `active`.

---

## Deployment

### Frontend + Serverless API (Vercel)

[`vercel.json`](vercel.json) builds the Vite frontend and routes `/v1/*` to the serverless function in [`api/index.js`](api/index.js), with SPA fallback for all other paths.

```bash
vercel --prod
```

### Backend (Docker)

```bash
docker build -t atats-api .
docker run -p 3000:3000 --env-file .env atats-api
```

The image runs `node src/app.js` and exposes port `3000`.

---

## Documentation

For a deep dive into the database schema, AI calling system, HR screening logic, bot configuration, background jobs, and Google Workspace integration, see **[DOCUMENTATION.md](DOCUMENTATION.md)**.

---

## License

Proprietary — internal use. Update this section if you intend to open-source the project.
