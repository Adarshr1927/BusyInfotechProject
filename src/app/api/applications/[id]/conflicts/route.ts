import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications, assignments, conflictsOfInterest, reviews } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { appendTimelineEvent } from "@/lib/domain";

const conflictSchema = z.object({
  reason: z.string().trim().min(3, "Please provide a short reason for the conflict of interest.").max(1000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await requireAuth(request, ["REVIEWER"]);
    await ensureSeeded();
    const db = await getDb();

    const { id: rawId } = await context.params;
    const appId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(appId) || appId <= 0) {
      throw new AppError(400, "Invalid application ID.", "INVALID_ID");
    }

    const body = await request.json();
    const parsed = conflictSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid conflict reason.", "VALIDATION_ERROR");
    }

    const created = await db.transaction(async (tx) => {
      const [app] = await tx.select().from(applications).where(eq(applications.id, appId)).limit(1);
      if (!app || app.archivedAt) {
        throw new AppError(404, "Grant application not found.", "NOT_FOUND");
      }

      const [assigned] = await tx
        .select()
        .from(assignments)
        .where(and(eq(assignments.applicationId, appId), eq(assignments.reviewerId, caller.id)))
        .limit(1);

      if (!assigned) {
        throw new AppError(
          403,
          "Forbidden: you can only declare a conflict of interest on an application assigned to you.",
          "FORBIDDEN",
        );
      }

      const [existingReview] = await tx
        .select()
        .from(reviews)
        .where(and(eq(reviews.applicationId, appId), eq(reviews.reviewerId, caller.id)))
        .limit(1);

      if (existingReview?.status === "COMPLETED") {
        throw new AppError(
          409,
          "Cannot declare a conflict of interest after completing a review.",
          "REVIEW_COMPLETED",
        );
      }

      const [existingConflict] = await tx
        .select()
        .from(conflictsOfInterest)
        .where(
          and(
            eq(conflictsOfInterest.applicationId, appId),
            eq(conflictsOfInterest.reviewerId, caller.id),
          ),
        )
        .limit(1);

      if (existingConflict) {
        throw new AppError(409, "Conflict of interest already declared.", "ALREADY_DECLARED");
      }

      const [conflict] = await tx
        .insert(conflictsOfInterest)
        .values({
          applicationId: appId,
          reviewerId: caller.id,
          reason: parsed.data.reason,
        })
        .returning();

      await appendTimelineEvent(tx, {
        applicationId: appId,
        actorId: caller.id,
        eventType: "CONFLICT_DECLARED",
        comment: parsed.data.reason,
      });

      if (existingReview && existingReview.status === "DRAFT") {
        await tx.delete(reviews).where(eq(reviews.id, existingReview.id));
      }
      await tx.delete(assignments).where(eq(assignments.id, assigned.id));

      await appendTimelineEvent(tx, {
        applicationId: appId,
        actorId: caller.id,
        eventType: "REVIEWER_REMOVED",
        targetUserId: caller.id,
        comment: "Assignment withdrawn due to declared conflict of interest.",
      });

      return conflict;
    });

    return NextResponse.json({ conflict: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
