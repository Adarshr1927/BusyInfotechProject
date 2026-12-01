# Submission

## Links

- **GitHub repository:** https://github.com/Adarshr1927/BusyInfotechProject
- **Live application:** https://busyinfotechproject-main.onrender.com

## Notes for the reviewer

- **Free-tier cold start:** Hosted on Render's free tier, which sleeps after 15 minutes of inactivity. The first request after an idle period can take 30–60 seconds while the container wakes up.
- **Tech stack:** MERN (**MongoDB** + **Express 5** + **React 19 / Vite** + **Node.js**, TypeScript). Express serves both `/api/*` and the compiled React SPA (`dist/client`) from a single Render Web Service, backed by MongoDB via `MONGODB_URI` (auto-seeding realistic demo data on startup if the `users` collection is empty).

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
| Frontend | React 19, Vite, React Router, Tailwind CSS v4, TypeScript | Fast SPA navigation with clean client views while keeping all business logic on the Express server |
| Backend | Node.js, Express 5, Zod, `jsonwebtoken` (HttpOnly cookies), `bcryptjs` | Strictly server-enforced RBAC, transactional/atomic invariants, and single-origin SPA serving |
| Database | MongoDB + Mongoose (`Decimal128`, atomic slot guards, pre-hooks) | Exact `Decimal128` amounts, single-document atomic 5-assignment limit, and append-only timeline hooks |
| Hosting | Render Free Web Service (`render.yaml`) + MongoDB Atlas (`MONGODB_URI`) | Single free-tier Node deployment serving both React UI and Express API |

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

Approximately 11 hours total (including initial prototype, Render deployment debugging, and migrating cleanly to the MERN stack).

## What would you do next, with another 12 hours?

1. Add MongoDB Atlas Search / text indexes for faster full-text search at 100x scale and cursor-based pagination.
2. Add Playwright E2E browser tests running against the live Express + React bundle and MongoDB Atlas.
3. Implement email notifications on reviewer assignment and funding decisions (stretch idea).

## What are you least happy with in this codebase, and why?

1. **Regex search in `GET /api/applications`:** Case-insensitive regex filters work cleanly for hundreds of applications per round, but would need MongoDB Atlas Search or normalized prefix indexes at 100x scale.
2. **Synchronous bulk assignment loop:** Running sequential `assignReviewer` awaits inside one HTTP request works well for typical funding rounds, but would need a background job queue for rounds with thousands of applications.
