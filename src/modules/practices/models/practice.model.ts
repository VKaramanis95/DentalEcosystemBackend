import { sameInLatin } from "@/platform/text/latin";
import {
  LocationNotPendingError,
  LocationPinInvalidError,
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
 * - The owner's own link is APPROVED from the start. Associates (joining another dentist's practice) were removed
 *   on 21 Dec 2026: a dentist works at another clinic by renting a chair there.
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

/** Where a map point came from: found from the address, or placed by the owner (25 Dec 2026). */
export const PIN_SOURCES = ["AUTO", "OWNER"] as const;
export type PinSource = (typeof PIN_SOURCES)[number];

/** Greece with its islands, with a small margin: a map point outside it is a mistake. */
export const GREECE_BOUNDS = { minLatitude: 34.5, maxLatitude: 41.9, minLongitude: 19.2, maxLongitude: 29.8 } as const;

export interface MapPoint {
  latitude: number;
  longitude: number;
}

export function isInsideGreece({ latitude, longitude }: MapPoint): boolean {
  return (
    Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= GREECE_BOUNDS.minLatitude && latitude <= GREECE_BOUNDS.maxLatitude &&
    longitude >= GREECE_BOUNDS.minLongitude && longitude <= GREECE_BOUNDS.maxLongitude
  );
}

/** About 1 m: enough for a door, and no false precision. */
const roundCoordinate = (value: number): number => Math.round(value * 1e5) / 1e5;

export const PRACTICE_SOURCES = ["OWNED", "HOST_ASSIGNMENT", "CHAIR_RENTAL"] as const;
export type PracticeSource = (typeof PRACTICE_SOURCES)[number];

export const PRACTICE_APPROVAL_STATES = ["PENDING", "APPROVED", "DECLINED", "REVOKED", "WITHDRAWN"] as const;
export type PracticeApprovalState = (typeof PRACTICE_APPROVAL_STATES)[number];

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
  /** The map point checked in the address form (25 Dec 2026); left out: found from the address after saving. */
  pin?: (MapPoint & { source: PinSource }) | null;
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
  /** Map point (25 Dec 2026); all three are empty until the point is found or placed. */
  latitude: number | null;
  longitude: number | null;
  pinSource: PinSource | null;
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
    const pin = input.pin ?? null;
    if (pin && !isInsideGreece(pin)) throw new LocationPinInvalidError();
    return {
      ...normalizeLocationInput(input),
      countryCode: "GR",
      timezone: "Europe/Athens",
      latitude: pin ? roundCoordinate(pin.latitude) : null,
      longitude: pin ? roundCoordinate(pin.longitude) : null,
      pinSource: pin ? pin.source : null,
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
  get latitude(): number | null { return this.props.latitude; }
  get longitude(): number | null { return this.props.longitude; }
  get pinSource(): PinSource | null { return this.props.pinSource; }
  get pin(): (MapPoint & { source: PinSource }) | null {
    const { latitude, longitude, pinSource } = this.props;
    return latitude !== null && longitude !== null && pinSource ? { latitude, longitude, source: pinSource } : null;
  }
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
   * Writing the same address in other letters ("Chaidari" → "Χαϊδάρι", accents) is not a change (29 Dec 2026).
   */
  edit(input: LocationInput, now: Date): boolean {
    if (input.pin && !isInsideGreece(input.pin)) throw new LocationPinInvalidError();
    const next = normalizeLocationInput(input);
    const addressChanged =
      !sameInLatin(next.addressLine1, this.props.addressLine1) ||
      !sameInLatin(next.addressLine2, this.props.addressLine2) ||
      next.postalCode !== this.props.postalCode ||
      !sameInLatin(next.municipality, this.props.municipality);
    const moreChairs = next.chairCount > this.props.chairCount;
    const wasRejected = this.props.reviewState === "REJECTED";
    Object.assign(this.props, next);
    // A moved address is found on the map again (the old point, even one the owner placed, is for the old address),
    // unless the form sends the point the owner checked on the map.
    if (input.pin) {
      this.clearPin();
      this.placePin(input.pin, input.pin.source);
    } else if (addressChanged) this.clearPin();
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

  /** Places the map point; it must be inside Greece. A point the owner placed is not replaced by an automatic one. */
  placePin(point: MapPoint, source: PinSource): boolean {
    if (!isInsideGreece(point)) throw new LocationPinInvalidError();
    if (source === "AUTO" && this.props.pinSource === "OWNER") return false;
    this.props.latitude = roundCoordinate(point.latitude);
    this.props.longitude = roundCoordinate(point.longitude);
    this.props.pinSource = source;
    return true;
  }

  /** Forgets the map point (the address changed). */
  clearPin(): void {
    this.props.latitude = null;
    this.props.longitude = null;
    this.props.pinSource = null;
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

  toSnapshot(): PracticeLinkProps {
    return { ...this.props };
  }
}

export type LocationSummary = Readonly<LocationProps>;
