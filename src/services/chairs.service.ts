import { ChairCodeTakenError, ChairNotFoundError } from "@/errors/chairs.errors";
import { ForbiddenError } from "@/errors/app.errors";
import { LocationNotFoundError, NotClinicOwnerError, ProfessionalNotVerifiedError } from "@/errors/practices.errors";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/lib/pagination";
import type { RequestMeta } from "@/lib/request-meta";
import type { DbClient, TransactionClient } from "@/lib/transaction";
import {
  ChairListing,
  areaMatches,
  currentRates,
  rateChanges,
  type ChairContent,
  type ChairFacilityCode,
  type ChairRateUnit,
  type ChairDecision,
  type ChairListingState,
  type ChairRateInput,
} from "@/models/chair.model";
import type { Location } from "@/models/practice.model";
import type { User } from "@/models/user.model";
import { assertHasPermission } from "@/policies/users.policy";
import type { ChairRecord, ChairReviewItem, ChairsRepository, PublishedChair } from "@/repositories/chairs.repository";
import type { PracticesRepository } from "@/repositories/practices.repository";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/types/audit.types";

export interface ChairsServiceDeps {
  chairs: ChairsRepository;
  practices: PracticesRepository;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

export interface ChairSearch extends PageRequest {
  /** Municipality (contains, ignoring accents and case) or postal code (starts with). */
  q?: string;
  facilities?: ChairFacilityCode[];
  /** Only chairs that can be rented per this unit. */
  unit?: ChairRateUnit;
  /** At most this price (cents) per `priceUnit`. */
  maxPriceMinor?: number;
  /** The unit of maxPriceMinor and of the price sort; default `unit`, else DAY. */
  priceUnit?: ChairRateUnit;
  /** newest (default) or price (lowest first; chairs without that unit last). */
  sort?: "newest" | "price";
}

/** How many published chairs one search reads before price filtering and paging. */
export const CHAIR_SEARCH_CAP = 500;

export interface ChairInput extends ChairContent {
  code: string;
}

/** A chair with the address it belongs to, as its owner sees it. */
export interface OwnedChair {
  chair: ChairRecord;
  location: Location;
}

const oneLine = (value: string): string => value.trim().replace(/\s+/g, " ");

/**
 * Rent a Chair, step B: clinic owners list chairs; staff approve each listing before it is published.
 * Only a verified dentist who owns the address's clinic manages its chairs. A listing can be prepared at any time,
 * but is sent for review only when its address is APPROVED and it has at least one price and a description.
 */
export class ChairsService {
  constructor(private readonly deps: ChairsServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private assertVerifiedDentist(user: User): void {
    if (user.accountType !== "DENTIST" || !user.isProfessionallyVerified()) throw new ProfessionalNotVerifiedError();
  }

  /**
   * Find a chair: published listings at approved addresses, for verified dentists, without the clinics they own.
   * Shows the municipality and the owner's approved username only (privacy rule of the specification).
   */
  async searchPublished(user: User, query: ChairSearch): Promise<{ items: PublishedChair[]; meta: PageMeta }> {
    this.assertVerifiedDentist(user);
    const found = await this.deps.chairs.searchPublished({ facilities: query.facilities ?? [], excludeOwnerId: user.id, limit: CHAIR_SEARCH_CAP });
    const priceUnit = query.priceUnit ?? query.unit ?? "DAY";
    const priceOf = (item: PublishedChair) => currentRates(item.chair.rateVersions).find((rate) => rate.unit === priceUnit)?.priceMinor;
    const matching = found.filter((item) => {
      const rates = currentRates(item.chair.rateVersions);
      if (!rates.length) return false;
      if (query.q && !areaMatches(query.q, item.municipality, item.postalCode)) return false;
      if (query.unit && !rates.some((rate) => rate.unit === query.unit)) return false;
      if (query.maxPriceMinor !== undefined) {
        const price = priceOf(item);
        if (price === undefined || price > query.maxPriceMinor) return false;
      }
      return true;
    });
    if (query.sort === "price") {
      matching.sort((a, b) => (priceOf(a) ?? Number.MAX_SAFE_INTEGER) - (priceOf(b) ?? Number.MAX_SAFE_INTEGER));
    }
    const { skip, take } = toSkipTake(query);
    return { items: matching.slice(skip, skip + take), meta: buildPageMeta(query, matching.length) };
  }

  async findPublished(user: User, chairId: string): Promise<PublishedChair> {
    this.assertVerifiedDentist(user);
    const chair = await this.deps.chairs.findPublished(chairId, user.id);
    if (!chair) throw new ChairNotFoundError();
    return chair;
  }

  /** The address, if the user is a verified dentist who owns its clinic. */
  private async ownedLocation(user: User, locationId: string, db?: DbClient): Promise<Location> {
    this.assertVerifiedDentist(user);
    const location = await this.deps.practices.findLocation(locationId, db);
    if (!location) throw new LocationNotFoundError();
    const organization = await this.deps.practices.findOrganization(location.organizationId, db);
    if (!organization?.ownerIds.includes(user.id)) throw new NotClinicOwnerError();
    return location;
  }

  private async ownedChair(user: User, chairId: string, db?: DbClient): Promise<OwnedChair> {
    const chair = await this.deps.chairs.findById(chairId, db);
    if (!chair) throw new ChairNotFoundError();
    return { chair, location: await this.ownedLocation(user, chair.locationId, db) };
  }

  private async assertCodeFree(locationId: string, code: string, exceptChairId: string | null, db: DbClient): Promise<void> {
    if (await this.deps.chairs.codeTaken(locationId, code, exceptChairId, db)) throw new ChairCodeTakenError();
  }

  async listForLocation(user: User, locationId: string): Promise<OwnedChair[]> {
    const location = await this.ownedLocation(user, locationId);
    return (await this.deps.chairs.listForLocation(locationId)).map((chair) => ({ chair, location }));
  }

  /** Adds a chair with a private draft listing and its first prices. */
  async create(user: User, locationId: string, input: ChairInput & { rates: ChairRateInput[] }, meta: Partial<RequestMeta> = {}): Promise<OwnedChair> {
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      const code = oneLine(input.code);
      await this.assertCodeFree(locationId, code, null, tx);
      const now = this.now();
      const chair = await this.deps.chairs.create({ locationId, code, listing: ChairListing.draft(input), rates: input.rates, createdById: user.id, now }, tx);
      await this.audit(AUDIT_ACTIONS.chairCreated, user.id, chair.id, meta, { locationId }, tx);
      return { chair, location };
    });
  }

