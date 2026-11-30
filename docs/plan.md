# Plan

## How the work is broken into sessions
I built the project incrementally across verified commits pushed to GitHub after each milestone:

1. **Initial scaffold & core design:** Unpacked assignment templates, initially prototyped in Next.js + Drizzle/PostgreSQL (`@electric-sql/pglite`), and verified all 10 domain rules with integration tests.
2. **Deployment pivot to MERN:** When Render Free Tier (512 MB RAM) crashed on embedded PGlite WASM (`502` on login) and to align the codebase with my primary stack (**MERN: MongoDB, Express, React, Node.js**), migrated cleanly in 5 incremental commits:
   - **MERN Step 1 — Mongoose Models & Seed:** Replaced backend configuration with Express/Mongoose schemas (`User`, `FundingRound`, `Application`, `Assignment`, `Review`, `ConflictOfInterest`, `TimelineEvent`) and `server/seed.ts`.
   - **MERN Step 2 — Express Auth, RBAC & REST APIs:** Built JWT HttpOnly cookie auth, `requireAuth` RBAC middleware, atomic 5-assignment cap, COI blocking, status state machine, MongoDB aggregation search/filter/sort/pagination, bulk assign, CSV export, dashboard metrics, and overdue alerts.
   - **MERN Step 3 — MongoDB Integration Tests:** Verified all 10 goals via real HTTP calls against Express + local MongoDB (`tests/mern-api.test.ts`).
   - **MERN Step 4 — React + Vite Frontend:** Built React Router pages (`LoginPage`, `DashboardPage`, `ApplicationsPage`, `ApplicationDetailPage`, `BulkPage`, `AlertsPage`) bundled into `dist/client` and served by Express in production.
   - **MERN Step 5 — Live Smoke Verification & Docs:** Verified the built Express + React bundle end-to-end and updated `docs/*` and `SUBMISSION.md`.

## Build order and rationale
In both phases I built **models & invariants -> Express APIs -> automated MongoDB integration tests -> React UI**. Proving RBAC isolation, Mongoose immutability hooks, atomic 5-slot enforcement, and alert reappearance in tests first prevented UI rework.

## Estimates vs. actuals
- Initial Next.js + PostgreSQL prototype & tests: ~6.5 hours.
- Render deployment debugging & full MERN migration + tests + React UI: ~4.5 hours.
- Total: ~11 hours (within the 12-hour budget).

## What was cut when running short
All 10 core goals are complete and tested. Optional stretch features (applicant-facing portal, email notifications, custom per-round rubrics) were deliberately left out to prioritize reliability and clean MERN architecture.
