import mongoose from "mongoose";
import { Application } from "../models/Application.js";
import { Assignment } from "../models/Assignment.js";
import { ConflictOfInterest } from "../models/ConflictOfInterest.js";
import { Review } from "../models/Review.js";
import { TimelineEvent } from "../models/TimelineEvent.js";
import { User } from "../models/User.js";
import type {
  ApplicationStatus,
  DecisionOutcome,
  TimelineEventType,
} from "../models/types.js";
import { AppError } from "./http.js";

export const MAX_ACTIVE_ASSIGNMENTS = 5;
export const MIN_COMPLETED_REVIEWS_FOR_DECISION = 3;

export function assertObjectId(raw: string, label = "ID"): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(raw)) {
    throw new AppError(400, `Invalid ${label}.`, "INVALID_ID");
  }
  return new mongoose.Types.ObjectId(raw);
}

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

export function decimalToString(val: unknown): string {
  if (val === null || val === undefined) return "0.00";
  const str = String(val);
  const [whole, frac = ""] = str.split(".");
  return `${whole || "0"}.${frac.padEnd(2, "0").slice(0, 2)}`;
}

export function sumDecimalStrings(values: unknown[]): string {
  let cents = 0n;
  for (const val of values) {
    const str = decimalToString(val);
    const [whole, frac = "00"] = str.split(".");
    cents += BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0").slice(0, 2));
  }
  const whole = cents / 100n;
  const rem = cents % 100n;
  return `${whole}.${String(rem).padStart(2, "0")}`;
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

export async function appendTimelineEvent(input: {
  applicationId: mongoose.Types.ObjectId | string;
  actorId: mongoose.Types.ObjectId | string;
  eventType: TimelineEventType;
  oldStatus?: ApplicationStatus | null;
  newStatus?: ApplicationStatus | null;
  targetUserId?: mongoose.Types.ObjectId | string | null;
  comment?: string | null;
  metadata?: Record<string, unknown> | null;
}) {
  await TimelineEvent.create({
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

export async function recountActiveAssignments(
  reviewerId: mongoose.Types.ObjectId | string,
): Promise<number> {
  const activeApps = await Application.find({ archivedAt: null }).select("_id").lean();
  const activeAppIds = activeApps.map((a) => a._id);
  const count = await Assignment.countDocuments({
    reviewerId,
    applicationId: { $in: activeAppIds },
    reviewStatus: { $ne: "COMPLETED" },
  });
  await User.updateOne({ _id: reviewerId }, { $set: { activeAssignmentCount: count } });
  return count;
}

export async function assignReviewer(input: {
  applicationId: string;
  reviewerId: string;
  actorId: string;
  dueDate: Date;
}): Promise<{ assignmentId: string; transitionedToAssigned: boolean }> {
  const appObjectId = assertObjectId(input.applicationId, "application ID");
  const reviewerObjectId = assertObjectId(input.reviewerId, "reviewer ID");
  const actorObjectId = assertObjectId(input.actorId, "actor ID");

  const app = await Application.findById(appObjectId);
  if (!app) {
    throw new AppError(404, "Grant application not found.", "NOT_FOUND");
  }
  if (app.archivedAt) {
    throw new AppError(409, "Cannot assign reviewers to an archived application.", "ARCHIVED");
  }
  if (app.status === "DECIDED") {
    throw new AppError(
      409,
      "Cannot assign reviewers to an already decided application.",
      "ALREADY_DECIDED",
    );
  }

  const targetUser = await User.findById(reviewerObjectId).select("role activeAssignmentCount").lean();
  if (!targetUser) {
    throw new AppError(404, "Reviewer account not found.", "REVIEWER_NOT_FOUND");
  }
  if (targetUser.role !== "REVIEWER") {
    throw new AppError(400, "Selected user is not a reviewer.", "INVALID_REVIEWER");
  }

  const conflict = await ConflictOfInterest.findOne({
    applicationId: appObjectId,
    reviewerId: reviewerObjectId,
  }).lean();
  if (conflict) {
    throw new AppError(
      409,
      `Declared conflict of interest: ${conflict.reason}`,
      "CONFLICT_OF_INTEREST",
    );
  }

  const existingAssignment = await Assignment.findOne({
    applicationId: appObjectId,
    reviewerId: reviewerObjectId,
  }).lean();
  if (existingAssignment) {
    throw new AppError(409, "Reviewer is already assigned to this application.", "ALREADY_ASSIGNED");
  }

  // Atomic single-document guard ensuring concurrent requests never exceed MAX_ACTIVE_ASSIGNMENTS.
  const reserved = await User.findOneAndUpdate(
    {
      _id: reviewerObjectId,
      role: "REVIEWER",
      activeAssignmentCount: { $lt: MAX_ACTIVE_ASSIGNMENTS },
    },
    { $inc: { activeAssignmentCount: 1 } },
    { new: true },
  );
  if (!reserved) {
    throw new AppError(
      409,
      `Reviewer already has the limit of ${MAX_ACTIVE_ASSIGNMENTS} active assignments.`,
      "ASSIGNMENT_LIMIT_REACHED",
    );
  }

  let created;
  try {
    created = await Assignment.create({
      applicationId: appObjectId,
      reviewerId: reviewerObjectId,
      assignedById: actorObjectId,
      dueDate: input.dueDate,
      reviewStatus: "PENDING",
    });
  } catch (err: unknown) {
    await User.updateOne({ _id: reviewerObjectId }, { $inc: { activeAssignmentCount: -1 } });
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: number }).code === 11000
    ) {
      throw new AppError(409, "Reviewer is already assigned to this application.", "ALREADY_ASSIGNED");
    }
    throw err;
  }

  await appendTimelineEvent({
    applicationId: appObjectId,
    actorId: actorObjectId,
    eventType: "REVIEWER_ASSIGNED",
    targetUserId: reviewerObjectId,
    metadata: { dueDate: input.dueDate.toISOString() },
  });

  let transitionedToAssigned = false;
  if (app.status === "SUBMITTED") {
    app.status = "ASSIGNED";
    await app.save();
    await appendTimelineEvent({
      applicationId: appObjectId,
      actorId: actorObjectId,
      eventType: "STATUS_CHANGED",
      oldStatus: "SUBMITTED",
      newStatus: "ASSIGNED",
    });
    transitionedToAssigned = true;
  }

  return { assignmentId: String(created._id), transitionedToAssigned };
}

const VALID_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus | null> = {
  SUBMITTED: "ASSIGNED",
  ASSIGNED: "UNDER_REVIEW",
  UNDER_REVIEW: "DECIDED",
  DECIDED: null,
};

export async function transitionApplicationStatus(input: {
  applicationId: string;
  actorId: string;
  targetStatus: ApplicationStatus;
  decisionOutcome?: DecisionOutcome | null;
  decisionNotes?: string | null;
}) {
  const appObjectId = assertObjectId(input.applicationId, "application ID");
  const actorObjectId = assertObjectId(input.actorId, "actor ID");

  const app = await Application.findById(appObjectId);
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
    const assignmentCount = await Assignment.countDocuments({ applicationId: appObjectId });
    if (assignmentCount < 1) {
      throw new AppError(
        400,
        "Cannot move to Assigned without at least one assigned reviewer.",
        "MISSING_ASSIGNMENT",
      );
    }
  }

  if (input.targetStatus === "DECIDED") {
    const completedCount = await Review.countDocuments({
      applicationId: appObjectId,
      status: "COMPLETED",
    });
    if (completedCount < MIN_COMPLETED_REVIEWS_FOR_DECISION) {
      throw new AppError(
        409,
        `Cannot move to Decided: at least ${MIN_COMPLETED_REVIEWS_FOR_DECISION} completed reviews are required (currently ${completedCount}).`,
        "INSUFFICIENT_REVIEWS",
      );
    }
  }

  const oldStatus = app.status;
  app.status = input.targetStatus;
  if (input.targetStatus === "DECIDED") {
    app.decisionOutcome = input.decisionOutcome ?? "FUNDED";
    app.decisionNotes = input.decisionNotes?.trim() || null;
    app.decidedAt = new Date();
  }
  await app.save();

  await appendTimelineEvent({
    applicationId: appObjectId,
    actorId: actorObjectId,
    eventType: "STATUS_CHANGED",
    oldStatus,
    newStatus: input.targetStatus,
    comment:
      input.targetStatus === "DECIDED"
        ? `Decision: ${app.decisionOutcome}${app.decisionNotes ? ` — ${app.decisionNotes}` : ""}`
        : null,
  });

  return app;
}
