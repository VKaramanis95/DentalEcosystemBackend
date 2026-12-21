import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/platform/errors/app.errors";
import { CannotChangeOwnStatusError, CannotRemoveOwnSuperAdminError } from "@/modules/identity/errors/users.errors";
import { assertCanChangeStatus, assertCanRevokeRole, assertHasPermission } from "@/modules/identity/policies/users.policy";
import { buildStaff, buildUser } from "../../helpers/users";

describe("users policy", () => {
  it("checks a single permission", () => {
    expect(() => assertHasPermission(buildStaff(["SUPPORT_ADMIN"]), "users.read")).not.toThrow();
    expect(() => assertHasPermission(buildStaff(["SUPPORT_ADMIN"]), "users.manage")).toThrow(ForbiddenError);
    expect(() => assertHasPermission(buildUser(), "users.read")).toThrow(ForbiddenError);
  });

  it("stops staff changing their own status", () => {
    const admin = buildStaff(["SUPER_ADMIN"]);
    expect(() => assertCanChangeStatus(admin, admin)).toThrow(CannotChangeOwnStatusError);
  });

  it("lets an ADMIN change a normal user but not a staff account", () => {
    const admin = buildStaff(["ADMIN"]);
    const otherStaff = buildStaff(["SUPPORT_ADMIN"], { id: "22222222-2222-4222-8222-222222222222" });
    expect(() => assertCanChangeStatus(admin, buildUser())).not.toThrow();
    expect(() => assertCanChangeStatus(admin, otherStaff)).toThrow(ForbiddenError);
  });

  it("lets a SUPER_ADMIN change another staff account", () => {
    const superAdmin = buildStaff(["SUPER_ADMIN"]);
    const otherStaff = buildStaff(["ADMIN"], { id: "22222222-2222-4222-8222-222222222222" });
    expect(() => assertCanChangeStatus(superAdmin, otherStaff)).not.toThrow();
  });

  it("stops a super admin removing their own SUPER_ADMIN role, but allows other roles", () => {
    const superAdmin = buildStaff(["SUPER_ADMIN", "SUPPORT_ADMIN"]);
    expect(() => assertCanRevokeRole(superAdmin, superAdmin.id, "SUPER_ADMIN")).toThrow(CannotRemoveOwnSuperAdminError);
    expect(() => assertCanRevokeRole(superAdmin, superAdmin.id, "SUPPORT_ADMIN")).not.toThrow();
    expect(() => assertCanRevokeRole(superAdmin, "someone-else", "SUPER_ADMIN")).not.toThrow();
  });
});
