import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Application } from "../models/Application.js";
import { Assignment } from "../models/Assignment.js";
import { ConflictOfInterest } from "../models/ConflictOfInterest.js";
import { FundingRound } from "../models/FundingRound.js";
import { Review } from "../models/Review.js";
import { TimelineEvent } from "../models/TimelineEvent.js";
import { User } from "../models/User.js";
import {
  APPLICATION_STATUSES,
  DECISION_OUTCOMES,
  type ApplicationStatus,
} from "../models/types.js";
import { ensureSeeded } from "../seed.js";
import {
  appendTimelineEvent,
  assertObjectId,
  assignReviewer,
  decimalToString,
  isValidIsoDate,
  parseDecimalAmount,
  parseDueDate,
  recountActiveAssignments,
  transitionApplicationStatus,
} from "../lib/domain.js";
import { AppError, asyncHandler, requireAuth, type AuthedRequest } from "../lib/http.js";

const createApplicationSchema = z.object({
  organizationName: z.string().trim().min(2, "Applicant organization name is required.").max(200),
  contactEmail: z.string().trim().email("Valid contact email is required.").max(255),
  fundingRoundId: z.string().trim().min(1, "Funding round is required."),
  amountRequested: z.union([z.string(), z.number()]),
  submissionDate: z.string().trim(),
  ownerId: z.string().trim().optional(),
});

const updateApplicationSchema = z.object({
  organizationName: z.string().trim().min(2).max(200).optional(),
  contactEmail: z.string().trim().email().max(255).optional(),
  fundingRoundId: z.string().trim().min(1).optional(),
  amountRequested: z.union([z.string(), z.number()]).optional(),
  submissionDate: z.string().trim().optional(),
  ownerId: z.string().trim().min(1).optional(),
});

const statusSchema = z.object({
  status: z.enum(APPLICATION_STATUSES),
  decisionOutcome: z.enum(DECISION_OUTCOMES).optional().nullable(),
  decisionNotes: z.string().trim().max(2000).optional().nullable(),
});

const commentSchema = z.object({
  comment: z.string().trim().min(1, "Comment cannot be empty.").max(2000),
});

const assignSchema = z.object({
  reviewerId: z.string().trim().min(1, "Reviewer is required."),
  dueDate: z.string().trim().min(1, "Review due date is required."),
});

const reviewSchema = z.object({
  impactScore: z.coerce.number().int().min(1).max(5),
  feasibilityScore: z.coerce.number().int().min(1).max(5),
  budgetJustificationScore: z.coerce.number().int().min(1).max(5),
  comments: z.string().trim().max(5000).default(""),
  action: z.enum(["DRAFT", "COMPLETE"]),
});

const conflictSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Please provide a short reason for the conflict of interest.")
    .max(1000),
});

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const applicationsRouter = Router();

