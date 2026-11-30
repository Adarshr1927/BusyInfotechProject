import { Router } from "express";
import { z } from "zod";
import {
  authenticateCredentials,
  clearSessionCookie,
  getSessionUser,
  setSessionCookie,
  signSessionToken,
} from "../lib/auth.js";
import { AppError, asyncHandler } from "../lib/http.js";

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

export const authRouter = Router();

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        parsed.error.issues[0]?.message ?? "Invalid login credentials.",
        "VALIDATION_ERROR",
      );
    }

    const user = await authenticateCredentials(parsed.data.email, parsed.data.password);
    if (!user) {
      throw new AppError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
    }

    const token = signSessionToken(user);
    setSessionCookie(res, token, req);
    res.json({ user });
  }),
);

authRouter.post("/logout", (req, res) => {
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

authRouter.get(
  "/me",
  asyncHandler(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      res.status(401).json({ user: null });
      return;
    }
    res.json({ user });
  }),
);
