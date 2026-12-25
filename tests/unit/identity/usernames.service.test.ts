import { beforeEach, describe, expect, it } from "vitest";
import { UsernamesService } from "@/modules/identity/services/usernames.service";
import { FakeAudit, InMemoryUsernamesRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2026-12-19T10:00:00.000Z");

describe("UsernamesService", () => {
  let usernames: InMemoryUsernamesRepository;
  let audit: FakeAudit;
  let service: UsernamesService;
  const dentist = buildUser({ id: "11111111-1111-4111-8111-111111111111", accountType: "DENTIST", firstName: "Γιώργος", lastName: "Δημάκης" });
  const other = buildUser({ id: "22222222-2222-4222-8222-222222222222", accountType: "DENTAL_BUSINESS" });
  const admin = buildStaff(["VERIFICATION_ADMIN"]);

  beforeEach(() => {
    usernames = new InMemoryUsernamesRepository();
    audit = new FakeAudit();
    service = new UsernamesService({ usernames, audit, runInTransaction: fakeTransactionRunner().run, now: () => NOW });
  });

  it("lets any non-staff account set a username, public at once (no staff approval)", async () => {
    expect(await service.getMine(dentist)).toBeNull();
    const record = await service.request(dentist, "smile_doc");
    expect(record).toMatchObject({ username: "smile_doc", state: "APPROVED", approvedUsername: "smile_doc" });
    expect(await service.getApprovedUsername(dentist.id)).toBe("smile_doc");
    expect(audit.entries.at(-1)).toMatchObject({ action: "usernames.requested", entityType: "public_username", entityId: dentist.id });
    await expect(service.getMine(admin)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses rule breaks and names already used by someone else (case-insensitive)", async () => {
    await expect(service.request(dentist, "dimakis_chairs")).rejects.toMatchObject({ code: "USERNAME_INVALID", details: { reason: "REAL_NAME" } });
    await service.request(dentist, "smile_doc");
    await expect(service.request(other, "Smile_Doc")).rejects.toMatchObject({ code: "USERNAME_TAKEN" });
  });

  it("frees the old name when its owner changes it", async () => {
    await service.request(dentist, "smile_doc");
    await service.request(dentist, "chair_host");
    expect(await service.getApprovedUsername(dentist.id)).toBe("chair_host");
    await expect(service.request(other, "Chair_Host")).rejects.toMatchObject({ code: "USERNAME_TAKEN" });
    expect(await service.request(other, "smile_doc")).toMatchObject({ approvedUsername: "smile_doc" });
  });

  it("checks a username before signing up: same rules, against the names typed in the form", async () => {
    await expect(service.checkAvailable("smile_doc", ["Γιώργος", "Δημάκης"])).resolves.toBeUndefined();
    await expect(service.checkAvailable("giorgos.smile", ["Γιώργος", "Δημάκης"])).rejects.toMatchObject({ code: "USERNAME_INVALID", details: { reason: "REAL_NAME" } });
    await expect(service.checkAvailable("ab", [])).rejects.toMatchObject({ code: "USERNAME_INVALID", details: { reason: "LENGTH" } });
    await service.request(other, "Smile_Doc");
    await expect(service.checkAvailable("smile_doc", [])).rejects.toMatchObject({ code: "USERNAME_TAKEN" });
  });
});
