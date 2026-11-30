export type UserRole = "PROGRAM_OFFICER" | "REVIEWER";
export type ApplicationStatus = "SUBMITTED" | "ASSIGNED" | "UNDER_REVIEW" | "DECIDED";
export type DecisionOutcome = "FUNDED" | "DECLINED";
export type TimelineEventType =
  | "APPLICATION_CREATED"
  | "APPLICATION_UPDATED"
  | "APPLICATION_ARCHIVED"
  | "APPLICATION_RESTORED"
  | "STATUS_CHANGED"
  | "REVIEWER_ASSIGNED"
  | "REVIEWER_REMOVED"
  | "DUE_DATE_CHANGED"
  | "REVIEW_COMPLETED"
  | "CONFLICT_DECLARED"
  | "COMMENT_ADDED";

export const APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  "SUBMITTED",
  "ASSIGNED",
  "UNDER_REVIEW",
  "DECIDED",
];

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
};

export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, {
    credentials: "include",
    ...init,
  });
}
