import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import { Licence, type LicenceProps, type LicenceStatus } from "../models/licence.model";
import type { AccountType } from "@/modules/identity";

/** The only place that reads and writes professional licences through Prisma. */

/** The account a licence belongs to, as a verification admin sees it in the review list. */
export interface LicenceOwnerSummary {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string;
  email: string;
  accountType: AccountType | null;
}

export interface LicenceForReview {
  licence: Licence;
  owner: LicenceOwnerSummary;
}

export interface LicenceReviewQuery {
  status?: LicenceStatus;
  skip: number;
  take: number;
}

export interface LicencesRepository {
  /** The newest submission of a user, or null when they never submitted one. */
  findCurrentForUser(userId: string, db?: DbClient): Promise<Licence | null>;
  findById(id: string, db?: DbClient): Promise<Licence | null>;
  create(data: Omit<LicenceProps, "id" | "createdAt" | "updatedAt">, db?: DbClient): Promise<Licence>;
  /** Saves the fields the Licence model is allowed to change. */
  save(licence: Licence, db?: DbClient): Promise<void>;
  /** Oldest submissions first, so the review queue is worked in order. */
  listForReview(query: LicenceReviewQuery, db?: DbClient): Promise<{ items: LicenceForReview[]; total: number }>;
}

const LICENCE_SELECT = {
  id: true,
  userId: true,
  registrationNumber: true,
  issuingBody: true,
  country: true,
  status: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedById: true,
  rejectionReason: true,
  createdAt: true,
  updatedAt: true,
} as const;

type LicenceRow = Omit<LicenceProps, "status"> & { status: string };
const toModel = (row: LicenceRow): Licence => Licence.fromPersistence({ ...row, status: row.status as LicenceStatus });

export class PrismaLicencesRepository implements LicencesRepository {
  async findCurrentForUser(userId: string, db: DbClient = prisma): Promise<Licence | null> {
    const row = await db.professionalLicence.findFirst({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: LICENCE_SELECT,
    });
    return row ? toModel(row) : null;
  }

  async findById(id: string, db: DbClient = prisma): Promise<Licence | null> {
    const row = await db.professionalLicence.findUnique({ where: { id }, select: LICENCE_SELECT });
    return row ? toModel(row) : null;
  }

  async create(data: Omit<LicenceProps, "id" | "createdAt" | "updatedAt">, db: DbClient = prisma): Promise<Licence> {
    const row = await db.professionalLicence.create({ data, select: LICENCE_SELECT });
    return toModel(row);
  }

  async save(licence: Licence, db: DbClient = prisma): Promise<void> {
    const state = licence.toSnapshot();
    await db.professionalLicence.update({
      where: { id: state.id },
      data: {
        registrationNumber: state.registrationNumber,
        issuingBody: state.issuingBody,
        country: state.country,
        status: state.status,
        submittedAt: state.submittedAt,
        reviewedAt: state.reviewedAt,
        reviewedById: state.reviewedById,
        rejectionReason: state.rejectionReason,
      },
    });
  }

  // Read-only identity projection for this authorized list.
  async listForReview({ status, skip, take }: LicenceReviewQuery, db: DbClient = prisma): Promise<{ items: LicenceForReview[]; total: number }> {
    const where = status ? { status } : {};
    const [rows, total] = await Promise.all([
      db.professionalLicence.findMany({
        where,
        orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
        skip,
        take,
        select: {
          ...LICENCE_SELECT,
          user: { select: { id: true, firstName: true, lastName: true, name: true, email: true, accountType: true } },
        },
      }),
      db.professionalLicence.count({ where }),
    ]);
    return {
      items: rows.map(({ user, ...row }) => ({ licence: toModel(row), owner: user })),
      total,
    };
  }
}
