import { z } from "zod";
import { MAX_COMMISSION_BASIS_POINTS, toBasisPoints, toPercent, type CommissionRate } from "../models/commission.model";

/** PUT /api/v1/commission { percent, note? } – up to 50%, at most two decimals. */
export const SetCommissionRequest = z.object({
  percent: z
    .number()
    .min(0)
    .max(MAX_COMMISSION_BASIS_POINTS / 100)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-9, "Use at most two decimals."),
  note: z.string().max(300).default(""),
});

export const CommissionRateResponse = z.object({
  id: z.uuid().nullable(),
  /** 10 means 10%. */
  percent: z.number(),
  basisPoints: z.number().int(),
  effectiveFrom: z.iso.datetime().nullable(),
  note: z.string(),
});
export type CommissionRateResponse = z.infer<typeof CommissionRateResponse>;

export const CommissionResponse = z.object({
  current: CommissionRateResponse,
  /** Every change, newest first. */
  history: z.array(CommissionRateResponse),
});

export const toCommissionRateResponse = (rate: CommissionRate | null): CommissionRateResponse => ({
  id: rate?.id ?? null,
  percent: toPercent(rate?.basisPoints ?? 0),
  basisPoints: rate?.basisPoints ?? 0,
  effectiveFrom: rate?.effectiveFrom.toISOString() ?? null,
  note: rate?.note ?? "",
});

export { toBasisPoints };
