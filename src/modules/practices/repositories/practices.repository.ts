import type { Page } from "@/platform/validation/pagination";
import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import {
  Location,
  PracticeLink,
  type LocationProps,
  type NewLocationValues,
  type PracticeLinkProps,
  type PremisesReviewState,
} from "../models/practice.model";

/** The only place that reads and writes clinics, their addresses and dentists' practice links through Prisma. */

export interface OrganizationRecord {
  id: string;
  kind: "CLINIC";
  publicName: string;
  publicNameLatin?: string | null;
  legalName: string | null;
  /** Users with an ACTIVE OWNER membership. */
  ownerIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

import type { OrganizationSummary, PersonSummary } from "../contracts";
export interface LocationWithOrganization {
  location: Location;
  organization: OrganizationSummary;
}

/** One of the dentist's practices, with whether they own its clinic. */
export interface MyPractice extends LocationWithOrganization {
  link: PracticeLink;
  isOwner: boolean;
}

export interface LocationReviewItem extends LocationWithOrganization {
  owners: PersonSummary[];
}



export interface PracticesRepository {
  /** Creates the clinic, the creator's OWNER membership, the first address and the owner's practice link. */
  createClinic(
    input: { publicName: string; publicNameLatin?: string | null; legalName: string | null; location: NewLocationValues; ownerId: string; now: Date },
    db?: DbClient,
  ): Promise<{ organization: OrganizationRecord; location: Location }>;
  findOrganization(id: string, db?: DbClient): Promise<OrganizationRecord | null>;
  updateOrganization(id: string, names: { publicName: string; publicNameLatin?: string | null; legalName: string | null }, db?: DbClient): Promise<OrganizationRecord>;
  /** Adds another address to the clinic and the acting owner's practice link to it. */
  addLocation(organizationId: string, values: NewLocationValues, ownerId: string, now: Date, db?: DbClient): Promise<Location>;
  findLocation(id: string, db?: DbClient): Promise<Location | null>;
  saveLocation(location: Location, db?: DbClient): Promise<void>;
  /** Stores a point found from the address, unless the address changed or a point was placed meanwhile. */
  savePinIfUnchanged(
    id: string,
    address: Pick<LocationProps, "addressLine1" | "postalCode" | "municipality">,
    pin: { latitude: number; longitude: number; source: "AUTO" | "OWNER" },
    db?: DbClient,
  ): Promise<boolean>;
  /** Every address of the clinic, oldest first. */
  listOrganizationLocations(organizationId: string, db?: DbClient): Promise<Location[]>;
  /** How many chairs are listed at the address. */
  countChairs(locationId: string, db?: DbClient): Promise<number>;
  /** Removes the address with its practice links (its chairs must be gone first). */
  deleteLocation(id: string, db?: DbClient): Promise<void>;
  /** Removes the clinic with its addresses, memberships and practice links. */
  deleteOrganization(id: string, db?: DbClient): Promise<void>;
  listLocationsForReview(query: { state?: PremisesReviewState; skip: number; take: number }, db?: DbClient): Promise<Page<LocationReviewItem>>;
  findLink(dentistId: string, locationId: string, db?: DbClient): Promise<PracticeLink | null>;
  /** The addresses of the dentist's own clinics (OWNED links), newest first. */
  listMyPractices(dentistId: string, db?: DbClient): Promise<MyPractice[]>;
}

const LOCATION_SELECT = {
  id: true,
  organizationId: true,
  label: true,
  addressLine1: true,
  addressLine2: true,
  postalCode: true,
  municipality: true,
  countryCode: true,
  timezone: true,
  phone: true,
  chairCount: true,
  latitude: true,
  longitude: true,
  pinSource: true,
  active: true,
  deactivatedAt: true,
  reviewState: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedById: true,
  rejectionReason: true,
  createdAt: true,
  updatedAt: true,
} as const;

const LINK_SELECT = {
  id: true,
  dentistId: true,
  locationId: true,
  source: true,
  approvalState: true,
  requestedAt: true,
  decidedAt: true,
  decidedById: true,
  createdAt: true,
  updatedAt: true,
} as const;

const ORG_SUMMARY_SELECT = { id: true, publicName: true, publicNameLatin: true, legalName: true } as const;
const PERSON_SELECT = { id: true, firstName: true, lastName: true, name: true, email: true } as const;

type LocationRow = Omit<LocationProps, "reviewState" | "pinSource"> & { reviewState: string; pinSource: string | null };
type LinkRow = Omit<PracticeLinkProps, "source" | "approvalState"> & { source: string; approvalState: string };

const toLocation = (row: LocationRow): Location =>
  Location.fromPersistence({ ...row, reviewState: row.reviewState as LocationProps["reviewState"], pinSource: row.pinSource as LocationProps["pinSource"] });
const toLink = (row: LinkRow): PracticeLink =>
  PracticeLink.fromPersistence({
    ...row,
    source: row.source as PracticeLinkProps["source"],
    approvalState: row.approvalState as PracticeLinkProps["approvalState"],
  });

const ORGANIZATION_SELECT = {
  id: true,
  kind: true,
  publicName: true,
  publicNameLatin: true,
  legalName: true,
  createdAt: true,
  updatedAt: true,
  memberships: { where: { role: "OWNER", status: "ACTIVE" }, select: { userId: true } },
} as const;

type OrganizationRow = {
  id: string;
  kind: string;
  publicName: string;
  publicNameLatin: string | null;
  legalName: string | null;
  createdAt: Date;
  updatedAt: Date;
  memberships: { userId: string }[];
};

const toOrganization = ({ memberships, kind, ...row }: OrganizationRow): OrganizationRecord => ({
  ...row,
  kind: kind as "CLINIC",
  ownerIds: memberships.map((membership) => membership.userId),
});

export class PrismaPracticesRepository implements PracticesRepository {
  async createClinic(
    input: { publicName: string; publicNameLatin?: string | null; legalName: string | null; location: NewLocationValues; ownerId: string; now: Date },
    db: DbClient = prisma,
  ): Promise<{ organization: OrganizationRecord; location: Location }> {
    const organization = await db.organization.create({
      data: {
        kind: "CLINIC",
        publicName: input.publicName,
        publicNameLatin: input.publicNameLatin ?? null,
        legalName: input.legalName,
        createdById: input.ownerId,
        memberships: { create: { userId: input.ownerId, role: "OWNER", status: "ACTIVE" } },
      },
      select: ORGANIZATION_SELECT,
    });
    const location = await this.addLocation(organization.id, input.location, input.ownerId, input.now, db);
    return { organization: toOrganization(organization), location };
  }

