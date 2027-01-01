import { describe, expect, it } from "vitest";
import { AdminUserResponse, toAdminUserResponse } from "@/modules/identity/dtos/admin-users.dto";
import { MeResponse, toMeResponse } from "@/modules/identity/dtos/users.dto";
import { buildStaff, buildUser } from "../../helpers/users";

describe("toMeResponse", () => {
  it("returns the documented fields for a dentist", () => {
    const response = toMeResponse(buildUser({ accountType: "DENTIST", verificationStatus: "VERIFIED" }));
    expect(MeResponse.parse(response)).toEqual(response);
    expect(Object.keys(response).sort()).toEqual(
      [
        "accountType",
        "createdAt",
        "email",
        "emailVerified",
        "firstName",
        "id",
        "image",
        "lastLoginAt",
        "lastName",
        "limitedAccess",
        "locale",
        "name",
        "nameLatin",
        "nameLatinShown",
        "permissions",
        "professionallyVerified",
        "staffRoles",
        "status",
        "verificationStatus",
      ].sort(),
    );
    expect(response.professionallyVerified).toBe(true);
    expect(response.permissions).toEqual([]);
  });

  it("shows staff roles and permissions so the admin panel can build its menus", () => {
    const response = toMeResponse(buildStaff(["VERIFICATION_ADMIN"]));
    expect(response.accountType).toBeNull();
    expect(response.staffRoles).toEqual(["VERIFICATION_ADMIN"]);
    expect(response.permissions).toEqual(["users.read", "verification.review"]);
  });

  it("flags limited access for a PENDING user", () => {
    expect(toMeResponse(buildUser({ status: "PENDING" })).limitedAccess).toBe(true);
  });
});

describe("toAdminUserResponse", () => {
  it("matches its schema and never includes credentials", () => {
    const response = toAdminUserResponse(buildStaff(["ADMIN"]));
    expect(AdminUserResponse.parse(response)).toEqual(response);
    expect(response.staffRoles).toEqual([{ role: "ADMIN", grantedAt: "2026-01-01T10:00:00.000Z" }]);
    expect(JSON.stringify(response)).not.toMatch(/password|token/i);
  });
});
