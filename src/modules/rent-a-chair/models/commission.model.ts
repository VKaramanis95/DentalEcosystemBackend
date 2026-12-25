/**
 * The platform's commission on chair rentals (25 Dec 2026): a percentage of the rental's total, taken from the owner's
 * side. Kept in basis points (1000 = 10%) so it is exact; the amount is rounded to whole cents.
 */
export const MAX_COMMISSION_BASIS_POINTS = 5000;

export interface CommissionRate {
  id: string;
  basisPoints: number;
  effectiveFrom: Date;
  setById: string | null;
  note: string;
}

/** The commission on a total, in cents (half a cent rounds up). */
export function commissionOf(totalMinor: number, basisPoints: number): number {
  return Math.round((totalMinor * basisPoints) / 10_000);
}

/** 12.5 → 1250 basis points. */
export const toBasisPoints = (percent: number): number => Math.round(percent * 100);
export const toPercent = (basisPoints: number): number => basisPoints / 100;
