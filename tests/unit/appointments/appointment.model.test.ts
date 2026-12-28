import { describe, expect, it } from "vitest";
import { Appointment, type AppointmentProps } from "@/modules/appointments/models/appointment.model";

const START = new Date("2027-01-12T09:00:00.000Z");
const base = (): AppointmentProps => ({
  id: "a1", patientId: "p", dentistId: "d", locationId: "l", rentalId: null, serviceCode: "CHECKUP", serviceName: null,
  durationMinutes: 30, priceFromMinor: 3000, currency: "EUR", startsAt: START, endsAt: new Date(START.getTime() + 1_800_000),
  timezone: "Europe/Athens", status: "CONFIRMED", patientNote: "", cancelledBy: null, cancelledById: null, cancelledAt: null,
  cancelReason: null, lateCancellation: false, closedAt: null, createdAt: new Date("2027-01-01T00:00:00Z"),
});
const minutes = (n: number) => new Date(START.getTime() + n * 60_000);

describe("appointment", () => {
  it("cancels freely until 30 minutes before; later needs a reason and is late; not after the start", () => {
    const early = Appointment.fromProps(base());
    early.cancel("PATIENT", "p", minutes(-31), null);
    expect(early.toSnapshot()).toMatchObject({ status: "CANCELLED", cancelledBy: "PATIENT", lateCancellation: false });

    const late = Appointment.fromProps(base());
    expect(() => late.cancel("DENTIST", "d", minutes(-10), "  ")).toThrow(expect.objectContaining({ code: "APPOINTMENT_REASON_REQUIRED" }));
    late.cancel("DENTIST", "d", minutes(-10), "Ασθένεια");
    expect(late.toSnapshot()).toMatchObject({ lateCancellation: true, cancelReason: "Ασθένεια" });

    expect(() => Appointment.fromProps(base()).cancel("PATIENT", "p", minutes(0), "x")).toThrow(expect.objectContaining({ code: "APPOINTMENT_STATE", details: { reason: "STARTED" } }));
    expect(() => late.cancel("PATIENT", "p", minutes(-60), null)).toThrow(expect.objectContaining({ details: { reason: "CANCELLED" } }));
  });

  it("is completed from the start and a no-show from 30 minutes after it", () => {
    const visit = Appointment.fromProps(base());
    expect(() => visit.complete(minutes(-1))).toThrow(expect.objectContaining({ details: { reason: "NOT_STARTED" } }));
    expect(() => visit.markNoShow(minutes(29))).toThrow(expect.objectContaining({ details: { reason: "TOO_EARLY" } }));
    visit.markNoShow(minutes(30));
    expect(visit.toSnapshot()).toMatchObject({ status: "NO_SHOW", closedAt: minutes(30) });
    const done = Appointment.fromProps(base());
    done.complete(minutes(5));
    expect(done.status).toBe("COMPLETED");
  });
});
