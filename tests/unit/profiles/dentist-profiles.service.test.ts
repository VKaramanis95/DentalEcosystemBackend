import { beforeEach, describe, expect, it } from "vitest";
import { DentistProfilesService } from "@/modules/profiles/services/dentist-profiles.service";
import { FakeAudit, InMemoryDentistProfilesRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const input = { displayName: "Dr. Maria Papadopoulou", city: "Athens", specialty: "GENERAL" as const, phone: null, languages: ["el"], biography: "Bio" };

describe("DentistProfilesService", () => {
  let profiles: InMemoryDentistProfilesRepository;
  let audit: FakeAudit;
  let tx: ReturnType<typeof fakeTransactionRunner>;
  let service: DentistProfilesService;
  const dentist = buildUser({ accountType: "DENTIST", firstName: "Maria", lastName: "Papadopoulou", verificationStatus: "PENDING" });

  beforeEach(() => {
    profiles = new InMemoryDentistProfilesRepository();
    audit = new FakeAudit();
    tx = fakeTransactionRunner();
    service = new DentistProfilesService({ profiles, audit, runInTransaction: tx.run });
  });

  it("is only for dentist accounts", async () => {
    for (const user of [buildUser({ accountType: "PATIENT" }), buildUser({ accountType: "DENTAL_TECHNICIAN" }), buildStaff(["ADMIN"])]) {
      await expect(service.getMine(user)).rejects.toMatchObject({ code: "PROFILE_NOT_AVAILABLE" });
      await expect(service.saveMine(user, input)).rejects.toMatchObject({ code: "PROFILE_NOT_AVAILABLE" });
    }
    expect(tx.count()).toBe(0);
  });

  it("returns no profile before the first save, with a suggested name and the verification state", async () => {
    await expect(service.getMine(dentist)).resolves.toEqual({
      profile: null,
      suggestedDisplayName: "Dr. Maria Papadopoulou",
      professionallyVerified: false,
    });
  });

  it("creates the profile on the first save and updates it afterwards, auditing both", async () => {
    const created = await service.saveMine(dentist, input, { ipAddress: "10.0.0.1" });
    expect(created).toMatchObject({ displayName: "Dr. Maria Papadopoulou", languages: ["el"] });
    const updated = await service.saveMine(dentist, { ...input, city: " Thessaloniki " });
    expect(updated.city).toBe("Thessaloniki");
    expect(updated.createdAt).toEqual(created.createdAt);
    expect(tx.count()).toBe(2);
    expect(audit.entries.map((entry) => entry.metadata)).toEqual([{ created: true }, { created: false }]);
    expect(audit.entries[0]).toMatchObject({ action: "dentist_profiles.saved", entityType: "dentist_profile", entityId: dentist.id, actorUserId: dentist.id });
    expect((await service.getMine(dentist)).profile?.city).toBe("Thessaloniki");
  });
});
