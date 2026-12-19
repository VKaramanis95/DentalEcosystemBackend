import "dotenv/config";
import { auth } from "@/config/auth";
import { prisma } from "@/lib/db";

/**
 * Creates (or completes) the first internal staff account with the SUPER_ADMIN role.
 * Ported from the NestJS seed. Safe to run more than once. Allowed in every environment.
 *
 *   SEED_ADMIN_EMAIL=... SEED_ADMIN_PASSWORD=... npm run admin:create
 *
 * Staff accounts have no account type, their email counts as verified, and they sign in through the normal
 * /api/auth/sign-in/email endpoint. Remove SEED_ADMIN_PASSWORD from the environment after running this.
 */
async function main(): Promise<void> {
  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase().trim();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME?.trim() || "Super Admin";
  const [firstName, ...rest] = name.split(/\s+/);
  const lastName = rest.join(" ") || "Admin";
  if (!email || !password) {
    throw new Error("Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD.");
  }
  if (password.length < 12) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters.");
  }

  const context = await auth.$context;
  const passwordHash = await context.password.hash(password);

  await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { email },
      update: {},
      create: { name, firstName, lastName, email, emailVerified: true, status: "ACTIVE" },
    });

    const credential = await tx.account.findFirst({ where: { userId: user.id, providerId: "credential" } });
    if (!credential) {
      await tx.account.create({
        data: { id: crypto.randomUUID(), userId: user.id, providerId: "credential", accountId: user.id, password: passwordHash },
      });
    }

    const hasRole = await tx.platformRoleAssignment.findFirst({
      where: { userId: user.id, role: "SUPER_ADMIN", revokedAt: null },
    });
    if (!hasRole) {
      await tx.platformRoleAssignment.create({ data: { userId: user.id, role: "SUPER_ADMIN" } });
    }
  });

  console.log(`Super admin ready: ${email}`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
