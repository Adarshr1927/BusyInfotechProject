import { closeDb } from "@/db";
import { seedIfEmpty } from "@/db/seed";

export async function resetAndSeedTestDb() {
  await closeDb();
  process.env.PGLITE_DATA_DIR = "memory://";
  globalThis.__grantReviewSeedPromise = undefined;
  await seedIfEmpty();
}

export function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Missing set-cookie header");
  return setCookie.split(";")[0];
}
