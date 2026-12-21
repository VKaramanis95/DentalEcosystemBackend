import { describe, expect, it } from "vitest";
import { PERMISSIONS, ROLE_PERMISSIONS, permissionsFor } from "@/modules/identity/policies/permissions";

describe("role permissions (same table as the NestJS backend)", () => {
  it("gives SUPER_ADMIN every permission", () => {
    expect([...ROLE_PERMISSIONS.SUPER_ADMIN].sort()).toEqual([...PERMISSIONS].sort());
  });

  it("matches the NestJS table for the other roles", () => {
    expect([...ROLE_PERMISSIONS.ADMIN].sort()).toEqual(
      ["catalogue.manage", "support.manage", "users.manage", "users.read", "verification.review"].sort(),
    );
    expect(ROLE_PERMISSIONS.VERIFICATION_ADMIN).toEqual(["users.read", "verification.review"]);
    expect(ROLE_PERMISSIONS.CATALOGUE_ADMIN).toEqual(["catalogue.manage"]);
    expect(ROLE_PERMISSIONS.SUPPORT_ADMIN).toEqual(["users.read", "support.manage"]);
  });

  it("returns nothing for no roles", () => {
    expect(permissionsFor([])).toEqual([]);
  });
});
