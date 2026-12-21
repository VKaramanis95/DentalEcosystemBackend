import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";

/** Better Auth sessions. Used to log a user out everywhere (e.g. when suspended or closed). */
export interface SessionsRepository {
  revokeAllForUser(userId: string, db?: DbClient): Promise<number>;
}

export class PrismaSessionsRepository implements SessionsRepository {
  async revokeAllForUser(userId: string, db: DbClient = prisma): Promise<number> {
    const { count } = await db.session.deleteMany({ where: { userId } });
    return count;
  }
}
