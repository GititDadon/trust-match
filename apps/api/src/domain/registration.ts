// Advertiser registration — 13 screens (spec p.18–31) — and the host approval link (p.29).
import { prisma } from '../db.js';
import { config } from '../config.js';
import { decryptField, encryptField, randomToken, sha256, signPayload } from '../lib/crypto.js';
import { normalizePhone } from '../lib/phone.js';
import { audit, SYSTEM, type Actor } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { getSetting } from '../lib/settings.js';
import { recordScan } from './events.js';
import { raiseAlert, createTask } from './alerts.js';
import { notify, recipientForHost } from './notifications.js';
import { categoryView, processOtherText } from './catalog.js';
import { ai, factFilter } from '../ai/provider.js';
import { cardDataSchema, cardUrl, createCard, saveCardForAdvertiser, type CardData } from './cards.js';
import { signedFileUrl } from '../providers/storage.js';
import { transitionCard, transitionSubscription } from './state.js';
import { payments } from '../providers/payments.js';
import { chargePayment } from './billing.js';
import { fulfilPlaqueForSubscription } from './plaques.js';
import { magicLinkFor, ensureUser } from '../auth/magic.js';
import { randomCode } from '../lib/crypto.js';
import { registerJob, enqueue } from '../jobs/queue.js';
import { PROFESSIONS } from '../ai/dictionary.js';
import type { RegistrationDraft } from '@prisma/client';

export const resumeUrl = (token: string) => `${config.publicBaseUrl}/register/${token}`;

export async function findDraft(token: string) {
  const d = await prisma.registrationDraft.findUnique({ where: { resumeTokenHash: sha256(token) }, include: { host: true, plan: true, category: true } });
  if (!d) throw notFound('ההרשמה לא נמצאה');
  return d;
}

function draftToken(d: RegistrationDraft) {
  return decryptField(d.resumeTokenEnc);
}

async function touch(id: string, step: string) {
  const d = await prisma.registrationDraft.findUniqueOrThrow({ where: { id } });
  const log = ((d.stepLog as Record<string, string>[] | null) ?? []).concat({ step, at: new Date().toISOString() }).slice(-100);
  return prisma.registrationDraft.update({ where: { id }, data: { step, lastActivityAt: new Date(), stepLog: log as never } });
}

/** Screen 1 behind the scenes: decode host from /j/{code}, create draft, Join Scan Event. */
export async function startFromJoin(joinCode: string, ip: string, ua: string | undefined) {
  const host = await prisma.host.findUnique({ where: { joinCode } });
  const valid = !!host && host.status === 'ACTIVE' && host.joinCodeActive;
  await recordScan({ plaqueId: null, plaqueCode: joinCode, assignmentId: null, hostId: valid ? host!.id : null, advertiserId: null, type: valid ? 'JOIN' : 'JOIN_INVALID' }, ip, ua);
  if (!valid) {
    await raiseAlert({ type: 'INVALID_JOIN_CODE', severity: 'WARNING', title: `סריקת קוד הצטרפות לא תקין/מארח לא פעיל: ${joinCode}`, entityType: 'Host', entityId: host?.id, dedupeKey: `join-invalid-${joinCode}-${new Date().toISOString().slice(0, 10)}` });
  }
  return createDraft(valid ? host!.id : null);
}

export async function createDraft(hostId: string | null) {
  const token = randomToken(24);
  const d = await prisma.registrationDraft.create({ data: { resumeTokenHash: sha256(token), resumeTokenEnc: encryptField(token), hostId, step: 'landing' } });
  return { token, draft: d };
}

