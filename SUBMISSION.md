# Submission

## Links

- **GitHub repository:** https://github.com/Adarshr1927/BusyInfotechProject
- **Live application:** https://busyinfotechproject-main.onrender.com

## Notes for the reviewer

- **Cold start on free tier:** The app runs on Render's free plan, which spins down after 15 minutes of inactivity. If it's asleep, the first page load can take 30–60 seconds to wake up.
- **How it's packaged:** Express serves both the `/api/*` endpoints and the compiled React/Vite frontend (`dist/client`) from one Render web service, connected to a free MongoDB Atlas M0 cluster via `MONGODB_URI`. On startup, if the `users` collection is empty, `server/seed.ts` seeds the demo accounts, rounds, applications, reviews, conflicts, and timeline events automatically.

## Demo credentials

| Role | Email | Password | Notes |
|------|-------|----------|-------|
| Program Officer | `officer@foundation.org` | `GrantOfficer2026!` | Maya Lin (full access, alerts, bulk assign, CSV export) |
| Program Officer | `daniel@foundation.org` | `GrantOfficer2026!` | Daniel Okafor |
| Reviewer | `reviewer@foundation.org` | `GrantReviewer2026!` | Dr. Priya Nair (3/5 active, 1 overdue, 1 draft, 1 completed) |
| Reviewer | `samuel@foundation.org` | `GrantReviewer2026!` | Samuel Vance (declared conflict on Harborfront Literacy Alliance) |
| Reviewer | `elena@foundation.org` | `GrantReviewer2026!` | Elena Rostova (overdue assignment) |
| Reviewer | `marcus@foundation.org` | `GrantReviewer2026!` | Marcus Chen (at the 5/5 active assignment cap) |

## Stack

| Layer | What you used | Why |
|-------|---------------|-----|
| Frontend | React 19, Vite, React Router, Tailwind CSS v4, TypeScript | Fast client-side UI that keeps all auth and business rules on the Express server |
| Backend | Node.js, Express 5, Zod, `jsonwebtoken` (HttpOnly cookies), `bcryptjs` | Clean REST endpoints, strict server-side role checks, and single-origin SPA serving |
| Database | MongoDB + Mongoose (`Decimal128`, atomic slot updates, pre-hooks) | Exact decimal grant amounts, atomic 5-assignment limit, and append-only timeline enforcement |
| Hosting | Render Free Web Service (`render.yaml`) + MongoDB Atlas (`MONGODB_URI`) | Free-tier hosting with zero CORS setup since React and Express share one origin |

## Goal checklist

| # | Goal | Status | Notes |
|---|------|--------|-------|
| 1 | Accounts & role-based access | Done | Email/password login (`bcryptjs`), HttpOnly JWT cookies (`jsonwebtoken`), server-enforced `PROGRAM_OFFICER` vs `REVIEWER` guards (`401`/`403`) |
| 2 | Grant applications CRUD & archive | Done | Exact `Decimal128` amounts, edit modal, archive/restore preserving review history |
| 3 | Review scores (1–5, draft/lock, COI) | Done | Impact, Feasibility, Budget Justification + comments; draft/complete with Mongoose hooks locking completed reviews; COI declaration |
| 4 | Status lifecycle | Done | Enforced `SUBMITTED -> ASSIGNED -> UNDER_REVIEW -> DECIDED`; requires >= 3 completed reviews for `DECIDED`; rejects illegal moves |
| 5 | Reviewer assignment & 5-slot cap | Done | Atomic `findOneAndUpdate` 5-active-assignment limit, COI rejection, due date editing, incomplete removal, reviewer list |
| 6 | Server-side search, filter, sort, pagination | Done | MongoDB aggregation pipeline with regex search, round/status/owner/overdue/archived filters, sorting, `$facet` pagination & total count |
| 7 | Bulk round assignment & CSV export | Done | Bulk round assignment returning per-pair Succeeded/Refused report + RFC 4180 CSV export broken out by criterion |
| 8 | Dashboard | Done | Open apps, overdue reviews, ready for decision, exact `BigInt`-cent monthly amount requested, status/round breakdowns, 8-week decided chart |
| 9 | Immutable timeline history | Done | Append-only `TimelineEvent` with Mongoose update/delete/resave pre-hooks and PO/Reviewer comment posting |
| 10 | Overdue review alerts | Done | PO nav badge + alerts view with dismiss; tracks `dismissedForDueDate` so alert returns if due date changes and passes again |

## How much time did you actually spend?

Around 11 hours total — roughly 6.5 hours on the initial prototype and Render deployment debugging, and 4.5 hours rebuilding cleanly in MERN and verifying it live on Render + MongoDB Atlas.

## What would you do next, with another 12 hours?

I'd swap the regex search in `GET /api/applications` for a proper Atlas Search or text index so searching doesn't degrade as rounds pile up, add Playwright end-to-end tests driving the real browser UI against a test database, and wire up email notifications for new assignments and funding decisions.

## What are you least happy with in this codebase, and why?

Two things. First, `GET /api/applications` runs `$lookup` joins and case-insensitive regex matching on every page request, which works fine at a few hundred applications but would get slow at 100x volume unless summary counts (`completedReviewsCount`, `assignedCount`) are cached on the application document. Second, bulk assignment runs its per-pair loop synchronously inside one HTTP request — good enough for a standard funding round, but for thousands of applications it should be moved to a background queue so requests never time out.
