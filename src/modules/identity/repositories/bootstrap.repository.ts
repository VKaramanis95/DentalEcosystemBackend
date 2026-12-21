import type { TransactionClient } from "@/platform/database/transaction";

export async function provisionAdmin(tx: TransactionClient, email: string, name: string, firstName: string, lastName: string, passwordHash: string) {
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
}
