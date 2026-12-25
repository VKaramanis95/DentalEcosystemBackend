import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { env } from "@/platform/config/env";

/**
 * The single PrismaClient for the whole application.
 * Only repositories, the Better Auth adapter and `transaction.ts` may import it (AGENTS.md section 2).
 */
function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

// Reuse one client across hot reloads in development.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export const disconnectDatabase = () => prisma.$disconnect();

/** JSON column helpers for modules (they may not import the generated client themselves). */
export { Prisma as PrismaJson } from "@/generated/prisma/client";
export type JsonValue = import("@/generated/prisma/client").Prisma.JsonValue;
export type InputJsonValue = import("@/generated/prisma/client").Prisma.InputJsonValue;
