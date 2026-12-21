import {
  LicenceAlreadyVerifiedError,
  LicenceNotPendingError,
  RejectionReasonRequiredError,
} from "../errors/licences.errors";

/**
 * Licence model – one submission of a professional's licence details and its review.
 * No database, HTTP or other-area access here (AGENTS.md section 2).
 *
 * Rules:
 * - A new submission starts PENDING.
 * - While PENDING the owner may correct the details (the submission time moves to the correction).
 * - A verification admin approves (VERIFIED) or rejects (REJECTED, with a reason) a PENDING licence once.
 * - VERIFIED and REJECTED are final for this row; after a rejection the owner submits a new row.
 */

export const LICENCE_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export type LicenceStatus = (typeof LICENCE_STATUSES)[number];
export type LicenceDecision = Exclude<LicenceStatus, "PENDING">;

export const MAX_REGISTRATION_NUMBER_LENGTH = 40;
export const MAX_ISSUING_BODY_LENGTH = 120;
export const MAX_COUNTRY_LENGTH = 56;
export const MAX_REJECTION_REASON_LENGTH = 500;

export interface LicenceDetails {
  registrationNumber: string;
  issuingBody: string;
  country: string;
}

export interface LicenceProps extends LicenceDetails {
  id: string;
  userId: string;
  status: LicenceStatus;
  submittedAt: Date;
  reviewedAt: Date | null;
  reviewedById: string | null;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Trims and collapses inner spaces; a two-letter country is stored as an upper-case code ("gr" -> "GR"). */
export function normalizeLicenceDetails(details: LicenceDetails): LicenceDetails {
  const clean = (value: string) => value.trim().replace(/\s+/g, " ");
  const country = clean(details.country);
  return {
    registrationNumber: clean(details.registrationNumber),
    issuingBody: clean(details.issuingBody),
    country: /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : country,
  };
}

export class Licence {
  private constructor(private props: LicenceProps) {}

  static fromPersistence(props: LicenceProps): Licence {
    return new Licence({ ...props });
  }

  /** The values of a brand-new submission (the repository adds id and timestamps). */
  static newSubmission(userId: string, details: LicenceDetails, now: Date): Omit<LicenceProps, "id" | "createdAt" | "updatedAt"> {
    return {
      userId,
      ...normalizeLicenceDetails(details),
      status: "PENDING",
      submittedAt: now,
      reviewedAt: null,
      reviewedById: null,
      rejectionReason: null,
    };
  }

  // ── Getters ───────────────────────────────────────────────────────────────
  get id(): string { return this.props.id; }
  get userId(): string { return this.props.userId; }
  get registrationNumber(): string { return this.props.registrationNumber; }
  get issuingBody(): string { return this.props.issuingBody; }
  get country(): string { return this.props.country; }
  get status(): LicenceStatus { return this.props.status; }
  get submittedAt(): Date { return this.props.submittedAt; }
  get reviewedAt(): Date | null { return this.props.reviewedAt; }
  get reviewedById(): string | null { return this.props.reviewedById; }
  get rejectionReason(): string | null { return this.props.rejectionReason; }
  get createdAt(): Date { return this.props.createdAt; }
  get updatedAt(): Date { return this.props.updatedAt; }

  isPending(): boolean {
    return this.props.status === "PENDING";
  }

  /** Whether the owner must send a new submission (after a rejection) instead of correcting this one. */
  needsNewSubmission(): boolean {
    return this.props.status === "REJECTED";
  }

  /** The owner fixes the details before review. A verified licence cannot be changed here. */
  correct(details: LicenceDetails, now: Date): void {
    if (this.props.status === "VERIFIED") throw new LicenceAlreadyVerifiedError();
    if (this.props.status !== "PENDING") throw new LicenceNotPendingError(this.props.status);
    Object.assign(this.props, normalizeLicenceDetails(details), { submittedAt: now });
  }

  /** A verification admin's decision. A rejection needs a reason the professional can act on. */
  review(decision: LicenceDecision, reviewerId: string, now: Date, reason?: string | null): void {
    if (this.props.status !== "PENDING") throw new LicenceNotPendingError(this.props.status);
    const cleanReason = reason?.trim() ?? "";
    if (decision === "REJECTED" && !cleanReason) throw new RejectionReasonRequiredError();
    this.props.status = decision;
    this.props.reviewedAt = now;
    this.props.reviewedById = reviewerId;
    this.props.rejectionReason = decision === "REJECTED" ? cleanReason : null;
  }

  toSnapshot(): LicenceProps {
    return { ...this.props };
  }
}
