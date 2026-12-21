import { describe, expect, it } from "vitest";
import {
  CannotChangeVerificationError,
  InvalidUserStatusTransitionError,
  UserCannotSignInError,
  UserStatusUnchangedError,
} from "@/modules/identity/errors/users.errors";
import { USER_STATUSES, User, type UserStatus } from "@/modules/identity/models/user.model";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2026-02-02T08:30:00.000Z");

describe("User.initialStateFor", () => {
  it("starts a patient as PENDING with no licence review when email confirmation is required", () => {
    expect(User.initialStateFor("PATIENT")).toEqual({ status: "PENDING", verificationStatus: "NOT_REQUIRED" });
  });

  it("starts ACTIVE when email confirmation is not required, but keeps the licence review pending", () => {
    expect(User.initialStateFor("PATIENT", { requireEmailVerification: false })).toEqual({
      status: "ACTIVE",
      verificationStatus: "NOT_REQUIRED",
    });
    expect(User.initialStateFor("DENTIST", { requireEmailVerification: false })).toEqual({
      status: "ACTIVE",
      verificationStatus: "PENDING",
    });
  });

  it.each(["DENTIST", "DENTAL_TECHNICIAN"] as const)("puts %s licence review PENDING", (type) => {
    expect(User.initialStateFor(type).verificationStatus).toBe("PENDING");
  });

  it.each(["PATIENT", "DENTAL_SERVICES", "DENTAL_BUSINESS"] as const)("does not need licence review for %s", (type) => {
    expect(User.initialStateFor(type).verificationStatus).toBe("NOT_REQUIRED");
  });
});

