import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";

/** The hash of the user's password (Better Auth "credential" account), to confirm it before closing the account. */
export interface PasswordsRepository {
  findHash(userId: string, db?: DbClient): Promise<string | null>;
}

export class PrismaPasswordsRepository implements PasswordsRepository {
  async findHash(userId: string, db: DbClient = prisma): Promise<string | null> {
    const row = await db.account.findFirst({ where: { userId, providerId: "credential" }, select: { password: true } });
    return row?.password ?? null;
  }
}
