import { assertVerifiedDentist, type getLocationSummary, type isLocationOwner } from "@/modules/practices";
import type { AccountDeactivatedHandler, UserRead as User } from "@/modules/identity";
import { NOTIFICATION_LINKS, type NotificationData, type NotificationType, type Notifier } from "@/modules/notifications";
import { ForbiddenError } from "@/platform/errors/app.errors";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";
import { currentRates } from "../models/chair.model";
import {
  BLOCK_DAYS,
  CANCEL_LIMIT,
  CANCEL_WINDOW_DAYS,
  ChairRental,
  periodsOverlap,
  toRentalPeriod,
  type RentalPeriodInput,
  type RentalSide,
  type RentalStatus,
} from "../models/rental.model";
import { ChairNotFoundError } from "../errors/chairs.errors";
import { ChairNotAvailableError, OwnChairError, RentalBlockedError, RentalDuplicateError, RentalNotFoundError, RentalPeriodError } from "../errors/rentals.errors";
import type { ChairsRepository } from "../repositories/chairs.repository";
import type { RentalView, RentalsRepository } from "../repositories/rentals.repository";
import type { ReviewsRepository } from "../repositories/reviews.repository";
import { NO_RATING, writeReview, type RatingSummary, type ReviewProps } from "../models/review.model";

export interface RentalsServiceDeps {
  rentals: RentalsRepository;
  reviews: ReviewsRepository;
  chairs: ChairsRepository;
  practices: {
    getLocationSummary: typeof getLocationSummary;
    isLocationOwner: typeof isLocationOwner;
  };
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
  /** The platform's commission now (basis points), frozen on each new request; 0 when not given. */
  commissionBasisPoints?: (db?: DbClient) => Promise<number>;
  /** Notifications to the other side of each step (requests, decisions, cancellations, ratings). */
  notify?: Notifier;
  /** Active owners of an address (the host side of a rental). */
  locationOwnerIds?: (locationId: string, db?: DbClient) => Promise<string[]>;
  /** Gives the renter the usual services of their specialty when they have none (shown in "Find a dentist"). */
  ensureRenterServices?: (userId: string, db: TransactionClient) => Promise<boolean>;
}

export interface RentalRequestInput {
  period: RentalPeriodInput;
  message?: string;
}

/**
 * Runs inside the cancellation transaction of an accepted rental (e.g. appointments cancels the renter's patient visits
 * at that chair and tells the patients). Returns how many visits it cancelled.
 */
export type RentalCancelledHandler = (
  rental: { id: string; renterId: string },
  /** `side` PLATFORM: staff ended it (e.g. an account was suspended). */
  context: { actorId: string; side: RentalSide | "PLATFORM"; reason: string | null },
  db: TransactionClient,
) => Promise<number>;

/** Upcoming patient visits per rental (the renter's appointments at that chair), for the rental cards. */
export type RentalAppointmentsCounter = (rentalIds: string[], db?: DbClient) => Promise<Map<string, number>>;

/** A rental with its ratings and both people's rating so far. */
export interface RentalDetails extends RentalView {
  /** Upcoming patient visits booked with the renter at this chair (cancelling the rental cancels them). */
  appointments: number;
  reviews: ReviewProps[];
  /** The renter's visible ratings as a renter. */
  renterRating: RatingSummary;
  /** The host's (the owner who accepted, else the first owner) visible ratings as a host. */
  hostId: string | null;
  hostRating: RatingSummary;
}

export interface RatingInput {
  stars: number;
  comment?: string;
}

/** One side's cancellations within the last 90 days and any block in force. */
export interface SideStanding {
  cancellations: number;
  limit: number;
  windowDays: number;
  blockedUntil: Date | null;
}

export interface RentalStanding {
  renter: SideStanding;
  host: SideStanding;
}

export interface RentalListRequest extends PageRequest {
  statuses?: RentalStatus[];
  chairId?: string;
}

/**
 * Rent a Chair, step C (21 Dec 2026): a verified dentist asks to rent a found chair; the clinic owner accepts or declines.
 * Accepting locks the chair, refuses a time already given to someone else, and declines the other waiting requests
 * for overlapping times automatically. Names, the exact address and contact details are shown only after acceptance.
 */
export class RentalsService {
  constructor(private readonly deps: RentalsServiceDeps) {}

  private readonly cancelledHandlers: RentalCancelledHandler[] = [];
  private appointmentsCounter: RentalAppointmentsCounter | null = null;

