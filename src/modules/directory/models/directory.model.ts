import { priceFor, type OpeningDay, type PriceAccess, type PriceVisibility, type ServiceCode } from "@/modules/practices";
import { workBlocks } from "@/modules/rent-a-chair";
import { zonedDate, zonedParts } from "@/platform/utils/zoned-time";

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
 * - Dentists who rent a chair (25 Dec 2026) are listed too, at the chair's address and only on their rental days:
 *   accepted rentals not yet ended, within the next DIRECTORY_SCHEDULE_DAYS, that the renter shows and the chair's
 *   owner allows, once they have listed at least one service of their own (shown there instead of the address's).
 *   A cancelled rental disappears at once.
 */

/** How far ahead rental days are shown (and count for being listed). */
export const DIRECTORY_SCHEDULE_DAYS = 56;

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
  /** The service row (address service, or the dentist's own service where they rent a chair): what a booking names. */
  id: string;
  locationId: string;
  code: ServiceCode | null;
  customName: string | null;
  /** Optional English name of a custom service (29 Dec 2026). */
  customNameEn?: string | null;
  durationMinutes: number;
  priceFromMinor: number | null;
  priceVisibility: PriceVisibility;
  position: number;
}

/** One working day at a rented chair: the local date and the hours ("09:00"–"15:00"). */
export interface WorkSession {
  date: string;
  intervals: { opens: string; closes: string }[];
}

export interface DirectoryLocation {
  /** OWN: an address of the dentist's clinic (weekly patient hours); RENTED: where they rent a chair (dated sessions). */
  kind: "OWN" | "RENTED";
  sessions: WorkSession[];
  id: string;
  label: string | null;
  clinicName: string;
  /** The Latin name the owner chose, or null (made from clinicName). */
  clinicNameLatin?: string | null;
  addressLine1: string;
  addressLine2: string | null;
  postalCode: string;
  municipality: string;
  timezone: string;
  pin: { latitude: number; longitude: number } | null;
  /** RENTED: each working block of each rental here, from now on (for booking; not shown as such). */
  blocks: RentalBlock[];
}

/** A time the dentist works at a rented chair (UTC), and the rental it belongs to. */
export interface RentalBlock {
  rentalId: string;
  startsAt: Date;
  endsAt: Date;
}

export interface DirectoryDentist {
  id: string;
  displayName: string;
  /** The Latin name the dentist chose, or null (made from displayName). */
  displayNameLatin?: string | null;
  specialty: string;
  languages: string[];
  biography: string;
  /** Optional English biography ("" = none). */
  biographyEn?: string;
  locations: DirectoryLocation[];
  services: DirectoryService[];
  /** Patients' reviews (stars; hidden ones left out): one-decimal average, null with none. */
  rating: { average: number | null; count: number };
}

export interface DirectoryProfile extends DirectoryDentist {
  hours: Map<string, OpeningDay[]>;
}

export interface PricedService {
  id: string;
  code: ServiceCode | null;
  customName: string | null;
  customNameEn: string | null;
  durationMinutes: number;
  price: PriceAccess;
}

