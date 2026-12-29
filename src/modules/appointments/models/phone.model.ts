/**
 * The patient's mobile phone for appointments (29 Dec 2026). Stored as "+" and digits (E.164), e.g. +306912345678.
 * Greek numbers may be typed without the country code (6912345678) or with 0030; for Greece only mobiles (69…) are
 * accepted, since the dentist calls or texts it. Other countries: any "+" number of 8–15 digits (visitors).
 */
const GREEK_MOBILE = /^69\d{8}$/;
const E164 = /^\+[1-9]\d{7,14}$/;

/** "+30 691 234 5678" → "+306912345678"; null when it is not a usable mobile number. */
export function normalizePhone(input: string): string | null {
  const compact = input.trim().replace(/[\s\-.()/]/g, "");
  if (!compact) return null;
  let phone = compact.startsWith("00") ? `+${compact.slice(2)}` : compact;
  if (GREEK_MOBILE.test(phone)) phone = `+30${phone}`;
  if (!E164.test(phone)) return null;
  if (phone.startsWith("+30") && !GREEK_MOBILE.test(phone.slice(3))) return null;
  return phone;
}

/** Days after a visit's start during which its dentist still sees the patient's phone (e.g. to follow up). */
export const PHONE_VISIBLE_DAYS = 7;

/** The dentist sees the phone on a visit that is not cancelled, from booking until 7 days after its start. */
export function dentistSeesPhone(status: string, startsAt: Date, now: Date): boolean {
  return status !== "CANCELLED" && now.getTime() - startsAt.getTime() <= PHONE_VISIBLE_DAYS * 86_400_000;
}
