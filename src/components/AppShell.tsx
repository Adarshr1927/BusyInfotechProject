"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  FileSpreadsheet,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";

export const ALERTS_UPDATED_EVENT = "grant-alerts-updated";

export function notifyAlertsUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ALERTS_UPDATED_EVENT));
  }
}

export function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [alertCount, setAlertCount] = useState<number>(0);

  const loadAlertCount = useCallback(async () => {
    if (user.role !== "PROGRAM_OFFICER") return;
    try {
      const res = await fetch("/api/alerts", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setAlertCount(data.count ?? 0);
      }
    } catch {
      // Ignore transient network errors for background badge polling
    }
  }, [user.role]);

  useEffect(() => {
    loadAlertCount();
    const handler = () => loadAlertCount();
    window.addEventListener(ALERTS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(ALERTS_UPDATED_EVENT, handler);
  }, [loadAlertCount, pathname]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const navItems = [
    { href: "/", label: "Dashboard", icon: LayoutDashboard },
    {
      href: "/applications",
      label: user.role === "PROGRAM_OFFICER" ? "Applications" : "My Assigned",
      icon: FolderKanban,
    },
    ...(user.role === "PROGRAM_OFFICER"
      ? [
          { href: "/bulk", label: "Bulk & Export", icon: FileSpreadsheet },
          { href: "/alerts", label: "Overdue Alerts", icon: Bell, badge: alertCount },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-stone-50 text-stone-900">
      <header className="sticky top-0 z-30 bg-white border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5 group">
              <div className="w-8 h-8 rounded-lg bg-emerald-800 text-white flex items-center justify-center font-semibold text-sm shadow-xs">
                CL
              </div>
              <div className="leading-tight">
                <div className="font-semibold text-sm text-stone-900 group-hover:text-emerald-800 transition-colors">
                  CivicLedger
                </div>
                <div className="text-[11px] text-stone-500">Grant Review Portal</div>
              </div>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {navItems.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                        : "text-stone-600 hover:text-stone-900 hover:bg-stone-100"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                    {typeof item.badge === "number" && item.badge > 0 && (
                      <span
                        data-testid="nav-alert-badge"
                        className="ml-0.5 inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-rose-600 text-white text-xs font-semibold tabular-nums"
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-stone-100 border border-stone-200 text-xs">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span className="font-medium text-stone-800">{user.name}</span>
              <span className="text-stone-500">
                ({user.role === "PROGRAM_OFFICER" ? "Program Officer" : "Reviewer"})
              </span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-stone-700 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>

        {/* Mobile nav */}
        <nav className="md:hidden border-t border-stone-100 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {navItems.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                  active
                    ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                    : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
                {typeof item.badge === "number" && item.badge > 0 && (
                  <span className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-semibold tabular-nums">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}
