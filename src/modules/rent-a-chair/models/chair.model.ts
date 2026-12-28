import type { OpeningDay } from "@/modules/practices";
import {
  ChairContactDetailsError,
  ChairDeactivatedError,
  ChairDescriptionTooShortError,
  ChairListingStateError,
  ChairNotReadyError,
  ChairRejectionReasonRequiredError,
} from "../errors/chairs.errors";

/**
 * Rent a Chair, step B (decided 19 Dec 2026, following the specification):
 * a physical chair (ChairResource), its listing (ChairListing) and its price history (ChairRateVersion).
 * No database, HTTP or other-area access here (AGENTS.md section 2).
 *
 * Publishing (19 Dec 2026: publish at once, staff check afterwards; 20 Dec 2026: chair limit per address,
 * description 20+ from the start, staff deactivation):
 * - DRAFT: being prepared; private. The description needs 20+ characters from the start.
 * - PUBLISHED: the verified owner published it (address APPROVED, a price, a description, no contact details);
 *   visible to other verified dentists at once. `reviewedAt` null = staff have not checked this version yet;
 *   a content edit clears it so staff see the change. The address's declared number of chairs limits spam.
 * - REJECTED: deactivated by staff with a reason. The owner can edit it but not publish it again;
 *   only staff reactivate it.
 * - UNPUBLISHED: taken down by the owner; can be published again.
 * - PENDING_REVIEW: only listings sent for review before this change; staff publish or reject them,
 *   or the owner publishes them.
 * Phone numbers, emails, links and messenger names are refused in the texts (contact stays in the platform).
 * Price changes add versions (a later accepted rental keeps its own snapshot).
 *
 * Hours (22 Dec 2026): day and month rentals follow the address's rental hours, so a chair with a day or month price
 * is published only once the address has them. Hourly rentals fall inside the chair's own hours (set by the owner,
 * inside the rental hours), so a chair with an hourly price is published only once it has them.
 */

export const CHAIR_LISTING_STATES = ["DRAFT", "PENDING_REVIEW", "PUBLISHED", "REJECTED", "UNPUBLISHED"] as const;
export type ChairListingState = (typeof CHAIR_LISTING_STATES)[number];
export type ChairDecision = "APPROVED" | "REJECTED";

export const CHAIR_RATE_UNITS = ["HOUR", "DAY", "CALENDAR_MONTH"] as const;
export type ChairRateUnit = (typeof CHAIR_RATE_UNITS)[number];

/** Standard facilities a listing can include or charge for (labels are translated on the website). */
export const CHAIR_FACILITY_CODES = [
  "SUCTION",
  "STERILISATION",
  "INTRAORAL_XRAY",
  "PANORAMIC_XRAY",
  "MICROMOTOR",
  "CURING_LIGHT",
  "INSTRUMENTS",
  "CONSUMABLES",
  "DENTAL_ASSISTANT",
  "RECEPTION",
  "STORAGE",
  "PARKING",
] as const;
export type ChairFacilityCode = (typeof CHAIR_FACILITY_CODES)[number];
export type ChairFacilityAvailability = "INCLUDED" | "EXTRA";

export const MAX_CHAIR_CODE_LENGTH = 40;
export const MIN_DESCRIPTION_LENGTH = 20;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_CONDITIONS_LENGTH = 2000;
export const MAX_EXCLUSIONS_LENGTH = 1000;
export const MAX_CHAIR_REASON_LENGTH = 500;
/** 100,000.00 EUR in cents. */
export const MAX_PRICE_MINOR = 10_000_000;
export const MAX_MINIMUM_UNITS = 100;

export interface ChairFacility {
  code: ChairFacilityCode;
  availability: ChairFacilityAvailability;
  /** Cents per rental unit; required for EXTRA, null for INCLUDED. */
  extraPriceMinor: number | null;
}

export interface ChairRateInput {
  unit: ChairRateUnit;
  priceMinor: number;
  minimumUnits: number;
  taxIncluded: boolean;
}

export interface ChairRateVersion extends ChairRateInput {
  id: string;
  active: boolean;
  currency: "EUR";
  effectiveFrom: Date;
}

