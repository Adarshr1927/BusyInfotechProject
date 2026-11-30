import { NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import {
  applications,
  assignments,
  conflictsOfInterest,
  fundingRounds,
  reviews,
  timelineEvents,
  users,
} from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { appendTimelineEvent, isValidIsoDate, parseDecimalAmount } from "@/lib/domain";

const updateApplicationSchema = z.object({
  organizationName: z.string().trim().min(2).max(200).optional(),
  contactEmail: z.string().trim().email().max(255).optional(),
  fundingRoundId: z.coerce.number().int().positive().optional(),
  amountRequested: z.union([z.string(), z.number()]).optional(),
  submissionDate: z.string().trim().optional(),
  ownerId: z.coerce.number().int().positive().optional(),
});

function parseId(raw: string): number {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, "Invalid application ID.", "INVALID_ID");
  }
  return id;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await requireAuth(request);
    await ensureSeeded();
    const db = await getDb();
    const { id: rawId } = await context.params;
    const appId = parseId(rawId);

    const [app] = await db
      .select({
        id: applications.id,
        organizationName: applications.organizationName,
        contactEmail: applications.contactEmail,
        fundingRoundId: applications.fundingRoundId,
        fundingRoundName: fundingRounds.name,
        amountRequested: applications.amountRequested,
        submissionDate: applications.submissionDate,
        ownerId: applications.ownerId,
        ownerName: users.name,
        ownerEmail: users.email,
        status: applications.status,
        decisionOutcome: applications.decisionOutcome,
        decisionNotes: applications.decisionNotes,
        decidedAt: applications.decidedAt,
        archivedAt: applications.archivedAt,
        createdAt: applications.createdAt,
        updatedAt: applications.updatedAt,
      })
      .from(applications)
      .innerJoin(fundingRounds, eq(applications.fundingRoundId, fundingRounds.id))
      .innerJoin(users, eq(applications.ownerId, users.id))
      .where(eq(applications.id, appId))
      .limit(1);

    if (!app) {
      throw new AppError(404, "Grant application not found.", "NOT_FOUND");
    }

    if (caller.role === "REVIEWER") {
      if (app.archivedAt) {
        throw new AppError(403, "Forbidden: you do not have access to this application.", "FORBIDDEN");
      }
      const [myAssignment] = await db
        .select({ id: assignments.id })
        .from(assignments)
        .where(and(eq(assignments.applicationId, appId), eq(assignments.reviewerId, caller.id)))
        .limit(1);
      if (!myAssignment) {
        throw new AppError(403, "Forbidden: you are only permitted to view applications assigned to you.", "FORBIDDEN");
      }
    }

    const assignmentRows = await db
      .select({
        id: assignments.id,
        reviewerId: assignments.reviewerId,
        reviewerName: users.name,
        reviewerEmail: users.email,
        dueDate: assignments.dueDate,
        dismissedAt: assignments.dismissedAt,
        createdAt: assignments.createdAt,
        reviewStatus: reviews.status,
        reviewCompletedAt: reviews.completedAt,
      })
      .from(assignments)
      .innerJoin(users, eq(assignments.reviewerId, users.id))
      .leftJoin(
        reviews,
        and(
          eq(reviews.applicationId, assignments.applicationId),
          eq(reviews.reviewerId, assignments.reviewerId),
        ),
      )
      .where(eq(assignments.applicationId, appId))
      .orderBy(asc(assignments.createdAt));

    const completedReviews = await db
      .select({
        id: reviews.id,
        reviewerId: reviews.reviewerId,
        reviewerName: users.name,
        impactScore: reviews.impactScore,
        feasibilityScore: reviews.feasibilityScore,
        budgetJustificationScore: reviews.budgetJustificationScore,
        comments: reviews.comments,
        status: reviews.status,
        completedAt: reviews.completedAt,
      })
      .from(reviews)
      .innerJoin(users, eq(reviews.reviewerId, users.id))
      .where(and(eq(reviews.applicationId, appId), eq(reviews.status, "COMPLETED")))
      .orderBy(asc(reviews.completedAt));

    let myReview = null;
    if (caller.role === "REVIEWER") {
      const [found] = await db
        .select()
        .from(reviews)
        .where(and(eq(reviews.applicationId, appId), eq(reviews.reviewerId, caller.id)))
        .limit(1);
      myReview = found ?? null;
    }

    const conflicts = await db
      .select({
        id: conflictsOfInterest.id,
        reviewerId: conflictsOfInterest.reviewerId,
        reviewerName: users.name,
        reason: conflictsOfInterest.reason,
        createdAt: conflictsOfInterest.createdAt,
      })
      .from(conflictsOfInterest)
      .innerJoin(users, eq(conflictsOfInterest.reviewerId, users.id))
      .where(eq(conflictsOfInterest.applicationId, appId))
      .orderBy(desc(conflictsOfInterest.createdAt));

    const timeline = await db
      .select({
        id: timelineEvents.id,
        eventType: timelineEvents.eventType,
        oldStatus: timelineEvents.oldStatus,
        newStatus: timelineEvents.newStatus,
        comment: timelineEvents.comment,
        metadata: timelineEvents.metadata,
        createdAt: timelineEvents.createdAt,
        actorId: timelineEvents.actorId,
        actorName: users.name,
        actorRole: users.role,
        targetUserId: timelineEvents.targetUserId,
      })
      .from(timelineEvents)
      .innerJoin(users, eq(timelineEvents.actorId, users.id))
      .where(eq(timelineEvents.applicationId, appId))
      .orderBy(desc(timelineEvents.createdAt), desc(timelineEvents.id));

    const targetIds = [...new Set(timeline.map((t) => t.targetUserId).filter((v): v is number => v !== null))];
    const targetNameMap = new Map<number, string>();
    if (targetIds.length > 0) {
      const targetUsers = await db.select({ id: users.id, name: users.name }).from(users);
      for (const u of targetUsers) {
        targetNameMap.set(u.id, u.name);
      }
    }

    const nowMs = Date.now();
    return NextResponse.json({
      application: app,
      assignments: assignmentRows.map((a) => ({
        ...a,
        isOverdue: a.reviewStatus !== "COMPLETED" && new Date(a.dueDate).getTime() < nowMs,
      })),
      completedReviews: completedReviews.map((r) => ({
        ...r,
        averageScore: Number(
          ((r.impactScore + r.feasibilityScore + r.budgetJustificationScore) / 3).toFixed(2),
        ),
      })),
      myReview,
      conflicts: caller.role === "PROGRAM_OFFICER"
        ? conflicts
        : conflicts.filter((c) => c.reviewerId === caller.id),
      timeline: timeline.map((t) => ({
        ...t,
        targetUserName: t.targetUserId ? (targetNameMap.get(t.targetUserId) ?? null) : null,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();
    const { id: rawId } = await context.params;
    const appId = parseId(rawId);

    const body = await request.json();
    const parsed = updateApplicationSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid update fields.", "VALIDATION_ERROR");
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(applications)
        .where(eq(applications.id, appId))
        .limit(1);

      if (!existing) {
        throw new AppError(404, "Grant application not found.", "NOT_FOUND");
      }

      const patchData: Partial<typeof applications.$inferInsert> = {
        updatedAt: new Date(),
      };
      const changedFields: string[] = [];

      if (parsed.data.organizationName !== undefined && parsed.data.organizationName !== existing.organizationName) {
        patchData.organizationName = parsed.data.organizationName;
        changedFields.push("organizationName");
      }
      if (parsed.data.contactEmail !== undefined && parsed.data.contactEmail.toLowerCase() !== existing.contactEmail) {
        patchData.contactEmail = parsed.data.contactEmail.toLowerCase();
        changedFields.push("contactEmail");
      }
      if (parsed.data.fundingRoundId !== undefined && parsed.data.fundingRoundId !== existing.fundingRoundId) {
        const [round] = await tx
          .select()
          .from(fundingRounds)
          .where(eq(fundingRounds.id, parsed.data.fundingRoundId))
          .limit(1);
        if (!round) throw new AppError(404, "Selected funding round was not found.", "ROUND_NOT_FOUND");
        patchData.fundingRoundId = parsed.data.fundingRoundId;
        changedFields.push("fundingRound");
      }
      if (parsed.data.amountRequested !== undefined) {
        const nextAmount = parseDecimalAmount(parsed.data.amountRequested);
        if (nextAmount !== existing.amountRequested) {
          patchData.amountRequested = nextAmount;
          changedFields.push("amountRequested");
        }
      }
      if (parsed.data.submissionDate !== undefined && parsed.data.submissionDate !== existing.submissionDate) {
        if (!isValidIsoDate(parsed.data.submissionDate)) {
          throw new AppError(400, "Submission date must be YYYY-MM-DD.", "INVALID_DATE");
        }
        patchData.submissionDate = parsed.data.submissionDate;
        changedFields.push("submissionDate");
      }
      if (parsed.data.ownerId !== undefined && parsed.data.ownerId !== existing.ownerId) {
        const [owner] = await tx.select().from(users).where(eq(users.id, parsed.data.ownerId)).limit(1);
        if (!owner || owner.role !== "PROGRAM_OFFICER") {
          throw new AppError(400, "Owning user must be a program officer.", "INVALID_OWNER");
        }
        patchData.ownerId = parsed.data.ownerId;
        changedFields.push("owner");
      }

      if (changedFields.length === 0) {
        return existing;
      }

      const [nextApp] = await tx
        .update(applications)
        .set(patchData)
        .where(eq(applications.id, appId))
        .returning();

      await appendTimelineEvent(tx, {
        applicationId: appId,
        actorId: caller.id,
        eventType: "APPLICATION_UPDATED",
        comment: `Updated fields: ${changedFields.join(", ")}.`,
        metadata: { changedFields },
      });

      return nextApp;
    });

    return NextResponse.json({ application: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
