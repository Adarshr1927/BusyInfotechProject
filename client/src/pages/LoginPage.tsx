import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, Mail, ShieldCheck } from "lucide-react";
import { apiFetch, type SessionUser } from "../lib/api";

export function LoginPage({ onSuccess }: { onSuccess: (user: SessionUser) => void }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submitLogin(targetEmail: string, targetPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }
      onSuccess(data.user);
      navigate("/");
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    submitLogin(email, password);
  }

  return (
    <div className="min-h-screen bg-stone-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex w-12 h-12 rounded-xl bg-emerald-800 text-white items-center justify-center font-semibold text-lg shadow-sm">
            CL
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            CivicLedger Grant Review
          </h1>
          <p className="text-sm text-stone-600">
            Sign in to manage grant rounds, evaluate applications, and track decisions.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 shadow-xs p-6 space-y-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-sm font-medium text-stone-700">
                Email address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="officer@foundation.org"
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-stone-700">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>

          <div className="border-t border-stone-200 pt-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500 uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>Demo accounts</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setEmail("officer@foundation.org");
                  setPassword("GrantOfficer2026!");
                  submitLogin("officer@foundation.org", "GrantOfficer2026!");
                }}
                className="text-left p-2.5 rounded-lg border border-stone-200 hover:border-emerald-700 hover:bg-emerald-50/40 transition-colors cursor-pointer"
              >
                <div className="text-xs font-semibold text-stone-900">Program Officer</div>
                <div className="text-[11px] text-stone-500 truncate">officer@foundation.org</div>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setEmail("reviewer@foundation.org");
                  setPassword("GrantReviewer2026!");
                  submitLogin("reviewer@foundation.org", "GrantReviewer2026!");
                }}
                className="text-left p-2.5 rounded-lg border border-stone-200 hover:border-emerald-700 hover:bg-emerald-50/40 transition-colors cursor-pointer"
              >
                <div className="text-xs font-semibold text-stone-900">Reviewer</div>
                <div className="text-[11px] text-stone-500 truncate">reviewer@foundation.org</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
