import {
  CannotReviewOwnPremisesError,
  LastLocationError,
  LocationInUseError,
  LocationNotFoundError,
  LocationNotFoundOnMapError,
  LocationPinInvalidError,
  NotClinicOwnerError,
  OrganizationNotFoundError,
  ProfessionalNotVerifiedError,
  type LocationBlocker,
} from "../errors/practices.errors";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import {
  Location,
  isInsideGreece,
  normalizeLocationInput,
  type LocationInput,
  type MapPoint,
  type PremisesDecision,
  type PremisesReviewState,
} from "../models/practice.model";
import type { UserRead as User } from "@/modules/identity";
import { assertHasPermission, rolesWithPermission } from "@/modules/identity";
import { NOTIFICATION_LINKS, type Notifier } from "@/modules/notifications";
import type {
  LocationReviewItem,
  MyPractice,
  OrganizationRecord,
  PracticesRepository,
} from "../repositories/practices.repository";
import type { Geocoder } from "@/platform/utils/geocoder";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";

/**
 * Asks another module whether an address is still in use (e.g. appointments with patients, rented chairs).
 * Returns the blockers it found; none = free. Modules that own such data add a check in the composition.
 */
export type LocationUsageCheck = (locationId: string, db: DbClient, purpose: LocationUsePurpose) => Promise<LocationBlocker[]>;

/** Hiding an address keeps its records; deleting it removes the row, so anything that refers to it must be gone. */
export type LocationUsePurpose = "DEACTIVATE" | "DELETE";

/**
 * Runs inside the review transaction when staff approve an address (e.g. rent-a-chair publishes the chairs waiting
 * for it). Modules that react add a handler in the composition.
 */
export type LocationApprovedHandler = (
  locationId: string,
  context: { reviewerId: string; address: string },
  db: TransactionClient,
) => Promise<void>;

export interface PracticesServiceDeps {
  practices: PracticesRepository;
  /** Checks run before an address is deactivated or deleted. */
  usageChecks?: LocationUsageCheck[];
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
  /** Notifications: staff about addresses to check, owners about the decision. */
  notify?: Notifier;
  /** Finds new and moved addresses on the map (best effort, after the address is saved). */
  geocoder?: Geocoder;
}

export interface ClinicNames {
  publicName: string;
  legalName?: string | null;
  /** Left out = unchanged; empty or null = made from publicName on the English website. */
  publicNameLatin?: string | null;
}

const oneLine = (value: string): string => value.trim().replace(/\s+/g, " ");
const cleanNames = (names: ClinicNames) => ({
  publicName: oneLine(names.publicName),
  legalName: names.legalName ? oneLine(names.legalName) || null : null,
  ...(names.publicNameLatin !== undefined ? { publicNameLatin: names.publicNameLatin ? oneLine(names.publicNameLatin) || null : null } : {}),
});

/**
 * Clinics and where dentists practise (decided 19 Dec 2026, following the specification):
 * - Only dentists with a VERIFIED licence create clinics and add addresses.
 * - A new or moved address is private until an admin approves the premises (verification.review).
 * - Associates (asking to join another dentist's practice) were removed on 21 Dec 2026: a dentist works at
 *   another clinic by renting a chair there.
 * - Every change is in the audit log.
 */
