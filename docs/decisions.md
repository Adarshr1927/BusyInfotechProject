# Decisions

Log of architectural and product decisions made while building the Grant Application Review system.

## Decision 1 — Full MERN stack (MongoDB, Express, React + Vite, Node.js)

- **Chose:** Dedicated Express 5 + Mongoose REST API (`server/`) paired with a React 19 + Vite + React Router SPA (`client/`), bundled into a single Render Web Service (`dist/server` serving `dist/client` + `/api/*`).
- **Rejected:** Deploying two separate Render services (static site + API) with cross-origin cookies, or keeping a framework I had less day-to-day mastery over.
- **Why:** Serving the compiled React bundle from Express keeps everything on one origin (zero CORS or third-party cookie issues with `HttpOnly` JWTs) while keeping the codebase 100% idiomatic MERN.
- **Later reversed:** I initially scaffolded the project in **Next.js 15 + Drizzle ORM + PostgreSQL (`@electric-sql/pglite`)** because a single Next.js app looked quick to deploy. After hitting embedded PGlite memory limits on Render's 512 MB Free tier (`502` on login) and recognizing my core stack expertise is **MERN (MongoDB, Express, React, Node.js)**, I migrated the entire application to Express + Mongoose + MongoDB + React + Vite so I can explain and maintain every layer with full confidence.

## Decision 2 — MongoDB `Decimal128` + `BigInt` cent summation for grant amounts

- **Chose:** Store `amountRequested` as `mongoose.Schema.Types.Decimal128` and aggregate monthly/round/status totals using exact `BigInt` integer-cent arithmetic (`sumDecimalStrings`).
- **Rejected:** JavaScript IEEE 754 floating-point `Number` fields.
- **Why:** Goal 2 requires exact decimal amounts. `Decimal128` preserves exact precision in MongoDB, and converting `"48500.50"` into `BigInt` cents prevents `0.1 + 0.2` rounding drift in dashboard totals.

## Decision 3 — Atomic `activeAssignmentCount` guard instead of multi-document MongoDB transactions

- **Chose:** Maintain `activeAssignmentCount` on `User` and reserve a slot atomically with `User.findOneAndUpdate({ _id, role: "REVIEWER", activeAssignmentCount: { $lt: 5 } }, { $inc: { activeAssignmentCount: 1 } })` (with rollback on duplicate assignment key and `recountActiveAssignments()` reconciliation on completion/removal/archive).
- **Rejected:** Wrapping every assignment in a MongoDB `session.startTransaction()` multi-document transaction.
- **Why:** Standalone local `mongod` instances do not run as a replica set and reject multi-document transactions, whereas single-document conditional `findOneAndUpdate` is atomic on **both** standalone local MongoDB and MongoDB Atlas replica sets.

## Decision 4 — Scoped `/api/users` access control for filter dropdowns

- **Chose:** Restrict `/api/users` exclusively to `PROGRAM_OFFICER` initially, rejecting all `REVIEWER` requests with `403 Forbidden`.
- **Rejected:** Exposing the full user directory (including reviewer workloads and emails) to reviewers.
- **Why:** Reviewers should not see other reviewers' assignment counts or emails.
- **Later reversed:** Reviewers also need the list of Program Officers to populate the "Owning Program Officer" filter dropdown on `/applications` (Goal 6). `/api/users` now allows `REVIEWER` callers **only** when `?role=PROGRAM_OFFICER` is requested (returning `{ id, name, role }` only), while `?role=REVIEWER` and unfiltered requests remain `403 Forbidden`.

## Decision 5 — Mongoose immutability pre-hooks + `dismissedForDueDate` snapshot

- **Chose:** Enforce append-only `TimelineEvent` and locked `COMPLETED` `Review` records with Mongoose pre-query and pre-save hooks in addition to omitting update/delete endpoints; track overdue alert dismissals via `dismissedForDueDate` on `Assignment`.
- **Rejected:** Route-only validation without ODM hooks, or a plain boolean `alertDismissed` flag.
- **Why:** Pre-hooks block accidental mutations anywhere in server code, and `dismissedForDueDate` ensures dismissed alerts automatically return whenever `dueDate` is later changed and passes again before completion.
