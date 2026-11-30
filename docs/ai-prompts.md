# AI prompts

This project was built with an AI coding assistant (Antigravity / Gemini) working incrementally inside the repository, with every step reviewed, type-checked, and verified by integration tests. Below are the actual prompts/directives used in sequence, what was produced, and what I corrected.

## 1. Scaffolding & PostgreSQL compatibility

### Prompt
Scaffold a Next.js 15 TypeScript + Tailwind + Drizzle ORM project using PostgreSQL (`pg` when `DATABASE_URL` is set, embedded `@electric-sql/pglite` locally when unset) so local runs and tests use real PostgreSQL semantics without requiring Docker.

### What you got
Generated `package.json`, `next.config.ts`, `src/db/index.ts`, and `src/db/schema.ts` with `NUMERIC(12, 2)`, `CHECK` constraints, and PL/pgSQL immutability triggers on `timeline_events` and `reviews`.

### What you corrected
1. The first draft of `prevent_completed_review_mutation()` returned `NEW` unconditionally, which is invalid for `BEFORE DELETE` triggers in PostgreSQL (`NEW` is undefined on `DELETE`). I updated it to `IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;` and wrapped trigger creation in `DO $$ IF NOT EXISTS (...) $$` blocks to avoid DDL lock races on cold starts.
2. Added `serverExternalPackages: ["@electric-sql/pglite", "pg", "bcryptjs"]` in `next.config.ts` so Next.js does not try to bundle PGlite's WASM binary into server chunks.

## 2. Database trigger & date-math integration tests (produced failing tests)

### Prompt
Write Vitest integration tests verifying `timeline_events` immutability triggers, completed review locks, exact decimal aggregation for "amount requested this month", and bulk assignment refusal reasons.

### What you got
Generated `tests/domain-and-auth.test.ts` and `tests/bulk-dashboard-alerts.test.ts`. Running `npm test` produced three test failures:
1. `expect(db.execute(...)).rejects.toThrow(/append-only/i)` failed because Drizzle wraps the PostgreSQL error message inside `err.cause.message` while `err.message` only contains `"Failed query: UPDATE timeline_events..."`.
2. In the bulk-assign test, Marcus's refusal reason on `Harborfront Literacy Alliance` was `"Reviewer is already assigned to this application."` rather than `"limit of 5 active assignments"` because the seed data already had him assigned there.
3. The dashboard test hardcoded `"218651.50"` for `amountRequestedThisMonth`, but since the current date was November 30, seeded applications from 18 and 22 days ago (`Eastside` and `Bridgewater`) also fell in November, totaling `"293452.00"`.

### What you corrected
1. Updated the trigger test helper to inspect `${err.message} ${err.cause?.message}` so it asserts directly on the underlying PostgreSQL trigger exception.
2. Differentiated the bulk-assign assertion per application (already assigned vs. 5-assignment limit).
3. Computed the expected monthly sum dynamically from the seeded database in the test so it remains accurate regardless of which calendar day or month the test suite runs.

## 3. Reviewer filter access on `/api/users`

### Prompt
Build `/api/users` restricted to `PROGRAM_OFFICER`, and build the `/applications` filter bar with funding round, status, owning program officer, and overdue filters.

### What you got
`/api/users` returned `403 Forbidden` for all `REVIEWER` requests, which broke the "Owning Program Officer" filter dropdown when logged in as a reviewer.

### What you corrected
Updated `/api/users` to permit `REVIEWER` callers **only** when `?role=PROGRAM_OFFICER` is requested (returning `{ id, name, role }` only), while keeping `?role=REVIEWER` and unfiltered requests strictly `403 Forbidden`.
