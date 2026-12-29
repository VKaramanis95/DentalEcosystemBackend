import { appointmentsService } from "@/modules/appointments";
import { notificationsService } from "@/modules/notifications";
import { eraseClosedAccounts } from "@/composition/account-erasure";
import { env } from "@/platform/config/env";
import { mailer } from "@/platform/utils/mailer";
import { logger } from "@/platform/utils/logger";

/**
 * The scheduled jobs (29 Dec 2026). Each is safe to run as often as you like: it does only what is due at `now` and
 * never twice. They live in composition because together they span several modules. Run them through the
 * /api/v1/jobs/* endpoints (Vercel Cron or any scheduler that calls a URL) or `npm run jobs:run` (cron on a server).
 */
export const JOB_NAMES = ["reminders", "day-summaries", "review-invites", "erase-accounts", "notification-emails"] as const;
export type JobName = (typeof JOB_NAMES)[number];

export interface JobResult {
  job: JobName;
  ok: boolean;
  /** How many items the job handled (reminders sent, accounts erased…); null when it is switched off. */
  count: number | null;
  note?: string;
}

const RUN: Record<JobName, (now?: Date) => Promise<{ count: number | null; note?: string }>> = {
  /** Patients' reminders 24 hours and 2 hours before a confirmed visit. */
  reminders: async (now) => ({ count: (await appointmentsService.sendReminders({ now })).length }),
  /** Dentists' summary of the day's visits, from 07:00 Greek time. */
  "day-summaries": async (now) => ({ count: (await appointmentsService.sendDaySummaries({ now })).length }),
  /** "How was your appointment?" from 10:00 the day after a completed visit. */
  "review-invites": async (now) => ({ count: (await appointmentsService.sendReviewInvites({ now })).length }),
  /** Personal data of accounts closed 30 days ago. */
  "erase-accounts": async (now) => ({ count: (await eraseClosedAccounts({ now })).length }),
  /** The waiting notification emails (when NOTIFICATION_EMAILS=true). */
  "notification-emails": async () =>
    env.NOTIFICATION_EMAILS === "true"
      ? { count: await notificationsService.sendPendingEmails(mailer, { enabled: true, websiteUrl: env.WEBSITE_URL }) }
      : { count: null, note: "off (NOTIFICATION_EMAILS=false)" },
};

/** Runs the given jobs in order (all by default); one failing does not stop the others. */
export async function runJobs(names: readonly JobName[] = JOB_NAMES, options: { now?: Date } = {}): Promise<JobResult[]> {
  const results: JobResult[] = [];
  for (const job of names) {
    try {
      results.push({ job, ok: true, ...(await RUN[job](options.now)) });
    } catch (error) {
      logger.error("jobs.failed", { job, error });
      results.push({ job, ok: false, count: null, note: "failed (see the log)" });
    }
  }
  return results;
}
