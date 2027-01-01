import { env } from "@/platform/config/env";
import { mailer } from "@/platform/utils/mailer";
import { PrismaNotificationsRepository } from "./repositories/notifications.repository";
import { NotificationsService } from "./services/notifications.service";

/** With NOTIFICATION_EMAILS=true the emails go out right after each notification (30 Dec 2026). */
export const notificationsService = new NotificationsService({
  notifications: new PrismaNotificationsRepository(),
  instantEmails: env.NOTIFICATION_EMAILS === "true" ? { mailer, websiteUrl: env.WEBSITE_URL } : null,
});
