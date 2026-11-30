import { connectDb } from "./db.js";
import { ensureSeeded } from "./seed.js";
import { createApp } from "./app.js";

const port = Number(process.env.PORT) || 4000;

async function main() {
  await connectDb();
  await ensureSeeded();

  const app = createApp();
  app.listen(port, "0.0.0.0", () => {
    console.log(`CivicLedger Express server listening on http://0.0.0.0:${port}`);
  });
}

main().catch((err) => {
  console.error("Failed to start Express server:", err);
  process.exit(1);
});
