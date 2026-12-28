import type { UserRead as User } from "@/modules/identity";
import { ForbiddenError } from "@/platform/errors/app.errors";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/platform/audit/audit.types";
import type { TransactionClient } from "@/platform/database/transaction";
import type { RequestMeta } from "@/platform/utils/request-meta";
import {
  defaultServices,
  normalizeOpeningHours,
  normalizeServices,
  type LocationServiceInput,
  type LocationServiceItem,
  type OpeningDay,
} from "../models/location-details.model";
import type { LocationDetailsRepository } from "../repositories/location-details.repository";
import { assertVerifiedDentist, type PracticesService } from "./practices.service";

export interface WeeklyHours {
  timezone: string;
  days: OpeningDay[];
}

export interface LocationDetailsServiceDeps {
  details: LocationDetailsRepository;
  practices: Pick<PracticesService, "getOwnedLocation">;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
}

/**
 * The clinic owner keeps, per address, what he offers his own patients: the weekly hours when he sees them and the
 * services. Chairs for rent have their own hours (rent-a-chair). Changing them does not send the address back to review.
 */
export class LocationDetailsService {
  constructor(private readonly deps: LocationDetailsServiceDeps) {}

  /** The hours when the dentist sees his own patients. */
  async getOpeningHours(user: User, locationId: string): Promise<WeeklyHours> {
    const location = await this.deps.practices.getOwnedLocation(user.id, locationId);
    return { timezone: location.timezone, days: await this.deps.details.getOpeningHours(locationId) };
  }

  async setOpeningHours(user: User, locationId: string, days: OpeningDay[], meta: Partial<RequestMeta> = {}): Promise<WeeklyHours> {
    assertVerifiedDentist(user);
    const week = normalizeOpeningHours(days);
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.deps.practices.getOwnedLocation(user.id, locationId, tx);
      await this.deps.details.replaceOpeningHours(locationId, week, tx);
      await this.deps.audit.record(
        { action: AUDIT_ACTIONS.locationHoursUpdated, actorUserId: user.id, entityType: "location", entityId: locationId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata: { openDays: week.length } },
        tx,
      );
      return { timezone: location.timezone, days: week };
    });
  }

  async getServices(user: User, locationId: string): Promise<LocationServiceItem[]> {
    await this.deps.practices.getOwnedLocation(user.id, locationId);
    return this.deps.details.getServices(locationId);
  }

  async setServices(user: User, locationId: string, items: LocationServiceInput[], meta: Partial<RequestMeta> = {}): Promise<LocationServiceItem[]> {
    assertVerifiedDentist(user);
    const list = normalizeServices(items);
    return this.deps.runInTransaction(async (tx) => {
      await this.deps.practices.getOwnedLocation(user.id, locationId, tx);
      await this.deps.details.replaceServices(locationId, list, tx);
      await this.deps.audit.record(
        { action: AUDIT_ACTIONS.locationServicesUpdated, actorUserId: user.id, entityType: "location", entityId: locationId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata: { services: list.length } },
        tx,
      );
      return this.deps.details.getServices(locationId, tx);
    });
  }

  /**
   * A dentist's own services (25 Dec 2026): shown in "Find a dentist" with the days they rent a chair, since an
   * address's services belong to its owner. Dentist accounts only; same rules as an address's services.
   */
  async getMyServices(user: User): Promise<LocationServiceItem[]> {
    if (user.accountType !== "DENTIST") throw new ForbiddenError("Only dentists have services.");
    return this.deps.details.getDentistServices(user.id);
  }

  /**
   * When a dentist's first rental is accepted (called by rent-a-chair inside that transaction): if they have no services
   * of their own yet, add the usual ones for their specialty, so they appear in "Find a dentist" at once. Returns whether
   * services were added.
   */
  async ensureDentistServices(userId: string, db: TransactionClient): Promise<boolean> {
    if ((await this.deps.details.getDentistServices(userId, db)).length) return false;
    const list = defaultServices(await this.deps.details.dentistSpecialty(userId, db));
    await this.deps.details.replaceDentistServices(userId, list, db);
    await this.deps.audit.record(
      { action: AUDIT_ACTIONS.dentistServicesUpdated, actorUserId: userId, entityType: "user", entityId: userId, metadata: { services: list.length, automatic: true } },
      db,
    );
    return true;
  }

  async setMyServices(user: User, items: LocationServiceInput[], meta: Partial<RequestMeta> = {}): Promise<LocationServiceItem[]> {
    if (user.accountType !== "DENTIST") throw new ForbiddenError("Only dentists have services.");
    const list = normalizeServices(items);
    return this.deps.runInTransaction(async (tx) => {
      await this.deps.details.replaceDentistServices(user.id, list, tx);
      await this.deps.audit.record(
        { action: AUDIT_ACTIONS.dentistServicesUpdated, actorUserId: user.id, entityType: "user", entityId: user.id, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata: { services: list.length } },
        tx,
      );
      return this.deps.details.getDentistServices(user.id, tx);
    });
  }
}
