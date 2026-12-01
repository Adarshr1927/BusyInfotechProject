# Schema

Everything is stored in MongoDB using Mongoose schemas under `server/models/`.

## Collections and fields

### `users` (`User`)
- `_id`: `ObjectId`
- `name`: `String` (required, max 160)
- `email`: `String` (required, unique, lowercased, max 255)
- `passwordHash`: `String` (required, bcrypt hash)
- `role`: `String` (`"PROGRAM_OFFICER"` or `"REVIEWER"`)
- `activeAssignmentCount`: `Number` (default `0`, min `0`)
- `createdAt`: `Date`

### `fundingrounds` (`FundingRound`)
- `_id`: `ObjectId`
- `name`: `String` (required, unique, max 120)
- `description`: `String | null`
- `createdAt`: `Date`

### `applications` (`Application`)
- `_id`: `ObjectId`
- `organizationName`: `String` (required, max 200)
- `contactEmail`: `String` (required, lowercased, max 255)
- `fundingRoundId`: `ObjectId` ref `FundingRound` (indexed)
- `amountRequested`: `Decimal128` (required, exact decimal currency)
- `submissionDate`: `String` (`YYYY-MM-DD`, indexed)
- `ownerId`: `ObjectId` ref `User` (indexed)
- `status`: `String` (`"SUBMITTED"`, `"ASSIGNED"`, `"UNDER_REVIEW"`, or `"DECIDED"`, default `"SUBMITTED"`, indexed)
- `decisionOutcome`: `String | null` (`"FUNDED"`, `"DECLINED"`, or `null`)
- `decisionNotes`: `String | null`
- `decidedAt`: `Date | null`
- `archivedAt`: `Date | null` (indexed; `null` means active)
- `createdAt`, `updatedAt`: `Date`

### `assignments` (`Assignment`)
- `_id`: `ObjectId`
- `applicationId`: `ObjectId` ref `Application`
- `reviewerId`: `ObjectId` ref `User` (indexed)
- `assignedById`: `ObjectId` ref `User`
- `dueDate`: `Date` (indexed)
- `reviewStatus`: `String` (`"PENDING"`, `"DRAFT"`, or `"COMPLETED"`, default `"PENDING"`)
- `dismissedAt`: `Date | null`
- `dismissedForDueDate`: `Date | null`
- `createdAt`, `updatedAt`: `Date`
- Unique index on `{ applicationId: 1, reviewerId: 1 }`.

### `reviews` (`Review`)
- `_id`: `ObjectId`
- `applicationId`: `ObjectId` ref `Application`
- `reviewerId`: `ObjectId` ref `User`
- `impactScore`: `Number` (integer `1..5`)
- `feasibilityScore`: `Number` (integer `1..5`)
- `budgetJustificationScore`: `Number` (integer `1..5`)
- `comments`: `String` (default `""`)
- `status`: `String` (`"DRAFT"` or `"COMPLETED"`, default `"DRAFT"`)
- `completedAt`: `Date | null`
- `createdAt`, `updatedAt`: `Date`
- Unique index on `{ applicationId: 1, reviewerId: 1 }`.

### `conflictofinterests` (`ConflictOfInterest`)
- `_id`: `ObjectId`
- `applicationId`: `ObjectId` ref `Application`
- `reviewerId`: `ObjectId` ref `User`
- `reason`: `String` (required, trimmed non-empty)
- `createdAt`: `Date`
- Unique index on `{ applicationId: 1, reviewerId: 1 }`.

### `timelineevents` (`TimelineEvent`)
- `_id`: `ObjectId`
- `applicationId`: `ObjectId` ref `Application` (indexed)
- `actorId`: `ObjectId` ref `User`
- `eventType`: `String` (one of 11 event types such as `APPLICATION_CREATED`, `STATUS_CHANGED`, `REVIEWER_ASSIGNED`, `COMMENT_ADDED`, etc.)
- `oldStatus`, `newStatus`: `String | null`
- `targetUserId`: `ObjectId` ref `User | null`
- `comment`: `String | null`
- `metadata`: `Mixed | null`
- `createdAt`: `Date`

## One-to-many vs. many-to-many
- **One-to-many:** `FundingRound -> Application`, `User (owner) -> Application`, and `Application -> TimelineEvent`.
- **Many-to-many:** `Application <-> User (reviewer)` shows up in three separate collections: `assignments`, `reviews`, and `conflictofinterests`. I kept them as top-level collections instead of embedding arrays inside `Application` so documents don't grow unboundedly and querying "all applications assigned to reviewer X" or "all overdue alerts across rounds" stays straightforward.

## Database/ODM vs. application code constraints
- **In MongoDB and Mongoose schemas/hooks:** Unique indexes (`users.email`, `fundingrounds.name`, and `(applicationId, reviewerId)` on `assignments`, `reviews`, and `conflictofinterests`), value ranges (`1..5` integers, enums, `Decimal128`), and immutability pre-hooks that throw on any `update`/`delete`/resave of `TimelineEvent` or a `COMPLETED` `Review`. Also the atomic `activeAssignmentCount < 5` check in `User.findOneAndUpdate`.
- **In Express route/domain code:** Role permissions (`PROGRAM_OFFICER` vs `REVIEWER`), the forward-only status state machine, the 3-completed-review check before `DECIDED`, and checking `ConflictOfInterest` before assigning a reviewer (plus withdrawing an incomplete assignment if a reviewer declares a conflict).
- Single-collection uniqueness, type bounds, and append-only rules belong closest to the data layer so a stray query can't corrupt them. Multi-collection workflow rules live in `server/lib/domain.ts` where it's easy to return specific error messages to the UI.

## What I deliberately denormalised
- **`User.activeAssignmentCount`:** Kept directly on the user document so reserving a reviewer slot can be done with a single atomic `findOneAndUpdate` (`activeAssignmentCount: { $lt: 5 }`). That works identically on standalone local `mongod` and on Atlas without needing multi-document transactions, and `recountActiveAssignments()` recalculates it whenever a review is completed, an assignment is removed, a conflict is declared, or an application is archived/restored.
- **`Assignment.reviewStatus`:** Copied from `Review.status` (`PENDING`, `DRAFT`, `COMPLETED`) so overdue alerts and dashboard queries can filter `assignments` directly without joining `reviews`.
- **`Assignment.dismissedForDueDate`:** Stores the exact `dueDate` that was dismissed. If a program officer pushes the due date out and that new date later passes before the review is done, comparing `dismissedForDueDate` against `dueDate` brings the alert right back.

## What would break first at 100x the data
- **Regex search in `GET /api/applications`:** `new RegExp(q, "i")` across `organizationName` and `contactEmail` can't use a standard B-tree index cleanly when matching substrings. At ~20,000+ applications it would need Atlas Search or normalized prefix/text indexing.
- **Aggregation `$lookup` on every list page:** Right now `GET /api/applications` looks up `assignments` and `reviews` for matching applications before paginating. With 100x the rows, moving `completedReviewsCount` and `assignedCount` onto `applications` as cached counters (and filtering/paginating before `$lookup`) would be much faster.
- **Bulk assign inside one HTTP request:** Looping sequentially over `applications x reviewers` inside `POST /api/rounds/:id/bulk-assign` works fine for a couple hundred apps in a round, but at 100x scale it would hit Render's HTTP request timeout and need a background job queue.
