import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { BulkClient } from "@/components/BulkClient";

export default async function BulkPage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role !== "PROGRAM_OFFICER") {
    redirect("/");
  }

  return (
    <AppShell user={user}>
      <BulkClient />
    </AppShell>
  );
}
