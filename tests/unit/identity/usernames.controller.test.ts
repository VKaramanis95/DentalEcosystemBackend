import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, ValidationError } from "@/platform/errors/app.errors";
import { PublicUsername } from "@/modules/identity/models/username.model";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildStaff, buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
const service = { getMine: vi.fn(), request: vi.fn(), listForReview: vi.fn(), review: vi.fn() };
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));
vi.mock("@/modules/identity/container", () => ({ usernamesService: service }));

const controller = await import("@/modules/identity/controllers/usernames.controller");
const NOW = new Date("2026-12-19T10:00:00.000Z");
const ID = "33333333-3333-4333-8333-333333333333";

function signInAs(user = buildUser({ accountType: "DENTIST" })) {
  requireAuth.mockResolvedValue({ session: { userId: user.id }, user });
  return user;
}

describe("usernames.controller", () => {
  beforeEach(() => {
    requireAuth.mockReset();
    Object.values(service).forEach((fn) => fn.mockReset());
  });

  it("returns null before the first request, then the requested name", async () => {
    const user = signInAs();
    service.getMine.mockResolvedValue(null);
    const empty = fakeResponse();
    await controller.getMyUsername(fakeRequest(), empty.res, testContext);
    expect(empty.result.body).toEqual({ data: { username: null } });

    await expect(controller.requestUsername(fakeRequest({ body: {} }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    service.request.mockResolvedValue(PublicUsername.request(user.id, "smile_doc", NOW));
    const saved = fakeResponse();
    await controller.requestUsername(fakeRequest({ body: { username: "smile_doc" } }), saved.res, testContext);
    expect(service.request).toHaveBeenCalledWith(user, "smile_doc", expect.anything());
    expect(saved.result.body).toMatchObject({ data: { username: "smile_doc", state: "PENDING", approvedUsername: null } });
  });

  it("keeps reviews for verification staff", async () => {
    signInAs();
    await expect(controller.listUsernameReviews(fakeRequest({ query: {} }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ForbiddenError);
    const admin = signInAs(buildStaff(["VERIFICATION_ADMIN"]));
    await expect(controller.reviewUsername(fakeRequest({ query: { id: ID }, body: { decision: "REJECTED" } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    const record = PublicUsername.request(ID, "smile_doc", NOW);
    record.review("APPROVED", admin.id, NOW);
    service.review.mockResolvedValue(record);
    const { res, result } = fakeResponse();
    await controller.reviewUsername(fakeRequest({ query: { id: ID }, body: { decision: "APPROVED" } }), res, testContext);
    expect(service.review).toHaveBeenCalledWith(admin, ID, "APPROVED", null, expect.anything());
    expect(result.body).toMatchObject({ data: { state: "APPROVED", approvedUsername: "smile_doc" } });
  });
});
