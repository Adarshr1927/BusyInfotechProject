import { Router } from "express";
import mongoose from "mongoose";
import { Application } from "../models/Application.js";
import { Assignment } from "../models/Assignment.js";
import { FundingRound } from "../models/FundingRound.js";
import { Review } from "../models/Review.js";
import { APPLICATION_STATUSES } from "../models/types.js";
import { ensureSeeded } from "../seed.js";
import { sumDecimalStrings } from "../lib/domain.js";
import { asyncHandler, requireAuth, type AuthedRequest } from "../lib/http.js";

function startOfUtcWeekMonday(date: Date): Date {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diff);
  return utc;
}

export const dashboardRouter = Router();

dashboardRouter.get(
  "/",
  requireAuth(),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();

    let assignedAppIds: mongoose.Types.ObjectId[] | null = null;
    if (caller.role === "REVIEWER") {
      const myAssignments = await Assignment.find({ reviewerId: caller.id })
        .select("applicationId")
        .lean();
      assignedAppIds = myAssignments.map((a) => a.applicationId);
    }

    const baseQuery: Record<string, unknown> = { archivedAt: null };
    if (assignedAppIds !== null) {
      baseQuery._id = { $in: assignedAppIds };
    }

    const scopedApps = await Application.find(baseQuery).lean();
    const scopedAppIds = scopedApps.map((a) => a._id);

    const openApps = scopedApps.filter((a) => a.status !== "DECIDED");
    const openApplications = openApps.length;

    const now = new Date();
    const overdueQuery: Record<string, unknown> = {
      applicationId: { $in: scopedAppIds },
      dueDate: { $lt: now },
      reviewStatus: { $ne: "COMPLETED" },
    };
    if (caller.role === "REVIEWER") {
      overdueQuery.reviewerId = caller.id;
    }
    const overdueAppIds = await Assignment.distinct("applicationId", overdueQuery);
    const overdueApplications = overdueAppIds.length;

    const completedCounts = await Review.aggregate<{
      _id: mongoose.Types.ObjectId;
      count: number;
    }>([
      {
        $match: {
          applicationId: { $in: openApps.map((a) => a._id) },
          status: "COMPLETED",
        },
      },
      { $group: { _id: "$applicationId", count: { $sum: 1 } } },
    ]);
    const readyForDecision = completedCounts.filter((c) => c.count >= 3).length;

    const currentMonthPrefix = now.toISOString().slice(0, 7);
    const monthAmounts = scopedApps
      .filter((a) => a.submissionDate.startsWith(currentMonthPrefix))
      .map((a) => a.amountRequested);
    const amountRequestedThisMonth = sumDecimalStrings(monthAmounts);

    const byStatus = APPLICATION_STATUSES.map((status) => {
      const matching = scopedApps.filter((a) => a.status === status);
      return {
        status,
        count: matching.length,
        totalAmount: sumDecimalStrings(matching.map((a) => a.amountRequested)),
      };
    });

    const rounds = await FundingRound.find().sort({ name: 1 }).lean();
    const byRound = rounds.map((round) => {
      const matching = scopedApps.filter(
        (a) => String(a.fundingRoundId) === String(round._id),
      );
      return {
        roundId: String(round._id),
        roundName: round.name,
        count: matching.length,
        totalAmount: sumDecimalStrings(matching.map((a) => a.amountRequested)),
        openCount: matching.filter((a) => a.status !== "DECIDED").length,
        decidedCount: matching.filter((a) => a.status === "DECIDED").length,
      };
    });

    const currentWeekMonday = startOfUtcWeekMonday(now);
    const oldestWeekMonday = new Date(currentWeekMonday);
    oldestWeekMonday.setUTCDate(oldestWeekMonday.getUTCDate() - 7 * 7);

    const weekCounts = new Map<string, number>();
    for (const app of scopedApps) {
      if (app.status !== "DECIDED" || !app.decidedAt) continue;
      const decidedDate = new Date(app.decidedAt);
      if (decidedDate < oldestWeekMonday) continue;
      const key = startOfUtcWeekMonday(decidedDate).toISOString().slice(0, 10);
      weekCounts.set(key, (weekCounts.get(key) ?? 0) + 1);
    }

    const decidedPerWeek = Array.from({ length: 8 }, (_, idx) => {
      const weekDate = new Date(oldestWeekMonday);
      weekDate.setUTCDate(weekDate.getUTCDate() + idx * 7);
      const key = weekDate.toISOString().slice(0, 10);
      const label = weekDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
      return {
        weekStart: key,
        label,
        count: weekCounts.get(key) ?? 0,
      };
    });

    res.json({
      headlines: {
        openApplications,
        overdueApplications,
        readyForDecision,
        amountRequestedThisMonth,
      },
      byStatus,
      byRound,
      decidedPerWeek,
    });
  }),
);
