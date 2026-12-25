import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import type { OpeningDay, PriceVisibility, ServiceCode } from "@/modules/practices";
import { MAX_MAP_PINS, foldText, type DirectoryDentist, type DirectoryLocation, type DirectoryProfile, type DirectoryService } from "../models/directory.model";

/** Read-only queries behind "Find a dentist". The only place that reads the directory through Prisma. */

export interface DirectoryFilters {
  /** Dentist or clinic name, as typed (accents and case do not matter). */
  q?: string;
  area?: { postalCodePrefix: string } | { municipality: string } | null;
  specialty?: string;
  service?: ServiceCode;
  language?: string;
}

export interface MapPin {
  dentistId: string;
  displayName: string;
  specialty: string;
  locationId: string;
  clinicName: string;
  municipality: string;
  latitude: number;
  longitude: number;
}

export interface DirectoryRepository {
  search(filters: DirectoryFilters, page: { skip: number; take: number }, db?: DbClient): Promise<{ items: DirectoryDentist[]; total: number; pins: MapPin[] }>;
  findDentist(id: string, db?: DbClient): Promise<DirectoryProfile | null>;
  /** Municipalities with listed dentists, for the area filter. */
  areas(db?: DbClient): Promise<{ municipality: string; dentists: number }[]>;
}

/** Approved addresses the owner has not deactivated. */
const PUBLIC_LOCATION = { reviewState: "APPROVED" as const, active: true };
/** A dentist's own clinic address (the only kind of practice for now). */
const OWN_LINK = { source: "OWNED" as const, approvalState: "APPROVED" as const };
const LISTED_DENTIST = { accountType: "DENTIST" as const, verificationStatus: "VERIFIED" as const, status: "ACTIVE" as const };

const LOCATION_FIELDS = {
  id: true, label: true, addressLine1: true, addressLine2: true, postalCode: true, municipality: true, timezone: true,
  latitude: true, longitude: true, organization: { select: { publicName: true } },
} as const;
const SERVICE_FIELDS = { locationId: true, code: true, customName: true, durationMinutes: true, priceFromMinor: true, priceVisibility: true, position: true } as const;

type LocationRow = {
  id: string; label: string | null; addressLine1: string; addressLine2: string | null; postalCode: string; municipality: string;
  timezone: string; latitude: number | null; longitude: number | null; organization: { publicName: string };
  services: { locationId: string; code: string | null; customName: string | null; durationMinutes: number; priceFromMinor: number | null; priceVisibility: string; position: number }[];
};
type DentistRow = {
  id: string;
  dentistProfile: { displayName: string; specialty: string; languages: string[]; biography: string } | null;
  practiceLinks: { location: LocationRow }[];
};

const toLocation = (row: LocationRow): DirectoryLocation => ({
  id: row.id,
  label: row.label,
  clinicName: row.organization.publicName,
  addressLine1: row.addressLine1,
  addressLine2: row.addressLine2,
  postalCode: row.postalCode,
  municipality: row.municipality,
  timezone: row.timezone,
  pin: row.latitude !== null && row.longitude !== null ? { latitude: row.latitude, longitude: row.longitude } : null,
});

const toDentist = (row: DentistRow): DirectoryDentist => {
  const profile = row.dentistProfile!;
  const locations = row.practiceLinks.map((link) => link.location);
  return {
    id: row.id,
    displayName: profile.displayName,
    specialty: profile.specialty,
    languages: profile.languages,
    biography: profile.biography,
    locations: locations.map(toLocation),
    services: locations.flatMap((location) =>
      location.services.map((service): DirectoryService => ({ ...service, code: service.code as ServiceCode | null, priceVisibility: service.priceVisibility as PriceVisibility })),
    ),
  };
};

export class PrismaDirectoryRepository implements DirectoryRepository {
  /** The address conditions of a search (area and service). */
  private async locationWhere(filters: DirectoryFilters, db: DbClient) {
    const where: Record<string, unknown> = { ...PUBLIC_LOCATION };
    if (filters.service) where.services = { some: { code: filters.service } };
    const area = filters.area;
    if (area && "postalCodePrefix" in area) where.postalCode = { startsWith: area.postalCodePrefix };
    if (area && "municipality" in area) {
      // Matched here, not in SQL, so "Αθηνα", "αθήνα" and "ΑΘΗΝΑ" find "Αθήνα" whatever the database's locale.
      const names = await db.location.findMany({ where: PUBLIC_LOCATION, distinct: ["municipality"], select: { municipality: true } });
      where.municipality = { in: names.map((row) => row.municipality).filter((name) => foldText(name).includes(area.municipality)) };
    }
    return where;
  }

  /** Dentists whose name or clinic name contains the text (accent and case blind); null when no text was given. */
  private async idsMatching(q: string | undefined, db: DbClient): Promise<string[] | null> {
    const text = foldText(q ?? "");
    if (!text) return null;
    const rows = await db.user.findMany({
      where: { ...LISTED_DENTIST, dentistProfile: { isNot: null }, practiceLinks: { some: { ...OWN_LINK, location: PUBLIC_LOCATION } } },
      select: {
        id: true,
        dentistProfile: { select: { displayName: true } },
        practiceLinks: { where: { ...OWN_LINK, location: PUBLIC_LOCATION }, select: { location: { select: { organization: { select: { publicName: true } } } } } },
      },
    });
    return rows
      .filter((row) => [row.dentistProfile?.displayName ?? "", ...row.practiceLinks.map((link) => link.location.organization.publicName)].some((name) => foldText(name).includes(text)))
      .map((row) => row.id);
  }

