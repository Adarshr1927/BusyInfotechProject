import { beforeEach, afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { applications, conflictsOfInterest, reviews, timelineEvents, users } from "@/db/schema";
import { assignReviewerInTx, parseDecimalAmount, transitionApplicationStatusInTx } from "@/lib/domain";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as meGet } from "@/app/api/auth/me/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as usersGet } from "@/app/api/users/route";
import { extractSessionCookie, resetAndSeedTestDb } from "./test-helpers";

describe("Authentication, RBAC, DB triggers, and core domain rules", () => {
  beforeEach(async () => {
    await resetAndSeedTestDb();
  });

  afterAll(async () => {
    await closeDb();
  });

  it("authenticates users via email/password and enforces session cookie + RBAC", async () => {
    const badLogin = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "officer@foundation.org", password: "wrong" }),
      }),
    );
    expect(badLogin.status).toBe(401);

    const officerLogin = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "officer@foundation.org", password: "GrantOfficer2026!" }),
      }),
    );
    expect(officerLogin.status).toBe(200);
    const officerCookie = extractSessionCookie(officerLogin);

    const meRes = await meGet(
      new Request("http://localhost/api/auth/me", { headers: { cookie: officerCookie } }),
    );
    expect(meRes.status).toBe(200);
    const meData = await meRes.json();
    expect(meData.user.role).toBe("PROGRAM_OFFICER");

    // Reviewer login
    const revLogin = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "reviewer@foundation.org", password: "GrantReviewer2026!" }),
      }),
    );
    expect(revLogin.status).toBe(200);
    const revCookie = extractSessionCookie(revLogin);

    // Reviewer cannot list reviewers
    const forbiddenUsers = await usersGet(
      new Request("http://localhost/api/users?role=REVIEWER", { headers: { cookie: revCookie } }),
    );
    expect(forbiddenUsers.status).toBe(403);

    // Program Officer can list reviewers with active assignment counts
    const allowedUsers = await usersGet(
      new Request("http://localhost/api/users?role=REVIEWER", { headers: { cookie: officerCookie } }),
    );
    expect(allowedUsers.status).toBe(200);
    const usersJson = await allowedUsers.json();
    const marcus = usersJson.users.find((u: { email: string }) => u.email === "marcus@foundation.org");
    expect(marcus.activeAssignments).toBe(5);

    // Logout clears cookie
    const logoutRes = await logoutPost(new Request("http://localhost/api/auth/logout", { method: "POST" }));
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("enforces database-level immutability triggers on timeline_events and completed reviews", async () => {
    const db = await getDb();
    const [event] = await db.select().from(timelineEvents).limit(1);
    expect(event).toBeDefined();

    async function expectTriggerError(promise: Promise<unknown>, pattern: RegExp) {
      let caught: unknown;
      try {
        await promise;
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeDefined();
      const errObj = caught as { message?: string; cause?: { message?: string } };
      const fullMessage = `${errObj.message ?? ""} ${errObj.cause?.message ?? ""}`;
      expect(fullMessage).toMatch(pattern);
    }

    await expectTriggerError(
      db.execute(sql`UPDATE timeline_events SET comment = 'tampered' WHERE id = ${event.id}`),
      /append-only/i,
    );

    await expectTriggerError(
      db.execute(sql`DELETE FROM timeline_events WHERE id = ${event.id}`),
      /append-only/i,
    );

    const [completedReview] = await db
      .select()
      .from(reviews)
      .where(eq(reviews.status, "COMPLETED"))
      .limit(1);
    expect(completedReview).toBeDefined();

    await expectTriggerError(
      db.execute(sql`UPDATE reviews SET impact_score = 1 WHERE id = ${completedReview.id}`),
      /completed reviews cannot be modified/i,
    );
  });

  it("validates exact decimal amounts and enforces COI, 5-assignment cap, and status transitions", async () => {
    expect(parseDecimalAmount("42500.5")).toBe("42500.50");
    expect(() => parseDecimalAmount("0")).toThrow();
    expect(() => parseDecimalAmount("10.123")).toThrow();

    const db = await getDb();
    const [officer] = await db.select().from(users).where(eq(users.email, "officer@foundation.org"));
    const [marcus] = await db.select().from(users).where(eq(users.email, "marcus@foundation.org"));
    const [samuel] = await db.select().from(users).where(eq(users.email, "samuel@foundation.org"));
    const [priya] = await db.select().from(users).where(eq(users.email, "reviewer@foundation.org"));

    const [cedar] = await db
      .select()
      .from(applications)
      .where(eq(applications.organizationName, "Cedar Creek STEM Workshop"));
    const [harbor] = await db
      .select()
      .from(applications)
      .where(eq(applications.organizationName, "Harborfront Literacy Alliance"));
    const [northside] = await db
      .select()
      .from(applications)
      .where(eq(applications.organizationName, "Northside Maternal Care Network"));

    // Illegal status jump: SUBMITTED -> UNDER_REVIEW
    await expect(
      db.transaction((tx) =>
        transitionApplicationStatusInTx(tx, {
          applicationId: cedar.id,
          actorId: officer.id,
          targetStatus: "UNDER_REVIEW",
        }),
      ),
    ).rejects.toThrow(/Illegal status transition/);

    // COI rejection: Samuel has COI on Harborfront
    await expect(
      db.transaction((tx) =>
        assignReviewerInTx(tx, {
          applicationId: harbor.id,
          reviewerId: samuel.id,
          actorId: officer.id,
          dueDate: new Date(Date.now() + 86400000),
        }),
      ),
    ).rejects.toThrow(/conflict of interest/i);

    // Limit of 5 active assignments: Marcus already has 5
    await expect(
      db.transaction((tx) =>
        assignReviewerInTx(tx, {
          applicationId: cedar.id,
          reviewerId: marcus.id,
          actorId: officer.id,
          dueDate: new Date(Date.now() + 86400000),
        }),
      ),
    ).rejects.toThrow(/limit of 5 active assignments/i);

    // Assigning Priya (3/5 active) to Cedar moves Cedar SUBMITTED -> ASSIGNED
    const assignResult = await db.transaction((tx) =>
      assignReviewerInTx(tx, {
        applicationId: cedar.id,
        reviewerId: priya.id,
        actorId: officer.id,
        dueDate: new Date(Date.now() + 86400000),
      }),
    );
    expect(assignResult.transitionedToAssigned).toBe(true);

    // Northside has only 2 completed reviews -> cannot move to DECIDED yet
    await expect(
      db.transaction((tx) =>
        transitionApplicationStatusInTx(tx, {
          applicationId: northside.id,
          actorId: officer.id,
          targetStatus: "DECIDED",
        }),
      ),
    ).rejects.toThrow(/at least 3 completed reviews/i);

    const [coiRow] = await db
      .select()
      .from(conflictsOfInterest)
      .where(eq(conflictsOfInterest.applicationId, harbor.id));
    expect(coiRow).toBeDefined();
  });
});
