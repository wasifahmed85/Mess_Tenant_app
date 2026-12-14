import { Prisma, PrismaClient } from "@prisma/client";

export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;

/**
 * All financial writes of one mess run one after another: a month cannot be closed while
 * a deposit, meal or bill is being written into it.
 */
export const withTenantLock = <T>(tenantId: string, fn: (tx: Tx) => Promise<T>) =>
  db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
      return fn(tx);
    },
    { timeout: 20_000, maxWait: 20_000 },
  );