/** Public view of a draft — never exposes internal info. */
export async function draftView(token: string) {
  const d = await findDraft(token);
  const plans = await signupPlans();
  const cat = d.categoryId ? await categoryView(d.categoryId) : null;
  const approval = await prisma.hostApproval.findFirst({ where: { draftId: d.id }, orderBy: { createdAt: 'desc' } });
  const agreement = await prisma.agreement.findFirst({ where: { type: 'ADVERTISER', isCurrent: true } });
  const sub = d.subscriptionId ? await prisma.subscription.findUnique({ where: { id: d.subscriptionId }, include: { advertiser: true } }) : null;
  const joinPayment = d.subscriptionId ? await prisma.payment.findFirst({ where: { subscriptionId: d.subscriptionId, kind: 'JOIN_FEE' } }) : null;
  return {
    step: d.step,
    status: d.status,
    host: d.host && d.host.status === 'ACTIVE' ? { name: d.host.businessName } : null,
    category: cat,
    otherText: d.otherText,
    details: { fullName: d.fullName, businessName: d.businessName, phone: d.phone, whatsapp: d.whatsapp, email: d.email, phoneVerified: !!d.phoneVerifiedAt, contactConsent: d.contactConsent },
    planId: d.planId,
    plan: d.plan ? { id: d.plan.id, code: d.plan.code, name: d.plan.name, features: d.plan.features } : null,
    priceMonthly: d.priceMonthly,
    joinFee: d.joinFee,
    answers: d.answers,
    card: d.cardDraft,
    template: d.template ?? (cat?.defaultTemplate as string | undefined) ?? 'CLASSIC',
    imageKind: d.imageKind,
    imageFileId: d.imageFileId,
    cardApproved: !!d.cardApprovedAt,
    cardSlug: d.cardSlug,
    cardUrl: d.cardSlug ? cardUrl(d.cardSlug) : null,
    cardImageUrl: d.imageKind !== 'ICON' && d.imageFileId ? signedFileUrl(d.imageFileId, 3600) : null,
    cardPublic: await draftCardPublic(d.advertiserId),
    plans,
    approval: approval ? { status: approval.decision ?? (approval.expiresAt < new Date() ? 'EXPIRED' : 'PENDING'), sentAt: approval.createdAt } : null,
    agreement: agreement ? { version: agreement.version, title: agreement.title, body: agreement.body } : null,
    payment: joinPayment ? { status: joinPayment.status, failureReason: joinPayment.failureReason } : null,
    completion: sub && d.status === 'COMPLETED' ? { advCode: sub.advertiser.advCode, subscriptionStatus: sub.status, expectedInstallDate: sub.expectedInstallDate } : null,
    settings: { requireEmail: ((await getSetting('registration')) as { requireEmail: boolean }).requireEmail },
  };
}

export async function signupPlans() {
  const plans = await prisma.plan.findMany({ where: { status: 'ACTIVE', visibleInSignup: true, monthlyPrice: { not: null } }, orderBy: { sortOrder: 'asc' } });
  const joinFee = (await getSetting('billing.joinFee')) as number;
  return plans.map((p) => ({ id: p.id, code: p.code, name: p.name, description: p.description, monthlyPrice: p.monthlyPrice, features: p.features, highlights: p.highlights, joinFee }));
}

function assertEditable(d: RegistrationDraft) {
  if (!['IN_PROGRESS'].includes(d.status)) throw conflict('לא ניתן לערוך הרשמה שנשלחה לאישור');
}

export async function setCategory(token: string, categoryId: string) {
  const d = await findDraft(token);
  assertEditable(d);
  const c = await prisma.category.findUnique({ where: { id: categoryId } });
  // a public approved category, or the private (pending) category created for this registrant
  if (!c || !(c.status === 'APPROVED' || (c.status === 'PENDING_APPROVAL' && c.source === 'AI'))) throw badRequest('תחום לא זמין');
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { categoryId, template: c.defaultTemplate } });
  await touch(d.id, 'details');
  return draftView(token);
}

export async function submitOtherText(token: string, text: string) {
  const d = await findDraft(token);
  assertEditable(d);
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { otherText: text } });
  const r = await processOtherText(text, { draftId: d.id, actorKey: `draft:${d.id}` });
  if (r.status === 'MATCHED' || r.status === 'CREATED') {
    const c = await prisma.category.findUniqueOrThrow({ where: { id: r.categoryId } });
    await prisma.registrationDraft.update({ where: { id: d.id }, data: { categoryId: r.categoryId, template: c.defaultTemplate } });
    await touch(d.id, 'new_category');
    return { result: r, category: await categoryView(r.categoryId) };
  }
  return { result: r };
}

/** "Similar" outcome: user picked an existing category, or insisted on a new one. */
export async function resolveSimilar(token: string, choice: { categoryId?: string; createNew?: string }) {
  const d = await findDraft(token);
  assertEditable(d);
  if (choice.categoryId) return setCategory(token, choice.categoryId);
  if (!choice.createNew) throw badRequest('חסרה בחירה');
  const { createProposedCategory } = await import('./catalog.js');
  const r = await createProposedCategory(choice.createNew, d.otherText ?? choice.createNew, { draftId: d.id, actorKey: `draft:${d.id}` });
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { categoryId: r.categoryId } });
  return draftView(token);
}

