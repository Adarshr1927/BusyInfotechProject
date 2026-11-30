import { NextResponse } from "next/server";
import { getSessionUser, type SessionUser } from "./auth";
import type { UserRole } from "@/db/schema";

export class AppError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code = "BAD_REQUEST") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export async function requireAuth(
  request: Request,
  allowedRoles?: UserRole[],
): Promise<SessionUser> {
  const user = await getSessionUser(request);
  if (!user) {
    throw new AppError(401, "Authentication required. Please sign in.", "UNAUTHORIZED");
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw new AppError(
      403,
      `Forbidden: ${user.role} accounts cannot perform this action.`,
      "FORBIDDEN",
    );
  }
  return user;
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof AppError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.status },
    );
  }
  if (err instanceof SyntaxError) {
    return NextResponse.json(
      { error: "Invalid JSON request body.", code: "INVALID_JSON" },
      { status: 400 },
    );
  }
  console.error("Unhandled API error:", err);
  return NextResponse.json(
    { error: "Internal server error.", code: "INTERNAL_ERROR" },
    { status: 500 },
  );
}
