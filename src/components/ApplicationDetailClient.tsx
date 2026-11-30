"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  AlertOctagon,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Lock,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
  type DecisionOutcome,
  type TimelineEventType,
} from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { notifyAlertsUpdated } from "./AppShell";
import { formatCurrency, formatShortDate, OutcomeBadge, StatusBadge } from "./StatusBadge";

type DetailPayload = {
  application: {
    id: number;
    organizationName: string;
    contactEmail: string;
    fundingRoundId: number;
    fundingRoundName: string;
    amountRequested: string;
    submissionDate: string;
    ownerId: number;
    ownerName: string;
    ownerEmail: string;
    status: ApplicationStatus;
    decisionOutcome: DecisionOutcome | null;
    decisionNotes: string | null;
    decidedAt: string | null;
    archivedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  assignments: Array<{
    id: number;
    reviewerId: number;
    reviewerName: string;
    reviewerEmail: string;
    dueDate: string;
    reviewStatus: "DRAFT" | "COMPLETED" | null;
    reviewCompletedAt: string | null;
    isOverdue: boolean;
  }>;
  completedReviews: Array<{
    id: number;
    reviewerId: number;
    reviewerName: string;
    impactScore: number;
    feasibilityScore: number;
    budgetJustificationScore: number;
    averageScore: number;
    comments: string;
    completedAt: string;
  }>;
  myReview: {
    id: number;
    impactScore: number;
    feasibilityScore: number;
    budgetJustificationScore: number;
    comments: string;
    status: "DRAFT" | "COMPLETED";
    completedAt: string | null;
  } | null;
  conflicts: Array<{
    id: number;
    reviewerId: number;
    reviewerName: string;
    reason: string;
    createdAt: string;
  }>;
  timeline: Array<{
    id: number;
    eventType: TimelineEventType;
    oldStatus: ApplicationStatus | null;
    newStatus: ApplicationStatus | null;
    comment: string | null;
    createdAt: string;
    actorName: string;
    actorRole: string;
    targetUserName: string | null;
  }>;
};

type ReviewerOption = {
  id: number;
  name: string;
  email: string;
  activeAssignments: number;
  maxActiveAssignments: number;
};

type RoundOption = { id: number; name: string };
type OfficerOption = { id: number; name: string };

const EVENT_LABELS: Record<TimelineEventType, string> = {
  APPLICATION_CREATED: "Application Created",
  APPLICATION_UPDATED: "Application Edited",
  APPLICATION_ARCHIVED: "Application Archived",
  APPLICATION_RESTORED: "Application Restored",
  STATUS_CHANGED: "Status Changed",
  REVIEWER_ASSIGNED: "Reviewer Assigned",
  REVIEWER_REMOVED: "Reviewer Removed",
  DUE_DATE_CHANGED: "Due Date Updated",
  REVIEW_COMPLETED: "Review Completed",
  CONFLICT_DECLARED: "Conflict of Interest Declared",
  COMMENT_ADDED: "Comment Added",
};

function ScorePicker({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-stone-700">{label}</span>
        <span className="text-xs text-stone-500 tabular-nums">{value} / 5</span>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            key={score}
            type="button"
            disabled={disabled}
            onClick={() => onChange(score)}
            className={`py-1.5 rounded-lg text-sm font-medium border transition-colors cursor-pointer disabled:cursor-not-allowed ${
              value === score
                ? "bg-emerald-800 text-white border-emerald-800"
                : "bg-white text-stone-700 border-stone-300 hover:bg-stone-50"
            }`}
          >
            {score}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ApplicationDetailClient({
  applicationId,
  user,
}: {
  applicationId: number;
  user: SessionUser;
}) {
  const router = useRouter();
  const [data, setData] = useState<DetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // PO metadata options
  const [reviewers, setReviewers] = useState<ReviewerOption[]>([]);
  const [rounds, setRounds] = useState<RoundOption[]>([]);
  const [officers, setOfficers] = useState<OfficerOption[]>([]);

  // Assign reviewer form (PO)
  const [assignReviewerId, setAssignReviewerId] = useState("");
  const [assignDueDate, setAssignDueDate] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  );
  const [assigning, setAssigning] = useState(false);

  // Edit due date inline (PO)
  const [editingDueId, setEditingDueId] = useState<number | null>(null);
  const [editingDueValue, setEditingDueValue] = useState("");

  // Edit application modal (PO)
  const [showEditModal, setShowEditModal] = useState(false);
  const [editOrg, setEditOrg] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRoundId, setEditRoundId] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editOwnerId, setEditOwnerId] = useState("");

  // Decision modal (PO)
  const [showDecisionModal, setShowDecisionModal] = useState(false);
  const [decisionOutcome, setDecisionOutcome] = useState<DecisionOutcome>("FUNDED");
  const [decisionNotes, setDecisionNotes] = useState("");

  // Review form (Reviewer)
  const [impactScore, setImpactScore] = useState(4);
  const [feasibilityScore, setFeasibilityScore] = useState(4);
  const [budgetScore, setBudgetScore] = useState(4);
  const [reviewComments, setReviewComments] = useState("");
  const [savingReview, setSavingReview] = useState(false);

  // Conflict of Interest form (Reviewer)
  const [showCoiBox, setShowCoiBox] = useState(false);
  const [coiReason, setCoiReason] = useState("");
  const [submittingCoi, setSubmittingCoi] = useState(false);

  // Timeline comment
  const [timelineComment, setTimelineComment] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const res = await fetch(`/api/applications/${applicationId}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setPageError(json.error || "Unable to load application.");
        return;
      }
      setData(json);
      if (json.myReview) {
        setImpactScore(json.myReview.impactScore);
        setFeasibilityScore(json.myReview.feasibilityScore);
        setBudgetScore(json.myReview.budgetJustificationScore);
        setReviewComments(json.myReview.comments);
      }
      setEditOrg(json.application.organizationName);
      setEditEmail(json.application.contactEmail);
      setEditRoundId(String(json.application.fundingRoundId));
      setEditAmount(json.application.amountRequested);
      setEditDate(json.application.submissionDate);
      setEditOwnerId(String(json.application.ownerId));
    } catch {
      setPageError("Network error while loading application.");
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  const loadPoOptions = useCallback(async () => {
    if (user.role !== "PROGRAM_OFFICER") return;
    const [revRes, roundRes, offRes] = await Promise.all([
      fetch("/api/users?role=REVIEWER", { cache: "no-store" }),
      fetch("/api/rounds", { cache: "no-store" }),
      fetch("/api/users?role=PROGRAM_OFFICER", { cache: "no-store" }),
    ]);
    if (revRes.ok) {
      const revJson = await revRes.json();
      setReviewers(revJson.users ?? []);
      if (!assignReviewerId && revJson.users?.[0]) {
        setAssignReviewerId(String(revJson.users[0].id));
      }
    }
    if (roundRes.ok) {
      setRounds((await roundRes.json()).rounds ?? []);
    }
    if (offRes.ok) {
      setOfficers((await offRes.json()).users ?? []);
    }
  }, [user.role, assignReviewerId]);

  useEffect(() => {
    loadDetail();
    loadPoOptions();
  }, [loadDetail, loadPoOptions]);

  async function handleAssignReviewer(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setAssigning(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/assignments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reviewerId: Number(assignReviewerId),
          dueDate: assignDueDate,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to assign reviewer." });
        return;
      }
      setBanner({ type: "success", text: "Reviewer assigned." });
      await Promise.all([loadDetail(), loadPoOptions()]);
      notifyAlertsUpdated();
    } finally {
      setAssigning(false);
    }
  }

  async function handleRemoveAssignment(assignmentId: number) {
    setBanner(null);
    const res = await fetch(`/api/assignments/${assignmentId}`, { method: "DELETE" });
    const json = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: json.error || "Could not remove assignment." });
      return;
    }
    setBanner({ type: "success", text: "Reviewer assignment removed." });
    await Promise.all([loadDetail(), loadPoOptions()]);
    notifyAlertsUpdated();
  }

  async function handleSaveDueDate(assignmentId: number) {
    setBanner(null);
    const res = await fetch(`/api/assignments/${assignmentId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dueDate: editingDueValue }),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: json.error || "Failed to update due date." });
      return;
    }
    setEditingDueId(null);
    setBanner({ type: "success", text: "Review due date updated." });
    await loadDetail();
    notifyAlertsUpdated();
  }

  async function handleStatusTransition(
    targetStatus: ApplicationStatus,
    outcome?: DecisionOutcome,
    notes?: string,
  ) {
    setBanner(null);
    const res = await fetch(`/api/applications/${applicationId}/status`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        status: targetStatus,
        decisionOutcome: outcome,
        decisionNotes: notes,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: json.error || "Status change rejected." });
      return false;
    }
    setBanner({ type: "success", text: `Application moved to ${targetStatus}.` });
    await loadDetail();
    return true;
  }

  async function handleArchiveToggle(archived: boolean) {
    setBanner(null);
    const endpoint = archived ? "restore" : "archive";
    const res = await fetch(`/api/applications/${applicationId}/${endpoint}`, {
      method: "POST",
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: json.error || "Archive action failed." });
      return;
    }
    setBanner({
      type: "success",
      text: archived ? "Application restored to active views." : "Application archived.",
    });
    await loadDetail();
    notifyAlertsUpdated();
  }

  async function handleEditSave(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const res = await fetch(`/api/applications/${applicationId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        organizationName: editOrg,
        contactEmail: editEmail,
        fundingRoundId: Number(editRoundId),
        amountRequested: editAmount,
        submissionDate: editDate,
        ownerId: Number(editOwnerId),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: json.error || "Failed to update application." });
      return;
    }
    setShowEditModal(false);
    setBanner({ type: "success", text: "Application details updated." });
    await loadDetail();
  }

  async function handleReviewSubmit(action: "DRAFT" | "COMPLETE") {
    setBanner(null);
    setSavingReview(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/reviews`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          impactScore,
          feasibilityScore,
          budgetJustificationScore: budgetScore,
          comments: reviewComments,
          action,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to save review." });
        return;
      }
      setBanner({
        type: "success",
        text:
          action === "COMPLETE"
            ? "Review completed and locked. Thank you!"
            : "Review draft saved.",
      });
      await loadDetail();
      notifyAlertsUpdated();
    } finally {
      setSavingReview(false);
    }
  }

  async function handleDeclareCoi(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmittingCoi(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/conflicts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: coiReason }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to declare conflict." });
        return;
      }
      router.push("/applications");
      router.refresh();
    } finally {
      setSubmittingCoi(false);
    }
  }

  async function handlePostComment(e: React.FormEvent) {
    e.preventDefault();
    if (!timelineComment.trim()) return;
    setPostingComment(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/applications/${applicationId}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ comment: timelineComment }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Could not add comment." });
        return;
      }
      setTimelineComment("");
      await loadDetail();
    } finally {
      setPostingComment(false);
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-stone-200 p-8 text-center text-sm text-stone-500">
        Loading application details...
      </div>
    );
  }

  if (pageError || !data) {
    return (
      <div className="space-y-4">
        <Link
          href="/applications"
          className="inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Applications</span>
        </Link>
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-5 text-sm text-rose-800">
          {pageError || "Application not found."}
        </div>
      </div>
    );
  }

  const { application: app, assignments, completedReviews, myReview, conflicts, timeline } = data;
  const isOfficer = user.role === "PROGRAM_OFFICER";
  const isReviewLocked = myReview?.status === "COMPLETED";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/applications"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Applications</span>
        </Link>

        {isOfficer && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowEditModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-medium text-stone-700 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Details</span>
            </button>
            <button
              type="button"
              onClick={() => handleArchiveToggle(Boolean(app.archivedAt))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-medium text-stone-700 cursor-pointer"
            >
              {app.archivedAt ? (
                <>
                  <ArchiveRestore className="w-3.5 h-3.5" />
                  <span>Restore Application</span>
                </>
              ) : (
                <>
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archive Application</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            banner.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          {banner.text}
        </div>
      )}

      {app.archivedAt && (
        <div className="rounded-xl bg-stone-200/80 border border-stone-300 px-4 py-3 text-sm text-stone-800 flex items-center gap-2">
          <Archive className="w-4 h-4 shrink-0" />
          <span>
            This application is archived (hidden from default views; review history preserved).
          </span>
        </div>
      )}

      {/* Header & Lifecycle */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
                {app.organizationName}
              </h1>
              <StatusBadge status={app.status} />
              <OutcomeBadge outcome={app.decisionOutcome} />
            </div>
            <p className="text-sm text-stone-600">{app.contactEmail}</p>
          </div>

          <div className="text-left md:text-right">
            <div className="text-xs uppercase tracking-wider text-stone-500 font-medium">
              Amount Requested
            </div>
            <div className="text-2xl font-semibold text-stone-900 tabular-nums">
              {formatCurrency(app.amountRequested)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-stone-100 text-sm">
          <div>
            <div className="text-xs text-stone-500">Funding Round</div>
            <div className="font-medium text-stone-900">{app.fundingRoundName}</div>
          </div>
          <div>
            <div className="text-xs text-stone-500">Submission Date</div>
            <div className="font-medium text-stone-900 tabular-nums">
              {formatShortDate(app.submissionDate)}
            </div>
          </div>
          <div>
            <div className="text-xs text-stone-500">Owning Program Officer</div>
            <div className="font-medium text-stone-900">{app.ownerName}</div>
          </div>
          <div>
            <div className="text-xs text-stone-500">Completed Reviews</div>
            <div className="font-medium text-stone-900 tabular-nums">
              {completedReviews.length} / 3 minimum for decision
            </div>
          </div>
        </div>

        {/* Status Lifecycle Stepper */}
        <div className="pt-4 border-t border-stone-100 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {APPLICATION_STATUSES.map((step, idx) => {
              const currentIdx = APPLICATION_STATUSES.indexOf(app.status);
              const done = idx <= currentIdx;
              return (
                <div
                  key={step}
                  className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                    done
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-stone-50 border-stone-200 text-stone-500"
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold ${
                      done ? "bg-emerald-800 text-white" : "bg-stone-200 text-stone-600"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span>{step.replace("_", " ")}</span>
                </div>
              );
            })}
          </div>

          {isOfficer && !app.archivedAt && app.status !== "DECIDED" && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {app.status === "SUBMITTED" && (
                <span className="text-xs text-stone-500">
                  Assign at least one reviewer below to advance this application to Assigned.
                </span>
              )}
              {app.status === "ASSIGNED" && (
                <button
                  type="button"
                  onClick={() => handleStatusTransition("UNDER_REVIEW")}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-medium cursor-pointer"
                >
                  Move to Under Review
                </button>
              )}
              {app.status === "UNDER_REVIEW" && (
                <button
                  type="button"
                  onClick={() => setShowDecisionModal(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-medium cursor-pointer"
                >
                  Record Funding Decision ({completedReviews.length}/3 reviews)
                </button>
              )}
            </div>
          )}

          {app.status === "DECIDED" && app.decisionNotes && (
            <div className="rounded-lg bg-emerald-50/60 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-950">
              <span className="font-semibold">Decision Notes:</span> {app.decisionNotes}
            </div>
          )}
        </div>
      </div>

      {/* Reviewer Workspace (Scoring + Conflict of Interest) */}
      {user.role === "REVIEWER" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-xl border border-stone-200 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-stone-900">Your Evaluation</h2>
                <p className="text-xs text-stone-500">
                  Score 1 (lowest) to 5 (highest) across the three fixed foundation criteria.
                </p>
              </div>
              {isReviewLocked ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-medium">
                  <Lock className="w-3.5 h-3.5" />
                  Completed & Locked
                </span>
              ) : myReview ? (
                <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium">
                  Draft Saved
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <ScorePicker
                label="Impact"
                value={impactScore}
                disabled={Boolean(isReviewLocked)}
                onChange={setImpactScore}
              />
              <ScorePicker
                label="Feasibility"
                value={feasibilityScore}
                disabled={Boolean(isReviewLocked)}
                onChange={setFeasibilityScore}
              />
              <ScorePicker
                label="Budget Justification"
                value={budgetScore}
                disabled={Boolean(isReviewLocked)}
                onChange={setBudgetScore}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Written Comments
              </label>
              <textarea
                rows={4}
                disabled={Boolean(isReviewLocked)}
                value={reviewComments}
                onChange={(e) => setReviewComments(e.target.value)}
                placeholder="Explain strengths, risks, and budget observations..."
                className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm disabled:bg-stone-100"
              />
            </div>

            {!isReviewLocked && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={() => handleReviewSubmit("DRAFT")}
                  className="px-4 py-2 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-sm font-medium text-stone-700 cursor-pointer"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={() => handleReviewSubmit("COMPLETE")}
                  className="px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
                >
                  Complete Review (Permanent)
                </button>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-3 self-start">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-600" />
              <h2 className="text-base font-semibold text-stone-900">Conflict of Interest</h2>
            </div>
            <p className="text-xs text-stone-600 leading-relaxed">
              If you have a personal, board, or financial relationship with this applicant, declare
              a conflict of interest immediately. Your assignment will be withdrawn and you will be
              blocked from future assignment to this application.
            </p>
            {isReviewLocked ? (
              <div className="text-xs text-stone-500">
                Cannot declare a conflict after completing your review.
              </div>
            ) : !showCoiBox ? (
              <button
                type="button"
                onClick={() => setShowCoiBox(true)}
                className="w-full px-3.5 py-2 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-medium cursor-pointer"
              >
                Declare Conflict of Interest
              </button>
            ) : (
              <form onSubmit={handleDeclareCoi} className="space-y-2.5">
                <textarea
                  rows={3}
                  required
                  value={coiReason}
                  onChange={(e) => setCoiReason(e.target.value)}
                  placeholder="Briefly describe the conflict (e.g., Sit on applicant board)..."
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCoiBox(false)}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingCoi}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-medium cursor-pointer"
                  >
                    {submittingCoi ? "Submitting..." : "Confirm COI"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Assignments + Completed Reviews */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Assignments */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-stone-900">Reviewer Assignments</h2>
            <span className="text-xs text-stone-500 tabular-nums">{assignments.length} assigned</span>
          </div>

          {isOfficer && !app.archivedAt && app.status !== "DECIDED" && (
            <form
              onSubmit={handleAssignReviewer}
              className="rounded-lg bg-stone-50 border border-stone-200 p-3 space-y-2.5"
            >
              <div className="text-xs font-medium text-stone-700 flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 text-emerald-700" />
                <span>Assign Reviewer</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={assignReviewerId}
                  onChange={(e) => setAssignReviewerId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-md border border-stone-300 text-xs bg-white"
                >
                  {reviewers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.activeAssignments}/{r.maxActiveAssignments} active)
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  required
                  value={assignDueDate}
                  onChange={(e) => setAssignDueDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-md border border-stone-300 text-xs bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={assigning}
                className="px-3 py-1.5 rounded-md bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-medium cursor-pointer"
              >
                {assigning ? "Assigning..." : "Assign Reviewer"}
              </button>
            </form>
          )}

          {assignments.length === 0 ? (
            <p className="text-sm text-stone-500">No reviewers assigned yet.</p>
          ) : (
            <div className="divide-y divide-stone-100">
              {assignments.map((a) => {
                const completed = a.reviewStatus === "COMPLETED";
                return (
                  <div key={a.id} className="py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium text-stone-900">{a.reviewerName}</div>
                        <div className="text-xs text-stone-500">{a.reviewerEmail}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {completed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-medium">
                            <CheckCircle2 className="w-3 h-3" />
                            Completed
                          </span>
                        ) : a.isOverdue ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium">
                            Overdue
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 border border-stone-200 text-[11px] font-medium">
                            {a.reviewStatus === "DRAFT" ? "Draft" : "Pending"}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
                      {editingDueId === a.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="date"
                            value={editingDueValue}
                            onChange={(e) => setEditingDueValue(e.target.value)}
                            className="px-2 py-1 rounded border border-stone-300 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveDueDate(a.id)}
                            className="px-2 py-1 rounded bg-emerald-800 text-white text-xs cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDueId(null)}
                            className="px-2 py-1 rounded border border-stone-300 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1 tabular-nums">
                          <CalendarClock className="w-3.5 h-3.5 text-stone-400" />
                          <span>Due {formatShortDate(a.dueDate)}</span>
                        </div>
                      )}

                      {isOfficer && !completed && editingDueId !== a.id && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDueId(a.id);
                              setEditingDueValue(new Date(a.dueDate).toISOString().slice(0, 10));
                            }}
                            className="text-stone-600 hover:text-stone-900 underline cursor-pointer"
                          >
                            Change due date
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveAssignment(a.id)}
                            className="inline-flex items-center gap-0.5 text-rose-700 hover:text-rose-900 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {isOfficer && conflicts.length > 0 && (
            <div className="pt-3 border-t border-stone-200 space-y-2">
              <div className="text-xs font-semibold text-rose-800 flex items-center gap-1.5">
                <AlertOctagon className="w-3.5 h-3.5" />
                <span>Declared Conflicts of Interest</span>
              </div>
              {conflicts.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg bg-rose-50/70 border border-rose-200 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-rose-900">{c.reviewerName}:</span>{" "}
                  <span className="text-rose-800">{c.reason}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Completed Reviews */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-stone-900">Completed Reviews</h2>
            <span className="text-xs text-stone-500 tabular-nums">
              {completedReviews.length} submitted
            </span>
          </div>

          {completedReviews.length === 0 ? (
            <p className="text-sm text-stone-500">No completed reviews yet.</p>
          ) : (
            <div className="space-y-3">
              {completedReviews.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-lg border border-stone-200 bg-stone-50/60 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-stone-900">{rev.reviewerName}</span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 tabular-nums">
                      Avg {rev.averageScore.toFixed(2)} / 5
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="bg-white rounded px-2 py-1 border border-stone-200">
                      <span className="text-stone-500">Impact:</span>{" "}
                      <span className="font-semibold tabular-nums">{rev.impactScore}</span>
                    </div>
                    <div className="bg-white rounded px-2 py-1 border border-stone-200">
                      <span className="text-stone-500">Feasibility:</span>{" "}
                      <span className="font-semibold tabular-nums">{rev.feasibilityScore}</span>
                    </div>
                    <div className="bg-white rounded px-2 py-1 border border-stone-200">
                      <span className="text-stone-500">Budget:</span>{" "}
                      <span className="font-semibold tabular-nums">
                        {rev.budgetJustificationScore}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-stone-700 leading-relaxed">{rev.comments}</p>
                  <div className="text-[11px] text-stone-500">
                    Completed {formatShortDate(rev.completedAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Immutable Timeline */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Activity Timeline</h2>
            <p className="text-xs text-stone-500">
              Append-only audit trail. Entries cannot be edited or deleted after the fact.
            </p>
          </div>
        </div>

        <form onSubmit={handlePostComment} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={timelineComment}
            onChange={(e) => setTimelineComment(e.target.value)}
            placeholder="Add a permanent comment to this application's timeline..."
            className="flex-1 px-3 py-2 rounded-lg border border-stone-300 text-sm"
          />
          <button
            type="submit"
            disabled={postingComment || !timelineComment.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-sm font-medium cursor-pointer"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>{postingComment ? "Posting..." : "Post Comment"}</span>
          </button>
        </form>

        <div className="divide-y divide-stone-100">
          {timeline.map((ev) => (
            <div key={ev.id} className="py-3 flex items-start gap-3">
              <Clock className="w-4 h-4 text-stone-400 mt-0.5 shrink-0" />
              <div className="flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold text-stone-900">
                    {EVENT_LABELS[ev.eventType]}
                  </span>
                  {ev.oldStatus && ev.newStatus && (
                    <span className="text-xs px-2 py-0.5 rounded bg-stone-100 text-stone-700 font-medium">
                      {ev.oldStatus} → {ev.newStatus}
                    </span>
                  )}
                  {ev.targetUserName && (
                    <span className="text-xs text-stone-600">
                      Target: <span className="font-medium">{ev.targetUserName}</span>
                    </span>
                  )}
                </div>
                {ev.comment && <p className="text-sm text-stone-700">{ev.comment}</p>}
                <div className="text-xs text-stone-500">
                  By {ev.actorName} ({ev.actorRole === "PROGRAM_OFFICER" ? "Program Officer" : "Reviewer"}) ·{" "}
                  {new Date(ev.createdAt).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Edit Application Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-stone-900">Edit Application</h2>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="p-1 rounded-lg hover:bg-stone-100 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleEditSave} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Organization Name
                </label>
                <input
                  type="text"
                  required
                  value={editOrg}
                  onChange={(e) => setEditOrg(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Contact Email
                </label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Funding Round
                  </label>
                  <select
                    value={editRoundId}
                    onChange={(e) => setEditRoundId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
                  >
                    {rounds.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Amount Requested
                  </label>
                  <input
                    type="text"
                    required
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Submission Date
                  </label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Owning Program Officer
                  </label>
                  <select
                    value={editOwnerId}
                    onChange={(e) => setEditOwnerId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
                  >
                    {officers.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 rounded-lg border border-stone-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-medium cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Decision Modal */}
      {showDecisionModal && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-stone-900">Record Funding Decision</h2>
              <button
                type="button"
                onClick={() => setShowDecisionModal(false)}
                className="p-1 rounded-lg hover:bg-stone-100 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-stone-600">
              Completed reviews: {completedReviews.length} (minimum 3 required by policy).
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Outcome</label>
                <select
                  value={decisionOutcome}
                  onChange={(e) => setDecisionOutcome(e.target.value as DecisionOutcome)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
                >
                  <option value="FUNDED">Funded</option>
                  <option value="DECLINED">Declined</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Decision Notes
                </label>
                <textarea
                  rows={3}
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                  placeholder="Summary rationale for committee record..."
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                />
              </div>
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDecisionModal(false)}
                className="px-4 py-2 rounded-lg border border-stone-300 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await handleStatusTransition("DECIDED", decisionOutcome, decisionNotes);
                  if (ok) setShowDecisionModal(false);
                  else setShowDecisionModal(false);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-medium cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Confirm Decision</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
