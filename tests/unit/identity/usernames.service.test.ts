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

  it("lets any non-staff account ask for a username, which waits for review", async () => {
    expect(await service.getMine(dentist)).toBeNull();
    const record = await service.request(dentist, "smile_doc");
    expect(record).toMatchObject({ username: "smile_doc", state: "PENDING", approvedUsername: null });
    expect(audit.entries.at(-1)).toMatchObject({ action: "usernames.requested", entityType: "public_username", entityId: dentist.id });
    await expect(service.getMine(admin)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses rule breaks and names already used by someone else (case-insensitive)", async () => {
    await expect(service.request(dentist, "dimakis_chairs")).rejects.toMatchObject({ code: "USERNAME_INVALID", details: { reason: "REAL_NAME" } });
    await service.request(dentist, "smile_doc");
    await expect(service.request(other, "Smile_Doc")).rejects.toMatchObject({ code: "USERNAME_TAKEN" });
  });

  it("keeps an approved name reserved while its owner asks for a different one", async () => {
    await service.request(dentist, "smile_doc");
    await service.review(admin, dentist.id, "APPROVED", null);
    await service.request(dentist, "chair_host");
    await expect(service.request(other, "smile_doc")).rejects.toMatchObject({ code: "USERNAME_TAKEN" });
  });

  it("lets only verification staff review", async () => {
    await service.request(dentist, "smile_doc");
    await expect(service.review(other, dentist.id, "APPROVED", null)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.listForReview(other, { page: 1, limit: 20 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await service.listForReview(admin, { page: 1, limit: 20, state: "PENDING" })).items).toHaveLength(1);
    const reviewed = await service.review(admin, dentist.id, "REJECTED", "Please avoid clinic names");
    expect(reviewed).toMatchObject({ state: "REJECTED", rejectionReason: "Please avoid clinic names" });
    await expect(service.review(admin, other.id, "APPROVED", null)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
