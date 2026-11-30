import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { apiFetch, type SessionUser } from "./lib/api";
import { AlertsPage } from "./pages/AlertsPage";
import { ApplicationDetailPage } from "./pages/ApplicationDetailPage";
import { ApplicationsPage } from "./pages/ApplicationsPage";
import { BulkPage } from "./pages/BulkPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch("/api/auth/me", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return (data.user as SessionUser) ?? null;
      })
      .catch(() => null)
      .then((u) => {
        if (active) {
          setUser(u);
          setChecking(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (checking) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center text-sm text-stone-500">
        Loading CivicLedger...
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={
          user ? <Navigate to="/" replace /> : <LoginPage onSuccess={(u) => setUser(u)} />
        }
      />
      <Route
        path="/"
        element={
          user ? (
            <AppShell user={user} onLogout={() => setUser(null)}>
              <DashboardPage user={user} />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/applications"
        element={
          user ? (
            <AppShell user={user} onLogout={() => setUser(null)}>
              <ApplicationsPage user={user} />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/applications/:id"
        element={
          user ? (
            <AppShell user={user} onLogout={() => setUser(null)}>
              <ApplicationDetailPage user={user} />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/bulk"
        element={
          !user ? (
            <Navigate to="/login" replace />
          ) : user.role !== "PROGRAM_OFFICER" ? (
            <Navigate to="/" replace />
          ) : (
            <AppShell user={user} onLogout={() => setUser(null)}>
              <BulkPage />
            </AppShell>
          )
        }
      />
      <Route
        path="/alerts"
        element={
          !user ? (
            <Navigate to="/login" replace />
          ) : user.role !== "PROGRAM_OFFICER" ? (
            <Navigate to="/" replace />
          ) : (
            <AppShell user={user} onLogout={() => setUser(null)}>
              <AlertsPage />
            </AppShell>
          )
        }
      />
      <Route path="*" element={<Navigate to={user ? "/" : "/login"} replace />} />
    </Routes>
  );
}
