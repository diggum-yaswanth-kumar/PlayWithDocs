import { PrismaClient } from '@prisma/client';

/**
 * Prisma client singleton. Next.js dev hot-reloads modules constantly; caching
 * the client on globalThis prevents exhausting SQLite with stale connections.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === 'development'
        ? ['warn', 'error']
        : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db;