applicationsRouter.get(
  "/",
  requireAuth(),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const roundIdParam = typeof req.query.roundId === "string" ? req.query.roundId.trim() : "";
    const statusParam = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const ownerIdParam = typeof req.query.ownerId === "string" ? req.query.ownerId.trim() : "";
    const overdueParam = req.query.overdue === "true";
    const archivedParam =
      typeof req.query.archived === "string" ? req.query.archived : "exclude";
    const sortBy = typeof req.query.sortBy === "string" ? req.query.sortBy : "submissionDate";
    const sortDir = req.query.sortDir === "asc" ? 1 : -1;
    const page = Math.max(
      1,
      Number.parseInt(typeof req.query.page === "string" ? req.query.page : "1", 10) || 1,
    );
    const pageSize = Math.min(
      50,
      Math.max(
        1,
        Number.parseInt(typeof req.query.pageSize === "string" ? req.query.pageSize : "10", 10) ||
          10,
      ),
    );

    const matchStage: Record<string, unknown> = {};

    if (caller.role === "REVIEWER") {
      matchStage.archivedAt = null;
      const myAssignments = await Assignment.find({ reviewerId: caller.id })
        .select("applicationId")
        .lean();
      matchStage._id = { $in: myAssignments.map((a) => a.applicationId) };
    } else {
      if (archivedParam === "only") {
        matchStage.archivedAt = { $ne: null };
      } else if (archivedParam !== "include") {
        matchStage.archivedAt = null;
      }
    }

    if (q) {
      const regex = new RegExp(escapeRegex(q), "i");
      matchStage.$or = [{ organizationName: regex }, { contactEmail: regex }];
    }

    if (roundIdParam && mongoose.Types.ObjectId.isValid(roundIdParam)) {
      matchStage.fundingRoundId = new mongoose.Types.ObjectId(roundIdParam);
    }

    if (statusParam && (APPLICATION_STATUSES as readonly string[]).includes(statusParam)) {
      matchStage.status = statusParam as ApplicationStatus;
    }

    if (ownerIdParam && mongoose.Types.ObjectId.isValid(ownerIdParam)) {
      matchStage.ownerId = new mongoose.Types.ObjectId(ownerIdParam);
    }

    const now = new Date();
    const callerObjectId = new mongoose.Types.ObjectId(caller.id);

    const pipeline: mongoose.PipelineStage[] = [
      { $match: matchStage },
      {
        $lookup: {
          from: "assignments",
          localField: "_id",
          foreignField: "applicationId",
          as: "assignments",
        },
      },
      {
        $lookup: {
          from: "reviews",
          localField: "_id",
          foreignField: "applicationId",
          as: "reviews",
        },
      },
      {
        $addFields: {
          completedReviewsCount: {
            $size: {
              $filter: {
                input: "$reviews",
                as: "r",
                cond: { $eq: ["$$r.status", "COMPLETED"] },
              },
            },
          },
          assignedCount: { $size: "$assignments" },
          overdueCount: {
            $size: {
              $filter: {
                input: "$assignments",
                as: "a",
                cond: {
                  $and: [
                    { $lt: ["$$a.dueDate", now] },
                    { $ne: ["$$a.reviewStatus", "COMPLETED"] },
                  ],
                },
              },
            },
          },
          myOverdueCount:
            caller.role === "REVIEWER"
              ? {
                  $size: {
                    $filter: {
                      input: "$assignments",
                      as: "a",
                      cond: {
                        $and: [
                          { $eq: ["$$a.reviewerId", callerObjectId] },
                          { $lt: ["$$a.dueDate", now] },
                          { $ne: ["$$a.reviewStatus", "COMPLETED"] },
                        ],
                      },
                    },
                  },
                }
              : 0,
          statusRank: {
            $switch: {
              branches: [
                { case: { $eq: ["$status", "SUBMITTED"] }, then: 1 },
                { case: { $eq: ["$status", "ASSIGNED"] }, then: 2 },
                { case: { $eq: ["$status", "UNDER_REVIEW"] }, then: 3 },
                { case: { $eq: ["$status", "DECIDED"] }, then: 4 },
              ],
              default: 5,
            },
          },
        },
      },
    ];

    if (overdueParam) {
      pipeline.push({
        $match:
          caller.role === "REVIEWER"
            ? { myOverdueCount: { $gt: 0 } }
            : { overdueCount: { $gt: 0 } },
      });
    }

    const sortField: Record<string, 1 | -1> =
      sortBy === "amountRequested"
        ? { amountRequested: sortDir, _id: -1 }
        : sortBy === "status"
          ? { statusRank: sortDir, _id: -1 }
          : { submissionDate: sortDir, _id: -1 };

    pipeline.push(
      { $sort: sortField },
      {
        $facet: {
          metadata: [{ $count: "total" }],
          items: [
            { $skip: (page - 1) * pageSize },
            { $limit: pageSize },
            {
              $lookup: {
                from: "fundingrounds",
                localField: "fundingRoundId",
                foreignField: "_id",
                as: "round",
              },
            },
            {
              $lookup: {
                from: "users",
                localField: "ownerId",
                foreignField: "_id",
                as: "owner",
              },
            },
          ],
        },
      },
    );

    const [result] = await Application.aggregate(pipeline);
    const total = Number(result?.metadata?.[0]?.total ?? 0);
    const rawItems = (result?.items ?? []) as Array<
      Record<string, unknown> & {
        _id: mongoose.Types.ObjectId;
        fundingRoundId: mongoose.Types.ObjectId;
        ownerId: mongoose.Types.ObjectId;
        amountRequested: mongoose.Types.Decimal128;
        round?: Array<{ name: string }>;
        owner?: Array<{ name: string }>;
        assignments?: Array<{
          reviewerId: mongoose.Types.ObjectId;
          dueDate: Date;
          reviewStatus: string;
        }>;
      }
    >;

    const items = rawItems.map((doc) => {
      const myAssign =
        caller.role === "REVIEWER"
          ? doc.assignments?.find((a) => String(a.reviewerId) === caller.id)
          : undefined;
      return {
        id: String(doc._id),
        organizationName: doc.organizationName,
        contactEmail: doc.contactEmail,
        fundingRoundId: String(doc.fundingRoundId),
        fundingRoundName: doc.round?.[0]?.name ?? "",
        amountRequested: decimalToString(doc.amountRequested),
        submissionDate: doc.submissionDate,
        ownerId: String(doc.ownerId),
        ownerName: doc.owner?.[0]?.name ?? "",
        status: doc.status,
        decisionOutcome: doc.decisionOutcome ?? null,
        decidedAt: doc.decidedAt ?? null,
        archivedAt: doc.archivedAt ?? null,
        createdAt: doc.createdAt,
        completedReviewsCount: doc.completedReviewsCount ?? 0,
        assignedCount: doc.assignedCount ?? 0,
        overdueCount: doc.overdueCount ?? 0,
        myReviewStatus:
          myAssign && myAssign.reviewStatus !== "PENDING" ? myAssign.reviewStatus : null,
        myDueDate: myAssign ? new Date(myAssign.dueDate).toISOString() : null,
      };
    });

    res.json({
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  }),
);

