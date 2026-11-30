import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { ApplicationsClient } from "@/components/ApplicationsClient";

export default async function ApplicationsPage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <AppShell user={user}>
      <Suspense fallback={<div className="text-sm text-stone-500">Loading applications...</div>}>
        <ApplicationsClient user={user} />
      </Suspense>
    </AppShell>
  );
}
