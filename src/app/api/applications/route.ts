import { NextResponse } from "next/server";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  ilike,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import {
  applications,
  assignments,
  fundingRounds,
  reviews,
  users,
  APPLICATION_STATUSES,
  type ApplicationStatus,
} from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { appendTimelineEvent, isValidIsoDate, parseDecimalAmount } from "@/lib/domain";

const createApplicationSchema = z.object({
  organizationName: z.string().trim().min(2, "Applicant organization name is required.").max(200),
  contactEmail: z.string().trim().email("Valid contact email is required.").max(255),
  fundingRoundId: z.coerce.number().int().positive("Funding round is required."),
  amountRequested: z.union([z.string(), z.number()]),
  submissionDate: z.string().trim(),
  ownerId: z.coerce.number().int().positive().optional(),
});

export async function GET(request: Request) {
  try {
    const caller = await requireAuth(request);
    await ensureSeeded();
    const db = await getDb();

    const url = new URL(request.url);
    const q = (url.searchParams.get("q") || "").trim();
    const roundIdParam = url.searchParams.get("roundId");
    const statusParam = url.searchParams.get("status");
    const ownerIdParam = url.searchParams.get("ownerId");
    const overdueParam = url.searchParams.get("overdue");
    const archivedParam = url.searchParams.get("archived") || "exclude";
    const sortBy = url.searchParams.get("sortBy") || "submissionDate";
    const sortDir = url.searchParams.get("sortDir") === "asc" ? "asc" : "desc";
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(
      50,
      Math.max(1, Number.parseInt(url.searchParams.get("pageSize") || "10", 10) || 10),
    );

    const conditions: SQL[] = [];

    if (caller.role === "REVIEWER") {
      // Reviewers only ever see non-archived applications assigned to them.
      conditions.push(isNull(applications.archivedAt));
      conditions.push(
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
    } else {
      if (archivedParam === "only") {
        conditions.push(isNotNull(applications.archivedAt));
      } else if (archivedParam !== "include") {
        conditions.push(isNull(applications.archivedAt));
      }
    }

    if (q) {
      const pattern = `%${q}%`;
      const searchCond = or(
        ilike(applications.organizationName, pattern),
        ilike(applications.contactEmail, pattern),
      );
      if (searchCond) conditions.push(searchCond);
    }

    if (roundIdParam) {
      const roundId = Number.parseInt(roundIdParam, 10);
      if (Number.isInteger(roundId) && roundId > 0) {
        conditions.push(eq(applications.fundingRoundId, roundId));
      }
    }

    if (statusParam && (APPLICATION_STATUSES as readonly string[]).includes(statusParam)) {
      conditions.push(eq(applications.status, statusParam as ApplicationStatus));
    }

    if (ownerIdParam) {
      const ownerId = Number.parseInt(ownerIdParam, 10);
      if (Number.isInteger(ownerId) && ownerId > 0) {
        conditions.push(eq(applications.ownerId, ownerId));
      }
    }

    if (overdueParam === "true") {
      const overdueConditions: SQL[] = [
        eq(assignments.applicationId, applications.id),
        sql`${assignments.dueDate} < NOW()`,
        sql`(${reviews.status} IS NULL OR ${reviews.status} <> 'COMPLETED')`,
      ];
      if (caller.role === "REVIEWER") {
        overdueConditions.push(eq(assignments.reviewerId, caller.id));
      }
      conditions.push(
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
            .where(and(...overdueConditions)),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: count() })
      .from(applications)
      .where(whereClause);

    const statusOrderExpr = sql`CASE ${applications.status}
      WHEN 'SUBMITTED' THEN 1
      WHEN 'ASSIGNED' THEN 2
      WHEN 'UNDER_REVIEW' THEN 3
      WHEN 'DECIDED' THEN 4
      ELSE 5 END`;

    const orderExpr = (() => {
      if (sortBy === "amountRequested") {
        return sortDir === "asc" ? asc(applications.amountRequested) : desc(applications.amountRequested);
      }
      if (sortBy === "status") {
        return sortDir === "asc" ? asc(statusOrderExpr) : desc(statusOrderExpr);
      }
      return sortDir === "asc" ? asc(applications.submissionDate) : desc(applications.submissionDate);
    })();

    const rows = await db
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
        status: applications.status,
        decisionOutcome: applications.decisionOutcome,
        decidedAt: applications.decidedAt,
        archivedAt: applications.archivedAt,
        createdAt: applications.createdAt,
        completedReviewsCount: sql<number>`(
          SELECT COUNT(*)::int FROM reviews r
          WHERE r.application_id = ${applications.id} AND r.status = 'COMPLETED'
        )`,
        assignedCount: sql<number>`(
          SELECT COUNT(*)::int FROM assignments a
          WHERE a.application_id = ${applications.id}
        )`,
        overdueCount: sql<number>`(
          SELECT COUNT(*)::int FROM assignments a
          LEFT JOIN reviews r ON r.application_id = a.application_id AND r.reviewer_id = a.reviewer_id
          WHERE a.application_id = ${applications.id}
            AND a.due_date < NOW()
            AND (r.status IS NULL OR r.status <> 'COMPLETED')
        )`,
        myReviewStatus: caller.role === "REVIEWER"
          ? sql<string | null>`(
              SELECT r.status FROM reviews r
              WHERE r.application_id = ${applications.id} AND r.reviewer_id = ${caller.id}
              LIMIT 1
            )`
          : sql<string | null>`NULL`,
        myDueDate: caller.role === "REVIEWER"
          ? sql<string | null>`(
              SELECT a.due_date::text FROM assignments a
              WHERE a.application_id = ${applications.id} AND a.reviewer_id = ${caller.id}
              LIMIT 1
            )`
          : sql<string | null>`NULL`,
      })
      .from(applications)
      .innerJoin(fundingRounds, eq(applications.fundingRoundId, fundingRounds.id))
      .innerJoin(users, eq(applications.ownerId, users.id))
      .where(whereClause)
      .orderBy(orderExpr, desc(applications.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const totalNum = Number(total);
    return NextResponse.json({
      items: rows,
      total: totalNum,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(totalNum / pageSize)),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const caller = await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();

    const body = await request.json();
    const parsed = createApplicationSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid application data.", "VALIDATION_ERROR");
    }

    const amountRequested = parseDecimalAmount(parsed.data.amountRequested);
    if (!isValidIsoDate(parsed.data.submissionDate)) {
      throw new AppError(400, "Submission date must be a valid YYYY-MM-DD date.", "INVALID_DATE");
    }

    const ownerId = parsed.data.ownerId ?? caller.id;

    const created = await db.transaction(async (tx) => {
      const [round] = await tx
        .select()
        .from(fundingRounds)
        .where(eq(fundingRounds.id, parsed.data.fundingRoundId))
        .limit(1);
      if (!round) {
        throw new AppError(404, "Selected funding round was not found.", "ROUND_NOT_FOUND");
      }

      const [owner] = await tx
        .select()
        .from(users)
        .where(eq(users.id, ownerId))
        .limit(1);
      if (!owner || owner.role !== "PROGRAM_OFFICER") {
        throw new AppError(400, "Owning user must be a program officer.", "INVALID_OWNER");
      }

      const [app] = await tx
        .insert(applications)
        .values({
          organizationName: parsed.data.organizationName,
          contactEmail: parsed.data.contactEmail.toLowerCase(),
          fundingRoundId: parsed.data.fundingRoundId,
          amountRequested,
          submissionDate: parsed.data.submissionDate,
          ownerId,
          status: "SUBMITTED",
        })
        .returning();

      await appendTimelineEvent(tx, {
        applicationId: app.id,
        actorId: caller.id,
        eventType: "APPLICATION_CREATED",
        newStatus: "SUBMITTED",
        comment: `Created for ${round.name} requesting $${amountRequested}.`,
      });

      return app;
    });

    return NextResponse.json({ application: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