applicationsRouter.post(
  "/",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();

    const parsed = createApplicationSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid application data.",
        "VALIDATION_ERROR",
      );
    }

    const roundId = assertObjectId(parsed.data.fundingRoundId, "funding round ID");
    const ownerId = parsed.data.ownerId
      ? assertObjectId(parsed.data.ownerId, "owner ID")
      : assertObjectId(caller.id, "owner ID");

    const amountRequested = parseDecimalAmount(parsed.data.amountRequested);
    if (!isValidIsoDate(parsed.data.submissionDate)) {
      throw new AppError(400, "Submission date must be a valid YYYY-MM-DD date.", "INVALID_DATE");
    }

    const [round, owner] = await Promise.all([
      FundingRound.findById(roundId).lean(),
      User.findById(ownerId).select("role").lean(),
    ]);

    if (!round) {
      throw new AppError(404, "Selected funding round was not found.", "ROUND_NOT_FOUND");
    }
    if (!owner || owner.role !== "PROGRAM_OFFICER") {
      throw new AppError(400, "Owning user must be a program officer.", "INVALID_OWNER");
    }

    const created = await Application.create({
      organizationName: parsed.data.organizationName,
      contactEmail: parsed.data.contactEmail.toLowerCase(),
      fundingRoundId: roundId,
      amountRequested: mongoose.Types.Decimal128.fromString(amountRequested),
      submissionDate: parsed.data.submissionDate,
      ownerId,
      status: "SUBMITTED",
    });

    await appendTimelineEvent({
      applicationId: created._id,
      actorId: caller.id,
      eventType: "APPLICATION_CREATED",
      newStatus: "SUBMITTED",
      comment: `Created for ${round.name} requesting $${amountRequested}.`,
    });

    res.status(201).json({
      application: {
        id: String(created._id),
        organizationName: created.organizationName,
        contactEmail: created.contactEmail,
        fundingRoundId: String(created.fundingRoundId),
        amountRequested: decimalToString(created.amountRequested),
        submissionDate: created.submissionDate,
        ownerId: String(created.ownerId),
        status: created.status,
      },
    });
  }),
);

