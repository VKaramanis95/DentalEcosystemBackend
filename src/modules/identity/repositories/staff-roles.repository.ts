import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import type { PlatformRole } from "../models/user.model";

/** Staff role assignments. Revoking keeps the row (history) and sets revokedAt. */
export interface StaffRolesRepository {
  hasActiveRole(userId: string, role: PlatformRole, db?: DbClient): Promise<boolean>;
  assign(userId: string, role: PlatformRole, assignedById: string | null, db?: DbClient): Promise<void>;
  /** Returns how many active assignments were revoked (0 when the user did not hold the role). */
  revoke(userId: string, role: PlatformRole, now: Date, db?: DbClient): Promise<number>;
}

export class PrismaStaffRolesRepository implements StaffRolesRepository {
  async hasActiveRole(userId: string, role: PlatformRole, db: DbClient = prisma): Promise<boolean> {
    const existing = await db.platformRoleAssignment.findFirst({
      where: { userId, role, revokedAt: null },
      select: { id: true },
    });
    return existing !== null;
  }

  async assign(userId: string, role: PlatformRole, assignedById: string | null, db: DbClient = prisma): Promise<void> {
    await db.platformRoleAssignment.create({ data: { userId, role, assignedById } });
  }

  async revoke(userId: string, role: PlatformRole, now: Date, db: DbClient = prisma): Promise<number> {
    const { count } = await db.platformRoleAssignment.updateMany({
      where: { userId, role, revokedAt: null },
      data: { revokedAt: now },
    });
    return count;
  }
}
