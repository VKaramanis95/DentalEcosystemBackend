import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthorizedError } from "@/platform/errors/app.errors";
import { LimitedAccessError, UserCannotSignInError } from "@/modules/identity/errors/users.errors";
import { fakeRequest } from "../../helpers/http";
import { buildUser } from "../../helpers/users";

const getSession = vi.fn();
const loadSignedInUser = vi.fn();
vi.mock("@/modules/identity/config/auth", () => ({ auth: { api: { getSession: (...args: unknown[]) => getSession(...args) } } }));
vi.mock("@/modules/identity/container", () => ({ usersService: { loadSignedInUser: (...args: unknown[]) => loadSignedInUser(...args) } }));

const { requireAuth } = await import("@/modules/identity/middleware/require-auth");

const session = { user: { id: "u1" }, session: { id: "s1", expiresAt: new Date("2030-01-01") } };

describe("requireAuth", () => {
  beforeEach(() => {
    getSession.mockReset();
    loadSignedInUser.mockReset();
  });

  it("returns 401 without a session", async () => {
    getSession.mockResolvedValue(null);
    await expect(requireAuth(fakeRequest())).rejects.toBeInstanceOf(UnauthorizedError);
    expect(loadSignedInUser).not.toHaveBeenCalled();
  });

  it("returns the session and the freshly loaded user", async () => {
    getSession.mockResolvedValue(session);
    loadSignedInUser.mockResolvedValue(buildUser());
    const result = await requireAuth(fakeRequest());
    expect(result.session).toEqual({ userId: "u1", sessionId: "s1", expiresAt: session.session.expiresAt });
    expect(result.user.status).toBe("ACTIVE");
  });

  it("turns a user suspended after sign-in into 401", async () => {
    getSession.mockResolvedValue(session);
    loadSignedInUser.mockRejectedValue(new UserCannotSignInError("SUSPENDED"));
    await expect(requireAuth(fakeRequest())).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("blocks PENDING users from endpoints that need an active account", async () => {
    getSession.mockResolvedValue(session);
    loadSignedInUser.mockResolvedValue(buildUser({ status: "PENDING" }));
    await expect(requireAuth(fakeRequest())).rejects.toBeInstanceOf(LimitedAccessError);
  });

  it("lets PENDING and RESTRICTED through when limited access is allowed", async () => {
    getSession.mockResolvedValue(session);
    loadSignedInUser.mockResolvedValue(buildUser({ status: "RESTRICTED" }));
    await expect(requireAuth(fakeRequest(), { allowLimitedAccess: true })).resolves.toMatchObject({
      user: { status: "RESTRICTED" },
    });
  });
});
