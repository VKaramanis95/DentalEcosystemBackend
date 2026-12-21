import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/platform/errors/app.errors";
import { requireAccountType, requirePermission } from "@/modules/identity/middleware/require-permission";
import { buildStaff, buildUser } from "../../helpers/users";

describe("requirePermission / requireAccountType", () => {
  it("needs every listed permission", () => {
    const staff = buildStaff(["VERIFICATION_ADMIN"]);
    expect(() => requirePermission(staff, "users.read", "verification.review")).not.toThrow();
    expect(() => requirePermission(staff, "users.read", "users.manage")).toThrow(ForbiddenError);
  });

  it("checks the account type and rejects staff without one", () => {
    expect(() => requireAccountType(buildUser({ accountType: "DENTIST" }), "DENTIST")).not.toThrow();
    expect(() => requireAccountType(buildUser({ accountType: "PATIENT" }), "DENTIST")).toThrow(ForbiddenError);
    expect(() => requireAccountType(buildStaff(["ADMIN"]), "DENTIST")).toThrow(ForbiddenError);
  });
});
