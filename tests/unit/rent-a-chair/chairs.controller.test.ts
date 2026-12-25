import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, ValidationError } from "@/platform/errors/app.errors";
import { ChairListing } from "@/modules/rent-a-chair/models/chair.model";
import { Location } from "@/modules/practices/models/practice.model";
import type { ChairRecord } from "@/modules/rent-a-chair/repositories/chairs.repository";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildStaff, buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
const service = {
  listForLocation: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), setRates: vi.fn(), publish: vi.fn(), unpublish: vi.fn(),
  listForReview: vi.fn(), review: vi.fn(), searchPublished: vi.fn(), findPublished: vi.fn(),
};
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));
vi.mock("@/modules/rent-a-chair/container", () => ({ chairsService: service }));

const controller = await import("@/modules/rent-a-chair/controllers/chairs.controller");

const NOW = new Date("2026-12-19T10:00:00.000Z");
const ID = "33333333-3333-4333-8333-333333333333";
const location = Location.fromPersistence({
  ...Location.newLocation({ addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι", chairCount: 2 }, NOW), id: ID, organizationId: "org-1", createdAt: NOW, updatedAt: NOW,
});
const chair: ChairRecord = {
  id: ID, locationId: ID, code: "Chair 1", type: "STATION", createdAt: NOW, updatedAt: NOW,
  listing: ChairListing.fromPersistence({ ...ChairListing.draft({ description: "Bright surgery with full suction.", conditions: "", exclusions: "", facilities: [] }), id: "l1" }),
  rateVersions: [{ id: "r1", unit: "DAY", priceMinor: 8000, active: true, currency: "EUR", minimumUnits: 1, taxIncluded: true, effectiveFrom: NOW }],
  hours: [],
};

function signInAs(user = buildUser({ accountType: "DENTIST", verificationStatus: "VERIFIED" })) {
  requireAuth.mockResolvedValue({ session: { userId: user.id }, user });
  return user;
}

describe("chairs.controller", () => {
  beforeEach(() => {
    requireAuth.mockReset();
    Object.values(service).forEach((fn) => fn.mockReset());
  });

  it("creates a chair (201) and tells the owner what is missing before review", async () => {
    const user = signInAs();
    await expect(controller.createChair(fakeRequest({ query: { id: ID }, body: {} }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    service.create.mockResolvedValue({ chair, location });
    const { res, result } = fakeResponse();
    await controller.createChair(fakeRequest({ query: { id: ID }, body: { code: "Chair 1", description: "Bright surgery with full suction.", rates: [{ unit: "DAY", priceMinor: 8000 }] } }), res, testContext);
    expect(service.create).toHaveBeenCalledWith(user, ID, expect.objectContaining({ code: "Chair 1" }), expect.anything());
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({
      data: { id: ID, state: "DRAFT", isPublic: false, rates: [{ unit: "DAY", priceMinor: 8000, currency: "EUR" }], hours: [], missingToPublish: ["APPROVED_ADDRESS", "HOURS"], needsCheck: false },
    });
  });

  it("reports whether a live listing changed, and deletes with 204", async () => {
    signInAs();
    service.update.mockResolvedValue({ chair, location, changedLive: true });
    const updated = fakeResponse();
    await controller.updateChair(fakeRequest({ query: { id: ID }, body: { code: "Chair 1", description: "Bright surgery with full suction." } }), updated.res, testContext);
    expect(updated.result.body).toMatchObject({ meta: { changedLive: true } });
    const deleted = fakeResponse();
    await controller.deleteChair(fakeRequest({ query: { id: ID } }), deleted.res, testContext);
    expect(deleted.result.status).toBe(204);
  });

  it("keeps the review queue and decisions for staff with verification.review", async () => {
    signInAs();
    await expect(controller.listChairReviews(fakeRequest({ query: {} }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ForbiddenError);
    const admin = signInAs(buildStaff(["VERIFICATION_ADMIN"]));
    await expect(controller.reviewChair(fakeRequest({ query: { id: ID }, body: { decision: "REJECTED" } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    service.review.mockResolvedValue(chair);
    const { res, result } = fakeResponse();
    await controller.reviewChair(fakeRequest({ query: { id: ID }, body: { decision: "REJECTED", reason: "Add the room size" } }), res, testContext);
    expect(service.review).toHaveBeenCalledWith(admin, ID, "REJECTED", "Add the room size", expect.anything());
    expect(result.body).toMatchObject({ data: { id: ID } });
  });

  it("returns other dentists only the area and the username of a published chair", async () => {
    const user = signInAs();
    service.searchPublished.mockResolvedValue({ items: [{ chair, municipality: "Μαρούσι", hostUsername: null, ownedBySearcher: false }], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } });
    const { res, result } = fakeResponse();
    await controller.searchChairListings(fakeRequest({ query: { q: "Μαρούσι", facilities: "SUCTION", unit: "DAY" } }), res, testContext);
    expect(service.searchPublished).toHaveBeenCalledWith(user, expect.objectContaining({ q: "Μαρούσι", facilities: ["SUCTION"], unit: "DAY" }));
    const item = (result.body as { data: Record<string, unknown>[] }).data[0]!;
    expect(item).toMatchObject({ id: ID, area: { municipality: "Μαρούσι" }, host: { username: null }, isMine: false });
    expect(item).not.toHaveProperty("locationId");
    expect(JSON.stringify(item)).not.toContain("Κηφισίας");
  });
});

