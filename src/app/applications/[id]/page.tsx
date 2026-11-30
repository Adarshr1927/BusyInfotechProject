import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { ApplicationDetailClient } from "@/components/ApplicationDetailClient";

export default async function ApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  const { id: rawId } = await params;
  const applicationId = Number.parseInt(rawId, 10);
  if (!Number.isInteger(applicationId) || applicationId <= 0) {
    redirect("/applications");
  }

  return (
    <AppShell user={user}>
      <ApplicationDetailClient applicationId={applicationId} user={user} />
    </AppShell>
  );
}
