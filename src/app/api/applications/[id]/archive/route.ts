import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { applications } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { appendTimelineEvent } from "@/lib/domain";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();
    const { id: rawId } = await context.params;
    const appId = Number.parseInt(rawId, 10);
    if (!Number.isInteger(appId) || appId <= 0) {
      throw new AppError(400, "Invalid application ID.", "INVALID_ID");
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(applications)
        .where(eq(applications.id, appId))
        .limit(1);
      if (!existing) {
        throw new AppError(404, "Grant application not found.", "NOT_FOUND");
      }
      if (existing.archivedAt) {
        throw new AppError(409, "Application is already archived.", "ALREADY_ARCHIVED");
      }

      const now = new Date();
      const [row] = await tx
        .update(applications)
        .set({ archivedAt: now, updatedAt: now })
        .where(eq(applications.id, appId))
        .returning();

      await appendTimelineEvent(tx, {
        applicationId: appId,
        actorId: caller.id,
        eventType: "APPLICATION_ARCHIVED",
        comment: "Application archived from active views.",
      });

      return row;
    });

    return NextResponse.json({ application: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
