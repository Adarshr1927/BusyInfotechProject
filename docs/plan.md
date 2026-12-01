# Plan

## How I broke the work into sessions
I worked through the project in stages and pushed to GitHub after each chunk of working code:

1. **Setup and early prototype:** Unpacked the brief and doc stubs at the repo root. I initially built a prototype in Next.js + Drizzle/PostgreSQL (`@electric-sql/pglite` locally), got the core APIs and 9 integration tests passing, and tried deploying it to Render.
2. **Switch to MERN:** When Render's 512 MB free container crashed (`502`) trying to spin up embedded PGlite WASM without an external Postgres URL, I stepped back and switched the whole app over to **MERN (MongoDB, Express, React + Vite, Node.js)** — which is the stack I actually work in day to day and can explain inside out:
   - **Step 1:** Replaced the project config with Express + Vite + Mongoose models (`server/models/*`) and seed script (`server/seed.ts`).
   - **Step 2:** Built JWT cookie auth, RBAC middleware, domain rules (`server/lib/domain.ts`), and all Express REST endpoints (`server/routes/*`).
   - **Step 3:** Wrote an end-to-end Vitest integration suite (`tests/mern-api.test.ts`) running real HTTP calls against Express + local MongoDB.
   - **Step 4:** Built the React + Vite + Tailwind frontend (`client/src/`) and wired Express to serve `dist/client/` in production.
   - **Step 5:** Hooked up MongoDB Atlas on Render (`https://busyinfotechproject-main.onrender.com`), verified the live endpoints, and finished the docs.

## Build order and why
I built the database models, business rules, and API tests before touching the React pages. Most of the tricky rules in this brief are server-side invariants — role isolation, the 5-assignment limit, conflict blocking, locked completed reviews, append-only timeline events, status transitions, and overdue alert reappearance. Having automated tests locking those down first meant the frontend just had to call clean endpoints and display clear error states.

## Estimates vs. actuals
- Initial prototype and Render Postgres debugging: estimated ~4h, took ~6.5h (lost time debugging TypeScript config and PGlite memory limits on Render).
- MERN rebuild (Express APIs, Mongoose schemas, Vitest suite, React UI) + Atlas/Render deploy: took ~4.5h because the domain model and endpoint shapes were already clear.
- Total time: roughly 11 hours, just inside the 12-hour target.

## What I cut when time got tight
I hit all 10 required goals and skipped the optional stretch ideas (applicant portal, email notifications, per-round custom rubrics, budget pool tracking) rather than spreading time thin.
