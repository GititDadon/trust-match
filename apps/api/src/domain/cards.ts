// Digital business card (PLUS): versions, slug, templates, publish rules (spec p.28, 35–37, 40).
import { prisma, type Tx } from '../db.js';
import { slugify } from '../lib/normalize.js';
import { randomCode } from '../lib/crypto.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { notifyRouteChange } from './routing.js';
import { transitionCard, CARD_LABELS } from './state.js';
import { getSetting } from '../lib/settings.js';
import { config } from '../config.js';
import { z } from 'zod';
import type { CardStatus, SubscriptionStatus } from '@prisma/client';

const url = z.string().trim().max(300).regex(/^https?:\/\/[^\s]+$/i, 'כתובת לא תקינה').optional().or(z.literal('')).nullable();

export const cardDataSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  businessName: z.string().trim().max(100).optional().nullable(),
  title: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  services: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
  whatsapp: z.string().trim().max(20).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  email: z.string().trim().email().max(120).optional().nullable().or(z.literal('')),
  website: url,
  facebook: url,
  instagram: url,
  linkedin: url,
  address: z.string().trim().max(200).optional().nullable(),
  serviceAreas: z.array(z.string().trim().min(1).max(60)).max(15).optional().default([]),
  imageKind: z.enum(['ICON', 'LOGO', 'PHOTO']).optional().default('ICON'),
  imageFileId: z.string().optional().nullable(),
  aiSuggested: z.array(z.string()).optional().default([]),
});
export type CardData = z.infer<typeof cardDataSchema>;

export function validateCardForPublish(d: CardData) {
  const data = cardDataSchema.parse(d);
  if (data.whatsapp && !normalizePhone(data.whatsapp)) throw badRequest('מספר וואטסאפ לא תקין');
  if (data.phone && !normalizePhone(data.phone)) throw badRequest('מספר טלפון לא תקין');
  const hasContact = !!(data.whatsapp || data.phone || data.email || data.website);
  if (!data.fullName || !hasContact) throw badRequest('חובה לפרסום: שם וערוץ קשר אחד לפחות');
  return {
    ...data,
    whatsapp: data.whatsapp ? normalizePhone(data.whatsapp) : null,
    phone: data.phone ? normalizePhone(data.phone) : null,
    email: data.email || null,
  };
}

/** Permanent public address of a card. It never changes after creation, so shared links and QR redirects stay valid. */
export const cardUrl = (slug: string) => `${config.publicBaseUrl}/c/${slug}`;

async function slugTaken(db: Tx | typeof prisma, slug: string, exceptDraftId?: string) {
  if (await db.digitalCard.findUnique({ where: { slug } })) return true;
  const d = await db.registrationDraft.findUnique({ where: { cardSlug: slug } });
  return !!d && d.id !== exceptDraftId;
}

/** A free slug, checked against published cards and against addresses reserved by registrations in progress. */
export async function uniqueSlug(db: Tx | typeof prisma, base: string, exceptDraftId?: string) {
  const root = slugify(base);
  let slug = root;
  for (let i = 0; i < 20; i++) {
    if (!(await slugTaken(db, slug, exceptDraftId))) return slug;
    slug = `${root}-${randomCode(4).toLowerCase()}`; // slug taken → add suffix (spec p.28)
  }
  throw new Error('slug generation failed');
}

/**
 * Who may see a card right now. A card is public only when it is published (ACTIVE) and the subscription allows it:
 * an active subscription, a past-due one while the debt policy keeps QR codes working, or – if the company decided so
 * (`card.publishBeforeInstall`) – a paid subscription waiting for installation.
 */
