import {
  CannotReviewOwnPremisesError,
  LocationNotFoundError,
  LocationNotOpenForRequestsError,
  NotClinicOwnerError,
  OrganizationNotFoundError,
  PracticeLinkNotFoundError,
  ProfessionalNotVerifiedError,
} from "@/errors/practices.errors";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/lib/pagination";
import type { RequestMeta } from "@/lib/request-meta";
import type { DbClient, TransactionClient } from "@/lib/transaction";
import {
  Location,
  PracticeLink,
  type LocationInput,
  type PracticeApprovalState,
  type PracticeDecision,
  type PremisesDecision,
  type PremisesReviewState,
} from "@/models/practice.model";
import type { User } from "@/models/user.model";
import { assertHasPermission } from "@/policies/users.policy";
import type {
  LocationReviewItem,
  LocationWithOrganization,
  MyPractice,
  OrganizationRecord,
  PracticeRequestView,
  PracticesRepository,
} from "@/repositories/practices.repository";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/types/audit.types";

export interface PracticesServiceDeps {
  practices: PracticesRepository;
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

  private assertVerifiedDentist(user: User): void {
    if (user.accountType !== "DENTIST" || !user.isProfessionallyVerified()) throw new ProfessionalNotVerifiedError();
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
    this.assertVerifiedDentist(user);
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
    this.assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      await this.ownedOrganization(user, organizationId, tx);
      const organization = await this.deps.practices.updateOrganization(organizationId, cleanNames(names), tx);
      await this.audit(AUDIT_ACTIONS.clinicUpdated, user.id, "organization", organizationId, meta, {}, tx);
      return organization;
    });
  }

  /** Another address for the same clinic (it waits for its own premises review). */
  async addLocation(user: User, organizationId: string, input: LocationInput, meta: Partial<RequestMeta> = {}): Promise<Location> {
    this.assertVerifiedDentist(user);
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
    this.assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      const backToReview = location.edit(input, this.now());
      await this.deps.practices.saveLocation(location, tx);
      await this.audit(AUDIT_ACTIONS.locationUpdated, user.id, "location", location.id, meta, { backToReview }, tx);
      return { location, backToReview };
    });
  }

  // ── Working at another dentist's practice ────────────────────────────────

  /** Approved practices a verified dentist can ask to join. */
  async searchLocations(user: User, query: PageRequest & { q?: string }): Promise<{ items: LocationWithOrganization[]; meta: PageMeta }> {
    this.assertVerifiedDentist(user);
    const { items, total } = await this.deps.practices.searchApprovedLocations({ q: query.q, ...toSkipTake(query) });
    return { items, meta: buildPageMeta(query, total) };
  }

  /** Asks the owner for permission to practise at an approved location (a new request, or again after it ended). */
  async requestToPractise(user: User, locationId: string, meta: Partial<RequestMeta> = {}): Promise<PracticeLink> {
    this.assertVerifiedDentist(user);
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.deps.practices.findLocation(locationId, tx);
      if (!location) throw new LocationNotFoundError();
      if (!location.isApproved()) throw new LocationNotOpenForRequestsError();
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
    this.assertVerifiedDentist(user);
    return this.deps.practices.listRequestsForOwner(user.id, state);
  }

  /** The owner accepts or declines a pending request. */
  async decideRequest(user: User, linkId: string, decision: PracticeDecision, meta: Partial<RequestMeta> = {}): Promise<PracticeLink> {
    this.assertVerifiedDentist(user);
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
        this.assertVerifiedDentist(user);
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
