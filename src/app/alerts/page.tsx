import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { AlertsClient } from "@/components/AlertsClient";

export default async function AlertsPage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role !== "PROGRAM_OFFICER") {
    redirect("/");
  }

  return (
    <AppShell user={user}>
      <AlertsClient />
    </AppShell>
  );
}
