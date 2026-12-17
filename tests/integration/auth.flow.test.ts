import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { auth } = await import("@/config/auth");
const { prisma } = await import("@/lib/db");
const { usersService, adminUsersService } = await import("@/services");

const DOMAIN = "@auth-flow.test.local";
const password = "correct-horse-battery-staple";
const email = (name: string): string => `${name}${DOMAIN}`;

async function signUp(body: Record<string, unknown>): Promise<Response> {
  return auth.api.signUpEmail({ body: body as never, asResponse: true });
}

async function signIn(address: string, pass = password): Promise<Response> {
  return auth.api.signInEmail({ body: { email: address, password: pass }, asResponse: true });
}

async function sessionFor(token: string | null) {
  return auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token ?? ""}` }) });
}

/** Same steps as scripts/create-super-admin.ts. */
async function createSuperAdmin(address: string): Promise<string> {
  const context = await auth.$context;
  const user = await prisma.user.create({ data: { name: "Super Admin", email: address, emailVerified: true, status: "ACTIVE" } });
  await prisma.account.create({
    data: {
      id: crypto.randomUUID(),
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await context.password.hash(password),
    },
  });
  await prisma.platformRoleAssignment.create({ data: { userId: user.id, role: "SUPER_ADMIN" } });
  return user.id;
}

async function cleanUp(): Promise<void> {
  const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const ids = users.map((user: { id: string }) => user.id);
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: ids } }, { entityId: { in: ids } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

describe("auth flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("registers a PENDING patient, signs them in straight away and ignores server-owned fields", async () => {
    const response = await signUp({
      name: "Patient One",
      email: email("patient1"),
      password,
      accountType: "PATIENT",
      status: "ACTIVE",
      verificationStatus: "VERIFIED",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-auth-token")).toBeTruthy();

    const user = await prisma.user.findUniqueOrThrow({ where: { email: email("patient1") } });
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(user.status).toBe("PENDING");
    expect(user.verificationStatus).toBe("NOT_REQUIRED");
    expect(user.emailVerified).toBe(false);

    const account = await prisma.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(account.password).toBeTruthy();
    expect(account.password).not.toBe(password);
  });

  it("puts a dentist's licence review PENDING", async () => {
    await signUp({ name: "Dentist One", email: email("dentist1"), password, accountType: "DENTIST" });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: email("dentist1") } });
    expect(user.verificationStatus).toBe("PENDING");
  });

  it.each([["SUPER_ADMIN"], ["patient"], [undefined]])("rejects account type %s", async (accountType) => {
    const address = email(`bad-${String(accountType)}`);
    const response = await signUp({ name: "Bad", email: address, password, accountType });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.user.count({ where: { email: address } })).toBe(0);
  });

  it("lets a PENDING user sign in (limited access)", async () => {
    const response = await signIn(email("patient1"));
    expect(response.status).toBe(200);
    const session = await sessionFor(response.headers.get("set-auth-token"));
    expect(session?.user.email).toBe(email("patient1"));
  });

  it("activates the account on email verification and records the audit trail", async () => {
    const pending = await prisma.user.findUniqueOrThrow({ where: { email: email("patient1") } });
    // What Better Auth does when the link is opened, followed by our afterEmailVerification hook.
    await prisma.user.update({ where: { id: pending.id }, data: { emailVerified: true } });
    await usersService.onEmailVerified(pending.id);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: pending.id } });
    expect(user.status).toBe("ACTIVE");
    expect(user.lastLoginAt).not.toBeNull();

    const actions = await prisma.auditLog.findMany({ where: { actorUserId: user.id }, select: { action: true } });
    expect(actions.map((entry: { action: string }) => entry.action)).toEqual(
      expect.arrayContaining(["auth.sign_up", "auth.login", "auth.email_verified"]),
    );
  });

  it("rejects an invalid bearer token", async () => {
    expect(await sessionFor("not-a-real-token")).toBeNull();
  });

  it("rejects a wrong password", async () => {
    const response = await signIn(email("dentist1"), "wrong-password-123");
    expect(response.status).toBeGreaterThanOrEqual(400);
  });

  it("super admin signs in, suspends the patient, and the patient's sessions stop working", async () => {
    const adminId = await createSuperAdmin(email("superadmin"));
    const adminSignIn = await signIn(email("superadmin"));
    expect(adminSignIn.status).toBe(200);

    const patientSignIn = await signIn(email("patient1"));
    const patientToken = patientSignIn.headers.get("set-auth-token");
    expect(await sessionFor(patientToken)).not.toBeNull();

    const admin = await usersService.loadSignedInUser(adminId);
    expect(admin.permissions()).toContain("staff.manage");

    const patient = await prisma.user.findUniqueOrThrow({ where: { email: email("patient1") } });
    const updated = await adminUsersService.changeStatus(admin, patient.id, "SUSPENDED");
    expect(updated.status).toBe("SUSPENDED");

    expect(await prisma.session.count({ where: { userId: patient.id } })).toBe(0);
    expect(await sessionFor(patientToken)).toBeNull();
    expect((await signIn(email("patient1"))).status).toBe(403);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "users.status_changed", entityId: patient.id } });
    expect(audit.actorUserId).toBe(adminId);
  });

  it("verification admin can verify a dentist's licence", async () => {
    const adminId = (await prisma.user.findUniqueOrThrow({ where: { email: email("superadmin") } })).id;
    const admin = await usersService.loadSignedInUser(adminId);
    const dentist = await prisma.user.findUniqueOrThrow({ where: { email: email("dentist1") } });

    const result = await adminUsersService.setVerification(admin, dentist.id, "VERIFIED");
    expect(result.isProfessionallyVerified()).toBe(true);
  });
});
