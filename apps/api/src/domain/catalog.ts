// Category pipeline (12 steps, spec p.32–33) and catalog administration (spec p.55–56).
import { prisma, type Tx } from '../db.js';
import { ai } from '../ai/provider.js';
import { checkIcon, iconSvg } from '../ai/icons.js';
import { sanitizeSvg } from '../lib/svg.js';
import { PROFESSIONS } from '../ai/dictionary.js';
import { normalizeText, similarity } from '../lib/normalize.js';
import { getSetting } from '../lib/settings.js';
import { audit, SYSTEM, type Actor } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { createTask, raiseAlert } from './alerts.js';
import { registerApprovalExecutor } from './approvals.js';

async function logJob(kind: string, input: unknown, output: unknown, opts: { status?: string; error?: string; costUsd?: number; ms?: number; categoryId?: string; draftId?: string; actorKey?: string; prompt?: string } = {}) {
  return prisma.aiJob.create({
    data: {
      kind,
      provider: ai().name,
      model: ai().model,
      prompt: opts.prompt ?? null,
      input: input as never,
      output: (output ?? undefined) as never,
      status: opts.status ?? 'SUCCEEDED',
      error: opts.error,
      costUsd: opts.costUsd ?? 0,
      durationMs: opts.ms ?? 0,
      categoryId: opts.categoryId,
      draftId: opts.draftId,
      actorKey: opts.actorKey,
    },
  });
}

/** Per-user daily call limit and monthly budget (spec p.34, p.71). Returns false if AI must not be called. */
async function aiAllowed(actorKey: string) {
  const cfg = (await getSetting('ai')) as { perUserDailyCalls: number; monthlyBudgetUsd: number };
  const since = new Date(Date.now() - 86400_000);
  const calls = await prisma.aiJob.count({ where: { actorKey, createdAt: { gt: since } } });
  if (calls >= cfg.perUserDailyCalls) return false;
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const spent = await prisma.aiJob.aggregate({ _sum: { costUsd: true }, where: { createdAt: { gte: monthStart } } });
  return Number(spent._sum.costUsd ?? 0) < cfg.monthlyBudgetUsd || ai().name === 'local';
}

export async function similarCategories(text: string, extra?: string) {
  const cats = await prisma.category.findMany({
    where: { status: { in: ['APPROVED', 'PENDING_APPROVAL', 'PROPOSED'] } },
    include: { synonyms: true },
  });
  return cats
    .map((c) => {
      const labels = [c.name, ...c.synonyms.map((s) => s.text)];
      const score = Math.max(...labels.flatMap((l) => [similarity(text, l), extra ? similarity(extra, l) : 0]));
      return { id: c.id, name: c.name, status: c.status, score };
    })
    .sort((a, b) => b.score - a.score);
}

export type OtherResult =
  | { status: 'BLOCKED' }
  | { status: 'UNCLEAR'; suggestions: { id: string; name: string }[] }
  | { status: 'MATCHED'; categoryId: string; name: string; score: number }
  | { status: 'SIMILAR'; candidates: { id: string; name: string; score: number }[]; proposedName: string }
  | { status: 'CREATED'; categoryId: string; name: string; iconTemporary: boolean };

