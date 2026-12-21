import { ConflictError } from "@/platform/errors/app.errors";
import {
  LocationNotPendingError,
  PracticeLinkNotPendingError,
  PremisesRejectionReasonRequiredError,
} from "../errors/practices.errors";

/**
 * Practice models: a clinic's premises (Location) and a dentist's right to practise there (PracticeLink).
 * No database, HTTP or other-area access here (AGENTS.md section 2).
 *
 * Rules (decided 19 Dec 2026, following the specification):
 * - A new address starts PENDING: usable privately at once, public only after an admin approves the premises.
 * - Changing the address (lines, postal code, municipality) sends an approved or rejected address back to PENDING.
 *   Changing only the label or phone does not.
 * - Each address declares how many chairs it has (decided 20 Dec 2026); the owner lists at most that many chairs.
 *   Raising the number sends the address back to PENDING so staff confirm it; lowering it does not.
 * - A rejection needs a reason the owner can act on.
 * - The owner's own link is APPROVED from the start. An associate's link starts PENDING and the owner decides.
 * - An associate may withdraw a request or leave; the owner may revoke an approved associate.
 */

export const MAX_ORGANIZATION_NAME_LENGTH = 120;
export const MAX_LEGAL_NAME_LENGTH = 200;
export const MAX_LOCATION_LABEL_LENGTH = 60;
export const MAX_ADDRESS_LINE_LENGTH = 150;
export const MAX_MUNICIPALITY_LENGTH = 100;
export const MAX_PREMISES_REASON_LENGTH = 500;
/** Chairs (treatment stations) a single address may declare. */
export const MIN_CHAIR_COUNT = 1;
export const MAX_CHAIR_COUNT = 30;

export const PREMISES_REVIEW_STATES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type PremisesReviewState = (typeof PREMISES_REVIEW_STATES)[number];
export type PremisesDecision = Exclude<PremisesReviewState, "PENDING">;

export const PRACTICE_SOURCES = ["OWNED", "HOST_ASSIGNMENT", "CHAIR_RENTAL"] as const;
export type PracticeSource = (typeof PRACTICE_SOURCES)[number];

export const PRACTICE_APPROVAL_STATES = ["PENDING", "APPROVED", "DECLINED", "REVOKED", "WITHDRAWN"] as const;
export type PracticeApprovalState = (typeof PRACTICE_APPROVAL_STATES)[number];
export type PracticeDecision = "APPROVED" | "DECLINED";

const oneLine = (value: string): string => value.trim().replace(/\s+/g, " ");
const optional = (value: string | null | undefined): string | null => (value ? oneLine(value) || null : null);

/** Greek postal codes are five digits, often written "123 45"; stored without the space. */
export function normalizePostalCode(value: string): string {
  return value.replace(/\s+/g, "");
}

export function isValidGreekPostalCode(value: string): boolean {
  return /^\d{5}$/.test(normalizePostalCode(value));
}

export interface LocationAddress {
  addressLine1: string;
  addressLine2?: string | null;
  postalCode: string;
  municipality: string;
}

export interface LocationInput extends LocationAddress {
  label?: string | null;
  phone?: string | null;
  /** Number of chairs at the address. */
  chairCount: number;
}

export interface LocationProps {
  id: string;
  organizationId: string;
  label: string | null;
  addressLine1: string;
  addressLine2: string | null;
  postalCode: string;
  municipality: string;
  countryCode: string;
  timezone: string;
  phone: string | null;
  chairCount: number;
  /** False when the owner took the address off public view (20 Dec 2026); it stays private and can be turned on again. */
  active: boolean;
  deactivatedAt: Date | null;
  reviewState: PremisesReviewState;
  submittedAt: Date;
  reviewedAt: Date | null;
  reviewedById: string | null;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewLocationValues = Omit<LocationProps, "id" | "organizationId" | "createdAt" | "updatedAt">;

/** The values to store for a location input that already passed the DTO validation. */
export function normalizeLocationInput(input: LocationInput): Pick<
  LocationProps,
  "label" | "addressLine1" | "addressLine2" | "postalCode" | "municipality" | "phone" | "chairCount"
> {
  return {
    label: optional(input.label),
    addressLine1: oneLine(input.addressLine1),
    addressLine2: optional(input.addressLine2),
    postalCode: normalizePostalCode(input.postalCode),
    municipality: oneLine(input.municipality),
    phone: optional(input.phone),
    chairCount: input.chairCount,
  };
}

export class Location {
  private constructor(private props: LocationProps) {}

