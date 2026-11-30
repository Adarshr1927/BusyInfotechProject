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

- **Chose:** Stateless signed JWT stored in an `HttpOnly`, `SameSite=Lax` cookie (`grant_session`), verified per request on the server, with `bcryptjs` password hashes.
- **Rejected:** Database-backed session table or third-party OAuth/Auth0.
- **Why:** Email/password login with two fixed roles (`PROGRAM_OFFICER`, `REVIEWER`) needs fast verification on every API route and SSR page without extra DB round-trips per auth check or external auth dependencies, while still remaining completely server-enforced and immune to client-side role tampering.

## Decision 4
- **Chose:** *(pending — will document as schema/domain decisions are finalized)*
- **Rejected:**
- **Why:**

## Decision 5
- **Chose:** *(pending — will document as UI/alert/bulk decisions are finalized)*
- **Rejected:**
- **Why:**
