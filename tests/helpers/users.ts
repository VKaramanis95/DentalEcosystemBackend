import { User, type PlatformRole, type UserProps } from "@/modules/identity/models/user.model";

const NOW = new Date("2026-01-01T10:00:00.000Z");

/** Builds a User model for unit tests. Override only what the test cares about. */
export function buildUser(overrides: Partial<UserProps> = {}): User {
  return User.fromPersistence({
    id: "11111111-1111-4111-8111-111111111111",
    name: "Maria Papadopoulou",
    firstName: "Maria",
    lastName: "Papadopoulou",
    email: "maria@example.com",
    emailVerified: true,
    image: null,
    accountType: "PATIENT",
    verificationStatus: "NOT_REQUIRED",
    status: "ACTIVE",
    lastLoginAt: null,
    closureRequestedAt: null,
    closedAt: null,
    staffRoles: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  });
}

/** An internal staff member (no account type) holding the given roles. */
export function buildStaff(roles: PlatformRole[], overrides: Partial<UserProps> = {}): User {
  return buildUser({
    id: "99999999-9999-4999-8999-999999999999",
    name: "Staff Member",
    email: "staff@example.com",
    accountType: null,
    staffRoles: roles.map((role) => ({ role, grantedAt: NOW })),
    ...overrides,
  });
}
