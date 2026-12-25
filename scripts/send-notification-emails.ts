import "dotenv/config";
import { notificationsService } from "@/modules/notifications";
import { env } from "@/platform/config/env";
import { mailer } from "@/platform/utils/mailer";
import { disconnectDatabase } from "@/platform/database/db";

/**
 * Sends the notification emails waiting in the outbox (important events only), then marks them sent.
 * Does nothing while NOTIFICATION_EMAILS=false – the default until an email provider is chosen.
 * Later: run it every few minutes (a scheduled task or cron).
 *
 *   npm run notifications:send-emails
 */
async function main(): Promise<void> {
  if (env.NOTIFICATION_EMAILS !== "true") {
    console.log("NOTIFICATION_EMAILS is off: notification emails stay in the outbox.");
    return;
  }
  const sent = await notificationsService.sendPendingEmails(mailer, { enabled: true, websiteUrl: env.WEBSITE_URL });
  console.log(`Notification emails sent: ${sent}`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
