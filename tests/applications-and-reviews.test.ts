import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { applications, fundingRounds, users } from "@/db/schema";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as appsGet, POST as appsPost } from "@/app/api/applications/route";
import { GET as appDetailGet, PATCH as appPatch } from "@/app/api/applications/[id]/route";
import { POST as archivePost } from "@/app/api/applications/[id]/archive/route";
import { POST as restorePost } from "@/app/api/applications/[id]/restore/route";
import { POST as statusPost } from "@/app/api/applications/[id]/status/route";
import { POST as assignPost } from "@/app/api/applications/[id]/assignments/route";
import { PATCH as assignmentPatch, DELETE as assignmentDelete } from "@/app/api/assignments/[id]/route";
import { PUT as reviewPut } from "@/app/api/applications/[id]/reviews/route";
import { POST as conflictPost } from "@/app/api/applications/[id]/conflicts/route";
import { POST as commentPost } from "@/app/api/applications/[id]/comments/route";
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

describe("Applications, assignments, reviews, COI, and server-side search/filter/sort", () => {
  beforeEach(async () => {
    await resetAndSeedTestDb();
  });

  afterAll(async () => {
    await closeDb();
  });

  it("enforces server-side search, filters, sorting, pagination, and reviewer visibility isolation", async () => {
    const officerCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const priyaCookie = await loginAs("reviewer@foundation.org", "GrantReviewer2026!");

    // Default PO view excludes archived (13 active apps in seed)
    const poListRes = await appsGet(
      new Request("http://localhost/api/applications?page=1&pageSize=5&sortBy=amountRequested&sortDir=desc", {
        headers: { cookie: officerCookie },
      }),
    );
    expect(poListRes.status).toBe(200);
    const poList = await poListRes.json();
    expect(poList.total).toBe(13);
    expect(poList.items).toHaveLength(5);
    expect(Number(poList.items[0].amountRequested)).toBeGreaterThanOrEqual(
      Number(poList.items[1].amountRequested),
    );

    // Search by organization / email
    const searchRes = await appsGet(
      new Request("http://localhost/api/applications?q=riverbendclinic.org", {
        headers: { cookie: officerCookie },
      }),
    );
    const searchData = await searchRes.json();
    expect(searchData.total).toBe(1);
    expect(searchData.items[0].organizationName).toBe("Riverbend Mobile Clinic");

    // Filter by overdue=true
    const overdueRes = await appsGet(
      new Request("http://localhost/api/applications?overdue=true", {
        headers: { cookie: officerCookie },
      }),
    );
    const overdueData = await overdueRes.json();
    expect(overdueData.total).toBeGreaterThanOrEqual(2);

    // Reviewer only sees assigned non-archived apps (Priya is assigned to 6 non-archived apps)
    const revListRes = await appsGet(
      new Request("http://localhost/api/applications?page=1&pageSize=20", {
        headers: { cookie: priyaCookie },
      }),
    );
    const revList = await revListRes.json();
    expect(revList.total).toBe(6);

    // Reviewer cannot open unassigned app (Cedar Creek STEM Workshop)
    const db = await getDb();
    const [cedar] = await db
      .select()
      .from(applications)
      .where(eq(applications.organizationName, "Cedar Creek STEM Workshop"));
    const forbiddenDetail = await appDetailGet(
      new Request(`http://localhost/api/applications/${cedar.id}`, {
        headers: { cookie: priyaCookie },
      }),
      { params: Promise.resolve({ id: String(cedar.id) }) },
    );
    expect(forbiddenDetail.status).toBe(403);

    // Reviewer cannot create an application
    const forbiddenCreate = await appsPost(
      new Request("http://localhost/api/applications", {
        method: "POST",
        headers: { cookie: priyaCookie, "content-type": "application/json" },
        body: JSON.stringify({
          organizationName: "Unauthorized Org",
          contactEmail: "u@org.org",
          fundingRoundId: cedar.fundingRoundId,
          amountRequested: "1000.00",
          submissionDate: "2026-11-30",
        }),
      }),
    );
    expect(forbiddenCreate.status).toBe(403);
  });

  it("supports creating, editing, archiving, restoring, and preserving review history", async () => {
    const officerCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const db = await getDb();
    const [round] = await db.select().from(fundingRounds).limit(1);

    const createRes = await appsPost(
      new Request("http://localhost/api/applications", {
        method: "POST",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({
          organizationName: "Maple Leaf Food Pantry",
          contactEmail: "grants@mapleleafpantry.org",
          fundingRoundId: round.id,
          amountRequested: "15250.75",
          submissionDate: "2026-11-29",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { application: created } = await createRes.json();
    expect(created.amountRequested).toBe("15250.75");
    expect(created.status).toBe("SUBMITTED");

    const editRes = await appPatch(
      new Request(`http://localhost/api/applications/${created.id}`, {
        method: "PATCH",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({ amountRequested: "16000.25" }),
      }),
      { params: Promise.resolve({ id: String(created.id) }) },
    );
    expect(editRes.status).toBe(200);
    expect((await editRes.json()).application.amountRequested).toBe("16000.25");

    // Archive hides from default view
    const archiveRes = await archivePost(
      new Request(`http://localhost/api/applications/${created.id}/archive`, {
        method: "POST",
        headers: { cookie: officerCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) },
    );
    expect(archiveRes.status).toBe(200);

    const defaultSearch = await appsGet(
      new Request("http://localhost/api/applications?q=Maple+Leaf", {
        headers: { cookie: officerCookie },
      }),
    );
    expect((await defaultSearch.json()).total).toBe(0);

    const archivedSearch = await appsGet(
      new Request("http://localhost/api/applications?q=Maple+Leaf&archived=only", {
        headers: { cookie: officerCookie },
      }),
    );
    expect((await archivedSearch.json()).total).toBe(1);

    // Restore brings it back
    const restoreRes = await restorePost(
      new Request(`http://localhost/api/applications/${created.id}/restore`, {
        method: "POST",
        headers: { cookie: officerCookie },
      }),
      { params: Promise.resolve({ id: String(created.id) }) },
    );
    expect(restoreRes.status).toBe(200);

    const afterRestoreSearch = await appsGet(
      new Request("http://localhost/api/applications?q=Maple+Leaf", {
        headers: { cookie: officerCookie },
      }),
    );
    expect((await afterRestoreSearch.json()).total).toBe(1);

    // Archived seeded app preserves its completed review history
    const [legacy] = await db
      .select()
      .from(applications)
      .where(eq(applications.organizationName, "Legacy Civic Theater (Archived)"));
    const legacyDetail = await appDetailGet(
      new Request(`http://localhost/api/applications/${legacy.id}`, {
        headers: { cookie: officerCookie },
      }),
      { params: Promise.resolve({ id: String(legacy.id) }) },
    );
    const legacyData = await legacyDetail.json();
    expect(legacyData.completedReviews).toHaveLength(1);
  });

  it("handles draft/completed review locking, COI withdrawal, assignment management, and status decision", async () => {
    const officerCookie = await loginAs("officer@foundation.org", "GrantOfficer2026!");
    const priyaCookie = await loginAs("reviewer@foundation.org", "GrantReviewer2026!");
    const samuelCookie = await loginAs("samuel@foundation.org", "GrantReviewer2026!");
    const db = await getDb();

    const [eastside] = await db
      .select()
      .from(applications)
      .where(eq(applications.organizationName, "Eastside Community Pharmacy"));
    const [northside] = await db
      .select()
      .from(applications)
      .where(eq(applications.organizationName, "Northside Maternal Care Network"));
    const [elena] = await db.select().from(users).where(eq(users.email, "elena@foundation.org"));

    // Priya updates her draft on Eastside, then completes it, then cannot edit it
    const draftRes = await reviewPut(
      new Request(`http://localhost/api/applications/${eastside.id}/reviews`, {
        method: "PUT",
        headers: { cookie: priyaCookie, "content-type": "application/json" },
        body: JSON.stringify({
          impactScore: 5,
          feasibilityScore: 4,
          budgetJustificationScore: 4,
          comments: "Updated draft notes",
          action: "DRAFT",
        }),
      }),
      { params: Promise.resolve({ id: String(eastside.id) }) },
    );
    expect(draftRes.status).toBe(200);
    expect((await draftRes.json()).review.status).toBe("DRAFT");

    const completeRes = await reviewPut(
      new Request(`http://localhost/api/applications/${eastside.id}/reviews`, {
        method: "PUT",
        headers: { cookie: priyaCookie, "content-type": "application/json" },
        body: JSON.stringify({
          impactScore: 5,
          feasibilityScore: 4,
          budgetJustificationScore: 4,
          comments: "Finalized evaluation for Eastside.",
          action: "COMPLETE",
        }),
      }),
      { params: Promise.resolve({ id: String(eastside.id) }) },
    );
    expect(completeRes.status).toBe(200);
    expect((await completeRes.json()).review.status).toBe("COMPLETED");

    // Modifying a completed review is rejected
    const lockedRes = await reviewPut(
      new Request(`http://localhost/api/applications/${eastside.id}/reviews`, {
        method: "PUT",
        headers: { cookie: priyaCookie, "content-type": "application/json" },
        body: JSON.stringify({
          impactScore: 1,
          feasibilityScore: 1,
          budgetJustificationScore: 1,
          comments: "Trying to change completed review",
          action: "COMPLETE",
        }),
      }),
      { params: Promise.resolve({ id: String(eastside.id) }) },
    );
    expect(lockedRes.status).toBe(409);

    // Priya completes her overdue review on Northside -> Northside now has 3 completed reviews and can move to DECIDED
    const northsideReview = await reviewPut(
      new Request(`http://localhost/api/applications/${northside.id}/reviews`, {
        method: "PUT",
        headers: { cookie: priyaCookie, "content-type": "application/json" },
        body: JSON.stringify({
          impactScore: 5,
          feasibilityScore: 4,
          budgetJustificationScore: 5,
          comments: "Third completed review for Northside.",
          action: "COMPLETE",
        }),
      }),
      { params: Promise.resolve({ id: String(northside.id) }) },
    );
    expect(northsideReview.status).toBe(200);

    const decideRes = await statusPost(
      new Request(`http://localhost/api/applications/${northside.id}/status`, {
        method: "POST",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({
          status: "DECIDED",
          decisionOutcome: "FUNDED",
          decisionNotes: "Approved after 3 completed reviews.",
        }),
      }),
      { params: Promise.resolve({ id: String(northside.id) }) },
    );
    expect(decideRes.status).toBe(200);
    expect((await decideRes.json()).application.status).toBe("DECIDED");

    // Samuel declares conflict of interest on Oakridge -> withdraws assignment and blocks re-assignment
    const [oakridge] = await db
      .select()
      .from(applications)
      .where(eq(applications.organizationName, "Oakridge Behavioral Health"));
    const coiRes = await conflictPost(
      new Request(`http://localhost/api/applications/${oakridge.id}/conflicts`, {
        method: "POST",
        headers: { cookie: samuelCookie, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Spouse serves on clinical advisory council." }),
      }),
      { params: Promise.resolve({ id: String(oakridge.id) }) },
    );
    expect(coiRes.status).toBe(201);

    const [samuel] = await db.select().from(users).where(eq(users.email, "samuel@foundation.org"));
    const blockedReassign = await assignPost(
      new Request(`http://localhost/api/applications/${oakridge.id}/assignments`, {
        method: "POST",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({ reviewerId: samuel.id, dueDate: "2026-12-15" }),
      }),
      { params: Promise.resolve({ id: String(oakridge.id) }) },
    );
    expect(blockedReassign.status).toBe(409);

    // Assign Elena to Oakridge, update due date, then remove before completion; also test comment endpoint
    const assignElena = await assignPost(
      new Request(`http://localhost/api/applications/${oakridge.id}/assignments`, {
        method: "POST",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({ reviewerId: elena.id, dueDate: "2026-12-15" }),
      }),
      { params: Promise.resolve({ id: String(oakridge.id) }) },
    );
    expect(assignElena.status).toBe(201);
    const { assignmentId } = await assignElena.json();

    const updateDue = await assignmentPatch(
      new Request(`http://localhost/api/assignments/${assignmentId}`, {
        method: "PATCH",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({ dueDate: "2026-12-20" }),
      }),
      { params: Promise.resolve({ id: String(assignmentId) }) },
    );
    expect(updateDue.status).toBe(200);

    const removeAssign = await assignmentDelete(
      new Request(`http://localhost/api/assignments/${assignmentId}`, {
        method: "DELETE",
        headers: { cookie: officerCookie },
      }),
      { params: Promise.resolve({ id: String(assignmentId) }) },
    );
    expect(removeAssign.status).toBe(200);

    const commentRes = await commentPost(
      new Request(`http://localhost/api/applications/${oakridge.id}/comments`, {
        method: "POST",
        headers: { cookie: officerCookie, "content-type": "application/json" },
        body: JSON.stringify({ comment: "Reassigning once board review clears." }),
      }),
      { params: Promise.resolve({ id: String(oakridge.id) }) },
    );
    expect(commentRes.status).toBe(201);
  });
});
