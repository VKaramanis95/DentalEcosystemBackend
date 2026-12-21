import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import type { LocationServiceInput, LocationServiceItem, OpeningDay, ServiceCode } from "../models/location-details.model";

/** Opening hours and services of an address; each is replaced as a whole. */
export interface LocationDetailsRepository {
  getOpeningHours(locationId: string, db?: DbClient): Promise<OpeningDay[]>;
  /** Opening hours of several addresses at once (addresses without hours are left out). */
  openingHoursFor(locationIds: string[], db?: DbClient): Promise<Map<string, OpeningDay[]>>;
  replaceOpeningHours(locationId: string, days: OpeningDay[], db?: DbClient): Promise<void>;
  getServices(locationId: string, db?: DbClient): Promise<LocationServiceItem[]>;
  replaceServices(locationId: string, items: LocationServiceInput[], db?: DbClient): Promise<void>;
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

  async openingHoursFor(locationIds: string[], db: DbClient = prisma): Promise<Map<string, OpeningDay[]>> {
    if (!locationIds.length) return new Map();
    const rows = await db.locationOpeningHours.findMany({ where: { locationId: { in: locationIds } }, orderBy: [{ weekday: "asc" }, { slot: "asc" }] });
    const byLocation = new Map<string, HourRow[]>();
    for (const row of rows) byLocation.set(row.locationId, [...(byLocation.get(row.locationId) ?? []), row]);
    return new Map([...byLocation.entries()].map(([id, list]) => [id, toWeek(list)]));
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
      durationMinutes: row.durationMinutes,
      priceFromMinor: row.priceFromMinor,
      currency: "EUR",
    }));
  }

  async replaceServices(locationId: string, items: LocationServiceInput[], db: DbClient = prisma): Promise<void> {
    await db.locationService.deleteMany({ where: { locationId } });
    if (items.length) await db.locationService.createMany({ data: items.map((item, position) => ({ locationId, position, ...item })) });
  }
}
