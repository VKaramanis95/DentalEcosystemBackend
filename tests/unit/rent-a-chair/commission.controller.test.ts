import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, ValidationError } from "@/platform/errors/app.errors";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildStaff, buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
const service = { current: vi.fn(), history: vi.fn(), set: vi.fn() };
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));
vi.mock("@/modules/rent-a-chair/container", () => ({ commissionService: service }));

const controller = await import("@/modules/rent-a-chair/controllers/commission.controller");
const NOW = new Date("2027-01-10T10:00:00.000Z");
const RATE = { id: "00000000-0000-4000-8000-000000000001", basisPoints: 1250, effectiveFrom: NOW, setById: "x", note: "launch" };

function signInAs(user: ReturnType<typeof buildUser>) {
  requireAuth.mockResolvedValue({ session: { userId: user.id }, user });
  return user;
}

describe("commission.controller", () => {
  beforeEach(() => {
    requireAuth.mockReset();
    Object.values(service).forEach((fn) => fn.mockReset());
  });

  it("shows any signed-in user the rate now", async () => {
    signInAs(buildUser({ accountType: "DENTIST", verificationStatus: "VERIFIED" }));
    service.current.mockResolvedValue(RATE);
    const { res, result } = fakeResponse();
    await controller.getCommission(fakeRequest({}), res, testContext);
    expect(result.body).toEqual({ data: { id: RATE.id, percent: 12.5, basisPoints: 1250, effectiveFrom: NOW.toISOString(), note: "launch" } });
  });

  it("lets only finance admins change it or read the history", async () => {
    signInAs(buildStaff(["ADMIN"]));
    await expect(controller.setCommission(fakeRequest({ body: { percent: 12 } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(controller.getCommissionHistory(fakeRequest({}), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ForbiddenError);
    expect(service.set).not.toHaveBeenCalled();

    const admin = signInAs(buildStaff(["SUPER_ADMIN"]));
    await expect(controller.setCommission(fakeRequest({ body: { percent: 60 } }), fakeResponse().res, testContext)).rejects.toBeInstanceOf(ValidationError);
    service.set.mockResolvedValue(RATE);
    const { res, result } = fakeResponse();
    await controller.setCommission(fakeRequest({ body: { percent: 12.5, note: "launch" } }), res, testContext);
    expect(service.set).toHaveBeenCalledWith(admin, 1250, "launch", expect.anything());
    expect(result.status).toBe(200);
  });
});
