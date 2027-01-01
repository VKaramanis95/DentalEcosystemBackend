import { beforeEach, describe, expect, it } from "vitest";
import { InvalidAccountTypeError, InvalidNameError, UserCannotSignInError, UserNotFoundError } from "@/modules/identity/errors/users.errors";
import { UsersService } from "@/modules/identity/services/users.service";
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

    it("starts ACTIVE when the service is set to not require email confirmation", () => {
      const relaxed = new UsersService({
        users: repo,
        audit,
        runInTransaction: tx.run,
        requireEmailVerification: false,
      });
      expect(relaxed.initialStateForSignUp("PATIENT").status).toBe("ACTIVE");
    });

    it.each(["SUPER_ADMIN", "", null, undefined, 42, "dentist"])("rejects an invalid account type (%s)", (value) => {
      expect(() => service.initialStateForSignUp(value)).toThrow(InvalidAccountTypeError);
    });
  });

  describe("prepareSignUp", () => {
    it("builds name from first and last name, trimming extra spaces", () => {
      const result = service.prepareSignUp({ accountType: "PATIENT", firstName: "  Maria  ", lastName: "Papa   Dopoulou " });
      expect(result).toMatchObject({
        accountType: "PATIENT",
        firstName: "Maria",
        lastName: "Papa Dopoulou",
        name: "Maria Papa Dopoulou",
        status: "PENDING",
        locale: "el",
      });
      // The website's language at sign-up (29 Dec 2026); anything unknown means Greek.
      expect(service.prepareSignUp({ accountType: "PATIENT", firstName: "A", lastName: "B", locale: "en" }).locale).toBe("en");
      expect(service.prepareSignUp({ accountType: "PATIENT", firstName: "A", lastName: "B", locale: "fr" }).locale).toBe("el");
    });

    it.each([
      [undefined, "Papadopoulou"],
      ["Maria", undefined],
      ["   ", "Papadopoulou"],
      ["Maria", ""],
      ["x".repeat(81), "Papadopoulou"],
      [42, "Papadopoulou"],
    ])("rejects first name %s / last name %s", (firstName, lastName) => {
      expect(() => service.prepareSignUp({ accountType: "PATIENT", firstName, lastName })).toThrow(InvalidNameError);
    });

    it("still rejects an invalid account type", () => {
      expect(() => service.prepareSignUp({ accountType: "SUPER_ADMIN", firstName: "A", lastName: "B" })).toThrow(
        InvalidAccountTypeError,
      );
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

  describe("password reset", () => {
    it.each(["ACTIVE", "PENDING", "RESTRICTED"] as const)("sends the reset email to a %s user", async (status) => {
      repo.add(buildUser({ status }));
      await expect(service.shouldSendPasswordReset(buildUser().id)).resolves.toBe(true);
    });

    it.each(["SUSPENDED", "CLOSURE_PENDING", "CLOSED", "ANONYMIZED"] as const)(
      "sends no reset email to a %s user",
      async (status) => {
        repo.add(buildUser({ status }));
        await expect(service.shouldSendPasswordReset(buildUser().id)).resolves.toBe(false);
      },
    );

    it("sends no reset email for an unknown user", async () => {
      await expect(service.shouldSendPasswordReset("missing")).resolves.toBe(false);
    });

    it("records the password reset in the audit log", async () => {
      await service.onPasswordReset("user-1", { ipAddress: "10.0.0.1", userAgent: "test" });
      expect(audit.entries).toEqual([
        expect.objectContaining({
          action: "auth.password_reset",
          entityType: "user",
          entityId: "user-1",
          actorUserId: "user-1",
          ipAddress: "10.0.0.1",
        }),
      ]);
    });
  });

  it("records a password change in the audit log", async () => {
    await service.onPasswordChanged("user-1", { ipAddress: "10.0.0.2" });
    expect(audit.entries).toEqual([
      expect.objectContaining({ action: "auth.password_changed", entityId: "user-1", actorUserId: "user-1", ipAddress: "10.0.0.2" }),
    ]);
  });

  it("lets a patient correct their name and rebuilds `name`; professionals cannot", async () => {
    const patient = buildUser({ accountType: "PATIENT", firstName: "Nikos", lastName: "Old", name: "Nikos Old" });
    repo.add(patient);
    const renamed = await service.renameMe(patient.id, "Νίκος", "Παπαδόπουλος", { ipAddress: "1.1.1.1" });
    expect([renamed.firstName, renamed.lastName, renamed.name]).toEqual(["Νίκος", "Παπαδόπουλος", "Νίκος Παπαδόπουλος"]);
    expect(audit.entries.at(-1)).toMatchObject({ action: "users.renamed", metadata: { before: "Nikos Old", after: "Νίκος Παπαδόπουλος" } });
    // The Latin form for the English website: kept when left out, set when given, cleared when empty.
    expect(renamed.nameLatin).toBeNull();
    // The language the user reads the platform in (29 Dec 2026).
    expect((await service.setMyLocale(patient.id, "en")).locale).toBe("en");
    expect((await service.setMyLocale(patient.id, "en")).locale).toBe("en");
    expect((await service.renameMe(patient.id, "Νίκος", "Παπαδόπουλος", {}, "  Nick   Papadopoulos ")).nameLatin).toBe("Nick Papadopoulos");
    expect((await service.renameMe(patient.id, "Νίκος", "Παπαδόπουλος", {})).nameLatin).toBe("Nick Papadopoulos");
    expect((await service.renameMe(patient.id, "Νίκος", "Παπαδόπουλος", {}, "")).nameLatin).toBeNull();
    const dentist = buildUser({ id: "d-1", accountType: "DENTIST", verificationStatus: "VERIFIED" });
    repo.add(dentist);
    await expect(service.renameMe(dentist.id, "A", "B")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("getMe throws 404 for an unknown user", async () => {
    await expect(service.getMe("missing")).rejects.toBeInstanceOf(UserNotFoundError);
  });
});
