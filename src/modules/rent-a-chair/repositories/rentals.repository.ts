import type { LocationSummary, OpeningDay, OrganizationSummary } from "@/modules/practices";
import type { Page } from "@/platform/validation/pagination";
import { PrismaJson, prisma, type InputJsonValue, type JsonValue } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import { ChairRental, type NewRentalProps, type RentalProps, type RentalSide, type RentalStatus } from "../models/rental.model";
import type { ChairRateUnit } from "../models/chair.model";

/** The only place that reads and writes chair rentals through Prisma. */

/** A person on either side of a rental. Name and email are shown to the other side only after acceptance. */
export interface RentalParty {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string;
  email: string;
  /** Approved public username, or null. */
  username: string | null;
  verificationStatus: string;
}

/** A rental with what both sides may need to see; the DTO decides what each side gets. */
export interface RentalView {
  rental: ChairRental;
  chair: { id: string; code: string };
  /** The owner lets renters of this chair appear in "Find a dentist". */
  rentersInDirectory: boolean;
  location: LocationSummary;
  organization: OrganizationSummary;
  /** Active owners of the clinic, oldest first. */
  owners: RentalParty[];
  renter: RentalParty;
}

export interface RentalListQuery {
  renterId?: string;
  /** Rentals of chairs at clinics this user owns. */
  ownerId?: string;
  statuses?: RentalStatus[];
  chairId?: string;
  skip: number;
  take: number;
}

export interface RentalsRepository {
  create(props: NewRentalProps, db?: DbClient): Promise<ChairRental>;
  save(rental: ChairRental, db?: DbClient): Promise<void>;
  findById(id: string, db?: DbClient): Promise<ChairRental | null>;
  findView(id: string, db?: DbClient): Promise<RentalView | null>;
  list(query: RentalListQuery, db?: DbClient): Promise<Page<RentalView>>;
  /** Locks the chair row until the transaction ends, so two acceptances for one chair run one after the other. */
  lockChair(chairId: string, db: DbClient): Promise<void>;
  /** Rentals of the chair with one of these statuses whose period overlaps [startsAt, endsAt). */
  findOverlapping(chairId: string, startsAt: Date, endsAt: Date, statuses: RentalStatus[], db?: DbClient): Promise<ChairRental[]>;
  /** Waiting requests and accepted rentals not ended yet where the user is the renter or owns the chair's clinic. */
  openForUser(userId: string, now: Date, db?: DbClient): Promise<ChairRental[]>;
  /** Stores EXPIRED on waiting requests that have started. */
  expireStale(now: Date, db?: DbClient): Promise<number>;
  /** Cancellations this person made on this side since the given moment. */
  countCancellations(userId: string, side: RentalSide, since: Date, db?: DbClient): Promise<number>;
  createBlock(block: { userId: string; side: RentalSide; until: Date; rentalId: string }, db?: DbClient): Promise<void>;
  /** The latest end of a block in force for this person on this side, or null. */
  blockedUntil(userId: string, side: RentalSide, now: Date, db?: DbClient): Promise<Date | null>;
  /** Everyone blocked on this side right now. */
  blockedUserIds(side: RentalSide, now: Date, db?: DbClient): Promise<Set<string>>;
  /** Accepted rentals not ended yet and requests still waiting, for one chair or every chair at an address. */
  countActive(scope: { chairId?: string; locationId?: string }, now: Date, db?: DbClient): Promise<number>;
}

const PARTY_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  name: true,
  email: true,
  verificationStatus: true,
  publicUsername: { select: { approvedUsername: true } },
} as const;

const LOCATION_SELECT = {
  id: true, organizationId: true, label: true, addressLine1: true, addressLine2: true, postalCode: true, municipality: true, countryCode: true,
  timezone: true, phone: true, chairCount: true, active: true, deactivatedAt: true, reviewState: true, submittedAt: true, reviewedAt: true,
  reviewedById: true, rejectionReason: true, createdAt: true, updatedAt: true,
} as const;

