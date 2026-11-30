import {
  pgTable,
  serial,
  varchar,
  text,
  integer,
  numeric,
  date,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const USER_ROLES = ["PROGRAM_OFFICER", "REVIEWER"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const APPLICATION_STATUSES = [
  "SUBMITTED",
  "ASSIGNED",
  "UNDER_REVIEW",
  "DECIDED",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const DECISION_OUTCOMES = ["FUNDED", "DECLINED"] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];

export const REVIEW_STATUSES = ["DRAFT", "COMPLETED"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const TIMELINE_EVENT_TYPES = [
  "APPLICATION_CREATED",
  "APPLICATION_UPDATED",
  "APPLICATION_ARCHIVED",
  "APPLICATION_RESTORED",
  "STATUS_CHANGED",
  "REVIEWER_ASSIGNED",
  "REVIEWER_REMOVED",
  "DUE_DATE_CHANGED",
  "REVIEW_COMPLETED",
  "CONFLICT_DECLARED",
  "COMMENT_ADDED",
] as const;
export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number];

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    role: varchar("role", { length: 32 }).$type<UserRole>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    check("users_role_check", sql`${table.role} IN ('PROGRAM_OFFICER', 'REVIEWER')`),
  ],
);

export const fundingRounds = pgTable(
  "funding_rounds",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("funding_rounds_name_unique").on(table.name)],
);

export const applications = pgTable(
  "applications",
  {
    id: serial("id").primaryKey(),
    organizationName: varchar("organization_name", { length: 200 }).notNull(),
    contactEmail: varchar("contact_email", { length: 255 }).notNull(),
    fundingRoundId: integer("funding_round_id")
      .notNull()
      .references(() => fundingRounds.id),
    amountRequested: numeric("amount_requested", { precision: 12, scale: 2 }).notNull(),
    submissionDate: date("submission_date", { mode: "string" }).notNull(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id),
    status: varchar("status", { length: 32 })
      .$type<ApplicationStatus>()
      .default("SUBMITTED")
      .notNull(),
    decisionOutcome: varchar("decision_outcome", { length: 32 }).$type<DecisionOutcome>(),
    decisionNotes: text("decision_notes"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("applications_round_idx").on(table.fundingRoundId),
    index("applications_status_idx").on(table.status),
    index("applications_owner_idx").on(table.ownerId),
    index("applications_archived_idx").on(table.archivedAt),
    check("applications_amount_positive", sql`${table.amountRequested} > 0`),
    check(
      "applications_status_check",
      sql`${table.status} IN ('SUBMITTED', 'ASSIGNED', 'UNDER_REVIEW', 'DECIDED')`,
    ),
    check(
      "applications_decision_outcome_check",
      sql`${table.decisionOutcome} IS NULL OR ${table.decisionOutcome} IN ('FUNDED', 'DECLINED')`,
    ),
  ],
);

export const assignments = pgTable(
  "assignments",
  {
    id: serial("id").primaryKey(),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    reviewerId: integer("reviewer_id")
      .notNull()
      .references(() => users.id),
    assignedById: integer("assigned_by_id")
      .notNull()
      .references(() => users.id),
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    dismissedForDueDate: timestamp("dismissed_for_due_date", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("assignments_app_reviewer_unique").on(table.applicationId, table.reviewerId),
    index("assignments_reviewer_idx").on(table.reviewerId),
    index("assignments_due_date_idx").on(table.dueDate),
  ],
);

export const reviews = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    reviewerId: integer("reviewer_id")
      .notNull()
      .references(() => users.id),
    impactScore: integer("impact_score").notNull(),
    feasibilityScore: integer("feasibility_score").notNull(),
    budgetJustificationScore: integer("budget_justification_score").notNull(),
    comments: text("comments").default("").notNull(),
    status: varchar("status", { length: 24 })
      .$type<ReviewStatus>()
      .default("DRAFT")
      .notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("reviews_app_reviewer_unique").on(table.applicationId, table.reviewerId),
    index("reviews_app_status_idx").on(table.applicationId, table.status),
    check("reviews_impact_range", sql`${table.impactScore} BETWEEN 1 AND 5`),
    check("reviews_feasibility_range", sql`${table.feasibilityScore} BETWEEN 1 AND 5`),
    check("reviews_budget_range", sql`${table.budgetJustificationScore} BETWEEN 1 AND 5`),
    check("reviews_status_check", sql`${table.status} IN ('DRAFT', 'COMPLETED')`),
  ],
);

export const conflictsOfInterest = pgTable(
  "conflicts_of_interest",
  {
    id: serial("id").primaryKey(),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    reviewerId: integer("reviewer_id")
      .notNull()
      .references(() => users.id),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("conflicts_app_reviewer_unique").on(table.applicationId, table.reviewerId),
    check("conflicts_reason_nonempty", sql`length(trim(${table.reason})) > 0`),
  ],
);

export const timelineEvents = pgTable(
  "timeline_events",
  {
    id: serial("id").primaryKey(),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    actorId: integer("actor_id")
      .notNull()
      .references(() => users.id),
    eventType: varchar("event_type", { length: 48 })
      .$type<TimelineEventType>()
      .notNull(),
    oldStatus: varchar("old_status", { length: 32 }).$type<ApplicationStatus>(),
    newStatus: varchar("new_status", { length: 32 }).$type<ApplicationStatus>(),
    targetUserId: integer("target_user_id").references(() => users.id),
    comment: text("comment"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("timeline_app_created_idx").on(table.applicationId, table.createdAt),
  ],
);
