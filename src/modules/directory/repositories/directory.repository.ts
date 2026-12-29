import { prisma } from "@/platform/database/db";
import { latinName } from "@/platform/text/latin";
import type { DbClient } from "@/platform/database/transaction";
import type { OpeningDay, PriceVisibility, ServiceCode } from "@/modules/practices";
import {
  DIRECTORY_SCHEDULE_DAYS,
  MAX_MAP_PINS,
  foldText,
  rentalBlocks,
  rentalSessions,
  type DirectoryDentist,
  type DirectoryLocation,
  type DirectoryProfile,
  type DirectoryService,
  type RentalSlot,
  type WorkSession,
} from "../models/directory.model";

/**
 * Read-only queries behind "Find a dentist". The only place that reads the directory through Prisma.
 * Two ways to be listed: an approved, active address of one's own clinic (OWN), or upcoming rental days at a chair
 * whose owner allows it (RENTED, 25 Dec 2026). A dentist can be both.
 */

export interface DirectoryFilters {
  /** Dentist or clinic name, as typed in Greek or Latin characters (accents and case do not matter). */
  q?: string;
  area?: { postalCodePrefix: string } | { municipality: string } | null;
  specialty?: string;
  service?: ServiceCode;
  language?: string;
}

export interface MapPin {
  dentistId: string;
  displayName: string;
  /** The name on the English website (chosen, or made from displayName). */
  displayNameLatin: string;
  specialty: string;
  locationId: string;
  clinicName: string;
  clinicNameLatin: string;
  municipality: string;
  latitude: number;
  longitude: number;
  /** For the practice's list of dentists on the map: owner or renting a chair, street, languages, next rented day. */
  kind: "OWN" | "RENTED";
  addressLine1: string;
  languages: string[];
  nextSession: WorkSession | null;
}

export interface DirectoryRepository {
  search(filters: DirectoryFilters, page: { skip: number; take: number }, now?: Date, db?: DbClient): Promise<{ items: DirectoryDentist[]; total: number; pins: MapPin[] }>;
  findDentist(id: string, now?: Date, db?: DbClient): Promise<DirectoryProfile | null>;
  /** Municipalities with listed dentists, for the area filter. */
  areas(now?: Date, db?: DbClient): Promise<{ municipality: string; dentists: number }[]>;
}

/** Approved addresses the owner has not deactivated. */
const PUBLIC_LOCATION = { reviewState: "APPROVED" as const, active: true };
/** A dentist's own clinic address. */
const OWN_LINK = { source: "OWNED" as const, approvalState: "APPROVED" as const };
const LISTED_DENTIST = { accountType: "DENTIST" as const, verificationStatus: "VERIFIED" as const, status: "ACTIVE" as const };

const LOCATION_FIELDS = {
  id: true, label: true, addressLine1: true, addressLine2: true, postalCode: true, municipality: true, timezone: true,
  latitude: true, longitude: true, organization: { select: { publicName: true, publicNameLatin: true } },
} as const;
const SERVICE_FIELDS = { id: true, code: true, customName: true, customNameEn: true, durationMinutes: true, priceFromMinor: true, priceVisibility: true, position: true } as const;

type LocationRow = {
  id: string; label: string | null; addressLine1: string; addressLine2: string | null; postalCode: string; municipality: string;
  timezone: string; latitude: number | null; longitude: number | null; organization: { publicName: string; publicNameLatin: string | null };
};
type ServiceRow = { id: string; code: string | null; customName: string | null; customNameEn: string | null; durationMinutes: number; priceFromMinor: number | null; priceVisibility: string; position: number };
type RentalRow = { id: string; startsAt: Date; endsAt: Date; workWeek: unknown; chair: { location: LocationRow } };
type DentistRow = {
  id: string;
  dentistProfile: { displayName: string; displayNameLatin: string | null; specialty: string; languages: string[]; biography: string; biographyEn: string } | null;
  practiceLinks: { location: LocationRow & { services: ServiceRow[] } }[];
  chairRentals: RentalRow[];
  dentistServices: ServiceRow[];
};

const toService = (row: ServiceRow, locationId: string): DirectoryService => ({
  ...row,
  locationId,
  code: row.code as ServiceCode | null,
  priceVisibility: row.priceVisibility as PriceVisibility,
});

