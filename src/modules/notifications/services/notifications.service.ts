import type { DbClient } from "@/platform/database/transaction";
import type { Mailer } from "@/platform/utils/mailer";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import { rowsFor, type NotificationEvent, type NotificationRecord } from "../models/notification.model";
import type { NotificationsRepository } from "../repositories/notifications.repository";
import { renderEmail } from "../email/render";

/**
 * What other modules use to notify people. Calls run inside the caller's transaction (pass `db`), so a notification
 * exists exactly when the change it describes does.
 */
export interface Notifier {
  toUsers(userIds: readonly string[], event: NotificationEvent, db?: DbClient): Promise<void>;
  /** Every active staff member with one of these roles (callers pass the roles that hold the needed permission). */
  toStaff(roles: readonly string[], event: NotificationEvent, db?: DbClient, exceptUserId?: string): Promise<void>;
}

export interface NotificationsServiceDeps {
  notifications: NotificationsRepository;
  now?: () => Date;
}

export class NotificationsService implements Notifier {
  constructor(private readonly deps: NotificationsServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async toUsers(userIds: readonly string[], event: NotificationEvent, db?: DbClient): Promise<void> {
    await this.deps.notifications.createMany(rowsFor(userIds, event), db);
  }

  async toStaff(roles: readonly string[], event: NotificationEvent, db?: DbClient, exceptUserId?: string): Promise<void> {
    const staff = (await this.deps.notifications.staffUserIds(roles, db)).filter((id) => id !== exceptUserId);
    await this.toUsers(staff, event, db);
  }

  // ── The signed-in user's own notifications ──────────────────────────────

  async list(userId: string, query: PageRequest & { unreadOnly?: boolean }): Promise<{ items: NotificationRecord[]; meta: PageMeta & { unread: number } }> {
    const [{ items, total }, unread] = await Promise.all([
      this.deps.notifications.list(userId, { unreadOnly: query.unreadOnly ?? false, ...toSkipTake(query) }),
      this.deps.notifications.countUnread(userId),
    ]);
    return { items, meta: { ...buildPageMeta(query, total), unread } };
  }

  unreadCount(userId: string): Promise<number> {
    return this.deps.notifications.countUnread(userId);
  }

  markRead(userId: string, id: string): Promise<boolean> {
    return this.deps.notifications.markRead(userId, id, this.now());
  }

  markAllRead(userId: string): Promise<number> {
    return this.deps.notifications.markAllRead(userId, this.now());
  }

  // ── Email outbox (switched on later, once an email provider exists) ─────

  /**
   * Sends waiting notification emails, oldest first, and marks them sent. Does nothing unless `enabled`
   * (NOTIFICATION_EMAILS=true). Run by `npm run notifications:send-emails`, e.g. every few minutes.
   */
  async sendPendingEmails(mailer: Mailer, options: { enabled: boolean; websiteUrl: string; limit?: number }): Promise<number> {
    if (!options.enabled) return 0;
    const pending = await this.deps.notifications.pendingEmails(options.limit ?? 100);
    const sent: string[] = [];
    for (const item of pending) {
      const { subject, text } = renderEmail(item.type, item.data, item.link, options.websiteUrl, item.name);
      await mailer.send({ to: item.email, subject, text });
      sent.push(item.id);
    }
    await this.deps.notifications.markEmailed(sent, this.now());
    return sent.length;
  }
}