export async function processOtherText(text: string, ctx: { draftId?: string; actorKey: string }): Promise<OtherResult> {
  const clean = text.trim();
  if (clean.length < 2 || clean.length > 80) throw badRequest('תיאור תחום העיסוק צריך להכיל 2–80 תווים');
  const cfg = (await getSetting('ai')) as { similarityHigh: number; similarityMedium: number };
  const allowed = await aiAllowed(ctx.actorKey);

  // 1–2: analyse text & identify domain
  const t0 = Date.now();
  let cls;
  try {
    if (!allowed) throw new Error('AI limit reached');
    cls = await ai().classify(clean);
    await logJob('CLASSIFY', { text: clean }, cls, { ms: Date.now() - t0, draftId: ctx.draftId, actorKey: ctx.actorKey });
  } catch (e: any) {
    // Fallback: keep the text as-is, flagged for review
    cls = { status: 'OK' as const, normalizedName: normalizeText(clean).split(' ').slice(0, 3).join(' '), confidence: 0, synonyms: [clean], superCategory: 'אחר' };
    await logJob('CLASSIFY', { text: clean }, cls, { status: 'FALLBACK', error: e?.message, draftId: ctx.draftId, actorKey: ctx.actorKey });
  }
  if (cls.status === 'BLOCKED') return { status: 'BLOCKED' };
  if (cls.status === 'UNCLEAR') {
    const names = cls.suggestions ?? [];
    const cats = await prisma.category.findMany({ where: { name: { in: names }, status: 'APPROVED' } });
    return { status: 'UNCLEAR', suggestions: cats.map((c) => ({ id: c.id, name: c.name })) };
  }

  // 3–5: similarity against existing (including pending) categories
  const sims = await similarCategories(clean, cls.normalizedName);
  await logJob('SIMILARITY', { text: clean, normalized: cls.normalizedName }, sims.slice(0, 5), { draftId: ctx.draftId, actorKey: ctx.actorKey });
  const top = sims[0];
  if (top && top.score >= cfg.similarityHigh) {
    await addSynonym(top.id, clean);
    return { status: 'MATCHED', categoryId: top.id, name: top.name, score: top.score };
  }
  if (top && top.score >= cfg.similarityMedium) {
    return { status: 'SIMILAR', candidates: sims.filter((s) => s.score >= cfg.similarityMedium).slice(0, 3), proposedName: cls.normalizedName! };
  }
  const created = await createProposedCategory(cls.normalizedName!, clean, { superCategory: cls.superCategory, iconHint: (cls as any).iconHint, draftId: ctx.draftId, actorKey: ctx.actorKey });
  return { status: 'CREATED', ...created };
}

export async function addSynonym(categoryId: string, text: string, db: Tx | typeof prisma = prisma) {
  const normalized = normalizeText(text);
  if (!normalized) return;
  await db.categorySynonym.upsert({
    where: { categoryId_normalized: { categoryId, normalized } },
    create: { categoryId, text: text.trim(), normalized },
    update: {},
  });
}

/** Steps 6–11: create category (deduped under lock), icon v1 (or temporary), mockup, approval queue. */
export async function createProposedCategory(
  name: string,
  originalInput: string,
  opts: { superCategory?: string; iconHint?: string; draftId?: string; actorKey?: string },
): Promise<{ categoryId: string; name: string; iconTemporary: boolean }> {
  const normalizedName = normalizeText(name);
  const prof = PROFESSIONS.find((p) => normalizeText(p.name) === normalizedName);
  const { category, isNew } = await prisma.$transaction(async (tx) => {
    // concurrency: lock on normalized name so parallel requests join the same pending category
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, normalizedName);
    const existing = await tx.category.findUnique({ where: { normalizedName } });
    if (existing) return { category: existing, isNew: false };
    const c = await tx.category.create({
      data: {
        name: name.trim(),
        normalizedName,
        superCategory: opts.superCategory ?? null,
        status: 'PENDING_APPROVAL',
        source: 'AI',
        originalInput,
        defaultTemplate: prof?.template ?? 'CLASSIC',
        suggestedServices: (prof?.services ?? []) as never,
      },
    });
    await addSynonym(c.id, originalInput, tx);
    await audit(tx, SYSTEM, 'Category', c.id, 'category.proposed', { after: { name: c.name, originalInput } });
    return { category: c, isNew: true };
  });
  if (!isNew) {
    await addSynonym(category.id, originalInput);
    const cur = await prisma.categoryIcon.findFirst({ where: { categoryId: category.id, isCurrent: true } });
    return { categoryId: category.id, name: category.name, iconTemporary: cur?.source === 'TEMPORARY' };
  }
  const icon = await generateIconVersion(category.id, category.name, opts.iconHint, opts.actorKey);
  await logJob('MOCKUP', { categoryId: category.id }, { template: 'plaque-v1', iconVersion: icon.version }, { categoryId: category.id, draftId: opts.draftId });
  await raiseAlert({ type: 'AI_DESIGN_PENDING', title: `עיצוב AI ממתין לאישור – ${category.name}`, entityType: 'Category', entityId: category.id, dedupeKey: `ai-design-${category.id}` });
  return { categoryId: category.id, name: category.name, iconTemporary: icon.source === 'TEMPORARY' };
}

