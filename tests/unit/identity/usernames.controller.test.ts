import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/platform/errors/app.errors";
import { PublicUsername } from "@/modules/identity/models/username.model";
import { fakeRequest, fakeResponse, testContext } from "../../helpers/http";
import { buildUser } from "../../helpers/users";

const requireAuth = vi.fn();
const service = { getMine: vi.fn(), request: vi.fn() };
vi.mock("@/modules/identity/middleware/require-auth", () => ({ requireAuth: (...args: unknown[]) => requireAuth(...args) }));
vi.mock("@/modules/identity/container", () => ({ usernamesService: service }));

const controller = await import("@/modules/identity/controllers/usernames.controller");
const NOW = new Date("2026-12-19T10:00:00.000Z");

function signInAs(user = buildUser({ accountType: "DENTIST" })) {
  requireAuth.mockResolvedValue({ session: { userId: user.id }, user });
  return user;
}

describe("usernames.controller", () => {
  beforeEach(() => {
    requireAuth.mockReset();
    Object.values(service).forEach((fn) => fn.mockReset());
  });

  it("returns null before the first username, then the username (public at once)", async () => {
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
    expect(saved.result.body).toMatchObject({ data: { username: "smile_doc", state: "APPROVED", approvedUsername: "smile_doc" } });
  });
});
