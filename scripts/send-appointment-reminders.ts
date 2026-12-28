import "dotenv/config";
import { appointmentsService } from "@/modules/appointments";
import { disconnectDatabase } from "@/platform/database/db";

/**
 * Reminds patients of their confirmed appointments: 24 hours and 2 hours before (each once). The reminder appears in
 * the patient's notifications at once; its email goes out with `npm run notifications:send-emails` (or `jobs:run`).
 * Run it every 5 minutes on the server (a scheduled task or cron). Safe to run as often as you like.
 *
 *   npm run appointments:send-reminders
 *   npm run appointments:send-reminders -- --dry-run                       (only list what would be sent)
 *   npm run appointments:send-reminders -- --now 2027-01-11T08:00:00Z      (as if it were then, for testing)
 */
function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const nowText = option("now");
  const now = nowText ? new Date(nowText) : undefined;
  if (now && Number.isNaN(now.getTime())) throw new Error("--now must be a date and time, e.g. 2027-01-11T08:00:00Z");
  if (now && !dryRun && process.env.NODE_ENV === "production") throw new Error("--now is for testing; it does not run in production.");

  const sent = await appointmentsService.sendReminders({ now, dryRun });
  const time = (date: Date) => new Intl.DateTimeFormat("el-GR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Athens" }).format(date);
  for (const item of sent) console.log(`${dryRun ? "would remind" : "reminded"} ${item.kind === "DAY" ? "24h" : "2h "} · appointment ${item.appointmentId} · ${time(item.startsAt)}`);
  console.log(`${dryRun ? "Reminders due" : "Reminders sent"}: ${sent.length}`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
