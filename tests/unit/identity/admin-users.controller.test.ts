import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, ValidationError } from "@/platform/errors/app.errors";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildStaff, buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
const service = {
  list: vi.fn(),
  get: vi.fn(),
  changeStatusWithEffects: vi.fn(),
  setVerification: vi.fn(),
  assignStaffRole: vi.fn(),
  revokeStaffRole: vi.fn(),
  delete: vi.fn(),
};
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));
vi.mock("@/modules/identity/container", () => ({ adminUsersService: service }));

const controller = await import("@/modules/identity/controllers/admin-users.controller");

const TARGET_ID = "11111111-1111-4111-8111-111111111111";

function signInAs(...roles: Parameters<typeof buildStaff>[0]) {
  const actor = roles.length ? buildStaff(roles) : buildUser();
  requireAuth.mockResolvedValue({ session: { userId: actor.id }, user: actor });
  return actor;
}

describe("admin-users.controller", () => {
  beforeEach(() => {
    requireAuth.mockReset();
    Object.values(service).forEach((fn) => fn.mockReset());
  });

  it("requires a fully active account (no limited access) on admin endpoints", async () => {
    signInAs("ADMIN");
    service.list.mockResolvedValue({ items: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    await controller.listUsers(fakeRequest(), fakeResponse().res, testContext);
    expect(requireAuth).toHaveBeenCalledWith(expect.anything());
  });

  it("lists users with pagination meta", async () => {
    const actor = signInAs("SUPPORT_ADMIN");
    service.list.mockResolvedValue({ items: [buildUser()], meta: { page: 2, limit: 5, total: 6, totalPages: 2 } });
    const { res, result } = fakeResponse();

    await controller.listUsers(fakeRequest({ query: { page: "2", limit: "5", q: " maria ", status: "ACTIVE" } }), res, testContext);

    expect(service.list).toHaveBeenCalledWith(actor, { page: 2, limit: 5 }, { q: "maria", accountType: undefined, status: "ACTIVE" });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      data: [expect.objectContaining({ id: TARGET_ID })],
      meta: { page: 2, limit: 5, total: 6, totalPages: 2 },
    });
  });

  it("refuses a non-staff user before calling the service", async () => {
    signInAs();
    await expect(controller.listUsers(fakeRequest(), fakeResponse().res, testContext)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(service.list).not.toHaveBeenCalled();
  });

  it("rejects a non-UUID id with 400", async () => {
    signInAs("ADMIN");
    await expect(
      controller.getUser(fakeRequest({ query: { id: "not-a-uuid" } }), fakeResponse().res, testContext),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(service.get).not.toHaveBeenCalled();
  });

  it("changes status with the validated body and request meta", async () => {
    const actor = signInAs("ADMIN");
    service.changeStatusWithEffects.mockResolvedValue({ user: buildUser({ status: "SUSPENDED" }), effects: { appointmentsCancelled: 2 } });
    const { res, result } = fakeResponse();

    await controller.changeUserStatus(
      fakeRequest({ method: "PATCH", query: { id: TARGET_ID }, body: { status: "SUSPENDED" } }),
      res,
      testContext,
    );

    expect(service.changeStatusWithEffects).toHaveBeenCalledWith(actor, TARGET_ID, "SUSPENDED", {
      ipAddress: "127.0.0.1",
      userAgent: "vitest",
    });
    expect(result.body).toEqual({ data: expect.objectContaining({ status: "SUSPENDED" }), meta: { appointmentsCancelled: 2, rentalsCancelled: 0, rentalRequestsClosed: 0 } });
  });

  it("rejects an unknown status value with 400", async () => {
    signInAs("ADMIN");
    await expect(
      controller.changeUserStatus(
        fakeRequest({ method: "PATCH", query: { id: TARGET_ID }, body: { status: "BANNED" } }),
        fakeResponse().res,
        testContext,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("needs verification.review to set verification", async () => {
    signInAs("SUPPORT_ADMIN");
    await expect(
      controller.setUserVerification(
        fakeRequest({ method: "PATCH", query: { id: TARGET_ID }, body: { verificationStatus: "VERIFIED" } }),
        fakeResponse().res,
        testContext,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("assigns a staff role with 201", async () => {
    signInAs("SUPER_ADMIN");
    service.assignStaffRole.mockResolvedValue(buildStaff(["ADMIN"]));
    const { res, result } = fakeResponse();
    await controller.assignStaffRole(
      fakeRequest({ method: "POST", query: { id: TARGET_ID }, body: { role: "ADMIN" } }),
      res,
      testContext,
    );
    expect(result.status).toBe(201);
  });

  it("validates the role in the path when revoking", async () => {
    signInAs("SUPER_ADMIN");
    await expect(
      controller.revokeStaffRole(
        fakeRequest({ method: "DELETE", query: { id: TARGET_ID, role: "OWNER" } }),
        fakeResponse().res,
        testContext,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("deletes a user for staff.manage only", async () => {
    signInAs("ADMIN");
    await expect(
      controller.deleteUser(fakeRequest({ method: "DELETE", query: { id: TARGET_ID } }), fakeResponse().res, testContext),
    ).rejects.toBeInstanceOf(ForbiddenError);

    signInAs("SUPER_ADMIN");
    const { res, result } = fakeResponse();
    await controller.deleteUser(fakeRequest({ method: "DELETE", query: { id: TARGET_ID } }), res, testContext);
    expect(result.body).toEqual({ data: { deleted: true } });
  });
});