export async function setDetails(token: string, input: { fullName: string; businessName: string; phone: string; whatsapp?: string; sameWhatsapp?: boolean; email?: string; contactConsent?: boolean }) {
  const d = await findDraft(token);
  assertEditable(d);
  const phone = normalizePhone(input.phone);
  if (!phone) throw badRequest('מספר טלפון לא תקין', { field: 'phone' });
  const whatsapp = input.sameWhatsapp !== false ? phone : normalizePhone(input.whatsapp);
  if (!whatsapp) throw badRequest('מספר וואטסאפ לא תקין', { field: 'whatsapp' });
  if (!input.fullName?.trim() || input.fullName.trim().length < 2) throw badRequest('שם מלא חובה', { field: 'fullName' });
  if (!input.businessName?.trim()) throw badRequest('שם העסק חובה', { field: 'businessName' });
  const reg = (await getSetting('registration')) as { requireEmail: boolean };
  if (reg.requireEmail && !input.email) throw badRequest('דוא"ל חובה', { field: 'email' });
  if (input.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) throw badRequest('דוא"ל לא תקין', { field: 'email' });
  // Existing number → suggest logging in (do not reveal details)
  const existing = await prisma.advertiser.findUnique({ where: { phone }, include: { subscriptions: true } });
  const live = existing?.subscriptions.some((s) => !['CANCELLED', 'REJECTED'].includes(s.status));
  if (live) return { existingAccount: true };
  const changedPhone = d.phone !== phone;
  await prisma.registrationDraft.update({
    where: { id: d.id },
    data: {
      fullName: input.fullName.trim(),
      businessName: input.businessName.trim(),
      phone,
      whatsapp,
      email: input.email?.trim() || null,
      contactConsent: !!input.contactConsent,
      phoneVerifiedAt: changedPhone ? null : d.phoneVerifiedAt,
    },
  });
  await touch(d.id, 'details');
  return { existingAccount: false, view: await draftView(token) };
}

export async function markPhoneVerified(token: string) {
  const d = await findDraft(token);
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { phoneVerifiedAt: new Date() } });
  await touch(d.id, 'plan');
}

export async function setPlan(token: string, planId: string) {
  const d = await findDraft(token);
  assertEditable(d);
  const plans = await signupPlans();
  const p = plans.find((x) => x.id === planId);
  if (!p) throw conflict('המסלול אינו זמין עוד. רעננו את הדף');
  // Price shown is stored as the actual price on the draft.
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { planId, priceMonthly: p.monthlyPrice, joinFee: p.joinFee } });
  await touch(d.id, 'mockup');
  return draftView(token);
}

export async function cardQuestions(token: string) {
  const d = await findDraft(token);
  if (!d.categoryId) throw badRequest('לא נבחר תחום');
  const cat = await prisma.category.findUniqueOrThrow({ where: { id: d.categoryId } });
  const key = `questions:${cat.id}`;
  const cached = await prisma.aiCache.findUnique({ where: { key } });
  if (cached) return cached.value;
  let qs;
  try {
    qs = await ai().questions(cat.name);
    const prof = PROFESSIONS.find((p) => p.name === cat.name);
    const services = (cat.suggestedServices as string[] | null) ?? prof?.services ?? [];
    qs = qs.map((q) => (q.key === 'services' && !q.options.length ? { ...q, options: services } : q));
    await prisma.aiJob.create({ data: { kind: 'QUESTIONS', provider: ai().name, model: ai().model, input: { category: cat.name }, output: qs as never, status: 'SUCCEEDED', categoryId: cat.id, draftId: d.id } });
  } catch (e: any) {
    // Fallback: fixed questionnaire
    const { GENERIC_QUESTIONS } = await import('../ai/dictionary.js');
    qs = GENERIC_QUESTIONS.map((q) => ({ key: q.key, title: q.title, type: q.type, optional: q.optional, options: 'options' in q ? [...q.options] : [] }));
    await prisma.aiJob.create({ data: { kind: 'QUESTIONS', provider: ai().name, model: ai().model, input: { category: cat.name }, status: 'FALLBACK', error: e?.message, categoryId: cat.id, draftId: d.id } });
  }
  await prisma.aiCache.upsert({ where: { key }, create: { key, value: qs as never }, update: { value: qs as never } });
  return qs;
}

export async function saveAnswers(token: string, answers: Record<string, unknown>) {
  const d = await findDraft(token);
  assertEditable(d);
  const merged = { ...((d.answers as Record<string, unknown>) ?? {}), ...answers };
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { answers: merged as never } });
  await touch(d.id, 'questionnaire');
  return merged;
}

