import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "../models/types.js";
import { getSessionUser, type SessionUser } from "./auth.js";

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

export type AuthedRequest = Request & { user: SessionUser };

export function requireAuth(allowedRoles?: UserRole[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const user = await getSessionUser(req);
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
      (req as AuthedRequest).user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({ error: "Invalid JSON request body.", code: "INVALID_JSON" });
    return;
  }
  console.error("Unhandled Express error:", err);
  res.status(500).json({ error: "Internal server error.", code: "INTERNAL_ERROR" });
}
