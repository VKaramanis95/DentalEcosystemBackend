import { prisma } from "@/lib/db";
import type { DbClient } from "@/lib/transaction";
import type { AuditEntry } from "@/types/audit.types";

export interface AuditRepository {
  insert(entry: AuditEntry, db?: DbClient): Promise<void>;
}

export class PrismaAuditRepository implements AuditRepository {
  async insert(entry: AuditEntry, db: DbClient = prisma): Promise<void> {
    await db.auditLog.create({
      data: {
        action: entry.action,
        actorUserId: entry.actorUserId ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent ?? null,
        ...(entry.metadata ? { metadata: entry.metadata } : {}),
      },
    });
  }
}