  static fromPersistence(props: LocationProps): Location {
    return new Location({ ...props });
  }

  /** A new address in Greece, waiting for the premises review. */
  static newLocation(input: LocationInput, now: Date): NewLocationValues {
    return {
      ...normalizeLocationInput(input),
      countryCode: "GR",
      timezone: "Europe/Athens",
      active: true,
      deactivatedAt: null,
      reviewState: "PENDING",
      submittedAt: now,
      reviewedAt: null,
      reviewedById: null,
      rejectionReason: null,
    };
  }

  get id(): string { return this.props.id; }
  get organizationId(): string { return this.props.organizationId; }
  get label(): string | null { return this.props.label; }
  get addressLine1(): string { return this.props.addressLine1; }
  get addressLine2(): string | null { return this.props.addressLine2; }
  get postalCode(): string { return this.props.postalCode; }
  get municipality(): string { return this.props.municipality; }
  get countryCode(): string { return this.props.countryCode; }
  get timezone(): string { return this.props.timezone; }
  get phone(): string | null { return this.props.phone; }
  get chairCount(): number { return this.props.chairCount; }
  get active(): boolean { return this.props.active; }
  get deactivatedAt(): Date | null { return this.props.deactivatedAt; }
  get reviewState(): PremisesReviewState { return this.props.reviewState; }
  get submittedAt(): Date { return this.props.submittedAt; }
  get reviewedAt(): Date | null { return this.props.reviewedAt; }
  get reviewedById(): string | null { return this.props.reviewedById; }
  get rejectionReason(): string | null { return this.props.rejectionReason; }
  get createdAt(): Date { return this.props.createdAt; }
  get updatedAt(): Date { return this.props.updatedAt; }

  /** The premises review passed. */
  isApproved(): boolean {
    return this.props.reviewState === "APPROVED";
  }

  /** Shown to patients and other dentists: approved premises the owner has not deactivated. */
  isPublic(): boolean {
    return this.isApproved() && this.props.active;
  }

  /** The owner takes the address off public view. Returns false when it was already inactive. */
  deactivate(now: Date): boolean {
    if (!this.props.active) return false;
    this.props.active = false;
    this.props.deactivatedAt = now;
    return true;
  }

  /** The owner shows the address again (public once its premises are approved). Returns false when already active. */
  reactivate(): boolean {
    if (this.props.active) return false;
    this.props.active = true;
    this.props.deactivatedAt = null;
    return true;
  }

  /**
   * The owner edits the location. Returns true when the change sends it back to the premises review:
   * any address change, more chairs than before, or any edit of a rejected location (a resubmission).
   */
  edit(input: LocationInput, now: Date): boolean {
    const next = normalizeLocationInput(input);
    const addressChanged =
      next.addressLine1 !== this.props.addressLine1 ||
      next.addressLine2 !== this.props.addressLine2 ||
      next.postalCode !== this.props.postalCode ||
      next.municipality !== this.props.municipality;
    const moreChairs = next.chairCount > this.props.chairCount;
    const wasRejected = this.props.reviewState === "REJECTED";
    Object.assign(this.props, next);
    const backToReview = addressChanged || moreChairs || wasRejected;
    if (backToReview) {
      this.props.reviewState = "PENDING";
      this.props.submittedAt = now;
      this.props.reviewedAt = null;
      this.props.reviewedById = null;
      this.props.rejectionReason = null;
    }
    return backToReview;
  }

