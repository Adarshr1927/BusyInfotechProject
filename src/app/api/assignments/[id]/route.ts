import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { assignments, reviews } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { appendTimelineEvent, parseDueDate } from "@/lib/domain";

const updateDueDateSchema = z.object({
  dueDate: z.string().trim().min(1, "Due date is required."),
});

function parseAssignmentId(raw: string): number {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, "Invalid assignment ID.", "INVALID_ID");
  }
  return id;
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
    const assignmentId = parseAssignmentId(rawId);

    const body = await request.json();
    const parsed = updateDueDateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid due date.", "VALIDATION_ERROR");
    }

    const nextDueDate = parseDueDate(parsed.data.dueDate);

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assignments)
        .where(eq(assignments.id, assignmentId))
        .limit(1);

      if (!existing) {
        throw new AppError(404, "Reviewer assignment not found.", "NOT_FOUND");
      }

      const [review] = await tx
        .select({ status: reviews.status })
        .from(reviews)
        .where(
          and(
            eq(reviews.applicationId, existing.applicationId),
            eq(reviews.reviewerId, existing.reviewerId),
          ),
        )
        .limit(1);

      if (review?.status === "COMPLETED") {
        throw new AppError(
          409,
          "Cannot change due date after the review has been completed.",
          "REVIEW_COMPLETED",
        );
      }

      const [row] = await tx
        .update(assignments)
        .set({
          dueDate: nextDueDate,
          // Reset alert dismissal when due date changes so an alert can return if the new due date passes.
          dismissedAt: null,
          dismissedForDueDate: null,
          updatedAt: new Date(),
        })
        .where(eq(assignments.id, assignmentId))
        .returning();

      await appendTimelineEvent(tx, {
        applicationId: existing.applicationId,
        actorId: caller.id,
        eventType: "DUE_DATE_CHANGED",
        targetUserId: existing.reviewerId,
        comment: `Due date updated to ${nextDueDate.toISOString().slice(0, 10)}.`,
        metadata: {
          previousDueDate: existing.dueDate.toISOString(),
          nextDueDate: nextDueDate.toISOString(),
        },
      });

      return row;
    });

    return NextResponse.json({ assignment: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();
    const { id: rawId } = await context.params;
    const assignmentId = parseAssignmentId(rawId);

    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assignments)
        .where(eq(assignments.id, assignmentId))
        .limit(1);

      if (!existing) {
        throw new AppError(404, "Reviewer assignment not found.", "NOT_FOUND");
      }

      const [review] = await tx
        .select({ id: reviews.id, status: reviews.status })
        .from(reviews)
        .where(
          and(
            eq(reviews.applicationId, existing.applicationId),
            eq(reviews.reviewerId, existing.reviewerId),
          ),
        )
        .limit(1);

      if (review?.status === "COMPLETED") {
        throw new AppError(
          409,
          "Cannot remove assignment: reviewer has already completed their review.",
          "REVIEW_COMPLETED",
        );
      }

      if (review && review.status === "DRAFT") {
        await tx.delete(reviews).where(eq(reviews.id, review.id));
      }

      await tx.delete(assignments).where(eq(assignments.id, assignmentId));

      await appendTimelineEvent(tx, {
        applicationId: existing.applicationId,
        actorId: caller.id,
        eventType: "REVIEWER_REMOVED",
        targetUserId: existing.reviewerId,
        comment: "Reviewer assignment removed prior to completion.",
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