applicationsRouter.get(
  "/:id",
  requireAuth(),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const appId = assertObjectId(String(req.params.id), "application ID");

    const app = await Application.findById(appId).lean();
    if (!app) {
      throw new AppError(404, "Grant application not found.", "NOT_FOUND");
    }

    if (caller.role === "REVIEWER") {
      if (app.archivedAt) {
        throw new AppError(
          403,
          "Forbidden: you do not have access to this application.",
          "FORBIDDEN",
        );
      }
      const myAssignment = await Assignment.findOne({
        applicationId: appId,
        reviewerId: caller.id,
      }).lean();
      if (!myAssignment) {
        throw new AppError(
          403,
          "Forbidden: you are only permitted to view applications assigned to you.",
          "FORBIDDEN",
        );
      }
    }

    const [round, owner, assignmentRows, completedReviewRows, myReviewDoc, conflictRows, timelineRows] =
      await Promise.all([
        FundingRound.findById(app.fundingRoundId).select("name").lean(),
        User.findById(app.ownerId).select("name email").lean(),
        Assignment.find({ applicationId: appId }).sort({ createdAt: 1 }).lean(),
        Review.find({ applicationId: appId, status: "COMPLETED" }).sort({ completedAt: 1 }).lean(),
        caller.role === "REVIEWER"
          ? Review.findOne({ applicationId: appId, reviewerId: caller.id }).lean()
          : Promise.resolve(null),
        ConflictOfInterest.find({ applicationId: appId }).sort({ createdAt: -1 }).lean(),
        TimelineEvent.find({ applicationId: appId }).sort({ createdAt: -1, _id: -1 }).lean(),
      ]);

    const userIds = new Set<string>();
    for (const a of assignmentRows) userIds.add(String(a.reviewerId));
    for (const r of completedReviewRows) userIds.add(String(r.reviewerId));
    for (const c of conflictRows) userIds.add(String(c.reviewerId));
    for (const t of timelineRows) {
      userIds.add(String(t.actorId));
      if (t.targetUserId) userIds.add(String(t.targetUserId));
    }

    const relatedUsers = await User.find({ _id: { $in: [...userIds] } })
      .select("name email role")
      .lean();
    const userMap = new Map(relatedUsers.map((u) => [String(u._id), u]));

    const nowMs = Date.now();
    res.json({
      application: {
        id: String(app._id),
        organizationName: app.organizationName,
        contactEmail: app.contactEmail,
        fundingRoundId: String(app.fundingRoundId),
        fundingRoundName: round?.name ?? "",
        amountRequested: decimalToString(app.amountRequested),
        submissionDate: app.submissionDate,
        ownerId: String(app.ownerId),
        ownerName: owner?.name ?? "",
        ownerEmail: owner?.email ?? "",
        status: app.status,
        decisionOutcome: app.decisionOutcome ?? null,
        decisionNotes: app.decisionNotes ?? null,
        decidedAt: app.decidedAt ?? null,
        archivedAt: app.archivedAt ?? null,
        createdAt: app.createdAt,
        updatedAt: app.updatedAt,
      },
      assignments: assignmentRows.map((a) => {
        const rev = userMap.get(String(a.reviewerId));
        return {
          id: String(a._id),
          reviewerId: String(a.reviewerId),
          reviewerName: rev?.name ?? "",
          reviewerEmail: rev?.email ?? "",
          dueDate: a.dueDate,
          reviewStatus: a.reviewStatus === "PENDING" ? null : a.reviewStatus,
          isOverdue:
            a.reviewStatus !== "COMPLETED" && new Date(a.dueDate).getTime() < nowMs,
        };
      }),
      completedReviews: completedReviewRows.map((r) => {
        const rev = userMap.get(String(r.reviewerId));
        return {
          id: String(r._id),
          reviewerId: String(r.reviewerId),
          reviewerName: rev?.name ?? "",
          impactScore: r.impactScore,
          feasibilityScore: r.feasibilityScore,
          budgetJustificationScore: r.budgetJustificationScore,
          averageScore: Number(
            ((r.impactScore + r.feasibilityScore + r.budgetJustificationScore) / 3).toFixed(2),
          ),
          comments: r.comments,
          status: r.status,
          completedAt: r.completedAt,
        };
      }),
      myReview: myReviewDoc
        ? {
            id: String(myReviewDoc._id),
            impactScore: myReviewDoc.impactScore,
            feasibilityScore: myReviewDoc.feasibilityScore,
            budgetJustificationScore: myReviewDoc.budgetJustificationScore,
            comments: myReviewDoc.comments,
            status: myReviewDoc.status,
            completedAt: myReviewDoc.completedAt ?? null,
          }
        : null,
      conflicts: (caller.role === "PROGRAM_OFFICER"
        ? conflictRows
        : conflictRows.filter((c) => String(c.reviewerId) === caller.id)
      ).map((c) => ({
        id: String(c._id),
        reviewerId: String(c.reviewerId),
        reviewerName: userMap.get(String(c.reviewerId))?.name ?? "",
        reason: c.reason,
        createdAt: c.createdAt,
      })),
      timeline: timelineRows.map((t) => {
        const actor = userMap.get(String(t.actorId));
        return {
          id: String(t._id),
          eventType: t.eventType,
          oldStatus: t.oldStatus ?? null,
          newStatus: t.newStatus ?? null,
          comment: t.comment ?? null,
          createdAt: t.createdAt,
          actorId: String(t.actorId),
          actorName: actor?.name ?? "",
          actorRole: actor?.role ?? "",
          targetUserName: t.targetUserId
            ? (userMap.get(String(t.targetUserId))?.name ?? null)
            : null,
        };
      }),
    });
  }),
);

