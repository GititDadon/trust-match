// Postgres-backed job queue / outbox: idempotent via dedupeKey, retries with backoff, dead-letter (status DEAD).
import { prisma, type Db } from '../db.js';
import { logger } from '../lib/logger.js';

export type JobHandler = (payload: any, job: { id: string; attempts: number }) => Promise<void>;
const handlers = new Map<string, JobHandler>();

export function registerJob(type: string, handler: JobHandler) {
  handlers.set(type, handler);
}

export async function enqueue(
  type: string,
  payload: Record<string, unknown>,
  opts: { runAt?: Date; dedupeKey?: string; maxAttempts?: number; db?: Db } = {},
) {
  const db = opts.db ?? prisma;
  if (opts.dedupeKey) {
    const existing = await db.job.findUnique({ where: { dedupeKey: opts.dedupeKey } });
    if (existing) return existing;
  }
  try {
    return await db.job.create({
      data: { type, payload: payload as never, runAt: opts.runAt ?? new Date(), dedupeKey: opts.dedupeKey, maxAttempts: opts.maxAttempts ?? 5 },
    });
  } catch (e: any) {
    if (e?.code === 'P2002' && opts.dedupeKey) return db.job.findUnique({ where: { dedupeKey: opts.dedupeKey } });
    throw e;
  }
}

const backoffMs = (attempt: number) => Math.min(60 * 60_000, 2 ** attempt * 15_000);

/** Claim and run up to `limit` due jobs. Returns number processed. */
export async function runDueJobs(limit = 20, types?: string[]): Promise<number> {
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `UPDATE "Job" SET status='RUNNING', "lockedAt"=now(), attempts=attempts+1
     WHERE id IN (
       SELECT id FROM "Job" WHERE status IN ('PENDING','FAILED') AND "runAt" <= now()
       ${types ? `AND type = ANY($2)` : ''}
       ORDER BY "runAt" ASC LIMIT $1 FOR UPDATE SKIP LOCKED
     ) RETURNING id`,
    limit,
    ...(types ? [types] : []),
  );
  for (const { id } of rows) {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) continue;
    const h = handlers.get(job.type);
    try {
      if (!h) throw new Error(`No handler for job type ${job.type}`);
      await h(job.payload, { id: job.id, attempts: job.attempts });
      await prisma.job.update({ where: { id }, data: { status: 'DONE', completedAt: new Date(), lastError: null } });
    } catch (e: any) {
      const dead = job.attempts >= job.maxAttempts;
      logger.warn({ jobId: id, type: job.type, err: e?.message, dead }, 'job failed');
      await prisma.job.update({
        where: { id },
        data: {
          status: dead ? 'DEAD' : 'FAILED',
          lastError: String(e?.message ?? e).slice(0, 2000),
          runAt: new Date(Date.now() + backoffMs(job.attempts)),
        },
      });
      if (dead) {
        await prisma.alert
          .create({
            data: {
              type: 'SYSTEM',
              severity: 'CRITICAL',
              title: `עבודה נכשלה סופית: ${job.type}`,
              entityType: 'Job',
              entityId: id,
              dedupeKey: `job-dead-${id}`,
            },
          })
          .catch(() => undefined);
      }
    }
  }
  return rows.length;
}

/** Test helper: run until queue drained (bounded). */
export async function drainJobs(max = 200, types?: string[]) {
  let total = 0;
  for (let i = 0; i < max; i++) {
    const n = await runDueJobs(50, types);
    total += n;
    if (!n) break;
  }
  return total;
}

let timer: NodeJS.Timeout | null = null;
export function startWorker(intervalMs = 1000) {
  if (timer) return;
  const tick = async () => {
    try {
      await runDueJobs();
    } catch (e) {
      logger.error(e, 'worker tick failed');
    }
    timer = setTimeout(tick, intervalMs);
  };
  timer = setTimeout(tick, intervalMs);
}
export function stopWorker() {
  if (timer) clearTimeout(timer);
  timer = null;
}