export async function setImage(token: string, imageKind: 'ICON' | 'LOGO' | 'PHOTO', imageFileId: string | null) {
  const d = await findDraft(token);
  assertEditable(d);
  if (imageKind !== 'ICON' && imageFileId) {
    const f = await prisma.storedFile.findUnique({ where: { id: imageFileId } });
    if (!f || f.ownerType !== 'DRAFT' || f.ownerId !== d.id) throw badRequest('קובץ לא תקין');
  }
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { imageKind: imageKind === 'ICON' || !imageFileId ? 'ICON' : imageKind, imageFileId: imageKind === 'ICON' ? null : imageFileId } });
  await touch(d.id, 'image');
  return draftView(token);
}

/** Screen 10: AI-generated draft card (facts only), marked as suggestion; versions AI-original vs user edit. */
export async function generateCardDraft(token: string) {
  const d = await findDraft(token);
  assertEditable(d);
  if (!d.categoryId || !d.fullName) throw badRequest('חסרים פרטים');
  const cat = await prisma.category.findUniqueOrThrow({ where: { id: d.categoryId } });
  const a = (d.answers ?? {}) as Record<string, any>;
  const input = {
    fullName: d.fullName!,
    businessName: d.businessName ?? '',
    category: cat.name,
    services: (a.services ?? []) as string[],
    audience: (a.audience ?? []) as string[],
    segment: a.segment as string | undefined,
    unique: (a.unique ?? []) as string[],
  };
  let content: { title: string; description: string; services: string[] };
  let flagged: string[] = [];
  const t0 = Date.now();
  try {
    content = await ai().cardContent(input);
    const facts = JSON.stringify(input);
    const restricted = (cat.restrictedPhrases as string[] | null) ?? PROFESSIONS.find((p) => p.name === cat.name)?.restricted ?? [];
    const t = factFilter(content.title, facts, restricted);
    const ds = factFilter(content.description, facts, restricted);
    content = { ...content, title: t.text, description: ds.text };
    flagged = [...t.flagged, ...ds.flagged];
    await prisma.aiJob.create({ data: { kind: 'CARD_CONTENT', provider: ai().name, model: ai().model, input: input as never, output: { ...content, flagged } as never, status: 'SUCCEEDED', durationMs: Date.now() - t0, draftId: d.id, categoryId: cat.id, actorKey: `draft:${d.id}` } });
  } catch (e: any) {
    content = { title: cat.name, description: `${d.businessName ?? ''}`.trim(), services: input.services };
    await prisma.aiJob.create({ data: { kind: 'CARD_CONTENT', provider: ai().name, model: ai().model, input: input as never, status: 'FALLBACK', error: e?.message, draftId: d.id } });
  }
  const links = (a.links ?? {}) as Record<string, string>;
  const card: CardData = cardDataSchema.parse({
    fullName: d.fullName,
    businessName: d.businessName,
    title: content.title,
    description: content.description,
    services: content.services,
    whatsapp: d.whatsapp,
    phone: d.phone,
    email: d.email ?? '',
    website: links.website ?? '',
    facebook: links.facebook ?? '',
    instagram: links.instagram ?? '',
    linkedin: links.linkedin ?? '',
    serviceAreas: [],
    imageKind: d.imageKind as never,
    imageFileId: d.imageFileId,
    aiSuggested: ['title', 'description', 'services'],
  });
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { cardDraft: card as never, cardAiOriginal: card as never, template: d.template ?? cat.defaultTemplate } });
  await touch(d.id, 'card');
  return { card, template: d.template ?? cat.defaultTemplate, flagged };
}

export async function approveCard(token: string, card: CardData, template: 'CLASSIC' | 'BOLD' | 'WARM') {
  const d = await findDraft(token);
  assertEditable(d);
  const { validateCardForPublish } = await import('./cards.js');
  // The image is set only through the image step (file owned by this draft); never taken from the client's card JSON.
  const clean = validateCardForPublish({ ...card, imageKind: (d.imageKind ?? 'ICON') as never, imageFileId: d.imageKind === 'ICON' ? null : d.imageFileId });
  // The permanent public address is reserved now, so the registrant sees the real link right after creating the card.
  const { uniqueSlug } = await import('./cards.js');
  const cardSlug = d.cardSlug ?? (await uniqueSlug(prisma, clean.businessName || clean.fullName, d.id));
  await prisma.registrationDraft.update({ where: { id: d.id }, data: { cardDraft: clean as never, template, cardApprovedAt: new Date(), cardSlug } });
  await touch(d.id, 'submit');
  return draftView(token);
}

