import bcrypt from "bcryptjs";
import { count, sql } from "drizzle-orm";
import { ensureSchema } from "./index";
import {
  users,
  fundingRounds,
  applications,
  assignments,
  reviews,
  conflictsOfInterest,
  timelineEvents,
} from "./schema";

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function dateStringDaysAgo(days: number): string {
  return daysAgo(days).toISOString().slice(0, 10);
}

function currentMonthDateString(dayOffset = 0): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.max(1, Math.min(28, now.getUTCDate() - dayOffset))));
  return d.toISOString().slice(0, 10);
}

declare global {
  var __grantReviewSeedPromise: Promise<void> | undefined;
}

export async function ensureSeeded(): Promise<void> {
  if (!globalThis.__grantReviewSeedPromise) {
    globalThis.__grantReviewSeedPromise = seedIfEmpty()
      .then(() => undefined)
      .catch((err) => {
        globalThis.__grantReviewSeedPromise = undefined;
        throw err;
      });
  }
  await globalThis.__grantReviewSeedPromise;
}

export async function seedIfEmpty(): Promise<boolean> {
  const db = await ensureSchema();
  const [{ total }] = await db.select({ total: count() }).from(users);
  if (total > 0) {
    return false;
  }

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(904219)`);
    const [{ existing }] = await tx.select({ existing: count() }).from(users);
    if (existing > 0) return;

    const officerHash = await bcrypt.hash("GrantOfficer2026!", 10);
    const reviewerHash = await bcrypt.hash("GrantReviewer2026!", 10);

    const insertedUsers = await tx
      .insert(users)
      .values([
        {
          name: "Maya Lin",
          email: "officer@foundation.org",
          passwordHash: officerHash,
          role: "PROGRAM_OFFICER",
        },
        {
          name: "Daniel Okafor",
          email: "daniel@foundation.org",
          passwordHash: officerHash,
          role: "PROGRAM_OFFICER",
        },
        {
          name: "Dr. Priya Nair",
          email: "reviewer@foundation.org",
          passwordHash: reviewerHash,
          role: "REVIEWER",
        },
        {
          name: "Samuel Vance",
          email: "samuel@foundation.org",
          passwordHash: reviewerHash,
          role: "REVIEWER",
        },
        {
          name: "Elena Rostova",
          email: "elena@foundation.org",
          passwordHash: reviewerHash,
          role: "REVIEWER",
        },
        {
          name: "Marcus Chen",
          email: "marcus@foundation.org",
          passwordHash: reviewerHash,
          role: "REVIEWER",
        },
      ])
      .returning();

    const [maya, daniel, priya, samuel, elena, marcus] = insertedUsers;

    const insertedRounds = await tx
      .insert(fundingRounds)
      .values([
        {
          name: "2026 Q4 Community Health",
          description: "Neighborhood clinics, mobile screening, and mental health access.",
        },
        {
          name: "2026 Q4 Youth Education",
          description: "After-school STEM labs, literacy tutoring, and arts fellowships.",
        },
        {
          name: "2026 Q3 Climate Resilience",
          description: "Urban tree canopy, flood preparedness, and clean-energy hubs.",
        },
      ])
      .returning();

    const [healthRound, eduRound, climateRound] = insertedRounds;

    const insertedApps = await tx
      .insert(applications)
      .values([
        {
          organizationName: "Riverbend Mobile Clinic",
          contactEmail: "grants@riverbendclinic.org",
          fundingRoundId: healthRound.id,
          amountRequested: "48500.50",
          submissionDate: currentMonthDateString(2),
          ownerId: maya.id,
          status: "UNDER_REVIEW",
        },
        {
          organizationName: "Harborfront Literacy Alliance",
          contactEmail: "director@harborliteracy.org",
          fundingRoundId: eduRound.id,
          amountRequested: "32750.00",
          submissionDate: currentMonthDateString(4),
          ownerId: daniel.id,
          status: "ASSIGNED",
        },
        {
          organizationName: "Northside Maternal Care Network",
          contactEmail: "finance@northsidematernal.org",
          fundingRoundId: healthRound.id,
          amountRequested: "64200.75",
          submissionDate: currentMonthDateString(1),
          ownerId: maya.id,
          status: "UNDER_REVIEW",
        },
        {
          organizationName: "Cedar Creek STEM Workshop",
          contactEmail: "hello@cedarcreekstem.org",
          fundingRoundId: eduRound.id,
          amountRequested: "21400.25",
          submissionDate: currentMonthDateString(3),
          ownerId: daniel.id,
          status: "SUBMITTED",
        },
        {
          organizationName: "Eastside Community Pharmacy",
          contactEmail: "outreach@eastsidepharm.org",
          fundingRoundId: healthRound.id,
          amountRequested: "55000.00",
          submissionDate: dateStringDaysAgo(18),
          ownerId: maya.id,
          status: "ASSIGNED",
        },
        {
          organizationName: "Bridgewater Youth Robotics",
          contactEmail: "team@bridgewaterrobotics.org",
          fundingRoundId: eduRound.id,
          amountRequested: "19800.50",
          submissionDate: dateStringDaysAgo(22),
          ownerId: daniel.id,
          status: "SUBMITTED",
        },
        {
          organizationName: "Metro Watershed Stewards",
          contactEmail: "grants@metrowatershed.org",
          fundingRoundId: climateRound.id,
          amountRequested: "85000.00",
          submissionDate: dateStringDaysAgo(48),
          ownerId: maya.id,
          status: "DECIDED",
          decisionOutcome: "FUNDED",
          decisionNotes: "Unanimous strong scores on community resilience impact.",
          decidedAt: daysAgo(5),
        },
        {
          organizationName: "Sunbelt Cooling Centers",
          contactEmail: "ops@sunbeltcooling.org",
          fundingRoundId: climateRound.id,
          amountRequested: "72300.00",
          submissionDate: dateStringDaysAgo(52),
          ownerId: daniel.id,
          status: "DECIDED",
          decisionOutcome: "FUNDED",
          decisionNotes: "Approved with full capital equipment budget.",
          decidedAt: daysAgo(12),
        },
        {
          organizationName: "Prairie Solar Microgrid Co-op",
          contactEmail: "board@prairiesolar.org",
          fundingRoundId: climateRound.id,
          amountRequested: "110000.00",
          submissionDate: dateStringDaysAgo(58),
          ownerId: maya.id,
          status: "DECIDED",
          decisionOutcome: "DECLINED",
          decisionNotes: "Permitting timeline exceeded 12-month grant window.",
          decidedAt: daysAgo(20),
        },
        {
          organizationName: "Greenline Urban Canopy",
          contactEmail: "info@greenlinecanopy.org",
          fundingRoundId: climateRound.id,
          amountRequested: "41250.00",
          submissionDate: dateStringDaysAgo(63),
          ownerId: daniel.id,
          status: "DECIDED",
          decisionOutcome: "FUNDED",
          decisionNotes: "Strong municipal co-funding commitment.",
          decidedAt: daysAgo(27),
        },
        {
          organizationName: "Bayview Flood Sensor Initiative",
          contactEmail: "grants@bayviewsensors.org",
          fundingRoundId: climateRound.id,
          amountRequested: "39500.00",
          submissionDate: dateStringDaysAgo(70),
          ownerId: maya.id,
          status: "DECIDED",
          decisionOutcome: "FUNDED",
          decisionNotes: "Pilot validated in two vulnerable wards.",
          decidedAt: daysAgo(38),
        },
        {
          organizationName: "Valley Composting Collective",
          contactEmail: "team@valleycompost.org",
          fundingRoundId: climateRound.id,
          amountRequested: "28900.00",
          submissionDate: dateStringDaysAgo(75),
          ownerId: daniel.id,
          status: "DECIDED",
          decisionOutcome: "DECLINED",
          decisionNotes: "Invited to reapply next cycle with clearer unit economics.",
          decidedAt: daysAgo(45),
        },
        {
          organizationName: "Legacy Civic Theater (Archived)",
          contactEmail: "archive@legacytheater.org",
          fundingRoundId: eduRound.id,
          amountRequested: "15000.00",
          submissionDate: dateStringDaysAgo(90),
          ownerId: maya.id,
          status: "DECIDED",
          decisionOutcome: "FUNDED",
          decisionNotes: "Completed grant cycle; archived for record keeping.",
          decidedAt: daysAgo(50),
          archivedAt: daysAgo(10),
        },
      ])
      .returning();

    const [
      riverbend,
      harborfront,
      northside,
      cedarCreek,
      eastside,
      bridgewater,
      metroWatershed,
      sunbelt,
      prairieSolar,
      greenline,
      bayview,
      valleyCompost,
      legacyArchived,
    ] = insertedApps;

    // Active assignments:
    // Marcus Chen: 5 active (at limit!) -> riverbend (completed=no? let's check), harborfront, northside, eastside, and let's check!
    // Wait: remember an assignment counts as active UNTIL its review is completed!
    // Let's make sure Marcus Chen has 5 INCOMPLETE active assignments across apps so he is at 5/5!
    // Wait: let's map each reviewer carefully:
    // Priya (reviewer@foundation.org):
    //   - riverbend (COMPLETED) -> does NOT count as active!
    //   - harborfront (incomplete, due in 5 days) -> active #1
    //   - northside (incomplete, OVERDUE by 3 days!) -> active #2 (OVERDUE ALERT!)
    //   - eastside (DRAFT review saved, due in 4 days) -> active #3
    //   Total active for Priya = 3 / 5 (room for 2 more, and she has an overdue alert + a draft + a completed review!)
    //
    // Marcus Chen:
    //   Let's give Marcus 5 INCOMPLETE assignments (wait: we have riverbend, harborfront, northside, eastside, plus let's add 1 more active app or assign him to 5 apps).
    //   Apps not decided & not archived: riverbend, harborfront, northside, cedarCreek(SUBMITTED), eastside, bridgewater(SUBMITTED).
    //   Wait: if we want cedarCreek and bridgewater to stay SUBMITTED (0 assignments), let's add one more ASSIGNED app "Oakridge Behavioral Health" so Marcus can have 5 incomplete assignments without touching SUBMITTED apps!
    const [oakridge] = await tx
      .insert(applications)
      .values([
        {
          organizationName: "Oakridge Behavioral Health",
          contactEmail: "grants@oakridgebh.org",
          fundingRoundId: healthRound.id,
          amountRequested: "51800.00",
          submissionDate: currentMonthDateString(5),
          ownerId: maya.id,
          status: "ASSIGNED",
        },
      ])
      .returning();

    // Let's insert assignments cleanly:
    await tx.insert(assignments).values([
      // Riverbend Mobile Clinic (UNDER_REVIEW, 3 COMPLETED reviews -> READY FOR DECISION!)
      { applicationId: riverbend.id, reviewerId: priya.id, assignedById: maya.id, dueDate: daysAgo(1) },
      { applicationId: riverbend.id, reviewerId: samuel.id, assignedById: maya.id, dueDate: daysAgo(1) },
      { applicationId: riverbend.id, reviewerId: elena.id, assignedById: maya.id, dueDate: daysAgo(1) },
      { applicationId: riverbend.id, reviewerId: marcus.id, assignedById: maya.id, dueDate: daysFromNow(3) }, // Marcus active #1 (incomplete)

      // Northside Maternal Care (UNDER_REVIEW, 2 completed + 2 incomplete including 1 overdue)
      { applicationId: northside.id, reviewerId: samuel.id, assignedById: maya.id, dueDate: daysAgo(2) },
      { applicationId: northside.id, reviewerId: elena.id, assignedById: maya.id, dueDate: daysAgo(2) },
      { applicationId: northside.id, reviewerId: priya.id, assignedById: maya.id, dueDate: daysAgo(3) }, // Priya active #1 (OVERDUE!)
      { applicationId: northside.id, reviewerId: marcus.id, assignedById: maya.id, dueDate: daysFromNow(4) }, // Marcus active #2

      // Harborfront Literacy (ASSIGNED, Samuel has COI so NOT assigned; Priya, Elena, Marcus assigned)
      { applicationId: harborfront.id, reviewerId: priya.id, assignedById: daniel.id, dueDate: daysFromNow(5) }, // Priya active #2
      { applicationId: harborfront.id, reviewerId: elena.id, assignedById: daniel.id, dueDate: daysAgo(4) }, // Elena OVERDUE!
      { applicationId: harborfront.id, reviewerId: marcus.id, assignedById: daniel.id, dueDate: daysFromNow(5) }, // Marcus active #3

      // Eastside Community Pharmacy (ASSIGNED)
      { applicationId: eastside.id, reviewerId: priya.id, assignedById: maya.id, dueDate: daysFromNow(4) }, // Priya active #3 (DRAFT)
      { applicationId: eastside.id, reviewerId: marcus.id, assignedById: maya.id, dueDate: daysFromNow(6) }, // Marcus active #4

      // Oakridge Behavioral Health (ASSIGNED)
      { applicationId: oakridge.id, reviewerId: marcus.id, assignedById: maya.id, dueDate: daysFromNow(7) }, // Marcus active #5 (AT LIMIT!)
      { applicationId: oakridge.id, reviewerId: samuel.id, assignedById: maya.id, dueDate: daysFromNow(7) }, // Samuel active #1

      // Decided apps had 3 completed reviews each (Metro Watershed & Sunbelt)
      { applicationId: metroWatershed.id, reviewerId: priya.id, assignedById: maya.id, dueDate: daysAgo(15) },
      { applicationId: metroWatershed.id, reviewerId: samuel.id, assignedById: maya.id, dueDate: daysAgo(15) },
      { applicationId: metroWatershed.id, reviewerId: elena.id, assignedById: maya.id, dueDate: daysAgo(15) },

      { applicationId: sunbelt.id, reviewerId: priya.id, assignedById: daniel.id, dueDate: daysAgo(20) },
      { applicationId: sunbelt.id, reviewerId: samuel.id, assignedById: daniel.id, dueDate: daysAgo(20) },
      { applicationId: sunbelt.id, reviewerId: elena.id, assignedById: daniel.id, dueDate: daysAgo(20) },

      // Archived app has a completed review (to demonstrate review history preserved when archived)
      { applicationId: legacyArchived.id, reviewerId: priya.id, assignedById: maya.id, dueDate: daysAgo(60) },
    ]);

    await tx.insert(reviews).values([
      // Riverbend: 3 completed reviews (Ready for Decision!)
      {
        applicationId: riverbend.id,
        reviewerId: priya.id,
        impactScore: 5,
        feasibilityScore: 4,
        budgetJustificationScore: 5,
        comments: "Clear clinical outreach plan targeting uninsured rural households with realistic unit costs.",
        status: "COMPLETED",
        completedAt: daysAgo(2),
      },
      {
        applicationId: riverbend.id,
        reviewerId: samuel.id,
        impactScore: 4,
        feasibilityScore: 4,
        budgetJustificationScore: 4,
        comments: "Strong local partnerships; vehicle maintenance line item is well documented.",
        status: "COMPLETED",
        completedAt: daysAgo(2),
      },
      {
        applicationId: riverbend.id,
        reviewerId: elena.id,
        impactScore: 5,
        feasibilityScore: 5,
        budgetJustificationScore: 4,
        comments: "Experienced nursing leadership and measurable quarterly screening targets.",
        status: "COMPLETED",
        completedAt: daysAgo(1),
      },

      // Northside: 2 completed reviews (needs 1 more before Decided)
      {
        applicationId: northside.id,
        reviewerId: samuel.id,
        impactScore: 5,
        feasibilityScore: 4,
        budgetJustificationScore: 4,
        comments: "High community need; staffing plan aligns well with maternal health outcomes.",
        status: "COMPLETED",
        completedAt: daysAgo(3),
      },
      {
        applicationId: northside.id,
        reviewerId: elena.id,
        impactScore: 4,
        feasibilityScore: 3,
        budgetJustificationScore: 4,
        comments: "Impact is compelling, though referral tracking workflow could be more detailed.",
        status: "COMPLETED",
        completedAt: daysAgo(2),
      },

      // Eastside: Priya saved a DRAFT review
      {
        applicationId: eastside.id,
        reviewerId: priya.id,
        impactScore: 4,
        feasibilityScore: 4,
        budgetJustificationScore: 3,
        comments: "Initial draft: reviewing cold-chain equipment quotes before finalizing.",
        status: "DRAFT",
      },

      // Decided apps completed reviews
      {
        applicationId: metroWatershed.id,
        reviewerId: priya.id,
        impactScore: 5,
        feasibilityScore: 5,
        budgetJustificationScore: 5,
        comments: "Benchmark watershed restoration proposal.",
        status: "COMPLETED",
        completedAt: daysAgo(10),
      },
      {
        applicationId: metroWatershed.id,
        reviewerId: samuel.id,
        impactScore: 5,
        feasibilityScore: 4,
        budgetJustificationScore: 5,
        comments: "Well-matched municipal engineering resources.",
        status: "COMPLETED",
        completedAt: daysAgo(9),
      },
      {
        applicationId: metroWatershed.id,
        reviewerId: elena.id,
        impactScore: 4,
        feasibilityScore: 5,
        budgetJustificationScore: 4,
        comments: "Strong volunteer retention and maintenance budget.",
        status: "COMPLETED",
        completedAt: daysAgo(8),
      },
      {
        applicationId: sunbelt.id,
        reviewerId: priya.id,
        impactScore: 5,
        feasibilityScore: 4,
        budgetJustificationScore: 4,
        comments: "Addresses acute heat-wave vulnerability.",
        status: "COMPLETED",
        completedAt: daysAgo(16),
      },
      {
        applicationId: sunbelt.id,
        reviewerId: samuel.id,
        impactScore: 4,
        feasibilityScore: 4,
        budgetJustificationScore: 4,
        comments: "HVAC retrofit quotes verified.",
        status: "COMPLETED",
        completedAt: daysAgo(15),
      },
      {
        applicationId: sunbelt.id,
        reviewerId: elena.id,
        impactScore: 5,
        feasibilityScore: 4,
        budgetJustificationScore: 5,
        comments: "Clear equity focus and 24-hour emergency staffing plan.",
        status: "COMPLETED",
        completedAt: daysAgo(14),
      },
      {
        applicationId: legacyArchived.id,
        reviewerId: priya.id,
        impactScore: 4,
        feasibilityScore: 5,
        budgetJustificationScore: 4,
        comments: "Historical review retained after archival.",
        status: "COMPLETED",
        completedAt: daysAgo(55),
      },
    ]);

    // Conflict of interest: Samuel Vance on Harborfront Literacy Alliance
    await tx.insert(conflictsOfInterest).values([
      {
        applicationId: harborfront.id,
        reviewerId: samuel.id,
        reason: "Serves as board treasurer for Harborfront Literacy Alliance since 2024.",
      },
    ]);

    // Immutable timeline history
    await tx.insert(timelineEvents).values([
      {
        applicationId: riverbend.id,
        actorId: maya.id,
        eventType: "APPLICATION_CREATED",
        newStatus: "SUBMITTED",
        comment: "Application logged for 2026 Q4 Community Health.",
        createdAt: daysAgo(6),
      },
      {
        applicationId: riverbend.id,
        actorId: maya.id,
        eventType: "REVIEWER_ASSIGNED",
        targetUserId: priya.id,
        createdAt: daysAgo(5),
      },
      {
        applicationId: riverbend.id,
        actorId: maya.id,
        eventType: "STATUS_CHANGED",
        oldStatus: "SUBMITTED",
        newStatus: "ASSIGNED",
        createdAt: daysAgo(5),
      },
      {
        applicationId: riverbend.id,
        actorId: maya.id,
        eventType: "STATUS_CHANGED",
        oldStatus: "ASSIGNED",
        newStatus: "UNDER_REVIEW",
        createdAt: daysAgo(4),
      },
      {
        applicationId: riverbend.id,
        actorId: priya.id,
        eventType: "REVIEW_COMPLETED",
        comment: "Completed evaluation (avg 4.67 / 5).",
        createdAt: daysAgo(2),
      },
      {
        applicationId: riverbend.id,
        actorId: maya.id,
        eventType: "COMMENT_ADDED",
        comment: "Three independent reviews are in; queued for Thursday funding committee.",
        createdAt: daysAgo(1),
      },
      {
        applicationId: harborfront.id,
        actorId: daniel.id,
        eventType: "APPLICATION_CREATED",
        newStatus: "SUBMITTED",
        createdAt: daysAgo(6),
      },
      {
        applicationId: harborfront.id,
        actorId: samuel.id,
        eventType: "CONFLICT_DECLARED",
        comment: "Serves as board treasurer for Harborfront Literacy Alliance since 2024.",
        createdAt: daysAgo(5),
      },
      {
        applicationId: harborfront.id,
        actorId: daniel.id,
        eventType: "STATUS_CHANGED",
        oldStatus: "SUBMITTED",
        newStatus: "ASSIGNED",
        createdAt: daysAgo(5),
      },
      {
        applicationId: cedarCreek.id,
        actorId: daniel.id,
        eventType: "APPLICATION_CREATED",
        newStatus: "SUBMITTED",
        createdAt: daysAgo(3),
      },
      {
        applicationId: bridgewater.id,
        actorId: daniel.id,
        eventType: "APPLICATION_CREATED",
        newStatus: "SUBMITTED",
        createdAt: daysAgo(22),
      },
      {
        applicationId: legacyArchived.id,
        actorId: maya.id,
        eventType: "APPLICATION_ARCHIVED",
        comment: "Archived completed grant cycle record.",
        createdAt: daysAgo(10),
      },
    ]);
  });

  return true;
}
