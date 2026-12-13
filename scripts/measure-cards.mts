// Card list performance, before vs after the QA 02/07 fix, under identical conditions (same DB, same data, same
// process). Runs only against a dedicated *_load database (see measure-cards.sh). Prints one JSON line per case.
import { prisma, queryCount } from '../apps/api/src/db.js';
import { seedReference } from '../apps/api/prisma/seed.js';
import { seedBulkCards } from '../apps/api/src/dev/bulk-cards.js';
import { listCards as after } from '../apps/api/src/domain/cards.js';

const N = Number(process.argv[2]);
const SAMPLES = Number(process.env.SAMPLES ?? 7);
if (!/_load$/.test(new URL(process.env.DATABASE_URL!).pathname)) throw new Error('dedicated *_load database only');
const before = process.env.BEFORE_MODULE ? ((await import(process.env.BEFORE_MODULE)) as { listCards: typeof after }).listCards : null;

await seedReference();
await seedBulkCards(N);
const cases: [string, Parameters<typeof after>[0]][] = [
  ['page 48 (gallery page)', { take: 48, skip: 0 }],
  ['page 500 (old gallery load)', { take: 500, skip: 0 }],
  ['page 1, visibility=hidden', { take: 1, skip: 0, visibility: 'hidden' }],
  ['search "qatest501"', { take: 48, skip: 0, q: 'qatest501' }],
];
const gc = (globalThis as { gc?: () => void }).gc;
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)]!;
for (const [impl, fn] of [['before', before], ['after', after]] as const) {
  if (!fn) continue;
  for (const [name, q] of cases) {
    const ms: number[] = []; let queries = 0; let heap = 0; let errors = 0; let rows = 0; let total = 0;
    await fn(q).catch(() => undefined); // warm-up (plans, caches)
    for (let i = 0; i < SAMPLES; i++) {
      gc?.();
      const h0 = process.memoryUsage().heapUsed; const q0 = queryCount(); const t0 = performance.now();
      try { const r = await fn(q); rows = r.rows.length; total = r.total; } catch { errors++; }
      ms.push(performance.now() - t0); queries = queryCount() - q0; heap = Math.max(heap, process.memoryUsage().heapUsed - h0);
    }
    console.log(JSON.stringify({ cards: N, impl, case: name, p50ms: +pct(ms, 50).toFixed(1), p95ms: +pct(ms, 95).toFixed(1), queries, heapMB: +(heap / 1048576).toFixed(1), errors, rows, total }));
  }
}
await prisma.$disconnect();
