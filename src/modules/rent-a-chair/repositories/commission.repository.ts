import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import type { CommissionRate } from "../models/commission.model";

/** The only place that reads and writes the platform's commission through Prisma. */
export interface CommissionRepository {
  /** The rate in effect at `now`; null if none was ever set (then the commission is 0). */
  current(now: Date, db?: DbClient): Promise<CommissionRate | null>;
  /** Every change, newest first. */
  history(limit: number, db?: DbClient): Promise<CommissionRate[]>;
  add(rate: Omit<CommissionRate, "id">, db?: DbClient): Promise<CommissionRate>;
}

const FIELDS = { id: true, basisPoints: true, effectiveFrom: true, setById: true, note: true } as const;

export class PrismaCommissionRepository implements CommissionRepository {
  async current(now: Date, db: DbClient = prisma): Promise<CommissionRate | null> {
    return db.platformCommission.findFirst({ where: { effectiveFrom: { lte: now } }, orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }], select: FIELDS });
  }

  async history(limit: number, db: DbClient = prisma): Promise<CommissionRate[]> {
    return db.platformCommission.findMany({ orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }], take: limit, select: FIELDS });
  }

  async add(rate: Omit<CommissionRate, "id">, db: DbClient = prisma): Promise<CommissionRate> {
    return db.platformCommission.create({ data: rate, select: FIELDS });
  }
}
