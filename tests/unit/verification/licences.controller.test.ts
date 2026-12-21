import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, ValidationError } from "@/platform/errors/app.errors";
import { Licence } from "@/modules/verification/models/licence.model";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildStaff, buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
const service = { getMine: vi.fn(), submit: vi.fn(), listForReview: vi.fn(), review: vi.fn() };
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));
vi.mock("@/modules/verification/container", () => ({ licencesService: service }));

const controller = await import("@/modules/verification/controllers/licences.controller");

const NOW = new Date("2026-12-18T10:00:00.000Z");
const LICENCE_ID = "33333333-3333-4333-8333-333333333333";
const licence = () =>
  Licence.fromPersistence({
    ...Licence.newSubmission("user-1", { registrationNumber: "123", issuingBody: "Body", country: "GR" }, NOW),
    id: LICENCE_ID,
    createdAt: NOW,
    updatedAt: NOW,
  });

function signInAs(user = buildUser({ accountType: "DENTIST", verificationStatus: "PENDING" })) {
  requireAuth.mockResolvedValue({ session: { userId: user.id }, user });
  return user;
}

describe("licences.controller", () => {
  beforeEach(() => {
    requireAuth.mockReset();
    Object.values(service).forEach((fn) => fn.mockReset());
  });

  it("returns my licence and allows limited access", async () => {
    signInAs();
    service.getMine.mockResolvedValue({ required: true, licence: licence() });
    const { res, result } = fakeResponse();
    await controller.getMyLicence(fakeRequest(), res, testContext);
    expect(requireAuth).toHaveBeenCalledWith(expect.anything(), { allowLimitedAccess: true });
    expect(result.body).toEqual({ data: { required: true, licence: expect.objectContaining({ id: LICENCE_ID, status: "PENDING", submittedAt: NOW.toISOString() }) } });
    expect(JSON.stringify(result.body)).not.toContain("reviewedById");
  });

  it("validates the details before submitting", async () => {
    signInAs();
    await expect(controller.submitMyLicence(fakeRequest({ body: { registrationNumber: "", issuingBody: "Body", country: "GR" } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    expect(service.submit).not.toHaveBeenCalled();
  });

  it("submits trimmed details", async () => {
    const user = signInAs();
    service.submit.mockResolvedValue(licence());
    const { res, result } = fakeResponse();
    await controller.submitMyLicence(fakeRequest({ body: { registrationNumber: " 123 ", issuingBody: "Body", country: "GR" } }), res, testContext);
    expect(service.submit).toHaveBeenCalledWith(user, { registrationNumber: "123", issuingBody: "Body", country: "GR" }, expect.anything());
    expect(result.status).toBe(200);
  });

  it("keeps the review queue for staff with verification.review", async () => {
    signInAs(buildUser({ accountType: "DENTIST" }));
    await expect(controller.listLicences(fakeRequest(), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ForbiddenError);
    signInAs(buildStaff(["CATALOGUE_ADMIN"]));
    await expect(controller.listLicences(fakeRequest(), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ForbiddenError);
    expect(service.listForReview).not.toHaveBeenCalled();
  });

  it("passes status and pagination to the queue", async () => {
    const actor = signInAs(buildStaff(["VERIFICATION_ADMIN"]));
    service.listForReview.mockResolvedValue({ items: [], meta: { page: 1, limit: 10, total: 0, totalPages: 0 } });
    const { res, result } = fakeResponse();
    await controller.listLicences(fakeRequest({ query: { status: "PENDING", limit: "10" } }), res, testContext);
    expect(service.listForReview).toHaveBeenCalledWith(actor, { page: 1, limit: 10, status: "PENDING" });
    expect(result.body).toEqual({ data: [], meta: { page: 1, limit: 10, total: 0, totalPages: 0 } });
  });

  it("needs a reason to reject and passes it to the service", async () => {
    const actor = signInAs(buildStaff(["VERIFICATION_ADMIN"]));
    await expect(controller.reviewLicence(fakeRequest({ query: { id: LICENCE_ID }, body: { decision: "REJECTED" } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    service.review.mockResolvedValue(licence());
    await controller.reviewLicence(fakeRequest({ query: { id: LICENCE_ID }, body: { decision: "REJECTED", reason: "Wrong number" } }), fakeResponse().res, testContext);
    expect(service.review).toHaveBeenCalledWith(actor, LICENCE_ID, "REJECTED", "Wrong number", expect.anything());
  });
});
