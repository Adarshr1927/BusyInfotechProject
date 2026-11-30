import fs from "node:fs";
import path from "node:path";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import { errorMiddleware } from "./lib/http.js";
import { authRouter } from "./routes/auth.js";
import { usersRouter } from "./routes/users.js";
import { roundsRouter } from "./routes/rounds.js";
import { applicationsRouter } from "./routes/applications.js";
import { assignmentsRouter } from "./routes/assignments.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { alertsRouter } from "./routes/alerts.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  app.use(cors({ origin: true, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/rounds", roundsRouter);
  app.use("/api/applications", applicationsRouter);
  app.use("/api/assignments", assignmentsRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/alerts", alertsRouter);

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found.", code: "NOT_FOUND" });
  });

  const clientDistDir = path.resolve(process.cwd(), "dist/client");
  if (fs.existsSync(path.join(clientDistDir, "index.html"))) {
    app.use(express.static(clientDistDir));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(clientDistDir, "index.html"));
    });
  }

  app.use(errorMiddleware);
  return app;
}
