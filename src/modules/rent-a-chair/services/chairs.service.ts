import { rolesWithPermission } from "@/modules/identity";
import { NOTIFICATION_LINKS, type Notifier } from "@/modules/notifications";
import {
  assertVerifiedDentist,
  normalizeOpeningHours,
  type LocationSummary,
  type OpeningDay,
  type getOwnedLocation,
  type isLocationOwner,
} from "@/modules/practices";
import { ChairCodeTakenError, ChairLimitReachedError, ChairNotFoundError } from "../errors/chairs.errors";
import { ChairInUseError } from "../errors/rentals.errors";
import { AppError, ForbiddenError } from "@/platform/errors/app.errors";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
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
} from "../models/chair.model";
import type { UserRead as User } from "@/modules/identity";
import { assertHasPermission } from "@/modules/identity";
import type { ChairRecord, ChairReviewItem, ChairsRepository, PublishedChair } from "../repositories/chairs.repository";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";

export interface ChairsServiceDeps {
  chairs: ChairsRepository;
  practices: { getOwnedLocation: typeof getOwnedLocation; isLocationOwner: typeof isLocationOwner };
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  /** Whether the chair has waiting or current rentals (they block deleting it). */
  hasActiveRentals?: (chairId: string, db: DbClient) => Promise<boolean>;
  /** Visible host ratings of these owners (Find a chair shows them next to the username). */
  hostRatings?: (userIds: string[]) => Promise<Map<string, { average: number | null; count: number }>>;
  /** Hosts blocked for cancelling too often: their chairs are hidden from Find a chair. */
  blockedHosts?: () => Promise<Set<string>>;
  now?: () => Date;
  /** Notifications: staff about listings to check, owners about a take-down or reactivation. */
  notify?: Notifier;
  /** Active owners of an address (who hear about their chairs). */
  locationOwnerIds?: (locationId: string, db?: DbClient) => Promise<string[]>;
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
  /** Renters may appear at this address in "Find a dentist" (default true). Left out on edit: unchanged. */
  rentersInDirectory?: boolean;
}

/** A chair with the address it belongs to, as its owner sees it. */
export interface OwnedChair {
  chair: ChairRecord;
  location: LocationSummary;
}

const oneLine = (value: string): string => value.trim().replace(/\s+/g, " ");

/**
 * Rent a Chair, step B: clinic owners list chairs; staff check published listings.
 * Only a verified dentist who owns the address's clinic manages its chairs. A listing can be prepared at any time,
 * but is published only when its address is APPROVED and it has at least one price and a description.
 */
export class ChairsService {
  constructor(private readonly deps: ChairsServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }


