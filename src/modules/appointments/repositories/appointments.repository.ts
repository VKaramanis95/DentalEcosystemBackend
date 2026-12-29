import { prisma } from "@/platform/database/db";
import { latinName } from "@/platform/text/latin";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import { Appointment, type AppointmentProps, type AppointmentStatus, type NewAppointment } from "../models/appointment.model";
import type { BusyTime } from "../models/availability.model";
import type { TimeOffProps } from "../models/time-off.model";

/** A visit with what each side sees of the other and of the place. */
export interface AppointmentView {
  appointment: Appointment;
  /** `displayNameLatin` / `nameLatin` / `clinicNameLatin`: as the English website shows them (29 Dec 2026). */
  dentist: { id: string; displayName: string; displayNameLatin: string; specialty: string | null };
  /** `phone`: the patient's mobile (who may see it is decided by the response). */
  patient: { id: string; name: string; nameLatin: string; phone: string | null };
  place: { locationId: string; kind: "OWN" | "RENTED"; clinicName: string; clinicNameLatin: string; addressLine1: string; addressLine2: string | null; postalCode: string; municipality: string };
  /** The patient's review of this visit, if any. */
  review: { id: string; rating: number; commentState: string } | null;
}

export type AppointmentScope = "upcoming" | "past";

export type AppointmentSide = "patient" | "dentist";

/** Counts for staff (a person's record as patient or as dentist). */
export interface AppointmentHistory {
  upcoming: number;
  completed: number;
  noShows: number;
  /** Cancelled by this person (late: within the last 30 minutes). */
  cancelled: number;
  lateCancelled: number;
  /** Cancelled by the other side, staff or the system. */
  cancelledByOthers: number;
}

export type ReminderKind = "DAY" | "HOURS";

/** What a reminder says (and to whom). */
export interface ReminderCandidate {
  id: string;
  patientId: string;
  startsAt: Date;
  createdAt: Date;
  service: string;
  dentist: string;
  clinic: string;
  address: string;
}

const REMINDER_FIELD = { DAY: "reminderDaySentAt", HOURS: "reminderHoursSentAt" } as const;

export interface AppointmentListQuery {
  patientId?: string;
  dentistId?: string;
  scope: AppointmentScope;
  now: Date;
  skip: number;
  take: number;
}

export interface AppointmentsRepository {
  /** Locks the dentist and the patient (users rows, in a stable order) for the rest of the transaction. */
  lockUsers(userIds: string[], tx: TransactionClient): Promise<void>;
  create(props: NewAppointment, tx: TransactionClient): Promise<Appointment>;
  findById(id: string, db?: DbClient): Promise<Appointment | null>;
  save(appointment: Appointment, db?: DbClient): Promise<void>;
  findView(id: string, db?: DbClient): Promise<AppointmentView | null>;
  list(query: AppointmentListQuery, db?: DbClient): Promise<{ items: AppointmentView[]; total: number }>;
  /** The dentist's confirmed visits overlapping [from, until), at any address. */
  /** Confirmed visits of the dentist in the range (`exceptId`: leave one out, the visit being moved). */
  busy(dentistId: string, from: Date, until: Date, db?: DbClient, exceptId?: string): Promise<BusyTime[]>;
  /** Whether the patient has a confirmed visit overlapping [from, until). */
  patientBusy(patientId: string, from: Date, until: Date, db?: DbClient, exceptId?: string): Promise<boolean>;
  /** Saves a moved visit: its new time (and rental), the move count, and its reminders to be sent again. */
  saveMove(appointment: Appointment, db?: DbClient): Promise<void>;
  countUpcomingForPatient(patientId: string, now: Date, db?: DbClient): Promise<number>;
  /** Confirmed visits still to come at the address. */
  countUpcomingAt(locationId: string, now: Date, db?: DbClient): Promise<number>;
  /** Any visit ever at the address (history keeps the row). */
  countAllAt(locationId: string, db?: DbClient): Promise<number>;
  /** Confirmed visits still to come that use this rental. */
  upcomingForRental(rentalId: string, now: Date, db?: DbClient): Promise<Appointment[]>;
  /** Confirmed visits starting in [from, until), with the dentist, for the morning summaries. */
  confirmedBetween(from: Date, until: Date, db?: DbClient): Promise<{ id: string; dentistId: string; startsAt: Date; timezone: string }[]>;
  /** Records today's summary for the dentist; false if it was already sent. */
  claimDaySummary(dentistId: string, date: string, db?: DbClient): Promise<boolean>;
  /** Completed visits ended in (from, until] with no review and no invitation yet. */
  reviewInviteCandidates(from: Date, until: Date, db?: DbClient): Promise<ReminderCandidate[]>;
  /** Marks the invitation sent if it was not; false when someone else did it first. */
  claimReviewInvite(id: string, now: Date, db?: DbClient): Promise<boolean>;
  /** The patient's mobile phone for appointments, if given. */
  findPhone(userId: string, db?: DbClient): Promise<string | null>;
  savePhone(userId: string, phone: string, db?: DbClient): Promise<void>;
  /** Confirmed visits not started yet where the user is the patient or the dentist. */
  upcomingForUser(userId: string, now: Date, db?: DbClient): Promise<Appointment[]>;
  /** For staff: how a person's visits went, as patient or as dentist. */
  history(userId: string, side: AppointmentSide, now: Date, db?: DbClient): Promise<AppointmentHistory>;
  countUpcomingByRental(rentalIds: string[], now: Date, db?: DbClient): Promise<Map<string, number>>;
  /** Confirmed visits starting in (from, until] whose reminder of this kind is not sent yet. */
  reminderCandidates(kind: ReminderKind, from: Date, until: Date, db?: DbClient): Promise<ReminderCandidate[]>;
  /** Marks the reminder sent if it was not and the visit is still confirmed; false when someone else did it first. */
  markReminderSent(id: string, kind: ReminderKind, now: Date, db?: DbClient): Promise<boolean>;
  /** Confirmed visits of the dentist not yet started that overlap [from, until), at the address or (null) anywhere. */
  confirmedOverlapping(dentistId: string, locationId: string | null, from: Date, until: Date, now: Date, db?: DbClient): Promise<AppointmentView[]>;