  async findOrganization(id: string, db: DbClient = prisma): Promise<OrganizationRecord | null> {
    const row = await db.organization.findUnique({ where: { id }, select: ORGANIZATION_SELECT });
    return row ? toOrganization(row) : null;
  }

  async updateOrganization(id: string, names: { publicName: string; publicNameLatin?: string | null; legalName: string | null }, db: DbClient = prisma): Promise<OrganizationRecord> {
    return toOrganization(await db.organization.update({ where: { id }, data: names, select: ORGANIZATION_SELECT }));
  }

  async addLocation(organizationId: string, values: NewLocationValues, ownerId: string, now: Date, db: DbClient = prisma): Promise<Location> {
    const row = await db.location.create({ data: { ...values, organizationId }, select: LOCATION_SELECT });
    await db.dentistLocation.create({ data: PracticeLink.owned(ownerId, row.id, now) });
    return toLocation(row);
  }

  async findLocation(id: string, db: DbClient = prisma): Promise<Location | null> {
    const row = await db.location.findUnique({ where: { id }, select: LOCATION_SELECT });
    return row ? toLocation(row) : null;
  }

  async saveLocation(location: Location, db: DbClient = prisma): Promise<void> {
    const { id, organizationId: _organizationId, createdAt: _createdAt, updatedAt: _updatedAt, ...data } = location.toSnapshot();
    await db.location.update({ where: { id }, data });
  }

  async savePinIfUnchanged(
    id: string,
    address: Pick<LocationProps, "addressLine1" | "postalCode" | "municipality">,
    pin: { latitude: number; longitude: number; source: "AUTO" | "OWNER" },
    db: DbClient = prisma,
  ): Promise<boolean> {
    const { count } = await db.location.updateMany({
      where: { id, pinSource: null, addressLine1: address.addressLine1, postalCode: address.postalCode, municipality: address.municipality },
      data: { latitude: pin.latitude, longitude: pin.longitude, pinSource: pin.source },
    });
    return count === 1;
  }

  async listOrganizationLocations(organizationId: string, db: DbClient = prisma): Promise<Location[]> {
    const rows = await db.location.findMany({ where: { organizationId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: LOCATION_SELECT });
    return rows.map(toLocation);
  }

  async countChairs(locationId: string, db: DbClient = prisma): Promise<number> {
    return db.chairResource.count({ where: { locationId } });
  }

  async deleteLocation(id: string, db: DbClient = prisma): Promise<void> {
    await db.location.delete({ where: { id } });
  }

  async deleteOrganization(id: string, db: DbClient = prisma): Promise<void> {
    await db.organization.delete({ where: { id } });
  }

  // Read-only identity projection for this authorized list.
  async listLocationsForReview({ state, skip, take }: { state?: PremisesReviewState; skip: number; take: number }, db: DbClient = prisma): Promise<Page<LocationReviewItem>> {
    const where = state ? { reviewState: state } : {};
    const [rows, total] = await Promise.all([
      db.location.findMany({
        where,
        orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
        skip,
        take,
        select: {
          ...LOCATION_SELECT,
          organization: {
            select: {
              ...ORG_SUMMARY_SELECT,
              memberships: { where: { role: "OWNER", status: "ACTIVE" }, select: { user: { select: PERSON_SELECT } } },
            },
          },
        },
      }),
      db.location.count({ where }),
    ]);
    return {
      items: rows.map(({ organization: { memberships, ...organization }, ...row }) => ({
        location: toLocation(row),
        organization,
        owners: memberships.map((membership) => membership.user),
      })),
      total,
    };
  }

  async findLink(dentistId: string, locationId: string, db: DbClient = prisma): Promise<PracticeLink | null> {
    const row = await db.dentistLocation.findUnique({ where: { dentistId_locationId: { dentistId, locationId } }, select: LINK_SELECT });
    return row ? toLink(row) : null;
  }

  async listMyPractices(dentistId: string, db: DbClient = prisma): Promise<MyPractice[]> {
    const rows = await db.dentistLocation.findMany({
      where: { dentistId, source: "OWNED" },
      orderBy: [{ requestedAt: "desc" }, { id: "asc" }],
      select: {
        ...LINK_SELECT,
        location: {
          select: {
            ...LOCATION_SELECT,
            organization: {
              select: { ...ORG_SUMMARY_SELECT, memberships: { where: { userId: dentistId, role: "OWNER", status: "ACTIVE" }, select: { id: true } } },
            },
          },
        },
      },
    });
    return rows.map(({ location: { organization: { memberships, ...organization }, ...location }, ...link }) => ({
      link: toLink(link),
      location: toLocation(location),
      organization,
      isOwner: memberships.length > 0,
    }));
  }
}
