# AI prompts

I wrote the MERN codebase myself and used AI selectively when I wanted a quick second pair of eyes on a couple of specific backend and testing problems.

## Server-side filtering, lifecycle sorting, and pagination in `GET /api/applications`

### Prompt
In Mongoose, how can I write one aggregation pipeline for `GET /api/applications` that computes overdue assignment counts per application, sorts `status` in `SUBMITTED -> ASSIGNED -> UNDER_REVIEW -> DECIDED` order instead of alphabetically, and returns both total matches and the current page?

### What you got
A `$lookup` + `$addFields` (`$switch` for status ranking) + `$facet` pipeline snippet, along with a conditional ternary for picking the `$sort` object by query param.

### What you corrected
1. The generated `$sort` ternary failed `tsc -p tsconfig.server.json` because TypeScript inferred optional `undefined` properties that Mongoose's `PipelineStage` type rejects, so I typed `sortField` explicitly as `Record<string, 1 | -1>` in `server/routes/applications.ts`.
2. The search snippet passed raw query text straight into `new RegExp(q, "i")`, which throws on characters like `.` or `(` in emails/org names, so I added `escapeRegex()` before building the filter.

## Atomic 5-assignment limit without replica-set transactions and monthly dashboard test

### Prompt
How can I safely enforce a max-5 active reviewer assignment limit in MongoDB when my local `mongod` runs standalone (no replica set for multi-document transactions), and write a Vitest check for the monthly requested amount on the dashboard?

### What you got
A single-document atomic `User.findOneAndUpdate({ _id, role: "REVIEWER", activeAssignmentCount: { $lt: 5 } }, { $inc: { activeAssignmentCount: 1 } })` pattern, and a test asserting a hardcoded `"218651.50"` total for `amountRequestedThisMonth`.

### What you corrected
1. The hardcoded `"218651.50"` assertion was wrong when run at the end of November because two older seeded applications (18 and 22 days back) still fell in the same calendar month (`"293452.00"`). I changed `tests/mern-api.test.ts` to compute the expected current-month sum with `sumDecimalStrings` so the test stays valid across month rollovers.
2. The atomic slot reservation didn't handle a duplicate-key failure when inserting the `Assignment` right afterward, which would leave `activeAssignmentCount` off by one. I added a `try/catch` rollback (`$inc: { activeAssignmentCount: -1 }`) in `server/lib/domain.ts` plus `recountActiveAssignments()` on review completion, assignment removal, COI withdrawal, and archive/restore.