/** Submit → advertiser + subscription(PENDING_HOST_APPROVAL) + signed one-time host approval link via WhatsApp. */
export async function submitRegistration(token: string) {
  const d = await findDraft(token);
  assertEditable(d);
  if (!d.categoryId || !d.fullName || !d.phone || !d.planId || d.priceMonthly === null || d.joinFee === null) throw badRequest('ההרשמה אינה מלאה');
  if (!d.phoneVerifiedAt) throw badRequest('יש לאמת את מספר הטלפון');
  const features = (d.plan!.features ?? {}) as Record<string, boolean>;
  if (features.card && !d.cardApprovedAt) throw badRequest('יש לאשר את כרטיס הביקור');
  const res = await prisma.$transaction(async (tx) => {
    let adv = await tx.advertiser.findUnique({ where: { phone: d.phone! }, include: { subscriptions: true } });
    if (adv?.subscriptions.some((s) => !['CANCELLED', 'REJECTED'].includes(s.status))) throw conflict('המספר כבר רשום. ניתן להתחבר לאזור האישי');
    const advData = { fullName: d.fullName!, businessName: d.businessName!, categoryId: d.categoryId!, whatsapp: d.whatsapp!, email: d.email, imageKind: d.imageKind, imageFileId: d.imageFileId, contactConsent: d.contactConsent };
    adv = adv
      ? await tx.advertiser.update({ where: { id: adv.id }, data: advData, include: { subscriptions: true } })
      : await tx.advertiser.create({ data: { ...advData, phone: d.phone! }, include: { subscriptions: true } });
    const sub = await tx.subscription.create({
      data: { advertiserId: adv.id, hostId: d.hostId, planId: d.planId!, priceMonthly: d.priceMonthly!, joinFee: d.joinFee!, status: 'DRAFT' },
    });
    await transitionSubscription(tx, sub.id, 'PENDING_HOST_APPROVAL', { type: 'PUBLIC', label: 'registrant' }, { reason: 'הרשמה נשלחה' });
    // The registration image now belongs to the advertiser (still private until the card is published).
    if (d.imageFileId) await tx.storedFile.updateMany({ where: { id: d.imageFileId, ownerType: 'DRAFT', ownerId: d.id }, data: { ownerType: 'ADVERTISER', ownerId: adv.id } });
    // The approved card is stored as the advertiser's card right away (unpublished), at the address reserved on approval.
    if (features.card && d.cardDraft) {
      await saveCardForAdvertiser(tx, adv.id, d.cardDraft as CardData, (d.template ?? 'CLASSIC') as never, 'USER', { type: 'PUBLIC', label: 'registrant' }, { aiOriginal: d.cardAiOriginal ?? undefined, reservedSlug: d.cardSlug });
    }
    await tx.registrationDraft.update({ where: { id: d.id }, data: { status: 'PENDING_HOST', step: 'pending_host', advertiserId: adv.id, subscriptionId: sub.id } });
    await audit(tx, { type: 'PUBLIC', label: 'registrant' }, 'RegistrationDraft', d.id, 'registration.submitted', { after: { advertiserId: adv.id, subscriptionId: sub.id } });
    return { adv, sub };
  });
  if (d.hostId) await sendHostApproval(d.id);
  else {
    await createTask({ type: 'OPS', title: `בקשת הצטרפות ללא מארח – ${d.fullName}`, details: 'קוד הצטרפות לא תקין או חסר. יש לשייך מארח ולשלוח בקשת אישור.', entityType: 'RegistrationDraft', entityId: d.id });
  }
  await raiseAlert({ type: 'NEW_ADVERTISER', title: `בקשת הצטרפות חדשה – ${d.fullName} (${d.category?.name ?? ''})`, entityType: 'Advertiser', entityId: res.adv.id, dedupeKey: `new-adv-req-${res.sub.id}` });
  return draftView(token);
}

export async function sendHostApproval(draftId: string, opts: { actor?: Actor } = {}) {
  const d = await prisma.registrationDraft.findUniqueOrThrow({ where: { id: draftId }, include: { host: true, category: true } });
  if (!d.hostId || !d.host) throw badRequest('לא שויך מארח');
  if (d.status !== 'PENDING_HOST') throw conflict('הבקשה אינה ממתינה לאישור מארח');
  const cfg = (await getSetting('approvals.hostLink')) as { ttlHours: number };
  const token = randomToken(24);
  await prisma.hostApproval.updateMany({ where: { draftId, usedAt: null }, data: { expiresAt: new Date() } }); // invalidate previous links
  await prisma.hostApproval.create({ data: { draftId, hostId: d.hostId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + cfg.ttlHours * 3600_000) } });
  await notify('host_approval_request', await recipientForHost(d.hostId), {
    owner: d.host.ownerName,
    advertiser: d.fullName,
    category: d.category?.name ?? '',
    host: d.host.businessName,
    link: `${config.publicBaseUrl}/a/${token}`,
  });
  if (opts.actor) await audit(prisma, opts.actor, 'RegistrationDraft', draftId, 'host_approval.resent');
  return token;
}