  // Time off
  addTimeOff(props: Omit<TimeOffProps, "id" | "createdAt">, db?: DbClient): Promise<TimeOffProps>;
  /** Time off not yet over, soonest first. */
  listTimeOff(dentistId: string, now: Date, db?: DbClient): Promise<TimeOffProps[]>;
  findTimeOff(id: string, db?: DbClient): Promise<TimeOffProps | null>;
  removeTimeOff(id: string, db?: DbClient): Promise<void>;
  /** The dentist's time off overlapping [from, until) that applies at the address (its own and all-address time off). */
  timeOffAt(dentistId: string, locationId: string, from: Date, until: Date, db?: DbClient): Promise<BusyTime[]>;
}

type Row = AppointmentProps;

const VIEW_SELECT = {
  id: true, patientId: true, dentistId: true, locationId: true, rentalId: true, serviceCode: true, serviceName: true, serviceNameEn: true,
  durationMinutes: true, priceFromMinor: true, currency: true, startsAt: true, endsAt: true, timezone: true, status: true,
  patientNote: true, cancelledBy: true, cancelledById: true, cancelledAt: true, cancelReason: true, lateCancellation: true,
  closedAt: true, createdAt: true, rescheduleCount: true, rescheduledAt: true,
  dentist: { select: { id: true, name: true, dentistProfile: { select: { displayName: true, displayNameLatin: true, specialty: true } } } },
  patient: { select: { id: true, name: true, nameLatin: true, firstName: true, lastName: true, patientContact: { select: { phone: true } } } },
  location: { select: { id: true, addressLine1: true, addressLine2: true, postalCode: true, municipality: true, organization: { select: { publicName: true, publicNameLatin: true } } } },
  review: { select: { id: true, rating: true, commentState: true } },
} as const;

type ViewRow = Row & {
  dentist: { id: string; name: string; dentistProfile: { displayName: string; displayNameLatin: string | null; specialty: string } | null };
  patient: { id: string; name: string; nameLatin: string | null; firstName: string | null; lastName: string | null; patientContact: { phone: string } | null };
  location: { id: string; addressLine1: string; addressLine2: string | null; postalCode: string; municipality: string; organization: { publicName: string; publicNameLatin: string | null } };
  review: { id: string; rating: number; commentState: string } | null;
};

const PROPS_SELECT = Object.fromEntries(Object.entries(VIEW_SELECT).filter(([key]) => !["dentist", "patient", "location", "review"].includes(key))) as Record<keyof Row, true>;

const toAppointment = (row: Row): Appointment => Appointment.fromProps({ ...row, status: row.status as AppointmentStatus });

