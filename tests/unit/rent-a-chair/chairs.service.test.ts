import { beforeEach, describe, expect, it } from "vitest";
import { ChairsService, type ChairInput } from "@/modules/rent-a-chair/services/chairs.service";
import type { ChairRateInput } from "@/modules/rent-a-chair/models/chair.model";
import { PracticesService } from "@/modules/practices/services/practices.service";
import { FakeAudit, FakeNotifier, InMemoryChairsRepository, InMemoryPracticesRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2026-12-19T10:00:00.000Z");
const address = { addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι", chairCount: 2 };
const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const verified = (id: string) => buildUser({ id, accountType: "DENTIST", verificationStatus: "VERIFIED" });
const chairInput: ChairInput & { rates: ChairRateInput[] } = {
  code: "Chair 1",
  description: "Bright surgery with a modern chair and full suction.",
  conditions: "",
  exclusions: "",
  facilities: [{ code: "SUCTION" as const, availability: "INCLUDED" as const, extraPriceMinor: null }],
  rates: [{ unit: "DAY" as const, priceMinor: 8000, minimumUnits: 1, taxIncluded: true }],
};

/** New chairs in these tests are offered every weekday 08:00–20:00, so they can be published. */
const WEEK = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, intervals: [{ opensAt: 480, closesAt: 1200 }] }));
function withHours(repository: InMemoryChairsRepository): void {
  const create = repository.create.bind(repository);
  repository.create = async (input) => {
    const chair = await create(input);
    await repository.replaceHours(chair.id, WEEK);
    return (await repository.findById(chair.id))!;
  };
}

