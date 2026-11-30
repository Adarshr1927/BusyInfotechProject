import { NextResponse } from "next/server";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications, assignments, reviews, users } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { MAX_ACTIVE_ASSIGNMENTS } from "@/lib/domain";

export async function GET(request: Request) {
  try {
    const caller = await requireAuth(request);
    await ensureSeeded();
    const db = await getDb();

    const url = new URL(request.url);
    const roleFilter = url.searchParams.get("role");

    if (caller.role === "REVIEWER" && roleFilter !== "PROGRAM_OFFICER") {
      throw new AppError(403, "Forbidden: reviewers may only list program officers for filtering.", "FORBIDDEN");
    }

    const allUsers = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
      })
      .from(users)
      .where(
        roleFilter === "PROGRAM_OFFICER" || roleFilter === "REVIEWER"
          ? eq(users.role, roleFilter)
          : undefined,
      )
      .orderBy(asc(users.name));

    if (caller.role === "REVIEWER") {
      return NextResponse.json({
        users: allUsers.map((u) => ({ id: u.id, name: u.name, role: u.role })),
      });
    }

    const activeCounts = await db
      .select({
        reviewerId: assignments.reviewerId,
        activeCount: count(),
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
      .where(
        and(
          isNull(applications.archivedAt),
          sql`(${reviews.status} IS NULL OR ${reviews.status} <> 'COMPLETED')`,
        ),
      )
      .groupBy(assignments.reviewerId);

    const activeMap = new Map(activeCounts.map((r) => [r.reviewerId, Number(r.activeCount)]));

    return NextResponse.json({
      users: allUsers.map((u) => ({
        ...u,
        activeAssignments: u.role === "REVIEWER" ? (activeMap.get(u.id) ?? 0) : undefined,
        maxActiveAssignments: u.role === "REVIEWER" ? MAX_ACTIVE_ASSIGNMENTS : undefined,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
