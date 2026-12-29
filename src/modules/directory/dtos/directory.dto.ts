import { z } from "zod";
import { latinName } from "@/platform/text/latin";
import { SERVICE_CODES, WeekResponse, toWeekResponse } from "@/modules/practices";
import { DENTAL_SPECIALTIES, PROFILE_LANGUAGES } from "@/modules/profiles";
import {
  DIRECTORY_PAGE_SIZE,
  MAX_DIRECTORY_PAGE_SIZE,
  dentistSlug,
  excerpt,
  featuredService,
  nextSession,
  serviceNames,
  servicesAt,
  type DirectoryDentist,
  type DirectoryLocation,
  type DirectoryProfile,
  type PricedService,
} from "../models/directory.model";
import type { MapPin } from "../repositories/directory.repository";


/** GET /api/v1/dentists – public search (no sign-in needed). */
export const DentistSearchQuery = z.object({
  q: z.string().trim().max(80).optional().describe("Dentist or clinic name"),
  area: z.string().trim().max(80).optional().describe("Municipality or postal code (or its first digits)"),
  specialty: z.enum(DENTAL_SPECIALTIES).optional(),
  service: z.enum(SERVICE_CODES).optional(),
  language: z.enum(PROFILE_LANGUAGES).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_DIRECTORY_PAGE_SIZE).default(DIRECTORY_PAGE_SIZE),
});

/** GET /api/v1/dentists/{slug} – "name-<id>" or the id. */
export const DentistSlugParams = z.object({ slug: z.string().trim().min(36).max(140) });

/** VISIBLE: the price; SIGN_IN: shown after signing in; ON_REQUEST: asked at the practice. */
const PriceResponse = z.discriminatedUnion("access", [
  z.object({ access: z.literal("VISIBLE"), priceFromMinor: z.number().int(), currency: z.literal("EUR") }),
  z.object({ access: z.literal("SIGN_IN") }),
  z.object({ access: z.literal("ON_REQUEST") }),
]);

/** customNameEn: the English name of a custom service, when the dentist gave one (else the English website shows customName). */
const ServiceName = z.object({ code: z.enum(SERVICE_CODES).nullable(), customName: z.string().nullable(), customNameEn: z.string().nullable() });
const PricedServiceResponse = ServiceName.extend({ id: z.string(), durationMinutes: z.number().int(), price: PriceResponse });

/** A working day where the dentist rents a chair: local date and hours. */
const SessionResponse = z.object({ date: z.string(), intervals: z.array(z.object({ opens: z.string(), closes: z.string() })) });

const PublicLocationResponse = z.object({
  /** OWN: the dentist's clinic (weekly hours); RENTED: where they rent a chair (dated `sessions`, next 8 weeks). */
  kind: z.enum(["OWN", "RENTED"]),
  sessions: z.array(SessionResponse),
  id: z.string(),
  label: z.string().nullable(),
  clinicName: z.string(),
  /** The clinic name on the English website (chosen by the owner, or made from clinicName by ELOT 743). */
  clinicNameLatin: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string().nullable(),
  postalCode: z.string(),
  municipality: z.string(),
  pin: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
});

/** Patients' reviews: one-decimal average (null with none) and how many. */
const RatingResponse = z.object({ average: z.number().nullable(), count: z.number().int() });

export const DentistCardResponse = z.object({
  id: z.string(),
  rating: RatingResponse,
  slug: z.string(),
  displayName: z.string(),
  /** The name on the English website (chosen by the dentist, or made from displayName by ELOT 743). */
  displayNameLatin: z.string(),
  specialty: z.enum(DENTAL_SPECIALTIES),
  languages: z.array(z.string()),
  about: z.string(),
  /** The start of the English biography, or "" when the dentist wrote none (then show `about`). */
  aboutEn: z.string(),
  locations: z.array(PublicLocationResponse),
  services: z.array(ServiceName),
  serviceCount: z.number().int(),
  featuredService: PricedServiceResponse.nullable(),
  /** The next day at a rented chair, for dentists who rent one. */
  nextSession: SessionResponse.extend({ locationId: z.string(), municipality: z.string() }).nullable(),
});