applicationsRouter.patch(
  "/:id",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const appId = assertObjectId(String(req.params.id), "application ID");

    const parsed = updateApplicationSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid update fields.",
        "VALIDATION_ERROR",
      );
    }

    const app = await Application.findById(appId);
    if (!app) {
      throw new AppError(404, "Grant application not found.", "NOT_FOUND");
    }

    const changedFields: string[] = [];
    if (
      parsed.data.organizationName !== undefined &&
      parsed.data.organizationName !== app.organizationName
    ) {
      app.organizationName = parsed.data.organizationName;
      changedFields.push("organizationName");
    }
    if (
      parsed.data.contactEmail !== undefined &&
      parsed.data.contactEmail.toLowerCase() !== app.contactEmail
    ) {
      app.contactEmail = parsed.data.contactEmail.toLowerCase();
      changedFields.push("contactEmail");
    }
    if (
      parsed.data.fundingRoundId !== undefined &&
      parsed.data.fundingRoundId !== String(app.fundingRoundId)
    ) {
      const roundId = assertObjectId(parsed.data.fundingRoundId, "funding round ID");
      const round = await FundingRound.findById(roundId).lean();
      if (!round) throw new AppError(404, "Selected funding round was not found.", "ROUND_NOT_FOUND");
      app.fundingRoundId = roundId;
      changedFields.push("fundingRound");
    }
    if (parsed.data.amountRequested !== undefined) {
      const nextAmount = parseDecimalAmount(parsed.data.amountRequested);
      if (nextAmount !== decimalToString(app.amountRequested)) {
        app.amountRequested = mongoose.Types.Decimal128.fromString(nextAmount);
        changedFields.push("amountRequested");
      }
    }
    if (
      parsed.data.submissionDate !== undefined &&
      parsed.data.submissionDate !== app.submissionDate
    ) {
      if (!isValidIsoDate(parsed.data.submissionDate)) {
        throw new AppError(400, "Submission date must be YYYY-MM-DD.", "INVALID_DATE");
      }
      app.submissionDate = parsed.data.submissionDate;
      changedFields.push("submissionDate");
    }
    if (parsed.data.ownerId !== undefined && parsed.data.ownerId !== String(app.ownerId)) {
      const ownerId = assertObjectId(parsed.data.ownerId, "owner ID");
      const owner = await User.findById(ownerId).select("role").lean();
      if (!owner || owner.role !== "PROGRAM_OFFICER") {
        throw new AppError(400, "Owning user must be a program officer.", "INVALID_OWNER");
      }
      app.ownerId = ownerId;
      changedFields.push("owner");
    }

    if (changedFields.length > 0) {
      await app.save();
      await appendTimelineEvent({
        applicationId: app._id,
        actorId: caller.id,
        eventType: "APPLICATION_UPDATED",
        comment: `Updated fields: ${changedFields.join(", ")}.`,
        metadata: { changedFields },
      });
    }

    res.json({
      application: {
        id: String(app._id),
        organizationName: app.organizationName,
        contactEmail: app.contactEmail,
        fundingRoundId: String(app.fundingRoundId),
        amountRequested: decimalToString(app.amountRequested),
        submissionDate: app.submissionDate,
        ownerId: String(app.ownerId),
        status: app.status,
      },
    });
  }),
);

applicationsRouter.post(
  "/:id/archive",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const appId = assertObjectId(String(req.params.id), "application ID");

    const app = await Application.findById(appId);
    if (!app) throw new AppError(404, "Grant application not found.", "NOT_FOUND");
    if (app.archivedAt) throw new AppError(409, "Application is already archived.", "ALREADY_ARCHIVED");

    app.archivedAt = new Date();
    await app.save();

    const assignedReviewers = await Assignment.distinct("reviewerId", { applicationId: appId });
    await Promise.all(assignedReviewers.map((rid) => recountActiveAssignments(rid)));

    await appendTimelineEvent({
      applicationId: app._id,
      actorId: caller.id,
      eventType: "APPLICATION_ARCHIVED",
      comment: "Application archived from active views.",
    });

    res.json({ application: { id: String(app._id), archivedAt: app.archivedAt } });
  }),
);

