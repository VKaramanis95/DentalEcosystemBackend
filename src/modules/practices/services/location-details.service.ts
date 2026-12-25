import type { UserRead as User } from "@/modules/identity";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/platform/audit/audit.types";
import type { TransactionClient } from "@/platform/database/transaction";
import type { RequestMeta } from "@/platform/utils/request-meta";
import {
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
}
