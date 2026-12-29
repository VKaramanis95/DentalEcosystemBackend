import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import type { LocationServiceInput, LocationServiceItem, OpeningDay, PriceVisibility, ServiceCode } from "../models/location-details.model";

/** The patient hours and the services of an address; each is replaced as a whole. */
export interface LocationDetailsRepository {
  getOpeningHours(locationId: string, db?: DbClient): Promise<OpeningDay[]>;
  replaceOpeningHours(locationId: string, days: OpeningDay[], db?: DbClient): Promise<void>;
  getServices(locationId: string, db?: DbClient): Promise<LocationServiceItem[]>;
  replaceServices(locationId: string, items: LocationServiceInput[], db?: DbClient): Promise<void>;
  /** A dentist's own services (shown where they rent a chair). */
  getDentistServices(userId: string, db?: DbClient): Promise<LocationServiceItem[]>;
  replaceDentistServices(userId: string, items: LocationServiceInput[], db?: DbClient): Promise<void>;
  /** The dentist's specialty from their profile (read-only), or null without a profile. */
  dentistSpecialty(userId: string, db?: DbClient): Promise<string | null>;
}

type HourRow = { weekday: number; opensAt: number; closesAt: number };
function toWeek(rows: HourRow[]): OpeningDay[] {
  const days = new Map<number, OpeningDay>();
  for (const row of rows) {
    const day = days.get(row.weekday) ?? { weekday: row.weekday, intervals: [] };
    day.intervals.push({ opensAt: row.opensAt, closesAt: row.closesAt });
    days.set(row.weekday, day);
  }
  return [...days.values()];
}

export class PrismaLocationDetailsRepository implements LocationDetailsRepository {
  async getOpeningHours(locationId: string, db: DbClient = prisma): Promise<OpeningDay[]> {
    return toWeek(await db.locationOpeningHours.findMany({ where: { locationId }, orderBy: [{ weekday: "asc" }, { slot: "asc" }] }));
  }

  async replaceOpeningHours(locationId: string, days: OpeningDay[], db: DbClient = prisma): Promise<void> {
    await db.locationOpeningHours.deleteMany({ where: { locationId } });
    const data = days.flatMap((day) => day.intervals.map((interval, slot) => ({ locationId, weekday: day.weekday, slot, ...interval })));
    if (data.length) await db.locationOpeningHours.createMany({ data });
  }

  async getServices(locationId: string, db: DbClient = prisma): Promise<LocationServiceItem[]> {
    const rows = await db.locationService.findMany({ where: { locationId }, orderBy: { position: "asc" } });
    return rows.map((row) => ({
      id: row.id,
      position: row.position,
      code: row.code as ServiceCode | null,
      customName: row.customName,
      customNameEn: row.customNameEn,
      durationMinutes: row.durationMinutes,
      priceFromMinor: row.priceFromMinor,
      priceVisibility: row.priceVisibility as PriceVisibility,
      currency: "EUR",
    }));
  }

  async replaceServices(locationId: string, items: LocationServiceInput[], db: DbClient = prisma): Promise<void> {
    await db.locationService.deleteMany({ where: { locationId } });
    if (items.length) await db.locationService.createMany({ data: items.map((item, position) => ({ locationId, position, ...item })) });
  }

  async getDentistServices(userId: string, db: DbClient = prisma): Promise<LocationServiceItem[]> {
    const rows = await db.dentistService.findMany({ where: { userId }, orderBy: { position: "asc" } });
    return rows.map((row) => ({
      id: row.id,
      position: row.position,
      code: row.code as ServiceCode | null,
      customName: row.customName,
      customNameEn: row.customNameEn,
      durationMinutes: row.durationMinutes,
      priceFromMinor: row.priceFromMinor,
      priceVisibility: row.priceVisibility as PriceVisibility,
      currency: "EUR",
    }));
  }

  async dentistSpecialty(userId: string, db: DbClient = prisma): Promise<string | null> {
    return (await db.dentistProfile.findUnique({ where: { userId }, select: { specialty: true } }))?.specialty ?? null;
  }

  async replaceDentistServices(userId: string, items: LocationServiceInput[], db: DbClient = prisma): Promise<void> {
    await db.dentistService.deleteMany({ where: { userId } });
    if (items.length) await db.dentistService.createMany({ data: items.map((item, position) => ({ userId, position, ...item })) });
  }
}
