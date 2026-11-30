import { Router } from "express";
import { Application } from "../models/Application.js";
import { Assignment } from "../models/Assignment.js";
import { FundingRound } from "../models/FundingRound.js";
import { User } from "../models/User.js";
import { ensureSeeded } from "../seed.js";
import { assertObjectId } from "../lib/domain.js";
import { AppError, asyncHandler, requireAuth } from "../lib/http.js";

export const alertsRouter = Router();

alertsRouter.get(
  "/",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (_req, res) => {
    await ensureSeeded();
    const now = new Date();

    const activeApps = await Application.find({ archivedAt: null })
      .select("organizationName fundingRoundId status")
      .lean();
    const activeAppMap = new Map(activeApps.map((a) => [String(a._id), a]));

    const overdueAssignments = await Assignment.find({
      applicationId: { $in: activeApps.map((a) => a._id) },
      dueDate: { $lt: now },
      reviewStatus: { $ne: "COMPLETED" },
    })
      .sort({ dueDate: 1 })
      .lean();

    const visibleAlerts = overdueAssignments.filter((a) => {
      if (!a.dismissedAt || !a.dismissedForDueDate) return true;
      return new Date(a.dismissedForDueDate).getTime() !== new Date(a.dueDate).getTime();
    });

    const roundIds = [...new Set(activeApps.map((a) => a.fundingRoundId))];
    const reviewerIds = [...new Set(visibleAlerts.map((a) => a.reviewerId))];

    const [rounds, reviewers] = await Promise.all([
      FundingRound.find({ _id: { $in: roundIds } }).select("name").lean(),
      User.find({ _id: { $in: reviewerIds } }).select("name email").lean(),
    ]);

    const roundMap = new Map(rounds.map((r) => [String(r._id), r.name]));
    const reviewerMap = new Map(reviewers.map((u) => [String(u._id), u]));

    const nowMs = now.getTime();
    res.json({
      count: visibleAlerts.length,
      alerts: visibleAlerts.map((a) => {
        const app = activeAppMap.get(String(a.applicationId))!;
        const reviewer = reviewerMap.get(String(a.reviewerId));
        return {
          assignmentId: String(a._id),
          applicationId: String(a.applicationId),
          organizationName: app.organizationName,
          fundingRoundName: roundMap.get(String(app.fundingRoundId)) ?? "",
          applicationStatus: app.status,
          reviewerId: String(a.reviewerId),
          reviewerName: reviewer?.name ?? "",
          reviewerEmail: reviewer?.email ?? "",
          dueDate: a.dueDate,
          reviewStatus: a.reviewStatus === "PENDING" ? null : a.reviewStatus,
          daysOverdue: Math.max(
            1,
            Math.floor((nowMs - new Date(a.dueDate).getTime()) / (24 * 60 * 60 * 1000)),
          ),
        };
      }),
    });
  }),
);

alertsRouter.post(
  "/:assignmentId/dismiss",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    await ensureSeeded();
    const assignmentId = assertObjectId(String(req.params.assignmentId), "assignment ID");

    const assignment = await Assignment.findById(assignmentId);
    if (!assignment) {
      throw new AppError(404, "Active overdue assignment not found.", "NOT_FOUND");
    }

    const app = await Application.findById(assignment.applicationId).select("archivedAt").lean();
    if (!app || app.archivedAt) {
      throw new AppError(404, "Active overdue assignment not found.", "NOT_FOUND");
    }

    if (assignment.reviewStatus === "COMPLETED") {
      throw new AppError(409, "Review is already completed.", "REVIEW_COMPLETED");
    }

    if (new Date(assignment.dueDate).getTime() >= Date.now()) {
      throw new AppError(400, "Cannot dismiss an alert that is not currently overdue.", "NOT_OVERDUE");
    }

    assignment.dismissedAt = new Date();
    assignment.dismissedForDueDate = assignment.dueDate;
    await assignment.save();

    res.json({ ok: true });
  }),
);