const toLocation = (row: LocationRow, kind: DirectoryLocation["kind"]): DirectoryLocation => ({
  kind,
  sessions: [],
  blocks: [],
  id: row.id,
  label: row.label,
  clinicName: row.organization.publicName,
  clinicNameLatin: row.organization.publicNameLatin,
  addressLine1: row.addressLine1,
  addressLine2: row.addressLine2,
  postalCode: row.postalCode,
  municipality: row.municipality,
  timezone: row.timezone,
  pin: row.latitude !== null && row.longitude !== null ? { latitude: row.latitude, longitude: row.longitude } : null,
});

/** Builds one dentist: own addresses with their services, then rented addresses with their days and the dentist's services. */
/** Stars per dentist (appointment reviews, hidden ones left out). */
async function ratings(ids: string[], db: DbClient): Promise<Map<string, { average: number | null; count: number }>> {
  if (!ids.length) return new Map();
  const rows = await db.appointmentReview.groupBy({ by: ["dentistId"], where: { dentistId: { in: ids }, hidden: false }, _avg: { rating: true }, _count: { _all: true } });
  return new Map(rows.map((row) => [row.dentistId, { average: row._avg.rating === null ? null : Math.round(row._avg.rating * 10) / 10, count: row._count._all }]));
}

function toDentist(row: DentistRow, now: Date, until: Date): DirectoryDentist {
  const profile = row.dentistProfile!;
  const own = row.practiceLinks.map((link) => link.location);
  const slots = row.chairRentals.map((rental): RentalSlot => ({
    rentalId: rental.id,
    locationId: rental.chair.location.id,
    timezone: rental.chair.location.timezone,
    startsAt: rental.startsAt,
    endsAt: rental.endsAt,
    workWeek: Array.isArray(rental.workWeek) ? (rental.workWeek as OpeningDay[]) : null,
  }));
  const sessions = rentalSessions(slots, now, until);
  const blocks = rentalBlocks(slots, now, until);
  const ownIds = new Set(own.map((location) => location.id));
  const rented = new Map<string, LocationRow>();
  for (const rental of row.chairRentals) {
    const location = rental.chair.location;
    if (!ownIds.has(location.id) && sessions.has(location.id) && row.dentistServices.length) rented.set(location.id, location);
  }
  return {
    id: row.id,
    displayName: profile.displayName,
    displayNameLatin: profile.displayNameLatin,
    specialty: profile.specialty,
    languages: profile.languages,
    biography: profile.biography,
    biographyEn: profile.biographyEn,
    locations: [
      ...own.map((location) => toLocation(location, "OWN")),
      ...[...rented.values()].map((location) => ({ ...toLocation(location, "RENTED"), sessions: sessions.get(location.id)!, blocks: blocks.get(location.id) ?? [] })),
    ],
    services: [
      ...own.flatMap((location) => location.services.map((service) => toService(service, location.id))),
      ...[...rented.keys()].flatMap((locationId) => row.dentistServices.map((service) => toService(service, locationId))),
    ],
    rating: { average: null, count: 0 },
  };
}

export class PrismaDirectoryRepository implements DirectoryRepository {
  /** The address conditions of a search (area; the service only for own addresses, whose services are the address's). */
  private async locationWhere(filters: DirectoryFilters, db: DbClient) {
    const where: Record<string, unknown> = { ...PUBLIC_LOCATION };
    const area = filters.area;
    if (area && "postalCodePrefix" in area) where.postalCode = { startsWith: area.postalCodePrefix };
    if (area && "municipality" in area) {
      // Matched here, not in SQL, so "Αθηνα", "αθήνα" and "ΑΘΗΝΑ" find "Αθήνα" whatever the database's locale.
      const names = await db.location.findMany({ where: PUBLIC_LOCATION, distinct: ["municipality"], select: { municipality: true } });
      where.municipality = { in: names.map((row) => row.municipality).filter((name) => foldText(name).includes(area.municipality)) };
    }
    return where;
  }

  /** Accepted rentals still to come within the window, shown by the renter and allowed by the chair's owner. */
  private rentalWhere(location: Record<string, unknown>, now: Date, until: Date) {
    return {
      status: "ACCEPTED" as const,
      shownInDirectory: true,
      endsAt: { gt: now },
      startsAt: { lt: until },
      chair: { listing: { is: { rentersInDirectory: true } }, location },
    };
  }

