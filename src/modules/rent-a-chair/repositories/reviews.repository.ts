import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import type { NewReviewProps, RatingSummary, ReviewProps, ReviewSubject } from "../models/review.model";

/** The only place that reads and writes rental ratings through Prisma. */
export interface ReviewsRepository {
  create(props: NewReviewProps, db?: DbClient): Promise<ReviewProps>;
  listForRentals(rentalIds: string[], db?: DbClient): Promise<ReviewProps[]>;
  /** Shows every rating of the rental from now on (the second side has rated). */
  makeVisible(rentalId: string, now: Date, db?: DbClient): Promise<void>;
  /** Average and count of the visible ratings each person received in that role. */
  ratings(subjectIds: string[], role: ReviewSubject, now: Date, db?: DbClient): Promise<Map<string, RatingSummary>>;
}

const toReview = (row: Omit<ReviewProps, "subjectRole"> & { subjectRole: string }): ReviewProps => ({ ...row, subjectRole: row.subjectRole as ReviewSubject });

export class PrismaReviewsRepository implements ReviewsRepository {
  async create(props: NewReviewProps, db: DbClient = prisma): Promise<ReviewProps> {
    return toReview(await db.rentalReview.create({ data: props }));
  }

  async listForRentals(rentalIds: string[], db: DbClient = prisma): Promise<ReviewProps[]> {
    if (!rentalIds.length) return [];
    const rows = await db.rentalReview.findMany({ where: { rentalId: { in: rentalIds } }, orderBy: { createdAt: "asc" } });
    return rows.map(toReview);
  }

  async makeVisible(rentalId: string, now: Date, db: DbClient = prisma): Promise<void> {
    await db.rentalReview.updateMany({ where: { rentalId, visibleAt: { gt: now } }, data: { visibleAt: now } });
  }

  async ratings(subjectIds: string[], role: ReviewSubject, now: Date, db: DbClient = prisma): Promise<Map<string, RatingSummary>> {
    const ids = [...new Set(subjectIds)];
    if (!ids.length) return new Map();
    const groups = await db.rentalReview.groupBy({
      by: ["subjectId"],
      where: { subjectId: { in: ids }, subjectRole: role, visibleAt: { lte: now } },
      _avg: { stars: true },
      _count: { _all: true },
    });
    return new Map(groups.map((group) => [group.subjectId, { average: group._avg.stars === null ? null : Math.round(group._avg.stars * 10) / 10, count: group._count._all }]));
  }
}