export interface ChairContent {
  description: string;
  conditions: string;
  exclusions: string;
  facilities: ChairFacility[];
}

export interface ChairListingProps extends ChairContent {
  id: string;
  state: ChairListingState;
  submittedAt: Date | null;
  reviewedAt: Date | null;
  reviewedById: string | null;
  rejectionReason: string | null;
  publishedAt: Date | null;
  /** Publish requested while the address waited for review; done when staff approve the address (25 Dec 2026). */
  publishWhenApproved: boolean;
  /** The owner lets renters show this address and their rental days in "Find a dentist" (25 Dec 2026). */
  rentersInDirectory: boolean;
}

export type ChairTextField = "description" | "conditions" | "exclusions";

/** Lower case, no accents, final sigma as σ: "Μαρούσι" and "μαρουσι" compare equal. */
export const foldForSearch = (value: string): string =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ").trim();

/** Whether a search text matches an area: municipality contains it, or the postal code starts with its digits. */
export function areaMatches(query: string, municipality: string, postalCode: string): boolean {
  const text = foldForSearch(query);
  if (!text) return true;
  const digits = text.replace(/\s/g, "");
  return foldForSearch(municipality).includes(text) || (/^\d+$/.test(digits) && postalCode.replace(/\s/g, "").startsWith(digits));
}

/**
 * Finds contact details in a listing text: emails, phone numbers (10+ digits), links, @handles and messenger names.
 * Times, prices and postcodes are allowed.
 */
export function containsContactDetails(text: string): boolean {
  const value = text.toLowerCase();
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/.test(value)) return true;
  if (/(https?:\/\/|www\.)/.test(value) || /\b[a-z0-9-]+\.(gr|com|net|org|eu|io|info|me|co)\b/.test(value)) return true;
  if (/(^|[\s(])@[a-z0-9_.]{3,}/.test(value)) return true;
  if (/\b(whatsapp|viber|telegram|instagram|facebook|messenger|skype)\b/.test(value)) return true;
  for (const match of value.match(/\+?\d[\d\s().\/-]{6,}\d/g) ?? []) {
    if (match.replace(/\D/g, "").length >= 10) return true;
  }
  return false;
}

/** The text fields that hold contact details, in a fixed order. */
export function contactDetailFields(content: Pick<ChairContent, ChairTextField>): ChairTextField[] {
  return (["description", "conditions", "exclusions"] as const).filter((field) => containsContactDetails(content[field]));
}

/** Refuses a description shorter than MIN_DESCRIPTION_LENGTH (400 CHAIR_DESCRIPTION_TOO_SHORT). */
export function assertDescriptionLongEnough(content: Pick<ChairContent, "description">): void {
  if (content.description.length < MIN_DESCRIPTION_LENGTH) throw new ChairDescriptionTooShortError(MIN_DESCRIPTION_LENGTH);
}

/** Refuses texts with contact details (400 CHAIR_CONTACT_DETAILS, details.fields). */
export function assertNoContactDetails(content: Pick<ChairContent, ChairTextField>): void {
  const fields = contactDetailFields(content);
  if (fields.length) throw new ChairContactDetailsError(fields);
}

/** Trims text (keeping paragraph breaks) and keeps one facility per code, with no price on included ones. */
export function normalizeChairContent(content: ChairContent): ChairContent {
  const block = (value: string) =>
    value
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.trim().replace(/[ \t]+/g, " "))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const facilities = new Map<ChairFacilityCode, ChairFacility>();
  for (const facility of content.facilities) {
    facilities.set(facility.code, {
      code: facility.code,
      availability: facility.availability,
      extraPriceMinor: facility.availability === "EXTRA" ? facility.extraPriceMinor : null,
    });
  }
  return {
    description: block(content.description),
    conditions: block(content.conditions),
    exclusions: block(content.exclusions),
    facilities: [...facilities.values()].sort((a, b) => CHAIR_FACILITY_CODES.indexOf(a.code) - CHAIR_FACILITY_CODES.indexOf(b.code)),
  };
}