  private window(now: Date): Date {
    return new Date(now.getTime() + DIRECTORY_SCHEDULE_DAYS * 86_400_000);
  }

  /** What a dentist row needs, with the own addresses and rentals limited to those that matched (a card) or all (a profile). */
  private dentistSelect(ownLocation: Record<string, unknown>, rentals: Record<string, unknown>, withHours: boolean) {
    return {
      id: true,
      dentistProfile: { select: { displayName: true, displayNameLatin: true, specialty: true, languages: true, biography: true, biographyEn: true } },
      practiceLinks: {
        where: { ...OWN_LINK, location: ownLocation },
        orderBy: { requestedAt: "asc" as const },
        select: {
          location: {
            select: {
              ...LOCATION_FIELDS,
              services: { select: SERVICE_FIELDS, orderBy: { position: "asc" as const } },
              ...(withHours ? { openingHours: { select: { weekday: true, opensAt: true, closesAt: true }, orderBy: [{ weekday: "asc" as const }, { slot: "asc" as const }] } } : {}),
            },
          },
        },
      },
      chairRentals: {
        where: rentals,
        orderBy: { startsAt: "asc" as const },
        select: { id: true, startsAt: true, endsAt: true, workWeek: true, chair: { select: { location: { select: LOCATION_FIELDS } } } },
      },
      dentistServices: { select: SERVICE_FIELDS, orderBy: { position: "asc" as const } },
    };
  }

  async search(filters: DirectoryFilters, { skip, take }: { skip: number; take: number }, now: Date = new Date(), db: DbClient = prisma) {
    const until = this.window(now);
    const area = await this.locationWhere(filters, db);
    const ownLocation = { ...area, ...(filters.service ? { services: { some: { code: filters.service } } } : {}) };
    const rentals = this.rentalWhere(area, now, until);
    const profile = {
      ...(filters.specialty ? { specialty: filters.specialty as never } : {}),
      ...(filters.language ? { languages: { has: filters.language } } : {}),
    };
    const base = { ...LISTED_DENTIST, dentistProfile: { is: profile } };
    const owners = { ...base, practiceLinks: { some: { ...OWN_LINK, location: ownLocation } } };
    // Renters appear only once they have listed at least one service of their own (the address's belong to its owner).
    const renters = { ...base, chairRentals: { some: rentals }, dentistServices: { some: filters.service ? { code: filters.service } : {} } };

    // Everyone who matches, by name (accent and case blind for `q`), then one page of them.
    const nameRows = await db.user.findMany({
      where: { OR: [owners, renters] },
      select: {
        id: true,
        dentistProfile: { select: { displayName: true, displayNameLatin: true } },
        practiceLinks: { where: { ...OWN_LINK, location: ownLocation }, select: { location: { select: { organization: { select: { publicName: true, publicNameLatin: true } } } } } },
        chairRentals: { where: rentals, select: { chair: { select: { location: { select: { organization: { select: { publicName: true, publicNameLatin: true } } } } } } } },
      },
    });
    const text = foldText(filters.q ?? "");
    const matched = nameRows
      .filter((row) => {
        if (!text) return true;
        // Greek and Latin forms, so "Papadopoulos" finds "Παπαδόπουλος" (29 Dec 2026).
        const both = (name: string, latin: string | null | undefined) => [name, latinName(name, latin)];
        const names = [
          ...both(row.dentistProfile?.displayName ?? "", row.dentistProfile?.displayNameLatin),
          ...row.practiceLinks.flatMap((link) => both(link.location.organization.publicName, link.location.organization.publicNameLatin)),
          ...row.chairRentals.flatMap((rental) => both(rental.chair.location.organization.publicName, rental.chair.location.organization.publicNameLatin)),
        ];
        return names.some((name) => foldText(name).includes(text));
      })
      .sort((a, b) => (a.dentistProfile?.displayName ?? "").localeCompare(b.dentistProfile?.displayName ?? "", "el") || a.id.localeCompare(b.id));
    const ids = matched.map((row) => row.id);
    const pageIds = ids.slice(skip, skip + take);

    const rows = (await db.user.findMany({ where: { id: { in: pageIds } }, select: this.dentistSelect(ownLocation, rentals, false) })) as unknown as DentistRow[];
    const stars = await ratings(pageIds, db);
    const byId = new Map(rows.map((row) => [row.id, { ...toDentist(row, now, until), rating: stars.get(row.id) ?? { average: null, count: 0 } }]));
    const items = pageIds.map((id) => byId.get(id)!).filter((dentist) => dentist && dentist.locations.length);

    // Map points of every match (not only this page): own addresses and rented ones.
    const pinIds = ids.slice(0, MAX_MAP_PINS);
    const pinRows = (await db.user.findMany({ where: { id: { in: pinIds } }, select: this.dentistSelect(ownLocation, rentals, false) })) as unknown as DentistRow[];
    const pinById = new Map(pinRows.map((row) => [row.id, toDentist(row, now, until)]));
    const pins: MapPin[] = [];
    for (const id of pinIds) {
      const dentist = pinById.get(id);
      for (const location of dentist?.locations ?? []) {
        if (!location.pin || pins.length >= MAX_MAP_PINS) continue;
        pins.push({
          dentistId: id,
          displayName: dentist!.displayName,
          displayNameLatin: latinName(dentist!.displayName, dentist!.displayNameLatin),
          specialty: dentist!.specialty,
          locationId: location.id,
          clinicName: location.clinicName,
          clinicNameLatin: latinName(location.clinicName, location.clinicNameLatin),
          municipality: location.municipality,
          latitude: location.pin.latitude,
          longitude: location.pin.longitude,
          kind: location.kind,
          addressLine1: location.addressLine1,
          languages: dentist!.languages,
          nextSession: location.kind === "RENTED" ? (location.sessions[0] ?? null) : null,
        });
      }
    }
    return { items, total: ids.length, pins };
  }

