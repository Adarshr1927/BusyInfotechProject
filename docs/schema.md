# Schema

## Tables, columns, and types

### `users`
- `id` (`SERIAL PRIMARY KEY`)
- `name` (`VARCHAR(160) NOT NULL`)
- `email` (`VARCHAR(255) NOT NULL UNIQUE`) — normalized lowercase
- `password_hash` (`TEXT NOT NULL`) — bcrypt hash
- `role` (`VARCHAR(32) NOT NULL`) — `CHECK (role IN ('PROGRAM_OFFICER', 'REVIEWER'))`
- `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)

### `funding_rounds`
- `id` (`SERIAL PRIMARY KEY`)
- `name` (`VARCHAR(120) NOT NULL UNIQUE`)
- `description` (`TEXT`)
- `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)

### `applications`
- `id` (`SERIAL PRIMARY KEY`)
- `organization_name` (`VARCHAR(200) NOT NULL`)
- `contact_email` (`VARCHAR(255) NOT NULL`)
- `funding_round_id` (`INTEGER NOT NULL REFERENCES funding_rounds(id)`)
- `amount_requested` (`NUMERIC(12, 2) NOT NULL CHECK (amount_requested > 0)`) — exact fixed-point decimal
- `submission_date` (`DATE NOT NULL`)
- `owner_id` (`INTEGER NOT NULL REFERENCES users(id)`) — owning program officer
- `status` (`VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED'`) — `CHECK (status IN ('SUBMITTED', 'ASSIGNED', 'UNDER_REVIEW', 'DECIDED'))`
- `decision_outcome` (`VARCHAR(32)`) — `CHECK (decision_outcome IS NULL OR decision_outcome IN ('FUNDED', 'DECLINED'))`
- `decision_notes` (`TEXT`)
- `decided_at` (`TIMESTAMPTZ`)
- `archived_at` (`TIMESTAMPTZ`) — `NULL` when active; non-null hides from default views while preserving history
- `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
- `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)

### `assignments`
- `id` (`SERIAL PRIMARY KEY`)
- `application_id` (`INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE`)
- `reviewer_id` (`INTEGER NOT NULL REFERENCES users(id)`)
- `assigned_by_id` (`INTEGER NOT NULL REFERENCES users(id)`)
- `due_date` (`TIMESTAMPTZ NOT NULL`)
- `dismissed_at` (`TIMESTAMPTZ`) — set when an overdue alert is dismissed
- `dismissed_for_due_date` (`TIMESTAMPTZ`) — exact `due_date` snapshot when dismissed so the alert returns if `due_date` later changes and passes again
- `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
- `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
- `UNIQUE (application_id, reviewer_id)`

### `reviews`
- `id` (`SERIAL PRIMARY KEY`)
- `application_id` (`INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE`)
- `reviewer_id` (`INTEGER NOT NULL REFERENCES users(id)`)
- `impact_score` (`INTEGER NOT NULL CHECK (impact_score BETWEEN 1 AND 5)`)
- `feasibility_score` (`INTEGER NOT NULL CHECK (feasibility_score BETWEEN 1 AND 5)`)
- `budget_justification_score` (`INTEGER NOT NULL CHECK (budget_justification_score BETWEEN 1 AND 5)`)
- `comments` (`TEXT NOT NULL DEFAULT ''`)
- `status` (`VARCHAR(24) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'COMPLETED'))`)
- `completed_at` (`TIMESTAMPTZ`)
- `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
- `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
- `UNIQUE (application_id, reviewer_id)`

### `conflicts_of_interest`
- `id` (`SERIAL PRIMARY KEY`)
- `application_id` (`INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE`)
- `reviewer_id` (`INTEGER NOT NULL REFERENCES users(id)`)
- `reason` (`TEXT NOT NULL CHECK (length(trim(reason)) > 0)`)
- `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
- `UNIQUE (application_id, reviewer_id)`

### `timeline_events`
- `id` (`SERIAL PRIMARY KEY`)
- `application_id` (`INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE`)
- `actor_id` (`INTEGER NOT NULL REFERENCES users(id)`)
- `event_type` (`VARCHAR(48) NOT NULL`)
- `old_status` (`VARCHAR(32)`)
- `new_status` (`VARCHAR(32)`)
- `target_user_id` (`INTEGER REFERENCES users(id)`)
- `comment` (`TEXT`)
- `metadata` (`JSONB`)
- `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)

