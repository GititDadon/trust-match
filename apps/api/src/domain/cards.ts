// Digital business card (PLUS): versions, slug, templates, publish rules (spec p.28, 35–37, 40).
import { prisma, type Tx } from '../db.js';
import { slugify } from '../lib/normalize.js';
import { randomCode } from '../lib/crypto.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { notifyRouteChange } from './routing.js';
import { z } from 'zod';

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

export async function uniqueSlug(db: Tx | typeof prisma, base: string) {
  const root = slugify(base);
  let slug = root;
  for (let i = 0; i < 20; i++) {
    if (!(await db.digitalCard.findUnique({ where: { slug } }))) return slug;
    slug = `${root}-${randomCode(4).toLowerCase()}`; // slug taken → add suffix (spec p.28)
  }
  throw new Error('slug generation failed');
}

export async function createCard(db: Tx, advertiserId: string, data: CardData, template: 'CLASSIC' | 'BOLD' | 'WARM', source: 'AI' | 'USER' | 'ADMIN', actor: Actor, aiOriginal?: unknown) {
  const clean = validateCardForPublish(data);
  const slug = await uniqueSlug(db, clean.businessName || clean.fullName);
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