  /** Edits the name and content. A published listing stays public; a changed one appears again in the staff check list. */
  async update(user: User, chairId: string, input: ChairInput, meta: Partial<RequestMeta> = {}): Promise<OwnedChair & { changedLive: boolean }> {
    return this.deps.runInTransaction(async (tx) => {
      const { chair, location } = await this.ownedChair(user, chairId, tx);
      const code = oneLine(input.code);
      if (code !== chair.code) {
        await this.assertCodeFree(chair.locationId, code, chair.id, tx);
        await this.deps.chairs.updateCode(chair.id, code, tx);
      }
      const changedLive = chair.listing.edit(input, this.now());
      await this.deps.chairs.saveListing(chair.listing, tx);
      await this.audit(AUDIT_ACTIONS.chairUpdated, user.id, chair.id, meta, { changedLive }, tx);
      return { chair: (await this.deps.chairs.findById(chair.id, tx))!, location, changedLive };
    });
  }

  /** Replaces the prices: changed units get a new version, removed units an inactive one. No new review. */
  async setRates(user: User, chairId: string, rates: ChairRateInput[], meta: Partial<RequestMeta> = {}): Promise<OwnedChair> {
    return this.deps.runInTransaction(async (tx) => {
      const { chair, location } = await this.ownedChair(user, chairId, tx);
      const changes = rateChanges(currentRates(chair.rateVersions), rates);
      await this.deps.chairs.addRateVersions(chair.listing.id, changes, user.id, this.now(), tx);
      await this.audit(AUDIT_ACTIONS.chairRatesChanged, user.id, chair.id, meta, { versionsAdded: changes.length }, tx);
      return { chair: (await this.deps.chairs.findById(chair.id, tx))!, location };
    });
  }

