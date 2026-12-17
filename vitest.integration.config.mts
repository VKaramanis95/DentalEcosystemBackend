import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

/**
 * Integration tests run against a real, separate test database configured in `.env.test`.
 * Never point `.env.test` at the development or production database.
 */
export default defineConfig(({ mode }) => {
  const testEnv = loadEnv(mode === "test" ? "test" : mode, process.cwd(), "");
  return {
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    test: {
      environment: "node",
      include: ["tests/integration/**/*.test.ts"],
      fileParallelism: false,
      testTimeout: 20_000,
      env: { ...testEnv, NODE_ENV: "test" },
    },
  };
});
