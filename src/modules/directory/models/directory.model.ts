import { priceFor, type OpeningDay, type PriceAccess, type PriceVisibility, type ServiceCode } from "@/modules/practices";

/**
 * "Find a dentist" (25 Dec 2026): the public directory patients use without signing in.
 * No database, HTTP or other-area access here (AGENTS.md section 2).
 *
 * Rules:
 * - Listed: dentists with a VERIFIED licence, an ACTIVE account, a profile, and at least one address of their own clinic
 *   that staff approved and the owner has not deactivated. Only those addresses are shown.
 * - Shown: the profile (name, specialty, languages, biography), the clinic's public name, the practice address and its
 *   map point, the patient hours and the services. Never: email, phones, legal name, chairs or rentals.
 * - Prices: each dentist decides per service who sees it (everyone, signed-in users, nobody).
 * - Patients contact dentists through the platform (booking comes later), so no phone number is shown.
 */

export const DIRECTORY_PAGE_SIZE = 10;
export const MAX_DIRECTORY_PAGE_SIZE = 30;
/** Map points sent with a search; the map shows every match, not only the current page. */
export const MAX_MAP_PINS = 500;
export const ABOUT_EXCERPT_LENGTH = 220;
export const MAX_CARD_SERVICES = 6;

const UUID_AT_END = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Greek → Latin letters for readable links, e.g. "Μαρία Παπαδοπούλου" → "maria-papadopoulou". */
const GREEK: Record<string, string> = {
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o",
  π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
};

/** Lower case without accents (Greek and Latin), for matching what people type. */
export function foldText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("el").replace(/\s+/g, " ").trim();
}

/** The dentist's link: their name for people, their id for the system ("maria-papadopoulou-<id>"). Old links keep working after a name change. */
export function dentistSlug(displayName: string, id: string): string {
  const folded = foldText(displayName).replace(/ου/g, "ou").replace(/αυ/g, "av").replace(/ευ/g, "ev");
  const words = [...folded].map((char) => GREEK[char] ?? char).join("")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return words ? `${words}-${id}` : id;
}

/** The dentist id from a link (or a bare id); null when there is none. */
export function idFromSlug(slug: string): string | null {
  return UUID_AT_END.exec(slug.trim())?.[1]?.toLowerCase() ?? null;
}

/** The first words of the biography for the result card. */
export function excerpt(text: string, max = ABOUT_EXCERPT_LENGTH): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trimEnd()}…`;
}

/** What the visitor typed in "area": a postal code (or its start) or a municipality name. */
export function parseArea(value: string | undefined): { postalCodePrefix: string } | { municipality: string } | null {
  const text = (value ?? "").trim();
  if (!text) return null;
  const digits = text.replace(/\s+/g, "");
  if (/^\d{2,5}$/.test(digits)) return { postalCodePrefix: digits };
  return { municipality: foldText(text) };
}

export interface DirectoryService {
  locationId: string;
  code: ServiceCode | null;
  customName: string | null;
  durationMinutes: number;
  priceFromMinor: number | null;
  priceVisibility: PriceVisibility;
  position: number;
}

export interface DirectoryLocation {
  id: string;
  label: string | null;
  clinicName: string;
  addressLine1: string;
  addressLine2: string | null;
  postalCode: string;
  municipality: string;
  timezone: string;
  pin: { latitude: number; longitude: number } | null;
}

export interface DirectoryDentist {
  id: string;
  displayName: string;
  specialty: string;
  languages: string[];
  biography: string;
  locations: DirectoryLocation[];
  services: DirectoryService[];
}

export interface DirectoryProfile extends DirectoryDentist {
  hours: Map<string, OpeningDay[]>;
}

export interface PricedService {
  code: ServiceCode | null;
  customName: string | null;
  durationMinutes: number;
  price: PriceAccess;
}

const priced = (service: DirectoryService, signedIn: boolean): PricedService => ({
  code: service.code,
  customName: service.customName,
  durationMinutes: service.durationMinutes,
  price: priceFor(service, signedIn),
});

const ACCESS_ORDER: Record<PriceAccess["access"], number> = { VISIBLE: 0, SIGN_IN: 1, ON_REQUEST: 2 };

/**
 * The one service with a price on the result card (like other directories do):
 * the service searched for, otherwise a check-up, otherwise the dentist's first service.
 * Among addresses, the lowest price the visitor may see.
 */
export function featuredService(services: DirectoryService[], signedIn: boolean, searched?: ServiceCode): PricedService | null {
  if (!services.length) return null;
  const pick = (code: ServiceCode) => services.filter((service) => service.code === code);
  const candidates = (searched && pick(searched).length ? pick(searched) : pick("CHECKUP").length ? pick("CHECKUP") : [
    [...services].sort((a, b) => a.position - b.position)[0]!,
  ]).map((service) => priced(service, signedIn));
  return candidates.sort((a, b) =>
    ACCESS_ORDER[a.price.access] - ACCESS_ORDER[b.price.access] ||
    (a.price.access === "VISIBLE" && b.price.access === "VISIBLE" ? a.price.priceFromMinor - b.price.priceFromMinor : 0),
  )[0]!;
}

/** The names on the card: each service once (catalogue code or custom name), in the dentist's order. */
export function serviceNames(services: DirectoryService[], max = MAX_CARD_SERVICES): { code: ServiceCode | null; customName: string | null }[] {
  const seen = new Set<string>();
  const result: { code: ServiceCode | null; customName: string | null }[] = [];
  for (const service of [...services].sort((a, b) => a.position - b.position)) {
    const key = service.code ?? `custom:${foldText(service.customName ?? "")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ code: service.code, customName: service.customName });
    if (result.length === max) break;
  }
  return result;
}

/** The services of one address with the price the visitor may see. */
export function servicesAt(services: DirectoryService[], locationId: string, signedIn: boolean): PricedService[] {
  return services.filter((service) => service.locationId === locationId).sort((a, b) => a.position - b.position).map((service) => priced(service, signedIn));
}
