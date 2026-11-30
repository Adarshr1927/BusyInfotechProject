import { NextResponse } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications, fundingRounds, users } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { assignReviewerInTx, parseDueDate } from "@/lib/domain";

const bulkAssignSchema = z.object({
  reviewerIds: z
    .array(z.coerce.number().int().positive())
    .min(1, "Select at least one reviewer."),
  dueDate: z.string().trim().min(1, "Review due date is required."),
});

export type BulkAssignmentResultItem = {
  applicationId: number;
  organizationName: string;
  reviewerId: number;
  reviewerName: string;
  status: "SUCCEEDED" | "REFUSED";
  reason: string;
};

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();

    const { id: rawId } = await context.params;
    const roundId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(roundId) || roundId <= 0) {
      throw new AppError(400, "Invalid funding round ID.", "INVALID_ID");
    }

    const body = await request.json();
    const parsed = bulkAssignSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid bulk assignment request.",
        "VALIDATION_ERROR",
      );
    }

    const uniqueReviewerIds = [...new Set(parsed.data.reviewerIds)];
    const dueDate = parseDueDate(parsed.data.dueDate);

    const [round] = await db
      .select()
      .from(fundingRounds)
      .where(eq(fundingRounds.id, roundId))
      .limit(1);

    if (!round) {
      throw new AppError(404, "Funding round not found.", "NOT_FOUND");
    }

    const roundApps = await db
      .select({
        id: applications.id,
        organizationName: applications.organizationName,
      })
      .from(applications)
      .where(and(eq(applications.fundingRoundId, roundId), isNull(applications.archivedAt)))
      .orderBy(asc(applications.id));

    const reviewerRows = await db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users);
    const reviewerMap = new Map(reviewerRows.map((u) => [u.id, u]));

    const results: BulkAssignmentResultItem[] = [];

    await db.transaction(async (tx) => {
      for (const app of roundApps) {
        for (const reviewerId of uniqueReviewerIds) {
          const reviewer = reviewerMap.get(reviewerId);
          const reviewerName = reviewer?.name ?? `Reviewer #${reviewerId}`;
          try {
            const outcome = await tx.transaction(async (nestedTx) =>
              assignReviewerInTx(nestedTx, {
                applicationId: app.id,
                reviewerId,
                actorId: caller.id,
                dueDate,
              }),
            );
            results.push({
              applicationId: app.id,
              organizationName: app.organizationName,
              reviewerId,
              reviewerName,
              status: "SUCCEEDED",
              reason: outcome.transitionedToAssigned
                ? "Assigned (status moved to Assigned)"
                : "Assigned",
            });
          } catch (err) {
            const message =
              err instanceof AppError
                ? err.message
                : "Unexpected error while assigning reviewer.";
            results.push({
              applicationId: app.id,
              organizationName: app.organizationName,
              reviewerId,
              reviewerName,
              status: "REFUSED",
              reason: message,
            });
          }
        }
      }
    });

    const succeededCount = results.filter((r) => r.status === "SUCCEEDED").length;
    const refusedCount = results.length - succeededCount;

    return NextResponse.json({
      round,
      totalAttempts: results.length,
      succeededCount,
      refusedCount,
      results,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