describe("ChairsService", () => {
  let practices: InMemoryPracticesRepository;
  let chairs: InMemoryChairsRepository;
  let audit: FakeAudit;
  let service: ChairsService;
  let practicesService: PracticesService;
  const owner = verified(OWNER_ID);
  const other = verified(OTHER_ID);
  const admin = buildStaff(["VERIFICATION_ADMIN"]);

  async function clinicAddress(approve = true) {
    const { location } = await practicesService.createClinic(owner, { publicName: "Smile", location: address });
    if (approve) await practicesService.reviewLocation(admin, location.id, "APPROVED", null);
    return location.id;
  }

  beforeEach(() => {
    practices = new InMemoryPracticesRepository();
    chairs = new InMemoryChairsRepository(practices);
    audit = new FakeAudit();
    const tx = fakeTransactionRunner();
    practicesService = new PracticesService({ practices, audit, runInTransaction: tx.run, now: () => NOW });
    service = new ChairsService({ chairs, practices: practicesService, audit, runInTransaction: tx.run, now: () => NOW });
    withHours(chairs);
  });

  it("lets only a verified dentist who owns the clinic manage its chairs", async () => {
    const locationId = await clinicAddress();
    await expect(service.create(other, locationId, chairInput)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.listForLocation(other, locationId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.create(buildUser({ id: OWNER_ID, accountType: "DENTIST", verificationStatus: "PENDING" }), locationId, chairInput)).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
    await expect(service.create(owner, "missing", chairInput)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("creates a private draft with its first price, and keeps chair names unique per address", async () => {
    const locationId = await clinicAddress(false);
    const { chair } = await service.create(owner, locationId, { ...chairInput, code: "  Chair   1 " });
    expect(chair).toMatchObject({ code: "Chair 1" });
    expect(chair.listing.state).toBe("DRAFT");
    expect(chair.rateVersions).toHaveLength(1);
    await expect(service.create(owner, locationId, { ...chairInput, code: "chair 1" })).rejects.toMatchObject({ code: "CHAIR_CODE_TAKEN" });
    expect(audit.entries.at(-1)).toMatchObject({ action: "chairs.created", entityType: "chair", entityId: chair.id, actorUserId: OWNER_ID });
  });

  it("can be published before the address is approved: it goes live when staff approve the address", async () => {
    const notify = new FakeNotifier();
    service = new ChairsService({ chairs, practices: practicesService, audit, runInTransaction: fakeTransactionRunner().run, now: () => NOW, notify, locationOwnerIds: practicesService.locationOwnerIds.bind(practicesService) });
    practicesService.onLocationApproved((locationId, context, db) => service.publishAfterAddressApproval(locationId, context, db));
    const locationId = await clinicAddress(false);
    const { chair } = await service.create(owner, locationId, chairInput);
    const { chair: draft } = await service.create(owner, locationId, { ...chairInput, code: "Chair 2" });
    const waiting = await service.publish(owner, chair.id);
    expect(waiting.waitingForAddress).toBe(true);
    expect(waiting.chair.listing).toMatchObject({ state: "DRAFT", publishWhenApproved: true });
    expect(audit.entries.at(-1)).toMatchObject({ action: "chairs.publish_waiting" });
    // Anything else missing is still refused at once.
    await chairs.replaceHours(draft.id, []);
    await expect(service.publish(owner, draft.id)).rejects.toMatchObject({ code: "CHAIR_NOT_READY", details: { missing: ["APPROVED_ADDRESS", "HOURS"] } });

    await practicesService.reviewLocation(admin, locationId, "APPROVED", null);
    expect((await chairs.findById(chair.id))?.listing).toMatchObject({ state: "PUBLISHED", publishWhenApproved: false });
    expect((await chairs.findById(draft.id))?.listing.state).toBe("DRAFT");
    expect(notify.sent.filter((item) => item.userId === OWNER_ID)).toEqual([
      expect.objectContaining({ type: "CHAIRS_PUBLISHED", data: { count: 1, address: "Κηφισίας 10, Μαρούσι" } }),
      expect.objectContaining({ type: "CHAIRS_READY_TO_PUBLISH", data: { count: 1, address: "Κηφισίας 10, Μαρούσι" } }),
    ]);
    expect(audit.entries.some((entry) => entry.action === "chairs.published" && entry.entityId === chair.id)).toBe(true);
  });

  it("cancels a publication waiting for the address", async () => {
    const locationId = await clinicAddress(false);
    const { chair } = await service.create(owner, locationId, chairInput);
    await service.publish(owner, chair.id);
    expect((await service.unpublish(owner, chair.id)).chair.listing).toMatchObject({ state: "DRAFT", publishWhenApproved: false });
  });

  it("refuses contact details when creating or editing", async () => {
    const locationId = await clinicAddress();
    await expect(service.create(owner, locationId, { ...chairInput, description: "Call me on 694 512 3456 for the chair" })).rejects.toMatchObject({ code: "CHAIR_CONTACT_DETAILS", details: { fields: ["description"] } });
    const { chair } = await service.create(owner, locationId, chairInput);
    await expect(service.update(owner, chair.id, { ...chairInput, conditions: "chair@smile.gr" })).rejects.toMatchObject({ code: "CHAIR_CONTACT_DETAILS" });
  });

  it("is public at once and checked by staff afterwards; edits return it to the check list, price changes do not", async () => {
    const locationId = await clinicAddress();
    const { chair } = await service.create(owner, locationId, chairInput);
    await service.publish(owner, chair.id);
    expect((await service.listForReview(admin, { page: 1, limit: 20, toCheck: true })).items).toHaveLength(1);
    expect((await service.review(admin, chair.id, "APPROVED", null)).listing.state).toBe("PUBLISHED");
    expect((await service.listForReview(admin, { page: 1, limit: 20, toCheck: true })).items).toHaveLength(0);

    const repriced = await service.setRates(owner, chair.id, [{ unit: "DAY", priceMinor: 9000, minimumUnits: 1, taxIncluded: true }]);
    expect(repriced.chair.listing.needsCheck).toBe(false);
    expect(repriced.chair.rateVersions).toHaveLength(2);

    const edited = await service.update(owner, chair.id, { ...chairInput, exclusions: "No implant work" });
    expect(edited.changedLive).toBe(true);
    expect(edited.chair.listing.state).toBe("PUBLISHED");
    expect((await service.listForReview(admin, { page: 1, limit: 20, toCheck: true })).items).toHaveLength(1);

    const takenDown = await service.review(admin, chair.id, "REJECTED", "Remove the brand names");
    expect(takenDown.listing).toMatchObject({ state: "REJECTED", rejectionReason: "Remove the brand names" });
    await expect(service.publish(owner, chair.id)).rejects.toMatchObject({ code: "CHAIR_DEACTIVATED" });
    expect((await service.review(admin, chair.id, "APPROVED", null)).listing.state).toBe("PUBLISHED");
  });

  it("lists at most as many chairs as the address declares", async () => {
    const locationId = await clinicAddress();
    await service.create(owner, locationId, { ...chairInput, code: "Chair 1" });
    await service.create(owner, locationId, { ...chairInput, code: "Chair 2" });
    await expect(service.create(owner, locationId, { ...chairInput, code: "Chair 3" })).rejects.toMatchObject({ code: "CHAIR_LIMIT_REACHED", details: { limit: 2 } });
  });

  it("needs the review permission, and staff cannot review their own clinic's chairs", async () => {
    const locationId = await clinicAddress();
    const { chair } = await service.create(owner, locationId, chairInput);
    await service.publish(owner, chair.id);
    await expect(service.review(other, chair.id, "APPROVED", null)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.listForReview(other, { page: 1, limit: 20 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const staffOwner = buildStaff(["VERIFICATION_ADMIN"], { id: OWNER_ID, accountType: "DENTIST", verificationStatus: "VERIFIED" });
    await expect(service.review(staffOwner, chair.id, "APPROVED", null)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("unpublishes and deletes", async () => {
    const locationId = await clinicAddress();
    const { chair } = await service.create(owner, locationId, chairInput);
    await service.publish(owner, chair.id);
    expect((await service.unpublish(owner, chair.id)).chair.listing.state).toBe("UNPUBLISHED");
    await expect(service.delete(other, chair.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await service.delete(owner, chair.id);
    expect(await service.listForLocation(owner, locationId)).toHaveLength(0);
    await expect(service.publish(owner, chair.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("ChairsService – Find a chair", () => {
  const OWNER = "11111111-1111-4111-8111-111111111111";
  const SEARCHER = "33333333-3333-4333-8333-333333333333";
  const owner = buildUser({ id: OWNER, accountType: "DENTIST", verificationStatus: "VERIFIED" });
  const searcher = buildUser({ id: SEARCHER, accountType: "DENTIST", verificationStatus: "VERIFIED" });
  const admin = buildStaff(["VERIFICATION_ADMIN"]);
  let practices: InMemoryPracticesRepository;
  let chairs: InMemoryChairsRepository;
  let service: ChairsService;
  let practicesService: PracticesService;

  async function publishedChair(input: Partial<typeof chairInput> = {}, approveAddress = true) {
    const { location } = await practicesService.createClinic(owner, { publicName: "Smile", location: { ...address, chairCount: 5 } });
    if (approveAddress) await practicesService.reviewLocation(admin, location.id, "APPROVED", null);
    const { chair } = await service.create(owner, location.id, { ...chairInput, code: `Chair ${chairs.chairs.size + 1}`, ...input });
    if (approveAddress) await service.publish(owner, chair.id);
    return chair;
  }

  beforeEach(() => {
    practices = new InMemoryPracticesRepository();
    chairs = new InMemoryChairsRepository(practices);
    const tx = fakeTransactionRunner();
    const audit = new FakeAudit();
    practicesService = new PracticesService({ practices, audit, runInTransaction: tx.run, now: () => NOW });
    service = new ChairsService({ chairs, practices: practicesService, audit, runInTransaction: tx.run, now: () => NOW });
    withHours(chairs);
  });

  it("is only for verified dentists", async () => {
    await expect(service.searchPublished(buildUser({ accountType: "DENTIST", verificationStatus: "PENDING" }), { page: 1, limit: 20 })).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
    await expect(service.searchPublished(buildUser({ accountType: "PATIENT" }), { page: 1, limit: 20 })).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
  });

  it("shows published chairs of other clinics with area and username, never drafts or the searcher's own", async () => {
    const published = await publishedChair();
    await publishedChair({}, false); // draft at an unapproved address
    chairs.hostUsernames.set(OWNER, "smile_doc");
    const found = await service.searchPublished(searcher, { page: 1, limit: 20 });
    expect(found.items.map((item) => item.chair.id)).toEqual([published.id]);
    expect(found.items[0]).toMatchObject({ municipality: "Μαρούσι", hostUsername: "smile_doc" });
    expect((await service.searchPublished(owner, { page: 1, limit: 20 })).items).toHaveLength(0);
    expect(await service.findPublished(owner, published.id)).toMatchObject({ ownedBySearcher: true });
  });

  it("hides chairs while their address is deactivated", async () => {
    const chair = await publishedChair();
    await practicesService.setLocationActive(owner, chair.locationId, false);
    expect((await service.searchPublished(searcher, { page: 1, limit: 20 })).items).toHaveLength(0);
    await expect(service.findPublished(searcher, chair.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await practicesService.setLocationActive(owner, chair.locationId, true);
    expect((await service.searchPublished(searcher, { page: 1, limit: 20 })).items).toHaveLength(1);
  });

  it("filters by area, facilities, unit and maximum price", async () => {
    const chair = await publishedChair();
    const search = (extra: object) => service.searchPublished(searcher, { page: 1, limit: 20, ...extra }).then((page) => page.items.length);
    expect(await search({ q: "μαρού" })).toBe(1);
    expect(await search({ q: "151" })).toBe(1);
    expect(await search({ q: "Πειραιάς" })).toBe(0);
    expect(await search({ facilities: ["SUCTION"] })).toBe(1);
    expect(await search({ facilities: ["SUCTION", "PARKING"] })).toBe(0);
    expect(await search({ unit: "DAY", maxPriceMinor: 8000 })).toBe(1);
    expect(await search({ unit: "DAY", maxPriceMinor: 7999 })).toBe(0);
    expect(await search({ unit: "HOUR" })).toBe(0);
    expect(await search({ q: "ΜΑΡΟΥΣΙ" })).toBe(1);
    expect(await search({ q: "151 2" })).toBe(1);
    expect(await search({ maxPriceMinor: 8000 })).toBe(1);
    expect(await search({ maxPriceMinor: 8000, priceUnit: "HOUR" })).toBe(0);
    await expect(service.findPublished(searcher, "missing")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await service.findPublished(searcher, chair.id)).hostUsername).toBeNull();
  });

  it("sorts by the lowest price in the chosen unit, chairs without that unit last", async () => {
    const cheap = await publishedChair({ rates: [{ unit: "DAY", priceMinor: 5000, minimumUnits: 1, taxIncluded: true }] });
    const dear = await publishedChair({ rates: [{ unit: "DAY", priceMinor: 9000, minimumUnits: 1, taxIncluded: true }] });
    const hourly = await publishedChair({ rates: [{ unit: "HOUR", priceMinor: 2000, minimumUnits: 1, taxIncluded: true }] });
    const ids = async (extra: object) => (await service.searchPublished(searcher, { page: 1, limit: 20, ...extra })).items.map((item) => item.chair.id);
    expect(await ids({ sort: "price" })).toEqual([cheap.id, dear.id, hourly.id]);
    expect((await ids({ sort: "price", priceUnit: "HOUR" }))[0]).toBe(hourly.id);
  });
});

