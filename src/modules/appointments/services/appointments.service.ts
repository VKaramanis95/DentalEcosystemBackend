import type { UserRead as User } from "@/modules/identity";
import { idFromSlug, type DirectoryLocation, type DirectoryProfile, type DirectoryService } from "@/modules/directory";
import { parseClock } from "@/modules/practices";
import { containsContactDetails, type RentalCancelledHandler } from "@/modules/rent-a-chair";
import { NOTIFICATION_LINKS, type NotificationData, type NotificationType, type Notifier } from "@/modules/notifications";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";
import { daysBetween, zonedDate, zonedToUtc } from "@/platform/utils/zoned-time";
import { MAX_UPCOMING_PER_PATIENT, type Appointment, type AppointmentCanceller } from "../models/appointment.model";
import {
  MAX_AVAILABILITY_DAYS,
  bookingRange,
  datesSpan,
  freeSlots,
  localDates,
  ownWindows,
  rentedWindows,
  slotsByDate,
  type FreeSlot,
} from "../models/availability.model";
import {
  AppointmentContactDetailsError,
  AppointmentNotFoundError,
  BookingOptionNotFoundError,
  PatientBusyError,
  PatientsOnlyError,
  SlotNotAvailableError,
  TooManyAppointmentsError,
} from "../errors/appointments.errors";
import type { AppointmentScope, AppointmentView, AppointmentsRepository } from "../repositories/appointments.repository";

export interface AppointmentsServiceDeps {
  appointments: AppointmentsRepository;
  /** "Find a dentist": a listed dentist with addresses, patient hours, rental blocks and services, or null. */
  listedDentist: (id: string, now?: Date, db?: DbClient) => Promise<DirectoryProfile | null>;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  notify?: Notifier;
  now?: () => Date;
}

export interface AvailabilityQuery {
  locationId: string;
  serviceId: string;
  /** First local date (YYYY-MM-DD); today by default. */
  from?: string;
  days: number;
}

export interface Availability {
  timezone: string;
  durationMinutes: number;
  /** First and last local date that can be booked at all (2 hours' notice, 8 weeks ahead). */
  firstDate: string;
  lastDate: string;
  days: { date: string; times: string[] }[];
}

export interface BookingInput {
  dentistId: string;
  locationId: string;
  serviceId: string;
  /** Local date and time at the address, as listed by the availability. */
  date: string;
  time: string;
  note?: string;
}

interface BookingOption {
  location: DirectoryLocation;
  service: DirectoryService;
}

/**
 * Patient appointments (27 Dec 2026), following the v2.5 rules: instant booking (no acceptance step), a dentist is
 * never booked twice at the same time anywhere, service/duration/price frozen at booking, cancellation by either side
 * until the start (later than 30 minutes before the start = late, with a reason), completion or no-show by the dentist.
 * Who and where can be booked comes from "Find a dentist" (directory), so both always agree.
 */
