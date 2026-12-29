import { assertHasPermission, rolesWithPermission, type UserRead as User } from "@/modules/identity";
import { idFromSlug, type DirectoryProfile } from "@/modules/directory";
import { containsContactDetails } from "@/modules/rent-a-chair";
import { NOTIFICATION_LINKS, type Notifier } from "@/modules/notifications";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";
import { reviewDeadline, type ReviewPart } from "../models/review.model";
import { AppointmentContactDetailsError, AppointmentNotFoundError, BookingOptionNotFoundError, ReviewNotAllowedError, ReviewNotFoundError } from "../errors/appointments.errors";
import type { AppointmentsRepository } from "../repositories/appointments.repository";
import type { ModerationFilter, RatingSummary, ReviewView, ReviewsRepository } from "../repositories/reviews.repository";

export interface ReviewsServiceDeps {
  reviews: ReviewsRepository;
  appointments: AppointmentsRepository;
  listedDentist: (id: string, now?: Date, db?: DbClient) => Promise<DirectoryProfile | null>;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  notify?: Notifier;
  now?: () => Date;
}

/**
 * Patient reviews of completed visits (28 Dec 2026). The patient reviews once, within 30 days of the dentist marking
 * the visit completed; stars count at once, the comment and the dentist's reply are public after staff approve them.
 * Staff (verification.review, like the other public content) approve, reject with a reason, or hide a review.
 */
