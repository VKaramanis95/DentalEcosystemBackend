import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/platform/database/db";

/** A Prisma client inside a transaction. */
export type TransactionClient = Prisma.TransactionClient;

/**
 * What a repository method accepts: the normal client, or a transaction client
 * so one transaction can span several repositories and modules.
 */
export type DbClient = PrismaClient | TransactionClient;

export interface TransactionOptions {
  isolationLevel?: Prisma.TransactionIsolationLevel;
  timeoutMs?: number;
}

/**
 * Runs `work` in one database transaction: every write succeeds or none does.
 * Services call this; they pass `tx` to each repository method they use.
 */
export function runInTransaction<T>(
  work: (tx: TransactionClient) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  return prisma.$transaction(work, {
    isolationLevel: options.isolationLevel,
    timeout: options.timeoutMs,
  });
}
