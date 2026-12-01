# Architecture

## What the moving pieces are, and how they talk to each other
There are three parts to the app:

- **React frontend (`client/src/`):** A single-page app built with React 19, Vite, React Router, and Tailwind CSS. It handles the login screen, dashboard, applications list, application detail/scoring/timeline view, bulk assignment page, and overdue alerts page. Every request to the backend goes to same-origin `/api/*` routes with `credentials: "include"` so the browser sends the session cookie automatically.
- **Express API server (`server/`):** Express 5 with TypeScript. It verifies the JWT cookie on protected routes, enforces whether the caller is a program officer or a reviewer, validates request bodies with Zod, and runs all workflow checks in `server/lib/domain.ts`. In production, the same Express server also serves the compiled Vite bundle from `dist/client/` and falls back to `index.html` for client-side routes.
- **MongoDB (`server/db.ts`, `server/models/`):** Stores seven Mongoose collections (`users`, `fundingrounds`, `applications`, `assignments`, `reviews`, `conflictofinterests`, `timelineevents`). Locally it connects to `mongodb://127.0.0.1:27017/grant_review`; in production it connects to MongoDB Atlas through `MONGODB_URI`.

## Where each piece runs
- Both the Express backend and the built React frontend run inside one free-tier Node web service on Render (`npm run build` followed by `npm run start`). Serving them from one origin avoids CORS headaches and cross-site cookie issues. During local development (`npm run dev`), Vite runs on port 5173 and proxies `/api` requests to Express on port 4000.
- The database runs on a free MongoDB Atlas M0 cluster in production (and local MongoDB 8.x for development and tests).

## Request path for one representative user action end to end: Bulk assigning reviewers
1. On `/bulk`, a program officer picks a funding round, checks one or more reviewers, sets a review due date, and clicks **Run Bulk Assignment**, which fires `POST /api/rounds/:id/bulk-assign`.
2. Express runs `requireAuth(["PROGRAM_OFFICER"])` (`server/lib/http.ts`), pulls the `grant_session` HttpOnly cookie, verifies the JWT with `jsonwebtoken`, confirms the user still exists in MongoDB, and rejects any reviewer account with `403`.
3. The handler in `server/routes/rounds.ts` validates the body with Zod, loads all non-archived applications in that funding round, and loops over every `(application, reviewer)` pair calling `assignReviewer()` in `server/lib/domain.ts`.
4. For each pair, `assignReviewer()` checks that the application isn't archived or already `DECIDED`, checks `conflictofinterests` (`409` if a conflict exists), checks `assignments` (`409` if already assigned), and atomically reserves a workload slot with `User.findOneAndUpdate({ _id: reviewerId, role: "REVIEWER", activeAssignmentCount: { $lt: 5 } }, { $inc: { activeAssignmentCount: 1 } })`.
5. If a slot is reserved, it inserts the `Assignment`, writes a `REVIEWER_ASSIGNED` entry into `timelineevents`, and if the application was still `SUBMITTED`, advances it to `ASSIGNED` and logs a `STATUS_CHANGED` event. If any check throws an `AppError`, that pair is recorded as `REFUSED` with the specific reason and the loop keeps going for the remaining pairs.
6. Express returns `{ round, totalAttempts, succeededCount, refusedCount, results }`, and the React page renders the per-assignment success/refusal table.

## What I decided not to build, and why
- **An applicant-facing submission portal:** Left out so I could spend the time getting all 10 internal workflow goals, permissions, and edge cases solid.
- **Email notifications on assignment or decision:** Left out because Goal 10 is already covered by in-app overdue alerts with the navigation badge and dismissal/reappearance logic, without needing SMTP credentials or a background mailer.
- **Custom scoring rubrics per round:** Left out because Goal 3 specifically calls for the three fixed criteria (Impact, Feasibility, Budget Justification) scored 1–5, which also keeps the round CSV export uniform.
