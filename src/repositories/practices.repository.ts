import { prisma } from "@/lib/db";
import type { DbClient } from "@/lib/transaction";
import {
  Location,
  PracticeLink,
  type LocationProps,
  type NewLocationValues,
  type NewPracticeLinkValues,
  type PracticeApprovalState,
  type PracticeLinkProps,
  type PremisesReviewState,
} from "@/models/practice.model";

/** The only place that reads and writes clinics, their addresses and dentists' practice links through Prisma. */

export interface OrganizationRecord {
  id: string;
  kind: "CLINIC";
  publicName: string;
  legalName: string | null;
  /** Users with an ACTIVE OWNER membership. */
  ownerIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationSummary {
  id: string;
  publicName: string;
  legalName: string | null;
}

export interface PersonSummary {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string;
  email: string;
}

export interface LocationWithOrganization {
  location: Location;
  organization: OrganizationSummary;
}

/** One of the dentist's practices, with whether they own its clinic. */
export interface MyPractice extends LocationWithOrganization {
  link: PracticeLink;
  isOwner: boolean;
}

/** A request (or associate) at a location the owner manages. */
export interface PracticeRequestView extends LocationWithOrganization {
  link: PracticeLink;
  dentist: PersonSummary;
}

export interface LocationReviewItem extends LocationWithOrganization {
  owners: PersonSummary[];
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface PracticesRepository {
  /** Creates the clinic, the creator's OWNER membership, the first address and the owner's practice link. */
  createClinic(
    input: { publicName: string; legalName: string | null; location: NewLocationValues; ownerId: string; now: Date },
    db?: DbClient,
  ): Promise<{ organization: OrganizationRecord; location: Location }>;
  findOrganization(id: string, db?: DbClient): Promise<OrganizationRecord | null>;
  updateOrganization(id: string, names: { publicName: string; legalName: string | null }, db?: DbClient): Promise<OrganizationRecord>;
  /** Adds another address to the clinic and the acting owner's practice link to it. */
  addLocation(organizationId: string, values: NewLocationValues, ownerId: string, now: Date, db?: DbClient): Promise<Location>;
  findLocation(id: string, db?: DbClient): Promise<Location | null>;
  saveLocation(location: Location, db?: DbClient): Promise<void>;
  /** Approved addresses, matched on clinic name, municipality or postal code. */
  searchApprovedLocations(query: { q?: string; skip: number; take: number }, db?: DbClient): Promise<Page<LocationWithOrganization>>;
  listLocationsForReview(query: { state?: PremisesReviewState; skip: number; take: number }, db?: DbClient): Promise<Page<LocationReviewItem>>;
  findLinkById(id: string, db?: DbClient): Promise<PracticeLink | null>;
  findLink(dentistId: string, locationId: string, db?: DbClient): Promise<PracticeLink | null>;
  createLink(values: NewPracticeLinkValues, db?: DbClient): Promise<PracticeLink>;
  saveLink(link: PracticeLink, db?: DbClient): Promise<void>;
  /** Every practice link of the dentist except withdrawn ones, newest first. */
  listMyPractices(dentistId: string, db?: DbClient): Promise<MyPractice[]>;
  /** Associate requests and associates at locations of clinics the user owns. */
  listRequestsForOwner(ownerId: string, state: PracticeApprovalState | undefined, db?: DbClient): Promise<PracticeRequestView[]>;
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

const ORG_SUMMARY_SELECT = { id: true, publicName: true, legalName: true } as const;
const PERSON_SELECT = { id: true, firstName: true, lastName: true, name: true, email: true } as const;

type LocationRow = Omit<LocationProps, "reviewState"> & { reviewState: string };
type LinkRow = Omit<PracticeLinkProps, "source" | "approvalState"> & { source: string; approvalState: string };

const toLocation = (row: LocationRow): Location => Location.fromPersistence({ ...row, reviewState: row.reviewState as LocationProps["reviewState"] });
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
  legalName: true,
  createdAt: true,
  updatedAt: true,
  memberships: { where: { role: "OWNER", status: "ACTIVE" }, select: { userId: true } },
} as const;

type OrganizationRow = {
  id: string;
  kind: string;
  publicName: string;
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
    input: { publicName: string; legalName: string | null; location: NewLocationValues; ownerId: string; now: Date },
    db: DbClient = prisma,
  ): Promise<{ organization: OrganizationRecord; location: Location }> {
    const organization = await db.organization.create({
      data: {
        kind: "CLINIC",
        publicName: input.publicName,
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

  async updateOrganization(id: string, names: { publicName: string; legalName: string | null }, db: DbClient = prisma): Promise<OrganizationRecord> {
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

  async searchApprovedLocations({ q, skip, take }: { q?: string; skip: number; take: number }, db: DbClient = prisma): Promise<Page<LocationWithOrganization>> {
    const text = q?.trim();
    const where = {
      reviewState: "APPROVED" as const,
      ...(text
        ? {
            OR: [
              { organization: { publicName: { contains: text, mode: "insensitive" as const } } },
              { municipality: { contains: text, mode: "insensitive" as const } },
              { postalCode: { startsWith: text.replace(/\s+/g, "") } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.location.findMany({
        where,
        orderBy: [{ municipality: "asc" }, { id: "asc" }],
        skip,
        take,
        select: { ...LOCATION_SELECT, organization: { select: ORG_SUMMARY_SELECT } },
      }),
      db.location.count({ where }),
    ]);
    return { items: rows.map(({ organization, ...row }) => ({ location: toLocation(row), organization })), total };
  }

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

  async findLinkById(id: string, db: DbClient = prisma): Promise<PracticeLink | null> {
    const row = await db.dentistLocation.findUnique({ where: { id }, select: LINK_SELECT });
    return row ? toLink(row) : null;
  }

  async findLink(dentistId: string, locationId: string, db: DbClient = prisma): Promise<PracticeLink | null> {
    const row = await db.dentistLocation.findUnique({ where: { dentistId_locationId: { dentistId, locationId } }, select: LINK_SELECT });
    return row ? toLink(row) : null;
  }

  async createLink(values: NewPracticeLinkValues, db: DbClient = prisma): Promise<PracticeLink> {
    return toLink(await db.dentistLocation.create({ data: values, select: LINK_SELECT }));
  }

  async saveLink(link: PracticeLink, db: DbClient = prisma): Promise<void> {
    const { id, source, approvalState, requestedAt, decidedAt, decidedById } = link.toSnapshot();
    await db.dentistLocation.update({ where: { id }, data: { source, approvalState, requestedAt, decidedAt, decidedById } });
  }

  async listMyPractices(dentistId: string, db: DbClient = prisma): Promise<MyPractice[]> {
    const rows = await db.dentistLocation.findMany({
      where: { dentistId, approvalState: { not: "WITHDRAWN" } },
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

  async listRequestsForOwner(ownerId: string, state: PracticeApprovalState | undefined, db: DbClient = prisma): Promise<PracticeRequestView[]> {
    const rows = await db.dentistLocation.findMany({
      where: {
        source: { not: "OWNED" },
        approvalState: state ?? { not: "WITHDRAWN" },
        location: { organization: { memberships: { some: { userId: ownerId, role: "OWNER", status: "ACTIVE" } } } },
      },
      orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
      select: {
        ...LINK_SELECT,
        dentist: { select: PERSON_SELECT },
        location: { select: { ...LOCATION_SELECT, organization: { select: ORG_SUMMARY_SELECT } } },
      },
    });
    return rows.map(({ dentist, location: { organization, ...location }, ...link }) => ({
      link: toLink(link),
      dentist,
      location: toLocation(location),
      organization,
    }));
  }
}
