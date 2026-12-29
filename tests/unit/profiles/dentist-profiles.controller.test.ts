import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/platform/errors/app.errors";
import { DentistProfile } from "@/modules/profiles/models/dentist-profile.model";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
const service = { getMine: vi.fn(), saveMine: vi.fn() };
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));
vi.mock("@/modules/profiles/container", () => ({ dentistProfilesService: service }));

const controller = await import("@/modules/profiles/controllers/dentist-profiles.controller");
const UPDATED = new Date("2026-12-19T10:00:00.000Z");
const profile = DentistProfile.fromPersistence({
  userId: "u1", displayName: "Dr. A", city: "Athens", specialty: "GENERAL", phone: null, languages: ["el"], biography: "", createdAt: UPDATED, updatedAt: UPDATED,
});

describe("dentist-profiles.controller", () => {
  const dentist = buildUser({ accountType: "DENTIST" });
  beforeEach(() => {
    requireAuth.mockReset().mockResolvedValue({ session: { userId: dentist.id }, user: dentist });
    service.getMine.mockReset();
    service.saveMine.mockReset();
  });

  it("returns my profile and allows limited access", async () => {
    service.getMine.mockResolvedValue({ profile, suggestedDisplayName: "Dr. A", professionallyVerified: false });
    const { res, result } = fakeResponse();
    await controller.getMyDentistProfile(fakeRequest(), res, testContext);
    expect(requireAuth).toHaveBeenCalledWith(expect.anything(), { allowLimitedAccess: true });
    expect(result.body).toEqual({
      data: {
        profile: { displayName: "Dr. A", city: "Athens", specialty: "GENERAL", phone: null, languages: ["el"], biography: "", displayNameLatin: null, displayNameLatinShown: "Dr. A", biographyEn: "", complete: false, updatedAt: UPDATED.toISOString() },
        suggestedDisplayName: "Dr. A",
        professionallyVerified: false,
      },
    });
  });

  it("validates before saving", async () => {
    await expect(controller.saveMyDentistProfile(fakeRequest({ body: { displayName: "Dr. A" } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    expect(service.saveMine).not.toHaveBeenCalled();
  });

  it("saves the validated profile", async () => {
    service.saveMine.mockResolvedValue(profile);
    const { res, result } = fakeResponse();
    await controller.saveMyDentistProfile(fakeRequest({ body: { displayName: " Dr. A ", city: "Athens", specialty: "GENERAL" } }), res, testContext);
    expect(service.saveMine).toHaveBeenCalledWith(dentist, { displayName: "Dr. A", city: "Athens", specialty: "GENERAL", languages: [], biography: "", biographyEn: "" }, expect.anything());
    expect(result.status).toBe(200);
  });
});
