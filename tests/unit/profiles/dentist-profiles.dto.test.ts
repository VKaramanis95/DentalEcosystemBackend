import { describe, expect, it } from "vitest";
import { DentistProfileRequest } from "@/modules/profiles/dtos/dentist-profiles.dto";

const valid = { displayName: "Dr. Maria", city: "Athens", specialty: "GENERAL" };

describe("dentist profile DTO", () => {
  it("fills in the optional fields", () => {
    expect(DentistProfileRequest.parse(valid)).toEqual({ ...valid, languages: [], biography: "", biographyEn: "" });
  });

  it("checks specialty, languages, phone and lengths", () => {
    expect(DentistProfileRequest.safeParse({ ...valid, specialty: "COSMETIC" }).success).toBe(false);
    expect(DentistProfileRequest.safeParse({ ...valid, languages: ["xx"] }).success).toBe(false);
    expect(DentistProfileRequest.safeParse({ ...valid, phone: "12" }).success).toBe(false);
    expect(DentistProfileRequest.safeParse({ ...valid, phone: "" }).success).toBe(true);
    expect(DentistProfileRequest.safeParse({ ...valid, phone: null }).success).toBe(true);
    expect(DentistProfileRequest.safeParse({ ...valid, biography: "x".repeat(601) }).success).toBe(false);
    expect(DentistProfileRequest.safeParse({ ...valid, city: " " }).success).toBe(false);
    expect(DentistProfileRequest.safeParse({ ...valid, displayNameLatin: "Δρ. Μαρία" }).success).toBe(false);
    expect(DentistProfileRequest.parse({ ...valid, displayNameLatin: "  Dr.  Maria ", biographyEn: "About me" })).toMatchObject({ displayNameLatin: "Dr. Maria", biographyEn: "About me" });
  });
});
