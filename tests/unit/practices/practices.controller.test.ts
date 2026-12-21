import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, ValidationError } from "@/platform/errors/app.errors";
import { Location } from "@/modules/practices/models/practice.model";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildStaff, buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
const service = {
  listMine: vi.fn(), createClinic: vi.fn(), updateClinic: vi.fn(), addLocation: vi.fn(), updateLocation: vi.fn(),
  setLocationActive: vi.fn(), setClinicActive: vi.fn(), deleteLocation: vi.fn(), deleteClinic: vi.fn(),
  listForReview: vi.fn(), reviewLocation: vi.fn(),
};
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));
vi.mock("@/modules/practices/container", () => ({ practicesService: service }));

const controller = await import("@/modules/practices/controllers/practices.controller");

const NOW = new Date("2026-12-19T10:00:00.000Z");
const ID = "33333333-3333-4333-8333-333333333333";
const address = { addressLine1: "Κηφισίας 10", postalCode: "151 25", municipality: "Μαρούσι", chairCount: 2 };
const location = Location.fromPersistence({ ...Location.newLocation(address, NOW), id: ID, organizationId: "org-1", createdAt: NOW, updatedAt: NOW });

function signInAs(user = buildUser({ accountType: "DENTIST", verificationStatus: "VERIFIED" })) {
  requireAuth.mockResolvedValue({ session: { userId: user.id }, user });
  return user;
}

describe("practices.controller", () => {
  beforeEach(() => {
    requireAuth.mockReset();
    Object.values(service).forEach((fn) => fn.mockReset());
  });

  it("validates a new clinic and returns 201 with the clinic and its pending address", async () => {
    const user = signInAs();
    await expect(controller.createClinic(fakeRequest({ body: { publicName: "Smile" } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    service.createClinic.mockResolvedValue({ organization: { id: "org-1", publicName: "Smile", legalName: null, ownerIds: [user.id] }, location });
    const { res, result } = fakeResponse();
    await controller.createClinic(fakeRequest({ body: { publicName: "Smile", location: address } }), res, testContext);
    expect(service.createClinic).toHaveBeenCalledWith(user, expect.objectContaining({ publicName: "Smile", location: expect.objectContaining({ postalCode: "151 25" }) }), expect.anything());
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ data: { clinic: { id: "org-1", publicName: "Smile" }, location: { id: ID, reviewState: "PENDING", postalCode: "15125" } } });
  });

  it("reports whether an edit sent the address back to review", async () => {
    signInAs();
    service.updateLocation.mockResolvedValue({ location, backToReview: true });
    const { res, result } = fakeResponse();
    await controller.updateLocation(fakeRequest({ query: { id: ID }, body: address }), res, testContext);
    expect(result.body).toMatchObject({ meta: { backToReview: true } });
  });

  it("rejects ids that are not UUIDs before calling the service", async () => {
    signInAs();
    await expect(controller.deactivateLocation(fakeRequest({ query: { id: "x" } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    expect(service.setLocationActive).not.toHaveBeenCalled();
    service.setLocationActive.mockResolvedValue(location);
    const { res, result } = fakeResponse();
    await controller.deactivateLocation(fakeRequest({ query: { id: ID } }), res, testContext);
    expect(service.setLocationActive).toHaveBeenCalledWith(expect.anything(), ID, false, expect.anything());
    expect(result).toMatchObject({ status: 200, body: { data: { id: ID, active: true } } });
  });

  it("deletes an address or a clinic with 204", async () => {
    signInAs();
    const one = fakeResponse();
    await controller.deleteLocation(fakeRequest({ query: { id: ID } }), one.res, testContext);
    expect(one.result.status).toBe(204);
    const two = fakeResponse();
    await controller.deleteClinic(fakeRequest({ query: { id: ID } }), two.res, testContext);
    expect(service.deleteClinic).toHaveBeenCalledWith(expect.anything(), ID, expect.anything());
    expect(two.result.status).toBe(204);
  });

  it("keeps the premises review for staff with verification.review and needs a reason to reject", async () => {
    signInAs();
    await expect(controller.listLocationReviews(fakeRequest(), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ForbiddenError);
    const actor = signInAs(buildStaff(["VERIFICATION_ADMIN"]));
    await expect(controller.reviewLocation(fakeRequest({ query: { id: ID }, body: { decision: "REJECTED" } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    service.reviewLocation.mockResolvedValue(location);
    await controller.reviewLocation(fakeRequest({ query: { id: ID }, body: { decision: "REJECTED", reason: "Λάθος" } }), fakeResponse().res, testContext);
    expect(service.reviewLocation).toHaveBeenCalledWith(actor, ID, "REJECTED", "Λάθος", expect.anything());
  });
});