  /** Another module reacts to a cancelled rental (inside its transaction). */
  onRentalCancelled(handler: RentalCancelledHandler): void {
    this.cancelledHandlers.push(handler);
  }

  /** Another module counts the patient visits that depend on rentals. */
  countAppointmentsWith(counter: RentalAppointmentsCounter): void {
    this.appointmentsCounter = counter;
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  /** A verified dentist asks for a published chair of another clinic. */
  async request(user: User, chairId: string, input: RentalRequestInput, meta: Partial<RequestMeta> = {}): Promise<RentalDetails> {
    assertVerifiedDentist(user);
    const now = this.now();
    const blocked = await this.deps.rentals.blockedUntil(user.id, "RENTER", now);
    if (blocked) throw new RentalBlockedError(blocked);
    const id = await this.deps.runInTransaction(async (tx) => {
      const found = await this.deps.chairs.findPublished(chairId, user.id, tx);
      if (!found) throw new ChairNotFoundError();
      if (found.ownedBySearcher) throw new OwnChairError();
      // A host blocked for cancelling has every chair hidden.
      if (found.hostId && (await this.deps.rentals.blockedUntil(found.hostId, "HOST", now, tx))) throw new ChairNotFoundError();
      const location = await this.deps.practices.getLocationSummary(found.chair.locationId, tx);
      if (!location) throw new ChairNotFoundError();
      const rate = currentRates(found.chair.rateVersions).find((version) => version.unit === input.period.unit);
      if (!rate) throw new RentalPeriodError("UNIT_NOT_OFFERED");
      // Hourly: inside the chair's hours. Day and month: worked in the clinic's rental hours on each open day.
      const period = toRentalPeriod(input.period, location.timezone, { hours: found.chair.hours });
      const commissionBasisPoints = (await this.deps.commissionBasisPoints?.(tx)) ?? 0;
      const props = ChairRental.request({ chairId, renterId: user.id, period, rate, message: input.message ?? "", now, commissionBasisPoints });

      await this.deps.rentals.lockChair(chairId, tx);
      const clashing = async (statuses: RentalStatus[]) =>
        (await this.deps.rentals.findOverlapping(chairId, period.startsAt, period.endsAt, statuses, tx)).filter((other) =>
          periodsOverlap(other.toSnapshot(), period, location.timezone),
        );
      if ((await clashing(["ACCEPTED"])).length) throw new ChairNotAvailableError();
      const mine = await clashing(["PENDING"]);
      if (mine.some((rental) => rental.renterId === user.id && rental.statusAt(now) === "PENDING")) throw new RentalDuplicateError();

      const rental = await this.deps.rentals.create(props, tx);
      await this.audit(AUDIT_ACTIONS.rentalRequested, user.id, rental.id, meta, { chairId, unit: rental.unit, quantity: rental.quantity }, tx);
      await this.notifyRental(rental.toSnapshot(), "HOST", "RENTAL_REQUESTED", tx, { quantity: rental.quantity });
      return rental.id;
    });
    return this.details(id);
  }

  /** The dentist's own requests and rentals. */
  async listMine(user: User, query: RentalListRequest): Promise<{ items: RentalDetails[]; meta: PageMeta }> {
    await this.deps.rentals.expireStale(this.now());
    const { items, total } = await this.deps.rentals.list({ renterId: user.id, statuses: query.statuses, chairId: query.chairId, ...toSkipTake(query) });
    return { items: await this.enrich(items), meta: buildPageMeta(query, total) };
  }

  /** Requests and rentals for chairs of the clinics the user owns: who, which chair, when, how much. */
  async listIncoming(user: User, query: RentalListRequest): Promise<{ items: RentalDetails[]; meta: PageMeta }> {
    await this.deps.rentals.expireStale(this.now());
    const { items, total } = await this.deps.rentals.list({ ownerId: user.id, statuses: query.statuses, chairId: query.chairId, ...toSkipTake(query) });
    return { items: await this.enrich(items), meta: buildPageMeta(query, total) };
  }

  /** One rental, for its renter or an owner of the clinic. */
  async get(user: User, rentalId: string): Promise<RentalDetails> {
    const view = await this.deps.rentals.findView(rentalId);
    if (!view || !this.involves(view, user.id)) throw new RentalNotFoundError();
    return (await this.enrich([view]))[0]!;
  }

  /** The owner accepts; overlapping waiting requests are declined automatically. */
  async accept(user: User, rentalId: string, meta: Partial<RequestMeta> = {}): Promise<{ view: RentalDetails; autoDeclined: number }> {
    assertVerifiedDentist(user);
    const now = this.now();
    const autoDeclined = await this.deps.runInTransaction(async (tx) => {
      const chairId = await this.ownedRentalChair(user, rentalId, tx);
      await this.deps.rentals.lockChair(chairId, tx);
      const rental = (await this.deps.rentals.findById(rentalId, tx))!;
      const timeZone = await this.chairTimeZone(chairId, tx);
      const clashing = async (statuses: RentalStatus[]) =>
        (await this.deps.rentals.findOverlapping(chairId, rental.startsAt, rental.endsAt, statuses, tx)).filter(
          (other) => other.id !== rental.id && rental.overlaps(other.toSnapshot(), timeZone),
        );
      if ((await clashing(["ACCEPTED"])).length) throw new ChairNotAvailableError();
      rental.accept(user.id, now);
      await this.deps.rentals.save(rental, tx);
      await this.audit(AUDIT_ACTIONS.rentalAccepted, user.id, rental.id, meta, {}, tx);
      // The renter appears in "Find a dentist" on these days; without services of their own they get the usual ones.
      await this.deps.ensureRenterServices?.(rental.renterId, tx);
      await this.notifyRental(rental.toSnapshot(), "RENTER", "RENTAL_ACCEPTED", tx);

      const others = await clashing(["PENDING"]);
      let declined = 0;
      for (const other of others) {
        if (other.id === rental.id) continue;
        if (other.statusAt(now) !== "PENDING") {
          other.expire();
          await this.deps.rentals.save(other, tx);
          continue;
        }
        other.decline(null, now, null, true);
        await this.deps.rentals.save(other, tx);
        await this.audit(AUDIT_ACTIONS.rentalAutoDeclined, user.id, other.id, meta, { acceptedRentalId: rental.id }, tx);
        await this.notifyRental(other.toSnapshot(), "RENTER", "RENTAL_AUTO_DECLINED", tx);
        declined += 1;
      }
      return declined;
    }).catch(async (error: unknown) => {
      // An expired request is stored as EXPIRED even though the acceptance failed.
      await this.deps.rentals.expireStale(now);
      throw error;
    });
    return { view: await this.details(rentalId), autoDeclined };
  }

  /** The owner declines, with an optional reason the requester sees. */
  async decline(user: User, rentalId: string, reason: string | null, meta: Partial<RequestMeta> = {}): Promise<RentalDetails> {
    const now = this.now();
    await this.deps.runInTransaction(async (tx) => {
      await this.ownedRentalChair(user, rentalId, tx);
      const rental = (await this.deps.rentals.findById(rentalId, tx))!;
      rental.decline(user.id, now, reason);
      await this.deps.rentals.save(rental, tx);
      await this.audit(AUDIT_ACTIONS.rentalDeclined, user.id, rental.id, meta, {}, tx);
      await this.notifyRental(rental.toSnapshot(), "RENTER", "RENTAL_DECLINED", tx, { reason: reason?.trim() || null });
    }).catch(async (error: unknown) => {
      await this.deps.rentals.expireStale(now);
      throw error;
    });
    return this.details(rentalId);
  }

  /** The renter shows or hides these days at this address in "Find a dentist" (the owner must allow it too). */
  async setShownInDirectory(user: User, rentalId: string, shown: boolean, meta: Partial<RequestMeta> = {}): Promise<RentalDetails> {
    await this.deps.runInTransaction(async (tx) => {
      const rental = await this.deps.rentals.findById(rentalId, tx);
      if (!rental || rental.renterId !== user.id) throw new RentalNotFoundError();
      rental.setShownInDirectory(shown);
      await this.deps.rentals.save(rental, tx);
      await this.audit(AUDIT_ACTIONS.rentalDirectoryChanged, user.id, rental.id, meta, { shown }, tx);
    });
    return this.details(rentalId);
  }

  /** The requester takes back a request that is still waiting. */
  async withdraw(user: User, rentalId: string, meta: Partial<RequestMeta> = {}): Promise<RentalDetails> {
    const now = this.now();
    await this.deps.runInTransaction(async (tx) => {
      const rental = await this.deps.rentals.findById(rentalId, tx);
      if (!rental || rental.renterId !== user.id) throw new RentalNotFoundError();
      rental.withdraw(now);
      await this.deps.rentals.save(rental, tx);
      await this.audit(AUDIT_ACTIONS.rentalWithdrawn, user.id, rental.id, meta, {}, tx);
      await this.notifyRental(rental.toSnapshot(), "HOST", "RENTAL_WITHDRAWN", tx);
    }).catch(async (error: unknown) => {
      await this.deps.rentals.expireStale(now);
      throw error;
    });
    return this.details(rentalId);
  }

  /**
   * Either side cancels an accepted rental, at least 48 hours before it starts. The 3rd cancellation by the same
   * person on the same side within 90 days blocks that side for 14 days: a renter cannot send requests, a host has
   * every chair hidden from Find a chair. Rentals already accepted stay as they are.
   */
  async cancel(user: User, rentalId: string, reason: string | null, meta: Partial<RequestMeta> = {}): Promise<{ view: RentalDetails; standing: SideStanding; appointmentsCancelled: number }> {
    const now = this.now();
    let appointmentsCancelled = 0;
    const side = await this.deps.runInTransaction(async (tx) => {
      const rental = await this.deps.rentals.findById(rentalId, tx);
      if (!rental) throw new RentalNotFoundError();
      let side: RentalSide = "RENTER";
      if (rental.renterId !== user.id) {
        const chair = await this.deps.chairs.findById(rental.chairId, tx);
        if (!chair || !(await this.deps.practices.isLocationOwner(user.id, chair.locationId, tx))) throw new RentalNotFoundError();
        side = "HOST";
      }
      rental.cancel(side, user.id, now, reason);
      await this.deps.rentals.save(rental, tx);
      // The renter's patient visits at this chair are cancelled with it, and the patients told.
      for (const handler of this.cancelledHandlers) {
        appointmentsCancelled += await handler({ id: rental.id, renterId: rental.renterId }, { actorId: user.id, side, reason: reason?.trim() || null }, tx);
      }
      await this.audit(AUDIT_ACTIONS.rentalCancelled, user.id, rental.id, meta, { side, appointmentsCancelled }, tx);
      // The other side hears about it.
      await this.notifyRental(rental.toSnapshot(), side === "RENTER" ? "HOST" : "RENTER", "RENTAL_CANCELLED", tx, { by: side, reason: reason?.trim() || null, appointmentsCancelled });
      const count = await this.deps.rentals.countCancellations(user.id, side, this.windowStart(now), tx);
      if (count >= CANCEL_LIMIT) {
        const until = new Date(now.getTime() + BLOCK_DAYS * 86_400_000);
        await this.deps.rentals.createBlock({ userId: user.id, side, until, rentalId: rental.id }, tx);
        await this.audit(AUDIT_ACTIONS.rentalBlocked, user.id, rental.id, meta, { side, until: until.toISOString(), cancellations: count }, tx);
        await this.deps.notify?.toUsers(
          [user.id],
          { type: "RENTAL_BLOCKED", data: { side, until: until.toISOString(), cancellations: count }, link: side === "RENTER" ? NOTIFICATION_LINKS.myRentals : NOTIFICATION_LINKS.chairRequests },
          tx,
        );
      }
      return side;
    });
    const standing = await this.standing(user);
    return { view: await this.details(rentalId), standing: side === "RENTER" ? standing.renter : standing.host, appointmentsCancelled };
  }

  /**
   * For identity: an account that can no longer be used (suspended, closing, closed) leaves its chair rentals, as renter
   * and as owner. Accepted rentals not ended yet are cancelled by the platform (never counted against anyone; the
   * renter's patient visits there are cancelled too) and the other side is told; waiting requests are closed: the
   * person's own requests withdrawn, requests to their chairs declined (the renter is told).
   */
  readonly endForDeactivatedAccount: AccountDeactivatedHandler = async (user, context, tx) => {
    const now = this.now();
    let rentalsCancelled = 0;
    let rentalRequestsClosed = 0;
    let appointmentsCancelled = 0;
    for (const rental of await this.deps.rentals.openForUser(user.id, now, tx)) {
      const asRenter = rental.renterId === user.id;
      const status = rental.statusAt(now);
      if (status === "ACCEPTED") {
        rental.cancelByPlatform(context.actorId, now);
        await this.deps.rentals.save(rental, tx);
        let visits = 0;
        for (const handler of this.cancelledHandlers) visits += await handler({ id: rental.id, renterId: rental.renterId }, { actorId: context.actorId, side: "PLATFORM", reason: null }, tx);
        appointmentsCancelled += visits;
        rentalsCancelled += 1;
        await this.audit(AUDIT_ACTIONS.rentalCancelled, context.actorId, rental.id, {}, { side: "PLATFORM", cause: "ACCOUNT_INACTIVE", userId: user.id, appointmentsCancelled: visits }, tx);
        await this.notifyRental(rental.toSnapshot(), asRenter ? "HOST" : "RENTER", "RENTAL_CANCELLED", tx, { by: "PLATFORM", reason: null, appointmentsCancelled: visits });
      } else if (status === "PENDING") {
        if (asRenter) {
          rental.withdraw(now);
        } else {
          rental.decline(null, now, null);
          await this.notifyRental(rental.toSnapshot(), "RENTER", "RENTAL_DECLINED", tx);
        }
        await this.deps.rentals.save(rental, tx);
        rentalRequestsClosed += 1;
      } else if (status === "EXPIRED" && rental.expire()) {
        await this.deps.rentals.save(rental, tx);
      }
    }
    return { rentalsCancelled, rentalRequestsClosed, appointmentsCancelled };
  };

  /** How many cancellations the user made on each side within 90 days, and any block in force. */
  async standing(user: User): Promise<RentalStanding> {
    const now = this.now();
    const since = this.windowStart(now);
    const side = async (name: RentalSide): Promise<SideStanding> => ({
      cancellations: await this.deps.rentals.countCancellations(user.id, name, since),
      limit: CANCEL_LIMIT,
      windowDays: CANCEL_WINDOW_DAYS,
      blockedUntil: await this.deps.rentals.blockedUntil(user.id, name, now),
    });
    return { renter: await side("RENTER"), host: await side("HOST") };
  }

  /** Hosts whose chairs are hidden right now (for Find a chair). */
  async blockedHosts(): Promise<Set<string>> {
    return this.deps.rentals.blockedUserIds("HOST", this.now());
  }

  private windowStart(now: Date): Date {
    return new Date(now.getTime() - CANCEL_WINDOW_DAYS * 86_400_000);
  }

  /**
   * After an accepted rental ends, each side rates the other once within 14 days (1–5 stars, optional comment).
   * When the other side has already rated, both ratings become visible now; otherwise when the 14 days are over.
   */
  async rate(user: User, rentalId: string, input: RatingInput, meta: Partial<RequestMeta> = {}): Promise<RentalDetails> {
    const now = this.now();
    await this.deps.runInTransaction(async (tx) => {
      const rental = await this.deps.rentals.findById(rentalId, tx);
      if (!rental) throw new RentalNotFoundError();
      let authorIsOwner = false;
      if (rental.renterId !== user.id) {
        const chair = await this.deps.chairs.findById(rental.chairId, tx);
        if (!chair || !(await this.deps.practices.isLocationOwner(user.id, chair.locationId, tx))) throw new RentalNotFoundError();
        authorIsOwner = true;
      }
      const existing = await this.deps.reviews.listForRentals([rental.id], tx);
      const review = writeReview({ rental: rental.toSnapshot(), authorId: user.id, authorIsOwner, stars: input.stars, comment: input.comment ?? "", existing, now });
      await this.deps.reviews.create(review, tx);
      if (review.visibleAt.getTime() === now.getTime()) await this.deps.reviews.makeVisible(rental.id, now, tx);
      await this.audit(AUDIT_ACTIONS.rentalReviewed, user.id, rental.id, meta, { subjectRole: review.subjectRole, stars: review.stars }, tx);
      // The stars stay hidden until the other side rates too (or 14 days pass): the message only says a rating came.
      await this.notifyRental(rental.toSnapshot(), authorIsOwner ? "RENTER" : "HOST", "RENTAL_REVIEWED", tx);
    });
    return this.details(rentalId);
  }

  /** Visible host ratings of these people (for Find a chair). */
  async hostRatings(userIds: string[]): Promise<Map<string, RatingSummary>> {
    return this.deps.reviews.ratings(userIds, "HOST", this.now());
  }

  /** For the practices module: waiting or current rentals at an address block deactivating or deleting it. */
  async hasActiveAtLocation(locationId: string, db: DbClient): Promise<boolean> {
    return (await this.deps.rentals.countActive({ locationId }, this.now(), db)) > 0;
  }

  /** For chair deletion: waiting or current rentals of the chair. */
  async hasActiveForChair(chairId: string, db: DbClient): Promise<boolean> {
    return (await this.deps.rentals.countActive({ chairId }, this.now(), db)) > 0;
  }

  private async details(rentalId: string): Promise<RentalDetails> {
    return (await this.enrich([(await this.deps.rentals.findView(rentalId))!]))[0]!;
  }

  /** Adds each rental's ratings and both people's rating summaries. */
  private async enrich(views: RentalView[]): Promise<RentalDetails[]> {
    const now = this.now();
    const hostOf = (view: RentalView) => view.rental.toSnapshot().decidedById ?? view.owners[0]?.id ?? null;
    const [reviews, renterRatings, hostRatings, appointments] = await Promise.all([
      this.deps.reviews.listForRentals(views.map((view) => view.rental.id)),
      this.deps.reviews.ratings(views.map((view) => view.rental.renterId), "RENTER", now),
      this.deps.reviews.ratings(views.map(hostOf).filter((id): id is string => Boolean(id)), "HOST", now),
      this.appointmentsCounter ? this.appointmentsCounter(views.map((view) => view.rental.id)) : Promise.resolve(new Map<string, number>()),
    ]);
    return views.map((view) => {
      const hostId = hostOf(view);
      return {
        ...view,
        reviews: reviews.filter((review) => review.rentalId === view.rental.id),
        appointments: appointments.get(view.rental.id) ?? 0,
        renterRating: renterRatings.get(view.rental.renterId) ?? NO_RATING,
        hostId,
        hostRating: (hostId && hostRatings.get(hostId)) || NO_RATING,
      };
    });
  }

  private involves(view: RentalView, userId: string): boolean {
    return view.rental.renterId === userId || view.owners.some((owner) => owner.id === userId);
  }

  /** The rental's chair id, if the user owns its clinic (else 404, or 403 for the requester). */
  /** The time zone of the chair's address (working times are local). */
  private async chairTimeZone(chairId: string, db: DbClient): Promise<string> {
    const chair = await this.deps.chairs.findById(chairId, db);
    const location = chair ? await this.deps.practices.getLocationSummary(chair.locationId, db) : null;
    return location?.timezone ?? "Europe/Athens";
  }

  private async ownedRentalChair(user: User, rentalId: string, tx: TransactionClient): Promise<string> {
    const rental = await this.deps.rentals.findById(rentalId, tx);
    if (!rental) throw new RentalNotFoundError();
    const chair = await this.deps.chairs.findById(rental.chairId, tx);
    if (!chair) throw new RentalNotFoundError();
    if (!(await this.deps.practices.isLocationOwner(user.id, chair.locationId, tx))) {
      if (rental.renterId === user.id) throw new ForbiddenError("Only the clinic owner decides on this request.");
      throw new RentalNotFoundError();
    }
    return chair.id;
  }

  /**
   * Tells one side of a rental what happened: the renter, or every owner of the chair's clinic. The text gets the
   * chair's name and the start; never contact details (those stay behind acceptance).
   */
  private async notifyRental(rental: { chairId: string; renterId: string; startsAt: Date; unit: string }, to: "RENTER" | "HOST", type: NotificationType, db: DbClient, data: NotificationData = {}): Promise<void> {
    if (!this.deps.notify) return;
    const chair = await this.deps.chairs.findById(rental.chairId, db);
    const recipients = to === "RENTER" ? [rental.renterId] : chair ? ((await this.deps.locationOwnerIds?.(chair.locationId, db)) ?? []) : [];
    await this.deps.notify.toUsers(
      recipients,
      { type, data: { code: chair?.code ?? "", startsAt: rental.startsAt.toISOString(), unit: rental.unit, ...data }, link: to === "RENTER" ? NOTIFICATION_LINKS.myRentals : NOTIFICATION_LINKS.chairRequests },
      db,
    );
  }

  private audit(action: AuditAction, actorUserId: string, rentalId: string, meta: Partial<RequestMeta>, metadata: AuditMetadata, db: DbClient): Promise<void> {
    return this.deps.audit.record(
      { action, entityType: "chair_rental", entityId: rentalId, actorUserId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata },
      db,
    );
  }
}
