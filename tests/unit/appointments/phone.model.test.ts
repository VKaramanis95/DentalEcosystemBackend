import { describe, expect, it } from "vitest";
import { dentistSeesPhone, normalizePhone } from "@/modules/appointments/models/phone.model";

describe("patient phone", () => {
  it("accepts Greek mobiles in the usual ways and other countries with their code", () => {
    expect(normalizePhone("6912345678")).toBe("+306912345678");
    expect(normalizePhone("691 234 5678")).toBe("+306912345678");
    expect(normalizePhone("+30 691-234-5678")).toBe("+306912345678");
    expect(normalizePhone("0030 6912345678")).toBe("+306912345678");
    expect(normalizePhone("+44 7700 900123")).toBe("+447700900123");
  });

  it("refuses landlines in Greece, short or odd numbers", () => {
    for (const bad of ["2101234567", "+302101234567", "69123", "abc", "", "+0123456789", "691234567890"]) expect(normalizePhone(bad)).toBeNull();
  });

  it("lets the dentist see it until 7 days after the start, never on a cancelled visit", () => {
    const start = new Date("2027-01-12T07:00:00Z");
    expect(dentistSeesPhone("CONFIRMED", start, new Date("2027-01-01T00:00:00Z"))).toBe(true);
    expect(dentistSeesPhone("COMPLETED", start, new Date("2027-01-19T07:00:00Z"))).toBe(true);
    expect(dentistSeesPhone("NO_SHOW", start, new Date("2027-01-19T07:00:01Z"))).toBe(false);
    expect(dentistSeesPhone("CANCELLED", start, new Date("2027-01-10T00:00:00Z"))).toBe(false);
  });
});