// Read-only projection across practices and identity, so both sides of a rental can be shown in one query.
const VIEW_SELECT = {
  id: true, chairId: true, renterId: true, unit: true, startsAt: true, endsAt: true, quantity: true, rateVersionId: true,
  workWeek: true,
  unitPriceMinor: true, totalMinor: true, commissionBasisPoints: true, commissionMinor: true, currency: true, taxIncluded: true, message: true, status: true, declineReason: true,
  autoDeclined: true, requestedAt: true, decidedAt: true, decidedById: true,
  cancelledAt: true, cancelledById: true, cancelledSide: true, cancelReason: true, shownInDirectory: true,
  renter: { select: PARTY_SELECT },
  chair: {
    select: {
      id: true,
      code: true,
      listing: { select: { rentersInDirectory: true } },
      location: {
        select: {
          ...LOCATION_SELECT,
          organization: {
            select: {
              id: true,
              publicName: true,
              publicNameLatin: true,
              legalName: true,
              memberships: {
                where: { role: "OWNER" as const, status: "ACTIVE" as const },
                orderBy: { createdAt: "asc" as const },
                select: { user: { select: PARTY_SELECT } },
              },
            },
          },
        },
      },
    },
  },
} as const;

type RentalRow = Omit<RentalProps, "unit" | "status" | "currency" | "cancelledSide" | "workWeek"> & {
  unit: string;
  status: string;
  currency: string;
  cancelledSide: string | null;
  workWeek: JsonValue | null;
};
type PartyRow = Omit<RentalParty, "username" | "verificationStatus"> & { verificationStatus: string; publicUsername: { approvedUsername: string | null } | null };

const toRental = (row: RentalRow): ChairRental =>
  ChairRental.fromPersistence({
    ...row,
    unit: row.unit as ChairRateUnit,
    status: row.status as RentalStatus,
    currency: "EUR",
    cancelledSide: row.cancelledSide as RentalSide | null,
    workWeek: (row.workWeek as OpeningDay[] | null) ?? null,
  });

const toParty = ({ publicUsername, ...person }: PartyRow): RentalParty => ({ ...person, username: publicUsername?.approvedUsername ?? null });

const RENTAL_FIELDS = {
  id: true, chairId: true, renterId: true, unit: true, startsAt: true, endsAt: true, quantity: true, rateVersionId: true,
  workWeek: true,
  unitPriceMinor: true, totalMinor: true, commissionBasisPoints: true, commissionMinor: true, currency: true, taxIncluded: true, message: true, status: true, declineReason: true,
  autoDeclined: true, requestedAt: true, decidedAt: true, decidedById: true,
  cancelledAt: true, cancelledById: true, cancelledSide: true, cancelReason: true, shownInDirectory: true,
} as const;

type ViewRow = RentalRow & {
  renter: PartyRow;
  chair: {
    id: string;
    code: string;
    listing: { rentersInDirectory: boolean } | null;
    location: LocationSummary & { organization: OrganizationSummary & { memberships: { user: PartyRow }[] } };
  };
};

function toView({ renter, chair, ...row }: ViewRow): RentalView {
  const { organization, ...location } = chair.location;
  const { memberships, ...org } = organization;
  return {
    rental: toRental(row),
    chair: { id: chair.id, code: chair.code },
    rentersInDirectory: chair.listing?.rentersInDirectory ?? false,
    location,
    organization: org,
    owners: memberships.map((membership) => toParty(membership.user)),
    renter: toParty(renter),
  };
}

export class PrismaRentalsRepository implements RentalsRepository {
  async create(props: NewRentalProps, db: DbClient = prisma): Promise<ChairRental> {
    const row = await db.chairRental.create({ data: { ...props, workWeek: props.workWeek ? (props.workWeek as unknown as InputJsonValue) : PrismaJson.DbNull }, select: RENTAL_FIELDS });
    return toRental(row);
  }

  async save(rental: ChairRental, db: DbClient = prisma): Promise<void> {
    const { id, status, declineReason, autoDeclined, decidedAt, decidedById, cancelledAt, cancelledById, cancelledSide, cancelReason, shownInDirectory } = rental.toSnapshot();
    await db.chairRental.update({
      where: { id },
      data: { status, declineReason, autoDeclined, decidedAt, decidedById, cancelledAt, cancelledById, cancelledSide, cancelReason, shownInDirectory },
    });
  }