const priced = (service: DirectoryService, signedIn: boolean): PricedService => ({
  id: service.id,
  code: service.code,
  customName: service.customName,
  customNameEn: service.customNameEn ?? null,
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
export function serviceNames(services: DirectoryService[], max = MAX_CARD_SERVICES): { code: ServiceCode | null; customName: string | null; customNameEn: string | null }[] {
  const seen = new Set<string>();
  const result: { code: ServiceCode | null; customName: string | null; customNameEn: string | null }[] = [];
  for (const service of [...services].sort((a, b) => a.position - b.position)) {
    const key = service.code ?? `custom:${foldText(service.customName ?? "")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ code: service.code, customName: service.customName, customNameEn: service.customNameEn ?? null });
    if (result.length === max) break;
  }
  return result;
}

/** The services of one address with the price the visitor may see. */
export function servicesAt(services: DirectoryService[], locationId: string, signedIn: boolean): PricedService[] {
  return services.filter((service) => service.locationId === locationId).sort((a, b) => a.position - b.position).map((service) => priced(service, signedIn));
}

/** A rental as the directory needs it: when, at which address, and its working pattern. */
export interface RentalSlot {
  /** The rental's id, when known (booking needs it). */
  rentalId?: string;
  locationId: string;
  timezone: string;
  startsAt: Date;
  endsAt: Date;
  workWeek: OpeningDay[] | null;
}

const clock = (instant: Date, timeZone: string): string => {
  const { hour, minute } = zonedParts(instant, timeZone);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

/**
 * The working days of rentals between `from` and `until`, per address: each rental's working blocks (hourly: its
 * hours; days and months: the chair's hours on each open day), cut to the window, grouped by local date and merged.
 */
export function rentalSessions(rentals: readonly RentalSlot[], from: Date, until: Date): Map<string, WorkSession[]> {
  const byLocation = new Map<string, Map<string, [number, number][]>>();
  for (const rental of rentals) {
    for (const [start, end] of workBlocks(rental, rental.timezone)) {
      const begin = Math.max(start, from.getTime());
      const finish = Math.min(end, until.getTime());
      if (begin >= finish) continue;
      const date = zonedDate(new Date(begin), rental.timezone);
      const days = byLocation.get(rental.locationId) ?? new Map<string, [number, number][]>();
      days.set(date, [...(days.get(date) ?? []), [begin, finish]]);
      byLocation.set(rental.locationId, days);
    }
  }
  const timezones = new Map(rentals.map((rental) => [rental.locationId, rental.timezone]));
  const result = new Map<string, WorkSession[]>();
  for (const [locationId, days] of byLocation) {
    const timeZone = timezones.get(locationId)!;
    const sessions = [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, blocks]) => {
        const merged: [number, number][] = [];
        for (const block of blocks.sort((a, b) => a[0] - b[0])) {
          const last = merged.at(-1);
          if (last && block[0] <= last[1]) last[1] = Math.max(last[1], block[1]);
          else merged.push([...block]);
        }
        return {
          date,
          intervals: merged.map(([start, end]) => ({
            opens: clock(new Date(start), timeZone),
            closes: zonedDate(new Date(end), timeZone) !== date ? "24:00" : clock(new Date(end), timeZone),
          })),
        };
      });
    result.set(locationId, sessions);
  }
  return result;
}

/** The first upcoming working day across the dentist's rented addresses (for the result card). */
export function nextSession(locations: readonly DirectoryLocation[]): (WorkSession & { locationId: string; municipality: string }) | null {
  let best: (WorkSession & { locationId: string; municipality: string }) | null = null;
  for (const location of locations) {
    const first = location.sessions[0];
    if (first && (!best || first.date < best.date || (first.date === best.date && first.intervals[0]!.opens < best.intervals[0]!.opens))) {
      best = { ...first, locationId: location.id, municipality: location.municipality };
    }
  }
  return best;
}

/** The working blocks of the rentals at each address, cut to [from, until), with their rental (for booking). */
export function rentalBlocks(rentals: readonly RentalSlot[], from: Date, until: Date): Map<string, RentalBlock[]> {
  const result = new Map<string, RentalBlock[]>();
  for (const rental of rentals) {
    if (!rental.rentalId) continue;
    for (const [start, end] of workBlocks(rental, rental.timezone)) {
      const begin = Math.max(start, from.getTime());
      const finish = Math.min(end, until.getTime());
      if (begin >= finish) continue;
      const list = result.get(rental.locationId) ?? [];
      list.push({ rentalId: rental.rentalId, startsAt: new Date(begin), endsAt: new Date(finish) });
      result.set(rental.locationId, list);
    }
  }
  for (const list of result.values()) list.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return result;
}
