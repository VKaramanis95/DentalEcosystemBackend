/**
 * DentistProfile model – the public-facing details a dentist keeps about themselves.
 * No database, HTTP or other-area access here (AGENTS.md section 2).
 *
 * Rules:
 * - Only dentist accounts have one (checked by the service with User.accountType).
 * - Text is trimmed and inner spaces collapsed; the biography keeps its line breaks.
 * - Languages are unique, lower-case ISO 639-1 codes from the supported list, in the order given.
 * - The Latin name (29 Dec 2026) is optional and has no Greek letters (the DTO checks); empty = made from the Greek one.
 * - The English biography is optional; the English website shows the Greek one when it is empty.
 * - The phone keeps only digits, spaces, "+", "-" and brackets, with 7–15 digits.
 */

export const DENTAL_SPECIALTIES = ["GENERAL", "ORTHODONTICS", "PERIODONTICS", "SURGERY", "PEDIATRIC"] as const;
export type DentalSpecialty = (typeof DENTAL_SPECIALTIES)[number];

/** Languages a dentist can list (ISO 639-1). Extend here when the website offers more. */
export const PROFILE_LANGUAGES = ["el", "en", "de", "fr", "it", "es", "ru", "ar", "sq", "bg", "ro"] as const;
export type ProfileLanguage = (typeof PROFILE_LANGUAGES)[number];

export const MAX_DISPLAY_NAME_LENGTH = 120;
export const MAX_CITY_LENGTH = 100;

export const MAX_BIOGRAPHY_LENGTH = 600;

export interface DentistProfileInput {
  displayName: string;
  city: string;
  specialty: DentalSpecialty;
  phone?: string | null;
  languages?: string[];
  biography?: string;
  displayNameLatin?: string | null;
  biographyEn?: string;
}

export interface DentistProfileProps {
  userId: string;
  displayName: string;
  city: string;
  specialty: DentalSpecialty;
  phone: string | null;
  languages: ProfileLanguage[];
  biography: string;
  /** The name in Latin characters the dentist chose, or null (made from displayName). */
  displayNameLatin?: string | null;
  /** Optional English biography ("" = none). */
  biographyEn?: string;
  createdAt: Date;
  updatedAt: Date;
}

const oneLine = (value: string): string => value.trim().replace(/\s+/g, " ");

/** Trims each line, collapses spaces inside a line and keeps at most one empty line between paragraphs. */
function cleanBiography(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim().replace(/[ \t]+/g, " "))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}



/** The values to store for an input that already passed the DTO validation. */
export function normalizeDentistProfile(input: DentistProfileInput): Omit<DentistProfileProps, "userId" | "createdAt" | "updatedAt"> {
  const phone = input.phone ? oneLine(input.phone) : "";
  const languages = [...new Set((input.languages ?? []).map((code) => code.trim().toLowerCase()))].filter(
    (code): code is ProfileLanguage => (PROFILE_LANGUAGES as readonly string[]).includes(code),
  );
  return {
    displayName: oneLine(input.displayName),
    city: oneLine(input.city),
    specialty: input.specialty,
    phone: phone || null,
    languages,
    biography: cleanBiography(input.biography ?? ""),
    displayNameLatin: input.displayNameLatin ? oneLine(input.displayNameLatin) || null : null,
    biographyEn: cleanBiography(input.biographyEn ?? ""),
  };
}

export class DentistProfile {
  private constructor(private readonly props: DentistProfileProps) {}

  static fromPersistence(props: DentistProfileProps): DentistProfile {
    return new DentistProfile({ ...props, languages: [...props.languages] });
  }

  get userId(): string { return this.props.userId; }
  get displayName(): string { return this.props.displayName; }
  get city(): string { return this.props.city; }
  get specialty(): DentalSpecialty { return this.props.specialty; }
  get phone(): string | null { return this.props.phone; }
  get languages(): ProfileLanguage[] { return [...this.props.languages]; }
  get biography(): string { return this.props.biography; }
  get displayNameLatin(): string | null { return this.props.displayNameLatin ?? null; }
  get biographyEn(): string { return this.props.biographyEn ?? ""; }
  get createdAt(): Date { return this.props.createdAt; }
  get updatedAt(): Date { return this.props.updatedAt; }

  /** Ready to show to patients once the licence is verified: name, city and specialty are always set; a bio is also needed. */
  isComplete(): boolean {
    return this.props.biography.length > 0;
  }
}

/** The display name suggested before the first save, from the account's first and last name. */
export function suggestedDisplayName(firstName: string | null, lastName: string | null, name: string): string {
  const full = [firstName, lastName].filter(Boolean).join(" ") || name;
  return full ? `Dr. ${oneLine(full)}` : "";
}
