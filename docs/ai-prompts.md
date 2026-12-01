# AI prompts

I used an AI coding assistant during development to scaffold boilerplate, write tests, and speed up the MERN refactor, reviewing and running everything against local MongoDB and Render as I went. Here are the main prompts in order, what came back, and what I had to fix.

## 1. Initial scaffold and test assertions

### Prompt
Build the Grant Application Review app with strict server-side RBAC, append-only timeline history, a 5-active-assignment limit, conflict-of-interest blocking, bulk round assignment reporting, CSV export, a dashboard with an 8-week chart, and overdue alert dismissal/reappearance.

### What you got
The initial Next.js + Drizzle/PGlite implementation along with Vitest tests for the domain rules, dashboard, and alerts.

### What you corrected
- On Render's free tier, `NODE_ENV=production` skipped `vitest` in `devDependencies`, which broke `next build` because `tsconfig.json` included `vitest.config.ts` and `tests/`. I split test type-checking into a separate config.
- When testing the monthly total on November 30, the test hardcoded `"218651.50"`, which failed because seeded applications from 18 and 22 days earlier still landed in November (`"293452.00"`). I changed the test to calculate the expected current-month sum from the database so it doesn't break on month rollovers.
- When deployed without an external DB URL, embedded PGlite WASM crashed Render's 512 MB container (`502` on login).

## 2. Rebuilding the app in MERN (MongoDB, Express, React + Vite)

### Prompt
Convert the entire project to MERN (`server/` with Express 5, Mongoose, `jsonwebtoken`, `bcryptjs`; `client/` with React 19, Vite, React Router, Tailwind CSS) so one Express server serves both `/api/*` and the built React app on Render, keeping all 10 goals and data-layer constraints intact.

### What you got
`server/models/*` using Mongoose `Decimal128`, pre-hooks on `TimelineEvent` and completed `Review`, an atomic `User.findOneAndUpdate` slot check for the 5-assignment limit, Express route handlers under `server/routes/*`, and the React SPA under `client/src/`.

### What you corrected
- `tsc -p tsconfig.server.json` failed in `server/routes/applications.ts` because the dynamic `$sort` object inferred optional `undefined` fields that Mongoose's `PipelineStage` type rejected. I typed `sortField` explicitly as `Record<string, 1 | -1>`.
- Wired `MONGODB_URI` to a free MongoDB Atlas cluster (`Cluster0`) with `0.0.0.0/0` network access on Render, then verified the live production endpoints (`/`, `/api/auth/login`, `/api/dashboard`, `/api/applications`, `/api/alerts`, CSV export, and reviewer `403` checks).
