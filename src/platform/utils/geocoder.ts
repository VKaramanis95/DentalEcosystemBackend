import { env } from "@/platform/config/env";
import { logger } from "@/platform/utils/logger";

/**
 * Finds the map point of a postal address (25 Dec 2026). Used for "Find a dentist"; the owner can move the point.
 * Best effort: any failure (no match, timeout, service down) returns null and never blocks saving an address.
 */
export interface GeocodeAddress {
  addressLine1: string;
  postalCode: string;
  municipality: string;
  countryCode: string;
}

export interface GeocodePoint {
  latitude: number;
  longitude: number;
  /** The area's name in Greek as the map service knows it (29 Dec 2026), when it says. */
  area?: string | null;
}

export interface Geocoder {
  locate(address: GeocodeAddress): Promise<GeocodePoint | null>;
}

type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface NominatimOptions {
  baseUrl: string;
  userAgent: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  /** Nominatim's usage policy: at most one request per second. */
  minIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** The first result's point, or null when the answer is not a usable list of results. */
export function pointFromNominatim(body: unknown): GeocodePoint | null {
  if (!Array.isArray(body) || !body.length) return null;
  const first = body[0] as { lat?: unknown; lon?: unknown };
  const latitude = Number(first.lat);
  const longitude = Number(first.lon);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

/**
 * The area of the first result in Greek (the lookup asks for Greek names): city, town, village or suburb, without
 * "Δήμος". Null when the answer has none or it is not in Greek letters.
 */
export function areaFromNominatim(body: unknown): string | null {
  if (!Array.isArray(body) || !body.length) return null;
  const address = (body[0] as { address?: Record<string, unknown> }).address ?? {};
  for (const key of ["city", "town", "village", "suburb", "municipality"]) {
    const value = address[key];
    if (typeof value !== "string") continue;
    const name = value.replace(/^(Δήμος|Δημοτική Ενότητα|Δημοτική Κοινότητα)\s+/u, "").trim();
    if (name.length >= 2 && /[\u0370-\u03ff\u1f00-\u1fff]/.test(name)) return name;
  }
  return null;
}

/** OpenStreetMap's Nominatim (https://nominatim.org). Tries the full address, then free text, then the postal code. */
export class NominatimGeocoder implements Geocoder {
  private nextRequestAt = 0;

  constructor(private readonly options: NominatimOptions) {}

  private async throttle(): Promise<void> {
    const now = this.options.now?.() ?? Date.now();
    const wait = this.nextRequestAt - now;
    this.nextRequestAt = Math.max(now, this.nextRequestAt) + (this.options.minIntervalMs ?? 1100);
    if (wait > 0) await (this.options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))))(wait);
  }

  private async search(params: Record<string, string>): Promise<GeocodePoint | null> {
    await this.throttle();
    const query = new URLSearchParams({ format: "jsonv2", limit: "1", addressdetails: "1", "accept-language": "el", ...params });
    const fetcher = this.options.fetch ?? (fetch as unknown as FetchLike);
    const response = await fetcher(`${this.options.baseUrl.replace(/\/$/, "")}/search?${query}`, {
      headers: { "User-Agent": this.options.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 5000),
    });
    if (!response.ok) throw new Error(`Geocoder answered ${response.status}`);
    const body = await response.json();
    const point = pointFromNominatim(body);
    return point ? { ...point, area: areaFromNominatim(body) } : null;
  }

  async locate(address: GeocodeAddress): Promise<GeocodePoint | null> {
    const countrycodes = address.countryCode.toLowerCase();
    try {
      return (
        (await this.search({ street: address.addressLine1, postalcode: address.postalCode, city: address.municipality, countrycodes })) ??
        (await this.search({ q: `${address.addressLine1}, ${address.postalCode} ${address.municipality}`, countrycodes })) ??
        (await this.search({ postalcode: address.postalCode, countrycodes }))
      );
    } catch (error) {
      logger.warn("geocoder.failed", { error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }
}

/** GEOCODER=off (default in tests): nothing is looked up; owners place the point on the map. */
class NoGeocoder implements Geocoder {
  async locate(): Promise<null> {
    return null;
  }
}

function createGeocoder(): Geocoder {
  const driver = env.GEOCODER ?? (env.NODE_ENV === "test" ? "off" : "nominatim");
  if (driver === "off") return new NoGeocoder();
  return new NominatimGeocoder({ baseUrl: env.GEOCODER_URL, userAgent: `DentalEcosystemGreece/1.0 (${env.GEOCODER_CONTACT ?? env.WEBSITE_URL})` });
}

export const geocoder: Geocoder = createGeocoder();
