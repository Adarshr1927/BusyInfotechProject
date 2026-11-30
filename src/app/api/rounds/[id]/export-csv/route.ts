import { NextResponse } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications, fundingRounds, reviews, users } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();

    const { id: rawId } = await context.params;
    const roundId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(roundId) || roundId <= 0) {
      throw new AppError(400, "Invalid funding round ID.", "INVALID_ID");
    }

    const [round] = await db
      .select()
      .from(fundingRounds)
      .where(eq(fundingRounds.id, roundId))
      .limit(1);

    if (!round) {
      throw new AppError(404, "Funding round not found.", "NOT_FOUND");
    }

    const rows = await db
      .select({
        applicationId: applications.id,
        organizationName: applications.organizationName,
        contactEmail: applications.contactEmail,
        fundingRound: fundingRounds.name,
        amountRequested: applications.amountRequested,
        applicationStatus: applications.status,
        decisionOutcome: applications.decisionOutcome,
        reviewerName: users.name,
        reviewerEmail: users.email,
        impactScore: reviews.impactScore,
        feasibilityScore: reviews.feasibilityScore,
        budgetJustificationScore: reviews.budgetJustificationScore,
        comments: reviews.comments,
        completedAt: reviews.completedAt,
      })
      .from(reviews)
      .innerJoin(applications, eq(reviews.applicationId, applications.id))
      .innerJoin(fundingRounds, eq(applications.fundingRoundId, fundingRounds.id))
      .innerJoin(users, eq(reviews.reviewerId, users.id))
      .where(
        and(
          eq(applications.fundingRoundId, roundId),
          isNull(applications.archivedAt),
          eq(reviews.status, "COMPLETED"),
        ),
      )
      .orderBy(asc(applications.id), asc(reviews.completedAt));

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
    for (const row of rows) {
      const avg = (
        (row.impactScore + row.feasibilityScore + row.budgetJustificationScore) /
        3
      ).toFixed(2);
      lines.push(
        [
          row.applicationId,
          row.organizationName,
          row.contactEmail,
          row.fundingRound,
          row.amountRequested,
          row.applicationStatus,
          row.decisionOutcome ?? "",
          row.reviewerName,
          row.reviewerEmail,
          row.impactScore,
          row.feasibilityScore,
          row.budgetJustificationScore,
          avg,
          row.comments,
          row.completedAt ? new Date(row.completedAt).toISOString() : "",
        ]
          .map(escapeCsvCell)
          .join(","),
      );
    }

    const safeFileSlug = round.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return new NextResponse(lines.join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="reviews-${safeFileSlug || round.id}.csv"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
