# Decisions

Log of architectural and product decisions made while building the Grant Application Review system.

## Decision 1 — Full-stack Next.js App Router instead of separate SPA + Express backend

- **Chose:** Next.js 15 (App Router, TypeScript) with Route Handlers (`src/app/api/**`) serving both the REST API and React Server/Client Components from one codebase.
- **Rejected:** Separate Vite + React SPA and standalone Express/Fastify server in two directories.
- **Why:** With a 12-hour budget and free-tier hosting requirement, a single Next.js deployment eliminates CORS configuration, split environment URLs, and duplicate TypeScript type definitions while still keeping all business logic and RBAC strictly on the server inside Route Handlers and `src/lib/` services.

## Decision 2 — Drizzle ORM with PostgreSQL (`pg` in prod, `@electric-sql/pglite` zero-config locally)

- **Chose:** PostgreSQL schema via Drizzle ORM, connecting to `pg` when `DATABASE_URL` is configured (e.g., Neon/Supabase/Render) and falling back to embedded `@electric-sql/pglite` (`.pglite/`) locally when `DATABASE_URL` is unset.
- **Rejected:** SQLite locally with PostgreSQL in production (schema/type drift on `DECIMAL` and date math), or requiring every evaluator to run a local Docker/Postgres daemon.
- **Why:** Grant amounts require exact decimal arithmetic (`NUMERIC(12, 2)`), and the timeline immutability trigger (`BEFORE UPDATE OR DELETE`) uses real PostgreSQL triggers. PGlite runs authentic PostgreSQL in-process so tests and local `npm run dev` exercise the exact same SQL constraints and triggers as production.

## Decision 3 — Signed JWT in HttpOnly cookies (`jose`) + `bcryptjs`

- **Chose:** Stateless signed JWT stored in an `HttpOnly`, `SameSite=Lax` cookie (`grant_session`), verified per request on the server (`requireAuth`), with `bcryptjs` password hashes.
- **Rejected:** Database-backed session table or third-party OAuth/Auth0.
- **Why:** Email/password login with two fixed roles (`PROGRAM_OFFICER`, `REVIEWER`) needs fast verification on every API route and SSR page without extra DB round-trips per auth check or external auth dependencies, while still remaining completely server-enforced and immune to client-side role tampering.

## Decision 4 — Scoped `/api/users` access control for filter dropdowns

- **Chose:** Restrict `/api/users` exclusively to `PROGRAM_OFFICER` initially, rejecting all `REVIEWER` requests with `403 Forbidden`.
- **Rejected:** Exposing the full user directory (including reviewer workloads and emails) to reviewers.
- **Why:** Reviewers should not see other reviewers' assignment counts or emails.
- **Later reversed:** While building Goal 6 (filtering applications by *owning program officer*), reviewers also need the list of Program Officers to populate that filter dropdown on their assigned applications view. I changed `/api/users` so `REVIEWER` callers may request `?role=PROGRAM_OFFICER` (returning only `{ id, name, role }`), while `?role=REVIEWER` or unfiltered queries remain strictly `403 Forbidden` for reviewers.

## Decision 5 — Database triggers for immutability + `dismissed_for_due_date` snapshot for alerts

- **Chose:** Enforce append-only `timeline_events` and locked `COMPLETED` reviews with PostgreSQL `BEFORE UPDATE OR DELETE` triggers in addition to API checks; track overdue alert dismissals via `dismissed_for_due_date` on `assignments` (and clear on due-date edits).
- **Rejected:** Application-only checks without DB triggers, or a boolean `alert_dismissed` flag on `assignments`.
- **Why:** A boolean `alert_dismissed` flag fails Goal 10 if a due date is extended and later passes again (or if a background edit forgets to reset it). Storing `dismissed_for_due_date` and comparing `IS DISTINCT FROM due_date` guarantees dismissed alerts automatically reappear whenever the due date changes and passes again before review completion.