export async function generateIconVersion(categoryId: string, name: string, hint?: string, actorKey?: string) {
  const timeout = ((await getSetting('ai')) as { iconTimeoutMs: number }).iconTimeoutMs;
  const t0 = Date.now();
  let res: { svg: string; source: 'AI' | 'TEMPORARY'; costUsd: number };
  let error: string | undefined;
  try {
    res = await Promise.race([
      ai().generateIcon(name, hint),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('icon generation timeout')), timeout)),
    ]);
  } catch (e: any) {
    error = e?.message;
    res = { svg: iconSvg('generic'), source: 'TEMPORARY', costUsd: 0 };
  }
  const clean = sanitizeSvg(res.svg);
  if (!clean) {
    error = 'icon failed SVG sanitization';
    res = { svg: iconSvg('generic'), source: 'TEMPORARY', costUsd: res.costUsd };
  } else res = { ...res, svg: clean };
  const checks = checkIcon(res.svg);
  if (!checks.passed && res.source !== 'TEMPORARY') {
    error = 'automatic icon checks failed';
    res = { svg: iconSvg('generic'), source: 'TEMPORARY', costUsd: res.costUsd };
  }
  const job = await logJob('ICON', { name, hint }, { source: res.source, checks }, { status: res.source === 'TEMPORARY' ? 'FALLBACK' : 'SUCCEEDED', error, costUsd: res.costUsd, ms: Date.now() - t0, categoryId, actorKey });
  const icon = await prisma.$transaction(async (tx) => {
    const last = await tx.categoryIcon.findFirst({ where: { categoryId }, orderBy: { version: 'desc' } });
    await tx.categoryIcon.updateMany({ where: { categoryId, isCurrent: true }, data: { isCurrent: false } });
    return tx.categoryIcon.create({
      data: { categoryId, version: (last?.version ?? 0) + 1, svg: res.svg, source: res.source, checks: checkIcon(res.svg) as never, isCurrent: true, aiJobId: job.id },
    });
  });
  if (res.source === 'TEMPORARY') {
    await createTask({ type: 'DESIGN', title: `נדרש עיצוב סמל למקצוע "${name}"`, details: error ?? 'נוצר סמל זמני', entityType: 'Category', entityId: categoryId });
  }
  return icon;
}

export async function uploadManualIcon(categoryId: string, raw: string, actor: Actor) {
  if (!/^\s*<svg[\s\S]*<\/svg>\s*$/i.test(raw) || /<script|on\w+\s*=|javascript:|<foreignObject/i.test(raw)) throw badRequest('קובץ SVG לא תקין');
  const svg = sanitizeSvg(raw);
  if (!svg || !/<(path|circle|ellipse|rect|line|polyline|polygon)\b/.test(svg)) throw badRequest('קובץ SVG לא תקין');
  const checks = checkIcon(svg);
  return prisma.$transaction(async (tx) => {
    const last = await tx.categoryIcon.findFirst({ where: { categoryId }, orderBy: { version: 'desc' } });
    await tx.categoryIcon.updateMany({ where: { categoryId, isCurrent: true }, data: { isCurrent: false } });
    const icon = await tx.categoryIcon.create({ data: { categoryId, version: (last?.version ?? 0) + 1, svg, source: 'MANUAL', checks: checks as never, isCurrent: true } });
    await audit(tx, actor, 'Category', categoryId, 'category.icon.upload', { after: { version: icon.version, checks } });
    return icon;
  });
}

export async function approveForCatalog(categoryId: string, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const c = await tx.category.findUnique({ where: { id: categoryId } });
    if (!c) throw notFound();
    if (!['PENDING_APPROVAL', 'PROPOSED', 'HIDDEN'].includes(c.status)) throw conflict('הקטגוריה אינה ממתינה לאישור');
    const u = await tx.category.update({ where: { id: categoryId }, data: { status: 'APPROVED', needsReview: false } });
    await audit(tx, actor, 'Category', categoryId, 'category.approve_catalog', { before: { status: c.status }, after: { status: 'APPROVED' } });
    await tx.alert.updateMany({ where: { dedupeKey: `ai-design-${categoryId}`, status: { not: 'CLOSED' } }, data: { status: 'CLOSED', closedAt: new Date() } });
    return u;
  });
}

