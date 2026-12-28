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
import { DEFAULT_TIME_ZONE, timeOffSpan, type TimeOffInput, type TimeOffProps } from "../models/time-off.model";
import {
  MAX_AVAILABILITY_DAYS,
  bookingRange,
  datesSpan,
  freeSlots,
  localDates,
  ownWindows,
  rentedWindows,
  localClock as clockAt,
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
  AppointmentReasonRequiredError,
  TimeOffConflictError,
  TimeOffDentistsOnlyError,
  TimeOffInPastError,
  TimeOffNotFoundError,
} from "../errors/appointments.errors";
import type { AppointmentScope, AppointmentView, AppointmentsRepository, ReminderCandidate, ReminderKind } from "../repositories/appointments.repository";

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

/** One address on the "Find a dentist" card with its first days with free times, for the card's service there. */
export interface NextTimesPlace {
  locationId: string;
  kind: "OWN" | "RENTED";
  clinicName: string;
  addressLine1: string;
  postalCode: string;
  municipality: string;
  service: { id: string; code: string | null; customName: string | null; durationMinutes: number };
  timezone: string;
  /** The first days with free times within two weeks (empty when none), each with its free starts. */
  days: { date: string; times: string[] }[];
}

/** A dentist's addresses on the card (as the profile orders them: own first, then rented), each with its times. */
export interface NextTimes {
  dentistId: string;
  places: NextTimesPlace[];
}

