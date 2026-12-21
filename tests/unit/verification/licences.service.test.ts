import { UsersService } from "@/modules/identity/services/users.service";
import { beforeEach, describe, expect, it } from "vitest";
import { LicencesService } from "@/modules/verification/services/licences.service";
import { FakeAudit, InMemoryLicencesRepository, InMemoryUsersRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2026-12-18T10:00:00.000Z");
const DENTIST_ID = "22222222-2222-4222-8222-222222222222";
const details = { registrationNumber: "12345", issuingBody: "Dental Association of Attica", country: "GR" };

describe("LicencesService", () => {
  let licences: InMemoryLicencesRepository;
  let users: InMemoryUsersRepository;
  let audit: FakeAudit;
  let tx: ReturnType<typeof fakeTransactionRunner>;
  let service: LicencesService;
  const dentist = () => buildUser({ id: DENTIST_ID, accountType: "DENTIST", verificationStatus: "PENDING" });

  beforeEach(() => {
    licences = new InMemoryLicencesRepository();
    users = new InMemoryUsersRepository();
    audit = new FakeAudit();
    tx = fakeTransactionRunner();
    const identity = new UsersService({ users, audit, runInTransaction: tx.run });
    service = new LicencesService({ licences, setProfessionalVerification: identity.setProfessionalVerification.bind(identity), audit, runInTransaction: tx.run, now: () => NOW });
    users.add(dentist());
  });

  describe("getMine", () => {
    it("says a patient needs no licence", async () => {
      await expect(service.getMine(buildUser())).resolves.toEqual({ required: false, licence: null });
    });

    it("returns null before the first submission and the newest one after", async () => {
      await expect(service.getMine(dentist())).resolves.toEqual({ required: true, licence: null });
      await service.submit(dentist(), details);
      const mine = await service.getMine(dentist());
      expect(mine.licence?.registrationNumber).toBe("12345");
    });
  });

  describe("submit", () => {
    it("refuses account types without licence verification", async () => {
      await expect(service.submit(buildUser({ accountType: "DENTAL_SERVICES" }), details)).rejects.toMatchObject({ code: "LICENCE_NOT_REQUIRED" });
      expect(tx.count()).toBe(0);
    });

    it("creates a PENDING submission in one transaction and audits it", async () => {
      const licence = await service.submit(dentist(), details, { ipAddress: "10.0.0.1" });
      expect(licence.status).toBe("PENDING");
      expect(licence.userId).toBe(DENTIST_ID);
      expect(tx.count()).toBe(1);
      expect(audit.entries).toEqual([
        expect.objectContaining({ action: "licences.submitted", entityType: "professional_licence", entityId: licence.id, actorUserId: DENTIST_ID, metadata: { resubmission: false } }),
      ]);
    });

    it("corrects a PENDING submission instead of creating a second one", async () => {
      const first = await service.submit(dentist(), details);
      const second = await service.submit(dentist(), { ...details, registrationNumber: "999" });
      expect(second.id).toBe(first.id);
      expect(licences.rows).toHaveLength(1);
      expect(licences.rows[0]?.registrationNumber).toBe("999");
      expect(audit.entries.at(-1)?.action).toBe("licences.corrected");
    });

    it("starts a new submission after a rejection and puts the account back to PENDING review", async () => {
      const first = await service.submit(dentist(), details);
      await service.review(buildStaff(["VERIFICATION_ADMIN"]), first.id, "REJECTED", "Wrong number");
      expect((await users.findById(DENTIST_ID))?.verificationStatus).toBe("REJECTED");

      const second = await service.submit(dentist(), { ...details, registrationNumber: "54321" });
      expect(second.id).not.toBe(first.id);
      expect(licences.rows).toHaveLength(2);
      expect((await users.findById(DENTIST_ID))?.verificationStatus).toBe("PENDING");
      expect(audit.entries.at(-1)).toMatchObject({ action: "licences.submitted", metadata: { resubmission: true } });
    });

    it("refuses changes to a verified licence", async () => {
      const first = await service.submit(dentist(), details);
      await service.review(buildStaff(["VERIFICATION_ADMIN"]), first.id, "VERIFIED", null);
      await expect(service.submit(dentist(), details)).rejects.toMatchObject({ code: "LICENCE_ALREADY_VERIFIED" });
    });
  });

  describe("review", () => {
    it("needs the verification.review permission", async () => {
      await expect(service.review(buildStaff(["CATALOGUE_ADMIN"]), "licence-1", "VERIFIED", null)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(service.listForReview(buildStaff(["SUPPORT_ADMIN"]), { page: 1, limit: 20 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("returns 404 for an unknown licence", async () => {
      await expect(service.review(buildStaff(["ADMIN"]), "missing", "VERIFIED", null)).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("approves: licence VERIFIED, owner VERIFIED, audited with the decision", async () => {
      const licence = await service.submit(dentist(), details);
      const admin = buildStaff(["VERIFICATION_ADMIN"]);
      const reviewed = await service.review(admin, licence.id, "VERIFIED", null, { ipAddress: "10.0.0.9" });
      expect(reviewed.status).toBe("VERIFIED");
      expect(reviewed.reviewedById).toBe(admin.id);
      expect((await users.findById(DENTIST_ID))?.isProfessionallyVerified()).toBe(true);
      expect(audit.entries.at(-1)).toMatchObject({ action: "licences.reviewed", actorUserId: admin.id, metadata: { decision: "VERIFIED", ownerId: DENTIST_ID } });
    });

    it("refuses a second review of the same licence", async () => {
      const licence = await service.submit(dentist(), details);
      await service.review(buildStaff(["ADMIN"]), licence.id, "VERIFIED", null);
      await expect(service.review(buildStaff(["ADMIN"]), licence.id, "REJECTED", "Too late")).rejects.toMatchObject({ code: "LICENCE_NOT_PENDING" });
    });

    it("lists the PENDING queue with pagination meta", async () => {
      await service.submit(dentist(), details);
      const { items, meta } = await service.listForReview(buildStaff(["VERIFICATION_ADMIN"]), { page: 1, limit: 20, status: "PENDING" });
      expect(items).toHaveLength(1);
      expect(meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    });
  });
});