applicationsRouter.post(
  "/:id/restore",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const appId = assertObjectId(String(req.params.id), "application ID");

    const app = await Application.findById(appId);
    if (!app) throw new AppError(404, "Grant application not found.", "NOT_FOUND");
    if (!app.archivedAt) throw new AppError(409, "Application is not archived.", "NOT_ARCHIVED");

    app.archivedAt = null;
    await app.save();

    const assignedReviewers = await Assignment.distinct("reviewerId", { applicationId: appId });
    await Promise.all(assignedReviewers.map((rid) => recountActiveAssignments(rid)));

    await appendTimelineEvent({
      applicationId: app._id,
      actorId: caller.id,
      eventType: "APPLICATION_RESTORED",
      comment: "Application restored to active views.",
    });

    res.json({ application: { id: String(app._id), archivedAt: null } });
  }),
);

applicationsRouter.post(
  "/:id/status",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();

    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid status payload.",
        "VALIDATION_ERROR",
      );
    }

    const updated = await transitionApplicationStatus({
      applicationId: String(req.params.id),
      actorId: caller.id,
      targetStatus: parsed.data.status,
      decisionOutcome: parsed.data.decisionOutcome,
      decisionNotes: parsed.data.decisionNotes,
    });

    res.json({
      application: {
        id: String(updated._id),
        status: updated.status,
        decisionOutcome: updated.decisionOutcome,
        decidedAt: updated.decidedAt,
      },
    });
  }),
);

applicationsRouter.post(
  "/:id/comments",
  requireAuth(),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const appId = assertObjectId(String(req.params.id), "application ID");

    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid comment.",
        "VALIDATION_ERROR",
      );
    }

    const app = await Application.findById(appId).lean();
    if (!app) throw new AppError(404, "Grant application not found.", "NOT_FOUND");

    if (caller.role === "REVIEWER") {
      const assigned = await Assignment.findOne({
        applicationId: appId,
        reviewerId: caller.id,
      }).lean();
      if (!assigned || app.archivedAt) {
        throw new AppError(
          403,
          "Forbidden: you can only comment on applications assigned to you.",
          "FORBIDDEN",
        );
      }
    }

    await appendTimelineEvent({
      applicationId: appId,
      actorId: caller.id,
      eventType: "COMMENT_ADDED",
      comment: parsed.data.comment,
    });

    res.status(201).json({ ok: true });
  }),
);

applicationsRouter.post(
  "/:id/assignments",
  requireAuth(["PROGRAM_OFFICER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();

    const parsed = assignSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid assignment payload.",
        "VALIDATION_ERROR",
      );
    }

    const dueDate = parseDueDate(parsed.data.dueDate);
    const result = await assignReviewer({
      applicationId: String(req.params.id),
      reviewerId: parsed.data.reviewerId,
      actorId: caller.id,
      dueDate,
    });

    res.status(201).json(result);
  }),
);