/** How far the card looks for free times, and how many days with free times it shows. */
export const NEXT_TIMES_LOOKAHEAD_DAYS = MAX_AVAILABILITY_DAYS;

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

  /**
   * Public, for the search results: for each address of each dentist, the first days with free times (up to `days` of
   * them, within two weeks) for the card's service there – the one searched for, else a check-up, else the address's
   * first. Unknown or unlisted dentists are left out.
   */
  async nextTimes(ids: string[], options: { service?: string; days: number }): Promise<NextTimes[]> {
    const now = this.now();
    const results = await Promise.all(
      [...new Set(ids)].map(async (id): Promise<NextTimes | null> => {
        const profile = await this.deps.listedDentist(id, now);
        if (!profile) return null;
        const places: NextTimesPlace[] = [];
        for (const location of profile.locations) {
          const service = cardService(profile.services.filter((item) => item.locationId === location.id), options.service);
          if (!service) continue;
          const dates = localDates(zonedDate(new Date(bookingRange(now).earliest), location.timezone), NEXT_TIMES_LOOKAHEAD_DAYS);
          const slots = await this.slots(profile, { location, service }, dates, now);
          places.push({
            locationId: location.id,
            kind: location.kind,
            clinicName: location.clinicName,
            addressLine1: location.addressLine1,
            postalCode: location.postalCode,
            municipality: location.municipality,
            service: { id: service.id, code: service.code, customName: service.customName, durationMinutes: service.durationMinutes },
            timezone: location.timezone,
            days: slotsByDate(slots, dates, location.timezone).filter((day) => day.times.length).slice(0, options.days),
          });
        }
        return { dentistId: profile.id, places };
      }),
    );
    return results.filter((item): item is NextTimes => item !== null);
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

  // ── Reminders ────────────────────────────────────────────

  /**
   * Reminds patients of confirmed visits: 24 hours before (only if booked before that) and 2 hours before (only if
   * booked before that). Each is sent once, also when the job runs often or twice at once; cancelled visits are
   * skipped. With `dryRun` it only lists what it would send. Run by `npm run appointments:send-reminders`.
   */
  async sendReminders(options: { now?: Date; dryRun?: boolean } = {}): Promise<{ kind: ReminderKind; appointmentId: string; startsAt: Date }[]> {
    const now = options.now ?? this.now();
    const sent: { kind: ReminderKind; appointmentId: string; startsAt: Date }[] = [];
    for (const kind of ["HOURS", "DAY"] as const) {
      const ahead = REMINDER_HOURS[kind] * HOUR;
      // DAY: visits between 2 and 24 hours away (closer ones get the 2-hour reminder); HOURS: within 2 hours.
      const from = kind === "DAY" ? new Date(now.getTime() + REMINDER_HOURS.HOURS * HOUR) : now;
      const due = (await this.deps.appointments.reminderCandidates(kind, from, new Date(now.getTime() + ahead)))
        // Booked before the reminder's moment: a visit booked 10 hours ahead gets no "tomorrow" email.
        .filter((visit) => visit.createdAt.getTime() <= visit.startsAt.getTime() - ahead);
      for (const visit of due) {
        if (options.dryRun) {
          sent.push({ kind, appointmentId: visit.id, startsAt: visit.startsAt });
          continue;
        }
        const done = await this.deps.runInTransaction(async (tx) => {
          if (!(await this.deps.appointments.markReminderSent(visit.id, kind, now, tx))) return false;
          await this.notifyOne(visit.patientId, "APPOINTMENT_REMINDER", NOTIFICATION_LINKS.patientAppointments, reminderData(visit, kind), tx);
          return true;
        });
        if (done) sent.push({ kind, appointmentId: visit.id, startsAt: visit.startsAt });
      }
    }
    return sent;
  }

  // ── Time off ─────────────────────────────────────────────

  /** The dentist's time off not yet over, and the addresses they can take it at (as listed in "Find a dentist"). */
  async listTimeOff(user: User): Promise<{ items: TimeOffView[]; places: TimeOffPlace[] }> {
    if (user.accountType !== "DENTIST") throw new TimeOffDentistsOnlyError();
    const now = this.now();
    const [items, profile] = await Promise.all([this.deps.appointments.listTimeOff(user.id, now), this.deps.listedDentist(user.id, now)]);
    const places = (profile?.locations ?? []).map((location) => ({ locationId: location.id, kind: location.kind, clinicName: location.clinicName, municipality: location.municipality, timezone: location.timezone }));
    return { items: items.map((item) => withPlace(item, places)), places };
  }

  /**
   * Adds time off. Visits already booked in it (not yet started) are listed in a 409 TIME_OFF_CONFLICTS; with
   * `cancelAppointments` and a reason they are cancelled by the dentist and the patients told.
   */
  async addTimeOff(user: User, input: TimeOffInput & { cancelAppointments?: boolean; reason?: string | null }, meta: Partial<RequestMeta> = {}): Promise<{ timeOff: TimeOffView; appointmentsCancelled: number }> {
    if (user.accountType !== "DENTIST") throw new TimeOffDentistsOnlyError();
    const now = this.now();
    const reason = input.reason?.trim() || null;
    if (reason && containsContactDetails(reason)) throw new AppointmentContactDetailsError();
    const note = (input.note ?? "").trim();
    if (note && containsContactDetails(note)) throw new AppointmentContactDetailsError();
    return this.deps.runInTransaction(async (tx) => {
      await this.deps.appointments.lockUsers([user.id], tx);
      const profile = await this.deps.listedDentist(user.id, now, tx);
      const places = (profile?.locations ?? []).map((location) => ({ locationId: location.id, kind: location.kind, clinicName: location.clinicName, municipality: location.municipality, timezone: location.timezone }));
      const locationId = input.locationId ?? null;
      const place = locationId ? places.find((item) => item.locationId === locationId) : null;
      if (locationId && !place) throw new BookingOptionNotFoundError("LOCATION");
      const timeZone = place?.timezone ?? DEFAULT_TIME_ZONE;
      const { startsAt, endsAt } = timeOffSpan(input, timeZone);
      if (endsAt.getTime() <= now.getTime()) throw new TimeOffInPastError();

      const booked = await this.deps.appointments.confirmedOverlapping(user.id, locationId, startsAt, endsAt, now, tx);
      if (booked.length && !input.cancelAppointments) {
        throw new TimeOffConflictError(
          booked.map((view) => {
            const p = view.appointment.toSnapshot();
            return {
              id: p.id,
              date: zonedDate(p.startsAt, p.timezone),
              start: clockAt(p.startsAt.getTime(), p.timezone),
              end: clockAt(p.endsAt.getTime(), p.timezone),
              patient: view.patient.name,
              service: p.serviceCode ?? p.serviceName,
              clinicName: view.place.clinicName,
            };
          }),
        );
      }
      if (booked.length && !reason) throw new AppointmentReasonRequiredError();
      for (const view of booked) {
        const appointment = view.appointment;
        appointment.cancel("DENTIST", user.id, now, reason);
        await this.deps.appointments.save(appointment, tx);
        await this.audit(AUDIT_ACTIONS.appointmentCancelled, user.id, appointment.id, meta, { by: "DENTIST", cause: "TIME_OFF" }, tx);
        await this.notifyCancelled(appointment, "DENTIST", reason, "TIME_OFF", tx);
      }
      const timeOff = await this.deps.appointments.addTimeOff({ dentistId: user.id, locationId, startsAt, endsAt, timezone: timeZone, note }, tx);
      await this.audit(AUDIT_ACTIONS.timeOffAdded, user.id, timeOff.id, meta, { locationId, appointmentsCancelled: booked.length }, tx, "dentist_time_off");
      return { timeOff: withPlace(timeOff, places), appointmentsCancelled: booked.length };
    });
  }

  /** Removes the dentist's own time off (its times can be booked again). */
  async removeTimeOff(user: User, id: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    const timeOff = await this.deps.appointments.findTimeOff(id);
    if (!timeOff || timeOff.dentistId !== user.id) throw new TimeOffNotFoundError();
    await this.deps.runInTransaction(async (tx) => {
      await this.deps.appointments.removeTimeOff(id, tx);
      await this.audit(AUDIT_ACTIONS.timeOffRemoved, user.id, id, meta, {}, tx, "dentist_time_off");
    });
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
    const until = new Date(span.until.getTime() + 86_400_000);
    // Taken: every confirmed visit of the dentist anywhere, and their time off here or at all addresses.
    // One after the other: inside a booking's transaction both use the same connection.
    const visits = await this.deps.appointments.busy(profile.id, span.from, until, db);
    const timeOff = await this.deps.appointments.timeOffAt(profile.id, option.location.id, span.from, until, db);
    return freeSlots(windows, [...visits, ...timeOff], option.service.durationMinutes, bookingRange(now)).filter((slot) => slot.startsAt < span.until.getTime());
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

  private audit(action: AuditAction, actorUserId: string, id: string, meta: Partial<RequestMeta>, metadata: AuditMetadata, db: DbClient, entityType = "appointment"): Promise<void> {
    return this.deps.audit.record({ action, entityType, entityId: id, actorUserId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata }, db);
  }
}

/** The card's service at one address: the searched one, else a check-up, else the address's first. */
function cardService(services: readonly DirectoryService[], searched?: string): DirectoryService | null {
  const withCode = (code: string) => services.find((service) => service.code === code);
  return (searched ? withCode(searched) : undefined) ?? withCode("CHECKUP") ?? [...services].sort((a, b) => a.position - b.position)[0] ?? null;
}

const HOUR = 3_600_000;
/** How many hours before the start each reminder goes out. */
export const REMINDER_HOURS: Record<ReminderKind, number> = { DAY: 24, HOURS: 2 };

const reminderData = (visit: ReminderCandidate, kind: ReminderKind) => ({
  when: kind,
  startsAt: visit.startsAt.toISOString(),
  service: visit.service,
  dentist: visit.dentist,
  clinic: visit.clinic,
  address: visit.address,
});

export interface TimeOffPlace {
  locationId: string;
  kind: "OWN" | "RENTED";
  clinicName: string;
  municipality: string;
  timezone: string;
}

/** Time off with the address it is at (null: all addresses, or one no longer listed). */
export type TimeOffView = TimeOffProps & { place: TimeOffPlace | null };

const withPlace = (item: TimeOffProps, places: TimeOffPlace[]): TimeOffView => ({ ...item, place: places.find((place) => place.locationId === item.locationId) ?? null });

const patientName = (user: User): string => [user.firstName, user.lastName].filter(Boolean).join(" ") || user.name;

