# Decisions

## Decision 1 — Full MERN stack (MongoDB, Express, React + Vite, Node.js)

- **Chose:** An Express 5 + Mongoose backend (`server/`) and a React 19 + Vite + React Router SPA (`client/`), built together and served from one Render Node web service (`dist/server` serving `dist/client` and `/api/*`).
- **Rejected:** Hosting React and Express as two separate Render services with cross-origin cookies, or sticking with an unfamiliar stack just to avoid rewriting.
- **Why:** Serving the built React files from the same Express process avoids CORS and third-party cookie problems with `HttpOnly` JWTs while keeping the codebase cleanly separated into `client/` and `server/`.
- **Later reversed:** I originally started with **Next.js 15 + Drizzle ORM + PostgreSQL (`@electric-sql/pglite`)** because putting UI and API routes in one Next.js folder seemed faster at first. Once the embedded PGlite WASM runtime started crashing Render's 512 MB free tier (`502` on login) and I thought about having to defend every line of Drizzle/Next internals on a call, I reversed course and rebuilt the app in **MERN** — the stack I'm actually fluent in.

## Decision 2 — `Decimal128` plus integer-cent math for grant amounts

- **Chose:** Store `amountRequested` in MongoDB as `Decimal128` and sum amounts on the server using `BigInt` cents (`sumDecimalStrings` in `server/lib/domain.ts`).
- **Rejected:** Plain JavaScript `Number` fields.
- **Why:** Goal 2 asks for exact decimal amounts. Plain floats introduce rounding noise when summing across rounds or monthly totals, whereas `Decimal128` keeps exact decimal strings and `BigInt` cent arithmetic adds them without drift.

## Decision 3 — Atomic `activeAssignmentCount` counter instead of MongoDB multi-document transactions

- **Chose:** Track `activeAssignmentCount` on the reviewer's `User` document and reserve slots atomically with `User.findOneAndUpdate({ _id, role: "REVIEWER", activeAssignmentCount: { $lt: 5 } }, { $inc: { activeAssignmentCount: 1 } })`, rolling back if the assignment insert hits a duplicate key and recalculating via `recountActiveAssignments()` on completion, removal, COI withdrawal, or archiving.
- **Rejected:** Wrapping assignments in `session.startTransaction()`.
- **Why:** A standalone local `mongod` isn't a replica set, so multi-document transactions fail locally even though they work on Atlas. A single-document conditional `findOneAndUpdate` is atomic on both standalone local MongoDB and Atlas, so the 5-assignment limit holds under concurrent requests everywhere.

## Decision 4 — Scoped `/api/users` access for reviewer filters

- **Chose:** Lock `/api/users` strictly to `PROGRAM_OFFICER` accounts so reviewers get `403` on it.
- **Rejected:** Exposing the full user directory (including other reviewers' emails and active assignment counts) to reviewers.
- **Why:** Reviewers shouldn't see other reviewers' workloads.
- **Later reversed:** When wiring up the `/applications` filter bar for Goal 6, reviewers also need the list of program officers to populate the "Owning Program Officer" dropdown. I updated `server/routes/users.ts` to allow `REVIEWER` callers **only** when `?role=PROGRAM_OFFICER` is passed (returning just `id`, `name`, and `role`), while `?role=REVIEWER` and unfiltered requests still return `403`.

## Decision 5 — Mongoose immutability hooks and `dismissedForDueDate`

- **Chose:** Block updates/deletes on `TimelineEvent` and on `COMPLETED` `Review` documents with Mongoose pre-hooks in addition to leaving out edit/delete routes; track overdue alert dismissals with a `dismissedForDueDate` timestamp on `Assignment`.
- **Rejected:** Route-only checks, or a simple `alertDismissed: true/false` boolean.
- **Why:** Pre-hooks prevent accidental edits from anywhere in the server code. And a plain boolean breaks Goal 10 when a due date gets pushed back and later expires again; comparing `dismissedForDueDate` against `dueDate` (and clearing it on due-date edits) makes the alert come back automatically when the new due date passes.
