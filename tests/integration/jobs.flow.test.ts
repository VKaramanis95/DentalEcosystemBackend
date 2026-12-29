import { describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";
import { fakeRequest, fakeResponse, testContext } from "../helpers/http";

assertTestDatabase();

const { prisma } = await import("@/platform/database/db");
const { jobsRoute } = await import("@/composition/jobs/jobs.controller");
const { env } = await import("@/platform/config/env");

const withAuth = (authorization: string | undefined, query: Record<string, string> = {}) => {
  const req = fakeRequest({ query });
  return Object.assign(req, { headers: { ...req.headers, ...(authorization ? { authorization } : {}) } });
};

describe("scheduled-job endpoints", () => {
  it("run only with the right CRON_SECRET and report each job", async () => {
    const handler = jobsRoute();
    if (!env.CRON_SECRET) {
      await expect(handler(withAuth("Bearer x"), fakeResponse().res, testContext)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
      return;
    }
    await expect(handler(withAuth(undefined), fakeResponse().res, testContext)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(handler(withAuth(`Bearer ${env.CRON_SECRET}x`), fakeResponse().res, testContext)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(handler(withAuth(`Bearer ${env.CRON_SECRET}`, { now: "not a date" }), fakeResponse().res, testContext)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const { res, result } = fakeResponse();
    await handler(withAuth(`Bearer ${env.CRON_SECRET}`, { now: "2031-06-01T08:05:00+03:00" }), res, testContext);
    expect(result.status).toBe(200);
    expect((result.body as { data: { job: string; ok: boolean }[] }).data.map((item) => [item.job, item.ok])).toEqual([
      ["reminders", true],
      ["day-summaries", true],
      ["review-invites", true],
      ["erase-accounts", true],
      ["notification-emails", true],
    ]);

    const one = fakeResponse();
    await jobsRoute(["reminders"])(withAuth(`Bearer ${env.CRON_SECRET}`), one.res, testContext);
    expect((one.result.body as { data: { job: string }[] }).data.map((item) => item.job)).toEqual(["reminders"]);
    await prisma.$disconnect();
  });
});
