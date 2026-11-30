import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateCredentials, setSessionCookie, signSessionToken } from "@/lib/auth";
import { AppError, handleApiError } from "@/lib/http";

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message ?? "Invalid login credentials.", "VALIDATION_ERROR");
    }

    const user = await authenticateCredentials(parsed.data.email, parsed.data.password);
    if (!user) {
      throw new AppError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
    }

    const token = await signSessionToken(user);
    const response = NextResponse.json({ user });
    setSessionCookie(response, token, request);
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