  /** Publishes at once (needs an approved address, a price, a description and no contact details); staff check afterwards. */
  async publish(user: User, chairId: string, meta: Partial<RequestMeta> = {}): Promise<OwnedChair> {
    return this.deps.runInTransaction(async (tx) => {
      const { chair, location } = await this.ownedChair(user, chairId, tx);
      chair.listing.publish(this.now(), location.isApproved(), currentRates(chair.rateVersions).length);
      await this.deps.chairs.saveListing(chair.listing, tx);
      await this.audit(AUDIT_ACTIONS.chairPublished, user.id, chair.id, meta, {}, tx);
      return { chair, location };
    });
  }

  async unpublish(user: User, chairId: string, meta: Partial<RequestMeta> = {}): Promise<OwnedChair> {
    return this.deps.runInTransaction(async (tx) => {
      const { chair, location } = await this.ownedChair(user, chairId, tx);
      chair.listing.unpublish();
      await this.deps.chairs.saveListing(chair.listing, tx);
      await this.audit(AUDIT_ACTIONS.chairUnpublished, user.id, chair.id, meta, {}, tx);
      return { chair, location };
    });
  }

  /** Removes the chair with its listing and prices (there are no rentals yet). */
  async delete(user: User, chairId: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    await this.deps.runInTransaction(async (tx) => {
      const { chair } = await this.ownedChair(user, chairId, tx);
      await this.deps.chairs.delete(chair.id, tx);
      await this.audit(AUDIT_ACTIONS.chairDeleted, user.id, chair.id, meta, { code: chair.code }, tx);
    });
  }

  // ── Staff review ─────────────────────────────────────────────────────────

  /** The staff check list. `toCheck` = published (or old pending) listings whose current version nobody has checked. */
  async listForReview(actor: User, query: PageRequest & { state?: ChairListingState; toCheck?: boolean }): Promise<{ items: ChairReviewItem[]; meta: PageMeta }> {
    assertHasPermission(actor, "verification.review");
    const { items, total } = await this.deps.chairs.listForReview({ state: query.state, toCheck: query.toCheck, ...toSkipTake(query) });
    return { items, meta: buildPageMeta(query, total) };
  }

  /** Marks a published listing checked (APPROVED) or takes it down with a reason (REJECTED); not for staff's own clinic. */
  async review(actor: User, chairId: string, decision: ChairDecision, reason: string | null, meta: Partial<RequestMeta> = {}): Promise<ChairRecord> {
    assertHasPermission(actor, "verification.review");
    return this.deps.runInTransaction(async (tx) => {
      const chair = await this.deps.chairs.findById(chairId, tx);
      if (!chair) throw new ChairNotFoundError();
      const location = await this.deps.practices.findLocation(chair.locationId, tx);
      const organization = location ? await this.deps.practices.findOrganization(location.organizationId, tx) : null;
      if (organization?.ownerIds.includes(actor.id)) throw new ForbiddenError("You cannot review chairs of your own clinic.");
      chair.listing.review(decision, actor.id, this.now(), reason);
      await this.deps.chairs.saveListing(chair.listing, tx);
      await this.audit(AUDIT_ACTIONS.chairReviewed, actor.id, chair.id, meta, { decision }, tx);
      return chair;
    });
  }

  private audit(action: AuditAction, actorUserId: string, chairId: string, meta: Partial<RequestMeta>, metadata: AuditMetadata, db: DbClient): Promise<void> {
    return this.deps.audit.record(
      { action, entityType: "chair", entityId: chairId, actorUserId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata },
      db,
    );
  }
}
