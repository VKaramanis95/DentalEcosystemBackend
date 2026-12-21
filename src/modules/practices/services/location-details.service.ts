import type { UserRead as User } from "@/modules/identity";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/platform/audit/audit.types";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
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
 * The clinic owner keeps the weekly opening hours and the services of each address.
 * Changing them does not send the address back to the premises review.
 */
export class LocationDetailsService {
  constructor(private readonly deps: LocationDetailsServiceDeps) {}

  /** Opening hours of addresses, for other modules (no permission check: hours are not private). */
  openingHoursFor(locationIds: string[], db?: DbClient): Promise<Map<string, OpeningDay[]>> {
    return this.deps.details.openingHoursFor(locationIds, db);
  }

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
