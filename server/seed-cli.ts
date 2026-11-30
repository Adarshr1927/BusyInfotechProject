import { closeDb } from "./db.js";
import { seedIfEmpty } from "./seed.js";

async function main() {
  const inserted = await seedIfEmpty();
  console.log(
    inserted
      ? "MongoDB seeded with demo grant review data."
      : "MongoDB already contains users; skipping seed.",
  );
  await closeDb();
}

main().catch((err) => {
  console.error("Failed to seed MongoDB:", err);
  process.exit(1);
});
