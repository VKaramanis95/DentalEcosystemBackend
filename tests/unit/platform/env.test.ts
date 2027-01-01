import { describe, expect, it } from "vitest";
import { apiDocsEnabled, parseEnv } from "@/platform/config/env";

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
    expect(env.REQUIRE_EMAIL_VERIFICATION).toBe("false");
  });

  it("treats empty lines in .env as not set, so the defaults apply", () => {
    const env = parseEnv({ ...valid, GEOCODER: "", GEOCODER_CONTACT: "  ", API_DOCS_ENABLED: "", NOTIFICATION_EMAILS: "" });
    expect(env.GEOCODER).toBeUndefined();
    expect(env.GEOCODER_CONTACT).toBeUndefined();
    expect(env.API_DOCS_ENABLED).toBeUndefined();
    expect(env.NOTIFICATION_EMAILS).toBe("false");
    expect(parseEnv({ ...valid, GEOCODER: "off" }).GEOCODER).toBe("off");
    expect(() => parseEnv({ ...valid, GEOCODER: "google" })).toThrow(/GEOCODER/);
  });

  it("needs a Brevo key and a sender address for MAIL_DRIVER=brevo (29 Dec 2026)", () => {
    expect(() => parseEnv({ ...valid, MAIL_DRIVER: "brevo" })).toThrow(/BREVO_API_KEY/);
    expect(() => parseEnv({ ...valid, MAIL_DRIVER: "brevo", BREVO_API_KEY: "k".repeat(30), MAIL_FROM: "Dental Ecosystem" })).toThrow(/MAIL_FROM/);
    expect(parseEnv({ ...valid, MAIL_DRIVER: "brevo", BREVO_API_KEY: "k".repeat(30), MAIL_FROM: "Dental Ecosystem <no-reply@dental.gr>" }).MAIL_DRIVER).toBe("brevo");
  });

  it("rejects a short auth secret", () => {
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: "short" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("rejects the log mail driver and a non-https URL in production", () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: "production" })).toThrow(/MAIL_DRIVER[\s\S]*BETTER_AUTH_URL|BETTER_AUTH_URL[\s\S]*MAIL_DRIVER/);
  });

  it("turns the Swagger page on in development and off in production unless overridden", () => {
    expect(apiDocsEnabled({ NODE_ENV: "development", API_DOCS_ENABLED: undefined })).toBe(true);
    expect(apiDocsEnabled({ NODE_ENV: "production", API_DOCS_ENABLED: undefined })).toBe(false);
    expect(apiDocsEnabled({ NODE_ENV: "production", API_DOCS_ENABLED: "true" })).toBe(true);
    expect(apiDocsEnabled({ NODE_ENV: "development", API_DOCS_ENABLED: "false" })).toBe(false);
  });
});
