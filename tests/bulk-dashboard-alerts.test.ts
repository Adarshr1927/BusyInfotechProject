import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { fundingRounds, users } from "@/db/schema";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as bulkAssignPost } from "@/app/api/rounds/[id]/bulk-assign/route";
import { GET as exportCsvGet } from "@/app/api/rounds/[id]/export-csv/route";
import { GET as dashboardGet } from "@/app/api/dashboard/route";
import { GET as alertsGet } from "@/app/api/alerts/route";
import { POST as dismissAlertPost } from "@/app/api/alerts/[assignmentId]/dismiss/route";
import { PATCH as assignmentPatch } from "@/app/api/assignments/[id]/route";
import { extractSessionCookie, resetAndSeedTestDb } from "./test-helpers";

async function loginAs(email: string, password: string): Promise<string> {
  const res = await loginPost(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
  );
  expect(res.status).toBe(200);
  return extractSessionCookie(res);
}

describe("Bulk assign, CSV export, dashboard metrics, and overdue alert lifecycle", () => {
  beforeEach(async () => {
    await resetAndSeedTestDb();
  });

  afterAll(async () => {
    await closeDb();
  });

  it("executes bulk assignment with accurate per-assignment success and refusal report", async () => {
    const officerCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const priyaCookie = await loginAs("reviewer@foundation.org", "GrantReviewer2026!");
    const db = await getDb();

    const [eduRound] = await db
      .select()
      .from(fundingRounds)
      .where(eq(fundingRounds.name, "2026 Q4 Youth Education"));

    const allUsers = await db.select().from(users);
    const priya = allUsers.find((u) => u.email === "reviewer@foundation.org")!;
    const samuel = allUsers.find((u) => u.email === "samuel@foundation.org")!;
    const marcus = allUsers.find((u) => u.email === "marcus@foundation.org")!;

    const forbidden = await bulkAssignPost(
      new Request(`http://localhost/api/rounds/${eduRound.id}/bulk-assign`, {
        method: "POST",
        headers: { cookie: priyaCookie, "content-type": "application/json" },
        body: JSON.stringify({ reviewerIds: [priya.id], dueDate: "2026-12-20" }),
      }),
      { params: Promise.resolve({ id: String(eduRound.id) }) },
    );
    expect(forbidden.status).toBe(403);

    const bulkRes = await bulkAssignPost(
      new Request(`http://localhost/api/rounds/${eduRound.id}/bulk-assign`, {
        method: "POST",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({
          reviewerIds: [priya.id, samuel.id, marcus.id],
          dueDate: "2026-12-20",
        }),
      }),
      { params: Promise.resolve({ id: String(eduRound.id) }) },
    );
    expect(bulkRes.status).toBe(200);
    const report = await bulkRes.json();

    // 3 active apps in Youth Education x 3 reviewers = 9 attempts
    expect(report.totalAttempts).toBe(9);
    // Priya succeeds on Cedar Creek & Bridgewater (2), Samuel succeeds on Cedar Creek & Bridgewater (2)
    expect(report.succeededCount).toBe(4);
    expect(report.refusedCount).toBe(5);

    const samuelHarbor = report.results.find(
      (r: { reviewerId: number; organizationName: string }) =>
        r.reviewerId === samuel.id && r.organizationName === "Harborfront Literacy Alliance",
    );
    expect(samuelHarbor.status).toBe("REFUSED");
    expect(samuelHarbor.reason).toMatch(/conflict of interest/i);

    const marcusAttempts = report.results.filter(
      (r: { reviewerId: number }) => r.reviewerId === marcus.id,
    );
    expect(marcusAttempts).toHaveLength(3);
    for (const item of marcusAttempts) {
      expect(item.status).toBe("REFUSED");
      if (item.organizationName === "Harborfront Literacy Alliance") {
        expect(item.reason).toMatch(/already assigned/i);
      } else {
        expect(item.reason).toMatch(/limit of 5 active assignments/i);
      }
    }
  });

  it("exports completed reviews for a funding round as criterion-broken CSV", async () => {
    const officerCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const priyaCookie = await loginAs("reviewer@foundation.org", "GrantReviewer2026!");
    const db = await getDb();

    const [healthRound] = await db
      .select()
      .from(fundingRounds)
      .where(eq(fundingRounds.name, "2026 Q4 Community Health"));

    const forbidden = await exportCsvGet(
      new Request(`http://localhost/api/rounds/${healthRound.id}/export-csv`, {
        headers: { cookie: priyaCookie },
      }),
      { params: Promise.resolve({ id: String(healthRound.id) }) },
    );
    expect(forbidden.status).toBe(403);

    const res = await exportCsvGet(
      new Request(`http://localhost/api/rounds/${healthRound.id}/export-csv`, {
        headers: { cookie: officerCookie },
      }),
      { params: Promise.resolve({ id: String(healthRound.id) }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");

    const csv = await res.text();
    const lines = csv.trim().split(/\r?\n/);
    // Header + 5 completed reviews in Community Health (3 Riverbend + 2 Northside; Eastside draft excluded)
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain("Impact Score,Feasibility Score,Budget Justification Score,Average Score");
    expect(csv).not.toContain("Initial draft: reviewing cold-chain");
  });

  it("computes dashboard metrics and handles overdue alert dismissal + reappearance on due date change", async () => {
    const officerCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const priyaCookie = await loginAs("reviewer@foundation.org", "GrantReviewer2026!");

    const poDashRes = await dashboardGet(
      new Request("http://localhost/api/dashboard", { headers: { cookie: officerCookie } }),
    );
    expect(poDashRes.status).toBe(200);
    const poDash = await poDashRes.json();
    expect(poDash.headlines.openApplications).toBe(7);
    expect(poDash.headlines.overdueApplications).toBe(2);
    expect(poDash.headlines.readyForDecision).toBe(1);
    const db = await getDb();
    const { applications: appsTable } = await import("@/db/schema");
    const { isNull, and: drizzleAnd, sql: drizzleSql } = await import("drizzle-orm");
    const [{ expectedMonthSum }] = await db
      .select({
        expectedMonthSum: drizzleSql<string>`COALESCE(SUM(${appsTable.amountRequested}), 0)::numeric(12,2)::text`,
      })
      .from(appsTable)
      .where(
        drizzleAnd(
          isNull(appsTable.archivedAt),
          drizzleSql`to_char(${appsTable.submissionDate}, 'YYYY-MM') = to_char(CURRENT_DATE, 'YYYY-MM')`,
        ),
      );
    expect(poDash.headlines.amountRequestedThisMonth).toBe(expectedMonthSum);
    expect(poDash.decidedPerWeek).toHaveLength(8);
    expect(poDash.byStatus).toHaveLength(4);
    expect(poDash.byRound).toHaveLength(3);

    // Reviewer dashboard is scoped only to assigned apps
    const revDashRes = await dashboardGet(
      new Request("http://localhost/api/dashboard", { headers: { cookie: priyaCookie } }),
    );
    expect(revDashRes.status).toBe(200);
    const revDash = await revDashRes.json();
    expect(revDash.headlines.openApplications).toBe(4);

    // Overdue alerts for PO
    const forbiddenAlerts = await alertsGet(
      new Request("http://localhost/api/alerts", { headers: { cookie: priyaCookie } }),
    );
    expect(forbiddenAlerts.status).toBe(403);

    const alertsRes1 = await alertsGet(
      new Request("http://localhost/api/alerts", { headers: { cookie: officerCookie } }),
    );
    expect(alertsRes1.status).toBe(200);
    const alertsData1 = await alertsRes1.json();
    expect(alertsData1.count).toBe(2);
    const targetAlert = alertsData1.alerts[0];

    // Dismiss alert
    const dismissRes = await dismissAlertPost(
      new Request(`http://localhost/api/alerts/${targetAlert.assignmentId}/dismiss`, {
        method: "POST",
        headers: { cookie: officerCookie },
      }),
      { params: Promise.resolve({ assignmentId: String(targetAlert.assignmentId) }) },
    );
    expect(dismissRes.status).toBe(200);

    const alertsData2 = await (
      await alertsGet(new Request("http://localhost/api/alerts", { headers: { cookie: officerCookie } }))
    ).json();
    expect(alertsData2.count).toBe(1);

    // Move due date into the future -> remains hidden
    const futurePatch = await assignmentPatch(
      new Request(`http://localhost/api/assignments/${targetAlert.assignmentId}`, {
        method: "PATCH",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({ dueDate: new Date(Date.now() + 5 * 86400000).toISOString() }),
      }),
      { params: Promise.resolve({ id: String(targetAlert.assignmentId) }) },
    );
    expect(futurePatch.status).toBe(200);

    const alertsData3 = await (
      await alertsGet(new Request("http://localhost/api/alerts", { headers: { cookie: officerCookie } }))
    ).json();
    expect(alertsData3.count).toBe(1);

    // New due date passes before review completion -> alert returns!
    const pastPatch = await assignmentPatch(
      new Request(`http://localhost/api/assignments/${targetAlert.assignmentId}`, {
        method: "PATCH",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({ dueDate: new Date(Date.now() - 3600 * 1000).toISOString() }),
      }),
      { params: Promise.resolve({ id: String(targetAlert.assignmentId) }) },
    );
    expect(pastPatch.status).toBe(200);

    const alertsData4 = await (
      await alertsGet(new Request("http://localhost/api/alerts", { headers: { cookie: officerCookie } }))
    ).json();
    expect(alertsData4.count).toBe(2);
    expect(
      alertsData4.alerts.some(
        (a: { assignmentId: number }) => a.assignmentId === targetAlert.assignmentId,
      ),
    ).toBe(true);
  });
});
