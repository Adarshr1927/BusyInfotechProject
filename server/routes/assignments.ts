import { Router } from "express";
import { z } from "zod";
import { Assignment } from "../models/Assignment.js";
import { Review } from "../models/Review.js";
import { ensureSeeded } from "../seed.js";
import {
  appendTimelineEvent,
  assertObjectId,
  parseDueDate,
  recountActiveAssignments,
} from "../lib/domain.js";
import { AppError, asyncHandler, requireAuth, type AuthedRequest } from "../lib/http.js";

const updateDueDateSchema = z.object({
  dueDate: z.string().trim().min(1, "Due date is required."),
});

export const assignmentsRouter = Router();

assignmentsRouter.patch(
  "/:id",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const assignmentId = assertObjectId(String(req.params.id), "assignment ID");

    const parsed = updateDueDateSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid due date.",
        "VALIDATION_ERROR",
      );
    }

    const nextDueDate = parseDueDate(parsed.data.dueDate);
    const existing = await Assignment.findById(assignmentId);
    if (!existing) {
      throw new AppError(404, "Reviewer assignment not found.", "NOT_FOUND");
    }

    if (existing.reviewStatus === "COMPLETED") {
      throw new AppError(
        409,
        "Cannot change due date after the review has been completed.",
        "REVIEW_COMPLETED",
      );
    }

    const previousDueDate = existing.dueDate;
    existing.dueDate = nextDueDate;
    existing.dismissedAt = null;
    existing.dismissedForDueDate = null;
    await existing.save();

    await appendTimelineEvent({
      applicationId: existing.applicationId,
      actorId: caller.id,
      eventType: "DUE_DATE_CHANGED",
      targetUserId: existing.reviewerId,
      comment: `Due date updated to ${nextDueDate.toISOString().slice(0, 10)}.`,
      metadata: {
        previousDueDate: previousDueDate.toISOString(),
        nextDueDate: nextDueDate.toISOString(),
      },
    });

    res.json({
      assignment: {
        id: String(existing._id),
        dueDate: existing.dueDate,
      },
    });
  }),
);

assignmentsRouter.delete(
  "/:id",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const assignmentId = assertObjectId(String(req.params.id), "assignment ID");

    const existing = await Assignment.findById(assignmentId);
    if (!existing) {
      throw new AppError(404, "Reviewer assignment not found.", "NOT_FOUND");
    }

    if (existing.reviewStatus === "COMPLETED") {
      throw new AppError(
        409,
        "Cannot remove assignment: reviewer has already completed their review.",
        "REVIEW_COMPLETED",
      );
    }

    await Review.deleteOne({
      applicationId: existing.applicationId,
      reviewerId: existing.reviewerId,
      status: "DRAFT",
    });

    await Assignment.deleteOne({ _id: existing._id });
    await recountActiveAssignments(existing.reviewerId);

    await appendTimelineEvent({
      applicationId: existing.applicationId,
      actorId: caller.id,
      eventType: "REVIEWER_REMOVED",
      targetUserId: existing.reviewerId,
      comment: "Reviewer assignment removed prior to completion.",
    });

    res.json({ ok: true });
  }),
);
