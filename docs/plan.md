# Plan

## How the work is broken into sessions
I split the build into vertical milestones, committing and pushing to GitHub after each verified milestone:

1. **Session 1 — Scaffold & tooling:** Move starter files to repository root, initialize Next.js (App Router, TypeScript, Tailwind CSS), Drizzle ORM (`pg` + `@electric-sql/pglite`), `bcryptjs`, `jose`, and Vitest.
2. **Session 2 — Database schema & seed data:** Define relational PostgreSQL schema, database-level constraints (`CHECK`, `UNIQUE`, foreign keys, append-only `BEFORE UPDATE OR DELETE` trigger on `timeline_events`), and deterministic demo seed data.
3. **Session 3 — Auth, RBAC & core domain rules:** Implement JWT session cookies, server-side role guards (`PROGRAM_OFFICER` vs `REVIEWER`), status lifecycle state machine, conflict-of-interest enforcement, and the 5-active-assignment cap.
4. **Session 4 — Core APIs:** Applications CRUD + archive/restore + server-side search/filter/sort/pagination, reviewer assignments & due-date management, draft/finalized reviews, and conflicts of interest.
5. **Session 5 — Bulk operations, analytics & alerts:** Bulk round assignment with per-assignment refusal reporting, RFC 4180 CSV export broken out by criterion, dashboard metrics + 8-week chart, and overdue alert dismissal + reappearance logic.
6. **Session 6 — Frontend shell, alerts & dashboard:** Login screen, role-aware navigation with overdue alerts badge, alerts drawer/page, and dashboard view.
7. **Session 7 — Applications, detail & bulk UI:** Applications directory with server-driven query state, application detail page (metadata, lifecycle controls, assignments, review scoring, COI declaration, immutable timeline), and bulk operations page.
8. **Session 8 — Verification & documentation:** End-to-end live verification against all 10 goals, complete documentation under `docs/` and `SUBMISSION.md`, and final build/test run.

## Build order and rationale
I built **database schema + domain rules + API tests first** before building the React UI. Because the brief enforces strict server-side invariants (role isolation, 5-assignment limit, conflict blocking, irreversible review completion, immutable timeline, status state machine, and alert reappearance), proving those invariants with integration tests early avoids discovering broken assumptions late in UI development.

## Estimates vs. actuals
*(Updated as milestones complete)*
- Milestone 1 (Scaffold): Estimated ~0.5h — in progress.
- Milestone 2 (Schema & Seed): Estimated ~1.5h — pending.
- Milestone 3–5 (Domain & APIs + Tests): Estimated ~4.5h — pending.
- Milestone 6–7 (UI): Estimated ~4.0h — pending.
- Milestone 8 (E2E Verification, Deploy & Docs): Estimated ~1.5h — pending.

## What was cut when running short
*(To be updated at completion — currently targeting all 10 core goals cleanly before considering any stretch goals.)*
