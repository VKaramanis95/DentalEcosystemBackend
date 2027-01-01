import type { MailMessage } from "@/platform/utils/mailer";
import { DEFAULT_LOCALE, isLocale, localeFromUrl, type Locale } from "@/platform/i18n/locale";
import { toLatin } from "@/platform/text/latin";

/**
 * Text of the authentication emails, in Greek or English (29 Dec 2026).
 * The language is the website page the request came from (the link's `callbackURL`), else the user's own language.
 */

/** The language of an auth email: the page in the link's callbackURL ("/gr/en/..."), else the user's, else Greek. */
export function authEmailLocale(url: string, userLocale?: unknown): Locale {
  let callback: string | null = null;
  try {
    callback = new URL(url).searchParams.get("callbackURL");
  } catch {
    callback = null;
  }
  return localeFromUrl(callback) ?? (isLocale(userLocale) ? userLocale : DEFAULT_LOCALE);
}

const hello = (name: string, locale: Locale) => (locale === "en" ? `Hello ${toLatin(name)},` : `Γεια σας ${name},`);

export function verificationEmail(to: string, name: string, url: string, locale: Locale = DEFAULT_LOCALE): MailMessage {
  if (locale === "en") {
    return {
      to,
      subject: "Confirm your email address",
      text: [
        hello(name, locale),
        "",
        "Please confirm your email address to activate your Dental Ecosystem account:",
        url,
        "",
        "The link works for 24 hours.",
        "",
        "If you did not create this account, you can ignore this email.",
        "",
        "Dental Ecosystem",
      ].join("\n"),
    };
  }
  return {
    to,
    subject: "Επιβεβαιώστε το email σας",
    text: [
      hello(name, locale),
      "",
      "Για να ενεργοποιήσετε τον λογαριασμό σας στο Dental Ecosystem, επιβεβαιώστε το email σας:",
      url,
      "",
      "Ο σύνδεσμος ισχύει για 24 ώρες.",
      "",
      "Αν δεν δημιουργήσατε εσείς αυτόν τον λογαριασμό, αγνοήστε αυτό το email.",
      "",
      "Dental Ecosystem",
    ].join("\n"),
  };
}

export function resetPasswordEmail(to: string, name: string, url: string, validMinutes: number, locale: Locale = DEFAULT_LOCALE): MailMessage {
  if (locale === "en") {
    return {
      to,
      subject: "Reset your password",
      text: [
        hello(name, locale),
        "",
        "Use this link to choose a new password:",
        url,
        "",
        `The link works once and expires in ${validMinutes} minutes. After you change your password you will be signed out on all devices.`,
        "",
        "If you did not ask for a password reset, you can ignore this email. Your password will not change.",
        "",
        "Dental Ecosystem",
      ].join("\n"),
    };
  }
  return {
    to,
    subject: "Αλλαγή κωδικού πρόσβασης",
    text: [
      hello(name, locale),
      "",
      "Πατήστε τον σύνδεσμο για να ορίσετε νέο κωδικό πρόσβασης:",
      url,
      "",
      `Ο σύνδεσμος λειτουργεί μία φορά και λήγει σε ${validMinutes} λεπτά. Μετά την αλλαγή θα αποσυνδεθείτε από όλες τις συσκευές.`,
      "",
      "Αν δεν ζητήσατε εσείς αλλαγή κωδικού, αγνοήστε αυτό το email. Ο κωδικός σας δεν αλλάζει.",
      "",
      "Dental Ecosystem",
    ].join("\n"),
  };
}
