import type { ApplicationStatus, DecisionOutcome } from "../lib/api";

export function formatCurrency(amount: string | number): string {
  const num = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(num)) return "$0.00";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatShortDate(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

const STATUS_META: Record<ApplicationStatus, { label: string; classes: string }> = {
  SUBMITTED: {
    label: "Submitted",
    classes: "bg-stone-100 text-stone-700 border-stone-300",
  },
  ASSIGNED: {
    label: "Assigned",
    classes: "bg-sky-50 text-sky-800 border-sky-200",
  },
  UNDER_REVIEW: {
    label: "Under Review",
    classes: "bg-amber-50 text-amber-800 border-amber-200",
  },
  DECIDED: {
    label: "Decided",
    classes: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
};

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${meta.classes}`}
    >
      {meta.label}
    </span>
  );
}

export function OutcomeBadge({ outcome }: { outcome: DecisionOutcome | null | undefined }) {
  if (!outcome) return null;
  const classes =
    outcome === "FUNDED"
      ? "bg-emerald-700 text-white border-emerald-700"
      : "bg-rose-50 text-rose-800 border-rose-200";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${classes}`}
    >
      {outcome === "FUNDED" ? "Funded" : "Declined"}
    </span>
  );
}
