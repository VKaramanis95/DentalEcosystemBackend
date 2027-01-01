import { prisma, type InputJsonValue } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import type { NotificationData, NotificationRecord, NotificationType } from "../models/notification.model";

export interface NewNotification {
  userId: string;
  type: NotificationType;
  data: NotificationData;
  link: string;
  emailWanted: boolean;
}

export interface PendingEmail {
  id: string;
  type: NotificationType;
  data: NotificationData;
  link: string;
  email: string;
  name: string;
  /** The reader's language: "el" or "en" (29 Dec 2026). */
  locale: string;
}

/** The only place that reads and writes notifications through Prisma. */
export interface NotificationsRepository {
  createMany(rows: NewNotification[], db?: DbClient): Promise<void>;
  list(userId: string, query: { unreadOnly: boolean; skip: number; take: number }, db?: DbClient): Promise<{ items: NotificationRecord[]; total: number }>;
  countUnread(userId: string, db?: DbClient): Promise<number>;
  /** Returns whether the notification was the user's (and is now read). */
  markRead(userId: string, id: string, now: Date, db?: DbClient): Promise<boolean>;
  markAllRead(userId: string, now: Date, db?: DbClient): Promise<number>;
  /** Active staff members holding any of these roles. */
  staffUserIds(roles: readonly string[], db?: DbClient): Promise<string[]>;
  /**
   * Claims up to `limit` waiting emails, oldest first, and returns them (30 Dec 2026). Each is claimed with one
   * conditional update, so two runs at the same moment never get the same email. Claims older than `staleBefore`
   * (a run that stopped half way) can be taken again.
   */
  claimEmails(limit: number, now: Date, staleBefore: Date, db?: DbClient): Promise<PendingEmail[]>;
  markEmailed(ids: string[], now: Date, db?: DbClient): Promise<void>;
  /** Gives claimed emails back to the queue (sending failed; the next run tries again). */
  releaseEmails(ids: string[], db?: DbClient): Promise<void>;
}

const FIELDS = { id: true, userId: true, type: true, data: true, link: true, readAt: true, createdAt: true } as const;
type Row = { id: string; userId: string; type: string; data: unknown; link: string; readAt: Date | null; createdAt: Date };
const toRecord = (row: Row): NotificationRecord => ({ ...row, type: row.type as NotificationType, data: (row.data ?? {}) as NotificationData });

export class PrismaNotificationsRepository implements NotificationsRepository {
  async createMany(rows: NewNotification[], db: DbClient = prisma): Promise<void> {
    if (!rows.length) return;
    await db.notification.createMany({ data: rows.map((row) => ({ ...row, data: row.data as InputJsonValue })) });
  }

  async list(userId: string, query: { unreadOnly: boolean; skip: number; take: number }, db: DbClient = prisma) {
    const where = { userId, ...(query.unreadOnly ? { readAt: null } : {}) };
    const [rows, total] = await Promise.all([
      db.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip: query.skip, take: query.take, select: FIELDS }),
      db.notification.count({ where }),
    ]);
    return { items: rows.map(toRecord), total };
  }

  countUnread(userId: string, db: DbClient = prisma): Promise<number> {
    return db.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, id: string, now: Date, db: DbClient = prisma): Promise<boolean> {
    const mine = await db.notification.findFirst({ where: { id, userId }, select: { id: true } });
    if (!mine) return false;
    await db.notification.updateMany({ where: { id, readAt: null }, data: { readAt: now } });
    return true;
  }

  async markAllRead(userId: string, now: Date, db: DbClient = prisma): Promise<number> {
    const { count } = await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: now } });
    return count;
  }

  async staffUserIds(roles: readonly string[], db: DbClient = prisma): Promise<string[]> {
    if (!roles.length) return [];
    const rows = await db.platformRoleAssignment.findMany({
      where: { role: { in: roles as never[] }, revokedAt: null, user: { status: "ACTIVE" } },
      select: { userId: true },
    });
    return [...new Set(rows.map((row) => row.userId))];
  }

  async claimEmails(limit: number, now: Date, staleBefore: Date, db: DbClient = prisma): Promise<PendingEmail[]> {
    const free = { emailWanted: true, emailedAt: null, OR: [{ emailClaimedAt: null }, { emailClaimedAt: { lt: staleBefore } }] };
    const candidates = await db.notification.findMany({ where: free, orderBy: { createdAt: "asc" }, take: limit, select: { id: true } });
    const claimed: string[] = [];
    for (const { id } of candidates) {
      const { count } = await db.notification.updateMany({ where: { id, ...free }, data: { emailClaimedAt: now } });
      if (count === 1) claimed.push(id);
    }
    if (!claimed.length) return [];
    const rows = await db.notification.findMany({
      where: { id: { in: claimed } },
      orderBy: { createdAt: "asc" },
      select: { id: true, type: true, data: true, link: true, user: { select: { email: true, name: true, locale: true } } },
    });
    return rows.map((row) => ({ id: row.id, type: row.type as NotificationType, data: (row.data ?? {}) as NotificationData, link: row.link, email: row.user.email, name: row.user.name, locale: row.user.locale }));
  }

  async markEmailed(ids: string[], now: Date, db: DbClient = prisma): Promise<void> {
    if (ids.length) await db.notification.updateMany({ where: { id: { in: ids } }, data: { emailedAt: now, emailClaimedAt: null } });
  }

  async releaseEmails(ids: string[], db: DbClient = prisma): Promise<void> {
    if (ids.length) await db.notification.updateMany({ where: { id: { in: ids }, emailedAt: null }, data: { emailClaimedAt: null } });
  }
}
