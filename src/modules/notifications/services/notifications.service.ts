import type { DbClient } from "@/platform/database/transaction";
import { MailRejectedError, type Mailer } from "@/platform/utils/mailer";
import { isLocale } from "@/platform/i18n/locale";
import { logger } from "@/platform/utils/logger";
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
  /**
   * Send the emails right after the notifications are made (30 Dec 2026), a moment later (`delayMs`, default 1.5 s)
   * so the caller's transaction has been saved. Unset = they wait for `POST /api/v1/jobs/notification-emails`, which
   * also sends anything the instant run could not (provider down, a transaction that took longer).
   */
  instantEmails?: { mailer: Mailer; websiteUrl: string; delayMs?: number } | null;
}

/** A claim older than this belongs to a run that stopped half way; another run may take the email. */
const CLAIM_MINUTES = 10;

export class NotificationsService implements Notifier {
  constructor(private readonly deps: NotificationsServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async toUsers(userIds: readonly string[], event: NotificationEvent, db?: DbClient): Promise<void> {
    const rows = rowsFor(userIds, event);
    await this.deps.notifications.createMany(rows, db);
    if (rows.some((row) => row.emailWanted)) this.scheduleEmails();
  }

  private emailTimer: ReturnType<typeof setTimeout> | null = null;
  /** One run of the email outbox shortly after a change; several notifications in a row share it. */
  private scheduleEmails(): void {
    const instant = this.deps.instantEmails;
    if (!instant || this.emailTimer) return;
    this.emailTimer = setTimeout(() => {
      this.emailTimer = null;
      this.sendPendingEmails(instant.mailer, { enabled: true, websiteUrl: instant.websiteUrl }).catch((error: unknown) =>
        logger.error("notifications.instant_emails_failed", { error }),
      );
    }, instant.delayMs ?? 1500);
    this.emailTimer.unref?.();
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

  // ── Email outbox ─────────────────────────────────────────────────────────

  /**
   * Sends waiting notification emails, oldest first, in each reader's language, and marks them sent. Does nothing
   * unless `enabled` (NOTIFICATION_EMAILS=true). Runs right after each change (instantEmails) and from the jobs
   * endpoint; each email is claimed first, so the two never send the same one.
   * One email failing does not stop the others: a refused address (MailRejectedError) is not tried again, any other
   * failure (provider down, timeout) goes back to the queue for the next run.
   */
  async sendPendingEmails(mailer: Mailer, options: { enabled: boolean; websiteUrl: string; limit?: number }): Promise<number> {
    if (!options.enabled) return 0;
    const now = this.now();
    const pending = await this.deps.notifications.claimEmails(options.limit ?? 100, now, new Date(now.getTime() - CLAIM_MINUTES * 60_000));
    const sent: string[] = [];
    const failed: string[] = [];
    for (const item of pending) {
      const locale = isLocale(item.locale) ? item.locale : "el";
      const { subject, text } = renderEmail(item.type, item.data, item.link, options.websiteUrl, item.name, locale);
      try {
        await mailer.send({ to: item.email, subject, text });
        sent.push(item.id);
      } catch (error) {
        const refused = error instanceof MailRejectedError;
        logger.warn(refused ? "notifications.email_refused" : "notifications.email_failed", { notificationId: item.id, error: error instanceof Error ? error.message : String(error) });
        (refused ? sent : failed).push(item.id);
      }
    }
    await this.deps.notifications.markEmailed(sent, this.now());
    await this.deps.notifications.releaseEmails(failed);
    return sent.length;
  }
}
