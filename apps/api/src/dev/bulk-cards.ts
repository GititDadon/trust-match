// Test / measurement data only (never called by the app): inserts many synthetic digital cards in a few bulk queries.
// Names start with "QA" and slugs with "qatest" so the rows are recognisable. Used by test/qa-gallery-sharing.test.ts
// and scripts/measure-cards.mts, each against its own dedicated database.
import { prisma } from '../db.js';

/** Mix: every 10 cards → 6 public, 1 disabled, 2 drafts, 1 published-but-hidden (subscription frozen). */
export const kindOf = (i: number) => (['PUBLIC', 'PUBLIC', 'PUBLIC', 'INACTIVE', 'PUBLIC', 'DRAFT', 'PUBLIC', 'FROZEN', 'PUBLIC', 'DRAFT'] as const)[i % 10]!;

export async function seedBulkCards(n: number, opts: { from?: number; categories?: number } = {}) {
  const from = opts.from ?? 1;
  const cats = await prisma.category.findMany({ where: { status: 'APPROVED' }, orderBy: { name: 'asc' }, take: opts.categories ?? 8, select: { id: true } });
  if (!cats.length) throw new Error('no active categories');
  const plus = await prisma.plan.findUniqueOrThrow({ where: { code: 'PLUS' } });
  const now = Date.now();
  for (let start = 0; start < n; start += 2000) {
    const idx = Array.from({ length: Math.min(2000, n - start) }, (_, k) => from + start + k);
    const advs = idx.map((i) => ({ id: `qaadv${i}`, advCode: `QAT-${i}`, fullName: `QA בעלים ${i}`, businessName: `QA עסק ${i}`, categoryId: cats[i % cats.length]!.id, phone: `+97259${String(i).padStart(7, '0')}`, whatsapp: `+97259${String(i).padStart(7, '0')}`, status: 'ACTIVE' as const }));
    await prisma.advertiser.createMany({ data: advs });
    await prisma.subscription.createMany({ data: idx.map((i) => ({ advertiserId: `qaadv${i}`, planId: plus.id, priceMonthly: 15000, joinFee: 20000, status: kindOf(i) === 'FROZEN' ? ('FROZEN' as const) : kindOf(i) === 'DRAFT' ? ('PENDING_INSTALLATION' as const) : ('ACTIVE' as const) })) });
    await prisma.digitalCard.createMany({ data: idx.map((i) => {
      const k = kindOf(i);
      const at = new Date(now - i * 60_000); // distinct update times: higher number = older
      return { id: `qacard${i}`, advertiserId: `qaadv${i}`, slug: `qatest${i}`, status: k === 'DRAFT' ? ('DRAFT' as const) : k === 'INACTIVE' ? ('INACTIVE' as const) : ('ACTIVE' as const), data: { fullName: `QA בעלים ${i}`, businessName: `QA עסק ${i}`, title: i % 3 ? null : `מומחה ${i}`, whatsapp: `059${String(i).padStart(7, '0')}` }, createdAt: at, updatedAt: at, publishedAt: k === 'DRAFT' ? null : at };
    }) });
  }
}
