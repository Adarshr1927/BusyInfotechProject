"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, Users, XCircle } from "lucide-react";
import { notifyAlertsUpdated } from "./AppShell";

type RoundOption = { id: number; name: string; description: string | null };
type ReviewerOption = {
  id: number;
  name: string;
  email: string;
  activeAssignments: number;
  maxActiveAssignments: number;
};

type BulkReport = {
  round: { id: number; name: string };
  totalAttempts: number;
  succeededCount: number;
  refusedCount: number;
  results: Array<{
    applicationId: number;
    organizationName: string;
    reviewerId: number;
    reviewerName: string;
    status: "SUCCEEDED" | "REFUSED";
    reason: string;
  }>;
};

export function BulkClient() {
  const [rounds, setRounds] = useState<RoundOption[]>([]);
  const [reviewers, setReviewers] = useState<ReviewerOption[]>([]);
  const [selectedRoundId, setSelectedRoundId] = useState<string>("");
  const [exportRoundId, setExportRoundId] = useState<string>("");
  const [selectedReviewers, setSelectedReviewers] = useState<number[]>([]);
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date(Date.now() + 7 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BulkReport | null>(null);

  const loadData = useCallback(async () => {
    const [rRes, uRes] = await Promise.all([
      fetch("/api/rounds", { cache: "no-store" }),
      fetch("/api/users?role=REVIEWER", { cache: "no-store" }),
    ]);
    if (rRes.ok) {
      const rJson = await rRes.json();
      const list = rJson.rounds ?? [];
      setRounds(list);
      if (list[0]) {
        setSelectedRoundId((prev) => prev || String(list[0].id));
        setExportRoundId((prev) => prev || String(list[0].id));
      }
    }
    if (uRes.ok) {
      const uJson = await uRes.json();
      setReviewers(uJson.users ?? []);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function toggleReviewer(id: number) {
    setSelectedReviewers((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleBulkAssign(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setReport(null);

    if (!selectedRoundId) {
      setError("Please select a funding round.");
      return;
    }
    if (selectedReviewers.length === 0) {
      setError("Select at least one reviewer to assign.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/rounds/${selectedRoundId}/bulk-assign`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reviewerIds: selectedReviewers,
          dueDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Bulk assignment failed.");
        return;
      }
      setReport(data);
      await loadData();
      notifyAlertsUpdated();
    } catch {
      setError("Network error during bulk assignment.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
          Bulk Assignment & Round Export
        </h1>
        <p className="text-sm text-stone-600">
          Assign multiple reviewers across an entire funding round with per-assignment refusal
          reporting, or export completed reviews broken out by criterion.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Bulk Assign Form */}
        <form
          onSubmit={handleBulkAssign}
          className="lg:col-span-2 bg-white rounded-xl border border-stone-200 p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-700" />
            <h2 className="text-base font-semibold text-stone-900">Bulk Assign Reviewers to Round</h2>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Funding Round
              </label>
              <select
                value={selectedRoundId}
                onChange={(e) => setSelectedRoundId(e.target.value)}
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
                Review Due Date
              </label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-stone-700">
              Select Reviewers (max 5 active assignments per reviewer)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {reviewers.map((rev) => {
                const checked = selectedReviewers.includes(rev.id);
                const atLimit = rev.activeAssignments >= rev.maxActiveAssignments;
                return (
                  <label
                    key={rev.id}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                      checked
                        ? "border-emerald-700 bg-emerald-50/50"
                        : "border-stone-200 hover:bg-stone-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleReviewer(rev.id)}
                      className="mt-0.5 rounded border-stone-300 text-emerald-800"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-stone-900 truncate">
                          {rev.name}
                        </span>
                        <span
                          className={`text-[11px] font-medium px-1.5 py-0.5 rounded tabular-nums ${
                            atLimit
                              ? "bg-amber-100 text-amber-800"
                              : "bg-stone-100 text-stone-700"
                          }`}
                        >
                          {rev.activeAssignments} / {rev.maxActiveAssignments}
                        </span>
                      </div>
                      <div className="text-xs text-stone-500 truncate">{rev.email}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
            >
              {submitting ? "Assigning..." : "Run Bulk Assignment"}
            </button>
          </div>
        </form>

        {/* CSV Export */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-4 self-start">
          <div className="flex items-center gap-2">
            <Download className="w-5 h-5 text-emerald-700" />
            <h2 className="text-base font-semibold text-stone-900">Export Completed Reviews</h2>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed">
            Downloads an RFC 4180 CSV file of every completed review in the selected funding round,
            broken out by Impact, Feasibility, Budget Justification, Average Score, and Comments.
          </p>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Funding Round
            </label>
            <select
              value={exportRoundId}
              onChange={(e) => setExportRoundId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
            >
              {rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {exportRoundId && (
            <a
              href={`/api/rounds/${exportRoundId}/export-csv`}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-sm font-medium transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download CSV Export</span>
            </a>
          )}
        </div>
      </div>

      {/* Per-Assignment Report */}
      {report && (
        <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Bulk Assignment Report — {report.round.name}
              </h2>
              <p className="text-xs text-stone-500">
                {report.totalAttempts} total attempts ·{" "}
                <span className="text-emerald-700 font-medium">
                  {report.succeededCount} succeeded
                </span>{" "}
                ·{" "}
                <span className="text-rose-700 font-medium">{report.refusedCount} refused</span>
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-xs uppercase text-stone-500 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-3 font-medium">Application</th>
                  <th className="px-4 py-3 font-medium">Reviewer</th>
                  <th className="px-4 py-3 font-medium">Outcome</th>
                  <th className="px-4 py-3 font-medium">Details / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {report.results.map((item, idx) => (
                  <tr key={`${item.applicationId}-${item.reviewerId}-${idx}`}>
                    <td className="px-4 py-2.5 font-medium text-stone-900">
                      <Link
                        href={`/applications/${item.applicationId}`}
                        className="hover:text-emerald-800 hover:underline"
                      >
                        {item.organizationName}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-stone-700">{item.reviewerName}</td>
                    <td className="px-4 py-2.5">
                      {item.status === "SUCCEEDED" ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Succeeded
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                          <XCircle className="w-3.5 h-3.5" />
                          Refused
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-stone-600">{item.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
