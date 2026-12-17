import { describe, expect, it } from "vitest";
import { parseEnv } from "@/config/env";

const valid = {
  NODE_ENV: "development",
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:4000",
  CORS_ORIGINS: "http://localhost:3000, https://www.example.gr",
};

describe("parseEnv", () => {
  it("accepts a valid development configuration and splits CORS origins", () => {
    const env = parseEnv(valid);
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:3000", "https://www.example.gr"]);
    expect(env.MAIL_DRIVER).toBe("log");
  });

  it("rejects a short auth secret", () => {
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: "short" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("rejects the log mail driver and a non-https URL in production", () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: "production" })).toThrow(/MAIL_DRIVER[\s\S]*BETTER_AUTH_URL|BETTER_AUTH_URL[\s\S]*MAIL_DRIVER/);
  });
});
