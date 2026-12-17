import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

/**
 * Integration tests run against the separate test database in TEST_DATABASE_URL (from the same .env).
 * They never use DATABASE_URL, so the development database is never touched.
 */
export default defineConfig(() => {
  const fileEnv = loadEnv("test", process.cwd(), "");
  return {
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    test: {
      environment: "node",
      include: ["tests/integration/**/*.test.ts"],
      fileParallelism: false,
      testTimeout: 20_000,
      env: { ...fileEnv, NODE_ENV: "test", LOG_LEVEL: "error", DATABASE_URL: fileEnv.TEST_DATABASE_URL ?? "" },
    },
  };
});