  async findById(id: string, db: DbClient = prisma): Promise<ChairRental | null> {
    const row = await db.chairRental.findUnique({ where: { id }, select: RENTAL_FIELDS });
    return row ? toRental(row) : null;
  }

  async findView(id: string, db: DbClient = prisma): Promise<RentalView | null> {
    const row = await db.chairRental.findUnique({ where: { id }, select: VIEW_SELECT });
    return row ? toView(row as unknown as ViewRow) : null;
  }

  async list({ renterId, ownerId, statuses, chairId, skip, take }: RentalListQuery, db: DbClient = prisma): Promise<Page<RentalView>> {
    const where = {
      ...(renterId ? { renterId } : {}),
      ...(chairId ? { chairId } : {}),
      ...(statuses?.length ? { status: { in: statuses } } : {}),
      ...(ownerId
        ? { chair: { location: { organization: { memberships: { some: { userId: ownerId, role: "OWNER" as const, status: "ACTIVE" as const } } } } } }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.chairRental.findMany({ where, orderBy: [{ startsAt: "asc" }, { id: "asc" }], skip, take, select: VIEW_SELECT }),
      db.chairRental.count({ where }),
    ]);
    return { items: rows.map((row) => toView(row as unknown as ViewRow)), total };
  }

  async lockChair(chairId: string, db: DbClient): Promise<void> {
    await db.$queryRaw`SELECT "id" FROM "chair_resources" WHERE "id" = ${chairId} FOR UPDATE`;
  }

  async openForUser(userId: string, now: Date, db: DbClient = prisma): Promise<ChairRental[]> {
    const rows = await db.chairRental.findMany({
      where: {
        status: { in: ["PENDING", "ACCEPTED"] },
        endsAt: { gt: now },
        OR: [
          { renterId: userId },
          { chair: { location: { organization: { memberships: { some: { userId, role: "OWNER" as const, status: "ACTIVE" as const } } } } } },
        ],
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      select: RENTAL_FIELDS,
    });
    return rows.map(toRental);
  }

  async findOverlapping(chairId: string, startsAt: Date, endsAt: Date, statuses: RentalStatus[], db: DbClient = prisma): Promise<ChairRental[]> {
    const rows = await db.chairRental.findMany({
      where: { chairId, status: { in: statuses }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
      select: RENTAL_FIELDS,
    });
    return rows.map(toRental);
  }

  async expireStale(now: Date, db: DbClient = prisma): Promise<number> {
    const { count } = await db.chairRental.updateMany({ where: { status: "PENDING", startsAt: { lte: now } }, data: { status: "EXPIRED" } });
    return count;
  }

  async countActive({ chairId, locationId }: { chairId?: string; locationId?: string }, now: Date, db: DbClient = prisma): Promise<number> {
    return db.chairRental.count({
      where: {
        OR: [{ status: "ACCEPTED" as const, endsAt: { gt: now } }, { status: "PENDING" as const, startsAt: { gt: now } }],
        ...(chairId ? { chairId } : {}),
        ...(locationId ? { chair: { locationId } } : {}),
      },
    });
  }

  async countCancellations(userId: string, side: RentalSide, since: Date, db: DbClient = prisma): Promise<number> {
    return db.chairRental.count({ where: { cancelledById: userId, cancelledSide: side, cancelledAt: { gte: since } } });
  }

  async createBlock(block: { userId: string; side: RentalSide; until: Date; rentalId: string }, db: DbClient = prisma): Promise<void> {
    await db.rentalBlock.create({ data: block });
  }

  async blockedUntil(userId: string, side: RentalSide, now: Date, db: DbClient = prisma): Promise<Date | null> {
    const block = await db.rentalBlock.findFirst({ where: { userId, side, until: { gt: now } }, orderBy: { until: "desc" }, select: { until: true } });
    return block?.until ?? null;
  }

  async blockedUserIds(side: RentalSide, now: Date, db: DbClient = prisma): Promise<Set<string>> {
    const rows = await db.rentalBlock.findMany({ where: { side, until: { gt: now } }, select: { userId: true }, distinct: ["userId"] });
    return new Set(rows.map((row) => row.userId));
  }
}
