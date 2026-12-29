import { isValidPhone } from "@/platform/validation/phone";
import { describe, expect, it } from "vitest";
import { DentistProfile, normalizeDentistProfile, suggestedDisplayName } from "@/modules/profiles/models/dentist-profile.model";

describe("DentistProfile model", () => {
  it("cleans the text fields and keeps paragraph breaks in the biography", () => {
    expect(
      normalizeDentistProfile({
        displayName: "  Dr.   Maria  Papadopoulou ",
        city: " Athens ",
        specialty: "ORTHODONTICS",
        phone: " +30 210 1234567 ",
        languages: ["EN", "el", "en", "xx"],
        biography: "  First   line \r\n\n\n\nSecond paragraph  ",
      }),
    ).toEqual({
      displayName: "Dr. Maria Papadopoulou",
      city: "Athens",
      specialty: "ORTHODONTICS",
      phone: "+30 210 1234567",
      languages: ["en", "el"],
      biography: "First line\n\nSecond paragraph",
      displayNameLatin: null,
      biographyEn: "",
    });
  });

  it("stores no phone, no languages and an empty biography when left out", () => {
    expect(normalizeDentistProfile({ displayName: "Dr. A", city: "Patra", specialty: "GENERAL", phone: "  " })).toMatchObject({
      phone: null,
      languages: [],
      biography: "",
    });
  });

  it("accepts phones with 7 to 15 digits only", () => {
    expect(isValidPhone("+30 (210) 123-4567")).toBe(true);
    expect(isValidPhone("123456")).toBe(false);
    expect(isValidPhone("1234567890123456")).toBe(false);
    expect(isValidPhone("210 ABC 4567")).toBe(false);
  });

  it("suggests a display name from the account names", () => {
    expect(suggestedDisplayName("Maria", "Papadopoulou", "ignored")).toBe("Dr. Maria Papadopoulou");
    expect(suggestedDisplayName(null, null, " Old  Name ")).toBe("Dr. Old Name");
    expect(suggestedDisplayName(null, null, "")).toBe("");
  });

  it("is complete only with a biography", () => {
    const base = { userId: "u", displayName: "Dr. A", city: "Athens", specialty: "GENERAL" as const, phone: null, languages: [], createdAt: new Date(), updatedAt: new Date() };
    expect(DentistProfile.fromPersistence({ ...base, biography: "" }).isComplete()).toBe(false);
    expect(DentistProfile.fromPersistence({ ...base, biography: "Bio" }).isComplete()).toBe(true);
  });
});