export class AppointmentsService {
  constructor(private readonly deps: AppointmentsServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  /** Public: free starts of one service at one address of a listed dentist, per local date. */
  async availability(dentistRef: string, query: AvailabilityQuery): Promise<Availability> {
    const now = this.now();
    const dentistId = idFromSlug(dentistRef);
    const profile = dentistId ? await this.deps.listedDentist(dentistId, now) : null;
    if (!profile) throw new BookingOptionNotFoundError("DENTIST");
    const option = this.option(profile, query.locationId, query.serviceId);
    const timeZone = option.location.timezone;
    const range = bookingRange(now);
    const firstDate = zonedDate(new Date(range.earliest), timeZone);
    const lastDate = zonedDate(new Date(range.latest), timeZone);
    const first = query.from && query.from > firstDate ? query.from : firstDate;
    const days = Math.max(0, Math.min(query.days, MAX_AVAILABILITY_DAYS, daysBetween(first, lastDate) + 1));
    const dates = localDates(first, days);
    const slots = days ? await this.slots(profile, option, dates, now) : [];
    return { timezone: timeZone, durationMinutes: option.service.durationMinutes, firstDate, lastDate, days: slotsByDate(slots, dates, timeZone) };
  }

  /** A patient books a free start; confirmed at once. Both sides are told. */
  async book(patient: User, input: BookingInput, meta: Partial<RequestMeta> = {}): Promise<AppointmentView> {
    if (patient.accountType !== "PATIENT") throw new PatientsOnlyError();
    const note = (input.note ?? "").trim();
    if (note && containsContactDetails(note)) throw new AppointmentContactDetailsError();
    const now = this.now();
    const id = await this.deps.runInTransaction(async (tx) => {
      // One booking at a time per dentist and per patient: the free times are read again under the lock.
      await this.deps.appointments.lockUsers([input.dentistId, patient.id], tx);
      const profile = await this.deps.listedDentist(input.dentistId, now, tx);
      if (!profile) throw new BookingOptionNotFoundError("DENTIST");
      const option = this.option(profile, input.locationId, input.serviceId);
      const timeZone = option.location.timezone;
      const minutes = parseClock(input.time);
      if (minutes === null) throw new SlotNotAvailableError();
      const startsAt = zonedToUtc(input.date, minutes, timeZone);
      const slot = (await this.slots(profile, option, [input.date], now, tx)).find((item) => item.startsAt === startsAt.getTime());
      if (!slot) throw new SlotNotAvailableError();
      const endsAt = new Date(startsAt.getTime() + option.service.durationMinutes * 60_000);
      if (await this.deps.appointments.patientBusy(patient.id, startsAt, endsAt, tx)) throw new PatientBusyError();
      if ((await this.deps.appointments.countUpcomingForPatient(patient.id, now, tx)) >= MAX_UPCOMING_PER_PATIENT) throw new TooManyAppointmentsError(MAX_UPCOMING_PER_PATIENT);

      const service = option.service;
      const appointment = await this.deps.appointments.create(
        {
          patientId: patient.id,
          dentistId: profile.id,
          locationId: option.location.id,
          rentalId: slot.rentalId,
          serviceCode: service.code,
          serviceName: service.code ? null : service.customName,
          durationMinutes: service.durationMinutes,
          // A price the dentist keeps for the practice is not frozen as a number.
          priceFromMinor: service.priceVisibility === "HIDDEN" ? null : service.priceFromMinor,
          currency: "EUR",
          startsAt,
          endsAt,
          timezone: timeZone,
          patientNote: note,
        },
        tx,
      );
      await this.audit(AUDIT_ACTIONS.appointmentBooked, patient.id, appointment.id, meta, { dentistId: profile.id, locationId: option.location.id, rental: Boolean(slot.rentalId) }, tx);
      const data = { startsAt: startsAt.toISOString(), service: service.code ?? service.customName ?? "", clinic: option.location.clinicName };
      await this.notifyOne(profile.id, "APPOINTMENT_BOOKED", NOTIFICATION_LINKS.dentistAppointments, { ...data, patient: patientName(patient) }, tx);
      await this.notifyOne(patient.id, "APPOINTMENT_CONFIRMED", NOTIFICATION_LINKS.patientAppointments, { ...data, dentist: profile.displayName, address: `${option.location.addressLine1}, ${option.location.municipality}` }, tx);
      return appointment.id;
    });
    return (await this.deps.appointments.findView(id))!;
  }

  /** The patient's own visits. */
  async listMine(user: User, scope: AppointmentScope, page: PageRequest): Promise<{ items: AppointmentView[]; meta: PageMeta }> {
    const { items, total } = await this.deps.appointments.list({ patientId: user.id, scope, now: this.now(), ...toSkipTake(page) });
    return { items, meta: buildPageMeta(page, total) };
  }

  /** The dentist's visits at every address (own and rented chairs). */
  async listForDentist(user: User, scope: AppointmentScope, page: PageRequest): Promise<{ items: AppointmentView[]; meta: PageMeta }> {
    const { items, total } = await this.deps.appointments.list({ dentistId: user.id, scope, now: this.now(), ...toSkipTake(page) });
    return { items, meta: buildPageMeta(page, total) };
  }

  async get(user: User, id: string): Promise<AppointmentView> {
    const view = await this.deps.appointments.findView(id);
    if (!view || (view.patient.id !== user.id && view.dentist.id !== user.id)) throw new AppointmentNotFoundError();
    return view;
  }

  /** The patient or the dentist cancels until the start (a reason within the last 30 minutes); the other side is told. */
  async cancel(user: User, id: string, reason: string | null, meta: Partial<RequestMeta> = {}): Promise<AppointmentView> {
    const now = this.now();
    const text = reason?.trim() || null;
    if (text && containsContactDetails(text)) throw new AppointmentContactDetailsError();
    await this.deps.runInTransaction(async (tx) => {
      const appointment = await this.participant(user, id, tx);
      const by: AppointmentCanceller = appointment.patientId === user.id ? "PATIENT" : "DENTIST";
      appointment.cancel(by, user.id, now, text);
      await this.deps.appointments.save(appointment, tx);
      const late = appointment.toSnapshot().lateCancellation;
      await this.audit(AUDIT_ACTIONS.appointmentCancelled, user.id, id, meta, { by, late }, tx);
      await this.notifyCancelled(appointment, by, text, null, tx);
    });
    return (await this.deps.appointments.findView(id))!;
  }

  /** The dentist marks the visit done (from its start). */
  async complete(user: User, id: string, meta: Partial<RequestMeta> = {}): Promise<AppointmentView> {
    await this.deps.runInTransaction(async (tx) => {
      const appointment = await this.asDentist(user, id, tx);
      appointment.complete(this.now());
      await this.deps.appointments.save(appointment, tx);
      await this.audit(AUDIT_ACTIONS.appointmentCompleted, user.id, id, meta, {}, tx);
    });
    return (await this.deps.appointments.findView(id))!;
  }

  /** The dentist marks that the patient did not come (30 minutes after the start at the earliest); the patient is told. */
  async markNoShow(user: User, id: string, meta: Partial<RequestMeta> = {}): Promise<AppointmentView> {
    await this.deps.runInTransaction(async (tx) => {
      const appointment = await this.asDentist(user, id, tx);
      appointment.markNoShow(this.now());
      await this.deps.appointments.save(appointment, tx);
      await this.audit(AUDIT_ACTIONS.appointmentNoShow, user.id, id, meta, {}, tx);
      const p = appointment.toSnapshot();
      await this.notifyOne(p.patientId, "APPOINTMENT_NO_SHOW", NOTIFICATION_LINKS.patientAppointments, { startsAt: p.startsAt.toISOString(), service: p.serviceCode ?? p.serviceName ?? "" }, tx);
    });
    return (await this.deps.appointments.findView(id))!;
  }

  /**
   * For rent-a-chair (inside the cancellation): the renter's visits at that chair are cancelled and the patients told.
   * The renter cancelling counts as the dentist cancelling; the host cancelling, as the platform (not the dentist's doing).
   */
  readonly cancelForRental: RentalCancelledHandler = async (rental, context, tx) => {
    const now = this.now();
    const visits = await this.deps.appointments.upcomingForRental(rental.id, now, tx);
    const by: AppointmentCanceller = context.side === "RENTER" ? "DENTIST" : "SYSTEM";
    for (const appointment of visits) {
      appointment.cancel(by, by === "DENTIST" ? context.actorId : null, now, context.reason);
      await this.deps.appointments.save(appointment, tx);
      await this.audit(AUDIT_ACTIONS.appointmentCancelled, context.actorId, appointment.id, {}, { by, cause: "RENTAL_CANCELLED", rentalId: rental.id }, tx);
      await this.notifyCancelled(appointment, by, context.reason, "RENTAL_CANCELLED", tx);
    }
    return visits.length;
  };

  /** For practices: upcoming visits block hiding or deleting an address; past ones block deleting it (history). */
  async locationBlockers(locationId: string, db: DbClient, purpose: "DEACTIVATE" | "DELETE"): Promise<("APPOINTMENTS" | "APPOINTMENT_HISTORY")[]> {
    if ((await this.deps.appointments.countUpcomingAt(locationId, this.now(), db)) > 0) return ["APPOINTMENTS"];
    if (purpose === "DELETE" && (await this.deps.appointments.countAllAt(locationId, db)) > 0) return ["APPOINTMENT_HISTORY"];
    return [];
  }

  /** For rent-a-chair's cards: upcoming visits per rental. */
  countForRentals(rentalIds: string[], db?: DbClient): Promise<Map<string, number>> {
    return this.deps.appointments.countUpcomingByRental(rentalIds, this.now(), db);
  }

  // ── Helpers ─────────────────────────────────────────────

  /** The address and service asked for, as "Find a dentist" lists them. */
  private option(profile: DirectoryProfile, locationId: string, serviceId: string): BookingOption {
    const location = profile.locations.find((item) => item.id === locationId);
    if (!location) throw new BookingOptionNotFoundError("LOCATION");
    const service = profile.services.find((item) => item.locationId === locationId && item.id === serviceId);
    if (!service) throw new BookingOptionNotFoundError("SERVICE");
    return { location, service };
  }

  /** Free starts on these local dates: the dentist's working windows there minus every confirmed visit of theirs. */
  private async slots(profile: DirectoryProfile, option: BookingOption, dates: string[], now: Date, db?: DbClient): Promise<FreeSlot[]> {
    const timeZone = option.location.timezone;
    const span = datesSpan(dates[0]!, dates.length, timeZone);
    const windows = (option.location.kind === "OWN" ? ownWindows(profile.hours.get(option.location.id) ?? [], dates, timeZone) : rentedWindows(option.location.blocks))
      // Starts fall on these dates; a visit may run past midnight when the window does (e.g. a rental until 02:00).
      .filter((window) => window.startsAt < span.until.getTime() && window.endsAt > span.from.getTime())
      .map((window) => ({ ...window, startsAt: Math.max(window.startsAt, span.from.getTime()) }));
    const busy = await this.deps.appointments.busy(profile.id, span.from, new Date(span.until.getTime() + 86_400_000), db);
    return freeSlots(windows, busy, option.service.durationMinutes, bookingRange(now)).filter((slot) => slot.startsAt < span.until.getTime());
  }

  private async participant(user: User, id: string, db: DbClient): Promise<Appointment> {
    const appointment = await this.deps.appointments.findById(id, db);
    if (!appointment || (appointment.patientId !== user.id && appointment.dentistId !== user.id)) throw new AppointmentNotFoundError();
    return appointment;
  }

  private async asDentist(user: User, id: string, db: DbClient): Promise<Appointment> {
    const appointment = await this.deps.appointments.findById(id, db);
    if (!appointment || appointment.dentistId !== user.id) throw new AppointmentNotFoundError();
    return appointment;
  }

  /** The other side hears of a cancellation; when the platform cancels, both sides do. */
  private async notifyCancelled(appointment: Appointment, by: AppointmentCanceller, reason: string | null, cause: string | null, db: DbClient): Promise<void> {
    const p = appointment.toSnapshot();
    const data: NotificationData = { startsAt: p.startsAt.toISOString(), service: p.serviceCode ?? p.serviceName ?? "", by, reason, cause };
    if (by !== "PATIENT") await this.notifyOne(p.patientId, "APPOINTMENT_CANCELLED", NOTIFICATION_LINKS.patientAppointments, data, db);
    if (by !== "DENTIST") await this.notifyOne(p.dentistId, "APPOINTMENT_CANCELLED", NOTIFICATION_LINKS.dentistAppointments, data, db);
  }

  private async notifyOne(userId: string, type: NotificationType, link: string, data: NotificationData, db: DbClient): Promise<void> {
    await this.deps.notify?.toUsers([userId], { type, link, data }, db);
  }

  private audit(action: AuditAction, actorUserId: string, id: string, meta: Partial<RequestMeta>, metadata: AuditMetadata, db: DbClient): Promise<void> {
    return this.deps.audit.record({ action, entityType: "appointment", entityId: id, actorUserId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata }, db);
  }
}

const patientName = (user: User): string => [user.firstName, user.lastName].filter(Boolean).join(" ") || user.name;

