import { beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/platform/errors/app.errors";
import {
  CannotChangeOwnStatusError,
  CannotChangeVerificationError,
  CannotRemoveOwnSuperAdminError,
  InvalidUserStatusTransitionError,
  StaffRoleAlreadyAssignedError,
  StaffRoleNotFoundError,
  UserNotFoundError,
} from "@/modules/identity/errors/users.errors";
import { AdminUsersService } from "@/modules/identity/services/admin-users.service";
import {
  FakeAudit,
  FakeSessionsRepository,
  InMemoryStaffRolesRepository,
  InMemoryUsersRepository,
  fakeTransactionRunner,
} from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2026-04-04T12:00:00.000Z");
const patient = () => buildUser();
const dentist = () =>
  buildUser({ id: "33333333-3333-4333-8333-333333333333", accountType: "DENTIST", verificationStatus: "PENDING" });

describe("AdminUsersService", () => {
  let users: InMemoryUsersRepository;
  let staffRoles: InMemoryStaffRolesRepository;
  let sessions: FakeSessionsRepository;
  let audit: FakeAudit;
  let service: AdminUsersService;

  beforeEach(() => {
    users = new InMemoryUsersRepository();
    staffRoles = new InMemoryStaffRolesRepository();
    sessions = new FakeSessionsRepository();
    audit = new FakeAudit();
    service = new AdminUsersService({
      users,
      staffRoles,
      sessions,
      audit,
      clock: { now: () => NOW },
      runInTransaction: fakeTransactionRunner().run,
    });
  });

  describe("list / get", () => {
    it("lists users with page meta for users.read", async () => {
      users.add(patient(), dentist());
      const result = await service.list(buildStaff(["SUPPORT_ADMIN"]), { page: 1, limit: 1 });
      expect(result.items).toHaveLength(1);
      expect(result.meta).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    });

    it("refuses a non-staff user", async () => {
      await expect(service.list(buildUser(), { page: 1, limit: 20 })).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("finds users by part of the name or email, account type and status", async () => {
      users.add(patient());
      const support = buildStaff(["SUPPORT_ADMIN"]);
      const email = patient().email;
      expect((await service.list(support, { page: 1, limit: 20 }, { q: email.slice(0, 4).toUpperCase() })).items.map((user) => user.id)).toContain(patient().id);
      expect((await service.list(support, { page: 1, limit: 20 }, { q: "zzzz-nobody" })).items).toEqual([]);
      expect((await service.list(support, { page: 1, limit: 20 }, { status: "SUSPENDED" })).items).toEqual([]);
    });

    it("refuses CATALOGUE_ADMIN (no users.read)", async () => {
      users.add(patient());
      await expect(service.get(buildStaff(["CATALOGUE_ADMIN"]), patient().id)).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("returns 404 for an unknown user", async () => {
      await expect(service.get(buildStaff(["ADMIN"]), "missing")).rejects.toBeInstanceOf(UserNotFoundError);
    });
  });

  describe("changeStatus", () => {
    it("suspends a user, revokes their sessions and audits it", async () => {
      users.add(patient());
      const admin = buildStaff(["ADMIN"]);
      const result = await service.changeStatus(admin, patient().id, "SUSPENDED", { ipAddress: "9.9.9.9" });

      expect(result.status).toBe("SUSPENDED");
      expect(sessions.revokedFor).toEqual([patient().id]);
      expect(audit.entries).toEqual([
        expect.objectContaining({
          action: "users.status_changed",
          actorUserId: admin.id,
          entityId: patient().id,
          ipAddress: "9.9.9.9",
          metadata: { statusBefore: "ACTIVE", statusAfter: "SUSPENDED", revokedSessions: 2 },
        }),
      ]);
    });

    it("lets other modules react when the account can no longer be used, not when it is only restricted", async () => {
      users.add(patient());
      const seen: string[] = [];
      service.onAccountDeactivated(async (user) => {
        seen.push(`${user.id}:${user.status}`);
        return { appointmentsCancelled: 3 };
      });
      const admin = buildStaff(["ADMIN"]);
      await service.changeStatus(admin, patient().id, "RESTRICTED");
      expect(seen).toEqual([]);
      const { effects } = await service.changeStatusWithEffects(admin, patient().id, "SUSPENDED");
      expect(seen).toEqual([`${patient().id}:SUSPENDED`]);
      expect(effects).toEqual({ appointmentsCancelled: 3 });
      expect(audit.entries.at(-1)!.metadata).toMatchObject({ statusAfter: "SUSPENDED", appointmentsCancelled: 3 });
    });

    it("keeps sessions when the user can still sign in (RESTRICTED)", async () => {
      users.add(patient());
      await service.changeStatus(buildStaff(["ADMIN"]), patient().id, "RESTRICTED");
      expect(sessions.revokedFor).toEqual([]);
    });

    it("rejects an invalid transition without saving", async () => {
      users.add(buildUser({ status: "CLOSED" }));
      await expect(service.changeStatus(buildStaff(["ADMIN"]), patient().id, "ACTIVE")).rejects.toBeInstanceOf(
        InvalidUserStatusTransitionError,
      );
      expect(users.saved).toHaveLength(0);
      expect(audit.entries).toHaveLength(0);
    });

    it("stops staff changing their own status", async () => {
      const admin = buildStaff(["SUPER_ADMIN"]);
      users.add(admin);
      await expect(service.changeStatus(admin, admin.id, "SUSPENDED")).rejects.toBeInstanceOf(CannotChangeOwnStatusError);
    });

    it("stops an ADMIN suspending a staff account", async () => {
      const staff = buildStaff(["SUPPORT_ADMIN"], { id: "44444444-4444-4444-8444-444444444444" });
      users.add(staff);
      await expect(service.changeStatus(buildStaff(["ADMIN"]), staff.id, "SUSPENDED")).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it("refuses VERIFICATION_ADMIN (no users.manage)", async () => {
      users.add(patient());
      await expect(
        service.changeStatus(buildStaff(["VERIFICATION_ADMIN"]), patient().id, "SUSPENDED"),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  describe("setVerification", () => {
    it("lets VERIFICATION_ADMIN verify a dentist and audits it", async () => {
      users.add(dentist());
      const result = await service.setVerification(buildStaff(["VERIFICATION_ADMIN"]), dentist().id, "VERIFIED");
      expect(result.verificationStatus).toBe("VERIFIED");
      expect(audit.entries[0]).toEqual(
        expect.objectContaining({
          action: "users.verification_changed",
          metadata: { verificationBefore: "PENDING", verificationAfter: "VERIFIED" },
        }),
      );
    });

    it("rejects verification for a patient", async () => {
      users.add(patient());
      await expect(
        service.setVerification(buildStaff(["VERIFICATION_ADMIN"]), patient().id, "VERIFIED"),
      ).rejects.toBeInstanceOf(CannotChangeVerificationError);
    });

    it("refuses SUPPORT_ADMIN (no verification.review)", async () => {
      users.add(dentist());
      await expect(
        service.setVerification(buildStaff(["SUPPORT_ADMIN"]), dentist().id, "VERIFIED"),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  describe("staff roles", () => {
    it("assigns a role and records who assigned it", async () => {
      users.add(patient());
      const superAdmin = buildStaff(["SUPER_ADMIN"]);
      await service.assignStaffRole(superAdmin, patient().id, "SUPPORT_ADMIN");
      expect(staffRoles.active).toEqual([{ userId: patient().id, role: "SUPPORT_ADMIN", assignedById: superAdmin.id }]);
      expect(audit.entries[0]).toEqual(expect.objectContaining({ action: "staff.role_assigned", metadata: { role: "SUPPORT_ADMIN" } }));
    });

    it("rejects assigning a role the user already holds", async () => {
      users.add(patient());
      staffRoles.active.push({ userId: patient().id, role: "ADMIN", assignedById: null });
      await expect(service.assignStaffRole(buildStaff(["SUPER_ADMIN"]), patient().id, "ADMIN")).rejects.toBeInstanceOf(
        StaffRoleAlreadyAssignedError,
      );
    });

    it("only staff.manage may assign roles (ADMIN cannot)", async () => {
      users.add(patient());
      await expect(service.assignStaffRole(buildStaff(["ADMIN"]), patient().id, "ADMIN")).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it("revokes a held role", async () => {
      users.add(patient());
      staffRoles.active.push({ userId: patient().id, role: "SUPPORT_ADMIN", assignedById: null });
      await service.revokeStaffRole(buildStaff(["SUPER_ADMIN"]), patient().id, "SUPPORT_ADMIN");
      expect(staffRoles.active).toEqual([]);
      expect(audit.entries[0]).toEqual(expect.objectContaining({ action: "staff.role_revoked" }));
    });

    it("returns 404 when revoking a role the user does not hold", async () => {
      users.add(patient());
      await expect(
        service.revokeStaffRole(buildStaff(["SUPER_ADMIN"]), patient().id, "SUPPORT_ADMIN"),
      ).rejects.toBeInstanceOf(StaffRoleNotFoundError);
    });

    it("stops a super admin removing their own SUPER_ADMIN role", async () => {
      const superAdmin = buildStaff(["SUPER_ADMIN"]);
      users.add(superAdmin);
      await expect(service.revokeStaffRole(superAdmin, superAdmin.id, "SUPER_ADMIN")).rejects.toBeInstanceOf(
        CannotRemoveOwnSuperAdminError,
      );
    });
  });

  describe("delete", () => {
    it("audits and deletes the user for staff.manage", async () => {
      users.add(patient());
      await service.delete(buildStaff(["SUPER_ADMIN"]), patient().id);
      expect(users.deleted).toEqual([patient().id]);
      expect(audit.entries[0]).toEqual(expect.objectContaining({ action: "users.deleted", entityId: patient().id }));
    });

    it("refuses ADMIN (no staff.manage)", async () => {
      users.add(patient());
      await expect(service.delete(buildStaff(["ADMIN"]), patient().id)).rejects.toBeInstanceOf(ForbiddenError);
      expect(users.deleted).toEqual([]);
    });

    it("returns 404 for an unknown user", async () => {
      await expect(service.delete(buildStaff(["SUPER_ADMIN"]), "missing")).rejects.toBeInstanceOf(UserNotFoundError);
    });
  });
});