export class ReviewsService {
  constructor(private readonly deps: ReviewsServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async create(user: User, appointmentId: string, input: { rating: number; comment: string }, meta: Partial<RequestMeta> = {}): Promise<ReviewView> {
    const comment = input.comment.trim();
    if (comment && containsContactDetails(comment)) throw new AppointmentContactDetailsError();
    const now = this.now();
    const id = await this.deps.runInTransaction(async (tx) => {
      const appointment = await this.deps.appointments.findById(appointmentId, tx);
      if (!appointment || appointment.patientId !== user.id) throw new AppointmentNotFoundError();
      const p = appointment.toSnapshot();
      if (p.status !== "COMPLETED" || !p.closedAt) throw new ReviewNotAllowedError("NOT_COMPLETED");
      if (now.getTime() > reviewDeadline(p.closedAt).getTime()) throw new ReviewNotAllowedError("EXPIRED");
      if (await this.deps.reviews.findByAppointment(appointmentId, tx)) throw new ReviewNotAllowedError("ALREADY_REVIEWED");
      const review = await this.deps.reviews.create(
        { appointmentId, patientId: user.id, dentistId: p.dentistId, rating: input.rating, comment, commentState: comment ? "PENDING" : "NONE" },
        tx,
      );
      await this.audit(AUDIT_ACTIONS.reviewCreated, user.id, review.id, meta, { rating: input.rating, comment: Boolean(comment) }, tx);
      await this.deps.notify?.toUsers([p.dentistId], { type: "REVIEW_RECEIVED", link: NOTIFICATION_LINKS.dentistReviews, data: { rating: input.rating, service: p.serviceCode ?? p.serviceName ?? "" } }, tx);
      if (comment) await this.toStaff({ part: "COMMENT", rating: input.rating }, tx, user.id);
      return review.id;
    });
    return this.view(id);
  }

  /** The dentist's one public reply (again after a rejection); public once staff approve it. */
  async reply(user: User, reviewId: string, text: string, meta: Partial<RequestMeta> = {}): Promise<ReviewView> {
    const reply = text.trim();
    if (containsContactDetails(reply)) throw new AppointmentContactDetailsError();
    await this.deps.runInTransaction(async (tx) => {
      const review = await this.deps.reviews.findById(reviewId, tx);
      if (!review || review.dentistId !== user.id) throw new ReviewNotFoundError();
      review.reply(reply, this.now());
      await this.deps.reviews.save(review, tx);
      await this.audit(AUDIT_ACTIONS.reviewReplied, user.id, reviewId, meta, {}, tx);
      await this.toStaff({ part: "REPLY" }, tx, user.id);
    });
    return this.view(reviewId);
  }

  /** The dentist's reviews (all, with their states), and the summary the public sees. */
  async listReceived(user: User, page: PageRequest): Promise<{ items: ReviewView[]; meta: PageMeta; summary: RatingSummary }> {
    const [{ items, total }, summary] = await Promise.all([this.deps.reviews.listForDentist(user.id, toSkipTake(page)), this.deps.reviews.summary(user.id)]);
    return { items, meta: buildPageMeta(page, total), summary };
  }

  /** The patient's own reviews (all states: they see whether a text waits, was approved or rejected, and why). */
  async listMine(user: User, page: PageRequest): Promise<{ items: ReviewView[]; meta: PageMeta }> {
    const { items, total } = await this.deps.reviews.listForPatient(user.id, toSkipTake(page));
    return { items, meta: buildPageMeta(page, total) };
  }

  /** Public: a listed dentist's reviews (texts only once approved) and their rating. */
  async listPublic(slug: string, page: PageRequest): Promise<{ items: ReviewView[]; meta: PageMeta; summary: RatingSummary }> {
    const id = idFromSlug(slug);
    if (!id || !(await this.deps.listedDentist(id, this.now()))) throw new BookingOptionNotFoundError("DENTIST");
    const [{ items, total }, summary] = await Promise.all([this.deps.reviews.listPublic(id, toSkipTake(page)), this.deps.reviews.summary(id)]);
    return { items, meta: buildPageMeta(page, total), summary };
  }

  async listForModeration(actor: User, filter: ModerationFilter, page: PageRequest): Promise<{ items: ReviewView[]; meta: PageMeta }> {
    assertHasPermission(actor, "verification.review");
    const { items, total } = await this.deps.reviews.listForModeration(filter, toSkipTake(page));
    return { items, meta: buildPageMeta(page, total) };
  }

  /** Staff approve or reject a comment or reply; on a rejection its author is told the reason. */
  async moderate(actor: User, reviewId: string, input: { part: ReviewPart; decision: "APPROVED" | "REJECTED"; reason?: string | null }, meta: Partial<RequestMeta> = {}): Promise<ReviewView> {
    assertHasPermission(actor, "verification.review");
    const reason = input.reason?.trim() || null;
    await this.deps.runInTransaction(async (tx) => {
      const review = await this.deps.reviews.findById(reviewId, tx);
      if (!review) throw new ReviewNotFoundError();
      review.moderate(input.part, input.decision, reason);
      await this.deps.reviews.save(review, tx);
      await this.audit(AUDIT_ACTIONS.reviewModerated, actor.id, reviewId, meta, { part: input.part, decision: input.decision }, tx);
      if (input.decision === "REJECTED") {
        const author = input.part === "COMMENT" ? review.patientId : review.dentistId;
        const link = input.part === "COMMENT" ? NOTIFICATION_LINKS.patientAppointments : NOTIFICATION_LINKS.dentistReviews;
        await this.deps.notify?.toUsers([author], { type: "REVIEW_REJECTED", link, data: { part: input.part, reason } }, tx);
      }
    });
    return this.view(reviewId);
  }

  /** Staff hide a review (stars included) with a reason, or show it again. */
  async setHidden(actor: User, reviewId: string, hidden: boolean, reason: string | null, meta: Partial<RequestMeta> = {}): Promise<ReviewView> {
    assertHasPermission(actor, "verification.review");
    await this.deps.runInTransaction(async (tx) => {
      const review = await this.deps.reviews.findById(reviewId, tx);
      if (!review) throw new ReviewNotFoundError();
      review.setHidden(hidden, reason?.trim() || null, this.now());
      await this.deps.reviews.save(review, tx);
      await this.audit(AUDIT_ACTIONS.reviewHidden, actor.id, reviewId, meta, { hidden }, tx);
    });
    return this.view(reviewId);
  }

  private async view(id: string): Promise<ReviewView> {
    const found = await this.deps.reviews.findView(id);
    if (!found) throw new ReviewNotFoundError();
    return found;
  }

  private toStaff(data: { part: ReviewPart; rating?: number }, db: DbClient, exceptUserId: string): Promise<void> {
    return this.deps.notify?.toStaff(rolesWithPermission("verification.review"), { type: "ADMIN_REVIEW_TO_CHECK", link: NOTIFICATION_LINKS.adminVerification, data }, db, exceptUserId) ?? Promise.resolve();
  }

  private audit(action: AuditAction, actorUserId: string, id: string, meta: Partial<RequestMeta>, metadata: AuditMetadata, db: DbClient): Promise<void> {
    return this.deps.audit.record({ action, entityType: "appointment_review", entityId: id, actorUserId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata }, db);
  }
}
