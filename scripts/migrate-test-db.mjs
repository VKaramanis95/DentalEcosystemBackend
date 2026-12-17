import "dotenv/config";
import { spawnSync } from "node:child_process";

/** Applies the committed migrations to the test database (TEST_DATABASE_URL in .env). */
const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(url)) {
  console.error("Set TEST_DATABASE_URL in .env to a database whose name contains 'test'.");
  process.exit(1);
}

const result = spawnSync(process.execPath, ["./node_modules/prisma/build/index.js", "migrate", "deploy"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url },
});
process.exit(result.status ?? 1);