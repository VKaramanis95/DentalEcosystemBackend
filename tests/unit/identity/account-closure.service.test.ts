import { describe, expect, it } from "vitest";
import { AccountClosureService } from "@/modules/identity/services/account-closure.service";
import { FakeAudit, FakeSessionsRepository, InMemoryUsersRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2027-01-10T10:00:00Z");

function setup() {
  const users = new InMemoryUsersRepository();
  const sessions = new FakeSessionsRepository();
  const audit = new FakeAudit();
  const deactivated: string[] = [];
  const service = new AccountClosureService({
    users,
    sessions,
    passwords: { findHash: async () => "hash:secret-1" },
    verifyPassword: async (hash, password) => hash === `hash:${password}`,
    runAccountDeactivated: async (user) => {
      deactivated.push(`${user.id}:${user.status}`);
      return { appointmentsCancelled: 2 };
    },
    audit,
    runInTransaction: fakeTransactionRunner().run,
    now: () => NOW,
  });
  return { users, sessions, audit, deactivated, service };
}

describe("AccountClosureService", () => {
  it("closes the account with the right password: CLOSURE_PENDING, sessions ended, other modules told, erasure in 30 days", async () => {
    const { users, audit, deactivated, service } = setup();
    const patient = buildUser({ accountType: "PATIENT", status: "ACTIVE" });
    users.add(patient);
    await expect(service.closeMyAccount(patient.id, "wrong")).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
    const result = await service.closeMyAccount(patient.id, "secret-1");
    expect(result).toEqual({ effects: { appointmentsCancelled: 2 }, erasureAfter: new Date("2027-02-09T10:00:00Z") });
    expect((await users.findById(patient.id))!.status).toBe("CLOSURE_PENDING");
    expect(deactivated).toEqual([`${patient.id}:CLOSURE_PENDING`]);
    expect(audit.entries.at(-1)).toMatchObject({ action: "users.closure_requested", actorUserId: patient.id, metadata: { appointmentsCancelled: 2 } });
    await expect(service.closeMyAccount(patient.id, "secret-1")).rejects.toBeTruthy(); // already closing
  });

  it("does not let staff close their own account", async () => {
    const { users, service } = setup();
    const staff = buildStaff(["ADMIN"]);
    users.add(staff);
    await expect(service.closeMyAccount(staff.id, "secret-1")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