/** What the host sees: name, category, business name only — no plan, no price. */
export async function approvalView(token: string) {
  const a = await prisma.hostApproval.findUnique({ where: { tokenHash: sha256(token) }, include: { draft: { include: { category: true } }, host: true } });
  if (!a) throw notFound('הקישור אינו תקין');
  const state = a.usedAt ? 'USED' : a.expiresAt < new Date() ? 'EXPIRED' : 'OPEN';
  return { state, decision: a.decision, hostName: a.host.businessName, ownerName: a.host.ownerName, advertiser: { fullName: a.draft.fullName, category: a.draft.category?.name ?? '', businessName: a.draft.businessName } };
}

export async function decideApproval(token: string, decision: 'APPROVE' | 'REJECT', reason: string | undefined, ip: string, ua: string | undefined) {
  const a = await prisma.hostApproval.findUnique({ where: { tokenHash: sha256(token) } });
  if (!a) throw notFound('הקישור אינו תקין');
  if (a.usedAt) throw conflict('הקישור כבר נוצל');
  if (a.expiresAt < new Date()) throw conflict('תוקף הקישור פג. ניתן לבקש שליחה מחדש');
  const draft = await prisma.$transaction(async (tx) => {
    // single-use: conditional update guards against double clicks / replays
    const upd = await tx.hostApproval.updateMany({ where: { id: a.id, usedAt: null }, data: { usedAt: new Date(), decision: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', reason: reason?.slice(0, 500), ip, userAgent: ua?.slice(0, 300) } });
    if (!upd.count) throw conflict('הקישור כבר נוצל');
    const d = await tx.registrationDraft.findUniqueOrThrow({ where: { id: a.draftId } });
    const actor: Actor = { type: 'HOST', id: a.hostId, label: 'host-approval-link', ip };
    if (decision === 'APPROVE') {
      await transitionSubscription(tx, d.subscriptionId!, 'PENDING_JOIN_PAYMENT', actor, { event: 'HOST_APPROVED', reason: 'המארח אישר' });
      await tx.registrationDraft.update({ where: { id: d.id }, data: { status: 'HOST_APPROVED', step: 'payment' } });
    } else {
      await transitionSubscription(tx, d.subscriptionId!, 'REJECTED', actor, { reason: reason ?? 'המארח דחה' });
      await tx.registrationDraft.update({ where: { id: d.id }, data: { status: 'HOST_REJECTED', step: 'rejected' } });
    }
    await audit(tx, actor, 'HostApproval', a.id, `host_approval.${decision.toLowerCase()}`, { reason });
    return d;
  });
  const recipient = { type: 'ADVERTISER' as const, id: draft.advertiserId, phone: draft.whatsapp ?? draft.phone };
  const resume = draftToken(draft);
  if (decision === 'APPROVE') {
    await notify('host_approved', recipient, { name: draft.fullName, link: resume ? resumeUrl(resume) : config.publicBaseUrl }, { dedupeKey: `host-approved-${a.id}` });
  } else {
    await notify('host_rejected', recipient, { name: draft.fullName }, { dedupeKey: `host-rejected-${a.id}` });
    await raiseAlert({ type: 'HOST_REJECTED', severity: 'INFO', title: `מארח דחה בקשת הצטרפות – ${draft.fullName}`, entityType: 'RegistrationDraft', entityId: draft.id });
  }
  return { ok: true };
}

/** Advertiser asks to resend an expired approval link. */
export async function resendApproval(token: string) {
  const d = await findDraft(token);
  const last = await prisma.hostApproval.findFirst({ where: { draftId: d.id }, orderBy: { createdAt: 'desc' } });
  if (last && !last.usedAt && last.expiresAt > new Date()) throw conflict('הבקשה עדיין בתוקף וממתינה למארח');
  await sendHostApproval(d.id);
  return draftView(token);
}

/** Admin override of host approval — only if the setting explicitly allows it (open decision). */
export async function adminApproveWithoutHost(draftId: string, actor: Actor, reason: string) {
  const allowed = await getSetting('approvals.adminOverrideHostApproval');
  if (!allowed) throw conflict('אישור מנהל במקום המארח אינו מאופשר בהגדרות (החלטה פתוחה)');
  const { requestApproval } = await import('./approvals.js');
  return requestApproval(prisma, { type: 'HOST_APPROVAL_OVERRIDE', title: 'אישור הצטרפות ללא מארח', entityType: 'RegistrationDraft', entityId: draftId, payload: { draftId, reason }, requestedById: actor.id });
}

// ───────── screen 12: terms & payment ─────────
export async function startPayment(token: string, input: { agreementVersion: string; consent: boolean }, ip: string, ua: string | undefined) {
  const d = await findDraft(token);
  if (!['HOST_APPROVED', 'PAYMENT_FAILED'].includes(d.status)) throw conflict('התשלום זמין רק לאחר אישור המארח');
  if (!input.consent) throw badRequest('יש לאשר את תנאי ההתקשרות');
  const agreement = await prisma.agreement.findFirst({ where: { type: 'ADVERTISER', isCurrent: true } });
  if (!agreement || agreement.version !== input.agreementVersion) throw conflict('גרסת ההסכם עודכנה. יש לעיין בה שוב');
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: d.subscriptionId! } });
  await prisma.agreementAcceptance.create({ data: { agreementId: agreement.id, advertiserId: d.advertiserId, draftId: d.id, hash: agreement.hash, ip, userAgent: ua?.slice(0, 300) } });
  const key = `join:${sub.id}`;
  let p = await prisma.payment.findUnique({ where: { idempotencyKey: key } });
  if (!p) {
    p = await prisma.payment.create({
      data: { advertiserId: sub.advertiserId, subscriptionId: sub.id, draftId: d.id, kind: 'JOIN_FEE', periodKey: 'JOIN', amount: sub.joinFee, idempotencyKey: key, provider: payments().name, description: 'דמי הצטרפות חד-פעמיים' },
    });
  }
  if (p.status === 'SUCCEEDED') throw conflict('התשלום כבר בוצע');
  const session = signPayload({ p: p.id, d: d.id, r: `/register/${token}` }, 30 * 60);
  return { hostedUrl: `/sandbox/pay/${session}`, paymentId: p.id, amount: p.amount, isSandbox: payments().isSandbox };
}