const toView = (row: ViewRow): AppointmentView => {
  const dentistName = row.dentist.dentistProfile?.displayName ?? row.dentist.name;
  const patientName = [row.patient.firstName, row.patient.lastName].filter(Boolean).join(" ") || row.patient.name;
  return {
  appointment: toAppointment(row),
  dentist: { id: row.dentist.id, displayName: dentistName, displayNameLatin: latinName(dentistName, row.dentist.dentistProfile?.displayNameLatin), specialty: row.dentist.dentistProfile?.specialty ?? null },
  patient: { id: row.patient.id, name: patientName, nameLatin: latinName(patientName, row.patient.nameLatin), phone: row.patient.patientContact?.phone ?? null },
  place: {
    locationId: row.location.id,
    kind: row.rentalId ? "RENTED" : "OWN",
    clinicName: row.location.organization.publicName,
    clinicNameLatin: latinName(row.location.organization.publicName, row.location.organization.publicNameLatin),
    addressLine1: row.location.addressLine1,
    addressLine2: row.location.addressLine2,
    postalCode: row.location.postalCode,
    municipality: row.location.municipality,
  },
  review: row.review,
  };
};

const scopeWhere = (scope: AppointmentScope, now: Date) =>
  scope === "upcoming" ? { status: "CONFIRMED" as const, endsAt: { gt: now } } : { OR: [{ status: { not: "CONFIRMED" as const } }, { endsAt: { lte: now } }] };