/** The current price per unit: the newest version of each unit, if that version is active. */
export function currentRates(versions: readonly ChairRateVersion[]): ChairRateVersion[] {
  const newest = new Map<ChairRateUnit, ChairRateVersion>();
  for (const version of versions) {
    const seen = newest.get(version.unit);
    if (!seen || version.effectiveFrom > seen.effectiveFrom || (version.effectiveFrom.getTime() === seen.effectiveFrom.getTime() && version.id > seen.id)) {
      newest.set(version.unit, version);
    }
  }
  return CHAIR_RATE_UNITS.map((unit) => newest.get(unit)).filter((version): version is ChairRateVersion => Boolean(version?.active));
}

/**
 * The versions to add so the current prices become `next`: a new version for each new or changed unit,
 * and an inactive version for each unit no longer offered. Unchanged units add nothing.
 */
export function rateChanges(current: readonly ChairRateVersion[], next: readonly ChairRateInput[]): (ChairRateInput & { active: boolean })[] {
  const byUnit = new Map(current.map((version) => [version.unit, version]));
  const changes: (ChairRateInput & { active: boolean })[] = [];
  const wanted = new Set<ChairRateUnit>();
  for (const rate of next) {
    wanted.add(rate.unit);
    const existing = byUnit.get(rate.unit);
    const same =
      existing &&
      existing.priceMinor === rate.priceMinor &&
      existing.minimumUnits === rate.minimumUnits &&
      existing.taxIncluded === rate.taxIncluded;
    if (!same) changes.push({ ...rate, active: true });
  }
  for (const version of current) {
    if (!wanted.has(version.unit)) {
      const { unit, priceMinor, minimumUnits, taxIncluded } = version;
      changes.push({ unit, priceMinor, minimumUnits, taxIncluded, active: false });
    }
  }
  return changes;
}

export class ChairListing {
  private constructor(private props: ChairListingProps) {}

  static fromPersistence(props: ChairListingProps): ChairListing {
    return new ChairListing({ ...props, facilities: props.facilities.map((facility) => ({ ...facility })) });
  }

  /** A new listing starts as a private draft. */
  static draft(content: ChairContent): Omit<ChairListingProps, "id"> {
    const clean = normalizeChairContent(content);
    assertNoContactDetails(clean);
    assertDescriptionLongEnough(clean);
    return {
      ...clean,
      state: "DRAFT",
      submittedAt: null,
      reviewedAt: null,
      reviewedById: null,
      rejectionReason: null,
      publishedAt: null,
      publishWhenApproved: false,
      rentersInDirectory: true,
    };
  }

  get id(): string { return this.props.id; }
  get state(): ChairListingState { return this.props.state; }
  get publishWhenApproved(): boolean { return this.props.publishWhenApproved; }
  get rentersInDirectory(): boolean { return this.props.rentersInDirectory; }

  /** Whether renters may show this address and their days in "Find a dentist". Not a content change (no new check). */
  setRentersInDirectory(allowed: boolean): void {
    this.props.rentersInDirectory = allowed;
  }
  get description(): string { return this.props.description; }
  get conditions(): string { return this.props.conditions; }
  get exclusions(): string { return this.props.exclusions; }
  get facilities(): ChairFacility[] { return this.props.facilities.map((facility) => ({ ...facility })); }
  get submittedAt(): Date | null { return this.props.submittedAt; }
  get reviewedAt(): Date | null { return this.props.reviewedAt; }
  get reviewedById(): string | null { return this.props.reviewedById; }
  get rejectionReason(): string | null { return this.props.rejectionReason; }
  get publishedAt(): Date | null { return this.props.publishedAt; }

  /**
   * Edits the content (no contact details allowed). A published listing stays public; when its content changed,
   * staff see it again in their check list. Returns whether a live listing changed.
   */
  edit(content: ChairContent, now: Date): boolean {
    const next = normalizeChairContent(content);
    assertNoContactDetails(next);
    assertDescriptionLongEnough(next);
    const changed = JSON.stringify(next) !== JSON.stringify({ description: this.props.description, conditions: this.props.conditions, exclusions: this.props.exclusions, facilities: this.props.facilities });
    Object.assign(this.props, next);
    if (changed && this.props.state === "PUBLISHED") {
      Object.assign(this.props, { submittedAt: now, reviewedAt: null, reviewedById: null });
      return true;
    }
    return false;
  }