applicationsRouter.put(
  "/:id/reviews",
  requireAuth(["REVIEWER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const appId = assertObjectId(String(req.params.id), "application ID");

    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid review scores.",
        "VALIDATION_ERROR",
      );
    }

    if (parsed.data.action === "COMPLETE" && !parsed.data.comments.trim()) {
      throw new AppError(
        400,
        "Written comments are required when completing a review.",
        "COMMENTS_REQUIRED",
      );
    }

    const app = await Application.findById(appId).lean();
    if (!app) throw new AppError(404, "Grant application not found.", "NOT_FOUND");
    if (app.archivedAt) throw new AppError(409, "Cannot review an archived application.", "ARCHIVED");

    const assignment = await Assignment.findOne({
      applicationId: appId,
      reviewerId: caller.id,
    });
    if (!assignment) {
      throw new AppError(403, "Forbidden: you are not assigned to review this application.", "NOT_ASSIGNED");
    }

    const conflict = await ConflictOfInterest.findOne({
      applicationId: appId,
      reviewerId: caller.id,
    }).lean();
    if (conflict) {
      throw new AppError(
        409,
        "Cannot submit a review after declaring a conflict of interest.",
        "CONFLICT_OF_INTEREST",
      );
    }

    const existing = await Review.findOne({
      applicationId: appId,
      reviewerId: caller.id,
    });
    if (existing?.status === "COMPLETED") {
      throw new AppError(
        409,
        "This review is already completed and can no longer be changed.",
        "REVIEW_LOCKED",
      );
    }

    const isComplete = parsed.data.action === "COMPLETE";
    const now = new Date();
    let saved;

    if (existing) {
      existing.impactScore = parsed.data.impactScore;
      existing.feasibilityScore = parsed.data.feasibilityScore;
      existing.budgetJustificationScore = parsed.data.budgetJustificationScore;
      existing.comments = parsed.data.comments;
      existing.status = isComplete ? "COMPLETED" : "DRAFT";
      existing.completedAt = isComplete ? now : null;
      saved = await existing.save();
    } else {
      saved = await Review.create({
        applicationId: appId,
        reviewerId: caller.id,
        impactScore: parsed.data.impactScore,
        feasibilityScore: parsed.data.feasibilityScore,
        budgetJustificationScore: parsed.data.budgetJustificationScore,
        comments: parsed.data.comments,
        status: isComplete ? "COMPLETED" : "DRAFT",
        completedAt: isComplete ? now : null,
      });
    }

    assignment.reviewStatus = isComplete ? "COMPLETED" : "DRAFT";
    await assignment.save();

    if (isComplete) {
      await recountActiveAssignments(caller.id);
      const avg = (
        (parsed.data.impactScore +
          parsed.data.feasibilityScore +
          parsed.data.budgetJustificationScore) /
        3
      ).toFixed(2);
      await appendTimelineEvent({
        applicationId: appId,
        actorId: caller.id,
        eventType: "REVIEW_COMPLETED",
        comment: `Completed evaluation (avg ${avg} / 5).`,
      });
    }

    res.json({
      review: {
        id: String(saved._id),
        impactScore: saved.impactScore,
        feasibilityScore: saved.feasibilityScore,
        budgetJustificationScore: saved.budgetJustificationScore,
        comments: saved.comments,
        status: saved.status,
        completedAt: saved.completedAt,
      },
    });
  }),
);

applicationsRouter.post(
  "/:id/conflicts",
  requireAuth(["REVIEWER"]),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();
    const appId = assertObjectId(String(req.params.id), "application ID");

    const parsed = conflictSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid conflict reason.",
        "VALIDATION_ERROR",
      );
    }

    const app = await Application.findById(appId).lean();
    if (!app || app.archivedAt) {
      throw new AppError(404, "Grant application not found.", "NOT_FOUND");
    }

    const assigned = await Assignment.findOne({
      applicationId: appId,
      reviewerId: caller.id,
    });
    if (!assigned) {
      throw new AppError(
        403,
        "Forbidden: you can only declare a conflict of interest on an application assigned to you.",
        "FORBIDDEN",
      );
    }

    const existingReview = await Review.findOne({
      applicationId: appId,
      reviewerId: caller.id,
    }).lean();
    if (existingReview?.status === "COMPLETED") {
      throw new AppError(
        409,
        "Cannot declare a conflict of interest after completing a review.",
        "REVIEW_COMPLETED",
      );
    }

    const existingConflict = await ConflictOfInterest.findOne({
      applicationId: appId,
      reviewerId: caller.id,
    }).lean();
    if (existingConflict) {
      throw new AppError(409, "Conflict of interest already declared.", "ALREADY_DECLARED");
    }

    const conflict = await ConflictOfInterest.create({
      applicationId: appId,
      reviewerId: caller.id,
      reason: parsed.data.reason,
    });

    await appendTimelineEvent({
      applicationId: appId,
      actorId: caller.id,
      eventType: "CONFLICT_DECLARED",
      comment: parsed.data.reason,
    });

    if (existingReview && existingReview.status === "DRAFT") {
      await Review.deleteOne({ _id: existingReview._id });
    }
    await Assignment.deleteOne({ _id: assigned._id });
    await recountActiveAssignments(caller.id);

    await appendTimelineEvent({
      applicationId: appId,
      actorId: caller.id,
      eventType: "REVIEWER_REMOVED",
      targetUserId: caller.id,
      comment: "Assignment withdrawn due to declared conflict of interest.",
    });

    res.status(201).json({
      conflict: {
        id: String(conflict._id),
        reason: conflict.reason,
        createdAt: conflict.createdAt,
      },
    });
  }),
);
