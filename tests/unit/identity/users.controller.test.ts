import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthorizedError } from "@/platform/errors/app.errors";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildStaff, buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));

const { getMe } = await import("@/modules/identity/controllers/users.controller");

describe("users.controller getMe", () => {
  beforeEach(() => {
    requireAuth.mockReset();
  });

  it("returns the signed-in user's response DTO and allows limited access", async () => {
    requireAuth.mockResolvedValue({ session: { userId: "u" }, user: buildUser({ status: "PENDING" }) });
    const { res, result } = fakeResponse();

    await getMe(fakeRequest(), res, testContext);

    expect(requireAuth).toHaveBeenCalledWith(expect.anything(), { allowLimitedAccess: true });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ data: expect.objectContaining({ email: "maria@example.com", limitedAccess: true }) });
    expect(JSON.stringify(result.body)).not.toMatch(/password|token/i);
  });

  it("includes permissions for staff", async () => {
    requireAuth.mockResolvedValue({ session: { userId: "s" }, user: buildStaff(["SUPPORT_ADMIN"]) });
    const { res, result } = fakeResponse();
    await getMe(fakeRequest(), res, testContext);
    expect(result.body).toEqual({ data: expect.objectContaining({ permissions: ["users.read", "support.manage"] }) });
  });

  it("propagates 401 without a session", async () => {
    requireAuth.mockRejectedValue(new UnauthorizedError());
    const { res } = fakeResponse();
    await expect(getMe(fakeRequest(), res, testContext)).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