  /**
   * Find a chair: published listings at approved addresses, for verified dentists, without the clinics they own.
   * Shows the municipality and the owner's approved username only (privacy rule of the specification).
   */
  async searchPublished(user: User, query: ChairSearch): Promise<{ items: PublishedChair[]; meta: PageMeta }> {
    assertVerifiedDentist(user);
    const found = await this.deps.chairs.searchPublished({ facilities: query.facilities ?? [], excludeOwnerId: user.id, limit: CHAIR_SEARCH_CAP });
    const priceUnit = query.priceUnit ?? query.unit ?? "DAY";
    const priceOf = (item: PublishedChair) => currentRates(item.chair.rateVersions).find((rate) => rate.unit === priceUnit)?.priceMinor;
    const blocked = (await this.deps.blockedHosts?.()) ?? new Set<string>();
    const matching = found.filter((item) => {
      const rates = currentRates(item.chair.rateVersions);
      if (!rates.length) return false;
      if (item.hostId && blocked.has(item.hostId)) return false;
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
    const page = matching.slice(skip, skip + take);
    const ratings = (await this.deps.hostRatings?.(page.map((item) => item.hostId).filter((id): id is string => Boolean(id)))) ?? new Map();
    return {
      items: page.map((item) => ({ ...item, hostRating: (item.hostId && ratings.get(item.hostId)) || { average: null, count: 0 } })),
      meta: buildPageMeta(query, matching.length),
    };
  }

  async findPublished(user: User, chairId: string): Promise<PublishedChair> {
    assertVerifiedDentist(user);
    const chair = await this.deps.chairs.findPublished(chairId, user.id);
    if (!chair) throw new ChairNotFoundError();
    if (chair.hostId && !chair.ownedBySearcher && (await this.deps.blockedHosts?.())?.has(chair.hostId)) throw new ChairNotFoundError();
    const ratings = chair.hostId ? await this.deps.hostRatings?.([chair.hostId]) : undefined;
    return { ...chair, hostRating: (chair.hostId && ratings?.get(chair.hostId)) || { average: null, count: 0 } };
  }

  /** The address, if the user is a verified dentist who owns its clinic. */
  private async ownedLocation(user: User, locationId: string, db?: DbClient): Promise<LocationSummary> {
    assertVerifiedDentist(user);
    return this.deps.practices.getOwnedLocation(user.id, locationId, db);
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

  /** Adds a chair with a private draft listing and its first prices, up to the address's number of chairs. */
  async create(user: User, locationId: string, input: ChairInput & { rates: ChairRateInput[] }, meta: Partial<RequestMeta> = {}): Promise<OwnedChair> {
    return this.deps.runInTransaction(async (tx) => {
      const location = await this.ownedLocation(user, locationId, tx);
      const existing = await this.deps.chairs.listForLocation(locationId, tx);
      if (existing.length >= location.chairCount) throw new ChairLimitReachedError(location.chairCount);
      const code = oneLine(input.code);
      await this.assertCodeFree(locationId, code, null, tx);
      const now = this.now();
      const listing = { ...ChairListing.draft(input), rentersInDirectory: input.rentersInDirectory ?? true };
      const chair = await this.deps.chairs.create({ locationId, code, listing, rates: input.rates, createdById: user.id, now }, tx);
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
      if (input.rentersInDirectory !== undefined) chair.listing.setRentersInDirectory(input.rentersInDirectory);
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

  /**
   * Publishes at once (needs an approved address, a price, hours, a description and no contact details); staff check
   * afterwards. While the address waits for its review, the request is kept and the chair is published when staff
   * approve the address (`publishAfterAddressApproval`).
   */
  async publish(user: User, chairId: string, meta: Partial<RequestMeta> = {}): Promise<OwnedChair & { waitingForAddress: boolean }> {
    return this.deps.runInTransaction(async (tx) => {
      const { chair, location } = await this.ownedChair(user, chairId, tx);
      const outcome = chair.listing.publish(this.now(), location.reviewState === "APPROVED", currentRates(chair.rateVersions), chair.hours);
      await this.deps.chairs.saveListing(chair.listing, tx);
      if (outcome === "WAITING_FOR_ADDRESS") {
        await this.audit(AUDIT_ACTIONS.chairPublishWaiting, user.id, chair.id, meta, {}, tx);
        return { chair, location, waitingForAddress: true };
      }
      await this.audit(AUDIT_ACTIONS.chairPublished, user.id, chair.id, meta, {}, tx);
      await this.deps.notify?.toStaff(
        rolesWithPermission("verification.review"),
        { type: "ADMIN_CHAIR_PUBLISHED", data: { code: chair.code, municipality: location.municipality }, link: NOTIFICATION_LINKS.adminVerification },
        tx,
        user.id,
      );
      return { chair, location, waitingForAddress: false };
    });
  }

  /**
   * Staff approved an address (called inside their review transaction): chairs whose owner already pressed Publish
   * are published now; the owners hear which were published and which still wait for them (drafts, or something
   * missing). Staff hear about the new listings as usual, except the reviewer.
   */
  async publishAfterAddressApproval(locationId: string, context: { reviewerId: string; address: string }, db: TransactionClient): Promise<void> {
    const now = this.now();
    let published = 0;
    let waiting = 0;
    for (const chair of await this.deps.chairs.listForLocation(locationId, db)) {
      const listing = chair.listing;
      if (listing.state === "PUBLISHED" || listing.state === "PENDING_REVIEW" || listing.state === "REJECTED") continue;
      if (!listing.publishWhenApproved) {
        if (listing.state === "DRAFT") waiting += 1;
        continue;
      }
      try {
        listing.publish(now, true, currentRates(chair.rateVersions), chair.hours);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        listing.unpublish(); // Something is missing now (e.g. the hours were removed): the owner publishes it himself.
        await this.deps.chairs.saveListing(listing, db);
        waiting += 1;
        continue;
      }
      await this.deps.chairs.saveListing(listing, db);
      await this.audit(AUDIT_ACTIONS.chairPublished, context.reviewerId, chair.id, {}, { afterAddressApproval: true }, db);
      await this.deps.notify?.toStaff(
        rolesWithPermission("verification.review"),
        { type: "ADMIN_CHAIR_PUBLISHED", data: { code: chair.code, municipality: context.address }, link: NOTIFICATION_LINKS.adminVerification },
        db,
        context.reviewerId,
      );
      published += 1;
    }
    if (!published && !waiting) return;
    const owners = (await this.deps.locationOwnerIds?.(locationId, db)) ?? [];
    if (published)
      await this.deps.notify?.toUsers(owners, { type: "CHAIRS_PUBLISHED", data: { count: published, address: context.address }, link: NOTIFICATION_LINKS.myClinics }, db);
    if (waiting)
      await this.deps.notify?.toUsers(owners, { type: "CHAIRS_READY_TO_PUBLISH", data: { count: waiting, address: context.address }, link: NOTIFICATION_LINKS.myClinics }, db);
  }

  /**
   * Sets when the chair can be rented: the whole week, per weekday up to 2 intervals (400 OPENING_HOURS_INVALID).
   * By the hour the renter picks hours inside them; by the day or month they are worked in full. Accepted rentals keep
   * their times. Independent of the address's patient hours.
   */
  async setHours(user: User, chairId: string, days: OpeningDay[], meta: Partial<RequestMeta> = {}): Promise<OwnedChair> {
    const week = normalizeOpeningHours(days);
    return this.deps.runInTransaction(async (tx) => {
      const { chair, location } = await this.ownedChair(user, chairId, tx);
      await this.deps.chairs.replaceHours(chair.id, week, tx);
      await this.audit(AUDIT_ACTIONS.chairHoursUpdated, user.id, chair.id, meta, { openDays: week.length }, tx);
      return { chair: (await this.deps.chairs.findById(chair.id, tx))!, location };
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

  /** Removes the chair with its listing, prices and past rentals; not while rentals are waiting or running (409 CHAIR_IN_USE). */
  async delete(user: User, chairId: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    await this.deps.runInTransaction(async (tx) => {
      const { chair } = await this.ownedChair(user, chairId, tx);
      if (await this.deps.hasActiveRentals?.(chair.id, tx)) throw new ChairInUseError();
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
      if (await this.deps.practices.isLocationOwner(actor.id, chair.locationId, tx)) throw new ForbiddenError("You cannot review chairs of your own clinic.");
      const wasTakenDown = chair.listing.state === "REJECTED";
      chair.listing.review(decision, actor.id, this.now(), reason);
      await this.deps.chairs.saveListing(chair.listing, tx);
      await this.audit(AUDIT_ACTIONS.chairReviewed, actor.id, chair.id, meta, { decision }, tx);
      // The owner hears about a take-down, and about a reactivation; a plain "checked" needs no message.
      const reactivated = decision === "APPROVED" && wasTakenDown;
      if ((decision === "REJECTED" || reactivated) && this.deps.notify) {
        await this.deps.notify.toUsers(
          (await this.deps.locationOwnerIds?.(chair.locationId, tx)) ?? [],
          { type: decision === "REJECTED" ? "CHAIR_TAKEN_DOWN" : "CHAIR_REACTIVATED", data: { code: chair.code, reason: decision === "REJECTED" ? reason : null }, link: NOTIFICATION_LINKS.myClinics },
          tx,
        );
      }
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
