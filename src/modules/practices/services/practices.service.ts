import {
  CannotReviewOwnPremisesError,
  LastLocationError,
  LocationInUseError,
  LocationNotFoundError,
  LocationNotOpenForRequestsError,
  NotClinicOwnerError,
  OrganizationNotFoundError,
  PracticeLinkNotFoundError,
  ProfessionalNotVerifiedError,
  type LocationBlocker,
} from "../errors/practices.errors";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import {
  Location,
  PracticeLink,
  type LocationInput,
  type PracticeApprovalState,
  type PracticeDecision,
  type PremisesDecision,
  type PremisesReviewState,
} from "../models/practice.model";
import type { UserRead as User } from "@/modules/identity";
import { assertHasPermission } from "@/modules/identity";
import type {
  LocationReviewItem,
  LocationWithOrganization,
  MyPractice,
  OrganizationRecord,
  PracticeRequestView,
  PracticesRepository,
} from "../repositories/practices.repository";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";

/**
 * Asks another module whether an address is still in use (e.g. appointments with patients, rented chairs).
 * Returns the blockers it found; none = free. Modules that own such data add a check in the composition.
 */
export type LocationUsageCheck = (locationId: string, db: DbClient) => Promise<LocationBlocker[]>;

export interface PracticesServiceDeps {
  practices: PracticesRepository;
  /** Checks run before an address is deactivated or deleted. */
  usageChecks?: LocationUsageCheck[];
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

export interface ClinicNames {
  publicName: string;
  legalName?: string | null;
}

const oneLine = (value: string): string => value.trim().replace(/\s+/g, " ");
const cleanNames = (names: ClinicNames) => ({ publicName: oneLine(names.publicName), legalName: names.legalName ? oneLine(names.legalName) || null : null });

/**
 * Clinics and where dentists practise (decided 19 Dec 2026, following the specification):
 * - Only dentists with a VERIFIED licence create clinics, add addresses, request to practise or decide requests.
 * - A new or moved address is private until an admin approves the premises (verification.review).
 * - Working at another dentist's practice: the dentist requests, the clinic owner approves or declines.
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

  /** All practices of the dentist (owned, associate, requests). Readable without verification, e.g. after a licence lapses. */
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
      return result;
    });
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
      return location;
    });
  }

  /** The owner edits an address; moving it (or editing a rejected one) sends it back to the premises review. */
  async updateLocation(user: User, locationId: string, input: LocationInput, meta: Partial<RequestMeta> = {}): Promise<{ location: Location; backToReview: boolean }> {
    assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      const backToReview = location.edit(input, this.now());
      await this.deps.practices.saveLocation(location, tx);
      await this.audit(AUDIT_ACTIONS.locationUpdated, user.id, "location", location.id, meta, { backToReview }, tx);
      return { location, backToReview };
    });
  }

  // ── Taking a clinic off public view, or deleting it (20 Dec 2026) ─────────

  /** Appointments, rentals and other uses reported by other modules. */
  private async activeUse(locationId: string, db: DbClient): Promise<LocationBlocker[]> {
    const found = await Promise.all((this.deps.usageChecks ?? []).map((check) => check(locationId, db)));
    return [...new Set(found.flat())];
  }

  /** Everything that stops a deletion: active use, chairs, associates. */
  private async deleteBlockers(locationId: string, db: DbClient): Promise<LocationBlocker[]> {
    const blockers = await this.activeUse(locationId, db);
    const { chairs, associates } = await this.deps.practices.locationUsage(locationId, db);
    if (chairs > 0) blockers.push("CHAIRS");
    if (associates > 0) blockers.push("ASSOCIATES");
    return blockers;
  }

  /**
   * The owner takes an address off public view (hidden from searches, its chairs hidden from Find a chair, no new
   * practice requests) or shows it again. Not while it has appointments or rented chairs (409 LOCATION_IN_USE).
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
   * (delete them first) and no associates (end their links first). The clinic's last address: delete the clinic.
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

  // ── Working at another dentist's practice ────────────────────────────────

  /** Approved practices a verified dentist can ask to join. */
  async searchLocations(user: User, query: PageRequest & { q?: string }): Promise<{ items: LocationWithOrganization[]; meta: PageMeta }> {
    assertVerifiedDentist(user);
    const { items, total } = await this.deps.practices.searchApprovedLocations({ q: query.q, ...toSkipTake(query) });
    return { items, meta: buildPageMeta(query, total) };
  }

  /** Asks the owner for permission to practise at an approved location (a new request, or again after it ended). */
  async requestToPractise(user: User, locationId: string, meta: Partial<RequestMeta> = {}): Promise<PracticeLink> {
    assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.deps.practices.findLocation(locationId, tx);
      if (!location) throw new LocationNotFoundError();
      if (!location.isPublic()) throw new LocationNotOpenForRequestsError();
      const organization = await this.deps.practices.findOrganization(location.organizationId, tx);
      if (!organization || organization.ownerIds.includes(user.id)) throw new LocationNotOpenForRequestsError();

      const existing = await this.deps.practices.findLink(user.id, locationId, tx);
      let link: PracticeLink;
      if (existing) {
        existing.reopen(this.now());
        await this.deps.practices.saveLink(existing, tx);
        link = existing;
      } else {
        link = await this.deps.practices.createLink(PracticeLink.request(user.id, locationId, this.now()), tx);
      }
      await this.audit(AUDIT_ACTIONS.practiceRequested, user.id, "dentist_location", link.id, meta, { locationId }, tx);
      return link;
    });
  }

  /** Requests and associates at the owner's locations (all open states unless one is given). */
  async listRequests(user: User, state?: PracticeApprovalState): Promise<PracticeRequestView[]> {
    assertVerifiedDentist(user);
    return this.deps.practices.listRequestsForOwner(user.id, state);
  }

  /** The owner accepts or declines a pending request. */
  async decideRequest(user: User, linkId: string, decision: PracticeDecision, meta: Partial<RequestMeta> = {}): Promise<PracticeLink> {
    assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      const link = await this.deps.practices.findLinkById(linkId, tx);
      if (!link) throw new PracticeLinkNotFoundError();
      await this.ownedLocation(user, link.locationId, tx);
      link.decide(decision, user.id, this.now());
      await this.deps.practices.saveLink(link, tx);
      await this.audit(AUDIT_ACTIONS.practiceDecided, user.id, "dentist_location", link.id, meta, { decision, dentistId: link.dentistId }, tx);
      return link;
    });
  }

  /**
   * Ends an associate link: the dentist withdraws their request or leaves (allowed even if their licence lapsed),
   * or the owner revokes an approved associate.
   */
  async endPractice(user: User, linkId: string, meta: Partial<RequestMeta> = {}): Promise<PracticeLink> {
    return this.deps.runInTransaction(async (tx) => {
      const link = await this.deps.practices.findLinkById(linkId, tx);
      if (!link) throw new PracticeLinkNotFoundError();
      const byDentistItself = link.dentistId === user.id;
      if (!byDentistItself) {
        assertVerifiedDentist(user);
        await this.ownedLocation(user, link.locationId, tx);
      }
      link.end(byDentistItself, user.id, this.now());
      await this.deps.practices.saveLink(link, tx);
      await this.audit(AUDIT_ACTIONS.practiceEnded, user.id, "dentist_location", link.id, meta, { state: link.approvalState }, tx);
      return link;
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
      return location;
    });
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
