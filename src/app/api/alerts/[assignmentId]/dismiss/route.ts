import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications, assignments, reviews } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ assignmentId: string }> },
) {
  try {
    await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();

    const { assignmentId: rawId } = await context.params;
    const assignmentId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      throw new AppError(400, "Invalid assignment ID.", "INVALID_ID");
    }

    const [row] = await db
      .select({
        id: assignments.id,
        dueDate: assignments.dueDate,
        archivedAt: applications.archivedAt,
        reviewStatus: reviews.status,
      })
      .from(assignments)
      .innerJoin(applications, eq(assignments.applicationId, applications.id))
      .leftJoin(
        reviews,
        and(
          eq(reviews.applicationId, assignments.applicationId),
          eq(reviews.reviewerId, assignments.reviewerId),
        ),
      )
      .where(eq(assignments.id, assignmentId))
      .limit(1);

    if (!row || row.archivedAt) {
      throw new AppError(404, "Active overdue assignment not found.", "NOT_FOUND");
    }
    if (row.reviewStatus === "COMPLETED") {
      throw new AppError(409, "Review is already completed.", "REVIEW_COMPLETED");
    }
    if (new Date(row.dueDate).getTime() >= Date.now()) {
      throw new AppError(400, "Cannot dismiss an alert that is not currently overdue.", "NOT_OVERDUE");
    }

    await db
      .update(assignments)
      .set({
        dismissedAt: new Date(),
        dismissedForDueDate: row.dueDate,
        updatedAt: new Date(),
      })
      .where(eq(assignments.id, assignmentId));

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
