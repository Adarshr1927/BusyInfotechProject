import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { fundingRounds } from "@/db/schema";
import { AppError, handleApiError, requireAuth } from "@/lib/http";

const createRoundSchema = z.object({
  name: z.string().trim().min(2, "Round name must be at least 2 characters.").max(120),
  description: z.string().trim().max(500).optional(),
});

export async function GET(request: Request) {
  try {
    await requireAuth(request);
    await ensureSeeded();
    const db = await getDb();

    const rounds = await db
      .select()
      .from(fundingRounds)
      .orderBy(asc(fundingRounds.name));

    return NextResponse.json({ rounds });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    await requireAuth(request, ["PROGRAM_OFFICER"]);
    await ensureSeeded();
    const db = await getDb();

    const body = await request.json();
    const parsed = createRoundSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid round details.", "VALIDATION_ERROR");
    }

    const [existing] = await db
      .select()
      .from(fundingRounds)
      .where(eq(fundingRounds.name, parsed.data.name))
      .limit(1);

    if (existing) {
      throw new AppError(409, "A funding round with that name already exists.", "DUPLICATE_ROUND");
    }

    const [created] = await db
      .insert(fundingRounds)
      .values({
        name: parsed.data.name,
        description: parsed.data.description || null,
      })
      .returning();

    return NextResponse.json({ round: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