/** Called by the hosted (sandbox) payment page after tokenisation — server-side charge, never trusts the browser result. */
export async function payWithToken(paymentId: string, tok: { token: string; last4: string; expiry: string }) {
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (p.kind !== 'JOIN_FEE') throw badRequest('תשלום לא תקין');
  await prisma.subscription.update({ where: { id: p.subscriptionId! }, data: { paymentToken: tok.token, cardLast4: tok.last4, cardExpiry: tok.expiry } });
  const res = await chargePayment(p.id, { token: tok.token });
  if (res.status === 'FAILED' && p.draftId) await prisma.registrationDraft.update({ where: { id: p.draftId }, data: { status: 'PAYMENT_FAILED' } });
  if (res.status === 'SUCCEEDED') await completeJoin(p.id).catch(() => enqueue('join.fulfil', { paymentId: p.id }, { dedupeKey: `join-fulfil-${p.id}` }));
  return prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
}

/** Screen 13 behind the scenes — idempotent. Only after a provider-verified join payment. */
export async function completeJoin(paymentId: string) {
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (p.status !== 'SUCCEEDED' || p.kind !== 'JOIN_FEE') return;
  const done = await prisma.$transaction(async (tx) => {
    const sub = await tx.subscription.findUniqueOrThrow({ where: { id: p.subscriptionId! }, include: { plan: true, advertiser: { include: { card: true } } } });
    if (sub.status !== 'PENDING_JOIN_PAYMENT') return null;
    await transitionSubscription(tx, sub.id, 'PENDING_INSTALLATION', SYSTEM, { event: 'PAYMENT_SUCCEEDED', reason: 'דמי הצטרפות שולמו' });
    let advCode = sub.advertiser.advCode;
    for (let i = 0; !advCode && i < 5; i++) {
      const c = `ADV-${randomCode(6)}`;
      if (!(await tx.advertiser.findUnique({ where: { advCode: c } }))) advCode = c;
    }
    await tx.advertiser.update({ where: { id: sub.advertiserId }, data: { advCode, status: 'ACTIVE' } });
    await tx.agreementAcceptance.updateMany({ where: { draftId: p.draftId, advertiserId: null }, data: { advertiserId: sub.advertiserId } });
    const draft = p.draftId ? await tx.registrationDraft.findUnique({ where: { id: p.draftId } }) : null;
    const features = (sub.plan.features ?? {}) as Record<string, boolean>;
    if (features.card && draft?.cardDraft) {
      // Registrations submitted before cards were saved at submission still get their card here.
      const card = sub.advertiser.card ?? (await createCard(tx, sub.advertiserId, draft.cardDraft as CardData, (draft.template ?? 'CLASSIC') as never, 'USER', SYSTEM, draft.cardAiOriginal ?? undefined, draft.cardSlug));
      const publishEarly = await getSetting('card.publishBeforeInstall');
      if (publishEarly) await transitionCard(tx, card.id, 'ACTIVE', SYSTEM, 'פרסום לפני התקנה (הגדרה)');
    }
    if (draft) await tx.registrationDraft.update({ where: { id: draft.id }, data: { status: 'COMPLETED', step: 'done' } });
    if (draft?.imageFileId) await tx.storedFile.updateMany({ where: { id: draft.imageFileId, OR: [{ ownerType: 'DRAFT', ownerId: draft.id }, { ownerType: 'ADVERTISER', ownerId: sub.advertiserId }] }, data: { ownerType: 'ADVERTISER', ownerId: sub.advertiserId, isPublic: true } });
    return sub;
  });
  if (!done) return;
  await ensureUser({ advertiserId: done.advertiserId });
  const plaque = await fulfilPlaqueForSubscription(done.id, SYSTEM).catch(async (e) => {
    await createTask({ type: 'OPS', title: 'שיוך גלופה נכשל לאחר תשלום', details: String(e?.message ?? e), entityType: 'Subscription', entityId: done.id });
    return null;
  });
  const adv = await prisma.advertiser.findUniqueOrThrow({ where: { id: done.advertiserId } });
  const host = done.hostId ? await prisma.host.findUnique({ where: { id: done.hostId } }) : null;
  await notify('welcome', { type: 'ADVERTISER', id: adv.id, phone: adv.whatsapp, email: adv.email }, {
    name: adv.fullName,
    host: host?.businessName ?? '',
    link: await magicLinkFor({ advertiserId: adv.id }),
  }, { dedupeKey: `welcome-${done.id}` });
  await raiseAlert({ type: 'NEW_ADVERTISER', title: `מפרסם חדש הצטרף – ${adv.fullName} (${adv.advCode})`, entityType: 'Advertiser', entityId: adv.id, dedupeKey: `new-adv-${done.id}` });
  return plaque;
}

