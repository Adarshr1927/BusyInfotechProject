import http from "node:http";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@server/app.js";
import { closeDb, connectDb } from "@server/db.js";
import { resetSeedCache, seedIfEmpty } from "@server/seed.js";
import { Application } from "@server/models/Application.js";
import { FundingRound } from "@server/models/FundingRound.js";
import { Review } from "@server/models/Review.js";
import { TimelineEvent } from "@server/models/TimelineEvent.js";
import { User } from "@server/models/User.js";
import { decimalToString, sumDecimalStrings } from "@server/lib/domain.js";

let server: http.Server;
let baseUrl = "";

async function resetTestDb() {
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/grant_review_test";
  await connectDb();
  await mongoose.connection.dropDatabase();
  resetSeedCache();
  await seedIfEmpty();
}

async function loginAs(email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Missing set-cookie header");
  return setCookie.split(";")[0];
}

describe("MERN Grant Application Review Integration Tests", () => {
  beforeAll(async () => {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/grant_review_test";
    await connectDb();
    const app = createApp();
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDb();
  });

  it("enforces authentication, RBAC, and Mongoose immutability guards", async () => {
    const unauth = await fetch(`${baseUrl}/api/applications`);
    expect(unauth.status).toBe(401);

    const poCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const revCookie = await loginAs("reviewer@foundation.org", "GrantReviewer2026!");

    // Reviewer cannot list reviewers or alerts, but can list Program Officers for filter dropdown
    const revUsersBlocked = await fetch(`${baseUrl}/api/users?role=REVIEWER`, {
      headers: { cookie: revCookie },
    });
    expect(revUsersBlocked.status).toBe(403);

    const revOfficersAllowed = await fetch(`${baseUrl}/api/users?role=PROGRAM_OFFICER`, {
      headers: { cookie: revCookie },
    });
    expect(revOfficersAllowed.status).toBe(200);

    const poUsers = await fetch(`${baseUrl}/api/users?role=REVIEWER`, {
      headers: { cookie: poCookie },
    });
    expect(poUsers.status).toBe(200);
    const poUsersJson = await poUsers.json();
    const marcus = poUsersJson.users.find(
      (u: { email: string }) => u.email === "marcus@foundation.org",
    );
    expect(marcus.activeAssignments).toBe(5);

    // Mongoose immutability hooks on TimelineEvent & completed Review
    const event = await TimelineEvent.findOne();
    expect(event).not.toBeNull();
    await expect(
      TimelineEvent.updateOne({ _id: event!._id }, { $set: { comment: "tampered" } }),
    ).rejects.toThrow(/append-only/i);
    await expect(TimelineEvent.deleteOne({ _id: event!._id })).rejects.toThrow(/append-only/i);

    const completedRev = await Review.findOne({ status: "COMPLETED" });
    expect(completedRev).not.toBeNull();
    await expect(
      Review.updateOne({ _id: completedRev!._id }, { $set: { impactScore: 1 } }),
    ).rejects.toThrow(/cannot be modified/i);
  });

  it("enforces search/filter/sort/pagination, exact decimals, archive/restore, and reviewer visibility", async () => {
    const poCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const revCookie = await loginAs("reviewer@foundation.org", "GrantReviewer2026!");

    const listRes = await fetch(
      `${baseUrl}/api/applications?page=1&pageSize=5&sortBy=amountRequested&sortDir=desc`,
      { headers: { cookie: poCookie } },
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.total).toBe(13);
    expect(listData.items).toHaveLength(5);
    expect(Number(listData.items[0].amountRequested)).toBeGreaterThanOrEqual(
      Number(listData.items[1].amountRequested),
    );

    // Reviewer only sees assigned non-archived apps (Priya = 6)
    const revListRes = await fetch(`${baseUrl}/api/applications?page=1&pageSize=20`, {
      headers: { cookie: revCookie },
    });
    expect((await revListRes.json()).total).toBe(6);

    // Unassigned app returns 403 for reviewer
    const cedar = await Application.findOne({
      organizationName: "Cedar Creek STEM Workshop",
    }).lean();
    const forbiddenDetail = await fetch(`${baseUrl}/api/applications/${cedar!._id}`, {
      headers: { cookie: revCookie },
    });
    expect(forbiddenDetail.status).toBe(403);

    // Create, edit, archive, restore
    const round = await FundingRound.findOne().lean();
    const createRes = await fetch(`${baseUrl}/api/applications`, {
      method: "POST",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({
        organizationName: "Maple Leaf Food Pantry",
        contactEmail: "grants@mapleleaf.org",
        fundingRoundId: String(round!._id),
        amountRequested: "15250.75",
        submissionDate: "2026-11-29",
      }),
    });
    expect(createRes.status).toBe(201);
    const { application: created } = await createRes.json();
    expect(created.amountRequested).toBe("15250.75");

    const archRes = await fetch(`${baseUrl}/api/applications/${created.id}/archive`, {
      method: "POST",
      headers: { cookie: poCookie },
    });
    expect(archRes.status).toBe(200);

    const hiddenSearch = await (
      await fetch(`${baseUrl}/api/applications?q=Maple+Leaf`, { headers: { cookie: poCookie } })
    ).json();
    expect(hiddenSearch.total).toBe(0);

    const restoreRes = await fetch(`${baseUrl}/api/applications/${created.id}/restore`, {
      method: "POST",
      headers: { cookie: poCookie },
    });
    expect(restoreRes.status).toBe(200);
  });

  it("enforces status lifecycle, 5-slot cap, COI blocking, review locking, and assignment management", async () => {
    const poCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const priyaCookie = await loginAs("reviewer@foundation.org", "GrantReviewer2026!");
    const samuelCookie = await loginAs("samuel@foundation.org", "GrantReviewer2026!");

    const cedar = await Application.findOne({
      organizationName: "Cedar Creek STEM Workshop",
    }).lean();
    const harbor = await Application.findOne({
      organizationName: "Harborfront Literacy Alliance",
    }).lean();
    const northside = await Application.findOne({
      organizationName: "Northside Maternal Care Network",
    }).lean();
    const oakridge = await Application.findOne({
      organizationName: "Oakridge Behavioral Health",
    }).lean();

    const marcus = await User.findOne({ email: "marcus@foundation.org" }).lean();
    const samuel = await User.findOne({ email: "samuel@foundation.org" }).lean();

    // Illegal jump SUBMITTED -> UNDER_REVIEW
    const badJump = await fetch(`${baseUrl}/api/applications/${cedar!._id}/status`, {
      method: "POST",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "UNDER_REVIEW" }),
    });
    expect(badJump.status).toBe(400);

    // COI rejection: Samuel on Harborfront
    const coiAssign = await fetch(`${baseUrl}/api/applications/${harbor!._id}/assignments`, {
      method: "POST",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({ reviewerId: String(samuel!._id), dueDate: "2026-12-20" }),
    });
    expect(coiAssign.status).toBe(409);

    // 5-assignment limit: Marcus on Cedar
    const limitAssign = await fetch(`${baseUrl}/api/applications/${cedar!._id}/assignments`, {
      method: "POST",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({ reviewerId: String(marcus!._id), dueDate: "2026-12-20" }),
    });
    expect(limitAssign.status).toBe(409);

    // Northside has 2 completed reviews -> cannot move to DECIDED yet
    const prematureDecide = await fetch(`${baseUrl}/api/applications/${northside!._id}/status`, {
      method: "POST",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({ status: "DECIDED" }),
    });
    expect(prematureDecide.status).toBe(409);

    // Priya completes her review on Northside -> now 3 completed -> DECIDED succeeds, then locked
    const completeNorthside = await fetch(`${baseUrl}/api/applications/${northside!._id}/reviews`, {
      method: "PUT",
      headers: { cookie: priyaCookie, "content-type": "application/json" },
      body: JSON.stringify({
        impactScore: 5,
        feasibilityScore: 4,
        budgetJustificationScore: 5,
        comments: "Third completed review.",
        action: "COMPLETE",
      }),
    });
    expect(completeNorthside.status).toBe(200);

    const lockedRetry = await fetch(`${baseUrl}/api/applications/${northside!._id}/reviews`, {
      method: "PUT",
      headers: { cookie: priyaCookie, "content-type": "application/json" },
      body: JSON.stringify({
        impactScore: 1,
        feasibilityScore: 1,
        budgetJustificationScore: 1,
        comments: "Edit attempt",
        action: "COMPLETE",
      }),
    });
    expect(lockedRetry.status).toBe(409);

    const decideOk = await fetch(`${baseUrl}/api/applications/${northside!._id}/status`, {
      method: "POST",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({
        status: "DECIDED",
        decisionOutcome: "FUNDED",
        decisionNotes: "Approved.",
      }),
    });
    expect(decideOk.status).toBe(200);

    // Samuel declares COI on Oakridge -> assignment removed and future assign blocked
    const declareCoi = await fetch(`${baseUrl}/api/applications/${oakridge!._id}/conflicts`, {
      method: "POST",
      headers: { cookie: samuelCookie, "content-type": "application/json" },
      body: JSON.stringify({ reason: "Sit on advisory board." }),
    });
    expect(declareCoi.status).toBe(201);

    const reassignBlocked = await fetch(`${baseUrl}/api/applications/${oakridge!._id}/assignments`, {
      method: "POST",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({ reviewerId: String(samuel!._id), dueDate: "2026-12-20" }),
    });
    expect(reassignBlocked.status).toBe(409);
  });

  it("handles bulk assign report, criterion CSV export, dashboard metrics, and overdue alert reappearance", async () => {
    const poCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const eduRound = await FundingRound.findOne({ name: "2026 Q4 Youth Education" }).lean();
    const healthRound = await FundingRound.findOne({ name: "2026 Q4 Community Health" }).lean();

    const [priya, samuel, marcus] = await Promise.all([
      User.findOne({ email: "reviewer@foundation.org" }).lean(),
      User.findOne({ email: "samuel@foundation.org" }).lean(),
      User.findOne({ email: "marcus@foundation.org" }).lean(),
    ]);

    const bulkRes = await fetch(`${baseUrl}/api/rounds/${eduRound!._id}/bulk-assign`, {
      method: "POST",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({
        reviewerIds: [String(priya!._id), String(samuel!._id), String(marcus!._id)],
        dueDate: "2026-12-20",
      }),
    });
    expect(bulkRes.status).toBe(200);
    const bulkReport = await bulkRes.json();
    expect(bulkReport.totalAttempts).toBe(9);
    expect(bulkReport.succeededCount).toBe(4);
    expect(bulkReport.refusedCount).toBe(5);

    const csvRes = await fetch(`${baseUrl}/api/rounds/${healthRound!._id}/export-csv`, {
      headers: { cookie: poCookie },
    });
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText.trim().split(/\r?\n/)).toHaveLength(6);

    const dashRes = await fetch(`${baseUrl}/api/dashboard`, { headers: { cookie: poCookie } });
    const dash = await dashRes.json();
    expect(dash.headlines.openApplications).toBe(7);
    expect(dash.headlines.overdueApplications).toBe(2);
    expect(dash.headlines.readyForDecision).toBe(1);

    const monthPrefix = new Date().toISOString().slice(0, 7);
    const activeApps = await Application.find({ archivedAt: null }).lean();
    const expectedMonthSum = sumDecimalStrings(
      activeApps
        .filter((a) => a.submissionDate.startsWith(monthPrefix))
        .map((a) => decimalToString(a.amountRequested)),
    );
    expect(dash.headlines.amountRequestedThisMonth).toBe(expectedMonthSum);

    // Overdue alert dismiss & reappearance when dueDate changes and passes again
    const alerts1 = await (
      await fetch(`${baseUrl}/api/alerts`, { headers: { cookie: poCookie } })
    ).json();
    expect(alerts1.count).toBe(2);
    const targetId = alerts1.alerts[0].assignmentId;

    await fetch(`${baseUrl}/api/alerts/${targetId}/dismiss`, {
      method: "POST",
      headers: { cookie: poCookie },
    });
    const alerts2 = await (
      await fetch(`${baseUrl}/api/alerts`, { headers: { cookie: poCookie } })
    ).json();
    expect(alerts2.count).toBe(1);

    await fetch(`${baseUrl}/api/assignments/${targetId}`, {
      method: "PATCH",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({ dueDate: new Date(Date.now() + 5 * 86400000).toISOString() }),
    });
    const alerts3 = await (
      await fetch(`${baseUrl}/api/alerts`, { headers: { cookie: poCookie } })
    ).json();
    expect(alerts3.count).toBe(1);

    await fetch(`${baseUrl}/api/assignments/${targetId}`, {
      method: "PATCH",
      headers: { cookie: poCookie, "content-type": "application/json" },
      body: JSON.stringify({ dueDate: new Date(Date.now() - 3600 * 1000).toISOString() }),
    });
    const alerts4 = await (
      await fetch(`${baseUrl}/api/alerts`, { headers: { cookie: poCookie } })
    ).json();
    expect(alerts4.count).toBe(2);
  });
});
