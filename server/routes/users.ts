import { Router } from "express";
import { User } from "../models/User.js";
import { ensureSeeded } from "../seed.js";
import { AppError, asyncHandler, requireAuth, type AuthedRequest } from "../lib/http.js";
import { MAX_ACTIVE_ASSIGNMENTS } from "../lib/domain.js";

export const usersRouter = Router();

usersRouter.get(
  "/",
  requireAuth(),
  asyncHandler(async (req, res) => {
    const caller = (req as AuthedRequest).user;
    await ensureSeeded();

    const roleFilter = typeof req.query.role === "string" ? req.query.role : undefined;

    if (caller.role === "REVIEWER" && roleFilter !== "PROGRAM_OFFICER") {
      throw new AppError(
        403,
        "Forbidden: reviewers may only list program officers for filtering.",
        "FORBIDDEN",
      );
    }

    const filter =
      roleFilter === "PROGRAM_OFFICER" || roleFilter === "REVIEWER"
        ? { role: roleFilter }
        : {};

    const list = await User.find(filter)
      .select("name email role activeAssignmentCount")
      .sort({ name: 1 })
      .lean();

    if (caller.role === "REVIEWER") {
      res.json({
        users: list.map((u) => ({
          id: String(u._id),
          name: u.name,
          role: u.role,
        })),
      });
      return;
    }

    res.json({
      users: list.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email,
        role: u.role,
        activeAssignments: u.role === "REVIEWER" ? u.activeAssignmentCount : undefined,
        maxActiveAssignments: u.role === "REVIEWER" ? MAX_ACTIVE_ASSIGNMENTS : undefined,
      })),
    });
  }),
);
