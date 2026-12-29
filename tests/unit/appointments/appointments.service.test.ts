import { beforeEach, describe, expect, it } from "vitest";
import { AppointmentsService } from "@/modules/appointments/services/appointments.service";
import { Appointment, type AppointmentProps, type NewAppointment } from "@/modules/appointments/models/appointment.model";
import type { TimeOffProps } from "@/modules/appointments/models/time-off.model";
import type { AppointmentListQuery, AppointmentView, AppointmentsRepository } from "@/modules/appointments/repositories/appointments.repository";
import { toAppointmentResponse } from "@/modules/appointments/dtos/appointments.dto";
import type { DirectoryProfile } from "@/modules/directory";
import { FakeAudit, FakeNotifier, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2027-01-11T06:00:00.000Z"); // Monday 08:00 Athens
const DENTIST_ID = "11111111-1111-4111-8111-111111111111";
const PATIENT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_PATIENT = "33333333-3333-4333-8333-333333333333";
const OWN = "44444444-4444-4444-8444-444444444444";
const RENTED = "55555555-5555-4555-8555-555555555555";
const SERVICE = "66666666-6666-4666-8666-666666666666";
const MINE = "77777777-7777-4777-8777-777777777777";

const place = (id: string, kind: "OWN" | "RENTED") => ({
  kind, sessions: [], blocks: kind === "RENTED" ? [{ rentalId: "rental-1", startsAt: new Date("2027-01-13T07:00:00Z"), endsAt: new Date("2027-01-13T09:00:00Z") }] : [],
  id, label: null, clinicName: kind === "OWN" ? "Smile" : "Host Clinic", addressLine1: "Κηφισίας 10", addressLine2: null, postalCode: "15125", municipality: "Μαρούσι",
  timezone: "Europe/Athens", pin: null,
});

const profile = (): DirectoryProfile => ({
  id: DENTIST_ID, displayName: "Μαρία Παπαδοπούλου", specialty: "GENERAL", languages: ["el"], biography: "", rating: { average: null, count: 0 },
  locations: [place(OWN, "OWN"), place(RENTED, "RENTED")],
  services: [
    { id: SERVICE, locationId: OWN, code: "CHECKUP", customName: null, durationMinutes: 30, priceFromMinor: 3000, priceVisibility: "PUBLIC", position: 0 },
    { id: MINE, locationId: RENTED, code: null, customName: "Λεύκανση", durationMinutes: 60, priceFromMinor: 20000, priceVisibility: "HIDDEN", position: 0 },
  ],
  // Tuesday (weekday 2) 09:00–11:00 local at the own address.
  hours: new Map([[OWN, [{ weekday: 2, intervals: [{ opensAt: 540, closesAt: 660 }] }]]]),
});

class InMemoryAppointments implements AppointmentsRepository {
  rows: AppointmentProps[] = [];
  locks: string[][] = [];
  async lockUsers(ids: string[]) { this.locks.push([...ids].sort()); }
  async create(props: NewAppointment) {
    const row: AppointmentProps = { ...props, id: `a${this.rows.length + 1}`, status: "CONFIRMED", cancelledBy: null, cancelledById: null, cancelledAt: null, cancelReason: null, lateCancellation: false, closedAt: null, createdAt: NOW, rescheduleCount: 0, rescheduledAt: null };
    this.rows.push(row);
    return Appointment.fromProps(row);
  }
  async findById(id: string) {
    const row = this.rows.find((item) => item.id === id);
    return row ? Appointment.fromProps(row) : null;
  }
  async save(appointment: Appointment) {
    const p = appointment.toSnapshot();
    this.rows = this.rows.map((row) => (row.id === p.id ? p : row));
  }
  async findView(id: string): Promise<AppointmentView | null> {
    const row = this.rows.find((item) => item.id === id);
    if (!row) return null;
    return {
      appointment: Appointment.fromProps(row),
      dentist: { id: row.dentistId, displayName: "Μαρία Παπαδοπούλου", displayNameLatin: "Maria Papadopoulou", specialty: "GENERAL" },
      patient: { id: row.patientId, name: "Νίκος Ασθενής", nameLatin: "Nikos Asthenis", phone: this.phones.get(row.patientId) ?? null },
      place: { locationId: row.locationId, kind: row.rentalId ? "RENTED" : "OWN", clinicName: "Smile", clinicNameLatin: "Smile", addressLine1: "Κηφισίας 10", addressLine2: null, postalCode: "15125", municipality: "Μαρούσι" },
      review: null,
    };
  }
  async list(query: AppointmentListQuery) {
    const items = this.rows.filter((row) => (!query.patientId || row.patientId === query.patientId) && (!query.dentistId || row.dentistId === query.dentistId));
    return { items: (await Promise.all(items.map((row) => this.findView(row.id)))) as AppointmentView[], total: items.length };
  }
  private confirmed(from: Date, until: Date) {
    return this.rows.filter((row) => row.status === "CONFIRMED" && row.startsAt < until && row.endsAt > from);
  }
  async busy(dentistId: string, from: Date, until: Date, _db?: unknown, exceptId?: string) {
    return this.confirmed(from, until).filter((row) => row.dentistId === dentistId && row.id !== exceptId).map((row) => ({ startsAt: row.startsAt.getTime(), endsAt: row.endsAt.getTime() }));
  }
  async patientBusy(patientId: string, from: Date, until: Date, _db?: unknown, exceptId?: string) {
    return this.confirmed(from, until).some((row) => row.patientId === patientId && row.id !== exceptId);
  }
  async saveMove(appointment: Appointment) {
    await this.save(appointment);
  }
  async countUpcomingForPatient(patientId: string, now: Date) {
    return this.rows.filter((row) => row.patientId === patientId && row.status === "CONFIRMED" && row.endsAt > now).length;
  }
  async countUpcomingAt(locationId: string, now: Date) {
    return this.rows.filter((row) => row.locationId === locationId && row.status === "CONFIRMED" && row.endsAt > now).length;
  }
  async countAllAt(locationId: string) {
    return this.rows.filter((row) => row.locationId === locationId).length;
  }
  summaries = new Set<string>();
  invites = new Set<string>();
  async confirmedBetween(from: Date, until: Date) {
    return this.rows
      .filter((row) => row.status === "CONFIRMED" && row.startsAt >= from && row.startsAt < until)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((row) => ({ id: row.id, dentistId: row.dentistId, startsAt: row.startsAt, timezone: row.timezone }));
  }
  async claimDaySummary(dentistId: string, date: string) {
    if (this.summaries.has(`${dentistId}:${date}`)) return false;
    this.summaries.add(`${dentistId}:${date}`);
    return true;
  }
  async reviewInviteCandidates(from: Date, until: Date) {
    return this.rows
      .filter((row) => row.status === "COMPLETED" && row.endsAt > from && row.endsAt <= until && !this.invites.has(row.id))
      .map((row) => ({ id: row.id, patientId: row.patientId, startsAt: row.startsAt, createdAt: row.createdAt, service: row.serviceCode ?? "", dentist: "Μαρία Παπαδοπούλου", clinic: "Smile", address: "Κηφισίας 10" }));
  }
  async claimReviewInvite(id: string) {
    if (this.invites.has(id)) return false;
    this.invites.add(id);
    return true;
  }
  phones = new Map<string, string>();
  async findPhone(userId: string) {
    return this.phones.get(userId) ?? null;
  }
  async savePhone(userId: string, phone: string) {
    this.phones.set(userId, phone);
  }
  async upcomingForUser(userId: string, now: Date) {
    return this.rows.filter((row) => (row.patientId === userId || row.dentistId === userId) && row.status === "CONFIRMED" && row.startsAt > now).map((row) => Appointment.fromProps(row));
  }
  async history(userId: string, side: "patient" | "dentist", now: Date) {
    const mine = this.rows.filter((row) => (side === "patient" ? row.patientId : row.dentistId) === userId);
    const self = side === "patient" ? "PATIENT" : "DENTIST";
    const cancelled = mine.filter((row) => row.status === "CANCELLED" && row.cancelledBy === self);
    return {
      upcoming: mine.filter((row) => row.status === "CONFIRMED" && row.endsAt > now).length,
      completed: mine.filter((row) => row.status === "COMPLETED").length,
      noShows: mine.filter((row) => row.status === "NO_SHOW").length,
      cancelled: cancelled.length,
      lateCancelled: cancelled.filter((row) => row.lateCancellation).length,
      cancelledByOthers: mine.filter((row) => row.status === "CANCELLED").length - cancelled.length,
    };
  }
  async upcomingForRental(rentalId: string, now: Date) {
    return this.rows.filter((row) => row.rentalId === rentalId && row.status === "CONFIRMED" && row.startsAt > now).map((row) => Appointment.fromProps(row));
  }
  async confirmedOverlapping(dentistId: string, locationId: string | null, from: Date, until: Date, now: Date) {
    const rows = this.rows.filter((row) => row.dentistId === dentistId && row.status === "CONFIRMED" && row.startsAt < until && row.startsAt > now && row.endsAt > from && (!locationId || row.locationId === locationId));
    return (await Promise.all(rows.map((row) => this.findView(row.id)))) as AppointmentView[];
  }
  sentReminders = new Map<string, Date>();
  async reminderCandidates(kind: "DAY" | "HOURS", from: Date, until: Date) {
    return this.rows
      .filter((row) => row.status === "CONFIRMED" && row.startsAt > from && row.startsAt <= until && !this.sentReminders.has(`${kind}:${row.id}`))
      .map((row) => ({ id: row.id, patientId: row.patientId, startsAt: row.startsAt, createdAt: row.createdAt, service: row.serviceCode ?? row.serviceName ?? "", dentist: "Μαρία Παπαδοπούλου", clinic: "Smile", address: "Κηφισίας 10, Μαρούσι" }));
  }
  async markReminderSent(id: string, kind: "DAY" | "HOURS", now: Date) {
    const row = this.rows.find((item) => item.id === id);
    if (!row || row.status !== "CONFIRMED" || this.sentReminders.has(`${kind}:${id}`)) return false;
    this.sentReminders.set(`${kind}:${id}`, now);
    return true;
  }
  timeOff: TimeOffProps[] = [];
  async addTimeOff(props: Omit<TimeOffProps, "id" | "createdAt">) {
    const row = { ...props, id: `t${this.timeOff.length + 1}`, createdAt: NOW };
    this.timeOff.push(row);
    return row;
  }
  async listTimeOff(dentistId: string, now: Date) {
    return this.timeOff.filter((row) => row.dentistId === dentistId && row.endsAt > now);
  }
  async findTimeOff(id: string) {
    return this.timeOff.find((row) => row.id === id) ?? null;
  }
  async removeTimeOff(id: string) {
    this.timeOff = this.timeOff.filter((row) => row.id !== id);
  }
  async timeOffAt(dentistId: string, locationId: string, from: Date, until: Date) {
    return this.timeOff
      .filter((row) => row.dentistId === dentistId && row.startsAt < until && row.endsAt > from && (row.locationId === null || row.locationId === locationId))
      .map((row) => ({ startsAt: row.startsAt.getTime(), endsAt: row.endsAt.getTime() }));
  }
  async countUpcomingByRental(rentalIds: string[], now: Date) {
    const counts = new Map<string, number>();
    for (const row of this.rows) if (row.rentalId && rentalIds.includes(row.rentalId) && row.status === "CONFIRMED" && row.startsAt > now) counts.set(row.rentalId, (counts.get(row.rentalId) ?? 0) + 1);
    return counts;
  }
}

describe("AppointmentsService", () => {
  let repo: InMemoryAppointments;
  let notifier: FakeNotifier;
  let audit: FakeAudit;
  let now: Date;
  let service: AppointmentsService;
  let listed: DirectoryProfile | null;
  const patient = buildUser({ id: PATIENT_ID, firstName: "Νίκος", lastName: "Ασθενής", accountType: "PATIENT" });
  const other = buildUser({ id: OTHER_PATIENT, accountType: "PATIENT" });
  const dentist = buildUser({ id: DENTIST_ID, accountType: "DENTIST", verificationStatus: "VERIFIED" });
  const booking = { dentistId: DENTIST_ID, locationId: OWN, serviceId: SERVICE, date: "2027-01-12", time: "09:00" };

  beforeEach(() => {
    repo = new InMemoryAppointments();
    repo.phones.set(PATIENT_ID, "+306900000001");
    repo.phones.set(OTHER_PATIENT, "+306900000002");
    notifier = new FakeNotifier();
    audit = new FakeAudit();
    now = NOW;
    listed = profile();
    service = new AppointmentsService({
      appointments: repo,
      listedDentist: async (id) => (listed && id === listed.id ? listed : null),
      audit,
      runInTransaction: fakeTransactionRunner().run as never,
      notify: notifier as never,
      now: () => now,
    });
  });

  it("lists free times of a service at an own address, minus the dentist's visits anywhere", async () => {
    const free = await service.availability(`maria-papadopoulou-${DENTIST_ID}`, { locationId: OWN, serviceId: SERVICE, from: "2027-01-12", days: 2 });
    expect(free).toMatchObject({ timezone: "Europe/Athens", durationMinutes: 30, firstDate: "2027-01-11" });
    expect(free.days).toEqual([
      { date: "2027-01-12", times: ["09:00", "09:15", "09:30", "09:45", "10:00", "10:15", "10:30"] },
      { date: "2027-01-13", times: [] },
    ]);
    await service.book(patient, { ...booking, time: "09:30" });
    const after = await service.availability(DENTIST_ID, { locationId: OWN, serviceId: SERVICE, from: "2027-01-12", days: 1 });
    expect(after.days[0]!.times).toEqual(["09:00", "10:00", "10:15", "10:30"]);
    await expect(service.availability(DENTIST_ID, { locationId: OWN, serviceId: MINE, days: 1 })).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND", details: { reason: "SERVICE" } });
    listed = null;
    await expect(service.availability(DENTIST_ID, { locationId: OWN, serviceId: SERVICE, days: 1 })).rejects.toMatchObject({ details: { reason: "DENTIST" } });
  });

  it("gives each card its addresses with their first days with free times, for the searched service, else a check-up", async () => {
    await service.book(patient, booking); // 09:00 taken
    const [card, ...rest] = await service.nextTimes([DENTIST_ID, "99999999-9999-4999-8999-999999999999"], { service: "CLEANING", days: 6 });
    expect(rest).toEqual([]);
    expect(card!.places.map((place) => [place.locationId, place.kind, place.service.id])).toEqual([[OWN, "OWN", SERVICE], [RENTED, "RENTED", MINE]]);
    // Own address: only Tuesdays, the two within two weeks; the first starts after the 09:00–09:30 visit.
    expect(card!.places[0]!.days.map((day) => day.date)).toEqual(["2027-01-12", "2027-01-19"]);
    expect(card!.places[0]!.days[0]!.times[0]).toBe("09:30");
    // Rented chair: the rental day, with the custom service offered there.
    expect(card!.places[1]).toMatchObject({ clinicName: "Host Clinic", service: { customName: "Λεύκανση" }, days: [{ date: "2027-01-13", times: ["09:00", "09:15", "09:30", "09:45", "10:00"] }] });
    expect((await service.nextTimes([DENTIST_ID], { days: 1 }))[0]!.places[0]!.days).toHaveLength(1);
    listed = { ...profile(), services: [], locations: [] };
    expect(await service.nextTimes([DENTIST_ID], { days: 6 })).toEqual([{ dentistId: DENTIST_ID, places: [] }]);
  });

  it("books instantly, freezes the service and tells both sides", async () => {
    const view = await service.book(patient, { ...booking, note: "Πρώτη επίσκεψη" });
    expect(repo.locks).toEqual([[DENTIST_ID, PATIENT_ID].sort()]);
    expect(view.appointment.toSnapshot()).toMatchObject({
      status: "CONFIRMED", serviceCode: "CHECKUP", durationMinutes: 30, priceFromMinor: 3000, rentalId: null,
      startsAt: new Date("2027-01-12T07:00:00Z"), endsAt: new Date("2027-01-12T07:30:00Z"), timezone: "Europe/Athens", patientNote: "Πρώτη επίσκεψη",
    });
    expect(notifier.typesFor(DENTIST_ID)).toEqual(["APPOINTMENT_BOOKED"]);
    expect(notifier.sent.find((item) => item.userId === DENTIST_ID)?.data).toMatchObject({ patient: "Νίκος Ασθενής", service: "CHECKUP" });
    expect(notifier.typesFor(PATIENT_ID)).toEqual(["APPOINTMENT_CONFIRMED"]);
    expect(audit.entries.at(-1)).toMatchObject({ action: "appointments.booked", entityType: "appointment" });
    expect(toAppointmentResponse(view, PATIENT_ID, now)).toMatchObject({
      role: "PATIENT", local: { date: "2027-01-12", start: "09:00", end: "09:30" }, cancel: { canCancel: true, late: false }, canComplete: false,
      dentist: { slug: `maria-papadopoulou-${DENTIST_ID}` },
    });
  });

  it("books a rented chair inside the rental's times and keeps a price the dentist does not show out", async () => {
    const view = await service.book(patient, { dentistId: DENTIST_ID, locationId: RENTED, serviceId: MINE, date: "2027-01-13", time: "09:00" });
    expect(view.appointment.toSnapshot()).toMatchObject({ rentalId: "rental-1", serviceCode: null, serviceName: "Λεύκανση", priceFromMinor: null });
    // The rental ends at 11:00 local; a 60-minute visit can start at 10:00 at the latest.
    await expect(service.book(other, { dentistId: DENTIST_ID, locationId: RENTED, serviceId: MINE, date: "2027-01-13", time: "10:15" })).rejects.toMatchObject({ code: "SLOT_NOT_AVAILABLE" });
  });

  it("refuses taken, too soon, odd or non-patient bookings, overlaps and too many", async () => {
    await service.book(patient, booking);
    await expect(service.book(other, booking)).rejects.toMatchObject({ code: "SLOT_NOT_AVAILABLE" });
    await expect(service.book(other, { ...booking, time: "09:10" })).rejects.toMatchObject({ code: "SLOT_NOT_AVAILABLE" });
    await expect(service.book(dentist, { ...booking, time: "10:00" })).rejects.toMatchObject({ code: "APPOINTMENT_PATIENTS_ONLY" });
    await expect(service.book(other, { ...booking, time: "10:00", note: "call me 6912345678" })).rejects.toMatchObject({ code: "APPOINTMENT_CONTACT_DETAILS" });
    now = new Date("2027-01-12T05:30:00Z"); // 07:30 local: 09:00 is only 1.5 hours away
    await expect(service.book(other, { ...booking, time: "09:15" })).rejects.toMatchObject({ code: "SLOT_NOT_AVAILABLE" });
    now = NOW;
    repo.rows.push({ ...repo.rows[0]!, id: "elsewhere", dentistId: "someone-else", startsAt: new Date("2027-01-12T08:00:00Z"), endsAt: new Date("2027-01-12T09:00:00Z") });
    await expect(service.book(patient, { ...booking, time: "10:00" })).rejects.toMatchObject({ code: "APPOINTMENT_OVERLAP" });
    for (let i = 0; i < 4; i += 1) repo.rows.push({ ...repo.rows[0]!, id: `x${i}`, dentistId: "someone-else", startsAt: new Date(`2027-02-0${i + 1}T08:00:00Z`), endsAt: new Date(`2027-02-0${i + 1}T09:00:00Z`) });
    await expect(service.book(patient, { ...booking, time: "09:30" })).rejects.toMatchObject({ code: "APPOINTMENT_LIMIT", details: { limit: 5 } });
  });

  it("lets either side cancel (late with a reason) and tells the other; the dentist closes past visits", async () => {
    const first = await service.book(patient, booking);
    notifier.sent = [];
    const cancelled = await service.cancel(patient, first.appointment.id, null);
    expect(cancelled.appointment.toSnapshot()).toMatchObject({ status: "CANCELLED", cancelledBy: "PATIENT", lateCancellation: false });
    expect(notifier.sent.map((item) => [item.userId, item.type])).toEqual([[DENTIST_ID, "APPOINTMENT_CANCELLED"]]);
    await expect(service.cancel(other, first.appointment.id, null)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const second = await service.book(patient, { ...booking, time: "10:00" });
    now = new Date("2027-01-12T07:45:00Z"); // 09:45 local, 15 minutes before
    await expect(service.cancel(dentist, second.appointment.id, "")).rejects.toMatchObject({ code: "APPOINTMENT_REASON_REQUIRED" });
    await service.cancel(dentist, second.appointment.id, "Έκτακτο");
    expect(notifier.sent.at(-1)).toMatchObject({ userId: PATIENT_ID, type: "APPOINTMENT_CANCELLED", data: { by: "DENTIST", reason: "Έκτακτο" } });

    now = NOW;
    const third = await service.book(patient, { ...booking, time: "10:30" });
    now = new Date("2027-01-12T09:10:00Z"); // 11:10 local: 40 minutes after the start
    await expect(service.complete(patient, third.appointment.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await service.markNoShow(dentist, third.appointment.id);
    expect(notifier.sent.at(-1)).toMatchObject({ userId: PATIENT_ID, type: "APPOINTMENT_NO_SHOW" });
    expect((await service.listForDentist(dentist, "past", { page: 1, limit: 20 })).meta.total).toBe(3);
  });

  it("takes time off: its times cannot be booked, booked visits are listed first and cancelled only on request", async () => {
    const tuesday = { startDate: "2027-01-12", endDate: "2027-01-12", startTime: "10:00", endTime: "11:00" };
    await expect(service.addTimeOff(patient, tuesday)).rejects.toMatchObject({ code: "TIME_OFF_DENTISTS_ONLY" });
    const added = await service.addTimeOff(dentist, { ...tuesday, locationId: OWN, note: "Σεμινάριο" });
    expect(added).toMatchObject({ appointmentsCancelled: 0, timeOff: { locationId: OWN, timezone: "Europe/Athens", note: "Σεμινάριο", place: { clinicName: "Smile" } } });
    expect(added.timeOff.startsAt).toEqual(new Date("2027-01-12T08:00:00Z"));
    const free = await service.availability(DENTIST_ID, { locationId: OWN, serviceId: SERVICE, from: "2027-01-12", days: 1 });
    expect(free.days[0]!.times).toEqual(["09:00", "09:15", "09:30"]);

    // A whole day at all addresses with a visit booked: 409 with the visit, then cancelled with a reason.
    await service.book(patient, { ...booking, date: "2027-01-19" });
    const allDay = { startDate: "2027-01-19", endDate: "2027-01-19" };
    await expect(service.addTimeOff(dentist, allDay)).rejects.toMatchObject({
      code: "TIME_OFF_CONFLICTS",
      details: { appointments: [{ date: "2027-01-19", start: "09:00", end: "09:30", patient: "Νίκος Ασθενής", service: "CHECKUP" }] },
    });
    await expect(service.addTimeOff(dentist, { ...allDay, cancelAppointments: true })).rejects.toMatchObject({ code: "APPOINTMENT_REASON_REQUIRED" });
    notifier.sent = [];
    const second = await service.addTimeOff(dentist, { ...allDay, cancelAppointments: true, reason: "Άδεια" });
    expect(second).toMatchObject({ appointmentsCancelled: 1, timeOff: { locationId: null, place: null } });
    expect(repo.rows.find((row) => row.startsAt.toISOString() === "2027-01-19T07:00:00.000Z")).toMatchObject({ status: "CANCELLED", cancelledBy: "DENTIST", cancelReason: "Άδεια" });
    expect(notifier.sent).toEqual([expect.objectContaining({ userId: PATIENT_ID, type: "APPOINTMENT_CANCELLED", data: expect.objectContaining({ cause: "TIME_OFF" }) })]);
    // The rented chair is closed too (all addresses) on that day, not on others.
    expect((await service.nextTimes([DENTIST_ID], { days: 6 }))[0]!.places[0]!.days.map((day) => day.date)).not.toContain("2027-01-19");

    const listed = await service.listTimeOff(dentist);
    expect(listed.items.map((item) => item.id)).toEqual([added.timeOff.id, second.timeOff.id]);
    expect(listed.places.map((place) => place.locationId)).toEqual([OWN, RENTED]);
    await expect(service.removeTimeOff(patient, added.timeOff.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await service.removeTimeOff(dentist, added.timeOff.id);
    expect((await service.availability(DENTIST_ID, { locationId: OWN, serviceId: SERVICE, from: "2027-01-12", days: 1 })).days[0]!.times).toHaveLength(7);
    await expect(service.addTimeOff(dentist, { startDate: "2027-01-01", endDate: "2027-01-02" })).rejects.toMatchObject({ code: "TIME_OFF_IN_PAST" });
    await expect(service.addTimeOff(dentist, { ...tuesday, locationId: "88888888-8888-4888-8888-888888888888" })).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" });
  });

  it("reminds the patient 24 and 2 hours before, once each, not for cancelled or late bookings", async () => {
    const first = await service.book(patient, booking); // Tue 12 Jan 09:00 local = 07:00 UTC, booked Mon 06:00 UTC (25 h ahead)
    const second = await service.book(other, { ...booking, time: "10:00" });
    repo.rows.find((row) => row.id === second.appointment.id)!.createdAt = new Date("2027-01-11T20:00:00Z"); // booked 10 h ahead
    notifier.sent = [];
    const at = (iso: string) => service.sendReminders({ now: new Date(iso) });

    expect(await at("2027-01-11T06:30:00Z")).toEqual([]); // 24.5 h before: not yet
    expect(await service.sendReminders({ now: new Date("2027-01-11T07:10:00Z"), dryRun: true })).toEqual([{ kind: "DAY", appointmentId: first.appointment.id, startsAt: new Date("2027-01-12T07:00:00Z") }]);
    expect(notifier.sent).toEqual([]);
    expect((await at("2027-01-11T07:10:00Z")).map((item) => item.kind)).toEqual(["DAY"]);
    expect(await at("2027-01-11T07:20:00Z")).toEqual([]); // once
    expect(notifier.sent).toEqual([
      expect.objectContaining({ userId: PATIENT_ID, type: "APPOINTMENT_REMINDER", data: expect.objectContaining({ when: "DAY", dentist: "Μαρία Παπαδοπούλου", startsAt: "2027-01-12T07:00:00.000Z" }) }),
    ]);

    // 2 hours before: both visits (the late booking only gets this one); a cancelled visit gets none.
    await service.cancel(other, second.appointment.id, "Δεν μπορώ");
    notifier.sent = [];
    expect((await at("2027-01-12T05:05:00Z")).map((item) => [item.kind, item.appointmentId])).toEqual([["HOURS", first.appointment.id]]);
    expect(notifier.sent.map((item) => item.data.when)).toEqual(["HOURS"]);
    expect(await at("2027-01-12T06:00:00Z")).toEqual([]);
  });

  it("lets staff see a person's visits and record, and cancel one with a reason told to both sides", async () => {
    const support = buildStaff(["SUPPORT_ADMIN"]);
    const first = await service.book(patient, booking);
    await service.book(patient, { ...booking, time: "10:00" });
    await service.cancel(patient, first.appointment.id, null);
    notifier.sent = [];

    await expect(service.listForStaff(buildStaff(["CATALOGUE_ADMIN"]), PATIENT_ID, "patient", "upcoming", { page: 1, limit: 20 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const page = await service.listForStaff(support, PATIENT_ID, "patient", "upcoming", { page: 1, limit: 20 });
    expect(page.history).toEqual({ upcoming: 1, completed: 0, noShows: 0, cancelled: 1, lateCancelled: 0, cancelledByOthers: 0 });

    const second = repo.rows.find((row) => row.status === "CONFIRMED")!;
    await expect(service.cancelByStaff(buildStaff(["VERIFICATION_ADMIN"]), second.id, "Λάθος κράτηση")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.cancelByStaff(support, second.id, "  ")).rejects.toMatchObject({ code: "APPOINTMENT_REASON_REQUIRED" });
    now = new Date("2027-01-12T07:50:00Z"); // 10 minutes before 10:00 local: staff are never "late"
    const view = await service.cancelByStaff(support, second.id, "Διπλή κράτηση");
    expect(view.appointment.toSnapshot()).toMatchObject({ status: "CANCELLED", cancelledBy: "STAFF", cancelledById: support.id, lateCancellation: false, cancelReason: "Διπλή κράτηση" });
    expect(notifier.sent.map((item) => [item.userId, item.type, item.data.by])).toEqual([
      [PATIENT_ID, "APPOINTMENT_CANCELLED", "STAFF"],
      [DENTIST_ID, "APPOINTMENT_CANCELLED", "STAFF"],
    ]);
    expect((await service.listForStaff(support, PATIENT_ID, "patient", "past", { page: 1, limit: 20 })).history).toMatchObject({ cancelled: 1, cancelledByOthers: 1, upcoming: 0 });
  });

  it("cancels a suspended person's upcoming visits and tells only the other side", async () => {
    const mine = await service.book(patient, booking);
    await service.book(other, { ...booking, time: "10:00" });
    notifier.sent = [];
    // The patient's account is suspended: their visit goes, the other patient's stays.
    expect(await service.cancelForDeactivatedAccount({ id: PATIENT_ID, accountType: "PATIENT", status: "SUSPENDED" }, { actorId: "staff-1" }, {} as never)).toEqual({ appointmentsCancelled: 1 });
    expect(repo.rows.find((row) => row.id === mine.appointment.id)).toMatchObject({ status: "CANCELLED", cancelledBy: "STAFF", cancelReason: null });
    expect(notifier.sent).toEqual([expect.objectContaining({ userId: DENTIST_ID, type: "APPOINTMENT_CANCELLED", data: expect.objectContaining({ cause: "ACCOUNT_INACTIVE", reason: null }) })]);
    // Then the dentist's: the other patient is told.
    notifier.sent = [];
    expect(await service.cancelForDeactivatedAccount({ id: DENTIST_ID, accountType: "DENTIST", status: "SUSPENDED" }, { actorId: "staff-1" }, {} as never)).toEqual({ appointmentsCancelled: 1 });
    expect(notifier.sent.map((item) => item.userId)).toEqual([OTHER_PATIENT]);
  });

  it("asks a new patient's mobile at booking, saves it, and shows it only to the visit's dentist for a while", async () => {
    repo.phones.delete(PATIENT_ID);
    await expect(service.book(patient, booking)).rejects.toMatchObject({ code: "PHONE_REQUIRED" });
    await expect(service.book(patient, { ...booking, phone: "210 123 4567" })).rejects.toMatchObject({ code: "PHONE_INVALID" });
    const view = await service.book(patient, { ...booking, phone: "691 234 5678" });
    expect(await service.myPhone(patient)).toBe("+306912345678");
    expect(toAppointmentResponse(view, DENTIST_ID, now).patient.phone).toBe("+306912345678");
    expect(toAppointmentResponse(view, PATIENT_ID, now).patient.phone).toBeNull();
    // Next booking: no phone needed; the patient can change it.
    await service.book(patient, { ...booking, time: "10:00" });
    expect(await service.setMyPhone(patient, "0044 7700 900123")).toBe("+447700900123");
    await expect(service.setMyPhone(dentist, "6912345678")).rejects.toMatchObject({ code: "APPOINTMENT_PATIENTS_ONLY" });
    // 7 days after the start the dentist no longer sees it; never on a cancelled visit.
    const fresh = (await repo.findView(view.appointment.id))!;
    expect(toAppointmentResponse(fresh, DENTIST_ID, new Date("2027-01-19T07:00:00Z")).patient.phone).toBe("+447700900123");
    expect(toAppointmentResponse(fresh, DENTIST_ID, new Date("2027-01-19T07:01:00Z")).patient.phone).toBeNull();
    await service.cancel(patient, view.appointment.id, null);
    expect(toAppointmentResponse((await repo.findView(view.appointment.id))!, DENTIST_ID, now).patient.phone).toBeNull();
  });

  it("lets the patient move a visit to another free time, overlapping its own old time, at most twice; the dentist is told", async () => {
    const view = await service.book(patient, booking); // Tue 12 Jan 09:00–09:30 local
    const id = view.appointment.id;
    notifier.sent = [];
    // The free times leave out the visit's own start but count its time as free (09:15 overlaps the old 09:00–09:30).
    const times = await service.rescheduleTimes(patient, id, { from: "2027-01-12", days: 1 });
    expect(times.days[0]!.times).toEqual(["09:15", "09:30", "09:45", "10:00", "10:15", "10:30"]);
    await expect(service.rescheduleTimes(other, id, { days: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.reschedule(patient, id, { date: "2027-01-12", time: "09:00" })).rejects.toMatchObject({ code: "APPOINTMENT_RESCHEDULE", details: { reason: "SAME_TIME" } });
    await expect(service.reschedule(patient, id, { date: "2027-01-12", time: "11:00" })).rejects.toMatchObject({ code: "SLOT_NOT_AVAILABLE" });

    const moved = await service.reschedule(patient, id, { date: "2027-01-12", time: "09:15" });
    expect(moved.appointment.toSnapshot()).toMatchObject({ startsAt: new Date("2027-01-12T07:15:00Z"), endsAt: new Date("2027-01-12T07:45:00Z"), rescheduleCount: 1 });
    expect(notifier.sent).toEqual([
      expect.objectContaining({ userId: DENTIST_ID, type: "APPOINTMENT_RESCHEDULED", data: expect.objectContaining({ previousStartsAt: "2027-01-12T07:00:00.000Z", startsAt: "2027-01-12T07:15:00.000Z" }) }),
    ]);
    expect(toAppointmentResponse(moved, PATIENT_ID, now).reschedule).toEqual({ canReschedule: true, count: 1, max: 2, at: NOW.toISOString() });
    expect(toAppointmentResponse(moved, DENTIST_ID, now).reschedule.canReschedule).toBe(false);
    // Another patient's visit blocks that time; a second move is the last.
    await service.book(other, { ...booking, time: "10:00" });
    await expect(service.reschedule(patient, id, { date: "2027-01-12", time: "10:00" })).rejects.toMatchObject({ code: "SLOT_NOT_AVAILABLE" });
    await service.reschedule(patient, id, { date: "2027-01-12", time: "10:30" });
    await expect(service.rescheduleTimes(patient, id, { days: 1 })).rejects.toMatchObject({ code: "APPOINTMENT_RESCHEDULE", details: { reason: "LIMIT" } });
  });

  it("sends each dentist one morning summary from 07:00 Greek time on days with visits", async () => {
    await service.book(patient, booking); // Tue 12 Jan 09:00 local
    await service.book(other, { ...booking, time: "10:30" });
    notifier.sent = [];
    expect(await service.sendDaySummaries({ now: new Date("2027-01-12T04:59:00Z") })).toEqual([]); // 06:59 local
    expect(await service.sendDaySummaries({ now: new Date("2027-01-12T05:00:00Z") })).toEqual([{ dentistId: DENTIST_ID, count: 2 }]);
    expect(await service.sendDaySummaries({ now: new Date("2027-01-12T09:00:00Z") })).toEqual([]);
    expect(notifier.sent).toEqual([
      expect.objectContaining({ userId: DENTIST_ID, type: "DENTIST_DAY_SUMMARY", data: { date: "2027-01-12", count: 2, first: "09:00", times: "09:00, 10:30" } }),
    ]);
    expect(await service.sendDaySummaries({ now: new Date("2027-01-13T06:00:00Z") })).toEqual([]); // nothing on Wednesday
  });

  it("invites the patient to review from 10:00 the day after a completed visit, once", async () => {
    const view = await service.book(patient, booking);
    now = new Date("2027-01-12T08:00:00Z");
    await service.complete(dentist, view.appointment.id);
    notifier.sent = [];
    expect(await service.sendReviewInvites({ now: new Date("2027-01-12T20:00:00Z") })).toEqual([]); // same day
    expect(await service.sendReviewInvites({ now: new Date("2027-01-13T07:59:00Z") })).toEqual([]); // 09:59 next day
    expect(await service.sendReviewInvites({ now: new Date("2027-01-13T08:00:00Z") })).toEqual([view.appointment.id]);
    expect(await service.sendReviewInvites({ now: new Date("2027-01-13T09:00:00Z") })).toEqual([]);
    expect(notifier.sent).toEqual([expect.objectContaining({ userId: PATIENT_ID, type: "REVIEW_INVITE", link: "/dashboard/client/reviews" })]);
  });

  it("cancels the renter's visits with a cancelled rental, tells the patients, and reports address use", async () => {
    await service.book(patient, { dentistId: DENTIST_ID, locationId: RENTED, serviceId: MINE, date: "2027-01-13", time: "09:00" });
    expect(await service.countForRentals(["rental-1", "other"])).toEqual(new Map([["rental-1", 1]]));
    expect(await service.locationBlockers(RENTED, {} as never, "DEACTIVATE")).toEqual(["APPOINTMENTS"]);
    notifier.sent = [];
    const count = await service.cancelForRental({ id: "rental-1", renterId: DENTIST_ID }, { actorId: "host", side: "HOST", reason: "Βλάβη" }, {} as never);
    expect(count).toBe(1);
    expect(repo.rows[0]).toMatchObject({ status: "CANCELLED", cancelledBy: "SYSTEM", cancelledById: null });
    expect(notifier.sent.map((item) => [item.userId, item.type, item.data.cause])).toEqual([
      [PATIENT_ID, "APPOINTMENT_CANCELLED", "RENTAL_CANCELLED"],
      [DENTIST_ID, "APPOINTMENT_CANCELLED", "RENTAL_CANCELLED"],
    ]);
    expect(await service.locationBlockers(RENTED, {} as never, "DEACTIVATE")).toEqual([]);
    expect(await service.locationBlockers(RENTED, {} as never, "DELETE")).toEqual(["APPOINTMENT_HISTORY"]);
  });
});