export class PrismaAppointmentsRepository implements AppointmentsRepository {
  async lockUsers(userIds: string[], tx: TransactionClient): Promise<void> {
    const ids = [...new Set(userIds)].sort();
    for (const id of ids) await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${id} FOR UPDATE`;
  }

  async create(props: NewAppointment, tx: TransactionClient): Promise<Appointment> {
    const row = await tx.appointment.create({ data: props, select: PROPS_SELECT });
    return toAppointment(row as Row);
  }

  async findById(id: string, db: DbClient = prisma): Promise<Appointment | null> {
    const row = await db.appointment.findUnique({ where: { id }, select: PROPS_SELECT });
    return row ? toAppointment(row as Row) : null;
  }

  async save(appointment: Appointment, db: DbClient = prisma): Promise<void> {
    const p = appointment.toSnapshot();
    await db.appointment.update({
      where: { id: p.id },
      data: { status: p.status, cancelledBy: p.cancelledBy, cancelledById: p.cancelledById, cancelledAt: p.cancelledAt, cancelReason: p.cancelReason, lateCancellation: p.lateCancellation, closedAt: p.closedAt },
    });
  }

  async findView(id: string, db: DbClient = prisma): Promise<AppointmentView | null> {
    const row = await db.appointment.findUnique({ where: { id }, select: VIEW_SELECT });
    return row ? toView(row as unknown as ViewRow) : null;
  }

  async list(query: AppointmentListQuery, db: DbClient = prisma): Promise<{ items: AppointmentView[]; total: number }> {
    const where = {
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.dentistId ? { dentistId: query.dentistId } : {}),
      ...scopeWhere(query.scope, query.now),
    };
    const [rows, total] = await Promise.all([
      db.appointment.findMany({ where, select: VIEW_SELECT, orderBy: { startsAt: query.scope === "upcoming" ? "asc" : "desc" }, skip: query.skip, take: query.take }),
      db.appointment.count({ where }),
    ]);
    return { items: (rows as unknown as ViewRow[]).map(toView), total };
  }

  async busy(dentistId: string, from: Date, until: Date, db: DbClient = prisma, exceptId?: string): Promise<BusyTime[]> {
    const rows = await db.appointment.findMany({
      where: { dentistId, status: "CONFIRMED", startsAt: { lt: until }, endsAt: { gt: from }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { startsAt: true, endsAt: true },
    });
    return rows.map((row) => ({ startsAt: row.startsAt.getTime(), endsAt: row.endsAt.getTime() }));
  }

  async patientBusy(patientId: string, from: Date, until: Date, db: DbClient = prisma, exceptId?: string): Promise<boolean> {
    return (await db.appointment.count({ where: { patientId, status: "CONFIRMED", startsAt: { lt: until }, endsAt: { gt: from }, ...(exceptId ? { id: { not: exceptId } } : {}) } })) > 0;
  }

  async saveMove(appointment: Appointment, db: DbClient = prisma): Promise<void> {
    const p = appointment.toSnapshot();
    await db.appointment.update({
      where: { id: p.id },
      data: { startsAt: p.startsAt, endsAt: p.endsAt, rentalId: p.rentalId, rescheduleCount: p.rescheduleCount, rescheduledAt: p.rescheduledAt, reminderDaySentAt: null, reminderHoursSentAt: null },
    });
  }

  async countUpcomingForPatient(patientId: string, now: Date, db: DbClient = prisma): Promise<number> {
    return db.appointment.count({ where: { patientId, status: "CONFIRMED", endsAt: { gt: now } } });
  }

  async countUpcomingAt(locationId: string, now: Date, db: DbClient = prisma): Promise<number> {
    return db.appointment.count({ where: { locationId, status: "CONFIRMED", endsAt: { gt: now } } });
  }

  async countAllAt(locationId: string, db: DbClient = prisma): Promise<number> {
    return db.appointment.count({ where: { locationId } });
  }

  async confirmedBetween(from: Date, until: Date, db: DbClient = prisma) {
    return db.appointment.findMany({
      where: { status: "CONFIRMED", startsAt: { gte: from, lt: until } },
      select: { id: true, dentistId: true, startsAt: true, timezone: true },
      orderBy: [{ dentistId: "asc" }, { startsAt: "asc" }],
    });
  }

  async claimDaySummary(dentistId: string, date: string, db: DbClient = prisma): Promise<boolean> {
    const { count } = await db.dentistDaySummary.createMany({ data: [{ dentistId, date }], skipDuplicates: true });
    return count === 1;
  }

  async reviewInviteCandidates(from: Date, until: Date, db: DbClient = prisma): Promise<ReminderCandidate[]> {
    const rows = await db.appointment.findMany({
      where: { status: "COMPLETED", endsAt: { gt: from, lte: until }, reviewInviteSentAt: null, review: { is: null } },
      select: {
        id: true, patientId: true, startsAt: true, createdAt: true, serviceCode: true, serviceName: true,
        dentist: { select: { name: true, dentistProfile: { select: { displayName: true } } } },
        location: { select: { addressLine1: true, municipality: true, organization: { select: { publicName: true } } } },
      },
      orderBy: { endsAt: "asc" },
      take: 500,
    });
    return rows.map((row) => ({
      id: row.id,
      patientId: row.patientId,
      startsAt: row.startsAt,
      createdAt: row.createdAt,
      service: row.serviceCode ?? row.serviceName ?? "",
      dentist: row.dentist.dentistProfile?.displayName ?? row.dentist.name,
      clinic: row.location.organization.publicName,
      address: `${row.location.addressLine1}, ${row.location.municipality}`,
    }));
  }

  async claimReviewInvite(id: string, now: Date, db: DbClient = prisma): Promise<boolean> {
    const { count } = await db.appointment.updateMany({ where: { id, status: "COMPLETED", reviewInviteSentAt: null }, data: { reviewInviteSentAt: now } });
    return count === 1;
  }

  async findPhone(userId: string, db: DbClient = prisma): Promise<string | null> {
    return (await db.patientContact.findUnique({ where: { userId }, select: { phone: true } }))?.phone ?? null;
  }

  async savePhone(userId: string, phone: string, db: DbClient = prisma): Promise<void> {
    await db.patientContact.upsert({ where: { userId }, create: { userId, phone }, update: { phone } });
  }

  async upcomingForUser(userId: string, now: Date, db: DbClient = prisma): Promise<Appointment[]> {
    const rows = await db.appointment.findMany({
      where: { status: "CONFIRMED", startsAt: { gt: now }, OR: [{ patientId: userId }, { dentistId: userId }] },
      select: PROPS_SELECT,
      orderBy: { startsAt: "asc" },
    });
    return (rows as Row[]).map(toAppointment);
  }

  async history(userId: string, side: AppointmentSide, now: Date, db: DbClient = prisma): Promise<AppointmentHistory> {
    const mine = side === "patient" ? { patientId: userId } : { dentistId: userId };
    const self = side === "patient" ? ("PATIENT" as const) : ("DENTIST" as const);
    // Sequential: queries in one transaction client must not run in parallel.
    const upcoming = await db.appointment.count({ where: { ...mine, status: "CONFIRMED", endsAt: { gt: now } } });
    const completed = await db.appointment.count({ where: { ...mine, status: "COMPLETED" } });
    const noShows = await db.appointment.count({ where: { ...mine, status: "NO_SHOW" } });
    const cancelled = await db.appointment.count({ where: { ...mine, status: "CANCELLED", cancelledBy: self } });
    const lateCancelled = await db.appointment.count({ where: { ...mine, status: "CANCELLED", cancelledBy: self, lateCancellation: true } });
    const allCancelled = await db.appointment.count({ where: { ...mine, status: "CANCELLED" } });
    return { upcoming, completed, noShows, cancelled, lateCancelled, cancelledByOthers: allCancelled - cancelled };
  }

  async upcomingForRental(rentalId: string, now: Date, db: DbClient = prisma): Promise<Appointment[]> {
    const rows = await db.appointment.findMany({ where: { rentalId, status: "CONFIRMED", startsAt: { gt: now } }, select: PROPS_SELECT, orderBy: { startsAt: "asc" } });
    return (rows as Row[]).map(toAppointment);
  }

  async confirmedOverlapping(dentistId: string, locationId: string | null, from: Date, until: Date, now: Date, db: DbClient = prisma): Promise<AppointmentView[]> {
    const rows = await db.appointment.findMany({
      where: { dentistId, status: "CONFIRMED", startsAt: { lt: until, gt: now }, endsAt: { gt: from }, ...(locationId ? { locationId } : {}) },
      select: VIEW_SELECT,
      orderBy: { startsAt: "asc" },
    });
    return (rows as unknown as ViewRow[]).map(toView);
  }

  async addTimeOff(props: Omit<TimeOffProps, "id" | "createdAt">, db: DbClient = prisma): Promise<TimeOffProps> {
    return db.dentistTimeOff.create({ data: props });
  }

  async listTimeOff(dentistId: string, now: Date, db: DbClient = prisma): Promise<TimeOffProps[]> {
    return db.dentistTimeOff.findMany({ where: { dentistId, endsAt: { gt: now } }, orderBy: { startsAt: "asc" } });
  }

  async findTimeOff(id: string, db: DbClient = prisma): Promise<TimeOffProps | null> {
    return db.dentistTimeOff.findUnique({ where: { id } });
  }

  async removeTimeOff(id: string, db: DbClient = prisma): Promise<void> {
    await db.dentistTimeOff.delete({ where: { id } });
  }

  async timeOffAt(dentistId: string, locationId: string, from: Date, until: Date, db: DbClient = prisma): Promise<BusyTime[]> {
    const rows = await db.dentistTimeOff.findMany({
      where: { dentistId, startsAt: { lt: until }, endsAt: { gt: from }, OR: [{ locationId }, { locationId: null }] },
      select: { startsAt: true, endsAt: true },
    });
    return rows.map((row) => ({ startsAt: row.startsAt.getTime(), endsAt: row.endsAt.getTime() }));
  }

  async reminderCandidates(kind: ReminderKind, from: Date, until: Date, db: DbClient = prisma): Promise<ReminderCandidate[]> {
    const rows = await db.appointment.findMany({
      where: { status: "CONFIRMED", startsAt: { gt: from, lte: until }, [REMINDER_FIELD[kind]]: null },
      select: {
        id: true, patientId: true, startsAt: true, createdAt: true, serviceCode: true, serviceName: true,
        dentist: { select: { name: true, dentistProfile: { select: { displayName: true } } } },
        location: { select: { addressLine1: true, municipality: true, organization: { select: { publicName: true } } } },
      },
      orderBy: { startsAt: "asc" },
      take: 500,
    });
    return rows.map((row) => ({
      id: row.id,
      patientId: row.patientId,
      startsAt: row.startsAt,
      createdAt: row.createdAt,
      service: row.serviceCode ?? row.serviceName ?? "",
      dentist: row.dentist.dentistProfile?.displayName ?? row.dentist.name,
      clinic: row.location.organization.publicName,
      address: `${row.location.addressLine1}, ${row.location.municipality}`,
    }));
  }

  async markReminderSent(id: string, kind: ReminderKind, now: Date, db: DbClient = prisma): Promise<boolean> {
    const { count } = await db.appointment.updateMany({ where: { id, status: "CONFIRMED", [REMINDER_FIELD[kind]]: null }, data: { [REMINDER_FIELD[kind]]: now } });
    return count === 1;
  }

  async countUpcomingByRental(rentalIds: string[], now: Date, db: DbClient = prisma): Promise<Map<string, number>> {
    if (!rentalIds.length) return new Map();
    const rows = await db.appointment.groupBy({ by: ["rentalId"], where: { rentalId: { in: rentalIds }, status: "CONFIRMED", startsAt: { gt: now } }, _count: { _all: true } });
    return new Map(rows.filter((row) => row.rentalId).map((row) => [row.rentalId!, row._count._all]));
  }
}
