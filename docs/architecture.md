# Architecture

## Moving pieces and how they communicate
- **Browser Client (Next.js App Router + React 19):** Renders the dashboard, server-paginated applications directory, application detail/scoring/timeline workspace, bulk operations console, and overdue alert drawer. Communicates exclusively with same-origin JSON/CSV REST endpoints under `/api/**` using an `HttpOnly` session cookie.
- **Next.js Server & API Route Handlers (`src/app/api/**`):** Enforce authentication and role-based access control (`requireAuth` in `src/lib/http.ts`), validate payloads with Zod, execute business rules in `src/lib/domain.ts`, and issue parameterized SQL queries via Drizzle ORM.
- **PostgreSQL Database (`src/db/`):** Stores users, funding rounds, applications, reviewer assignments, reviews, declared conflicts of interest, and append-only timeline events. Uses `node-postgres` (`pg`) when `DATABASE_URL` is configured and embedded WebAssembly PostgreSQL (`@electric-sql/pglite`) for zero-config local development and Vitest integration tests.

## Where each piece runs
- **Frontend UI & API Route Handlers:** Run inside a single Next.js deployment (Node.js runtime on Render or Vercel).
- **Database:** Managed PostgreSQL (e.g., Supabase or Neon) in production via `DATABASE_URL`; local `.pglite/` directory (or `memory://` in tests) when `DATABASE_URL` is unset.

## Representative request path end to end: Bulk assigning reviewers to a funding round
1. **Client:** A Program Officer selects a funding round, checks a set of reviewers, chooses a due date on `/bulk`, and submits `POST /api/rounds/:id/bulk-assign`.
2. **Auth & RBAC guard:** `requireAuth(request, ['PROGRAM_OFFICER'])` reads the `grant_session` HttpOnly cookie, verifies the HS256 JWT via `jose`, confirms the user record in `users`, and rejects reviewers with `403 Forbidden`.
3. **Transactional domain loop:** The handler fetches non-archived applications in the round and opens an outer PostgreSQL transaction. For each `(application, reviewer)` pair, it opens a nested savepoint (`tx.transaction`) and calls `assignReviewerInTx`:
   - Locks the reviewer's `users` row (`SELECT ... FOR UPDATE`) to serialize concurrent active-slot checks.
   - Checks `conflicts_of_interest` (rejects with `409` if present).
   - Checks existing `assignments` and counts incomplete assignments on non-archived applications (rejects with `409` if `>= 5`).
   - Inserts the assignment, appends `REVIEWER_ASSIGNED` to `timeline_events`, and if the application was `SUBMITTED`, transitions it to `ASSIGNED` and appends `STATUS_CHANGED`.
   - If `assignReviewerInTx` throws an `AppError`, the savepoint rolls back and the pair is recorded as `REFUSED` with its exact reason without aborting valid pairs.
4. **Response:** Returns HTTP `200` with `{ round, totalAttempts, succeededCount, refusedCount, results }` so the UI renders the per-assignment report immediately.

## What was decided *not* to build, and why
- **Applicant-facing public submission portal:** Excluded to focus the 12-hour budget on internal program officer and reviewer workflows, server-enforced invariants, and complete auditability across all 10 core goals.
- **Background email job queue:** Excluded because in-app overdue alerts with badge counts and dismissal-reset semantics directly satisfy Goal 10 without external SMTP/queue infrastructure on free-tier hosting.
- **Custom per-round scoring rubrics:** Excluded because Goal 3 explicitly specifies three fixed criteria (Impact, Feasibility, Budget Justification) scored 1–5, keeping both the scoring UI and round CSV export predictable.
