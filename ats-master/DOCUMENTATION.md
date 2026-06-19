# ATS — Applicant Tracking System Documentation

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Tech Stack](#2-tech-stack)
3. [System Architecture](#3-system-architecture)
4. [User Roles & Permissions](#4-user-roles--permissions)
5. [Database Schema](#5-database-schema)
6. [Backend API Reference](#6-backend-api-reference)
7. [AI Calling System](#7-ai-calling-system)
8. [HR Screening Status Logic](#8-hr-screening-status-logic)
9. [Bot Configuration](#9-bot-configuration)
10. [Background Jobs & Queue](#10-background-jobs--queue)
11. [Notifications](#11-notifications)
12. [Google Workspace Integration](#12-google-workspace-integration)
13. [Frontend Pages](#13-frontend-pages)
14. [Environment Variables](#14-environment-variables)
15. [Deployment](#15-deployment)

---

## 1. Project Overview

The ATS is an AI-powered Applicant Tracking System built for automating recruitment workflows. It manages the full candidate lifecycle — from resume upload and AI phone screening to interview scheduling and offer management.

**Core capabilities:**
- Upload and manage candidates and job openings
- Trigger AI voice calls (via Bolna or Subverse) to screen candidates automatically
- Evaluate call extraction results and compute a final HR screening status
- Advance candidates through hiring stages (Resume Review → AI Call → Human Call → R1 → R2 → Selected)
- Schedule interviews with Google Calendar and Google Meet
- Sync candidate emails via Gmail
- Export data in CSV/Excel format

---

## 2. Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 22 + Express.js |
| Database | PostgreSQL via Supabase |
| Authentication | JWT + Google OAuth 2.0 |
| Message Queue | BullMQ + Redis |
| AI Calling | Bolna, Subverse |
| Email | Gmail API, SendGrid |
| Frontend | React 18 + Vite + Tailwind CSS |
| Deployment | Vercel (frontend), Node server (backend) |

---

## 3. System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                          Frontend (React)                        │
│  Dashboard │ Applications │ Candidates │ Bots │ Job Openings     │
└───────────────────────┬─────────────────────────────────────────┘
                        │ REST API (JWT)
┌───────────────────────▼─────────────────────────────────────────┐
│                       Backend (Express)                          │
│                                                                  │
│  Routes → Middleware (Auth + Role) → Services → Supabase DB     │
│                                                                  │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────────────┐ │
│  │ Calling      │   │ State        │   │ AI Decision          │ │
│  │ Orchestrator │   │ Machine      │   │ (evaluateHrFinalStatus│ │
│  └──────┬───────┘   └──────┬───────┘   └──────────────────────┘ │
│         │                  │                                      │
│  ┌──────▼──────────────────▼────────────────────────────────┐   │
│  │                    BullMQ + Redis                         │   │
│  │  trigger-call │ schedule-ai-call-2 │ generate-export      │   │
│  └──────────────────────────────────────────────────────────┘   │
└──────────────────────────┬──────────────────────────────────────┘
                           │ Webhooks
          ┌────────────────┴─────────────────┐
          │                                  │
    ┌─────▼──────┐                   ┌───────▼──────┐
    │   Bolna    │                   │   Subverse   │
    │ (AI Calls) │                   │  (AI Calls)  │
    └────────────┘                   └──────────────┘
```

### Call Flow (End to End)

```
HR triggers call
      │
      ▼
Calling Orchestrator
  → Validates eligibility (attempt limit, do_not_call, active call check)
  → Resolves bot config
  → Validates mandatory context fields
  → Calls vendor API (Bolna / Subverse)
  → Creates call_log row (outcome: 'triggered')
      │
      ▼  (candidate phone rings)
      │
Vendor Webhook fires on completion
  → Parses extracted fields from call
  → Merges into aggregated_ai_fields on application
  → Runs evaluateHrFinalStatus() → stores _hr_final_status
  → Runs State Machine:
      ├─ no_answer / busy → schedule retry or escalate to human
      ├─ answered + shortlisted → advance to human_call stage
      ├─ answered + rejected → move to rejected stage
      └─ answered + callback_requested → move to callback_requested stage
```

---

## 4. User Roles & Permissions

| Role | What they can do |
|---|---|
| **admin** | Full access: users, jobs, candidates, bots, settings, exports, all tickets |
| **recruiter_lead** | Manage jobs, candidates, applications, bots; approve new users; view all data |
| **recruiter** | Create/edit candidates & applications, trigger calls, schedule interviews, own tickets |
| **interviewer** | View assigned applications, submit interview feedback |
| **ai_specialist** | Configure bots, manage AI settings, trigger bulk calls, repair call logs |

**User lifecycle:**
- New users register via Google OAuth → status = `pending`
- Admin/recruiter_lead approves → status = `active`
- Suspended users cannot log in

---

## 5. Database Schema

### Core Tables

#### `candidates`
Master list of all candidates across all jobs.

| Column | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| full_name | text | Candidate full name |
| email | text | Email address (unique) |
| phone | text | Phone number |
| location | text | Current city/location |
| source | text | Where they came from (linkedin, naukri, referral, etc.) |
| resume_url | text | Link to uploaded resume |
| notice_period | text | Current notice period |
| do_not_call | boolean | Block AI calls for this candidate |

#### `job_openings`
Vacancies that candidates apply to.

| Column | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| profile_code | text | Links to job_profiles (P1, P2, etc.) |
| title | text | Job title |
| department | text | Department name |
| location | text | Office location |
| status | text | open / closed / on_hold |
| context_fields | JSONB | Extra fields required at call time |
| default_bot_config_id | UUID | Default AI bot for this job |

#### `applications`
One row per candidate-job pair.

| Column | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| candidate_id | UUID | FK → candidates |
| job_opening_id | UUID | FK → job_openings |
| current_stage | text | Current pipeline stage (see stages below) |
| screening_result | text | pending / shortlisted / rejected |
| assigned_to | UUID | FK → users (recruiter responsible) |
| aggregated_ai_fields | JSONB | All merged extraction fields from AI calls |
| ai_call_attempts | integer | How many AI calls have been made |
| ai_call_attempt_limit | integer | Max AI calls allowed (default 2) |
| is_archived | boolean | Soft archive flag |

**Pipeline stages:**
```
resume_screening → ai_call → human_call → r1 → r2 → selected
                                       ↘ rejected
                                       ↘ on_hold
                                       ↘ callback_requested
                                       ↘ could_not_reach
```

#### `call_logs`
Every AI or human call attempt.

| Column | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| application_id | UUID | FK → applications |
| call_type | text | ai / human |
| vendor | text | bolna / subverse |
| vendor_call_id | text | Vendor's call/execution ID |
| outcome | text | answered / no_answer / busy / failed / triggered / queued / placed / ringing |
| duration_seconds | integer | Call duration in seconds |
| summary | text | AI-generated call summary |
| parsed_fields | JSONB | All extracted fields for this call |
| raw_payload | JSONB | Raw webhook payload from vendor |
| hr_screening_status | text | Manual HR status on human calls |
| remarks | text | HR notes on human calls |

#### `bot_configurations`
AI bot presets per job opening.

| Column | Type | Description |
|---|---|---|
| id | UUID | Primary key |
| blueprint_id | text | Vendor agent blueprint/template ID |
| agent_name | text | Bot display name |
| job_opening_id | UUID | FK → job_openings (null = global default) |
| is_default | boolean | Default bot if no job-specific bot exists |
| greeting_prefix | text | Opening line for the AI agent |
| no_of_retries | integer | How many times to retry unanswered calls |
| retry_delay_hrs | decimal | Hours between retry attempts |
| start_hour / end_hour | integer | Calling window (24h format) |
| timezone | text | Calling timezone (default Asia/Kolkata) |
| mandatory_context_fields | JSONB | Fields that must be present before a call can be made |
| shortlist_yes_fields | JSONB | Fields to evaluate for rule-based shortlisting |
| shortlist_yes_threshold | integer | Min fields matching = shortlisted |

#### Other Tables

| Table | Purpose |
|---|---|
| `stage_history` | Audit trail of every stage change |
| `interview_feedback` | Interviewer scores and comments per round |
| `interviews` | Scheduled Google Calendar interviews |
| `follow_ups` | Scheduled callback reminders |
| `google_connections` | Encrypted OAuth tokens per user |
| `application_emails` | Synced Gmail messages per application |
| `notification_events` | Log of all sent email/calendar notifications |
| `audit_logs` | Field-level change history for candidates and applications |
| `exports` | Bulk export job records |
| `support_tickets` | Internal support/bug reports |
| `settings` | Key-value config store (API keys, retry delays) |
| `users` | System users with roles |

---

## 6. Backend API Reference

Base path: `/v1`

### Authentication
| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/google/start` | Start Google OAuth flow |
| POST | `/auth/google/callback` | Complete OAuth, receive JWT |

### Candidates
| Method | Endpoint | Description |
|---|---|---|
| GET | `/candidates` | List all candidates (search, paginate) |
| POST | `/candidates` | Create single candidate |
| POST | `/candidates/bulk` | Upload candidates via CSV |
| GET | `/candidates/:id` | Candidate detail + all applications |
| PATCH | `/candidates/:id` | Update candidate fields |
| DELETE | `/candidates/:id` | Delete candidate (recruiter_lead+) |

### Applications
| Method | Endpoint | Description |
|---|---|---|
| GET | `/applications` | List with filters (stage, job, source, AI fields, search) |
| POST | `/applications` | Create application |
| GET | `/applications/:id` | Full detail (call logs, feedback, interviews, history) |
| PATCH | `/applications/:id` | Update stage, recruiter, screening result |
| PATCH | `/applications/:id/stage` | Explicit stage transition |
| PATCH | `/applications/:id/archive` | Archive/unarchive |
| POST | `/applications/:id/trigger-call` | Trigger AI call for one candidate |
| POST | `/applications/bulk-trigger` | Bulk trigger AI calls |

### Job Openings
| Method | Endpoint | Description |
|---|---|---|
| GET | `/job-openings` | List all openings |
| POST | `/job-openings` | Create opening |
| GET | `/job-openings/:id` | Opening detail + bots |
| PATCH | `/job-openings/:id` | Update opening |
| DELETE | `/job-openings/:id` | Delete opening |

### Bots
| Method | Endpoint | Description |
|---|---|---|
| GET | `/bots` | List all bot configurations |
| POST | `/bots` | Create bot config |
| GET | `/bots/:id` | Bot detail |
| PATCH | `/bots/:id` | Update bot (greeting, retry policy, shortlist rules) |
| DELETE | `/bots/:id` | Delete bot |
| GET | `/bots/context-fields` | All available context field definitions |

### Calling
| Method | Endpoint | Description |
|---|---|---|
| POST | `/calling/bulk-trigger` | Batch trigger calls (with filter or explicit IDs) |
| POST | `/calling/human-log/:applicationId` | Log a manual human call |
| PATCH | `/calling/human-log/:logId` | Update human call remarks |
| POST | `/calling/repair-call-log/:logId` | Re-fetch call data from vendor |
| POST | `/calling/bulk-auto-repair` | Batch repair stale call logs |

### Interviews & Feedback
| Method | Endpoint | Description |
|---|---|---|
| POST | `/applications/:id/interviews` | Schedule interview (creates Google Calendar event) |
| PATCH | `/interviews/:id` | Update interview status |
| DELETE | `/interviews/:id` | Cancel interview |
| POST | `/applications/:id/feedback` | Submit interview feedback |

### Users & Settings
| Method | Endpoint | Description |
|---|---|---|
| GET | `/users` | List users |
| POST | `/users` | Create user |
| PATCH | `/users/:id` | Update role, approval status |
| GET | `/settings` | Read system settings |
| PUT | `/settings` | Update settings (API keys, retry config) |

### Dashboard
| Method | Endpoint | Description |
|---|---|---|
| GET | `/dashboard/summary` | 14-day trend metrics |
| GET | `/dashboard/by-job-opening` | Per-job metrics |
| GET | `/dashboard/by-stage` | Stage distribution |

### Webhooks (no auth)
| Method | Endpoint | Description |
|---|---|---|
| POST | `/webhooks/bolna` | Bolna call completion callback |
| POST | `/webhooks/subverse` | Subverse call completion callback |
| POST | `/webhooks/email-feedback` | SendGrid inbound email handler |

---

## 7. AI Calling System

### How a Call is Triggered

1. HR clicks **Trigger AI Call** on a candidate, or runs a **Bulk Trigger**
2. System validates:
   - Candidate is not archived or `do_not_call`
   - `ai_call_attempts` < `ai_call_attempt_limit`
   - No call already in progress for this candidate
   - All mandatory context fields are present
3. Resolves the correct bot config (job-specific → global default)
4. Calls the vendor API (Bolna or Subverse) with candidate data
5. Creates a `call_logs` row with outcome `triggered`
6. Application stage updates to `ai_call`

### How the Webhook Works

When the vendor finishes the call, it sends a POST request to `/webhooks/bolna` or `/webhooks/subverse`:

1. **Match call log** — finds the `call_logs` row by `vendor_call_id`
2. **Parse payload** — extracts outcome, duration, summary, and all agent-extracted fields
3. **Merge fields** — merges new extraction data into `call_logs.parsed_fields` and `applications.aggregated_ai_fields`
4. **Compute HR status** — runs `evaluateHrFinalStatus()` and stores result as `_hr_final_status`
5. **Run state machine** — automatically advances the application stage based on the result

### State Machine Transitions

| Call Outcome | Result |
|---|---|
| `no_answer` / `busy` / `failed` (attempts < limit) | Schedule retry after configured delay |
| `no_answer` / `busy` / `failed` (attempts ≥ limit) | Move to `human_call` stage, notify recruiter |
| `answered` + shortlisted | Move to `human_call` (screening passed) |
| `answered` + rejected | Move to `rejected` |
| `answered` + callback_requested | Move to `callback_requested` |
| `answered` + inconclusive | Stay on current stage, leave for HR review |

### Extracted Field Normalization

All extracted field keys are normalized before storage:
- CamelCase split: `SalaryFit` → `salary_fit`
- Lowercase + non-alphanumeric replaced with `_`
- Example: `ques_7_Commitment_Level` → `ques_7_commitment_level`

Boolean values are normalized:
- `true`, `yes`, `y`, `1` → `true`
- `false`, `no`, `n`, `0` → `false`

---

## 8. HR Screening Status Logic

After every completed AI call, the system computes a single **HR Final Screening Status** stored in `aggregated_ai_fields._hr_final_status` and displayed prominently on the Candidate Detail page.

### Priority Order

Statuses are evaluated in strict priority. The first matching condition wins.

| Priority | Status | Condition |
|---|---|---|
| 1 | **No Response** | Outcome is `no_answer` / `busy` / `failed` OR call duration = 0 seconds |
| 2 | **Low Engagement** | Call duration < 15 seconds |
| 3 | **Confirmation Pending** | `Is_Confirmation_Pending` = yes |
| 4 | **Shortlisted** | ALL `ques_*` fields + `Salary_Fit` + `Location_Fit` + `Role_Fit` = true |
| 5 | **Not Shortlisted** | ANY of the above required fields = false |
| 6 | **Incomplete Call** | `Is_Completed` = false |
| 7 | **Callback Requested** | `Callback_Requested` = yes AND `call_preferred_date` has a valid date |

### Field Matching Rules

**Screening question fields** — any extraction key that starts with `ques` (case-insensitive):
- Examples: `ques_7_commitment_level`, `ques_1_work_authorization`, `Ques_5_Availability`

**Fit fields** — always evaluated by name (case-insensitive):
- `Salary_Fit`, `Location_Fit`, `Role_Fit`

**Control fields:**
- `Is_Completed` — was the call completed fully?
- `Is_Confirmation_Pending` — is the candidate's answer pending confirmation?
- `Callback_Requested` — did the candidate ask to be called back?
- `call_preferred_date` — when does the candidate want to be called back?

### Examples

```
Scenario 1: Call answered, all ques_* = yes, all fit fields = yes
→ Shortlisted ✓

Scenario 2: Call answered, Is_Confirmation_Pending = yes, all fields = yes
→ Confirmation Pending (priority 3 beats Shortlisted at priority 4)

Scenario 3: Call answered, Salary_Fit = no
→ Not Shortlisted (failed: Salary_Fit)

Scenario 4: Call answered, duration = 8 seconds
→ Low Engagement

Scenario 5: Outcome = no_answer
→ No Response

Scenario 6: Call answered, Is_Completed = false
→ Incomplete Call
```

### Where It Is Shown

On the **Candidate Detail** page → left sidebar:

```
┌─────────────────────────────────┐
│  AI SCREENING RESULT            │
│  ✓ Shortlisted                  │  ← green card
└─────────────────────────────────┘

┌─────────────────────────────────┐
│  AI SCREENING RESULT            │
│  ✗ Not Shortlisted              │  ← red card
│  Failed: salary fit, role fit   │
└─────────────────────────────────┘

┌─────────────────────────────────┐
│  AI SCREENING RESULT            │
│  📞 Callback Requested          │  ← cyan card
│  Preferred time: May 25 10:00AM │
└─────────────────────────────────┘
```

Also shown as a small badge next to the stage pill at the top of the sidebar.

---

## 9. Bot Configuration

Each AI calling bot is configured in `bot_configurations`. A job opening can have its own dedicated bot, or fall back to the global default bot.

### Key Settings

**Calling window:**
- `start_hour` / `end_hour` — Only place calls between these hours (24h format)
- `timezone` — Timezone for the calling window (default: Asia/Kolkata)

**Retry policy:**
- `no_of_retries` — Number of automatic retries if call is unanswered
- `retry_delay_hrs` — Hours to wait between retries

**Mandatory context fields:**
Fields that must be filled on the application before a call can be placed. Defined as:
```json
[
  {
    "key": "candidate_location",
    "label": "Candidate Location",
    "source": "candidate",
    "required": true
  }
]
```
`source` can be `candidate`, `job`, or `upload` (from CSV).

**Shortlist rules (configurable per bot):**
```json
{
  "shortlist_yes_fields": ["ques_interest", "salary_fit", "location_fit"],
  "shortlist_yes_threshold": 3
}
```
If `threshold` out of the listed fields are `true`, the candidate is shortlisted. This is the older configurable rule system. The newer fixed HR screening status (section 8) always runs in addition.

---

## 10. Background Jobs & Queue

The system uses **BullMQ** backed by **Redis** for async operations.

| Job | When it runs | What it does |
|---|---|---|
| `trigger-call` | On demand | Places a single AI call via vendor API |
| `schedule-ai-call-2` | After first unanswered call | Schedules the retry attempt |
| `escalate-to-human` | After all retries exhausted | Notifies recruiter to follow up manually |
| `generate-export` | On export request | Generates CSV/Excel file and uploads for download |
| `daily-followup-reminder` | Daily | Sends email digest of due follow-ups to recruiters |
| `sync-google-emails` | On interview schedule / manual trigger | Fetches new Gmail messages for an application |
| `sync-google-email-sweep` | Every 5 minutes | Batch Gmail sync for all active Google connections |

---

## 11. Notifications

The system sends automated notifications at key hiring milestones.

| Trigger | Recipients | Channel |
|---|---|---|
| Interview scheduled | Candidate + Interviewer | Email + Google Calendar invite with Meet link |
| Candidate selected | Candidate | Email |
| Candidate rejected | Candidate | Email |
| Candidate on hold | Candidate | Email |
| AI call escalation | Assigned recruiter | Email |
| Daily follow-up reminder | All recruiters | Email digest |

All notifications are logged in the `notification_events` table with status (`sent`, `failed`, `skipped`).

---

## 12. Google Workspace Integration

### Setup

Each recruiter connects their Google account via OAuth:
1. Go to **Settings → Google Integration → Connect**
2. Authorize Gmail and Calendar scopes
3. Tokens are stored encrypted in `google_connections`

### Gmail Sync

- Emails to/from the candidate are automatically linked to their application
- Sync runs every 5 minutes via background job
- Manual sync available on the candidate detail page

### Google Calendar

- Interview scheduling creates a Google Calendar event automatically
- Includes a Google Meet link
- Invites are sent to the candidate, interviewer, and recruiter
- Cancelling an interview deletes the calendar event

---

## 13. Frontend Pages

| Page | URL | Purpose |
|---|---|---|
| **Dashboard** | `/dashboard` | 14-day metrics, call trends, stage distribution |
| **Applications** | `/applications` | Full candidate pipeline list with filters and bulk actions |
| **Candidates** | `/candidates` | Master candidate list; search, create, upload CSV |
| **Candidate Detail** | `/candidates/:id` | Full candidate profile with all applications |
| **Application Detail** | `/applications/:id` | Call logs, timeline, interviews, emails, feedback, AI fields, HR status card |
| **Job Openings** | `/job-openings` | Manage vacancies; assign bots |
| **Bots** | `/bots` | Configure AI calling bots; set shortlist rules and context fields |
| **Follow Ups** | `/follow-ups` | Calendar of scheduled callbacks |
| **Exports** | `/exports` | Download bulk data |
| **Users** | `/users` | User management (admin only) |
| **Settings** | `/settings` | API keys, retry config, Google integration |
| **Support** | `/support` | Internal bug/support tickets |

### Application Detail — Left Sidebar Layout

```
┌───────────────────────────┐
│ [Avatar] Candidate Name   │
│          Job Title        │
│ [Stage Pill] [HR Badge]   │
│ Email / Phone / Source    │
│ Recruiter                 │
│ [Trigger AI Call]         │
│ [Advance Stage]           │
│ [Log Human Call]          │
├───────────────────────────┤
│ Last Recording (if any)   │
├───────────────────────────┤
│ AI SCREENING RESULT       │  ← HR final status card
│ ✓ Shortlisted             │
├───────────────────────────┤
│ AI GATHERED FIELDS        │  ← all extraction fields
│ salary fit      Yes       │     true/false shown as
│ role fit        Yes       │     green/red pills
│ ques 7 commit.  Yes       │
└───────────────────────────┘
```

### Application Detail — Right Panel Tabs

| Tab | Contents |
|---|---|
| **Timeline** | Stage change history with timestamps |
| **Call Logs** | Every AI and human call: outcome, duration, summary, transcript, vendor retry attempts |
| **Interviews** | Scheduled interviews with Google Meet links |
| **Emails** | Synced Gmail thread with candidate |
| **Activity** | Full audit log of all changes |
| **Feedback** | Interviewer scores and comments |
| **Follow Ups** | Scheduled callbacks and reminders |

---

## 14. Environment Variables

### Backend (`/`)

| Variable | Description |
|---|---|
| `JWT_SECRET` | Secret for signing JWT tokens |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_KEY` | Supabase service role key |
| `REDIS_URL` | Redis connection URL for BullMQ |
| `BOLNA_API_KEY` | Bolna vendor API key |
| `BOLNA_API_URL` | Bolna API base URL |
| `BOLNA_WEBHOOK_SECRET` | Optional secret to validate Bolna webhooks |
| `SUBVERSE_API_KEY` | Subverse vendor API key |
| `SUBVERSE_API_URL` | Subverse API base URL |
| `SUBVERSE_WEBHOOK_SECRET` | Optional secret to validate Subverse webhooks |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `GOOGLE_REDIRECT_URI` | OAuth callback URL |
| `AI_CALL_RETRY_DELAY_MINUTES` | Default delay between AI call retries (default: 30) |

### Frontend (`/frontend`)

| Variable | Description |
|---|---|
| `VITE_API_URL` | Backend API base URL |

---

## 15. Deployment

The project is split into two deployable units:

### Frontend — Vercel

- Build command: `npm run build` (inside `/frontend`)
- Output directory: `frontend/dist`
- The `vercel-build` script is configured in `frontend/package.json`

### Backend — Node Server

- Entry point: `src/app.js`
- Start command: `node src/app.js`
- Dev command: `nodemon src/app.js`
- Requires Node.js 22+
- Requires Redis instance for BullMQ

### Database

- Hosted on Supabase (PostgreSQL)
- Run all migration files in `migrations/` in order (001 → latest) on a fresh database

---

## Key File Reference

```
ats/
├── src/
│   ├── app.js                          # Express app + route mounting
│   ├── middleware/
│   │   ├── auth.js                     # JWT validation
│   │   └── requireRole.js              # Role-based access control
│   ├── routes/
│   │   ├── applications.js             # Application CRUD + stage management
│   │   ├── calling.js                  # Call triggering + human call logging
│   │   ├── bots.js                     # Bot configuration management
│   │   ├── jobOpenings.js              # Job opening CRUD
│   │   ├── candidates.js               # Candidate CRUD + CSV upload
│   │   └── webhooks/
│   │       ├── bolna.js                # Bolna webhook handler
│   │       └── subverse.js             # Subverse webhook handler
│   ├── services/
│   │   ├── aiDecision.js               # HR screening status logic (evaluateHrFinalStatus)
│   │   ├── callingOrchestrator.js      # Call eligibility + vendor API dispatch
│   │   ├── callingStateMachine.js      # Automatic stage transitions post-call
│   │   ├── vendorParsers.js            # Parse Bolna/Subverse webhook payloads
│   │   ├── callAttemptHistory.js       # Merge multi-attempt call data
│   │   ├── notificationService.js      # Email and calendar notifications
│   │   └── googleWorkspace.js          # Gmail + Calendar API integration
│   └── jobs/
│       └── queue.js                    # BullMQ worker definitions
├── frontend/
│   └── src/
│       ├── pages/
│       │   ├── Applications.jsx        # Candidate pipeline list
│       │   ├── CandidateDetail.jsx     # Full candidate + HR status card
│       │   ├── Dashboard.jsx           # Metrics and trends
│       │   ├── Bots.jsx                # Bot configuration UI
│       │   └── JobOpenings.jsx         # Job management UI
│       └── lib/
│           ├── hrScreeningStatus.js    # HR status evaluation + display metadata
│           ├── stageDisplay.js         # Stage pill display logic
│           └── callOutcome.js          # Call outcome formatting
└── migrations/                         # Ordered SQL migration files
```
