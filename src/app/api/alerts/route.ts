import { NextResponse } from "next/server";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications, assignments, fundingRounds, reviews, users } from "@/db/schema";
import { handleApiError, requireAuth } from "@/lib/http";

export async function GET(request: Request) {
  try {
    await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();

    const rows = await db
      .select({
        assignmentId: assignments.id,
        applicationId: applications.id,
        organizationName: applications.organizationName,
        fundingRoundName: fundingRounds.name,
        applicationStatus: applications.status,
        reviewerId: users.id,
        reviewerName: users.name,
        reviewerEmail: users.email,
        dueDate: assignments.dueDate,
        reviewStatus: reviews.status,
      })
      .from(assignments)
      .innerJoin(applications, eq(assignments.applicationId, applications.id))
      .innerJoin(fundingRounds, eq(applications.fundingRoundId, fundingRounds.id))
      .innerJoin(users, eq(assignments.reviewerId, users.id))
      .leftJoin(
        reviews,
        and(
          eq(reviews.applicationId, assignments.applicationId),
          eq(reviews.reviewerId, assignments.reviewerId),
        ),
      )
      .where(
        and(
          isNull(applications.archivedAt),
          sql`${assignments.dueDate} < NOW()`,
          sql`(${reviews.status} IS NULL OR ${reviews.status} <> 'COMPLETED')`,
          sql`(${assignments.dismissedAt} IS NULL OR ${assignments.dismissedForDueDate} IS DISTINCT FROM ${assignments.dueDate})`,
        ),
      )
      .orderBy(asc(assignments.dueDate));

    const nowMs = Date.now();
    return NextResponse.json({
      count: rows.length,
      alerts: rows.map((row) => ({
        ...row,
        daysOverdue: Math.max(
          1,
          Math.floor((nowMs - new Date(row.dueDate).getTime()) / (24 * 60 * 60 * 1000)),
        ),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
