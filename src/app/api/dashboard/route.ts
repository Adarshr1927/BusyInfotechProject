import { NextResponse } from "next/server";
import { and, count, eq, exists, isNull, ne, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import {
  applications,
  assignments,
  fundingRounds,
  reviews,
  APPLICATION_STATUSES,
} from "@/db/schema";
import { handleApiError, requireAuth } from "@/lib/http";

function startOfUtcWeekMonday(date: Date): Date {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diff);
  return utc;
}

export async function GET(request: Request) {
  try {
    const caller = await requireAuth(request);
    await ensureSeeded();
    const db = await getDb();

    const scopeConditions: SQL[] = [isNull(applications.archivedAt)];
    if (caller.role === "REVIEWER") {
      scopeConditions.push(
        exists(
          db
            .select({ id: assignments.id })
            .from(assignments)
            .where(
              and(
                eq(assignments.applicationId, applications.id),
                eq(assignments.reviewerId, caller.id),
              ),
            ),
        ),
      );
    }
    const baseScope = and(...scopeConditions);

    const [{ openApplications }] = await db
      .select({ openApplications: count() })
      .from(applications)
      .where(and(baseScope, ne(applications.status, "DECIDED")));

    const overdueAssignmentConds: SQL[] = [
      eq(assignments.applicationId, applications.id),
      sql`${assignments.dueDate} < NOW()`,
      sql`(${reviews.status} IS NULL OR ${reviews.status} <> 'COMPLETED')`,
    ];
    if (caller.role === "REVIEWER") {
      overdueAssignmentConds.push(eq(assignments.reviewerId, caller.id));
    }

    const [{ overdueApplications }] = await db
      .select({ overdueApplications: count() })
      .from(applications)
      .where(
        and(
          baseScope,
          exists(
            db
              .select({ id: assignments.id })
              .from(assignments)
              .leftJoin(
                reviews,
                and(
                  eq(reviews.applicationId, assignments.applicationId),
                  eq(reviews.reviewerId, assignments.reviewerId),
                ),
              )
              .where(and(...overdueAssignmentConds)),
          ),
        ),
      );

    const [{ readyForDecision }] = await db
      .select({ readyForDecision: count() })
      .from(applications)
      .where(
        and(
          baseScope,
          ne(applications.status, "DECIDED"),
          sql`(
            SELECT COUNT(*) FROM reviews r
            WHERE r.application_id = ${applications.id} AND r.status = 'COMPLETED'
          ) >= 3`,
        ),
      );

    const [{ amountRequestedThisMonth }] = await db
      .select({
        amountRequestedThisMonth: sql<string>`COALESCE(SUM(${applications.amountRequested}), 0)::numeric(12,2)::text`,
      })
      .from(applications)
      .where(
        and(
          baseScope,
          sql`to_char(${applications.submissionDate}, 'YYYY-MM') = to_char(CURRENT_DATE, 'YYYY-MM')`,
        ),
      );

    const statusRows = await db
      .select({
        status: applications.status,
        count: count(),
        totalAmount: sql<string>`COALESCE(SUM(${applications.amountRequested}), 0)::numeric(12,2)::text`,
      })
      .from(applications)
      .where(baseScope)
      .groupBy(applications.status);

    const statusMap = new Map(statusRows.map((r) => [r.status, r]));
    const byStatus = APPLICATION_STATUSES.map((status) => ({
      status,
      count: Number(statusMap.get(status)?.count ?? 0),
      totalAmount: statusMap.get(status)?.totalAmount ?? "0.00",
    }));

    const roundRows = await db
      .select({
        roundId: fundingRounds.id,
        roundName: fundingRounds.name,
        count: count(applications.id),
        totalAmount: sql<string>`COALESCE(SUM(${applications.amountRequested}), 0)::numeric(12,2)::text`,
        openCount: sql<number>`COUNT(*) FILTER (WHERE ${applications.status} <> 'DECIDED')::int`,
        decidedCount: sql<number>`COUNT(*) FILTER (WHERE ${applications.status} = 'DECIDED')::int`,
      })
      .from(fundingRounds)
      .leftJoin(applications, and(eq(applications.fundingRoundId, fundingRounds.id), baseScope))
      .groupBy(fundingRounds.id, fundingRounds.name)
      .orderBy(fundingRounds.name);

    // Build 8 consecutive weekly buckets ending on current week's Monday
    const currentWeekMonday = startOfUtcWeekMonday(new Date());
    const oldestWeekMonday = new Date(currentWeekMonday);
    oldestWeekMonday.setUTCDate(oldestWeekMonday.getUTCDate() - 7 * 7);

    const decidedApps = await db
      .select({ decidedAt: applications.decidedAt })
      .from(applications)
      .where(
        and(
          baseScope,
          eq(applications.status, "DECIDED"),
          sql`${applications.decidedAt} >= ${oldestWeekMonday.toISOString()}`,
        ),
      );

    const weekCounts = new Map<string, number>();
    for (const row of decidedApps) {
      if (!row.decidedAt) continue;
      const mondayKey = startOfUtcWeekMonday(new Date(row.decidedAt)).toISOString().slice(0, 10);
      weekCounts.set(mondayKey, (weekCounts.get(mondayKey) ?? 0) + 1);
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

    return NextResponse.json({
      headlines: {
        openApplications: Number(openApplications),
        overdueApplications: Number(overdueApplications),
        readyForDecision: Number(readyForDecision),
        amountRequestedThisMonth,
      },
      byStatus,
      byRound: roundRows.map((r) => ({
        ...r,
        count: Number(r.count),
      })),
      decidedPerWeek,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