/** Design rejected: registrant keeps a seamless experience with an alternate (temporary) icon + design task. */
export async function rejectDesign(categoryId: string, actor: Actor, reason?: string) {
  const c = await prisma.category.findUniqueOrThrow({ where: { id: categoryId } });
  const icon = await prisma.$transaction(async (tx) => {
    const last = await tx.categoryIcon.findFirst({ where: { categoryId }, orderBy: { version: 'desc' } });
    await tx.categoryIcon.updateMany({ where: { categoryId, isCurrent: true }, data: { isCurrent: false } });
    const i = await tx.categoryIcon.create({ data: { categoryId, version: (last?.version ?? 0) + 1, svg: iconSvg('generic'), source: 'TEMPORARY', checks: checkIcon(iconSvg('generic')) as never, isCurrent: true } });
    await tx.category.update({ where: { id: categoryId }, data: { productionApproved: false, needsReview: true } });
    await audit(tx, actor, 'Category', categoryId, 'category.design_rejected', { reason });
    return i;
  });
  await createTask({ type: 'DESIGN', title: `עיצוב נדחה – נדרש סמל חדש ל"${c.name}"`, details: reason, entityType: 'Category', entityId: categoryId, createdBy: actor.id ?? undefined });
  return icon;
}

registerApprovalExecutor('DESIGN_TO_PRODUCTION', async (tx, payload: { categoryId: string }, actor) => {
  const c = await tx.category.findUniqueOrThrow({ where: { id: payload.categoryId }, include: { icons: { where: { isCurrent: true } } } });
  if (c.status !== 'APPROVED') throw conflict('יש לאשר את הקטגוריה לקטלוג לפני אישור לייצור');
  if (c.icons[0]?.source === 'TEMPORARY') throw conflict('לא ניתן לאשר סמל זמני לייצור');
  await tx.category.update({ where: { id: c.id }, data: { productionApproved: true, productionApprovedAt: new Date() } });
  await audit(tx, actor, 'Category', c.id, 'category.approve_production', { after: { iconVersion: c.icons[0]?.version } });
});

/** Merge duplicates: move advertisers, plaques, drafts and synonyms; leave a redirect from the old category. One transaction. */
export async function mergeCategories(sourceId: string, targetId: string, actor: Actor) {
  if (sourceId === targetId) throw badRequest('לא ניתן למזג קטגוריה לעצמה');
  return prisma.$transaction(async (tx) => {
    const [src, dst] = await Promise.all([
      tx.category.findUnique({ where: { id: sourceId }, include: { synonyms: true } }),
      tx.category.findUnique({ where: { id: targetId } }),
    ]);
    if (!src || !dst) throw notFound();
    if (dst.status === 'MERGED') throw conflict('לא ניתן למזג לקטגוריה שמוזגה');
    const moved = {
      advertisers: (await tx.advertiser.updateMany({ where: { categoryId: sourceId }, data: { categoryId: targetId } })).count,
      plaques: (await tx.plaque.updateMany({ where: { categoryId: sourceId }, data: { categoryId: targetId } })).count, // physical design version kept
      drafts: (await tx.registrationDraft.updateMany({ where: { categoryId: sourceId }, data: { categoryId: targetId } })).count,
    };
    for (const s of [...src.synonyms.map((x) => x.text), src.name]) await addSynonym(targetId, s, tx);
    await tx.category.update({ where: { id: sourceId }, data: { status: 'MERGED', mergedIntoId: targetId, normalizedName: `${src.normalizedName}__merged_${Date.now()}` } });
    await audit(tx, actor, 'Category', sourceId, 'category.merge', { after: { into: targetId, moved } });
    return moved;
  });
}

export async function publicCatalog() {
  const cats = await prisma.category.findMany({
    where: { status: 'APPROVED' },
    include: { synonyms: true, icons: { where: { isCurrent: true } } },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });
  return cats.map((c) => ({ id: c.id, name: c.name, synonyms: c.synonyms.map((s) => s.text), icon: c.icons[0]?.svg ?? iconSvg('generic') }));
}

export async function categoryView(id: string) {
  const c = await prisma.category.findUnique({ where: { id }, include: { icons: { where: { isCurrent: true } } } });
  if (!c) return null;
  let target = c;
  if (c.status === 'MERGED' && c.mergedIntoId) target = (await prisma.category.findUnique({ where: { id: c.mergedIntoId }, include: { icons: { where: { isCurrent: true } } } }))!;
  return { id: target.id, name: target.name, icon: target.icons[0]?.svg ?? iconSvg('generic'), defaultTemplate: target.defaultTemplate };
}
