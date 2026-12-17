import { beforeEach, describe, expect, it } from "vitest";
import { InvalidAccountTypeError, UserCannotSignInError, UserNotFoundError } from "@/errors/users.errors";
import { UsersService } from "@/services/users.service";
import { FakeAudit, InMemoryUsersRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildUser } from "../../helpers/users";

const NOW = new Date("2026-03-03T09:00:00.000Z");

describe("UsersService", () => {
  let repo: InMemoryUsersRepository;
  let audit: FakeAudit;
  let tx: ReturnType<typeof fakeTransactionRunner>;
  let service: UsersService;

  beforeEach(() => {
    repo = new InMemoryUsersRepository();
    audit = new FakeAudit();
    tx = fakeTransactionRunner();
    service = new UsersService({ users: repo, audit, clock: { now: () => NOW }, runInTransaction: tx.run });
  });

  describe("initialStateForSignUp", () => {
    it("returns server-owned fields for a valid account type", () => {
      expect(service.initialStateForSignUp("DENTIST")).toEqual({
        accountType: "DENTIST",
        status: "PENDING",
        verificationStatus: "PENDING",
      });
    });

    it.each(["SUPER_ADMIN", "", null, undefined, 42, "dentist"])("rejects an invalid account type (%s)", (value) => {
      expect(() => service.initialStateForSignUp(value)).toThrow(InvalidAccountTypeError);
    });
  });

  it("audits a sign-up with the account type", async () => {
    await service.recordSignUp("u9", "PATIENT", { ipAddress: "1.2.3.4" });
    expect(audit.entries).toEqual([
      expect.objectContaining({ action: "auth.sign_up", entityId: "u9", metadata: { accountType: "PATIENT" } }),
    ]);
  });

  describe("assertCanStartSession", () => {
    it.each(["PENDING", "ACTIVE", "RESTRICTED"] as const)("allows %s", async (status) => {
      repo.add(buildUser({ status }));
      await expect(service.assertCanStartSession(buildUser().id)).resolves.toBeUndefined();
    });

    it("rejects SUSPENDED", async () => {
      repo.add(buildUser({ status: "SUSPENDED" }));
      await expect(service.assertCanStartSession(buildUser().id)).rejects.toBeInstanceOf(UserCannotSignInError);
    });

    it("rejects an unknown user", async () => {
      await expect(service.assertCanStartSession("missing")).rejects.toBeInstanceOf(UserNotFoundError);
    });
  });

  describe("onLogin", () => {
    it("records the login time, saves and audits in one transaction", async () => {
      repo.add(buildUser());
      const user = await service.onLogin(buildUser().id, { ipAddress: "1.2.3.4", userAgent: "Flutter" });
      expect(user.lastLoginAt).toEqual(NOW);
      expect(repo.saved).toHaveLength(1);
      expect(tx.count()).toBe(1);
      expect(audit.entries).toEqual([
        expect.objectContaining({ action: "auth.login", ipAddress: "1.2.3.4", userAgent: "Flutter" }),
      ]);
    });

    it("does not save or audit when the user may not sign in", async () => {
      repo.add(buildUser({ status: "CLOSED" }));
      await expect(service.onLogin(buildUser().id)).rejects.toBeInstanceOf(UserCannotSignInError);
      expect(repo.saved).toHaveLength(0);
      expect(audit.entries).toHaveLength(0);
    });
  });

  it("activates a PENDING user on email verification and audits it", async () => {
    repo.add(buildUser({ status: "PENDING", emailVerified: false }));
    const user = await service.onEmailVerified(buildUser().id);
    expect(user.status).toBe("ACTIVE");
    expect(audit.entries[0]).toEqual(
      expect.objectContaining({
        action: "auth.email_verified",
        metadata: { statusBefore: "PENDING", statusAfter: "ACTIVE" },
      }),
    );
  });

  describe("loadSignedInUser", () => {
    it("returns a RESTRICTED user (limited access is decided by the middleware)", async () => {
      repo.add(buildUser({ status: "RESTRICTED" }));
      await expect(service.loadSignedInUser(buildUser().id)).resolves.toMatchObject({ status: "RESTRICTED" });
    });

    it("rejects a user suspended after signing in", async () => {
      repo.add(buildUser({ status: "SUSPENDED" }));
      await expect(service.loadSignedInUser(buildUser().id)).rejects.toBeInstanceOf(UserCannotSignInError);
    });
  });

  it("getMe throws 404 for an unknown user", async () => {
    await expect(service.getMe("missing")).rejects.toBeInstanceOf(UserNotFoundError);
  });
});
