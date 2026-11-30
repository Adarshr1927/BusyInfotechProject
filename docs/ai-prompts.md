# AI prompts

This project was built with an AI coding assistant (Antigravity / Gemini) working incrementally inside the repository, with every step reviewed, type-checked, and verified by integration tests.

## 1. Initial Next.js/Postgres prototype & test corrections

### Prompt
Build the 10-goal Grant Application Review system with strict server-side RBAC, immutable timeline history, 5-active-assignment limit, COI blocking, bulk round assignment report, CSV export, dashboard metrics, and overdue alert reappearance.

### What you got
An initial Next.js 15 + Drizzle + `@electric-sql/pglite` implementation with 9 passing tests locally.

### What you corrected
1. Fixed `tsconfig.json` including `vitest.config.ts` during Render production builds (`NODE_ENV=production` skipped `vitest` in `devDependencies`) by separating `tsconfig.test.json`.
2. Discovered Render Free Tier (512 MB RAM) returned `502` when initializing embedded `@electric-sql/pglite` WASM without an external `DATABASE_URL`.

## 2. Full migration to MERN (MongoDB, Express, React + Vite, Node.js)

### Prompt
Refactor the entire stack to idiomatic MERN (`server/` with Express + Mongoose + MongoDB, `client/` with React + Vite + Tailwind CSS + React Router) served from a single Express process for Render, keeping all 10 goals and Mongoose-level immutability/atomic constraints.

### What you got
1. `server/models/*` with Mongoose `Decimal128`, pre-hooks on `TimelineEvent` and completed `Review`, atomic `User.findOneAndUpdate` for the 5-assignment limit, and Express routes under `server/routes/*`.
2. A TypeScript error in `server/routes/applications.ts` where the conditional `$sort` object inferred optional `undefined` keys incompatible with Mongoose `PipelineStage`.

### What you corrected
1. Explicitly typed `const sortField: Record<string, 1 | -1>` in `server/routes/applications.ts` so `tsc -p tsconfig.server.json` compiles cleanly.
2. Verified all 4 end-to-end integration test suites (`tests/mern-api.test.ts`) against local MongoDB 8.3 and compiled `dist/client` + `dist/server` into a single Render-ready Node service.
