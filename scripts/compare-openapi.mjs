import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { register } from "tsx/esm/api";
import { register as registerCjs } from "tsx/cjs/api";
register();
registerCjs();
Object.assign(process.env, {
  NODE_ENV: "test", DATABASE_URL: "postgresql://test:test@localhost:5432/dental_ecosystem_test",
  BETTER_AUTH_URL: "http://localhost:4000", BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
  LOG_LEVEL: "error", REQUIRE_EMAIL_VERIFICATION: "false",
});
const { buildOpenApiDocument } = createRequire(import.meta.url)("../src/composition/openapi.ts");
const doc = await buildOpenApiDocument();
const normalized = JSON.stringify(doc, (_, v) => v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v, 2) + "\n";
const baseline = readFileSync("docs/api/openapi.baseline.json", "utf8").replaceAll("\r\n", "\n");
if (baseline !== normalized) throw new Error("OpenAPI changed from the approved baseline");
console.log("OpenAPI identical", Object.keys(doc.paths).length, "paths", createHash("sha256").update(normalized).digest("hex"));