  async search(filters: DirectoryFilters, { skip, take }: { skip: number; take: number }, db: DbClient = prisma) {
    const [location, ids] = await Promise.all([this.locationWhere(filters, db), this.idsMatching(filters.q, db)]);
    const profile = {
      ...(filters.specialty ? { specialty: filters.specialty as never } : {}),
      ...(filters.language ? { languages: { has: filters.language } } : {}),
    };
    const dentist = { ...LISTED_DENTIST, ...(ids ? { id: { in: ids } } : {}), dentistProfile: { is: profile } };
    const where = { ...dentist, practiceLinks: { some: { ...OWN_LINK, location } } };
    const [rows, total, pins] = await Promise.all([
      db.user.findMany({
        where,
        orderBy: [{ dentistProfile: { displayName: "asc" } }, { id: "asc" }],
        skip,
        take,
        select: {
          id: true,
          dentistProfile: { select: { displayName: true, specialty: true, languages: true, biography: true } },
          // The card shows the addresses that matched the search.
          practiceLinks: {
            where: { ...OWN_LINK, location },
            orderBy: { requestedAt: "asc" },
            select: { location: { select: { ...LOCATION_FIELDS, services: { select: SERVICE_FIELDS, orderBy: { position: "asc" } } } } },
          },
        },
      }),
      db.user.count({ where }),
      db.dentistLocation.findMany({
        where: { ...OWN_LINK, dentist, location: { ...location, latitude: { not: null }, longitude: { not: null } } },
        orderBy: [{ dentist: { dentistProfile: { displayName: "asc" } } }, { id: "asc" }],
        take: MAX_MAP_PINS,
        select: {
          dentistId: true,
          dentist: { select: { dentistProfile: { select: { displayName: true, specialty: true } } } },
          location: { select: { id: true, municipality: true, latitude: true, longitude: true, organization: { select: { publicName: true } } } },
        },
      }),
    ]);
    return {
      items: (rows as DentistRow[]).map(toDentist),
      total,
      pins: pins.map((pin) => ({
        dentistId: pin.dentistId,
        displayName: pin.dentist.dentistProfile?.displayName ?? "",
        specialty: pin.dentist.dentistProfile?.specialty ?? "GENERAL",
        locationId: pin.location.id,
        clinicName: pin.location.organization.publicName,
        municipality: pin.location.municipality,
        latitude: pin.location.latitude!,
        longitude: pin.location.longitude!,
      })),
    };
  }

  async findDentist(id: string, db: DbClient = prisma): Promise<DirectoryProfile | null> {
    const row = await db.user.findFirst({
      where: { id, ...LISTED_DENTIST, dentistProfile: { isNot: null }, practiceLinks: { some: { ...OWN_LINK, location: PUBLIC_LOCATION } } },
      select: {
        id: true,
        dentistProfile: { select: { displayName: true, specialty: true, languages: true, biography: true } },
        practiceLinks: {
          where: { ...OWN_LINK, location: PUBLIC_LOCATION },
          orderBy: { requestedAt: "asc" },
          select: {
            location: {
              select: {
                ...LOCATION_FIELDS,
                services: { select: SERVICE_FIELDS, orderBy: { position: "asc" } },
                openingHours: { select: { weekday: true, opensAt: true, closesAt: true }, orderBy: [{ weekday: "asc" }, { slot: "asc" }] },
              },
            },
          },
        },
      },
    });
    if (!row) return null;
    const hours = new Map<string, OpeningDay[]>();
    for (const { location } of row.practiceLinks) {
      const days = new Map<number, OpeningDay>();
      for (const interval of location.openingHours) {
        const day = days.get(interval.weekday) ?? { weekday: interval.weekday, intervals: [] };
        day.intervals.push({ opensAt: interval.opensAt, closesAt: interval.closesAt });
        days.set(interval.weekday, day);
      }
      hours.set(location.id, [...days.values()]);
    }
    return { ...toDentist(row as DentistRow), hours };
  }

  async areas(db: DbClient = prisma) {
    const links = await db.dentistLocation.findMany({
      where: { ...OWN_LINK, dentist: { ...LISTED_DENTIST, dentistProfile: { isNot: null } }, location: PUBLIC_LOCATION },
      select: { dentistId: true, location: { select: { municipality: true } } },
    });
    const byArea = new Map<string, Set<string>>();
    for (const link of links) {
      const set = byArea.get(link.location.municipality) ?? new Set<string>();
      set.add(link.dentistId);
      byArea.set(link.location.municipality, set);
    }
    return [...byArea].map(([municipality, dentists]) => ({ municipality, dentists: dentists.size })).sort((a, b) => a.municipality.localeCompare(b.municipality, "el"));
  }
}