export async function cardVisibility(card: { status: CardStatus }, subs: { status: SubscriptionStatus }[]) {
  const has = (...st: SubscriptionStatus[]) => subs.some((x) => st.includes(x.status));
  if (card.status === 'DRAFT') {
    const pending = has('PENDING_HOST_APPROVAL', 'PENDING_JOIN_PAYMENT', 'PENDING_INSTALLATION', 'DRAFT');
    return { isPublic: false, label: CARD_LABELS.DRAFT, reason: pending ? 'הכרטיס שמור ויפורסם אוטומטית בכתובת הקבועה מיד לאחר התקנת הגלופה' : 'הכרטיס שמור אך טרם פורסם' };
  }
  if (card.status === 'INACTIVE') return { isPublic: false, label: CARD_LABELS.INACTIVE, reason: 'הכרטיס הושבת ואינו מוצג לציבור' };
  const dunning = (await getSetting('billing.dunning')) as { disableRouteOnDebt: boolean };
  const publishEarly = (await getSetting('card.publishBeforeInstall')) as boolean;
  if (has('ACTIVE') || (has('PAST_DUE') && !dunning.disableRouteOnDebt) || (publishEarly && has('PENDING_INSTALLATION'))) {
    return { isPublic: true, label: CARD_LABELS.ACTIVE, reason: 'הכרטיס מפורסם ופתוח לכל מי שמחזיק בקישור' };
  }
  return { isPublic: false, label: 'מוסתר – המנוי אינו פעיל', reason: 'המנוי אינו פעיל ולכן הכרטיס מוסתר. מי שיפתח את הקישור יראה עמוד ניטרלי' };
}

export async function createCard(db: Tx, advertiserId: string, data: CardData, template: 'CLASSIC' | 'BOLD' | 'WARM', source: 'AI' | 'USER' | 'ADMIN', actor: Actor, aiOriginal?: unknown, reservedSlug?: string | null) {
  const clean = validateCardForPublish(data);
  const reservedFree = reservedSlug && !(await db.digitalCard.findUnique({ where: { slug: reservedSlug } }));
  const slug = reservedFree ? reservedSlug! : await uniqueSlug(db, clean.businessName || clean.fullName);
  const card = await db.digitalCard.create({ data: { advertiserId, slug, template, status: 'DRAFT', data: clean as never } });
  if (aiOriginal) await db.cardVersion.create({ data: { cardId: card.id, version: 0, data: aiOriginal as never, template, source: 'AI' } });
  await db.cardVersion.create({ data: { cardId: card.id, version: 1, data: clean as never, template, source, actorId: actor.id ?? null } });
  await audit(db, actor, 'DigitalCard', card.id, 'card.create', { after: { slug } });
  return card;
}

export async function updateCard(advertiserId: string, data: CardData, template: 'CLASSIC' | 'BOLD' | 'WARM' | undefined, actor: Actor, source: 'USER' | 'ADMIN') {
  return prisma.$transaction(async (tx) => {
    const card = await tx.digitalCard.findUnique({ where: { advertiserId } });
    if (!card) throw badRequest('אין כרטיס ביקור למפרסם');
    const clean = validateCardForPublish(data);
    const version = card.version + 1;
    const u = await tx.digitalCard.update({ where: { id: card.id }, data: { data: clean as never, template: template ?? card.template, version } });
    await tx.cardVersion.create({ data: { cardId: card.id, version, data: clean as never, template: u.template, source, actorId: actor.id ?? null } });
    await audit(tx, actor, 'DigitalCard', card.id, 'card.update', { before: card.data, after: clean });
    await notifyRouteChange(tx); // clears card cache too
    return u;
  });
}

