import { PrismaNotificationsRepository } from "./repositories/notifications.repository";
import { NotificationsService } from "./services/notifications.service";

export const notificationsService = new NotificationsService({ notifications: new PrismaNotificationsRepository() });
