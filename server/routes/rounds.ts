import { Router } from "express";
import { z } from "zod";
import { Application } from "../models/Application.js";
import { FundingRound } from "../models/FundingRound.js";
import { Review } from "../models/Review.js";
import { User } from "../models/User.js";
import { ensureSeeded } from "../seed.js";
import {
  assertObjectId,
  assignReviewer,
  decimalToString,
  parseDueDate,
} from "../lib/domain.js";
import { AppError, asyncHandler, requireAuth, type AuthedRequest } from "../lib/http.js";

const createRoundSchema = z.object({
  name: z.string().trim().min(2, "Round name must be at least 2 characters.").max(120),
  description: z.string().trim().max(500).optional(),
});

const bulkAssignSchema = z.object({
  reviewerIds: z.array(z.string().trim().min(1)).min(1, "Select at least one reviewer."),
  dueDate: z.string().trim().min(1, "Review due date is required."),
});

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const roundsRouter = Router();

roundsRouter.get(
  "/",
  requireAuth(),
  asyncHandler(async (_req, res) => {
    await ensureSeeded();
    const rounds = await FundingRound.find().sort({ name: 1 }).lean();
    res.json({
      rounds: rounds.map((r) => ({
        id: String(r._id),
        name: r.name,
        description: r.description ?? null,
        createdAt: r.createdAt,
      })),
    });
  }),
);

roundsRouter.post(
  "/",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    await ensureSeeded();
    const parsed = createRoundSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid round details.",
        "VALIDATION_ERROR",
      );
    }

    const existing = await FundingRound.findOne({ name: parsed.data.name }).lean();
    if (existing) {
      throw new AppError(409, "A funding round with that name already exists.", "DUPLICATE_ROUND");
    }

    const created = await FundingRound.create({
      name: parsed.data.name,
      description: parsed.data.description || null,
    });

    res.status(201).json({
      round: {
        id: String(created._id),
        name: created.name,
        description: created.description ?? null,
        createdAt: created.createdAt,
      },
    });
  }),
);

roundsRouter.post(
  "/:id/bulk-assign",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const roundId = assertObjectId(String(req.params.id), "funding round ID");

    const parsed = bulkAssignSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid bulk assignment request.",
        "VALIDATION_ERROR",
      );
    }

    const uniqueReviewerIds = [...new Set(parsed.data.reviewerIds)];
    const dueDate = parseDueDate(parsed.data.dueDate);

    const round = await FundingRound.findById(roundId).lean();
    if (!round) {
      throw new AppError(404, "Funding round not found.", "NOT_FOUND");
    }

    const roundApps = await Application.find({
      fundingRoundId: roundId,
      archivedAt: null,
    })
      .select("organizationName")
      .sort({ _id: 1 })
      .lean();

    const reviewers = await User.find({ _id: { $in: uniqueReviewerIds } })
      .select("name")
      .lean();
    const reviewerMap = new Map(reviewers.map((u) => [String(u._id), u.name]));

    const results: Array<{
      applicationId: string;
      organizationName: string;
      reviewerId: string;
      reviewerName: string;
      status: "SUCCEEDED" | "REFUSED";
      reason: string;
    }> = [];

    for (const app of roundApps) {
      for (const reviewerId of uniqueReviewerIds) {
        const reviewerName = reviewerMap.get(reviewerId) ?? `Reviewer ${reviewerId}`;
        try {
          const outcome = await assignReviewer({
            applicationId: String(app._id),
            reviewerId,
            actorId: caller.id,
            dueDate,
          });
          results.push({
            applicationId: String(app._id),
            organizationName: app.organizationName,
            reviewerId,
            reviewerName,
            status: "SUCCEEDED",
            reason: outcome.transitionedToAssigned
              ? "Assigned (status moved to Assigned)"
              : "Assigned",
          });
        } catch (err) {
          const reason =
            err instanceof AppError
              ? err.message
              : "Unexpected error while assigning reviewer.";
          results.push({
            applicationId: String(app._id),
            organizationName: app.organizationName,
            reviewerId,
            reviewerName,
            status: "REFUSED",
            reason,
          });
        }
      }
    }

    const succeededCount = results.filter((r) => r.status === "SUCCEEDED").length;
    res.json({
      round: { id: String(round._id), name: round.name },
      totalAttempts: results.length,
      succeededCount,
      refusedCount: results.length - succeededCount,
      results,
    });
  }),
);

roundsRouter.get(
  "/:id/export-csv",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    await ensureSeeded();
    const roundId = assertObjectId(String(req.params.id), "funding round ID");

    const round = await FundingRound.findById(roundId).lean();
    if (!round) {
      throw new AppError(404, "Funding round not found.", "NOT_FOUND");
    }

    const roundApps = await Application.find({
      fundingRoundId: roundId,
      archivedAt: null,
    })
      .sort({ _id: 1 })
      .lean();

    const appMap = new Map(roundApps.map((a) => [String(a._id), a]));
    const completedReviews = await Review.find({
      applicationId: { $in: roundApps.map((a) => a._id) },
      status: "COMPLETED",
    })
      .sort({ applicationId: 1, completedAt: 1 })
      .lean();

    const reviewerIds = [...new Set(completedReviews.map((r) => r.reviewerId))];
    const reviewers = await User.find({ _id: { $in: reviewerIds } }).select("name email").lean();
    const reviewerMap = new Map(reviewers.map((u) => [String(u._id), u]));

    const header = [
      "Application ID",
      "Organization Name",
      "Contact Email",
      "Funding Round",
      "Amount Requested",
      "Application Status",
      "Decision Outcome",
      "Reviewer Name",
      "Reviewer Email",
      "Impact Score",
      "Feasibility Score",
      "Budget Justification Score",
      "Average Score",
      "Comments",
      "Completed At",
    ];

    const lines = [header.map(escapeCsvCell).join(",")];
    for (const rev of completedReviews) {
      const app = appMap.get(String(rev.applicationId));
      const reviewer = reviewerMap.get(String(rev.reviewerId));
      if (!app) continue;
      const avg = (
        (rev.impactScore + rev.feasibilityScore + rev.budgetJustificationScore) /
        3
      ).toFixed(2);
      lines.push(
        [
          String(app._id),
          app.organizationName,
          app.contactEmail,
          round.name,
          decimalToString(app.amountRequested),
          app.status,
          app.decisionOutcome ?? "",
          reviewer?.name ?? "",
          reviewer?.email ?? "",
          rev.impactScore,
          rev.feasibilityScore,
          rev.budgetJustificationScore,
          avg,
          rev.comments,
          rev.completedAt ? new Date(rev.completedAt).toISOString() : "",
        ]
          .map(escapeCsvCell)
          .join(","),
      );
    }

    const slug = round.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="reviews-${slug || String(round._id)}.csv"`,
    );
    res.status(200).send(lines.join("\r\n"));
  }),
);
