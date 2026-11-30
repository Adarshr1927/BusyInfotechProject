# Submission

## Links

- **GitHub repository:** https://github.com/Adarshr1927/BusyInfotechProject
- **Live application:** Not yet deployed to a public host (no external Vercel/Render/Supabase credentials were provisioned in this local environment). Includes `render.yaml` and zero-config database bootstrap + auto-seeding so deploying to Render or Vercel + Neon/Supabase Postgres requires only setting `DATABASE_URL` and `JWT_SECRET`.

## Notes for the reviewer

- **Zero-config local startup:** If `DATABASE_URL` is omitted locally, the app automatically initializes an embedded PostgreSQL database via `@electric-sql/pglite` in `.pglite/` and seeds realistic demo data on first request (`npm install && npm run dev` or `npm run build && npm run start`).
- **Deploying to free tiers:** Connect the repository on Render (using `render.yaml`) or Vercel, provision a free PostgreSQL database (Supabase or Neon), set `DATABASE_URL` and `JWT_SECRET`, and the app will automatically create tables, triggers, and seed demo records on its first request.
- **Note on hosting:** No free-tier host account was logged in from this machine, so no live URL is claimed here. All 10 goals were verified locally via Vitest PostgreSQL integration tests, TypeScript checks, Next.js production build, and live `next start` HTTP smoke checks.

## Demo credentials

| Role | Email | Password | Notes |
|------|-------|----------|-------|
| Program Officer | `officer@foundation.org` | `GrantOfficer2026!` | Maya Lin (full access, alerts, bulk ops) |
| Program Officer | `daniel@foundation.org` | `GrantOfficer2026!` | Daniel Okafor |
| Reviewer | `reviewer@foundation.org` | `GrantReviewer2026!` | Dr. Priya Nair (3/5 active, 1 overdue, 1 draft, 1 completed) |
| Reviewer | `samuel@foundation.org` | `GrantReviewer2026!` | Samuel Vance (declared COI on Harborfront Literacy Alliance) |
| Reviewer | `elena@foundation.org` | `GrantReviewer2026!` | Elena Rostova (overdue assignment) |
| Reviewer | `marcus@foundation.org` | `GrantReviewer2026!` | Marcus Chen (at 5/5 active assignment limit) |

## Stack

| Layer | What you used | Why |
|-------|---------------|-----|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4 | Single full-stack codebase with Server Component auth checks and fast UI iteration |
| Backend | Next.js Route Handlers (`src/app/api/**`), Zod, `jose` (JWT cookies), `bcryptjs` | Strictly server-enforced RBAC, transactional invariants, and zero-CORS session auth |
| Database | PostgreSQL via Drizzle ORM (`pg` in production, `@electric-sql/pglite` locally) | Real `NUMERIC(12,2)` decimals, `CHECK` constraints, `FOR UPDATE` locking, and append-only triggers |
| Hosting | Ready for Render (`render.yaml`) + Supabase / Neon free Postgres | Free-tier friendly single Node service with automatic schema & seed bootstrap |

## Goal checklist

| # | Goal | Status | Notes |
|---|------|--------|-------|
| 1 | Accounts & role-based access | Done | Email/password login (`bcryptjs`), HttpOnly JWT cookies (`jose`), server-enforced `PROGRAM_OFFICER` vs `REVIEWER` guards (`401`/`403`) |
| 2 | Grant applications CRUD & archive | Done | Exact `NUMERIC(12,2)` amounts, edit modal, archive/restore preserving review history |
| 3 | Review scores (1–5, draft/lock, COI) | Done | Impact, Feasibility, Budget Justification + comments; draft/complete with DB trigger locking completed reviews; COI declaration |
| 4 | Status lifecycle | Done | Enforced `SUBMITTED -> ASSIGNED -> UNDER_REVIEW -> DECIDED`; requires >= 3 completed reviews for `DECIDED`; rejects illegal moves |
| 5 | Reviewer assignment & 5-slot cap | Done | Row-locked (`FOR UPDATE`) 5-active-assignment limit, COI rejection, due date editing, incomplete removal, reviewer list |
| 6 | Server-side search, filter, sort, pagination | Done | SQL `ILIKE`, round/status/owner/overdue/archived filters, `ORDER BY`, `LIMIT`/`OFFSET`, total match count |
| 7 | Bulk round assignment & CSV export | Done | Savepoint-isolated bulk assign returning per-pair Succeeded/Refused report + RFC 4180 CSV export broken out by criterion |
| 8 | Dashboard | Done | Open apps, overdue reviews, ready for decision, exact monthly amount requested, status/round breakdowns, 8-week decided chart |
| 9 | Immutable timeline history | Done | Append-only `timeline_events` with PostgreSQL `BEFORE UPDATE OR DELETE` trigger and PO/Reviewer comment posting |
| 10 | Overdue review alerts | Done | PO nav badge + alerts page with dismiss; tracks `dismissed_for_due_date` so alert returns if due date changes and passes again |

## How much time did you actually spend?

Approximately 8.5 hours across 8 incremental milestones (schema & triggers, domain logic & integration tests, UI pages, live smoke checks, and documentation).

## What would you do next, with another 12 hours?

1. Deploy the production build to Render + Neon/Supabase and run Playwright E2E browser tests against the live URL.
2. Add `pg_trgm` GIN indexes and cursor pagination for larger multi-year archives, plus proper Drizzle SQL migration files (`drizzle-kit`) for schema evolution.
3. Implement email notifications on assignment/decision and reviewer calibration analytics (stretch ideas).

## What are you least happy with in this codebase, and why?

1. **DDL bootstrap inside `ensureSchema()`:** Running `CREATE TABLE IF NOT EXISTS` at runtime makes zero-config setup and testing effortless, but for long-lived production databases I would replace it with versioned `drizzle-kit` migrations run in CI/CD.
2. **Synchronous bulk assignment loop:** Executing per-pair savepoints inside one HTTP request works well for typical rounds (hundreds of applications), but at 10x–100x scale it should move to a background job queue with progress polling.