export const MapPinResponse = z.object({
  dentistId: z.string(),
  slug: z.string(),
  displayName: z.string(),
  displayNameLatin: z.string(),
  specialty: z.enum(DENTAL_SPECIALTIES),
  locationId: z.string(),
  clinicName: z.string(),
  clinicNameLatin: z.string(),
  municipality: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  /** OWN: works at their own practice; RENTED: rents a chair here (`nextSession`: their next day here, or null). */
  kind: z.enum(["OWN", "RENTED"]),
  addressLine1: z.string(),
  languages: z.array(z.string()),
  nextSession: SessionResponse.nullable(),
});

export const DentistSearchResponse = z.object({ items: z.array(DentistCardResponse), pins: z.array(MapPinResponse) });

export const PublicDentistResponse = z.object({
  id: z.string(),
  rating: RatingResponse,
  slug: z.string(),
  displayName: z.string(),
  displayNameLatin: z.string(),
  specialty: z.enum(DENTAL_SPECIALTIES),
  languages: z.array(z.string()),
  biography: z.string(),
  /** The English biography, or "" when the dentist wrote none (then show `biography`). */
  biographyEn: z.string(),
  locations: z.array(PublicLocationResponse.extend({ timezone: z.string(), hours: WeekResponse, services: z.array(PricedServiceResponse) })),
});

export const AreasResponse = z.array(z.object({ municipality: z.string(), dentists: z.number().int() }));

type Specialty = (typeof DENTAL_SPECIALTIES)[number];

const toPrice = (service: PricedService): z.infer<typeof PricedServiceResponse> => ({
  id: service.id,
  code: service.code,
  customName: service.customName,
  customNameEn: service.customNameEn,
  durationMinutes: service.durationMinutes,
  price: service.price.access === "VISIBLE" ? { access: "VISIBLE", priceFromMinor: service.price.priceFromMinor, currency: "EUR" } : { access: service.price.access },
});

const toPublicLocation = (location: DirectoryLocation): z.infer<typeof PublicLocationResponse> => ({
  kind: location.kind,
  sessions: location.sessions,
  id: location.id,
  label: location.label,
  clinicName: location.clinicName,
  clinicNameLatin: latinName(location.clinicName, location.clinicNameLatin),
  addressLine1: location.addressLine1,
  addressLine2: location.addressLine2,
  postalCode: location.postalCode,
  municipality: location.municipality,
  pin: location.pin,
});

export function toDentistCard(dentist: DirectoryDentist, signedIn: boolean, searchedService?: (typeof SERVICE_CODES)[number]): z.infer<typeof DentistCardResponse> {
  const featured = featuredService(dentist.services, signedIn, searchedService);
  return {
    id: dentist.id,
    rating: dentist.rating,
    slug: dentistSlug(dentist.displayName, dentist.id),
    displayName: dentist.displayName,
    displayNameLatin: latinName(dentist.displayName, dentist.displayNameLatin),
    specialty: dentist.specialty as Specialty,
    languages: dentist.languages,
    about: excerpt(dentist.biography),
    aboutEn: excerpt(dentist.biographyEn ?? ""),
    locations: dentist.locations.map(toPublicLocation),
    services: serviceNames(dentist.services),
    serviceCount: serviceNames(dentist.services, Number.MAX_SAFE_INTEGER).length,
    featuredService: featured ? toPrice(featured) : null,
    nextSession: nextSession(dentist.locations),
  };
}

export const toMapPin = (pin: MapPin): z.infer<typeof MapPinResponse> => ({
  ...pin,
  slug: dentistSlug(pin.displayName, pin.dentistId),
  specialty: pin.specialty as Specialty,
});

export function toPublicDentist(dentist: DirectoryProfile, signedIn: boolean): z.infer<typeof PublicDentistResponse> {
  return {
    id: dentist.id,
    rating: dentist.rating,
    slug: dentistSlug(dentist.displayName, dentist.id),
    displayName: dentist.displayName,
    displayNameLatin: latinName(dentist.displayName, dentist.displayNameLatin),
    specialty: dentist.specialty as Specialty,
    languages: dentist.languages,
    biography: dentist.biography,
    biographyEn: dentist.biographyEn ?? "",
    locations: dentist.locations.map((location) => ({
      ...toPublicLocation(location),
      timezone: location.timezone,
      hours: toWeekResponse(dentist.hours.get(location.id) ?? []),
      services: servicesAt(dentist.services, location.id, signedIn).map(toPrice),
    })),
  };
}
