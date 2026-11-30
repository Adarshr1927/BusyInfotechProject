"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  X,
} from "lucide-react";
import type { ApplicationStatus } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { formatCurrency, formatShortDate, OutcomeBadge, StatusBadge } from "./StatusBadge";

type RoundOption = { id: number; name: string };
type UserOption = { id: number; name: string; role: string };

type ApplicationListItem = {
  id: number;
  organizationName: string;
  contactEmail: string;
  fundingRoundId: number;
  fundingRoundName: string;
  amountRequested: string;
  submissionDate: string;
  ownerId: number;
  ownerName: string;
  status: ApplicationStatus;
  decisionOutcome: "FUNDED" | "DECLINED" | null;
  archivedAt: string | null;
  completedReviewsCount: number;
  assignedCount: number;
  overdueCount: number;
  myReviewStatus: string | null;
  myDueDate: string | null;
};

export function ApplicationsClient({ user }: { user: SessionUser }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [q, setQ] = useState(searchParams.get("q") || "");
  const [roundId, setRoundId] = useState(searchParams.get("roundId") || "");
  const [status, setStatus] = useState(searchParams.get("status") || "");
  const [ownerId, setOwnerId] = useState(searchParams.get("ownerId") || "");
  const [overdue, setOverdue] = useState(searchParams.get("overdue") === "true");
  const [archived, setArchived] = useState(searchParams.get("archived") || "exclude");
  const [sortBy, setSortBy] = useState(searchParams.get("sortBy") || "submissionDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">(
    searchParams.get("sortDir") === "asc" ? "asc" : "desc",
  );
  const [page, setPage] = useState(Number.parseInt(searchParams.get("page") || "1", 10) || 1);
  const pageSize = 8;

  const [items, setItems] = useState<ApplicationListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rounds, setRounds] = useState<RoundOption[]>([]);
  const [officers, setOfficers] = useState<UserOption[]>([]);

  // Create Application Modal state (PO only)
  const [showCreate, setShowCreate] = useState(false);
  const [formOrg, setFormOrg] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formRoundId, setFormRoundId] = useState("");
  const [newRoundName, setNewRoundName] = useState("");
  const [formAmount, setFormAmount] = useState("");
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formOwnerId, setFormOwnerId] = useState(String(user.id));
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const loadMetadata = useCallback(async () => {
    const [roundsRes, officersRes] = await Promise.all([
      fetch("/api/rounds", { cache: "no-store" }),
      fetch("/api/users?role=PROGRAM_OFFICER", { cache: "no-store" }),
    ]);
    if (roundsRes.ok) {
      const rJson = await roundsRes.json();
      setRounds(rJson.rounds ?? []);
      if (!formRoundId && rJson.rounds?.[0]) {
        setFormRoundId(String(rJson.rounds[0].id));
      }
    }
    if (officersRes.ok) {
      const uJson = await officersRes.json();
      setOfficers(uJson.users ?? []);
    }
  }, [formRoundId]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (roundId) params.set("roundId", roundId);
    if (status) params.set("status", status);
    if (ownerId) params.set("ownerId", ownerId);
    if (overdue) params.set("overdue", "true");
    if (user.role === "PROGRAM_OFFICER" && archived !== "exclude") {
      params.set("archived", archived);
    }
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));

    try {
      const res = await fetch(`/api/applications?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to load applications.");
      }
      const data = await res.json();
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load applications.");
    } finally {
      setLoading(false);
    }
  }, [q, roundId, status, ownerId, overdue, archived, sortBy, sortDir, page, user.role]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  function toggleSort(column: string) {
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(column);
      setSortDir("desc");
    }
    setPage(1);
  }

  function resetFilters() {
    setQ("");
    setRoundId("");
    setStatus("");
    setOwnerId("");
    setOverdue(false);
    setArchived("exclude");
    setSortBy("submissionDate");
    setSortDir("desc");
    setPage(1);
    router.replace("/applications");
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      let targetRoundId = Number(formRoundId);
      if (formRoundId === "__new__") {
        const rRes = await fetch("/api/rounds", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: newRoundName }),
        });
        const rData = await rRes.json();
        if (!rRes.ok) {
          setCreateError(rData.error || "Could not create funding round.");
          return;
        }
        targetRoundId = rData.round.id;
        await loadMetadata();
        setFormRoundId(String(targetRoundId));
      }

      const res = await fetch("/api/applications", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          organizationName: formOrg,
          contactEmail: formEmail,
          fundingRoundId: targetRoundId,
          amountRequested: formAmount,
          submissionDate: formDate,
          ownerId: Number(formOwnerId),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error || "Failed to create application.");
        return;
      }

      setShowCreate(false);
      setFormOrg("");
      setFormEmail("");
      setFormAmount("");
      setNewRoundName("");
      setPage(1);
      await loadApplications();
    } catch {
      setCreateError("Network error while creating application.");
    } finally {
      setCreating(false);
    }
  }

  const startRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(total, page * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            {user.role === "PROGRAM_OFFICER" ? "Grant Applications" : "My Assigned Applications"}
          </h1>
          <p className="text-sm text-stone-600">
            {user.role === "PROGRAM_OFFICER"
              ? "Server-side search, filtering, sorting, and pagination across all grant applications."
              : "Every grant application currently assigned to you for evaluation."}
          </p>
        </div>

        {user.role === "PROGRAM_OFFICER" && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-medium transition-colors self-start cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Application</span>
          </button>
        )}
      </div>

      {/* Filters bar */}
      <div className="bg-white rounded-xl border border-stone-200 p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search organization or contact email..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
            />
          </div>

          <select
            aria-label="Filter by funding round"
            value={roundId}
            onChange={(e) => {
              setRoundId(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
          >
            <option value="">All Funding Rounds</option>
            {rounds.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
          >
            <option value="">All Statuses</option>
            <option value="SUBMITTED">Submitted</option>
            <option value="ASSIGNED">Assigned</option>
            <option value="UNDER_REVIEW">Under Review</option>
            <option value="DECIDED">Decided</option>
          </select>

          <select
            aria-label="Filter by owning program officer"
            value={ownerId}
            onChange={(e) => {
              setOwnerId(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
          >
            <option value="">All Program Officers</option>
            {officers.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-sm text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={overdue}
                onChange={(e) => {
                  setOverdue(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-stone-300 text-emerald-800 focus:ring-emerald-700"
              />
              <span>Has overdue review</span>
            </label>

            {user.role === "PROGRAM_OFFICER" && (
              <select
                aria-label="Archive visibility"
                value={archived}
                onChange={(e) => {
                  setArchived(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1 rounded-md border border-stone-300 text-xs bg-white text-stone-700"
              >
                <option value="exclude">Active applications</option>
                <option value="only">Archived only</option>
                <option value="include">Active + Archived</option>
              </select>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-stone-500 tabular-nums">
              {total} {total === 1 ? "match" : "matches"}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="text-stone-600 hover:text-stone-900 underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Results table */}
      <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-stone-50 text-xs uppercase text-stone-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-3 font-medium">Organization</th>
                <th className="px-4 py-3 font-medium">Funding Round</th>
                <th className="px-4 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("amountRequested")}
                    className="inline-flex items-center gap-1 hover:text-stone-900 cursor-pointer"
                  >
                    <span>Amount</span>
                    <ArrowUpDown className="w-3.5 h-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("submissionDate")}
                    className="inline-flex items-center gap-1 hover:text-stone-900 cursor-pointer"
                  >
                    <span>Submitted</span>
                    <ArrowUpDown className="w-3.5 h-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("status")}
                    className="inline-flex items-center gap-1 hover:text-stone-900 cursor-pointer"
                  >
                    <span>Status</span>
                    <ArrowUpDown className="w-3.5 h-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3 font-medium">Reviews</th>
                <th className="px-4 py-3 font-medium">Owner</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-stone-500">
                    Loading applications...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-stone-500">
                    No applications match the current filters.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-stone-50/80 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/applications/${item.id}`}
                          className="font-semibold text-stone-900 hover:text-emerald-800 hover:underline"
                        >
                          {item.organizationName}
                        </Link>
                        {item.archivedAt && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 text-[10px] font-medium">
                            <Archive className="w-3 h-3" />
                            Archived
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-stone-500">{item.contactEmail}</div>
                    </td>
                    <td className="px-4 py-3 text-stone-700">{item.fundingRoundName}</td>
                    <td className="px-4 py-3 font-medium text-stone-900 tabular-nums">
                      {formatCurrency(item.amountRequested)}
                    </td>
                    <td className="px-4 py-3 text-stone-600 tabular-nums">
                      {formatShortDate(item.submissionDate)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={item.status} />
                        <OutcomeBadge outcome={item.decisionOutcome} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600 tabular-nums">
                      <div>
                        {item.completedReviewsCount} / {item.assignedCount} completed
                      </div>
                      {user.role === "REVIEWER" && item.myDueDate && (
                        <div className="text-[11px] text-stone-500">
                          My review: {item.myReviewStatus ?? "NOT STARTED"} · Due{" "}
                          {formatShortDate(item.myDueDate)}
                        </div>
                      )}
                      {item.overdueCount > 0 && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-medium">
                          {item.overdueCount} overdue
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-stone-700">{item.ownerName}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-stone-200 bg-stone-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-stone-600">
          <div className="tabular-nums">
            Showing <span className="font-medium text-stone-900">{startRow}</span>–
            <span className="font-medium text-stone-900">{endRow}</span> of{" "}
            <span className="font-medium text-stone-900">{total}</span> total matches
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <span className="tabular-nums">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-40 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Create Application Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-stone-900">Create Grant Application</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 rounded-lg hover:bg-stone-100 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Applicant Organization Name
                </label>
                <input
                  type="text"
                  required
                  value={formOrg}
                  onChange={(e) => setFormOrg(e.target.value)}
                  placeholder="e.g. Oakdale Community Health"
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
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="grants@organization.org"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Funding Round
                  </label>
                  <select
                    value={formRoundId}
                    onChange={(e) => setFormRoundId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm bg-white"
                  >
                    {rounds.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                    <option value="__new__">+ Create new funding round...</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Amount Requested (USD)
                  </label>
                  <input
                    type="text"
                    required
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="42500.50"
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                  />
                </div>
              </div>

              {formRoundId === "__new__" && (
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    New Funding Round Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newRoundName}
                    onChange={(e) => setNewRoundName(e.target.value)}
                    placeholder="2027 Q1 Civic Innovation"
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Submission Date
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Owning Program Officer
                  </label>
                  <select
                    value={formOwnerId}
                    onChange={(e) => setFormOwnerId(e.target.value)}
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
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-lg border border-stone-300 text-sm font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
                >
                  {creating ? "Creating..." : "Create Application"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