export class PracticesService {
  constructor(private readonly deps: PracticesServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async getLocationSummary(id: string, db?: DbClient) {
    return (await this.deps.practices.findLocation(id, db))?.toSnapshot() ?? null;
  }

  /** Active owners of the clinic an address belongs to (for notifications). */
  async locationOwnerIds(locationId: string, db?: DbClient): Promise<string[]> {
    const location = await this.getLocationSummary(locationId, db);
    if (!location) return [];
    return (await this.deps.practices.findOrganization(location.organizationId, db))?.ownerIds ?? [];
  }

  /** Staff who check addresses hear about a new or changed one. */
  private notifyStaffOfAddress(location: Location, clinicName: string, db: DbClient, exceptUserId: string): Promise<void> | undefined {
    return this.deps.notify?.toStaff(
      rolesWithPermission("verification.review"),
      { type: "ADMIN_LOCATION_SUBMITTED", data: { clinic: clinicName, municipality: location.toSnapshot().municipality }, link: NOTIFICATION_LINKS.adminVerification },
      db,
      exceptUserId,
    );
  }

  async isLocationOwner(userId: string, locationId: string, db?: DbClient): Promise<boolean> {
    const location = await this.getLocationSummary(locationId, db);
    if (!location) return false;
    const organization = await this.deps.practices.findOrganization(location.organizationId, db);
    return organization?.ownerIds.includes(userId) ?? false;
  }

  async getOwnedLocation(userId: string, locationId: string, db?: DbClient) {
    const location = await this.getLocationSummary(locationId, db);
    if (!location) throw new LocationNotFoundError();
    const organization = await this.deps.practices.findOrganization(location.organizationId, db);
    if (!organization?.ownerIds.includes(userId)) throw new NotClinicOwnerError();
    return location;
  }

  private async ownedOrganization(user: User, organizationId: string, db?: DbClient): Promise<OrganizationRecord> {
    const organization = await this.deps.practices.findOrganization(organizationId, db);
    if (!organization) throw new OrganizationNotFoundError();
    if (!organization.ownerIds.includes(user.id)) throw new NotClinicOwnerError();
    return organization;
  }

  private async ownedLocation(user: User, locationId: string, db?: DbClient): Promise<Location> {
    const location = await this.deps.practices.findLocation(locationId, db);
    if (!location) throw new LocationNotFoundError();
    await this.ownedOrganization(user, location.organizationId, db);
    return location;
  }

  // ── The dentist's own clinics and practices ───────────────────────────────

  /** The dentist's own clinic addresses. Readable without verification, e.g. after a licence lapses. */
  async listMine(user: User): Promise<MyPractice[]> {
    if (user.accountType !== "DENTIST") throw new ProfessionalNotVerifiedError();
    return this.deps.practices.listMyPractices(user.id);
  }

  /** Creates a clinic with its first address; the creator becomes its owner. The address waits for the premises review. */
  async createClinic(user: User, input: ClinicNames & { location: LocationInput }, meta: Partial<RequestMeta> = {}) {
    assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      const now = this.now();
      const result = await this.deps.practices.createClinic(
        { ...cleanNames(input), location: Location.newLocation(input.location, now), ownerId: user.id, now },
        tx,
      );
      await this.audit(AUDIT_ACTIONS.clinicCreated, user.id, "organization", result.organization.id, meta, { locationId: result.location.id }, tx);
      await this.notifyStaffOfAddress(result.location, result.organization.publicName, tx, user.id);
      return result;
    }).then(async (result) => ({ ...result, location: await this.findOnMap(result.location) }));
  }

  async updateClinic(user: User, organizationId: string, names: ClinicNames, meta: Partial<RequestMeta> = {}): Promise<OrganizationRecord> {
    assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      await this.ownedOrganization(user, organizationId, tx);
      const organization = await this.deps.practices.updateOrganization(organizationId, cleanNames(names), tx);
      await this.audit(AUDIT_ACTIONS.clinicUpdated, user.id, "organization", organizationId, meta, {}, tx);
      return organization;
    });
  }

  /** Another address for the same clinic (it waits for its own premises review). */
  async addLocation(user: User, organizationId: string, input: LocationInput, meta: Partial<RequestMeta> = {}): Promise<Location> {
    assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      await this.ownedOrganization(user, organizationId, tx);
      const now = this.now();
      const location = await this.deps.practices.addLocation(organizationId, Location.newLocation(input, now), user.id, now, tx);
      await this.audit(AUDIT_ACTIONS.locationAdded, user.id, "location", location.id, meta, { organizationId }, tx);
      const organization = await this.deps.practices.findOrganization(organizationId, tx);
      await this.notifyStaffOfAddress(location, organization?.publicName ?? "", tx, user.id);
      return location;
    }).then((location) => this.findOnMap(location));
  }

  /** The owner edits an address; moving it (or editing a rejected one) sends it back to the premises review. */
  async updateLocation(user: User, locationId: string, input: LocationInput, meta: Partial<RequestMeta> = {}): Promise<{ location: Location; backToReview: boolean }> {
    assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      const backToReview = location.edit(input, this.now());
      await this.deps.practices.saveLocation(location, tx);
      await this.audit(AUDIT_ACTIONS.locationUpdated, user.id, "location", location.id, meta, { backToReview }, tx);
      if (backToReview) {
        const organization = await this.deps.practices.findOrganization(location.organizationId, tx);
        await this.notifyStaffOfAddress(location, organization?.publicName ?? "", tx, user.id);
      }
      return { location, backToReview };
    }).then(async (result) => ({ ...result, location: await this.findOnMap(result.location) }));
  }

  // ── The address on the map (25 Dec 2026) ──────────────────────────────────

  /**
   * Looks up a new or moved address on the map, after it is saved (a slow or failed lookup never blocks the save).
   * The point is stored only if the address did not change meanwhile and nobody placed one.
   */
  private async findOnMap(location: Location): Promise<Location> {
    if (!this.deps.geocoder || location.pin) return location;
    const snapshot = location.toSnapshot();
    const point = await this.deps.geocoder.locate(snapshot);
    if (!point) return location;
    try {
      location.placePin(point, "AUTO");
    } catch (error) {
      if (error instanceof LocationPinInvalidError) return location; // Found outside Greece: a wrong match.
      throw error;
    }
    const pin = location.pin!;
    const saved = await this.deps.practices.savePinIfUnchanged(location.id, snapshot, pin);
    if (!saved) location.clearPin();
    return location;
  }

  /**
   * Finds an address typed in the form on the map, before it is saved, so the owner can check and move the pin.
   * Verified dentists only (the lookups go to a shared free service). 422 when not found in Greece.
   * `municipality`: the area's Greek name as the map knows it, so the form can suggest it (e.g. for "Chaidari").
   */
  async locateAddress(user: User, address: { addressLine1: string; postalCode: string; municipality: string }): Promise<MapPoint & { municipality: string | null }> {
    assertVerifiedDentist(user);
    const clean = normalizeLocationInput({ ...address, chairCount: 1 });
    const point = await this.deps.geocoder?.locate({ ...clean, countryCode: "GR" });
    if (!point || !isInsideGreece(point)) throw new LocationNotFoundOnMapError();
    return { latitude: Math.round(point.latitude * 1e5) / 1e5, longitude: Math.round(point.longitude * 1e5) / 1e5, municipality: point.area ?? null };
  }

  /** The owner places the point on the map (e.g. the entrance); it is kept until the address changes. */
  async setPin(user: User, locationId: string, point: MapPoint, meta: Partial<RequestMeta> = {}): Promise<Location> {
    assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      location.placePin(point, "OWNER");
      await this.deps.practices.saveLocation(location, tx);
      await this.audit(AUDIT_ACTIONS.locationPinSet, user.id, "location", location.id, meta, { source: "OWNER" }, tx);
      return location;
    });
  }

  /** The owner asks to find the address on the map again (replaces a point they placed). */
  async locateAgain(user: User, locationId: string, meta: Partial<RequestMeta> = {}): Promise<Location> {
    assertVerifiedDentist(user);
    const before = (await this.ownedLocation(user, locationId)).toSnapshot();
    const point = await this.deps.geocoder?.locate(before);
    if (!point) throw new LocationNotFoundOnMapError();
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      const now = location.toSnapshot();
      if (now.addressLine1 !== before.addressLine1 || now.postalCode !== before.postalCode || now.municipality !== before.municipality) {
        throw new LocationNotFoundOnMapError();
      }
      location.clearPin();
      try {
        location.placePin(point, "AUTO");
      } catch (error) {
        if (error instanceof LocationPinInvalidError) throw new LocationNotFoundOnMapError();
        throw error;
      }
      await this.deps.practices.saveLocation(location, tx);
      await this.audit(AUDIT_ACTIONS.locationPinSet, user.id, "location", location.id, meta, { source: "AUTO" }, tx);
      return location;
    });
  }

  // ── Taking a clinic off public view, or deleting it (20 Dec 2026) ─────────

  private readonly addedUsageChecks: LocationUsageCheck[] = [];

  /** Lets another module (rent-a-chair, later appointments) report that an address is in use. */
  addUsageCheck(check: LocationUsageCheck): void {
    this.addedUsageChecks.push(check);
  }

  /** Appointments, rentals and other uses reported by other modules. */
  private async activeUse(locationId: string, db: DbClient, purpose: LocationUsePurpose = "DEACTIVATE"): Promise<LocationBlocker[]> {
    const checks = [...(this.deps.usageChecks ?? []), ...this.addedUsageChecks];
    const found = await Promise.all(checks.map((check) => check(locationId, db, purpose)));
    return [...new Set(found.flat())];
  }

  /** Everything that stops a deletion: active use (appointments, rentals) and chairs. */
  private async deleteBlockers(locationId: string, db: DbClient): Promise<LocationBlocker[]> {
    const blockers = await this.activeUse(locationId, db, "DELETE");
    if ((await this.deps.practices.countChairs(locationId, db)) > 0) blockers.push("CHAIRS");
    return blockers;
  }

  /**
   * The owner takes an address off public view (its chairs hidden from Find a chair) or shows it again. Not while it has appointments or rented chairs (409 LOCATION_IN_USE).
   * Allowed without a valid licence, so a dentist can always hide their clinic.
   */
  async setLocationActive(user: User, locationId: string, active: boolean, meta: Partial<RequestMeta> = {}): Promise<Location> {
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      if (!active) {
        const blockers = await this.activeUse(location.id, tx);
        if (blockers.length) throw new LocationInUseError(blockers, location.id);
      } else {
        assertVerifiedDentist(user);
      }
      const changed = active ? location.reactivate() : location.deactivate(this.now());
      if (changed) {
        await this.deps.practices.saveLocation(location, tx);
        await this.audit(active ? AUDIT_ACTIONS.locationReactivated : AUDIT_ACTIONS.locationDeactivated, user.id, "location", location.id, meta, {}, tx);
      }
      return location;
    });
  }

  /** The same for every address of the clinic at once; nothing changes if any address is in use. */
  async setClinicActive(user: User, organizationId: string, active: boolean, meta: Partial<RequestMeta> = {}): Promise<Location[]> {
    return this.deps.runInTransaction(async (tx) => {
      await this.ownedOrganization(user, organizationId, tx);
      if (active) assertVerifiedDentist(user);
      const locations = await this.deps.practices.listOrganizationLocations(organizationId, tx);
      if (!active) {
        for (const location of locations) {
          const blockers = await this.activeUse(location.id, tx);
          if (blockers.length) throw new LocationInUseError(blockers, location.id);
        }
      }
      const now = this.now();
      for (const location of locations) {
        if (active ? location.reactivate() : location.deactivate(now)) await this.deps.practices.saveLocation(location, tx);
      }
      await this.audit(active ? AUDIT_ACTIONS.clinicReactivated : AUDIT_ACTIONS.clinicDeactivated, user.id, "organization", organizationId, meta, { locations: locations.length }, tx);
      return locations;
    });
  }

  /**
   * Deletes an address for good. Only when nothing is attached: no appointments or rentals, no chairs
   * (delete them first). The clinic's last address: delete the clinic.
   */
  async deleteLocation(user: User, locationId: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    await this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      const siblings = await this.deps.practices.listOrganizationLocations(location.organizationId, tx);
      if (siblings.length <= 1) throw new LastLocationError();
      const blockers = await this.deleteBlockers(location.id, tx);
      if (blockers.length) throw new LocationInUseError(blockers, location.id);
      await this.deps.practices.deleteLocation(location.id, tx);
      await this.audit(AUDIT_ACTIONS.locationDeleted, user.id, "location", location.id, meta, { organizationId: location.organizationId }, tx);
    });
  }

  /** Deletes the clinic with all its addresses, under the same conditions for every address. */
  async deleteClinic(user: User, organizationId: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    await this.deps.runInTransaction(async (tx) => {
      await this.ownedOrganization(user, organizationId, tx);
      const locations = await this.deps.practices.listOrganizationLocations(organizationId, tx);
      for (const location of locations) {
        const blockers = await this.deleteBlockers(location.id, tx);
        if (blockers.length) throw new LocationInUseError(blockers, location.id);
      }
      await this.deps.practices.deleteOrganization(organizationId, tx);
      await this.audit(AUDIT_ACTIONS.clinicDeleted, user.id, "organization", organizationId, meta, { locations: locations.length }, tx);
    });
  }

  // ── Premises review (staff) ──────────────────────────────────────────────

  async listForReview(actor: User, query: PageRequest & { state?: PremisesReviewState }): Promise<{ items: LocationReviewItem[]; meta: PageMeta }> {
    assertHasPermission(actor, "verification.review");
    const { items, total } = await this.deps.practices.listLocationsForReview({ state: query.state, ...toSkipTake(query) });
    return { items, meta: buildPageMeta(query, total) };
  }

  /** Approves or rejects the premises of a PENDING address. */
  async reviewLocation(actor: User, locationId: string, decision: PremisesDecision, reason: string | null, meta: Partial<RequestMeta> = {}): Promise<Location> {
    assertHasPermission(actor, "verification.review");
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.deps.practices.findLocation(locationId, tx);
      if (!location) throw new LocationNotFoundError();
      const organization = await this.deps.practices.findOrganization(location.organizationId, tx);
      if (organization?.ownerIds.includes(actor.id)) throw new CannotReviewOwnPremisesError();
      location.review(decision, actor.id, this.now(), reason);
      await this.deps.practices.saveLocation(location, tx);
      await this.audit(AUDIT_ACTIONS.locationReviewed, actor.id, "location", location.id, meta, { decision }, tx);
      const snapshot = location.toSnapshot();
      await this.deps.notify?.toUsers(
        organization?.ownerIds ?? [],
        {
          type: decision === "APPROVED" ? "LOCATION_APPROVED" : "LOCATION_REJECTED",
          data: { clinic: organization?.publicName ?? "", address: [snapshot.addressLine1, snapshot.municipality].filter(Boolean).join(", "), reason: decision === "APPROVED" ? null : reason },
          link: NOTIFICATION_LINKS.myClinics,
        },
        tx,
      );
      if (decision === "APPROVED") {
        const address = [snapshot.addressLine1, snapshot.municipality].filter(Boolean).join(", ");
        for (const handler of this.approvedHandlers) await handler(location.id, { reviewerId: actor.id, address }, tx);
      }
      return location;
    });
  }

  private readonly approvedHandlers: LocationApprovedHandler[] = [];

  /** Lets another module react when staff approve an address (inside the same transaction). */
  onLocationApproved(handler: LocationApprovedHandler): void {
    this.approvedHandlers.push(handler);
  }

  private audit(
    action: AuditAction,
    actorUserId: string,
    entityType: string,
    entityId: string,
    meta: Partial<RequestMeta>,
    metadata: AuditMetadata,
    db: DbClient,
  ): Promise<void> {
    return this.deps.audit.record(
      { action, entityType, entityId, actorUserId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata },
      db,
    );
  }
}

export function assertVerifiedDentist(user: User): void {
  if (user.accountType !== "DENTIST" || !user.isProfessionallyVerified()) throw new ProfessionalNotVerifiedError();
}