  /** Whether staff still have to look at the published version. */
  get needsCheck(): boolean {
    return this.props.state === "PENDING_REVIEW" || (this.props.state === "PUBLISHED" && this.props.reviewedAt === null);
  }

  /**
   * What is missing before the listing can be published: an approved address, a price, the chair's hours (when it can
   * be rented: HOURS), a description and the extra prices.
   */
  missingToPublish(addressApproved: boolean, rates: readonly ChairRateInput[], hours: readonly OpeningDay[]): string[] {
    const missing: string[] = [];
    if (!addressApproved) missing.push("APPROVED_ADDRESS");
    if (rates.length === 0) missing.push("PRICE");
    if (hours.length === 0) missing.push("HOURS");
    if (this.props.description.length < MIN_DESCRIPTION_LENGTH) missing.push("DESCRIPTION");
    if (this.props.facilities.some((facility) => facility.availability === "EXTRA" && facility.extraPriceMinor === null)) missing.push("EXTRA_PRICE");
    return missing;
  }

  /**
   * Publishes a draft, unpublished (or old pending) listing at once; staff check it afterwards. Not after a staff deactivation.
   * When only the address's approval is missing, the request is kept and the chair is published as soon as staff
   * approve the address (25 Dec 2026): returns "WAITING_FOR_ADDRESS" then.
   */
  publish(now: Date, addressApproved: boolean, rates: readonly ChairRateInput[], hours: readonly OpeningDay[]): "PUBLISHED" | "WAITING_FOR_ADDRESS" {
    if (this.props.state === "REJECTED") throw new ChairDeactivatedError();
    if (this.props.state === "PUBLISHED") throw new ChairListingStateError(this.props.state, "published again");
    const missing = this.missingToPublish(addressApproved, rates, hours);
    if (missing.some((item) => item !== "APPROVED_ADDRESS")) throw new ChairNotReadyError(missing);
    assertNoContactDetails(this.props);
    if (missing.length) {
      this.props.publishWhenApproved = true;
      return "WAITING_FOR_ADDRESS";
    }
    Object.assign(this.props, { state: "PUBLISHED", submittedAt: now, publishedAt: now, reviewedAt: null, reviewedById: null, rejectionReason: null, publishWhenApproved: false });
    return "PUBLISHED";
  }

  /** The owner takes a published or pending listing down, or cancels a publication waiting for the address's approval. */
  unpublish(): void {
    if (this.props.publishWhenApproved && this.props.state !== "PUBLISHED") {
      this.props.publishWhenApproved = false;
      return;
    }
    if (this.props.state !== "PUBLISHED" && this.props.state !== "PENDING_REVIEW") throw new ChairListingStateError(this.props.state, "unpublished");
    this.props.state = "UNPUBLISHED";
  }

  /**
   * Staff decision. APPROVED marks a published listing checked, publishes an old pending one, or reactivates a
   * deactivated one. REJECTED deactivates a published or pending listing with a reason the owner sees.
   */
  review(decision: ChairDecision, reviewerId: string, now: Date, reason?: string | null): void {
    const allowed = decision === "APPROVED"
      ? ["PENDING_REVIEW", "PUBLISHED", "REJECTED"].includes(this.props.state)
      : ["PENDING_REVIEW", "PUBLISHED"].includes(this.props.state);
    if (!allowed) throw new ChairListingStateError(this.props.state, "reviewed");
    const cleanReason = reason?.trim() ?? "";
    if (decision === "REJECTED" && !cleanReason) throw new ChairRejectionReasonRequiredError();
    const publishNow = decision === "APPROVED" && this.props.state !== "PUBLISHED";
    Object.assign(this.props, {
      state: decision === "APPROVED" ? "PUBLISHED" : "REJECTED",
      reviewedAt: now,
      reviewedById: reviewerId,
      rejectionReason: decision === "REJECTED" ? cleanReason : null,
      publishedAt: publishNow ? now : this.props.publishedAt,
    });
  }

  toSnapshot(): ChairListingProps {
    return { ...this.props, facilities: this.facilities };
  }
}
