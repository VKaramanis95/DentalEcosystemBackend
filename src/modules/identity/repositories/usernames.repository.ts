import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import { PublicUsername, type UsernameState } from "../models/username.model";

/** The only place that reads and writes public usernames through Prisma. */

export interface UsernamesRepository {
  findByUserId(userId: string, db?: DbClient): Promise<PublicUsername | null>;
  /** Whether another account has this name, requested or approved (compares normalized forms). */
  isTaken(normalized: string, exceptUserId: string, db?: DbClient): Promise<boolean>;
  save(username: PublicUsername, db?: DbClient): Promise<void>;
}

const SELECT = {
  userId: true, username: true, normalized: true, state: true, submittedAt: true, reviewedAt: true, reviewedById: true,
  rejectionReason: true, approvedUsername: true, approvedNormalized: true,
} as const;

type Row = Omit<Parameters<typeof PublicUsername.fromPersistence>[0], "state"> & { state: string };
const toModel = (row: Row): PublicUsername => PublicUsername.fromPersistence({ ...row, state: row.state as UsernameState });

export class PrismaUsernamesRepository implements UsernamesRepository {
  async findByUserId(userId: string, db: DbClient = prisma): Promise<PublicUsername | null> {
    const row = await db.publicUsername.findUnique({ where: { userId }, select: SELECT });
    return row ? toModel(row) : null;
  }

  async isTaken(normalized: string, exceptUserId: string, db: DbClient = prisma): Promise<boolean> {
    const row = await db.publicUsername.findFirst({
      where: { userId: { not: exceptUserId }, OR: [{ normalized }, { approvedNormalized: normalized }] },
      select: { userId: true },
    });
    return row !== null;
  }

  async save(username: PublicUsername, db: DbClient = prisma): Promise<void> {
    const { userId, ...data } = username.toSnapshot();
    await db.publicUsername.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }
}
