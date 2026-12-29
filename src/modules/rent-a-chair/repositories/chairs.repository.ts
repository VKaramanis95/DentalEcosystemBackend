import type { LocationSummary, OpeningDay, OrganizationSummary, PersonSummary } from "@/modules/practices";
import type { Page } from "@/platform/validation/pagination";
import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import {
  ChairListing,
  type ChairFacility,
  type ChairFacilityCode,
  type ChairListingProps,
  type ChairListingState,
  type ChairRateInput,
  type ChairRateVersion,
} from "../models/chair.model";

/** The only place that reads and writes chairs, their listings and price versions through Prisma. */

export interface ChairRecord {
  id: string;
  locationId: string;
  code: string;
  type: "STATION";
  listing: ChairListing;
  /** Every price version, oldest first; `currentRates()` picks the current ones. */
  rateVersions: ChairRateVersion[];
  /** When the chair can be rented (set per chair): every rental, by the hour, day or month, falls inside them. */
  hours: OpeningDay[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ChairReviewItem {
  chair: ChairRecord;
  location: LocationSummary;
  organization: OrganizationSummary;
  owners: PersonSummary[];
}

/** A published chair as other dentists see it: no exact address, owner shown by approved username only. */
export interface PublishedChair {
  chair: ChairRecord;
  /** Approximate area: the municipality of the address. */
  municipality: string;
  /** For the area search only; never sent to other dentists. */
  postalCode: string;
  /** The clinic owner's approved public username, or null (shown as anonymous). */
  hostUsername: string | null;
  /** The first owner's user id (for their host rating; never sent to other dentists). */
  hostId: string | null;
  /** Visible ratings as a host; filled in by the service. */
  hostRating?: { average: number | null; count: number };
  /** Whether the person searching owns this clinic. */
  ownedBySearcher: boolean;
}

export interface PublishedChairQuery {
  /** Every one of these facilities must be offered (included or extra). */
  facilities: ChairFacilityCode[];
  /** Clinics this user owns are left out. */
  excludeOwnerId: string;
  /** Safety cap; area and prices are filtered after reading (accent-insensitive, current price per unit). */
  limit: number;
}

export interface ChairReviewQuery {
  state?: ChairListingState;
  toCheck?: boolean;
  skip: number;
  take: number;
}

export interface NewChair {
  locationId: string;
  code: string;
  listing: Omit<ChairListingProps, "id">;
  rates: ChairRateInput[];
  createdById: string;
  now: Date;
}

export interface ChairsRepository {
  listForLocation(locationId: string, db?: DbClient): Promise<ChairRecord[]>;
  findById(id: string, db?: DbClient): Promise<ChairRecord | null>;
  /** Whether another chair at the address already uses this name. */
  codeTaken(locationId: string, code: string, exceptChairId: string | null, db?: DbClient): Promise<boolean>;
  create(chair: NewChair, db?: DbClient): Promise<ChairRecord>;
  updateCode(chairId: string, code: string, db?: DbClient): Promise<void>;
  /** Saves the listing's content, facilities and state. */
  saveListing(listing: ChairListing, db?: DbClient): Promise<void>;
  addRateVersions(listingId: string, versions: (ChairRateInput & { active: boolean })[], createdById: string, now: Date, db?: DbClient): Promise<void>;
  replaceHours(chairId: string, days: OpeningDay[], db?: DbClient): Promise<void>;
  delete(chairId: string, db?: DbClient): Promise<void>;
  /** PUBLISHED listings at APPROVED addresses, newest first. */
  searchPublished(query: PublishedChairQuery, db?: DbClient): Promise<PublishedChair[]>;
  /** One PUBLISHED listing at an APPROVED address, or null. */
  findPublished(id: string, viewerId: string, db?: DbClient): Promise<PublishedChair | null>;
  /** Oldest first. `toCheck`: published (or old pending) listings not checked by staff since their last change. */
  listForReview(query: ChairReviewQuery, db?: DbClient): Promise<Page<ChairReviewItem>>;
}

const LISTING_SELECT = {
  id: true,
  description: true,
  conditions: true,
  exclusions: true,
  state: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedById: true,
  rejectionReason: true,
  publishedAt: true,
  publishWhenApproved: true,
  rentersInDirectory: true,
  facilities: { select: { code: true, availability: true, extraPriceMinor: true } },
  rates: {
    orderBy: [{ effectiveFrom: "asc" as const }, { id: "asc" as const }],
    select: { id: true, unit: true, active: true, priceMinor: true, currency: true, minimumUnits: true, taxIncluded: true, effectiveFrom: true },
  },
};

const HOURS_SELECT = { orderBy: [{ weekday: "asc" as const }, { slot: "asc" as const }], select: { weekday: true, opensAt: true, closesAt: true } };

const CHAIR_SELECT = {
  id: true,
  locationId: true,
  code: true,
  type: true,
  createdAt: true,
  updatedAt: true,
  listing: { select: LISTING_SELECT },
  // When the chair can be rented: every rental falls inside these hours.
  hours: HOURS_SELECT,
} as const;

const LOCATION_SELECT = {
  id: true, organizationId: true, label: true, addressLine1: true, addressLine2: true, postalCode: true, municipality: true, countryCode: true,
  timezone: true, phone: true, chairCount: true, latitude: true, longitude: true, pinSource: true, active: true, deactivatedAt: true, reviewState: true, submittedAt: true, reviewedAt: true, reviewedById: true, rejectionReason: true, createdAt: true, updatedAt: true,
} as const;

type ListingRow = Omit<ChairListingProps, "state" | "facilities"> & {
  state: string;
  facilities: { code: string; availability: string; extraPriceMinor: number | null }[];
  rates: { id: string; unit: string; active: boolean; priceMinor: number; currency: string; minimumUnits: number; taxIncluded: boolean; effectiveFrom: Date }[];
};
type HourRow = { weekday: number; opensAt: number; closesAt: number };
type ChairRow = {
  id: string;
  locationId: string;
  code: string;
  type: string;
  createdAt: Date;
  updatedAt: Date;
  listing: ListingRow | null;
  hours: HourRow[];
};

function toWeek(rows: HourRow[]): OpeningDay[] {
  const days = new Map<number, OpeningDay>();
  for (const row of rows) {
    const day = days.get(row.weekday) ?? { weekday: row.weekday, intervals: [] };
    day.intervals.push({ opensAt: row.opensAt, closesAt: row.closesAt });
    days.set(row.weekday, day);
  }
  return [...days.values()];
}

function toChair(row: ChairRow): ChairRecord {
  const { rates, facilities, state, ...listing } = row.listing!;
  return {
    id: row.id,
    locationId: row.locationId,
    code: row.code,
    type: "STATION",
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    listing: ChairListing.fromPersistence({ ...listing, state: state as ChairListingState, facilities: facilities as ChairFacility[] }),
    rateVersions: rates.map((rate) => ({ ...rate, unit: rate.unit as ChairRateVersion["unit"], currency: "EUR" })),
    hours: toWeek(row.hours),
  };
}

const facilityRows = (facilities: ChairFacility[]) =>
  facilities.map(({ code, availability, extraPriceMinor }) => ({ code, availability, extraPriceMinor }));

// Read-only exception: approved premises, active owners and their approved public username.
const PUBLIC_SELECT = {
  ...CHAIR_SELECT,
  location: {
    select: {
      municipality: true,
      postalCode: true,
      organization: {
        select: {
          memberships: {
            where: { role: "OWNER", status: "ACTIVE" },
            orderBy: { createdAt: "asc" },
            select: { userId: true, user: { select: { publicUsername: { select: { approvedUsername: true } } } } },
          },
        },
      },
    },
  },
} as const;

type PublicRow = ChairRow & {
  location: { municipality: string; postalCode: string; organization: { memberships: { userId: string; user: { publicUsername: { approvedUsername: string | null } | null } }[] } };
};

function toPublished({ location, ...row }: PublicRow, viewerId: string): PublishedChair {
  const owners = location.organization.memberships;
  return {
    chair: toChair(row),
    municipality: location.municipality,
    postalCode: location.postalCode,
    hostUsername: owners[0]?.user.publicUsername?.approvedUsername ?? null,
    hostId: owners[0]?.userId ?? null,
    ownedBySearcher: owners.some((owner) => owner.userId === viewerId),
  };
}

/** Chairs are shown only while their clinic has an owner who can still use the account (not suspended or closed). */
const USABLE_OWNER = {
  memberships: { some: { role: "OWNER" as const, status: "ACTIVE" as const, user: { status: { notIn: ["SUSPENDED" as const, "CLOSURE_PENDING" as const, "CLOSED" as const, "ANONYMIZED" as const] } } } },
};

const publishedWhere = () => ({
  listing: { is: { state: "PUBLISHED" as const } },
  location: { reviewState: "APPROVED" as const, active: true, organization: USABLE_OWNER },
});

export class PrismaChairsRepository implements ChairsRepository {
  async searchPublished({ facilities, excludeOwnerId, limit }: PublishedChairQuery, db: DbClient = prisma): Promise<PublishedChair[]> {
    const rows = await db.chairResource.findMany({
      where: {
        listing: { is: { state: "PUBLISHED", AND: facilities.map((code) => ({ facilities: { some: { code } } })) } },
        location: {
          reviewState: "APPROVED",
          active: true,
          organization: { AND: [{ memberships: { none: { userId: excludeOwnerId, role: "OWNER", status: "ACTIVE" } } }, USABLE_OWNER] },
        },
      },
      orderBy: [{ listing: { publishedAt: "desc" } }, { id: "asc" }],
      take: limit,
      select: PUBLIC_SELECT,
    });
    return rows.map((row) => toPublished(row as PublicRow, excludeOwnerId));
  }

  async findPublished(id: string, viewerId: string, db: DbClient = prisma): Promise<PublishedChair | null> {
    const row = await db.chairResource.findFirst({ where: { id, ...publishedWhere() }, select: PUBLIC_SELECT });
    return row ? toPublished(row as PublicRow, viewerId) : null;
  }

  async listForLocation(locationId: string, db: DbClient = prisma): Promise<ChairRecord[]> {
    const rows = await db.chairResource.findMany({ where: { locationId }, orderBy: [{ code: "asc" }, { id: "asc" }], select: CHAIR_SELECT });
    return rows.map(toChair);
  }

  async findById(id: string, db: DbClient = prisma): Promise<ChairRecord | null> {
    const row = await db.chairResource.findUnique({ where: { id }, select: CHAIR_SELECT });
    return row ? toChair(row) : null;
  }

  async codeTaken(locationId: string, code: string, exceptChairId: string | null, db: DbClient = prisma): Promise<boolean> {
    const row = await db.chairResource.findFirst({
      where: { locationId, code: { equals: code, mode: "insensitive" }, ...(exceptChairId ? { id: { not: exceptChairId } } : {}) },
      select: { id: true },
    });
    return row !== null;
  }

  async create(chair: NewChair, db: DbClient = prisma): Promise<ChairRecord> {
    const { facilities, ...listing } = chair.listing;
    const row = await db.chairResource.create({
      data: {
        locationId: chair.locationId,
        code: chair.code,
        listing: {
          create: {
            ...listing,
            facilities: { create: facilityRows(facilities) },
            rates: { create: chair.rates.map((rate) => ({ ...rate, active: true, effectiveFrom: chair.now, createdById: chair.createdById })) },
          },
        },
      },
      select: CHAIR_SELECT,
    });
    return toChair(row);
  }

  async updateCode(chairId: string, code: string, db: DbClient = prisma): Promise<void> {
    await db.chairResource.update({ where: { id: chairId }, data: { code } });
  }

  async saveListing(listing: ChairListing, db: DbClient = prisma): Promise<void> {
    const { id, facilities, ...data } = listing.toSnapshot();
    await db.chairListingFacility.deleteMany({ where: { listingId: id } });
    await db.chairListing.update({ where: { id }, data: { ...data, facilities: { create: facilityRows(facilities) } } });
  }

  async addRateVersions(listingId: string, versions: (ChairRateInput & { active: boolean })[], createdById: string, now: Date, db: DbClient = prisma): Promise<void> {
    if (!versions.length) return;
    await db.chairRateVersion.createMany({ data: versions.map((version) => ({ ...version, listingId, effectiveFrom: now, createdById })) });
  }

  async replaceHours(chairId: string, days: OpeningDay[], db: DbClient = prisma): Promise<void> {
    await db.chairHours.deleteMany({ where: { resourceId: chairId } });
    const data = days.flatMap((day) => day.intervals.map((interval, slot) => ({ resourceId: chairId, weekday: day.weekday, slot, ...interval })));
    if (data.length) await db.chairHours.createMany({ data });
  }

  async delete(chairId: string, db: DbClient = prisma): Promise<void> {
    await db.chairResource.delete({ where: { id: chairId } });
  }

  // Read-only staff projection across practices and identity.
  async listForReview({ state, toCheck, skip, take }: ChairReviewQuery, db: DbClient = prisma): Promise<Page<ChairReviewItem>> {
    const where = toCheck
      ? { listing: { is: { OR: [{ state: "PENDING_REVIEW" as const }, { state: "PUBLISHED" as const, reviewedAt: null }] } } }
      : state
        ? { listing: { is: { state } } }
        : {};
    const [rows, total] = await Promise.all([
      db.chairResource.findMany({
        where,
        orderBy: [{ listing: { submittedAt: "asc" } }, { id: "asc" }],
        skip,
        take,
        select: {
          ...CHAIR_SELECT,
          location: {
            select: {
              ...LOCATION_SELECT,
              organization: {
                select: {
                  id: true,
                  publicName: true,
                  legalName: true,
                  memberships: {
                    where: { role: "OWNER", status: "ACTIVE" },
                    select: { user: { select: { id: true, firstName: true, lastName: true, name: true, email: true } } },
                  },
                },
              },
            },
          },
        },
      }),
      db.chairResource.count({ where }),
    ]);
    return {
      items: rows.map(({ location: { organization: { memberships, ...organization }, ...location }, ...chair }) => ({
        chair: toChair(chair),
        location: location,
        organization,
        owners: memberships.map((membership) => membership.user),
      })),
      total,
    };
  }
}
