import { PrismaClient, Prisma } from '@prisma/client';
import { config } from './config.js';

export const prisma = new PrismaClient({
  datasources: { db: { url: config.databaseUrl } },
  // PRISMA_QUERY_EVENTS=1 (tests and the performance script only) emits an event per query so query counts can be measured.
  log: config.isProd ? ['error'] : ['error', 'warn', ...(process.env.PRISMA_QUERY_EVENTS === '1' ? [{ emit: 'event' as const, level: 'query' as const }] : [])],
});
let queries = 0;
if (!config.isProd && process.env.PRISMA_QUERY_EVENTS === '1') (prisma as unknown as { $on: (e: 'query', cb: () => void) => void }).$on('query', () => { queries++; });
/** Number of SQL queries sent so far (only counted with PRISMA_QUERY_EVENTS=1). */
export const queryCount = () => queries;

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;
export { Prisma };
