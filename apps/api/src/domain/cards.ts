// Digital business card (PLUS): versions, slug, templates, publish rules (spec p.28, 35–37, 40).
import { signedFileUrl } from '../providers/storage.js';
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
 * The ONE rule for who may see a card (used by the public page, vCard, click tracking, QR routing, portal and admin).
 * A card is public only when it is published (ACTIVE), its advertiser has a subscription whose plan includes a card, and
 * that subscription lets the destination work: ACTIVE; PAST_DUE only when the debt policy keeps destinations working
 * (open decision #9: `routing.inactiveBehavior.PAST_DUE` = ACTIVE_DESTINATION and `billing.dunning.disableRouteOnDebt` off);
 * PENDING_INSTALLATION only if the company decided so (`card.publishBeforeInstall`, open decision). FROZEN, CANCELLED,
 * REJECTED and the pre-payment states never expose the card.
 */
/** The open-decision settings that decide whether a subscription shows its card (read once per request). */
export interface CardPolicy { pastDueShows: boolean; beforeInstall: boolean }
export async function cardPolicy(): Promise<CardPolicy> {
  const behaviour = (await getSetting('routing.inactiveBehavior')) as Record<string, string>;
  const dunning = (await getSetting('billing.dunning')) as { disableRouteOnDebt: boolean };
  return { pastDueShows: behaviour.PAST_DUE === 'ACTIVE_DESTINATION' && !dunning.disableRouteOnDebt, beforeInstall: Boolean(await getSetting('card.publishBeforeInstall')) };
}
const planHasCard = (plan: { features: unknown } | null | undefined) => !!((plan?.features ?? {}) as Record<string, boolean>).card;
/** Subscription statuses that show the card under the given policy (the same rule, as data for a database filter). */
export const showingStatuses = (pol: CardPolicy): SubscriptionStatus[] => ['ACTIVE', ...(pol.pastDueShows ? ['PAST_DUE' as const] : []), ...(pol.beforeInstall ? ['PENDING_INSTALLATION' as const] : [])];
export function subscriptionShowsCardWith(sub: { status: SubscriptionStatus; plan: { features: unknown } | null }, pol: CardPolicy) {
  return planHasCard(sub.plan) && showingStatuses(pol).includes(sub.status);
}
export async function subscriptionShowsCard(sub: { status: SubscriptionStatus; plan: { features: unknown } | null }) {
  return subscriptionShowsCardWith(sub, await cardPolicy());
}

type SubForVisibility = { status: SubscriptionStatus; plan: { features: unknown } | null };
/** Pure form of cardVisibility for callers that already loaded the subscriptions (lists: no query per card). */
export function cardVisibilityFrom(card: { status: CardStatus }, allSubs: SubForVisibility[], pol: CardPolicy) {
  const subs = allSubs.filter((x) => x.status !== 'CANCELLED' && x.status !== 'REJECTED');
  const has = (...st: SubscriptionStatus[]) => subs.some((x) => st.includes(x.status));
  if (card.status === 'DRAFT') {
    const pending = has('PENDING_HOST_APPROVAL', 'PENDING_JOIN_PAYMENT', 'PENDING_INSTALLATION', 'DRAFT');
    return { isPublic: false, label: CARD_LABELS.DRAFT, reason: pending ? 'הכרטיס שמור ויפורסם אוטומטית בכתובת הקבועה מיד לאחר התקנת הגלופה' : 'הכרטיס שמור אך טרם פורסם' };
  }
  if (card.status === 'INACTIVE') return { isPublic: false, label: CARD_LABELS.INACTIVE, reason: 'הכרטיס הושבת ואינו מוצג לציבור' };
  if (subs.some((sb) => subscriptionShowsCardWith(sb, pol))) return { isPublic: true, label: CARD_LABELS.ACTIVE, reason: 'הכרטיס מפורסם ופתוח לכל מי שמחזיק בקישור' };
  if (subs.length && !subs.some((x) => planHasCard(x.plan))) {
    return { isPublic: false, label: 'מוסתר – המסלול אינו כולל כרטיס', reason: 'המסלול הנוכחי אינו כולל כרטיס ביקור, ולכן הכרטיס מוסתר' };
  }
  return { isPublic: false, label: 'מוסתר – המנוי אינו פעיל', reason: 'המנוי אינו פעיל ולכן הכרטיס מוסתר. מי שיפתח את הקישור יראה עמוד ניטרלי' };
}

/** The ONE rule for a single card (public page, vCard, clicks, QR, portal, admin, share QR). */
export async function cardVisibility(card: { status: CardStatus; advertiserId: string }) {
  const subs = await prisma.subscription.findMany({ where: { advertiserId: card.advertiserId, status: { notIn: ['CANCELLED', 'REJECTED'] } }, include: { plan: true } });
  return cardVisibilityFrom(card, subs, await cardPolicy());
}

/** The same rule as a database filter: lists, counts and pagination filter by visibility in SQL, never in memory. */
export function publicCardWhere(pol: CardPolicy) {
  return { status: 'ACTIVE' as const, advertiser: { subscriptions: { some: { status: { in: showingStatuses(pol) }, plan: { features: { path: ['card'], equals: true } } } } } };
}

/** Who is looking: the card owner, or staff with advertisers.read who completed 2FA, may preview a non-public card. */
export interface CardViewer { kind: string; advertiserId?: string | null; permissions: Set<string>; requires2fa?: boolean; mfaPassed?: boolean }
export function canPreviewCard(viewer: CardViewer | undefined | null, advertiserId: string) {
  if (!viewer) return false;
  if (viewer.kind === 'ADVERTISER') return viewer.advertiserId === advertiserId;
  if (viewer.kind === 'STAFF') return (!viewer.requires2fa || !!viewer.mfaPassed) && viewer.permissions.has('advertisers.read');
  return false;
}

/** Rejects a card whose image file is not an image owned by this advertiser (stops reuse of another user's file). */
export async function assertCardImage(db: Tx | typeof prisma, data: { imageKind?: string | null; imageFileId?: string | null }, advertiserId: string) {
  if (!data.imageFileId || data.imageKind === 'ICON') return;
  if (!(await cardImageAllowed(db, data.imageFileId, advertiserId))) throw badRequest('קובץ התמונה אינו שייך למפרסם');
}

/** A file may appear on a card only if it is an image that belongs to that advertiser (or to its registration draft). */
export async function cardImageAllowed(db: Tx | typeof prisma, fileId: string | null | undefined, advertiserId: string | null, draftId?: string | null) {
  if (!fileId) return false;
  const f = await db.storedFile.findUnique({ where: { id: fileId } });
  if (!f || !f.mime.startsWith('image/')) return false;
  return (!!advertiserId && f.ownerType === 'ADVERTISER' && f.ownerId === advertiserId) || (!!draftId && f.ownerType === 'DRAFT' && f.ownerId === draftId);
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
    await tx.$executeRawUnsafe(`SELECT 1 FROM "Advertiser" WHERE id=$1 FOR UPDATE`, advertiserId);
    const card = await tx.digitalCard.findUnique({ where: { advertiserId } });
    if (!card) {
      // No card yet (e.g. after an upgrade): create it as an unpublished draft at a new permanent address.
      const a = await tx.advertiser.findUnique({ where: { id: advertiserId } });
      if (!a) throw badRequest('המפרסם לא נמצא');
      const created = await saveCardForAdvertiser(tx, advertiserId, data, template ?? 'CLASSIC', source, actor);
      await notifyRouteChange(tx);
      return created;
    }
    const clean = validateCardForPublish(data);
    await assertCardImage(tx, clean, advertiserId);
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
  const clean = validateCardForPublish(data);
  await assertCardImage(db, clean, advertiserId);
  if (!existing) return createCard(db, advertiserId, data, template, source, actor, opts.aiOriginal, opts.reservedSlug);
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
export const CARD_SORTS = ['updated', 'created', 'name', 'visits'] as const;
export type CardListQuery = { q?: string; status?: string; plan?: string; visibility?: string; categoryId?: string; sort?: (typeof CARD_SORTS)[number]; group?: boolean; take: number; skip: number };

/**
 * Cards list for the control center (list and gallery share it). Search, filters, sort, grouping order, counts, category
 * facets and pagination all run in the database; only one page of cards is loaded, with its subscriptions included,
 * so visibility costs no extra query per card (QA 02/07).
 */
export async function listCards(q: CardListQuery) {
  const pol = await cardPolicy();
  const base: Record<string, unknown>[] = [];
  if (q.status) base.push({ status: q.status });
  if (q.q) {
    const ph = normalizePhone(q.q);
    base.push({ OR: [
      { slug: { contains: q.q.toLowerCase() } },
      { data: { path: ['title'], string_contains: q.q } },
      { data: { path: ['businessName'], string_contains: q.q } },
      { advertiser: { OR: [{ fullName: { contains: q.q, mode: 'insensitive' } }, { businessName: { contains: q.q, mode: 'insensitive' } }, { advCode: { contains: q.q.toUpperCase() } }, { category: { name: { contains: q.q, mode: 'insensitive' } } }, ...(ph ? [{ phone: ph }] : [])] } },
    ] });
  }
  if (q.plan) base.push({ advertiser: { subscriptions: { some: { status: { notIn: ['CANCELLED', 'REJECTED'] }, plan: { code: q.plan } } } } });
  if (q.visibility === 'public') base.push(publicCardWhere(pol));
  if (q.visibility === 'hidden') base.push({ NOT: publicCardWhere(pol) });
  const whereNoCat = { AND: base };
  const where = { AND: [...base, ...(q.categoryId ? [{ advertiser: { categoryId: q.categoryId } }] : [])] };

  const sort = q.sort ?? 'updated';
  const order: Record<string, unknown>[] = [];
  if (q.group) order.push({ advertiser: { category: { name: 'asc' } } });
  if (sort === 'created') order.push({ createdAt: 'desc' });
  else if (sort === 'name') order.push({ advertiser: { businessName: 'asc' } });
  else order.push({ updatedAt: 'desc' });
  order.push({ id: 'asc' }); // stable pages

  const since = new Date(Date.now() - 30 * 864e5);
  const include = { advertiser: { include: { category: { include: { icons: { where: { isCurrent: true } } } }, subscriptions: { orderBy: { createdAt: 'desc' as const }, include: { plan: true, host: { select: { businessName: true } } } } } } };
  let cards;
  if (sort === 'visits') {
    // Ordering by 30-day visits: rank the matching ids (ids + sums only, no card bodies), then load one page.
    const ids = await prisma.digitalCard.findMany({ where: where as never, select: { id: true, advertiserId: true, updatedAt: true, advertiser: { select: { category: { select: { name: true } } } } } });
    const sums = await prisma.activityDaily.groupBy({ by: ['advertiserId'], where: { advertiserId: { in: ids.map((x) => x.advertiserId) }, date: { gte: since } }, _sum: { visitsPlaque: true, visitsShare: true, visitsDirect: true } });
    const v = new Map(sums.map((x) => [x.advertiserId, (x._sum.visitsPlaque ?? 0) + (x._sum.visitsShare ?? 0) + (x._sum.visitsDirect ?? 0)]));
    ids.sort((a, b) => (q.group ? a.advertiser.category.name.localeCompare(b.advertiser.category.name, 'he') : 0) || (v.get(b.advertiserId) ?? 0) - (v.get(a.advertiserId) ?? 0) || b.updatedAt.getTime() - a.updatedAt.getTime() || a.id.localeCompare(b.id));
    const pageIds = ids.slice(q.skip, q.skip + q.take).map((x) => x.id);
    const got = await prisma.digitalCard.findMany({ where: { id: { in: pageIds } }, include });
    cards = pageIds.map((id) => got.find((c) => c.id === id)!).filter(Boolean);
  } else {
    cards = await prisma.digitalCard.findMany({ where: where as never, include, orderBy: order as never, take: q.take, skip: q.skip });
  }
  const [total, all, published, catCounts] = await Promise.all([
    prisma.digitalCard.count({ where: where as never }),
    prisma.digitalCard.count(),
    prisma.digitalCard.count({ where: publicCardWhere(pol) as never }),
    prisma.advertiser.groupBy({ by: ['categoryId'], where: { card: { is: whereNoCat as never } }, _count: { _all: true } }),
  ]);
  const catRows = await prisma.category.findMany({ where: { id: { in: catCounts.map((c) => c.categoryId) } }, select: { id: true, name: true, icons: { where: { isCurrent: true }, select: { svg: true } } } });
  const categories = catRows.map((c) => ({ id: c.id, name: c.name, icon: c.icons[0]?.svg ?? null, count: catCounts.find((x) => x.categoryId === c.id)?._count._all ?? 0 })).sort((a, b) => a.name.localeCompare(b.name, 'he'));

  const act = await prisma.activityDaily.groupBy({ by: ['advertiserId'], where: { advertiserId: { in: cards.map((c) => c.advertiserId) }, date: { gte: since } }, _sum: { visitsPlaque: true, visitsShare: true, visitsDirect: true } });
  const rows = cards.map((c) => {
    const live = c.advertiser.subscriptions.filter((s) => !['CANCELLED', 'REJECTED'].includes(s.status));
    const sub = live[0] ?? c.advertiser.subscriptions[0];
    const v = cardVisibilityFrom(c, c.advertiser.subscriptions, pol);
    const d = c.data as Record<string, any>;
    const a = act.find((x) => x.advertiserId === c.advertiserId)?._sum;
    return {
      id: c.id, slug: c.slug, url: cardUrl(c.slug), status: c.status, statusLabel: v.label, isPublic: v.isPublic, visibilityReason: v.reason,
      template: c.template, version: c.version, createdAt: c.createdAt, updatedAt: c.updatedAt, publishedAt: c.publishedAt,
      imageUrl: d.imageKind && d.imageKind !== 'ICON' && d.imageFileId ? signedFileUrl(d.imageFileId, 3600) : null, iconSvg: c.advertiser.category.icons[0]?.svg ?? null,
      businessName: d.businessName || c.advertiser.businessName, fullName: d.fullName || c.advertiser.fullName,
      advertiserId: c.advertiserId, advCode: c.advertiser.advCode, category: c.advertiser.category.name, categoryId: c.advertiser.categoryId, title: d.title ?? null,
      plan: sub?.plan.code ?? null, planName: sub?.plan.name ?? null, subscriptionStatus: sub?.status ?? null, hostName: sub?.host?.businessName ?? null,
      services: (Array.isArray(d.services) ? d.services : []).slice(0, 3).map(String), hasWhatsapp: !!d.whatsapp, hasPhone: !!d.phone,
      visitsPlaque30: a?.visitsPlaque ?? 0, visitsShare30: (a?.visitsShare ?? 0) + (a?.visitsDirect ?? 0),
    };
  });
  return { rows, total, counts: { all, published }, categories };
}
