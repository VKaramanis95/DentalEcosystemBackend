import { AppointmentStateError, AppointmentReasonRequiredError, RescheduleNotAllowedError } from "../errors/appointments.errors";

/**
 * A patient's visit (27 Dec 2026, v2.5 rules): instant booking, no acceptance step. Either side cancels until the
 * start; less than 30 minutes before the start it is a late cancellation and needs a reason. After the start the
 * dentist marks it completed, or no-show once 30 minutes have passed.
 */
export const APPOINTMENT_STATUSES = ["CONFIRMED", "COMPLETED", "NO_SHOW", "CANCELLED"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export const APPOINTMENT_CANCELLERS = ["PATIENT", "DENTIST", "SYSTEM", "STAFF"] as const;
export type AppointmentCanceller = (typeof APPOINTMENT_CANCELLERS)[number];

export const LATE_CANCEL_MINUTES = 30;
export const NO_SHOW_AFTER_MINUTES = 30;
export const MAX_PATIENT_NOTE = 500;
export const MAX_CANCEL_REASON = 500;
/** A patient holds at most this many upcoming visits at once (all dentists). */
export const MAX_UPCOMING_PER_PATIENT = 5;
/** A patient moves one visit to another time at most this many times (29 Dec 2026). */
export const MAX_RESCHEDULES = 2;

const MINUTE = 60_000;

export interface AppointmentProps {
  id: string;
  patientId: string;
  dentistId: string;
  locationId: string;
  rentalId: string | null;
  serviceCode: string | null;
  serviceName: string | null;
  /** English name of a custom service at booking time, when the dentist gave one (29 Dec 2026). */
  serviceNameEn?: string | null;
  durationMinutes: number;
  priceFromMinor: number | null;
  currency: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  status: AppointmentStatus;
  patientNote: string;
  cancelledBy: AppointmentCanceller | null;
  cancelledById: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  lateCancellation: boolean;
  closedAt: Date | null;
  createdAt: Date;
  rescheduleCount: number;
  rescheduledAt: Date | null;
}

export type NewAppointment = Omit<
  AppointmentProps,
  "id" | "status" | "cancelledBy" | "cancelledById" | "cancelledAt" | "cancelReason" | "lateCancellation" | "closedAt" | "createdAt" | "rescheduleCount" | "rescheduledAt"
>;

/** The moment after which a cancellation is late. */
export const lateFrom = (startsAt: Date): Date => new Date(startsAt.getTime() - LATE_CANCEL_MINUTES * MINUTE);
/** The moment from which the dentist may mark a no-show. */
export const noShowFrom = (startsAt: Date): Date => new Date(startsAt.getTime() + NO_SHOW_AFTER_MINUTES * MINUTE);

export class Appointment {
  private constructor(private props: AppointmentProps) {}

  static fromProps(props: AppointmentProps): Appointment {
    return new Appointment({ ...props });
  }

  get id() { return this.props.id; }
  get patientId() { return this.props.patientId; }
  get dentistId() { return this.props.dentistId; }
  get status() { return this.props.status; }
  get startsAt() { return this.props.startsAt; }

  toSnapshot(): AppointmentProps {
    return { ...this.props };
  }

  canCancel(now: Date): boolean {
    return this.props.status === "CONFIRMED" && now.getTime() < this.props.startsAt.getTime();
  }

  isLate(now: Date): boolean {
    return now.getTime() >= lateFrom(this.props.startsAt).getTime();
  }

  /** Why the patient cannot move it now (null: they can): not confirmed, too close to the start, moved twice already. */
  rescheduleBlocker(now: Date): "STATUS" | "LATE" | "LIMIT" | null {
    if (this.props.status !== "CONFIRMED" || now.getTime() >= this.props.startsAt.getTime()) return "STATUS";
    if (this.isLate(now)) return "LATE";
    if (this.props.rescheduleCount >= MAX_RESCHEDULES) return "LIMIT";
    return null;
  }

  /** The patient moves the visit to another free time (checked by the service), same dentist, address and service. */
  reschedule(startsAt: Date, rentalId: string | null, now: Date): void {
    const blocker = this.rescheduleBlocker(now);
    if (blocker) throw new RescheduleNotAllowedError(blocker);
    if (startsAt.getTime() === this.props.startsAt.getTime()) throw new RescheduleNotAllowedError("SAME_TIME");
    Object.assign(this.props, {
      startsAt,
      endsAt: new Date(startsAt.getTime() + this.props.durationMinutes * MINUTE),
      rentalId,
      rescheduleCount: this.props.rescheduleCount + 1,
      rescheduledAt: now,
    });
  }

  canComplete(now: Date): boolean {
    return this.props.status === "CONFIRMED" && now.getTime() >= this.props.startsAt.getTime();
  }

  canMarkNoShow(now: Date): boolean {
    return this.props.status === "CONFIRMED" && now.getTime() >= noShowFrom(this.props.startsAt).getTime();
  }

  /**
   * Until the start; a late cancellation (under 30 minutes) needs a reason. The system never needs one; staff always
   * give one (checked by the service) and their cancellations never count as late against the patient or dentist.
   */
  cancel(by: AppointmentCanceller, actorId: string | null, now: Date, reason: string | null): void {
    if (!this.canCancel(now)) throw new AppointmentStateError(this.props.status === "CONFIRMED" ? "STARTED" : this.props.status);
    const text = reason?.trim() || null;
    const late = by !== "STAFF" && this.isLate(now);
    if (late && by !== "SYSTEM" && !text) throw new AppointmentReasonRequiredError();
    Object.assign(this.props, { status: "CANCELLED", cancelledBy: by, cancelledById: actorId, cancelledAt: now, cancelReason: text, lateCancellation: late });
  }

  complete(now: Date): void {
    if (!this.canComplete(now)) throw new AppointmentStateError(this.props.status === "CONFIRMED" ? "NOT_STARTED" : this.props.status);
    Object.assign(this.props, { status: "COMPLETED", closedAt: now });
  }

  markNoShow(now: Date): void {
    if (!this.canMarkNoShow(now)) throw new AppointmentStateError(this.props.status === "CONFIRMED" ? "TOO_EARLY" : this.props.status);
    Object.assign(this.props, { status: "NO_SHOW", closedAt: now });
  }
}
