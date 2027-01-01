import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { auth } = await import("@/modules/identity");
const { prisma } = await import("@/platform/database/db");
const { usersService } = await import("@/modules/identity");
const { adminUsersService } = await import("@/modules/identity");

const DOMAIN = "@auth-flow.test.local";
const startStatus = process.env.REQUIRE_EMAIL_VERIFICATION === "true" ? "PENDING" : "ACTIVE";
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
  const user = await prisma.user.create({ data: { name: "Super Admin", firstName: "Super", lastName: "Admin", email: address, emailVerified: true, status: "ACTIVE" } });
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

  it("registers a patient (PENDING or ACTIVE per REQUIRE_EMAIL_VERIFICATION), signs them in and ignores server-owned fields", async () => {
    const response = await signUp({
      name: "ignored by the server",
      firstName: "Patient",
      lastName: "One",
      email: email("patient1"),
      password,
      accountType: "PATIENT",
      status: "SUSPENDED",
      verificationStatus: "VERIFIED",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-auth-token")).toBeTruthy();

    const user = await prisma.user.findUniqueOrThrow({ where: { email: email("patient1") } });
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(user.status).toBe(startStatus);
    expect(user.firstName).toBe("Patient");
    expect(user.lastName).toBe("One");
    expect(user.name).toBe("Patient One");
    expect(user.verificationStatus).toBe("NOT_REQUIRED");
    expect(user.emailVerified).toBe(false);

    const account = await prisma.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(account.password).toBeTruthy();
    expect(account.password).not.toBe(password);
  });

  it("keeps the website's language from sign-up, and the user can change it (29 Dec 2026)", async () => {
    const response = await signUp({ name: "x", firstName: "Mary", lastName: "English", email: email("english1"), password, accountType: "PATIENT", locale: "en" });
    expect(response.status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: email("english1") } });
    expect(user.locale).toBe("en");
    expect((await usersService.setMyLocale(user.id, "el")).locale).toBe("el");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).locale).toBe("el");
    // Without a language the account is Greek.
    await signUp({ name: "x", firstName: "Plain", lastName: "Greek", email: email("greek1"), password, accountType: "PATIENT" });
    expect((await prisma.user.findUniqueOrThrow({ where: { email: email("greek1") } })).locale).toBe("el");
  });

  it("rejects a sign-up without a last name", async () => {
    const address = email("nolastname");
    const response = await signUp({ name: "No Last", firstName: "No", email: address, password, accountType: "PATIENT" });
    expect(response.status).toBe(400);
    expect(await prisma.user.count({ where: { email: address } })).toBe(0);
  });

  it("puts a dentist's licence review PENDING", async () => {
    await signUp({ name: "Dentist One", firstName: "Dentist", lastName: "One", email: email("dentist1"), password, accountType: "DENTIST" });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: email("dentist1") } });
    expect(user.verificationStatus).toBe("PENDING");
  });

  it.each([["SUPER_ADMIN"], ["patient"], [undefined]])("rejects account type %s", async (accountType) => {
    const address = email(`bad-${String(accountType)}`);
    const response = await signUp({ name: "Bad", firstName: "Bad", lastName: "Type", email: address, password, accountType });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.user.count({ where: { email: address } })).toBe(0);
  });

  it("lets the new user sign in", async () => {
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

  it("resets a forgotten password: new password works, old one and old sessions stop, the link works once", async () => {
    const address = email("reset1");
    // Better Auth requires `name` in the body; the server rebuilds it from first and last name.
    const signUpResponse = await signUp({ name: "Reset User", firstName: "Reset", lastName: "User", email: address, password, accountType: "PATIENT" });
    expect(signUpResponse.status).toBe(200);
    const oldToken = signUpResponse.headers.get("set-auth-token");
    expect(await sessionFor(oldToken)).not.toBeNull();

    const request = await auth.api.requestPasswordReset({ body: { email: address }, asResponse: true });
    expect(request.status).toBe(200);
    // Better Auth stores the link as "reset-password:<token>"; the email itself goes to the log in development.
    const stored = await prisma.verification.findFirstOrThrow({
      where: { identifier: { startsWith: "reset-password:" } },
      orderBy: { createdAt: "desc" },
    });
    const resetToken = stored.identifier.slice("reset-password:".length);

    const newPassword = "a-brand-new-password-42";
    const reset = await auth.api.resetPassword({ body: { token: resetToken, newPassword }, asResponse: true });
    expect(reset.status).toBe(200);

    expect(await sessionFor(oldToken)).toBeNull();
    expect((await signIn(address)).status).toBeGreaterThanOrEqual(400);
    expect((await signIn(address, newPassword)).status).toBe(200);

    const again = await auth.api.resetPassword({ body: { token: resetToken, newPassword: "yet-another-password-7" }, asResponse: true });
    expect(again.status).toBe(400);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: address } });
    const audit = await prisma.auditLog.findFirst({ where: { action: "auth.password_reset", entityId: user.id } });
    expect(audit).not.toBeNull();
  });

  it("answers the same for an unknown email and creates no reset link", async () => {
    const before = await prisma.verification.count({ where: { identifier: { startsWith: "reset-password:" } } });
    const response = await auth.api.requestPasswordReset({ body: { email: email("nobody") }, asResponse: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: true });
    expect(await prisma.verification.count({ where: { identifier: { startsWith: "reset-password:" } } })).toBe(before);
  });

  it("changes the password of a signed-in user: wrong current password refused, other sessions end, this device stays signed in", async () => {
    const address = email("change1");
    const first = await signUp({ name: "Change User", firstName: "Change", lastName: "User", email: address, password, accountType: "PATIENT" });
    expect(first.status).toBe(200);
    const otherDevice = (await signIn(address)).headers.get("set-auth-token");
    const thisDevice = first.headers.get("set-auth-token");
    const headers = new Headers({ authorization: `Bearer ${thisDevice ?? ""}` });
    const newPassword = "changed-password-2026";

    const wrong = await auth.api.changePassword({ body: { currentPassword: "not-my-password-1", newPassword }, headers, asResponse: true });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ code: "INVALID_PASSWORD" });

    const changed = await auth.api.changePassword({
      body: { currentPassword: password, newPassword, revokeOtherSessions: true },
      headers,
      asResponse: true,
    });
    expect(changed.status).toBe(200);
    const newToken = changed.headers.get("set-auth-token");
    expect(newToken).toBeTruthy();

    expect(await sessionFor(otherDevice)).toBeNull();
    expect(await sessionFor(thisDevice)).toBeNull();
    expect(await sessionFor(newToken)).not.toBeNull();
    expect((await signIn(address)).status).toBeGreaterThanOrEqual(400);
    expect((await signIn(address, newPassword)).status).toBe(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: address } });
    expect(await prisma.auditLog.count({ where: { action: "auth.password_changed", entityId: user.id } })).toBe(1);
  });

  it("refuses a password change without a session", async () => {
    const response = await auth.api.changePassword({
      body: { currentPassword: password, newPassword: "whatever-password-9" },
      headers: new Headers(),
      asResponse: true,
    });
    expect(response.status).toBe(401);
  });
});
