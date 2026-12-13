// Rebuilds today's per-advertiser activity aggregates from raw events (used after the QR load test removes its events).
import { prisma } from '../apps/api/src/db.js';
import { refreshDailyAggregate } from '../apps/api/src/domain/events.js';
const day = new Date(); day.setUTCHours(0, 0, 0, 0);
const rows = await prisma.activityDaily.findMany({ where: { date: day }, select: { advertiserId: true } });
for (const r of rows) await refreshDailyAggregate(r.advertiserId, day);
console.log(`activity aggregates refreshed for ${rows.length} advertisers`);
await prisma.$disconnect();
