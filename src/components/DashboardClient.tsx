"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  DollarSign,
  FolderOpen,
} from "lucide-react";
import type { ApplicationStatus } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { formatCurrency, StatusBadge } from "./StatusBadge";

type DashboardData = {
  headlines: {
    openApplications: number;
    overdueApplications: number;
    readyForDecision: number;
    amountRequestedThisMonth: string;
  };
  byStatus: Array<{ status: ApplicationStatus; count: number; totalAmount: string }>;
  byRound: Array<{
    roundId: number;
    roundName: string;
    count: number;
    totalAmount: string;
    openCount: number;
    decidedCount: number;
  }>;
  decidedPerWeek: Array<{ weekStart: string; label: string; count: number }>;
};

export function DashboardClient({ user }: { user: SessionUser }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/dashboard", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load dashboard");
        return res.json();
      })
      .then((json) => {
        if (active) setData(json);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Error loading dashboard");
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return (
      <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800">
        {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-64 bg-stone-200 rounded" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 bg-white rounded-xl border border-stone-200" />
          ))}
        </div>
      </div>
    );
  }

  const maxWeekly = Math.max(1, ...data.decidedPerWeek.map((w) => w.count));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            {user.role === "PROGRAM_OFFICER" ? "Grant Portfolio Overview" : "Reviewer Workspace Overview"}
          </h1>
          <p className="text-sm text-stone-600">
            {user.role === "PROGRAM_OFFICER"
              ? "Live counts across active funding rounds, review progress, and monthly requests."
              : "Metrics scoped strictly to grant applications assigned to you."}
          </p>
        </div>
        <Link
          href="/applications"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-medium transition-colors self-start"
        >
          <span>{user.role === "PROGRAM_OFFICER" ? "Browse Applications" : "View My Assignments"}</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      {/* Headline Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          href="/applications"
          className="bg-white rounded-xl border border-stone-200 p-5 hover:border-emerald-700/50 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase tracking-wider">
            <span>Open Applications</span>
            <FolderOpen className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-stone-900 tabular-nums">
            {data.headlines.openApplications}
          </div>
          <p className="mt-1 text-xs text-stone-500">Submitted, Assigned, or Under Review</p>
        </Link>

        <Link
          href={user.role === "PROGRAM_OFFICER" ? "/alerts" : "/applications?overdue=true"}
          className="bg-white rounded-xl border border-stone-200 p-5 hover:border-amber-500/60 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase tracking-wider">
            <span>Overdue for Review</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-amber-700 tabular-nums">
            {data.headlines.overdueApplications}
          </div>
          <p className="mt-1 text-xs text-stone-500">Applications with past-due incomplete reviews</p>
        </Link>

        <Link
          href="/applications?status=UNDER_REVIEW"
          className="bg-white rounded-xl border border-stone-200 p-5 hover:border-emerald-700/50 transition-colors"
        >
          <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase tracking-wider">
            <span>Ready for Decision</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-3 text-3xl font-semibold text-emerald-800 tabular-nums">
            {data.headlines.readyForDecision}
          </div>
          <p className="mt-1 text-xs text-stone-500">3+ completed reviews, awaiting decision</p>
        </Link>

        <div className="bg-white rounded-xl border border-stone-200 p-5">
          <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase tracking-wider">
            <span>Requested This Month</span>
            <DollarSign className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-semibold text-stone-900 tabular-nums">
            {formatCurrency(data.headlines.amountRequestedThisMonth)}
          </div>
          <p className="mt-1 text-xs text-stone-500">Exact decimal total submitted this month</p>
        </div>
      </div>

      {/* Breakdowns + 8-week chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Status breakdown */}
        <div className="bg-white rounded-xl border border-stone-200 p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">By Status</h2>
            <p className="text-xs text-stone-500">Active applications across lifecycle stages</p>
          </div>
          <div className="divide-y divide-stone-100">
            {data.byStatus.map((row) => (
              <div key={row.status} className="py-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <StatusBadge status={row.status} />
                  <span className="text-sm font-medium text-stone-900 tabular-nums">
                    {row.count}
                  </span>
                </div>
                <span className="text-sm text-stone-600 tabular-nums">
                  {formatCurrency(row.totalAmount)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* 8-week decided chart */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-stone-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Applications Decided per Week
              </h2>
              <p className="text-xs text-stone-500">Last 8 weekly cohorts (Monday–Sunday UTC)</p>
            </div>
          </div>

          <div className="h-52 pt-4 flex items-end gap-3 border-b border-stone-200 pb-2">
            {data.decidedPerWeek.map((week) => {
              const heightPct = week.count > 0 ? Math.max(12, Math.round((week.count / maxWeekly) * 100)) : 4;
              return (
                <div
                  key={week.weekStart}
                  className="flex-1 flex flex-col items-center justify-end h-full gap-1.5"
                >
                  <span className="text-xs font-semibold text-stone-700 tabular-nums">
                    {week.count}
                  </span>
                  <div className="w-full flex items-end justify-center flex-1">
                    <div
                      title={`${week.label}: ${week.count} decided`}
                      style={{ height: `${heightPct}%` }}
                      className={`w-full max-w-12 rounded-t-md transition-all ${
                        week.count > 0 ? "bg-emerald-700" : "bg-stone-200"
                      }`}
                    />
                  </div>
                  <span className="text-[11px] text-stone-500 whitespace-nowrap">{week.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Funding Round Breakdown */}
      <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200">
          <h2 className="text-base font-semibold text-stone-900">By Funding Round</h2>
          <p className="text-xs text-stone-500">Volume and requested funding per grant cycle</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-stone-50 text-xs uppercase text-stone-500 border-b border-stone-200">
              <tr>
                <th className="px-5 py-3 font-medium">Funding Round</th>
                <th className="px-5 py-3 font-medium text-right">Applications</th>
                <th className="px-5 py-3 font-medium text-right">Open</th>
                <th className="px-5 py-3 font-medium text-right">Decided</th>
                <th className="px-5 py-3 font-medium text-right">Total Requested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.byRound.map((round) => (
                <tr key={round.roundId} className="hover:bg-stone-50/80">
                  <td className="px-5 py-3 font-medium text-stone-900">
                    <Link
                      href={`/applications?roundId=${round.roundId}`}
                      className="hover:text-emerald-800 hover:underline"
                    >
                      {round.roundName}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-stone-700">{round.count}</td>
                  <td className="px-5 py-3 text-right tabular-nums text-stone-700">{round.openCount}</td>
                  <td className="px-5 py-3 text-right tabular-nums text-stone-700">{round.decidedCount}</td>
                  <td className="px-5 py-3 text-right tabular-nums font-medium text-stone-900">
                    {formatCurrency(round.totalAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
