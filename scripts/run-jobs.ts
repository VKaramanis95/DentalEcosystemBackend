import "dotenv/config";
import { appointmentsService } from "@/modules/appointments";
import { notificationsService } from "@/modules/notifications";
import { env } from "@/platform/config/env";
import { mailer } from "@/platform/utils/mailer";
import { logger } from "@/platform/utils/logger";
import { disconnectDatabase } from "@/platform/database/db";

/**
 * Everything that must run regularly, in order: appointment reminders, then the waiting notification emails.
 * Schedule this one command every 5 minutes on the server (Windows Task Scheduler or cron). Each part is safe to
 * repeat, and one failing does not stop the other.
 *
 *   npm run jobs:run
 */
async function main(): Promise<void> {
  let failed = false;
  try {
    const reminded = await appointmentsService.sendReminders();
    console.log(`Appointment reminders: ${reminded.length}`);
  } catch (error) {
    failed = true;
    logger.error("jobs.reminders_failed", { error });
  }
  try {
    if (env.NOTIFICATION_EMAILS === "true") {
      const sent = await notificationsService.sendPendingEmails(mailer, { enabled: true, websiteUrl: env.WEBSITE_URL });
      console.log(`Notification emails: ${sent}`);
    } else {
      console.log("Notification emails: off (NOTIFICATION_EMAILS=false)");
    }
  } catch (error) {
    failed = true;
    logger.error("jobs.emails_failed", { error });
  }
  if (failed) process.exitCode = 1;
}

main().finally(() => disconnectDatabase());
