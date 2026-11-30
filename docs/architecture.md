# Architecture

## Moving pieces and how they communicate
- **React SPA (`client/src/`):** Built with React 19, Vite, React Router (`react-router-dom`), and Tailwind CSS v4. Renders `/login`, `/` (Dashboard), `/applications`, `/applications/:id`, `/bulk`, and `/alerts`. Communicates with the Express API over same-origin `/api/**` JSON/CSV endpoints using `credentials: "include"` (`HttpOnly` JWT cookies).
- **Express API & Static Server (`server/`):** Express 5 + TypeScript (`server/app.ts`, `server/routes/**`, `server/lib/**`). Enforces authentication and role-based access control (`requireAuth`), validates payloads with Zod, executes workflow invariants in `server/lib/domain.ts`, and in production serves the compiled Vite bundle (`dist/client/`) with SPA fallback routing from the same Node process.
- **MongoDB (`server/db.ts`, `server/models/**`):** Stores `users`, `fundingrounds`, `applications`, `assignments`, `reviews`, `conflictofinterests`, and `timelineevents` via Mongoose. Connects to `MONGODB_URI` (MongoDB Atlas in production, or local `mongodb://127.0.0.1:27017/grant_review` in development).

## Where each piece runs
- **Express Backend + Built React Frontend:** Deployed together as a single Node.js Web Service on Render (`npm run build && npm run start`). In local development (`npm run dev`), Vite runs on `:5173` proxying `/api/*` to Express on `:4000`.
- **Database:** MongoDB Atlas Free M0 cluster in production (`MONGODB_URI` environment variable), or local MongoDB 8.x during development and Vitest integration testing.

## Representative request path end to end: Bulk assigning reviewers to a funding round
1. **Client:** A Program Officer selects a funding round, checks reviewers, sets a due date on `/bulk`, and submits `POST /api/rounds/:id/bulk-assign`.
2. **Auth & RBAC middleware:** `requireAuth(["PROGRAM_OFFICER"])` reads the `grant_session` HttpOnly cookie, verifies the HS256 JWT via `jsonwebtoken`, confirms the user in MongoDB, and rejects `REVIEWER` callers with `403 Forbidden`.
3. **Domain logic per `(application, reviewer)` pair:** The route fetches non-archived applications in the round and runs `assignReviewer()` for each pair:
   - Verifies the application is not archived or `DECIDED`.
   - Checks `ConflictOfInterest` (`409` if declared) and existing `Assignment` (`409` if already assigned).
   - Atomically reserves one active slot on the reviewer document using `User.findOneAndUpdate({ _id, role: "REVIEWER", activeAssignmentCount: { $lt: 5 } }, { $inc: { activeAssignmentCount: 1 } })` (rejects with `409` if already at 5).
   - Inserts `Assignment` (rolling back `activeAssignmentCount` if a unique-index race occurs), inserts an append-only `REVIEWER_ASSIGNED` `TimelineEvent`, and transitions `SUBMITTED -> ASSIGNED` + logs `STATUS_CHANGED` if needed.
   - Any `AppError` is caught per pair and recorded as `REFUSED` with its exact reason while remaining pairs proceed.
4. **Response:** Returns HTTP `200` with `{ round, totalAttempts, succeededCount, refusedCount, results }` rendered as the per-assignment report table in React.

## What was decided *not* to build, and why
- **Applicant-facing public submission portal:** Excluded to keep the scope focused on internal Program Officer and Reviewer workflows across all 10 required goals.
- **Background email job queue:** Excluded because in-app overdue alerts with badge counts and dismissal-reset tracking directly satisfy Goal 10 without external SMTP infrastructure.
- **Custom per-round scoring rubrics:** Excluded because Goal 3 explicitly specifies three fixed criteria (Impact, Feasibility, Budget Justification) scored 1–5.
