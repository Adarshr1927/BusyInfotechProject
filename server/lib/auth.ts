import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Request, Response } from "express";
import { User } from "../models/User.js";
import type { UserRole } from "../models/types.js";
import { ensureSeeded } from "../seed.js";

export const SESSION_COOKIE_NAME = "grant_session";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
};

function getJwtSecret(): string {
  return process.env.JWT_SECRET?.trim() || "dev-only-grant-review-secret-change-in-prod";
}

export function signSessionToken(user: SessionUser): string {
  return jwt.sign(
    {
      sub: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
    getJwtSecret(),
    { algorithm: "HS256", expiresIn: "7d" },
  );
}

export function verifySessionToken(token: string): SessionUser | null {
  try {
    const payload = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload;
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    if (payload.role !== "PROGRAM_OFFICER" && payload.role !== "REVIEWER") return null;
    if (typeof payload.email !== "string" || typeof payload.name !== "string") return null;
    return {
      id: payload.sub,
      name: payload.name,
      email: payload.email,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

export async function authenticateCredentials(
  email: string,
  password: string,
): Promise<SessionUser | null> {
  await ensureSeeded();
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).lean();
  if (!user) return null;
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return null;
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof token !== "string" || !token) return null;
  const parsed = verifySessionToken(token);
  if (!parsed) return null;

  await ensureSeeded();
  const dbUser = await User.findById(parsed.id)
    .select("name email role")
    .lean();
  if (!dbUser) return null;

  return {
    id: String(dbUser._id),
    name: dbUser.name,
    email: dbUser.email,
    role: dbUser.role,
  };
}

function isSecureRequest(req?: Request): boolean {
  if (!req) return process.env.NODE_ENV === "production";
  const forwardedProto = req.headers["x-forwarded-proto"];
  if (typeof forwardedProto === "string") {
    return forwardedProto.split(",")[0].trim() === "https";
  }
  return req.protocol === "https";
}

export function setSessionCookie(res: Response, token: string, req?: Request): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response, req?: Request): void {
  res.cookie(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: "/",
    maxAge: 0,
  });
}