/** Saves a card for an advertiser exactly once: creates it, or adds a new version if one already exists (never duplicates). */
export async function saveCardForAdvertiser(db: Tx, advertiserId: string, data: CardData, template: 'CLASSIC' | 'BOLD' | 'WARM', source: 'USER' | 'ADMIN', actor: Actor, opts: { aiOriginal?: unknown; reservedSlug?: string | null } = {}) {
  await db.$executeRawUnsafe(`SELECT 1 FROM "Advertiser" WHERE id=$1 FOR UPDATE`, advertiserId); // serializes double clicks
  const existing = await db.digitalCard.findUnique({ where: { advertiserId } });
  if (!existing) return createCard(db, advertiserId, data, template, source, actor, opts.aiOriginal, opts.reservedSlug);
  const clean = validateCardForPublish(data);
  const version = existing.version + 1;
  const u = await db.digitalCard.update({ where: { id: existing.id }, data: { data: clean as never, template, version } });
  await db.cardVersion.create({ data: { cardId: existing.id, version, data: clean as never, template, source, actorId: actor.id ?? null } });
  await audit(db, actor, 'DigitalCard', existing.id, 'card.update', { before: existing.data, after: clean });
  return u;
}

/** Initial card content built from what the advertiser already gave us (used when staff create a card). */
export function cardFromAdvertiser(a: { fullName: string; businessName: string; whatsapp: string; phone: string; email: string | null; address?: string | null; serviceAreas?: unknown; imageKind?: string | null; imageFileId?: string | null }, category?: { name: string; suggestedServices?: unknown } | null): CardData {
  return cardDataSchema.parse({
    fullName: a.fullName, businessName: a.businessName, title: category?.name ?? null, description: null,
    services: Array.isArray(category?.suggestedServices) ? (category!.suggestedServices as string[]).slice(0, 6) : [],
    whatsapp: a.whatsapp, phone: a.phone, email: a.email ?? '', website: '', facebook: '', instagram: '', linkedin: '',
    address: a.address ?? null, serviceAreas: Array.isArray(a.serviceAreas) ? (a.serviceAreas as string[]) : [],
    imageKind: (a.imageKind as 'ICON' | 'LOGO' | 'PHOTO') ?? 'ICON', imageFileId: a.imageFileId ?? null, aiSuggested: [],
  });
}