registerJob('join.fulfil', async (d: { paymentId: string }) => {
  await completeJoin(d.paymentId);
});

/** Reminder for registrations not completed — only with explicit contact consent (spec p.70 #8). */
export async function remindAbandonedDrafts() {
  const cfg = (await getSetting('registration')) as { reminderAfterHours: number; maxReminders: number };
  const before = new Date(Date.now() - cfg.reminderAfterHours * 3600_000);
  const drafts = await prisma.registrationDraft.findMany({ where: { status: 'IN_PROGRESS', lastActivityAt: { lt: before }, phone: { not: null }, reminderCount: { lt: cfg.maxReminders } } });
  let sent = 0;
  for (const d of drafts) {
    if (!d.contactConsent) continue;
    const t = draftToken(d);
    if (!t) continue;
    await notify('registration_reminder', { type: 'PHONE', phone: d.whatsapp ?? d.phone }, { name: d.fullName ?? '', link: resumeUrl(t) }, { consent: d.contactConsent, dedupeKey: `reg-reminder-${d.id}-${d.reminderCount}` });
    await prisma.registrationDraft.update({ where: { id: d.id }, data: { reminderCount: { increment: 1 } } });
    sent++;
  }
  return sent;
}

/** Host approval reminders (open: timing/count — parameters). */
export async function remindHostApprovals() {
  const cfg = (await getSetting('approvals.hostLink')) as { reminderAfterHours: number; maxReminders: number };
  const list = await prisma.hostApproval.findMany({
    where: { usedAt: null, expiresAt: { gt: new Date() }, reminders: { lt: cfg.maxReminders }, createdAt: { lt: new Date(Date.now() - cfg.reminderAfterHours * 3600_000) } },
    include: { draft: { include: { category: true } }, host: true },
  });
  for (const a of list) {
    await notify('host_approval_reminder', await recipientForHost(a.hostId), { owner: a.host.ownerName, advertiser: a.draft.fullName, category: a.draft.category?.name ?? '' }, { dedupeKey: `host-rem-${a.id}-${a.reminders}` });
    await prisma.hostApproval.update({ where: { id: a.id }, data: { reminders: { increment: 1 } } });
  }
  return list.length;
}

async function draftCardPublic(advertiserId: string | null) {
  if (!advertiserId) return false;
  const c = await prisma.digitalCard.findUnique({ where: { advertiserId }, include: { advertiser: { include: { subscriptions: { where: { status: { notIn: ['CANCELLED', 'REJECTED'] } } } } } } });
  if (!c) return false;
  const { cardVisibility } = await import('./cards.js');
  return (await cardVisibility(c)).isPublic;
}
