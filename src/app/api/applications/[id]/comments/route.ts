import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications, assignments } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { appendTimelineEvent } from "@/lib/domain";

const commentSchema = z.object({
  comment: z.string().trim().min(1, "Comment cannot be empty.").max(2000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await requireAuth(request);
    await ensureSeeded();
    const db = await getDb();

    const { id: rawId } = await context.params;
    const appId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(appId) || appId <= 0) {
      throw new AppError(400, "Invalid application ID.", "INVALID_ID");
    }

    const body = await request.json();
    const parsed = commentSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid comment.", "VALIDATION_ERROR");
    }

    await db.transaction(async (tx) => {
      const [app] = await tx.select().from(applications).where(eq(applications.id, appId)).limit(1);
      if (!app) {
        throw new AppError(404, "Grant application not found.", "NOT_FOUND");
      }

      if (caller.role === "REVIEWER") {
        const [assigned] = await tx
          .select({ id: assignments.id })
          .from(assignments)
          .where(and(eq(assignments.applicationId, appId), eq(assignments.reviewerId, caller.id)))
          .limit(1);
        if (!assigned || app.archivedAt) {
          throw new AppError(403, "Forbidden: you can only comment on applications assigned to you.", "FORBIDDEN");
        }
      }

      await appendTimelineEvent(tx, {
        applicationId: appId,
        actorId: caller.id,
        eventType: "COMMENT_ADDED",
        comment: parsed.data.comment,
      });
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
