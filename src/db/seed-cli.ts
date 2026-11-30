import { closeDb } from "./index";
import { seedIfEmpty } from "./seed";

async function main() {
  const inserted = await seedIfEmpty();
  console.log(inserted ? "Database seeded with demo grant review data." : "Database already contains users; skipping seed.");
  await closeDb();
}

main().catch((err) => {
  console.error("Failed to seed database:", err);
  process.exit(1);
});