  async findDentist(id: string, now: Date = new Date(), db: DbClient = prisma): Promise<DirectoryProfile | null> {
    const until = this.window(now);
    const rentals = this.rentalWhere(PUBLIC_LOCATION, now, until);
    const row = await db.user.findFirst({
      where: {
        id,
        ...LISTED_DENTIST,
        dentistProfile: { isNot: null },
        OR: [{ practiceLinks: { some: { ...OWN_LINK, location: PUBLIC_LOCATION } } }, { chairRentals: { some: rentals }, dentistServices: { some: {} } }],
      },
      select: this.dentistSelect(PUBLIC_LOCATION, rentals, true),
    });
    if (!row) return null;
    const hours = new Map<string, OpeningDay[]>();
    for (const { location } of row.practiceLinks as unknown as { location: { id: string; openingHours: { weekday: number; opensAt: number; closesAt: number }[] } }[]) {
      const days = new Map<number, OpeningDay>();
      for (const interval of location.openingHours) {
        const day = days.get(interval.weekday) ?? { weekday: interval.weekday, intervals: [] };
        day.intervals.push({ opensAt: interval.opensAt, closesAt: interval.closesAt });
        days.set(interval.weekday, day);
      }
      hours.set(location.id, [...days.values()]);
    }
    const stars = (await ratings([id], db)).get(id) ?? { average: null, count: 0 };
    return { ...toDentist(row as unknown as DentistRow, now, until), rating: stars, hours };
  }

  async areas(now: Date = new Date(), db: DbClient = prisma) {
    const until = this.window(now);
    const dentist = { ...LISTED_DENTIST, dentistProfile: { isNot: null } };
    const [own, rented] = await Promise.all([
      db.dentistLocation.findMany({ where: { ...OWN_LINK, dentist, location: PUBLIC_LOCATION }, select: { dentistId: true, location: { select: { municipality: true } } } }),
      db.chairRental.findMany({
        where: { ...this.rentalWhere(PUBLIC_LOCATION, now, until), renter: { ...dentist, dentistServices: { some: {} } } },
        select: { renterId: true, chair: { select: { location: { select: { municipality: true } } } } },
      }),
    ]);
    const byArea = new Map<string, Set<string>>();
    const add = (municipality: string, dentistId: string) => byArea.set(municipality, (byArea.get(municipality) ?? new Set<string>()).add(dentistId));
    for (const link of own) add(link.location.municipality, link.dentistId);
    for (const rental of rented) add(rental.chair.location.municipality, rental.renterId);
    return [...byArea].map(([municipality, dentists]) => ({ municipality, dentists: dentists.size })).sort((a, b) => a.municipality.localeCompare(b.municipality, "el"));
  }
}
