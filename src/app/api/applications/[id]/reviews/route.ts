import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications, assignments, conflictsOfInterest, reviews } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { appendTimelineEvent } from "@/lib/domain";

const reviewSchema = z.object({
  impactScore: z.coerce.number().int().min(1).max(5),
  feasibilityScore: z.coerce.number().int().min(1).max(5),
  budgetJustificationScore: z.coerce.number().int().min(1).max(5),
  comments: z.string().trim().max(5000).default(""),
  action: z.enum(["DRAFT", "COMPLETE"]),
});

export async function PUT(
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
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid review scores.", "VALIDATION_ERROR");
    }

    if (parsed.data.action === "COMPLETE" && !parsed.data.comments.trim()) {
      throw new AppError(
        400,
        "Written comments are required when completing a review.",
        "COMMENTS_REQUIRED",
      );
    }

    const saved = await db.transaction(async (tx) => {
      const [app] = await tx.select().from(applications).where(eq(applications.id, appId)).limit(1);
      if (!app) {
        throw new AppError(404, "Grant application not found.", "NOT_FOUND");
      }
      if (app.archivedAt) {
        throw new AppError(409, "Cannot review an archived application.", "ARCHIVED");
      }

      const [assignment] = await tx
        .select()
        .from(assignments)
        .where(and(eq(assignments.applicationId, appId), eq(assignments.reviewerId, caller.id)))
        .limit(1);

      if (!assignment) {
        throw new AppError(403, "Forbidden: you are not assigned to review this application.", "NOT_ASSIGNED");
      }

      const [conflict] = await tx
        .select()
        .from(conflictsOfInterest)
        .where(
          and(
            eq(conflictsOfInterest.applicationId, appId),
            eq(conflictsOfInterest.reviewerId, caller.id),
          ),
        )
        .limit(1);

      if (conflict) {
        throw new AppError(
          409,
          "Cannot submit a review after declaring a conflict of interest.",
          "CONFLICT_OF_INTEREST",
        );
      }

      const [existing] = await tx
        .select()
        .from(reviews)
        .where(and(eq(reviews.applicationId, appId), eq(reviews.reviewerId, caller.id)))
        .limit(1);

      if (existing?.status === "COMPLETED") {
        throw new AppError(
          409,
          "This review is already completed and can no longer be changed.",
          "REVIEW_LOCKED",
        );
      }

      const isComplete = parsed.data.action === "COMPLETE";
      const now = new Date();

      let row;
      if (existing) {
        const [updated] = await tx
          .update(reviews)
          .set({
            impactScore: parsed.data.impactScore,
            feasibilityScore: parsed.data.feasibilityScore,
            budgetJustificationScore: parsed.data.budgetJustificationScore,
            comments: parsed.data.comments,
            status: isComplete ? "COMPLETED" : "DRAFT",
            completedAt: isComplete ? now : null,
            updatedAt: now,
          })
          .where(eq(reviews.id, existing.id))
          .returning();
        row = updated;
      } else {
        const [inserted] = await tx
          .insert(reviews)
          .values({
            applicationId: appId,
            reviewerId: caller.id,
            impactScore: parsed.data.impactScore,
            feasibilityScore: parsed.data.feasibilityScore,
            budgetJustificationScore: parsed.data.budgetJustificationScore,
            comments: parsed.data.comments,
            status: isComplete ? "COMPLETED" : "DRAFT",
            completedAt: isComplete ? now : null,
          })
          .returning();
        row = inserted;
      }

      if (isComplete) {
        const avg = (
          (parsed.data.impactScore +
            parsed.data.feasibilityScore +
            parsed.data.budgetJustificationScore) /
          3
        ).toFixed(2);
        await appendTimelineEvent(tx, {
          applicationId: appId,
          actorId: caller.id,
          eventType: "REVIEW_COMPLETED",
          comment: `Completed evaluation (avg ${avg} / 5).`,
        });
      }

      return row;
    });

    return NextResponse.json({ review: saved });
  } catch (err) {
    return handleApiError(err);
  }
}
