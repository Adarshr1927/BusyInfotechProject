export const USER_ROLES = ["PROGRAM_OFFICER", "REVIEWER"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const APPLICATION_STATUSES = [
  "SUBMITTED",
  "ASSIGNED",
  "UNDER_REVIEW",
  "DECIDED",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const DECISION_OUTCOMES = ["FUNDED", "DECLINED"] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];

export const REVIEW_STATUSES = ["DRAFT", "COMPLETED"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const TIMELINE_EVENT_TYPES = [
  "APPLICATION_CREATED",
  "APPLICATION_UPDATED",
  "APPLICATION_ARCHIVED",
  "APPLICATION_RESTORED",
  "STATUS_CHANGED",
  "REVIEWER_ASSIGNED",
  "REVIEWER_REMOVED",
  "DUE_DATE_CHANGED",
  "REVIEW_COMPLETED",
  "CONFLICT_DECLARED",
  "COMMENT_ADDED",
] as const;
export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number];