  /** An admin's premises decision; only a PENDING location is reviewed. */
  review(decision: PremisesDecision, reviewerId: string, now: Date, reason?: string | null): void {
    if (this.props.reviewState !== "PENDING") throw new LocationNotPendingError(this.props.reviewState);
    const cleanReason = reason?.trim() ?? "";
    if (decision === "REJECTED" && !cleanReason) throw new PremisesRejectionReasonRequiredError();
    this.props.reviewState = decision;
    this.props.reviewedAt = now;
    this.props.reviewedById = reviewerId;
    this.props.rejectionReason = decision === "REJECTED" ? cleanReason : null;
  }

  toSnapshot(): LocationProps {
    return { ...this.props };
  }
}

export interface PracticeLinkProps {
  id: string;
  dentistId: string;
  locationId: string;
  source: PracticeSource;
  approvalState: PracticeApprovalState;
  requestedAt: Date;
  decidedAt: Date | null;
  decidedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewPracticeLinkValues = Omit<PracticeLinkProps, "id" | "createdAt" | "updatedAt">;

/** A dentist's right to practise at one location (DentistLocation in the specification). */
export class PracticeLink {
  private constructor(private props: PracticeLinkProps) {}

  static fromPersistence(props: PracticeLinkProps): PracticeLink {
    return new PracticeLink({ ...props });
  }

  /** The owner's link to their own location: approved from the start. */
  static owned(dentistId: string, locationId: string, now: Date): NewPracticeLinkValues {
    return { dentistId, locationId, source: "OWNED", approvalState: "APPROVED", requestedAt: now, decidedAt: now, decidedById: dentistId };
  }

  /** An associate's request to practise at someone else's location. */
  static request(dentistId: string, locationId: string, now: Date): NewPracticeLinkValues {
    return { dentistId, locationId, source: "HOST_ASSIGNMENT", approvalState: "PENDING", requestedAt: now, decidedAt: null, decidedById: null };
  }

  get id(): string { return this.props.id; }
  get dentistId(): string { return this.props.dentistId; }
  get locationId(): string { return this.props.locationId; }
  get source(): PracticeSource { return this.props.source; }
  get approvalState(): PracticeApprovalState { return this.props.approvalState; }
  get requestedAt(): Date { return this.props.requestedAt; }
  get decidedAt(): Date | null { return this.props.decidedAt; }
  get decidedById(): string | null { return this.props.decidedById; }

  isActive(): boolean {
    return this.props.approvalState === "APPROVED";
  }

  /** Whether the dentist may send a new request (nothing open or approved for this location). */
  canRequestAgain(): boolean {
    return ["DECLINED", "REVOKED", "WITHDRAWN"].includes(this.props.approvalState);
  }

  /** A new request after an earlier one ended. */
  reopen(now: Date): void {
    if (!this.canRequestAgain()) throw new ConflictError("A request for this practice is already open or approved.");
    Object.assign(this.props, { source: "HOST_ASSIGNMENT", approvalState: "PENDING", requestedAt: now, decidedAt: null, decidedById: null });
  }

  /** The location owner accepts or declines a pending request. */
  decide(decision: PracticeDecision, ownerId: string, now: Date): void {
    if (this.props.approvalState !== "PENDING") throw new PracticeLinkNotPendingError(this.props.approvalState);
    Object.assign(this.props, { approvalState: decision, decidedAt: now, decidedById: ownerId });
  }

  /**
   * Ends the link. The associate withdraws a pending request or leaves (WITHDRAWN);
   * the owner revokes an approved associate (REVOKED). The owner's own link cannot end this way.
   */
  end(byDentistItself: boolean, actorId: string, now: Date): void {
    if (this.props.source === "OWNED") throw new ConflictError("The owner's own practice link cannot be removed.");
    const open = this.props.approvalState === "PENDING" || this.props.approvalState === "APPROVED";
    if (!open) throw new PracticeLinkNotPendingError(this.props.approvalState);
    if (!byDentistItself && this.props.approvalState === "PENDING") {
      throw new ConflictError("Decline a pending request instead of revoking it.");
    }
    Object.assign(this.props, { approvalState: byDentistItself ? "WITHDRAWN" : "REVOKED", decidedAt: now, decidedById: actorId });
  }

  toSnapshot(): PracticeLinkProps {
    return { ...this.props };
  }
}

export type LocationSummary = Readonly<LocationProps>;
