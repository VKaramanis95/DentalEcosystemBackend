import "dotenv/config";
import { JOB_NAMES, runJobs, type JobName } from "@/composition/jobs/jobs.service";
import { disconnectDatabase } from "@/platform/database/db";

/**
 * The same scheduled jobs as the /api/v1/jobs/* endpoints, from the command line (cron on a server, or by hand).
 * Schedule every 5 minutes. Each job is safe to repeat; one failing does not stop the others.
 *
 *   npm run jobs:run                                         (all, in order)
 *   npm run jobs:run -- --job reminders                      (one: reminders, day-summaries, review-invites, erase-accounts, notification-emails)
 *   npm run jobs:run -- --now 2027-01-12T07:05:00+02:00      (as if it were then, for testing; not in production)
 */
function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const nowText = option("now");
  const now = nowText ? new Date(nowText) : undefined;
  if (now && Number.isNaN(now.getTime())) throw new Error("--now must be a date and time, e.g. 2027-01-12T07:05:00+02:00");
  if (now && process.env.NODE_ENV === "production") throw new Error("--now is for testing; it does not run in production.");
  const job = option("job");
  if (job && !JOB_NAMES.includes(job as JobName)) throw new Error(`--job must be one of: ${JOB_NAMES.join(", ")}`);

  const results = await runJobs(job ? [job as JobName] : JOB_NAMES, { now });
  for (const result of results) console.log(`${result.job}: ${result.ok ? (result.note ?? result.count) : result.note}`);
  if (results.some((result) => !result.ok)) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
