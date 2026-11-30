# Schema

## Collections, fields, and types (MongoDB / Mongoose)

### `users` (`User`)
- `_id` (`ObjectId`)
- `name` (`String`, required, max 160)
- `email` (`String`, required, unique, lowercase, max 255)
- `passwordHash` (`String`, required) — bcrypt hash
- `role` (`String`, enum `["PROGRAM_OFFICER", "REVIEWER"]`, required)
- `activeAssignmentCount` (`Number`, default `0`, min `0`) — maintained atomically on assignment/completion/removal/archival
- `createdAt` (`Date`)

### `fundingrounds` (`FundingRound`)
- `_id` (`ObjectId`)
- `name` (`String`, required, unique, max 120)
- `description` (`String | null`)
- `createdAt` (`Date`)

### `applications` (`Application`)
- `_id` (`ObjectId`)
- `organizationName` (`String`, required, max 200)
- `contactEmail` (`String`, required, lowercase, max 255)
- `fundingRoundId` (`ObjectId -> FundingRound`, indexed)
- `amountRequested` (`Decimal128`, required) — exact IEEE 754 decimal128 currency amount
- `submissionDate` (`String`, `YYYY-MM-DD`, indexed)
- `ownerId` (`ObjectId -> User`, indexed)
- `status` (`String`, enum `["SUBMITTED", "ASSIGNED", "UNDER_REVIEW", "DECIDED"]`, default `"SUBMITTED"`, indexed)
- `decisionOutcome` (`String | null`, enum `["FUNDED", "DECLINED", null]`)
- `decisionNotes` (`String | null`)
- `decidedAt` (`Date | null`)
- `archivedAt` (`Date | null`, indexed)
- `createdAt`, `updatedAt` (`Date`)

### `assignments` (`Assignment`)
- `_id` (`ObjectId`)
- `applicationId` (`ObjectId -> Application`, required)
- `reviewerId` (`ObjectId -> User`, required, indexed)
- `assignedById` (`ObjectId -> User`, required)
- `dueDate` (`Date`, required, indexed)
- `reviewStatus` (`String`, enum `["PENDING", "DRAFT", "COMPLETED"]`, default `"PENDING"`)
- `dismissedAt` (`Date | null`)
- `dismissedForDueDate` (`Date | null`) — exact `dueDate` snapshot when alert was dismissed
- `createdAt`, `updatedAt` (`Date`)
- Unique compound index: `{ applicationId: 1, reviewerId: 1 }`

### `reviews` (`Review`)
- `_id` (`ObjectId`)
- `applicationId` (`ObjectId -> Application`, required)
- `reviewerId` (`ObjectId -> User`, required)
- `impactScore` (`Number`, integer `1..5`)
- `feasibilityScore` (`Number`, integer `1..5`)
- `budgetJustificationScore` (`Number`, integer `1..5`)
- `comments` (`String`, default `""`)
- `status` (`String`, enum `["DRAFT", "COMPLETED"]`, default `"DRAFT"`)
- `completedAt` (`Date | null`)
- `createdAt`, `updatedAt` (`Date`)
- Unique compound index: `{ applicationId: 1, reviewerId: 1 }`

### `conflictofinterests` (`ConflictOfInterest`)
- `_id` (`ObjectId`)
- `applicationId` (`ObjectId -> Application`, required)
- `reviewerId` (`ObjectId -> User`, required)
- `reason` (`String`, required, trimmed non-empty)
- `createdAt` (`Date`)
- Unique compound index: `{ applicationId: 1, reviewerId: 1 }`

### `timelineevents` (`TimelineEvent`)
- `_id` (`ObjectId`)
- `applicationId` (`ObjectId -> Application`, required, indexed)
- `actorId` (`ObjectId -> User`, required)
- `eventType` (`String`, enum of 11 lifecycle/audit event types)
- `oldStatus`, `newStatus` (`String | null`)
- `targetUserId` (`ObjectId -> User | null`)
- `comment` (`String | null`)
- `metadata` (`Mixed | null`)
- `createdAt` (`Date`)

## Relationships: one-to-many vs. many-to-many
- **One-to-many:**
  - `FundingRound (1) -> (N) Application`
  - `User (1) -> (N) Application` (`ownerId`)
  - `Application (1) -> (N) TimelineEvent`
- **Many-to-many (modeled as separate collections to avoid unbounded document growth and support cross-app queries):**
  - `Application (N) <-> (N) User (reviewers)` via **`assignments`**, **`reviews`**, and **`conflictofinterests`**.

## Database/ODM vs. application-level constraints
- **Enforced in MongoDB + Mongoose schema/middleware:**
  - Unique indexes on `users.email`, `fundingrounds.name`, and `(applicationId, reviewerId)` on `assignments`, `reviews`, and `conflictofinterests`.
  - Type/range validators (`Decimal128`, integer scores `1..5`, enum roles & statuses, `YYYY-MM-DD` date format).
  - Immutability pre-hooks (`pre("updateOne" | "findOneAndUpdate" | "deleteOne" | ...)` and `pre("save")`) rejecting edits/deletes on `TimelineEvent` and on `Review` once `status === "COMPLETED"`.
  - Single-document atomic slot reservation via `User.findOneAndUpdate({ activeAssignmentCount: { $lt: 5 } }, { $inc: { activeAssignmentCount: 1 } })`.
- **Enforced in Express route/domain code:**
  - RBAC isolation (`PROGRAM_OFFICER` vs `REVIEWER` seeing only assigned applications).
  - Status lifecycle state machine (`SUBMITTED -> ASSIGNED -> UNDER_REVIEW -> DECIDED`) and `>= 3` completed reviews requirement.
  - Conflict-of-interest check before assignment and automatic incomplete-assignment withdrawal when declaring a COI.

## Deliberate denormalisations
- **`User.activeAssignmentCount`:** Stored on `users` so the 5-assignment limit is enforced with a single atomic `findOneAndUpdate` query (works identically on both standalone local MongoDB and MongoDB Atlas replica sets without requiring multi-document transactions). Reconciled via `recountActiveAssignments()` on review completion, assignment removal, COI withdrawal, and archive/restore.
- **`Assignment.reviewStatus`:** Mirrored from `Review.status` (`PENDING` / `DRAFT` / `COMPLETED`) so overdue alert and dashboard queries run directly on `assignments` without cross-collection `$lookup` joins.
- **`Assignment.dismissedForDueDate`:** Snapshot of `dueDate` at dismissal time so dismissed overdue alerts reappear automatically when `dueDate` changes and passes again.

## What would break first at 100x the data
- **Regex search (`new RegExp(q, "i")`) on `organizationName` and `contactEmail`:** Unanchored case-insensitive regex scans collections instead of using an index; at 100x scale this should be replaced with MongoDB Atlas Search or a normalized lowercase prefix/text index.
- **`Application.aggregate` `$lookup` on every list page:** Joining all `assignments` and `reviews` per application across tens of thousands of documents would slow pagination; pre-filtering before `$lookup` and storing summary counts (`completedReviewsCount`, `assignedCount`) on `applications` would keep queries fast.
- **Synchronous bulk assignment loop:** Running sequential `assignReviewer` awaits inside one HTTP request for thousands of pairs would hit request timeouts and should move to a queued background worker.
