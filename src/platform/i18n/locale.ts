/**
 * The languages of the platform (29 Dec 2026). Each user has one (`users.locale`), and emails are written in it.
 * Greek is the default: until the user signs up, signs in or switches language on the English website.
 */
export const LOCALES = ["el", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "el";

export const isLocale = (value: unknown): value is Locale => typeof value === "string" && (LOCALES as readonly string[]).includes(value);

/** The website's language from a link to it ("https://site/gr/en/reset-password" → "en"), or null. */
export function localeFromUrl(value: string | null | undefined): Locale | null {
  if (!value) return null;
  let path = value;
  try {
    path = new URL(value, "http://x").pathname;
  } catch {
    return null;
  }
  const match = /^\/[a-z]{2}\/(el|en)(\/|$)/.exec(path);
  return match ? (match[1] as Locale) : null;
}
