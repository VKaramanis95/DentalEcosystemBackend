import { z } from "zod";
import { hasGreek } from "@/platform/text/latin";

/**
 * An optional name in Latin characters for the English website (29 Dec 2026): trimmed, inner spaces collapsed,
 * no Greek letters. Empty or null means "make it from the Greek name automatically".
 */
export function optionalLatinName(max: number) {
  return z
    .string()
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(z.string().max(max).refine((value) => !hasGreek(value), { message: "Use Latin characters (A–Z)." }))
    .nullish();
}
