import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BellOff, CheckCircle2, ExternalLink } from "lucide-react";
import { notifyAlertsUpdated } from "../components/AppShell";
import { formatShortDate, StatusBadge } from "../components/StatusBadge";
import { apiFetch, type ApplicationStatus } from "../lib/api";

type AlertItem = {
  assignmentId: string;
  applicationId: string;
  organizationName: string;
  fundingRoundName: string;
  applicationStatus: ApplicationStatus;
  reviewerId: string;
  reviewerName: string;
  reviewerEmail: string;
  dueDate: string;
  reviewStatus: string | null;
  daysOverdue: number;
};

export function AlertsPage() {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch("/api/alerts", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load overdue alerts.");
      const data = await res.json();
      setAlerts(data.alerts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load alerts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  async function handleDismiss(assignmentId: string) {
    setBusyId(assignmentId);
    setError(null);
    try {
      const res = await apiFetch(`/api/alerts/${assignmentId}/dismiss`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not dismiss alert.");
      }
      setAlerts((prev) => prev.filter((a) => a.assignmentId !== assignmentId));
      notifyAlertsUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dismiss failed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
          Overdue Review Alerts
        </h1>
        <p className="text-sm text-stone-600">
          Incomplete assignments past their due date. Dismissing hides an alert until its due date
          is changed and passes again before completion.
        </p>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-xl border border-stone-200 p-8 text-center text-sm text-stone-500">
          Loading overdue alerts...
        </div>
      ) : alerts.length === 0 ? (
        <div className="bg-white rounded-xl border border-stone-200 p-10 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-700 mx-auto" />
          <div className="font-medium text-stone-900">No active overdue review alerts</div>
          <p className="text-sm text-stone-500">
            All overdue assignments are either completed or dismissed for their current due dates.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-stone-200 divide-y divide-stone-100">
          {alerts.map((alert) => (
            <div
              key={alert.assignmentId}
              className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <Link
                    to={`/applications/${alert.applicationId}`}
                    className="font-semibold text-stone-900 hover:text-emerald-800 hover:underline inline-flex items-center gap-1"
                  >
                    <span>{alert.organizationName}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                  <StatusBadge status={alert.applicationStatus} />
                  <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-medium tabular-nums">
                    {alert.daysOverdue}d overdue
                  </span>
                </div>
                <div className="text-sm text-stone-600">
                  Reviewer: <span className="font-medium text-stone-800">{alert.reviewerName}</span>{" "}
                  ({alert.reviewerEmail}) · Round: {alert.fundingRoundName} · Due{" "}
                  <span className="font-medium text-stone-800">
                    {formatShortDate(alert.dueDate)}
                  </span>
                  {alert.reviewStatus === "DRAFT" && (
                    <span className="ml-2 text-xs text-stone-500">(Draft in progress)</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to={`/applications/${alert.applicationId}`}
                  className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  Open Application
                </Link>
                <button
                  type="button"
                  disabled={busyId === alert.assignmentId}
                  onClick={() => handleDismiss(alert.assignmentId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                >
                  <BellOff className="w-3.5 h-3.5" />
                  <span>{busyId === alert.assignmentId ? "Dismissing..." : "Dismiss"}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