describe("sign-in and limited access (NestJS rules)", () => {
  it.each(["PENDING", "ACTIVE", "RESTRICTED"] as const)("lets %s sign in", (status) => {
    const user = buildUser({ status });
    expect(user.canSignIn()).toBe(true);
    expect(() => user.assertCanSignIn()).not.toThrow();
  });

  it.each(["SUSPENDED", "CLOSURE_PENDING", "CLOSED", "ANONYMIZED"] as const)("blocks %s", (status) => {
    const user = buildUser({ status });
    expect(user.canSignIn()).toBe(false);
    expect(() => user.assertCanSignIn()).toThrow(UserCannotSignInError);
  });

  it("gives a specific error code for each blocked status", () => {
    const code = (status: UserStatus) => {
      try {
        buildUser({ status }).assertCanSignIn();
      } catch (error) {
        return (error as UserCannotSignInError).code;
      }
      return "";
    };
    expect(code("SUSPENDED")).toBe("ACCOUNT_SUSPENDED");
    expect(code("CLOSURE_PENDING")).toBe("ACCOUNT_CLOSURE_PENDING");
    expect(code("CLOSED")).toBe("ACCOUNT_CLOSED");
    expect(code("ANONYMIZED")).toBe("ACCOUNT_CLOSED");
  });

  it("gives specific messages for blocked statuses", () => {
    const message = (status: UserStatus) => {
      try {
        buildUser({ status }).assertCanSignIn();
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    };
    expect(message("SUSPENDED")).toBe("Account is suspended.");
    expect(message("CLOSURE_PENDING")).toBe("Account closure is in progress.");
    expect(message("CLOSED")).toBe("Account is closed.");
    expect(message("ANONYMIZED")).toBe("Account is closed.");
  });

  it("allows PENDING to sign in even without a confirmed email", () => {
    expect(buildUser({ status: "PENDING", emailVerified: false }).canSignIn()).toBe(true);
  });

  it.each(["PENDING", "RESTRICTED"] as const)("gives %s limited access", (status) => {
    expect(buildUser({ status }).hasLimitedAccess()).toBe(true);
  });

  it("gives ACTIVE full access", () => {
    expect(buildUser({ status: "ACTIVE" }).hasLimitedAccess()).toBe(false);
  });
});

describe("User.recordLogin", () => {
  it("sets lastLoginAt", () => {
    const user = buildUser();
    user.recordLogin(NOW);
    expect(user.lastLoginAt).toEqual(NOW);
  });

  it("refuses a suspended user and leaves lastLoginAt unchanged", () => {
    const user = buildUser({ status: "SUSPENDED" });
    expect(() => user.recordLogin(NOW)).toThrow(UserCannotSignInError);
    expect(user.lastLoginAt).toBeNull();
  });
});

describe("User.markEmailVerified", () => {
  it("moves PENDING to ACTIVE", () => {
    const user = buildUser({ status: "PENDING", emailVerified: false });
    user.markEmailVerified();
    expect(user.emailVerified).toBe(true);
    expect(user.status).toBe("ACTIVE");
  });

  it("keeps a dentist's licence review pending", () => {
    const user = buildUser({ accountType: "DENTIST", status: "PENDING", verificationStatus: "PENDING" });
    user.markEmailVerified();
    expect(user.verificationStatus).toBe("PENDING");
    expect(user.isProfessionallyVerified()).toBe(false);
  });

  it.each(["RESTRICTED", "SUSPENDED"] as const)("does not change a %s account's status", (status) => {
    const user = buildUser({ status, emailVerified: false });
    user.markEmailVerified();
    expect(user.status).toBe(status);
    expect(user.emailVerified).toBe(true);
  });
});

describe("User.changeStatus", () => {
  const allowed: Array<[UserStatus, UserStatus]> = [
    ["PENDING", "ACTIVE"],
    ["PENDING", "SUSPENDED"],
    ["PENDING", "CLOSURE_PENDING"],
    ["ACTIVE", "RESTRICTED"],
    ["ACTIVE", "SUSPENDED"],
    ["ACTIVE", "CLOSURE_PENDING"],
    ["RESTRICTED", "ACTIVE"],
    ["RESTRICTED", "SUSPENDED"],
    ["RESTRICTED", "CLOSURE_PENDING"],
    ["SUSPENDED", "ACTIVE"],
    ["SUSPENDED", "RESTRICTED"],
    ["SUSPENDED", "CLOSURE_PENDING"],
    ["CLOSURE_PENDING", "ACTIVE"],
    ["CLOSURE_PENDING", "CLOSED"],
  ];

  it.each(allowed)("allows %s -> %s", (from, to) => {
    const user = buildUser({ status: from });
    user.changeStatus(to, NOW);
    expect(user.status).toBe(to);
  });

  const allowedSet = new Set(allowed.map(([from, to]) => `${from}>${to}`));
  const forbidden = USER_STATUSES.flatMap((from) =>
    USER_STATUSES.filter((to) => to !== from && !allowedSet.has(`${from}>${to}`)).map((to) => [from, to] as const),
  );

  it.each(forbidden)("rejects %s -> %s", (from, to) => {
    const user = buildUser({ status: from });
    expect(() => user.changeStatus(to, NOW)).toThrow(InvalidUserStatusTransitionError);
    expect(user.status).toBe(from);
  });

  it("rejects setting the same status", () => {
    expect(() => buildUser({ status: "ACTIVE" }).changeStatus("ACTIVE", NOW)).toThrow(UserStatusUnchangedError);
  });

  it("sets closureRequestedAt when closure is requested and clears it when cancelled", () => {
    const user = buildUser({ status: "ACTIVE" });
    user.changeStatus("CLOSURE_PENDING", NOW);
    expect(user.closureRequestedAt).toEqual(NOW);
    user.changeStatus("ACTIVE", NOW);
    expect(user.closureRequestedAt).toBeNull();
  });

  it("sets closedAt when closed", () => {
    const user = buildUser({ status: "CLOSURE_PENDING", closureRequestedAt: NOW });
    user.changeStatus("CLOSED", NOW);
    expect(user.closedAt).toEqual(NOW);
  });

  it("returns whether the user can still sign in", () => {
    expect(buildUser({ status: "ACTIVE" }).changeStatus("RESTRICTED", NOW)).toBe(true);
    expect(buildUser({ status: "ACTIVE" }).changeStatus("SUSPENDED", NOW)).toBe(false);
  });
});

describe("licence verification", () => {
  it.each(["DENTIST", "DENTAL_TECHNICIAN"] as const)("can be set for %s", (accountType) => {
    const user = buildUser({ accountType, verificationStatus: "PENDING" });
    user.setVerificationStatus("VERIFIED");
    expect(user.isProfessionallyVerified()).toBe(true);
  });

  it.each(["PATIENT", "DENTAL_SERVICES", "DENTAL_BUSINESS", null] as const)("cannot be set for %s", (accountType) => {
    expect(() => buildUser({ accountType }).setVerificationStatus("VERIFIED")).toThrow(CannotChangeVerificationError);
  });

  it("is not professionally verified when rejected", () => {
    expect(buildUser({ accountType: "DENTIST", verificationStatus: "REJECTED" }).isProfessionallyVerified()).toBe(false);
  });
});

describe("staff roles and permissions", () => {
  it("treats a user with no roles as non-staff with no permissions", () => {
    const user = buildUser();
    expect(user.isStaff()).toBe(false);
    expect(user.permissions()).toEqual([]);
  });

  it("combines the permissions of several roles without duplicates", () => {
    const staff = buildStaff(["VERIFICATION_ADMIN", "SUPPORT_ADMIN"]);
    expect(staff.isStaff()).toBe(true);
    expect(staff.permissions().sort()).toEqual(["support.manage", "users.read", "verification.review"]);
  });

  it("gives SUPER_ADMIN every permission including staff.manage", () => {
    expect(buildStaff(["SUPER_ADMIN"]).hasPermission("staff.manage")).toBe(true);
  });

  it("does not give ADMIN staff.manage", () => {
    expect(buildStaff(["ADMIN"]).hasPermission("staff.manage")).toBe(false);
  });

  it("returns copies from toSnapshot so outside code cannot change the model", () => {
    const user = buildStaff(["ADMIN"]);
    const snapshot = user.toSnapshot() as { status: string; staffRoles: unknown[] };
    snapshot.status = "CLOSED";
    snapshot.staffRoles.length = 0;
    expect(user.status).toBe("ACTIVE");
    expect(user.staffRoles).toEqual(["ADMIN"]);
  });
});