## Relationships: one-to-many vs. many-to-many
- **One-to-many:**
  - `funding_rounds (1) -> (N) applications`
  - `users (1) -> (N) applications` (as `owner_id`, the owning program officer)
  - `applications (1) -> (N) timeline_events`
  - `users (1) -> (N) timeline_events` (as `actor_id` and optional `target_user_id`)
- **Many-to-many (modeled via explicit join/entity tables with payload):**
  - `applications (N) <-> (N) users (reviewers)` via **`assignments`** (carries `due_date`, `assigned_by_id`, alert dismissal snapshot)
  - `applications (N) <-> (N) users (reviewers)` via **`reviews`** (carries rubric scores, comments, draft/completed state)
  - `applications (N) <-> (N) users (reviewers)` via **`conflicts_of_interest`** (carries conflict `reason` and declaration timestamp)

## Database vs. application-level constraints
- **Enforced in PostgreSQL:**
  - Data integrity and uniqueness: `UNIQUE` constraints on `users.email`, `funding_rounds.name`, `(application_id, reviewer_id)` on `assignments`, `reviews`, and `conflicts_of_interest`.
  - Domain bounds: `CHECK` constraints for valid roles, valid application/review statuses, `amount_requested > 0` in `NUMERIC(12, 2)`, scores `BETWEEN 1 AND 5`, and non-empty COI reason.
  - Append-only guarantees: `BEFORE UPDATE OR DELETE` trigger (`timeline_events_immutable`) forbids rewriting or deleting timeline history; `BEFORE UPDATE OR DELETE` trigger (`reviews_completed_immutable`) forbids modifying or deleting a review once `status = 'COMPLETED'`.
- **Enforced in application code (inside DB transactions):**
  - Role-based authorization (`PROGRAM_OFFICER` vs `REVIEWER`, plus reviewers only seeing assigned applications).
  - Application status state machine (`SUBMITTED -> ASSIGNED -> UNDER_REVIEW -> DECIDED`) and the minimum-3-completed-reviews prerequisite before `DECIDED`.
  - Cross-table assignment rules: locking the reviewer's `users` row (`SELECT ... FOR UPDATE`) to enforce at most 5 active (incomplete, non-archived) assignments and checking `conflicts_of_interest` before inserting an assignment.
  - Why draw the line there: single-row and append-only invariants belong in PostgreSQL so no bug or ad-hoc SQL can corrupt them, whereas multi-table workflow rules (active assignment counting across `assignments` + `reviews` + `applications`, and role/actor checks) are clearer and easier to return rich error messages for in transactional application code.

## Deliberate denormalisations
- **`applications.status` and `applications.decided_at`:** Stored directly on `applications` even though status transitions are recorded in `timeline_events`. Recomputing current status from `timeline_events` on every list/filter/sort query would force expensive lateral/window joins and break indexed `WHERE status = ...` and `ORDER BY status` pagination.
- **`assignments.dismissed_at` + `assignments.dismissed_for_due_date`:** Stored directly on `assignments` instead of a separate `alert_dismissals` table, since alerts belong to program officers as a whole and track only the latest dismissal relative to the assignment's `due_date`.

## What would break first at 100x the data
- **Text search (`ILIKE '%term%'`) on `applications.organization_name` and `contact_email`:** Leading-wildcard `ILIKE` forces sequential scans; at 100x (~20,000–50,000+ rows) we should add PostgreSQL `pg_trgm` GIN indexes on `(organization_name, contact_email)`.
- **Unindexed partial queries for overdue alerts and active counts:** Scanning `assignments` joined to `reviews` and `applications` for overdue checks would slow down as closed/historical assignments accumulate; adding a partial index on `assignments(due_date)` or denormalizing `is_completed` on `assignments` would keep overdue queries sub-millisecond.
- **Synchronous bulk assignment loop:** Running sequential per-pair checks inside one HTTP request for a very large round (e.g. 5,000 applications x 10 reviewers) would hit serverless request timeouts and need chunked batching or a background job queue.