/** Staff create a card for a PLUS advertiser who has none (e.g. upgraded from BASIC, or a card that was never made). */
export async function createCardForAdvertiser(advertiserId: string, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT 1 FROM "Advertiser" WHERE id=$1 FOR UPDATE`, advertiserId); // concurrent clicks wait here
    const a = await tx.advertiser.findUniqueOrThrow({ where: { id: advertiserId }, include: { category: true, card: true, subscriptions: { where: { status: { notIn: ['CANCELLED', 'REJECTED'] } }, include: { plan: true } } } });
    if (a.card) return a.card; // idempotent: a second click returns the same card
    const sub = a.subscriptions[0];
    if (!sub || !((sub.plan.features ?? {}) as Record<string, boolean>).card) throw badRequest('כרטיס ביקור זמין רק למפרסם במסלול הכולל כרטיס (PLUS)');
    const card = await createCard(tx, a.id, cardFromAdvertiser(a as never, a.category as never), (a.category.defaultTemplate as 'CLASSIC') ?? 'CLASSIC', 'ADMIN', actor);
    if (sub.status === 'ACTIVE') await transitionCard(tx, card.id, 'ACTIVE', actor, 'כרטיס נוצר למנוי פעיל');
    await notifyRouteChange(tx);
    return tx.digitalCard.findUniqueOrThrow({ where: { id: card.id } });
  });
}

/** Staff publish / take down a card. Publishing requires a subscription that includes a card. */
export async function setCardStatus(cardId: string, to: 'ACTIVE' | 'INACTIVE', actor: Actor, reason: string) {
  return prisma.$transaction(async (tx) => {
    const c = await tx.digitalCard.findUniqueOrThrow({ where: { id: cardId }, include: { advertiser: { include: { subscriptions: { where: { status: { notIn: ['CANCELLED', 'REJECTED'] } }, include: { plan: true } } } } } });
    if (to === 'ACTIVE') {
      const ok = c.advertiser.subscriptions.some((s) => ((s.plan.features ?? {}) as Record<string, boolean>).card);
      if (!ok) throw badRequest('לא ניתן לפרסם: אין למפרסם מנוי פעיל במסלול הכולל כרטיס');
    }
    const u = await transitionCard(tx, c.id, to, actor, reason);
    await notifyRouteChange(tx); // QR redirects and card caches follow immediately
    return u;
  });
}

/** Card list for the control center (spec: all cards, searchable, with plan, status and public link). */
export async function listCards(q: { q?: string; status?: string; plan?: string; visibility?: string; take: number; skip: number }) {
  const where: Record<string, unknown> = {};
  if (q.status) where.status = q.status;
  const and: Record<string, unknown>[] = [];
  if (q.q) {
    const ph = normalizePhone(q.q);
    and.push({ OR: [
      { slug: { contains: q.q.toLowerCase() } },
      { advertiser: { OR: [{ fullName: { contains: q.q, mode: 'insensitive' } }, { businessName: { contains: q.q, mode: 'insensitive' } }, { advCode: { contains: q.q.toUpperCase() } }, ...(ph ? [{ phone: ph }] : [])] } },
    ] });
  }
  if (q.plan) and.push({ advertiser: { subscriptions: { some: { status: { notIn: ['CANCELLED', 'REJECTED'] }, plan: { code: q.plan } } } } });
  if (and.length) where.AND = and;
  const include = { advertiser: { include: { category: { include: { icons: { where: { isCurrent: true } } } }, subscriptions: { orderBy: { createdAt: 'desc' as const }, include: { plan: true } } } } };
  const all = q.visibility;
  const [cards, total] = await Promise.all([
    prisma.digitalCard.findMany({ where: where as never, include, orderBy: { updatedAt: 'desc' }, ...(all ? {} : { take: q.take, skip: q.skip }) }),
    prisma.digitalCard.count({ where: where as never }),
  ]);
  const since = new Date(Date.now() - 30 * 864e5);
  const ids = cards.map((c) => c.advertiserId);
  const act = await prisma.activityDaily.groupBy({ by: ['advertiserId'], where: { advertiserId: { in: ids }, date: { gte: since } }, _sum: { visitsPlaque: true, visitsShare: true, visitsDirect: true } });
  let rows = await Promise.all(cards.map(async (c) => {
    const live = c.advertiser.subscriptions.filter((s) => !['CANCELLED', 'REJECTED'].includes(s.status));
    const sub = live[0] ?? c.advertiser.subscriptions[0];
    const v = await cardVisibility(c, live);
    const d = c.data as Record<string, any>;
    const a = act.find((x) => x.advertiserId === c.advertiserId)?._sum;
    return {
      id: c.id, slug: c.slug, url: cardUrl(c.slug), status: c.status, statusLabel: v.label, isPublic: v.isPublic, visibilityReason: v.reason,
      template: c.template, version: c.version, createdAt: c.createdAt, updatedAt: c.updatedAt, publishedAt: c.publishedAt,
      imageUrl: d.imageKind && d.imageKind !== 'ICON' && d.imageFileId ? `/files/${d.imageFileId}` : null, iconSvg: c.advertiser.category.icons[0]?.svg ?? null,
      businessName: d.businessName || c.advertiser.businessName, fullName: d.fullName || c.advertiser.fullName,
      advertiserId: c.advertiserId, advCode: c.advertiser.advCode, category: c.advertiser.category.name,
      plan: sub?.plan.code ?? null, planName: sub?.plan.name ?? null, subscriptionStatus: sub?.status ?? null,
      visitsPlaque30: a?.visitsPlaque ?? 0, visitsShare30: (a?.visitsShare ?? 0) + (a?.visitsDirect ?? 0),
    };
  }));
  if (all) {
    rows = rows.filter((r) => (all === 'public' ? r.isPublic : !r.isPublic));
    return { rows: rows.slice(q.skip, q.skip + q.take), total: rows.length };
  }
  return { rows, total };
}
