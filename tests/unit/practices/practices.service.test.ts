import { beforeEach, describe, expect, it } from "vitest";
import { PracticesService } from "@/modules/practices/services/practices.service";
import { FakeAudit, InMemoryPracticesRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2026-12-19T10:00:00.000Z");
const address = { addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι", chairCount: 2 };
const clinic = { publicName: "Smile Clinic", legalName: "Smile IKE", location: address };

const verified = (id: string) => buildUser({ id, accountType: "DENTIST", verificationStatus: "VERIFIED" });
const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ASSOCIATE_ID = "22222222-2222-4222-8222-222222222222";

describe("PracticesService", () => {
  let practices: InMemoryPracticesRepository;
  let audit: FakeAudit;
  let tx: ReturnType<typeof fakeTransactionRunner>;
  let service: PracticesService;
  const owner = verified(OWNER_ID);
  const associate = verified(ASSOCIATE_ID);
  const admin = buildStaff(["VERIFICATION_ADMIN"]);

  async function approvedClinic() {
    const created = await service.createClinic(owner, clinic);
    await service.reviewLocation(admin, created.location.id, "APPROVED", null);
    return created;
  }

  beforeEach(() => {
    practices = new InMemoryPracticesRepository();
    audit = new FakeAudit();
    tx = fakeTransactionRunner();
    service = new PracticesService({ practices, audit, runInTransaction: tx.run, now: () => NOW });
  });

  it("allows only dentists with a VERIFIED licence", async () => {
    for (const user of [buildUser({ accountType: "DENTIST", verificationStatus: "PENDING" }), buildUser({ accountType: "PATIENT" }), buildUser({ accountType: "DENTAL_TECHNICIAN", verificationStatus: "VERIFIED" })]) {
      await expect(service.createClinic(user, clinic)).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
      await expect(service.searchLocations(user, { page: 1, limit: 20 })).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
    }
    expect(tx.count()).toBe(0);
  });

  it("creates a clinic: the creator owns it, the address waits for review, everything is audited", async () => {
    const { organization, location } = await service.createClinic(owner, { ...clinic, publicName: "  Smile   Clinic " });
    expect(organization).toMatchObject({ publicName: "Smile Clinic", legalName: "Smile IKE", ownerIds: [OWNER_ID] });
    expect(location.reviewState).toBe("PENDING");
    const mine = await service.listMine(owner);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ isOwner: true });
    expect(mine[0]?.link).toMatchObject({ source: "OWNED", approvalState: "APPROVED" });
    expect(audit.entries[0]).toMatchObject({ action: "clinics.created", entityType: "organization", entityId: organization.id, actorUserId: OWNER_ID });
  });

  it("lets only the owner change the clinic and its addresses", async () => {
    const { organization, location } = await service.createClinic(owner, clinic);
    await expect(service.updateClinic(associate, organization.id, { publicName: "Mine" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.updateLocation(associate, location.id, address)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.addLocation(associate, organization.id, address)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const second = await service.addLocation(owner, organization.id, { ...address, addressLine1: "Ερμού 5", postalCode: "10563", municipality: "Αθήνα" });
    expect(second.reviewState).toBe("PENDING");
    expect(await service.listMine(owner)).toHaveLength(2);
  });

  it("keeps unapproved addresses out of the search and away from requests", async () => {
    const { location } = await service.createClinic(owner, clinic);
    expect((await service.searchLocations(associate, { page: 1, limit: 20 })).items).toHaveLength(0);
    await expect(service.requestToPractise(associate, location.id)).rejects.toMatchObject({ code: "LOCATION_NOT_AVAILABLE" });
  });

  it("runs the associate flow: request, owner approves, owner revokes, request again, decline", async () => {
    const { location } = await approvedClinic();
    expect((await service.searchLocations(associate, { page: 1, limit: 20, q: "μαρού" })).items).toHaveLength(1);
    await expect(service.requestToPractise(owner, location.id)).rejects.toMatchObject({ code: "LOCATION_NOT_AVAILABLE" });

    const request = await service.requestToPractise(associate, location.id);
    expect(request).toMatchObject({ source: "HOST_ASSIGNMENT", approvalState: "PENDING" });
    await expect(service.requestToPractise(associate, location.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await service.listRequests(owner, "PENDING")).toHaveLength(1);
    await expect(service.decideRequest(associate, request.id, "APPROVED")).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect((await service.decideRequest(owner, request.id, "APPROVED")).approvalState).toBe("APPROVED");
    expect((await service.listMine(associate))[0]).toMatchObject({ isOwner: false });
    expect((await service.endPractice(owner, request.id)).approvalState).toBe("REVOKED");

    const again = await service.requestToPractise(associate, location.id);
    expect(again.id).toBe(request.id);
    expect((await service.decideRequest(owner, again.id, "DECLINED")).approvalState).toBe("DECLINED");
    expect(audit.entries.map((entry) => entry.action)).toContain("practices.decided");
  });

  it("lets the associate withdraw or leave, but never ends the owner's own link", async () => {
    const { location } = await approvedClinic();
    const request = await service.requestToPractise(associate, location.id);
    expect((await service.endPractice(associate, request.id)).approvalState).toBe("WITHDRAWN");
    expect(await service.listMine(associate)).toHaveLength(0);
    const ownLink = (await service.listMine(owner))[0]!.link;
    await expect(service.endPractice(owner, ownLink.id)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("reviews premises with verification.review, never for the reviewer's own clinic", async () => {
    const { location } = await service.createClinic(owner, clinic);
    await expect(service.reviewLocation(buildStaff(["CATALOGUE_ADMIN"]), location.id, "APPROVED", null)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const queue = await service.listForReview(admin, { page: 1, limit: 20, state: "PENDING" });
    expect(queue.items[0]).toMatchObject({ owners: [expect.objectContaining({ id: OWNER_ID })] });
    expect((await service.reviewLocation(admin, location.id, "REJECTED", "Λάθος ταχυδρομικός κώδικας")).reviewState).toBe("REJECTED");
    const { backToReview } = await service.updateLocation(owner, location.id, { ...address, postalCode: "15124" });
    expect(backToReview).toBe(true);
    expect(audit.entries.map((entry) => entry.action)).toEqual(["clinics.created", "locations.reviewed", "locations.updated"]);
  });

  describe("taking a clinic off public view, and deleting it", () => {
    it("hides a deactivated address from the search and from new requests, and shows it again", async () => {
      const { location } = await approvedClinic();
      await expect(service.setLocationActive(associate, location.id, false)).rejects.toMatchObject({ code: "FORBIDDEN" });
      const hidden = await service.setLocationActive(owner, location.id, false);
      expect(hidden).toMatchObject({ active: false, deactivatedAt: NOW, reviewState: "APPROVED" });
      expect((await service.searchLocations(associate, { page: 1, limit: 20 })).items).toHaveLength(0);
      await expect(service.requestToPractise(associate, location.id)).rejects.toMatchObject({ code: "LOCATION_NOT_AVAILABLE" });
      expect(audit.entries.at(-1)).toMatchObject({ action: "locations.deactivated", entityId: location.id });

      await service.setLocationActive(owner, location.id, true);
      expect((await service.searchLocations(associate, { page: 1, limit: 20 })).items).toHaveLength(1);
      expect(audit.entries.at(-1)).toMatchObject({ action: "locations.reactivated" });
    });

    it("lets an owner whose licence lapsed hide the clinic, but not show it again", async () => {
      const { organization } = await approvedClinic();
      const lapsed = buildUser({ id: OWNER_ID, accountType: "DENTIST", verificationStatus: "PENDING" });
      const locations = await service.setClinicActive(lapsed, organization.id, false);
      expect(locations.map((location) => location.active)).toEqual([false]);
      await expect(service.setClinicActive(lapsed, organization.id, true)).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
    });

    it("refuses while another module reports appointments or rented chairs", async () => {
      const busy = new PracticesService({ practices, audit, runInTransaction: tx.run, now: () => NOW, usageChecks: [async () => ["APPOINTMENTS"], async () => ["CHAIR_RENTALS"]] });
      const { organization, location } = await busy.createClinic(owner, clinic);
      await expect(busy.setLocationActive(owner, location.id, false)).rejects.toMatchObject({ code: "LOCATION_IN_USE", details: { blockers: ["APPOINTMENTS", "CHAIR_RENTALS"], locationId: location.id } });
      await expect(busy.setClinicActive(owner, organization.id, false)).rejects.toMatchObject({ code: "LOCATION_IN_USE" });
      await expect(busy.deleteClinic(owner, organization.id)).rejects.toMatchObject({ code: "LOCATION_IN_USE" });
      expect((await practices.findLocation(location.id))?.active).toBe(true);
    });

    it("deletes an address only when nothing is attached, and never the clinic's last one", async () => {
      const { organization, location } = await approvedClinic();
      await expect(service.deleteLocation(owner, location.id)).rejects.toMatchObject({ code: "LAST_LOCATION" });
      const second = await service.addLocation(owner, organization.id, { ...address, addressLine1: "Ερμού 5", postalCode: "10563", municipality: "Αθήνα" });
      await service.reviewLocation(admin, second.id, "APPROVED", null);
      await service.requestToPractise(associate, second.id);
      await expect(service.deleteLocation(owner, second.id)).rejects.toMatchObject({ code: "LOCATION_IN_USE", details: { blockers: ["ASSOCIATES"] } });
      practices.chairsAt = (id) => (id === location.id ? 1 : 0);
      await expect(service.deleteClinic(owner, organization.id)).rejects.toMatchObject({ code: "LOCATION_IN_USE", details: { blockers: ["CHAIRS"], locationId: location.id } });

      const [request] = await service.listRequests(owner, "PENDING");
      await service.decideRequest(owner, request!.link.id, "DECLINED");
      await expect(service.deleteLocation(associate, second.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await service.deleteLocation(owner, second.id);
      expect(await practices.findLocation(second.id)).toBeNull();
      expect(audit.entries.at(-1)).toMatchObject({ action: "locations.deleted", entityId: second.id });

      practices.chairsAt = () => 0;
      await service.deleteClinic(owner, organization.id);
      expect(await practices.findOrganization(organization.id)).toBeNull();
      expect(await service.listMine(owner)).toHaveLength(0);
      expect(audit.entries.at(-1)).toMatchObject({ action: "clinics.deleted", entityId: organization.id });
    });
  });
});
