import { containsContactDetails } from "./chair.model";
import { RentalContactDetailsError, ReviewExistsError, ReviewNotAllowedError } from "../errors/rentals.errors";
import type { RentalProps } from "./rental.model";

/**
 * Ratings after a chair rental (decided 21 Dec 2026).
 * - Only an ACCEPTED rental that has ended, once per side, within 14 days of its end.
 * - The owner rates the renter (subject RENTER); the renter rates the owner who accepted (subject HOST).
 * - 1–5 stars and an optional comment without contact details.
 * - A rating is shown once both sides have rated, or when the 14 days are over, so neither side answers the other.
 */

export const REVIEW_WINDOW_DAYS = 14;
export const MAX_REVIEW_COMMENT = 1000;
export const REVIEW_SUBJECTS = ["RENTER", "HOST"] as const;
export type ReviewSubject = (typeof REVIEW_SUBJECTS)[number];

export interface ReviewProps {
  id: string;
  rentalId: string;
  authorId: string;
  subjectId: string;
  subjectRole: ReviewSubject;
  stars: number;
  comment: string;
  visibleAt: Date;
  createdAt: Date;
}

export type NewReviewProps = Omit<ReviewProps, "id" | "createdAt">;

/** Average stars (one decimal) and how many visible ratings. */
export interface RatingSummary {
  average: number | null;
  count: number;
}

export const NO_RATING: RatingSummary = { average: null, count: 0 };

/** When the rating window of a rental closes. */
export const reviewDeadline = (endsAt: Date): Date => new Date(endsAt.getTime() + REVIEW_WINDOW_DAYS * 86_400_000);

/** Whether this side may still rate: accepted, ended, within the window, not rated yet. */
export function canReview(rental: Pick<RentalProps, "status" | "endsAt">, alreadyRated: boolean, now: Date): boolean {
  return rental.status === "ACCEPTED" && now >= rental.endsAt && now <= reviewDeadline(rental.endsAt) && !alreadyRated;
}

/**
 * A new rating. `authorIsOwner` picks the direction; `existing` are the ratings the rental already has.
 * Returns the new rating's values; when the other side had rated, both become visible now.
 */
export function writeReview(input: {
  rental: Pick<RentalProps, "id" | "status" | "endsAt" | "renterId" | "decidedById">;
  authorId: string;
  authorIsOwner: boolean;
  stars: number;
  comment: string;
  existing: readonly Pick<ReviewProps, "subjectRole">[];
  now: Date;
}): NewReviewProps {
  const { rental, now } = input;
  if (rental.status !== "ACCEPTED") throw new ReviewNotAllowedError("NOT_ACCEPTED");
  if (now < rental.endsAt) throw new ReviewNotAllowedError("NOT_FINISHED");
  if (now > reviewDeadline(rental.endsAt)) throw new ReviewNotAllowedError("WINDOW_CLOSED");
  const subjectRole: ReviewSubject = input.authorIsOwner ? "RENTER" : "HOST";
  if (input.existing.some((review) => review.subjectRole === subjectRole)) throw new ReviewExistsError();
  if (!Number.isInteger(input.stars) || input.stars < 1 || input.stars > 5) throw new ReviewNotAllowedError("STARS");
  const comment = input.comment.trim();
  if (containsContactDetails(comment)) throw new RentalContactDetailsError();
  const otherRated = input.existing.some((review) => review.subjectRole !== subjectRole);
  return {
    rentalId: rental.id,
    authorId: input.authorId,
    subjectId: input.authorIsOwner ? rental.renterId : rental.decidedById!,
    subjectRole,
    stars: input.stars,
    comment,
    visibleAt: otherRated ? now : reviewDeadline(rental.endsAt),
  };
}
