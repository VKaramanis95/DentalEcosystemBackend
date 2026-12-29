import { timingSafeEqual } from "node:crypto";
import type { NextApiRequest } from "next";
import { env } from "@/platform/config/env";
import { ServiceUnavailableError, UnauthorizedError, ValidationError } from "@/platform/errors/app.errors";
import { sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { JOB_NAMES, runJobs, type JobName } from "./jobs.service";

/** The request carries `Authorization: Bearer <CRON_SECRET>` (compared in constant time). */
function assertScheduler(req: NextApiRequest): void {
  const secret = env.CRON_SECRET;
  if (!secret) throw new ServiceUnavailableError("Scheduled jobs over HTTP are off: set CRON_SECRET.");
  const given = Buffer.from(String(req.headers.authorization ?? ""));
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new UnauthorizedError();
}

/** `?now=` (ISO time) runs a job as if it were then; for testing, refused in production. */
function readNow(req: NextApiRequest): Date | undefined {
  const text = typeof req.query.now === "string" ? req.query.now : undefined;
  if (!text) return undefined;
  if (env.NODE_ENV === "production") throw new ValidationError("`now` is for testing; it is not accepted in production.");
  const now = new Date(text);
  if (Number.isNaN(now.getTime())) throw new ValidationError("`now` must be a date and time, e.g. 2027-01-12T07:05:00+02:00.");
  return now;
}

/**
 * GET or POST /api/v1/jobs/{job} (and /api/v1/jobs/run for all of them, in order) – for a scheduler, every 5 minutes.
 * Returns 200 { data: JobResult[] } even when a job failed (its `ok` is false; details in the log), so one failing job
 * does not make the scheduler retry the others. Errors: 401 wrong or missing secret, 503 CRON_SECRET not set.
 */
export function jobsRoute(names: readonly JobName[] = JOB_NAMES): RouteHandler {
  return async (req, res) => {
    assertScheduler(req);
    sendData(res, 200, await runJobs(names, { now: readNow(req) }));
  };
}
