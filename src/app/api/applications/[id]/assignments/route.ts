import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { assignReviewerInTx, parseDueDate } from "@/lib/domain";

const assignSchema = z.object({
  reviewerId: z.coerce.number().int().positive("Reviewer is required."),
  dueDate: z.string().trim().min(1, "Review due date is required."),
});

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

    const body = await request.json();
    const parsed = assignSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid assignment payload.", "VALIDATION_ERROR");
    }

    const dueDate = parseDueDate(parsed.data.dueDate);

    const result = await db.transaction((tx) =>
      assignReviewerInTx(tx, {
        applicationId: appId,
        reviewerId: parsed.data.reviewerId,
        actorId: caller.id,
        dueDate,
      }),
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
