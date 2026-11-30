import { and, count, eq, isNull, ne, sql } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  applications,
  assignments,
  conflictsOfInterest,
  reviews,
  timelineEvents,
  users,
  type ApplicationStatus,
  type DecisionOutcome,
  type TimelineEventType,
} from "@/db/schema";
import { AppError } from "./http";

export const MAX_ACTIVE_ASSIGNMENTS = 5;
export const MIN_COMPLETED_REVIEWS_FOR_DECISION = 3;

export function parseDecimalAmount(raw: unknown): string {
  const str = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw new AppError(
      400,
      "Amount requested must be a positive decimal with up to 2 decimal places (e.g. 42500.50).",
      "INVALID_AMOUNT",
    );
  }
  const [whole, frac = ""] = str.split(".");
  if (Number(whole) === 0 && Number(frac) === 0) {
    throw new AppError(400, "Amount requested must be greater than zero.", "INVALID_AMOUNT");
  }
  const normalizedWhole = whole.replace(/^0+(?=\d)/, "") || "0";
  return `${normalizedWhole}.${frac.padEnd(2, "0")}`;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function parseDueDate(raw: unknown): Date {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      throw new AppError(400, "Invalid review due date.", "INVALID_DUE_DATE");
    }
    return raw;
  }
  if (typeof raw !== "string" || !raw.trim()) {
    throw new AppError(400, "Review due date is required.", "INVALID_DUE_DATE");
  }
  const trimmed = raw.trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T23:59:59.000Z`
    : trimmed;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, "Invalid review due date format.", "INVALID_DUE_DATE");
  }
  return date;
}

type DbExecutor = Pick<AppDatabase, "select" | "insert" | "update" | "delete" | "execute">;

export async function appendTimelineEvent(
  tx: DbExecutor,
  input: {
    applicationId: number;
    actorId: number;
    eventType: TimelineEventType;
    oldStatus?: ApplicationStatus | null;
    newStatus?: ApplicationStatus | null;
    targetUserId?: number | null;
    comment?: string | null;
    metadata?: Record<string, unknown> | null;
  },
) {
  await tx.insert(timelineEvents).values({
    applicationId: input.applicationId,
    actorId: input.actorId,
    eventType: input.eventType,
    oldStatus: input.oldStatus ?? null,
    newStatus: input.newStatus ?? null,
    targetUserId: input.targetUserId ?? null,
    comment: input.comment ?? null,
    metadata: input.metadata ?? null,
  });
}

export async function countActiveAssignmentsForReviewer(
  tx: DbExecutor,
  reviewerId: number,
): Promise<number> {
  const result = await tx
    .select({ activeCount: count() })
    .from(assignments)
    .innerJoin(applications, eq(assignments.applicationId, applications.id))
    .leftJoin(
      reviews,
      and(
        eq(reviews.applicationId, assignments.applicationId),
        eq(reviews.reviewerId, assignments.reviewerId),
      ),
    )
    .where(
      and(
        eq(assignments.reviewerId, reviewerId),
        isNull(applications.archivedAt),
        sql`(${reviews.status} IS NULL OR ${reviews.status} <> 'COMPLETED')`,
      ),
    );
  return Number(result[0]?.activeCount ?? 0);
}

export async function assignReviewerInTx(
  tx: DbExecutor,
  input: {
    applicationId: number;
    reviewerId: number;
    actorId: number;
    dueDate: Date;
  },
): Promise<{
  assignmentId: number;
  transitionedToAssigned: boolean;
}> {
  const [app] = await tx
    .select()
    .from(applications)
    .where(eq(applications.id, input.applicationId))
    .limit(1);

  if (!app) {
    throw new AppError(404, "Grant application not found.", "NOT_FOUND");
  }
  if (app.archivedAt) {
    throw new AppError(409, "Cannot assign reviewers to an archived application.", "ARCHIVED");
  }
  if (app.status === "DECIDED") {
    throw new AppError(409, "Cannot assign reviewers to an already decided application.", "ALREADY_DECIDED");
  }

  // Lock the reviewer row so concurrent assignment requests cannot race past MAX_ACTIVE_ASSIGNMENTS.
  const lockedReviewer = await tx.execute(
    sql`SELECT id, role, name FROM users WHERE id = ${input.reviewerId} FOR UPDATE`,
  );
  const reviewerRow = lockedReviewer.rows[0] as
    | { id: number; role: string; name: string }
    | undefined;

  if (!reviewerRow) {
    throw new AppError(404, "Reviewer account not found.", "REVIEWER_NOT_FOUND");
  }
  if (reviewerRow.role !== "REVIEWER") {
    throw new AppError(400, "Selected user is not a reviewer.", "INVALID_REVIEWER");
  }

  const [conflict] = await tx
    .select()
    .from(conflictsOfInterest)
    .where(
      and(
        eq(conflictsOfInterest.applicationId, input.applicationId),
        eq(conflictsOfInterest.reviewerId, input.reviewerId),
      ),
    )
    .limit(1);

  if (conflict) {
    throw new AppError(
      409,
      `Declared conflict of interest: ${conflict.reason}`,
      "CONFLICT_OF_INTEREST",
    );
  }

  const [existing] = await tx
    .select({ id: assignments.id })
    .from(assignments)
    .where(
      and(
        eq(assignments.applicationId, input.applicationId),
        eq(assignments.reviewerId, input.reviewerId),
      ),
    )
    .limit(1);

  if (existing) {
    throw new AppError(409, "Reviewer is already assigned to this application.", "ALREADY_ASSIGNED");
  }

  const activeCount = await countActiveAssignmentsForReviewer(tx, input.reviewerId);
  if (activeCount >= MAX_ACTIVE_ASSIGNMENTS) {
    throw new AppError(
      409,
      `Reviewer already has the limit of ${MAX_ACTIVE_ASSIGNMENTS} active assignments.`,
      "ASSIGNMENT_LIMIT_REACHED",
    );
  }

  const [created] = await tx
    .insert(assignments)
    .values({
      applicationId: input.applicationId,
      reviewerId: input.reviewerId,
      assignedById: input.actorId,
      dueDate: input.dueDate,
    })
    .returning();

  await appendTimelineEvent(tx, {
    applicationId: input.applicationId,
    actorId: input.actorId,
    eventType: "REVIEWER_ASSIGNED",
    targetUserId: input.reviewerId,
    metadata: { dueDate: input.dueDate.toISOString() },
  });

  let transitionedToAssigned = false;
  if (app.status === "SUBMITTED") {
    await tx
      .update(applications)
      .set({ status: "ASSIGNED", updatedAt: new Date() })
      .where(eq(applications.id, app.id));

    await appendTimelineEvent(tx, {
      applicationId: app.id,
      actorId: input.actorId,
      eventType: "STATUS_CHANGED",
      oldStatus: "SUBMITTED",
      newStatus: "ASSIGNED",
    });
    transitionedToAssigned = true;
  }

  return { assignmentId: created.id, transitionedToAssigned };
}

const VALID_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus | null> = {
  SUBMITTED: "ASSIGNED",
  ASSIGNED: "UNDER_REVIEW",
  UNDER_REVIEW: "DECIDED",
  DECIDED: null,
};

export async function transitionApplicationStatusInTx(
  tx: DbExecutor,
  input: {
    applicationId: number;
    actorId: number;
    targetStatus: ApplicationStatus;
    decisionOutcome?: DecisionOutcome | null;
    decisionNotes?: string | null;
  },
) {
  const [app] = await tx
    .select()
    .from(applications)
    .where(eq(applications.id, input.applicationId))
    .limit(1);

  if (!app) {
    throw new AppError(404, "Grant application not found.", "NOT_FOUND");
  }
  if (app.archivedAt) {
    throw new AppError(409, "Archived applications must be restored before changing status.", "ARCHIVED");
  }
  if (app.status === input.targetStatus) {
    throw new AppError(400, `Application is already in ${app.status} status.`, "INVALID_TRANSITION");
  }

  const expectedNext = VALID_TRANSITIONS[app.status];
  if (expectedNext !== input.targetStatus) {
    if (app.status === "DECIDED") {
      throw new AppError(
        400,
        "Cannot change status after an application has reached Decided.",
        "INVALID_TRANSITION",
      );
    }
    throw new AppError(
      400,
      `Illegal status transition from ${app.status} to ${input.targetStatus}. Expected lifecycle order is Submitted -> Assigned -> Under Review -> Decided (next valid status: ${expectedNext}).`,
      "INVALID_TRANSITION",
    );
  }

  if (input.targetStatus === "ASSIGNED") {
    const [{ assignmentTotal }] = await tx
      .select({ assignmentTotal: count() })
      .from(assignments)
      .where(eq(assignments.applicationId, app.id));
    if (Number(assignmentTotal) < 1) {
      throw new AppError(
        400,
        "Cannot move to Assigned without at least one assigned reviewer.",
        "MISSING_ASSIGNMENT",
      );
    }
  }

  if (input.targetStatus === "DECIDED") {
    const [{ completedReviews }] = await tx
      .select({ completedReviews: count() })
      .from(reviews)
      .where(and(eq(reviews.applicationId, app.id), eq(reviews.status, "COMPLETED")));

    if (Number(completedReviews) < MIN_COMPLETED_REVIEWS_FOR_DECISION) {
      throw new AppError(
        409,
        `Cannot move to Decided: at least ${MIN_COMPLETED_REVIEWS_FOR_DECISION} completed reviews are required (currently ${completedReviews}).`,
        "INSUFFICIENT_REVIEWS",
      );
    }
  }

  const now = new Date();
  const [updated] = await tx
    .update(applications)
    .set({
      status: input.targetStatus,
      decisionOutcome: input.targetStatus === "DECIDED" ? (input.decisionOutcome ?? "FUNDED") : app.decisionOutcome,
      decisionNotes: input.targetStatus === "DECIDED" ? (input.decisionNotes?.trim() || null) : app.decisionNotes,
      decidedAt: input.targetStatus === "DECIDED" ? now : app.decidedAt,
      updatedAt: now,
    })
    .where(and(eq(applications.id, app.id), ne(applications.status, input.targetStatus)))
    .returning();

  await appendTimelineEvent(tx, {
    applicationId: app.id,
    actorId: input.actorId,
    eventType: "STATUS_CHANGED",
    oldStatus: app.status,
    newStatus: input.targetStatus,
    comment:
      input.targetStatus === "DECIDED"
        ? `Decision: ${input.decisionOutcome ?? "FUNDED"}${input.decisionNotes?.trim() ? ` — ${input.decisionNotes.trim()}` : ""}`
        : null,
  });

  return updated;
}
