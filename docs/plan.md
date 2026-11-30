# Plan

## How the work is broken into sessions
I split the build into 8 vertical milestones, committing and pushing to GitHub after each verified milestone:

1. **Milestone 1 — Starter setup & scaffold:** Moved assignment starter files to repository root, scaffolded Next.js 15 + TypeScript + Tailwind CSS + Drizzle ORM (`pg` + `@electric-sql/pglite`) + `bcryptjs` + `jose` + Vitest.
2. **Milestone 2 — Database schema & seed data:** Implemented relational PostgreSQL schema (`src/db/schema.ts`), idempotent DDL + immutability triggers (`src/db/index.ts`), and realistic demo seed (`src/db/seed.ts`).
3. **Milestone 3 — Auth, RBAC & core domain rules:** Implemented JWT HttpOnly cookie auth, server-side `requireAuth`, decimal parsing, status lifecycle state machine, COI blocking, 5-active-assignment limit with `SELECT ... FOR UPDATE`, and integration tests.
4. **Milestone 4 — Core CRUD & review APIs:** Built applications CRUD, archive/restore, server-side search/filter/sort/pagination, assignment management, draft/completed reviews, COI declaration, and timeline comments + integration tests.
5. **Milestone 5 — Bulk ops, CSV, dashboard & alerts APIs:** Built transactional savepoint bulk assignment with per-pair reports, RFC 4180 CSV export broken out by criterion, dashboard metrics + 8-week chart, and overdue alert dismissal/reappearance + integration tests.
6. **Milestone 6 — Frontend shell, alerts & dashboard:** Built `/login` (with demo credential shortcuts), `AppShell` with live overdue alerts badge, `/alerts`, and `/`.
7. **Milestone 7 — Applications, detail & bulk UI:** Built `/applications` (server-driven search/filter/sort/pagination + create modal), `/applications/[id]` (lifecycle controls, assignments, due dates, 1–5 review scoring, COI declaration, immutable timeline), and `/bulk` (bulk assign report + CSV download).
8. **Milestone 8 — Verification & documentation:** Ran full Vitest suite, `tsc --noEmit`, production `next build`, live HTTP end-to-end verification, and finalized all documentation.

## Build order and rationale
I built **schema -> domain invariants -> API tests -> UI** rather than UI-first. Because the assignment relies heavily on server-enforced constraints (RBAC isolation, 5-assignment limit, COI blocking, irreversible completed reviews, immutable timeline, status state machine, and alert reappearance), proving those invariants with automated PostgreSQL integration tests first prevented rework once the React pages were built.

## Estimates vs. actuals
- Milestone 1 (Scaffold): Estimated ~0.5h — Actual ~0.5h.
- Milestone 2 (Schema & Seed): Estimated ~1.5h — Actual ~1.0h.
- Milestones 3–5 (Domain, APIs & Integration Tests): Estimated ~4.5h — Actual ~3.0h.
- Milestones 6–7 (Frontend UI & Build): Estimated ~4.0h — Actual ~3.0h.
- Milestone 8 (Live E2E Verification & Docs): Estimated ~1.5h — Actual ~1.0h.
- Total: ~8.5 hours.

## What was cut when running short
All 10 required goals were implemented and verified end-to-end. Optional stretch ideas (applicant-facing portal, configurable per-round rubrics, automated email notifications) were intentionally left out to keep the core workflow thorough, clean, and well-tested.
