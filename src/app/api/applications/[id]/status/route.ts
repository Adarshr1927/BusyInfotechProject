import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { APPLICATION_STATUSES, DECISION_OUTCOMES } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";
import { transitionApplicationStatusInTx } from "@/lib/domain";

const statusSchema = z.object({
  status: z.enum(APPLICATION_STATUSES),
  decisionOutcome: z.enum(DECISION_OUTCOMES).optional().nullable(),
  decisionNotes: z.string().trim().max(2000).optional().nullable(),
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
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid status payload.", "VALIDATION_ERROR");
    }

    const updated = await db.transaction((tx) =>
      transitionApplicationStatusInTx(tx, {
        applicationId: appId,
        actorId: caller.id,
        targetStatus: parsed.data.status,
        decisionOutcome: parsed.data.decisionOutcome,
        decisionNotes: parsed.data.decisionNotes,
      }),
    );

    return NextResponse.json({ application: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
