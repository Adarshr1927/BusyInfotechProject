import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { connectDb } from "./db.js";
import { User } from "./models/User.js";
import { FundingRound } from "./models/FundingRound.js";
import { Application } from "./models/Application.js";
import { Assignment } from "./models/Assignment.js";
import { Review } from "./models/Review.js";
import { ConflictOfInterest } from "./models/ConflictOfInterest.js";
import { TimelineEvent } from "./models/TimelineEvent.js";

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
  const d = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      Math.max(1, Math.min(28, now.getUTCDate() - dayOffset)),
    ),
  );
  return d.toISOString().slice(0, 10);
}

function dec(value: string): mongoose.Types.Decimal128 {
  return mongoose.Types.Decimal128.fromString(value);
}

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedIfEmpty()
      .then(() => undefined)
      .catch((err) => {
        seedPromise = null;
        throw err;
      });
  }
  await seedPromise;
}

export function resetSeedCache() {
  seedPromise = null;
}

export async function seedIfEmpty(): Promise<boolean> {
  await connectDb();
  const existingUsers = await User.countDocuments();
  if (existingUsers > 0) {
    return false;
  }

  const officerHash = await bcrypt.hash("GrantOfficer2026!", 10);
  const reviewerHash = await bcrypt.hash("GrantReviewer2026!", 10);

  const [maya, daniel, priya, samuel, elena, marcus] = await User.insertMany([
    {
      name: "Maya Lin",
      email: "officer@foundation.org",
      passwordHash: officerHash,
      role: "PROGRAM_OFFICER",
      activeAssignmentCount: 0,
    },
    {
      name: "Daniel Okafor",
      email: "daniel@foundation.org",
      passwordHash: officerHash,
      role: "PROGRAM_OFFICER",
      activeAssignmentCount: 0,
    },
    {
      name: "Dr. Priya Nair",
      email: "reviewer@foundation.org",
      passwordHash: reviewerHash,
      role: "REVIEWER",
      activeAssignmentCount: 3,
    },
    {
      name: "Samuel Vance",
      email: "samuel@foundation.org",
      passwordHash: reviewerHash,
      role: "REVIEWER",
      activeAssignmentCount: 1,
    },
    {
      name: "Elena Rostova",
      email: "elena@foundation.org",
      passwordHash: reviewerHash,
      role: "REVIEWER",
      activeAssignmentCount: 1,
    },
    {
      name: "Marcus Chen",
      email: "marcus@foundation.org",
      passwordHash: reviewerHash,
      role: "REVIEWER",
      activeAssignmentCount: 5,
    },
  ]);

  const [healthRound, eduRound, climateRound] = await FundingRound.insertMany([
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
  ]);

  const [
    riverbend,
    harborfront,
    northside,
    cedarCreek,
    eastside,
    bridgewater,
    oakridge,
    metroWatershed,
    sunbelt,
    prairieSolar,
    greenline,
    bayview,
    valleyCompost,
    legacyArchived,
  ] = await Application.insertMany([
    {
      organizationName: "Riverbend Mobile Clinic",
      contactEmail: "grants@riverbendclinic.org",
      fundingRoundId: healthRound._id,
      amountRequested: dec("48500.50"),
      submissionDate: currentMonthDateString(2),
      ownerId: maya._id,
      status: "UNDER_REVIEW",
    },
    {
      organizationName: "Harborfront Literacy Alliance",
      contactEmail: "director@harborliteracy.org",
      fundingRoundId: eduRound._id,
      amountRequested: dec("32750.00"),
      submissionDate: currentMonthDateString(4),
      ownerId: daniel._id,
      status: "ASSIGNED",
    },
    {
      organizationName: "Northside Maternal Care Network",
      contactEmail: "finance@northsidematernal.org",
      fundingRoundId: healthRound._id,
      amountRequested: dec("64200.75"),
      submissionDate: currentMonthDateString(1),
      ownerId: maya._id,
      status: "UNDER_REVIEW",
    },
    {
      organizationName: "Cedar Creek STEM Workshop",
      contactEmail: "hello@cedarcreekstem.org",
      fundingRoundId: eduRound._id,
      amountRequested: dec("21400.25"),
      submissionDate: currentMonthDateString(3),
      ownerId: daniel._id,
      status: "SUBMITTED",
    },
    {
      organizationName: "Eastside Community Pharmacy",
      contactEmail: "outreach@eastsidepharm.org",
      fundingRoundId: healthRound._id,
      amountRequested: dec("55000.00"),
      submissionDate: dateStringDaysAgo(18),
      ownerId: maya._id,
      status: "ASSIGNED",
    },
    {
      organizationName: "Bridgewater Youth Robotics",
      contactEmail: "team@bridgewaterrobotics.org",
      fundingRoundId: eduRound._id,
      amountRequested: dec("19800.50"),
      submissionDate: dateStringDaysAgo(22),
      ownerId: daniel._id,
      status: "SUBMITTED",
    },
    {
      organizationName: "Oakridge Behavioral Health",
      contactEmail: "grants@oakridgebh.org",
      fundingRoundId: healthRound._id,
      amountRequested: dec("51800.00"),
      submissionDate: currentMonthDateString(5),
      ownerId: maya._id,
      status: "ASSIGNED",
    },
    {
      organizationName: "Metro Watershed Stewards",
      contactEmail: "grants@metrowatershed.org",
      fundingRoundId: climateRound._id,
      amountRequested: dec("85000.00"),
      submissionDate: dateStringDaysAgo(48),
      ownerId: maya._id,
      status: "DECIDED",
      decisionOutcome: "FUNDED",
      decisionNotes: "Unanimous strong scores on community resilience impact.",
      decidedAt: daysAgo(5),
    },
    {
      organizationName: "Sunbelt Cooling Centers",
      contactEmail: "ops@sunbeltcooling.org",
      fundingRoundId: climateRound._id,
      amountRequested: dec("72300.00"),
      submissionDate: dateStringDaysAgo(52),
      ownerId: daniel._id,
      status: "DECIDED",
      decisionOutcome: "FUNDED",
      decisionNotes: "Approved with full capital equipment budget.",
      decidedAt: daysAgo(12),
    },
    {
      organizationName: "Prairie Solar Microgrid Co-op",
      contactEmail: "board@prairiesolar.org",
      fundingRoundId: climateRound._id,
      amountRequested: dec("110000.00"),
      submissionDate: dateStringDaysAgo(58),
      ownerId: maya._id,
      status: "DECIDED",
      decisionOutcome: "DECLINED",
      decisionNotes: "Permitting timeline exceeded 12-month grant window.",
      decidedAt: daysAgo(20),
    },
    {
      organizationName: "Greenline Urban Canopy",
      contactEmail: "info@greenlinecanopy.org",
      fundingRoundId: climateRound._id,
      amountRequested: dec("41250.00"),
      submissionDate: dateStringDaysAgo(63),
      ownerId: daniel._id,
      status: "DECIDED",
      decisionOutcome: "FUNDED",
      decisionNotes: "Strong municipal co-funding commitment.",
      decidedAt: daysAgo(27),
    },
    {
      organizationName: "Bayview Flood Sensor Initiative",
      contactEmail: "grants@bayviewsensors.org",
      fundingRoundId: climateRound._id,
      amountRequested: dec("39500.00"),
      submissionDate: dateStringDaysAgo(70),
      ownerId: maya._id,
      status: "DECIDED",
      decisionOutcome: "FUNDED",
      decisionNotes: "Pilot validated in two vulnerable wards.",
      decidedAt: daysAgo(38),
    },
    {
      organizationName: "Valley Composting Collective",
      contactEmail: "team@valleycompost.org",
      fundingRoundId: climateRound._id,
      amountRequested: dec("28900.00"),
      submissionDate: dateStringDaysAgo(75),
      ownerId: daniel._id,
      status: "DECIDED",
      decisionOutcome: "DECLINED",
      decisionNotes: "Invited to reapply next cycle with clearer unit economics.",
      decidedAt: daysAgo(45),
    },
    {
      organizationName: "Legacy Civic Theater (Archived)",
      contactEmail: "archive@legacytheater.org",
      fundingRoundId: eduRound._id,
      amountRequested: dec("15000.00"),
      submissionDate: dateStringDaysAgo(90),
      ownerId: maya._id,
      status: "DECIDED",
      decisionOutcome: "FUNDED",
      decisionNotes: "Completed grant cycle; archived for record keeping.",
      decidedAt: daysAgo(50),
      archivedAt: daysAgo(10),
    },
  ]);

  await Assignment.insertMany([
    // Riverbend Mobile Clinic (UNDER_REVIEW, 3 completed + Marcus active #1)
    { applicationId: riverbend._id, reviewerId: priya._id, assignedById: maya._id, dueDate: daysAgo(1), reviewStatus: "COMPLETED" },
    { applicationId: riverbend._id, reviewerId: samuel._id, assignedById: maya._id, dueDate: daysAgo(1), reviewStatus: "COMPLETED" },
    { applicationId: riverbend._id, reviewerId: elena._id, assignedById: maya._id, dueDate: daysAgo(1), reviewStatus: "COMPLETED" },
    { applicationId: riverbend._id, reviewerId: marcus._id, assignedById: maya._id, dueDate: daysFromNow(3), reviewStatus: "PENDING" },

    // Northside Maternal Care (2 completed, Priya OVERDUE active #1, Marcus active #2)
    { applicationId: northside._id, reviewerId: samuel._id, assignedById: maya._id, dueDate: daysAgo(2), reviewStatus: "COMPLETED" },
    { applicationId: northside._id, reviewerId: elena._id, assignedById: maya._id, dueDate: daysAgo(2), reviewStatus: "COMPLETED" },
    { applicationId: northside._id, reviewerId: priya._id, assignedById: maya._id, dueDate: daysAgo(3), reviewStatus: "PENDING" },
    { applicationId: northside._id, reviewerId: marcus._id, assignedById: maya._id, dueDate: daysFromNow(4), reviewStatus: "PENDING" },

    // Harborfront Literacy (Priya active #2, Elena OVERDUE active #1, Marcus active #3)
    { applicationId: harborfront._id, reviewerId: priya._id, assignedById: daniel._id, dueDate: daysFromNow(5), reviewStatus: "PENDING" },
    { applicationId: harborfront._id, reviewerId: elena._id, assignedById: daniel._id, dueDate: daysAgo(4), reviewStatus: "PENDING" },
    { applicationId: harborfront._id, reviewerId: marcus._id, assignedById: daniel._id, dueDate: daysFromNow(5), reviewStatus: "PENDING" },

    // Eastside Community Pharmacy (Priya DRAFT active #3, Marcus active #4)
    { applicationId: eastside._id, reviewerId: priya._id, assignedById: maya._id, dueDate: daysFromNow(4), reviewStatus: "DRAFT" },
    { applicationId: eastside._id, reviewerId: marcus._id, assignedById: maya._id, dueDate: daysFromNow(6), reviewStatus: "PENDING" },

    // Oakridge Behavioral Health (Marcus active #5 AT LIMIT, Samuel active #1)
    { applicationId: oakridge._id, reviewerId: marcus._id, assignedById: maya._id, dueDate: daysFromNow(7), reviewStatus: "PENDING" },
    { applicationId: oakridge._id, reviewerId: samuel._id, assignedById: maya._id, dueDate: daysFromNow(7), reviewStatus: "PENDING" },

    // Decided apps
    { applicationId: metroWatershed._id, reviewerId: priya._id, assignedById: maya._id, dueDate: daysAgo(15), reviewStatus: "COMPLETED" },
    { applicationId: metroWatershed._id, reviewerId: samuel._id, assignedById: maya._id, dueDate: daysAgo(15), reviewStatus: "COMPLETED" },
    { applicationId: metroWatershed._id, reviewerId: elena._id, assignedById: maya._id, dueDate: daysAgo(15), reviewStatus: "COMPLETED" },

    { applicationId: sunbelt._id, reviewerId: priya._id, assignedById: daniel._id, dueDate: daysAgo(20), reviewStatus: "COMPLETED" },
    { applicationId: sunbelt._id, reviewerId: samuel._id, assignedById: daniel._id, dueDate: daysAgo(20), reviewStatus: "COMPLETED" },
    { applicationId: sunbelt._id, reviewerId: elena._id, assignedById: daniel._id, dueDate: daysAgo(20), reviewStatus: "COMPLETED" },

    // Archived app
    { applicationId: legacyArchived._id, reviewerId: priya._id, assignedById: maya._id, dueDate: daysAgo(60), reviewStatus: "COMPLETED" },
  ]);

  await Review.insertMany([
    {
      applicationId: riverbend._id,
      reviewerId: priya._id,
      impactScore: 5,
      feasibilityScore: 4,
      budgetJustificationScore: 5,
      comments: "Clear clinical outreach plan targeting uninsured rural households with realistic unit costs.",
      status: "COMPLETED",
      completedAt: daysAgo(2),
    },
    {
      applicationId: riverbend._id,
      reviewerId: samuel._id,
      impactScore: 4,
      feasibilityScore: 4,
      budgetJustificationScore: 4,
      comments: "Strong local partnerships; vehicle maintenance line item is well documented.",
      status: "COMPLETED",
      completedAt: daysAgo(2),
    },
    {
      applicationId: riverbend._id,
      reviewerId: elena._id,
      impactScore: 5,
      feasibilityScore: 5,
      budgetJustificationScore: 4,
      comments: "Experienced nursing leadership and measurable quarterly screening targets.",
      status: "COMPLETED",
      completedAt: daysAgo(1),
    },
    {
      applicationId: northside._id,
      reviewerId: samuel._id,
      impactScore: 5,
      feasibilityScore: 4,
      budgetJustificationScore: 4,
      comments: "High community need; staffing plan aligns well with maternal health outcomes.",
      status: "COMPLETED",
      completedAt: daysAgo(3),
    },
    {
      applicationId: northside._id,
      reviewerId: elena._id,
      impactScore: 4,
      feasibilityScore: 3,
      budgetJustificationScore: 4,
      comments: "Impact is compelling, though referral tracking workflow could be more detailed.",
      status: "COMPLETED",
      completedAt: daysAgo(2),
    },
    {
      applicationId: eastside._id,
      reviewerId: priya._id,
      impactScore: 4,
      feasibilityScore: 4,
      budgetJustificationScore: 3,
      comments: "Initial draft: reviewing cold-chain equipment quotes before finalizing.",
      status: "DRAFT",
    },
    {
      applicationId: metroWatershed._id,
      reviewerId: priya._id,
      impactScore: 5,
      feasibilityScore: 5,
      budgetJustificationScore: 5,
      comments: "Benchmark watershed restoration proposal.",
      status: "COMPLETED",
      completedAt: daysAgo(10),
    },
    {
      applicationId: metroWatershed._id,
      reviewerId: samuel._id,
      impactScore: 5,
      feasibilityScore: 4,
      budgetJustificationScore: 5,
      comments: "Well-matched municipal engineering resources.",
      status: "COMPLETED",
      completedAt: daysAgo(9),
    },
    {
      applicationId: metroWatershed._id,
      reviewerId: elena._id,
      impactScore: 4,
      feasibilityScore: 5,
      budgetJustificationScore: 4,
      comments: "Strong volunteer retention and maintenance budget.",
      status: "COMPLETED",
      completedAt: daysAgo(8),
    },
    {
      applicationId: sunbelt._id,
      reviewerId: priya._id,
      impactScore: 5,
      feasibilityScore: 4,
      budgetJustificationScore: 4,
      comments: "Addresses acute heat-wave vulnerability.",
      status: "COMPLETED",
      completedAt: daysAgo(16),
    },
    {
      applicationId: sunbelt._id,
      reviewerId: samuel._id,
      impactScore: 4,
      feasibilityScore: 4,
      budgetJustificationScore: 4,
      comments: "HVAC retrofit quotes verified.",
      status: "COMPLETED",
      completedAt: daysAgo(15),
    },
    {
      applicationId: sunbelt._id,
      reviewerId: elena._id,
      impactScore: 5,
      feasibilityScore: 4,
      budgetJustificationScore: 5,
      comments: "Clear equity focus and 24-hour emergency staffing plan.",
      status: "COMPLETED",
      completedAt: daysAgo(14),
    },
    {
      applicationId: legacyArchived._id,
      reviewerId: priya._id,
      impactScore: 4,
      feasibilityScore: 5,
      budgetJustificationScore: 4,
      comments: "Historical review retained after archival.",
      status: "COMPLETED",
      completedAt: daysAgo(55),
    },
  ]);

  await ConflictOfInterest.create({
    applicationId: harborfront._id,
    reviewerId: samuel._id,
    reason: "Serves as board treasurer for Harborfront Literacy Alliance since 2024.",
  });

  await TimelineEvent.insertMany([
    {
      applicationId: riverbend._id,
      actorId: maya._id,
      eventType: "APPLICATION_CREATED",
      newStatus: "SUBMITTED",
      comment: "Application logged for 2026 Q4 Community Health.",
      createdAt: daysAgo(6),
    },
    {
      applicationId: riverbend._id,
      actorId: maya._id,
      eventType: "REVIEWER_ASSIGNED",
      targetUserId: priya._id,
      createdAt: daysAgo(5),
    },
    {
      applicationId: riverbend._id,
      actorId: maya._id,
      eventType: "STATUS_CHANGED",
      oldStatus: "SUBMITTED",
      newStatus: "ASSIGNED",
      createdAt: daysAgo(5),
    },
    {
      applicationId: riverbend._id,
      actorId: maya._id,
      eventType: "STATUS_CHANGED",
      oldStatus: "ASSIGNED",
      newStatus: "UNDER_REVIEW",
      createdAt: daysAgo(4),
    },
    {
      applicationId: riverbend._id,
      actorId: priya._id,
      eventType: "REVIEW_COMPLETED",
      comment: "Completed evaluation (avg 4.67 / 5).",
      createdAt: daysAgo(2),
    },
    {
      applicationId: riverbend._id,
      actorId: maya._id,
      eventType: "COMMENT_ADDED",
      comment: "Three independent reviews are in; queued for Thursday funding committee.",
      createdAt: daysAgo(1),
    },
    {
      applicationId: harborfront._id,
      actorId: daniel._id,
      eventType: "APPLICATION_CREATED",
      newStatus: "SUBMITTED",
      createdAt: daysAgo(6),
    },
    {
      applicationId: harborfront._id,
      actorId: samuel._id,
      eventType: "CONFLICT_DECLARED",
      comment: "Serves as board treasurer for Harborfront Literacy Alliance since 2024.",
      createdAt: daysAgo(5),
    },
    {
      applicationId: harborfront._id,
      actorId: daniel._id,
      eventType: "STATUS_CHANGED",
      oldStatus: "SUBMITTED",
      newStatus: "ASSIGNED",
      createdAt: daysAgo(5),
    },
    {
      applicationId: cedarCreek._id,
      actorId: daniel._id,
      eventType: "APPLICATION_CREATED",
      newStatus: "SUBMITTED",
      createdAt: daysAgo(3),
    },
    {
      applicationId: bridgewater._id,
      actorId: daniel._id,
      eventType: "APPLICATION_CREATED",
      newStatus: "SUBMITTED",
      createdAt: daysAgo(22),
    },
    {
      applicationId: legacyArchived._id,
      actorId: maya._id,
      eventType: "APPLICATION_ARCHIVED",
      comment: "Archived completed grant cycle record.",
      createdAt: daysAgo(10),
    },
  ]);

  return true;
}
