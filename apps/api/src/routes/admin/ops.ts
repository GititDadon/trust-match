// Admin: plaques & QR (p.37-41, p.75-76), inventory & production (p.42-43), catalog & AI (p.44-46), installations (p.38-40).
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../db.js';
import { ah, page, parse } from '../../lib/http.js';
import { requirePerm, can } from '../../auth/session.js';
import { actorFromReq, audit } from '../../lib/audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { sendCsv } from '../../lib/csv.js';
import {
  createPlaque, createProductionOrder, disableRoute, enableRoute, inventorySummary, markProductionDelayed, physicalAction,
  plaqueUrl, joinUrl, qrSvg, reassignPlaque, receiveProductionOrder, replaceDamaged, scheduleInstallation, setOverride, submitProductionOrder,
} from '../../domain/plaques.js';
import {
  addSynonym, approveForCatalog, categoryView, createProposedCategory, generateIconVersion, mergeCategories, rejectDesign, similarCategories, uploadManualIcon,
} from '../../domain/catalog.js';
import { normalizeText } from '../../lib/normalize.js';
import { assignInstaller, closeBatch, markTaskDone, markTaskNotDone, moveTask } from '../../domain/installations.js';
import { saveFile, signedFileUrl } from '../../providers/storage.js';
import { checkIcon } from '../../ai/icons.js';
import { requestApproval } from '../../domain/approvals.js';

export const adminOps = Router();
export const installerRouter = Router();
const upload = multer({ limits: { fileSize: 8 * 1024 * 1024, files: 1 }, storage: multer.memoryStorage() });

// ───────────── Plaques ─────────────
adminOps.get('/plaques', requirePerm('plaques.read'), ah(async (req, res) => {
  const q = parse(z.object({ q: z.string().optional(), physical: z.string().optional(), route: z.string().optional(), kind: z.string().optional(), categoryId: z.string().optional(), hostId: z.string().optional(), export: z.string().optional() }), req.query);
  const where: Record<string, unknown> = {};
  if (q.physical) where.physicalStatus = q.physical;
  if (q.kind) where.kind = q.kind;
  if (q.categoryId) where.categoryId = q.categoryId;
  if (q.route) where.route = { status: q.route };
  if (q.hostId) where.OR = [{ joinHostId: q.hostId }, { assignments: { some: { hostId: q.hostId, endedAt: null } } }];
  if (q.q) where.code = { contains: q.q.toUpperCase() };
  const p = page(req.query);
  const [list, total] = await Promise.all([
    prisma.plaque.findMany({
      where, orderBy: { serial: 'desc' }, take: q.export ? 50_000 : p.take, skip: q.export ? 0 : p.skip,
      include: { category: true, route: true, joinHost: true, assignments: { where: { endedAt: null }, include: { advertiser: true, host: true } } },
    }),
    prisma.plaque.count({ where }),
  ]);
  const rows = list.map((pl) => {
    const a = pl.assignments[0];
    return {
      id: pl.id, code: pl.code, serial: pl.serial, kind: pl.kind, category: pl.category?.name ?? null, physicalStatus: pl.physicalStatus,
      routeStatus: pl.route?.status ?? null, overrideUrl: pl.route?.overrideUrl ?? null, advertiser: a?.advertiser.businessName ?? null, advertiserId: a?.advertiserId ?? null,
      host: a?.host.businessName ?? pl.joinHost?.businessName ?? null, hostId: a?.hostId ?? pl.joinHostId ?? null, installedAt: pl.installedAt, updatedAt: pl.updatedAt,
    };
  });
  if (q.export) {
    if (!can(req, 'data.export')) throw badRequest('אין הרשאת ייצוא');
    return sendCsv(res, 'plaques.csv', rows);
  }
  res.json({ rows, total, ...p });
}));

adminOps.post('/plaques', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ categoryId: z.string(), qty: z.number().int().min(1).max(500), supplier: z.string().max(80).optional(), cost: z.number().int().min(0).optional() }), req.body);
  const cat = await prisma.category.findUnique({ where: { id: b.categoryId } });
  if (!cat || cat.status !== 'APPROVED' || !cat.productionApproved) throw badRequest('ניתן להוסיף למלאי רק קטגוריה מאושרת לייצור');
  const actor = actorFromReq(req);
  const created = await prisma.$transaction(async (tx) => {
    const out = [];
    for (let i = 0; i < b.qty; i++) out.push(await createPlaque(tx, { categoryId: b.categoryId, physicalStatus: 'IN_STOCK', supplier: b.supplier, cost: b.cost }, actor));
    return out;
  }, { timeout: 60_000 });
  res.json({ created: created.length, codes: created.map((c) => c.code) });
}));

adminOps.get('/plaques/:id', requirePerm('plaques.read'), ah(async (req, res) => {
  const pl = await prisma.plaque.findUnique({
    where: { id: req.params.id },
    include: {
      category: true, route: true, joinHost: true, productionOrder: true,
      assignments: { include: { advertiser: true, host: true }, orderBy: { startedAt: 'desc' } },
      statusEvents: { orderBy: { at: 'desc' }, take: 100 }, installationTasks: { include: { batch: true, installer: { select: { name: true } } }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!pl) throw notFound();
  const since = new Date(Date.now() - 30 * 864e5);
  const [scans30, lastScan] = await Promise.all([
    prisma.scanEvent.count({ where: { plaqueId: pl.id, at: { gte: since }, isBot: false, isDuplicate: false } }),
    prisma.scanEvent.findFirst({ where: { plaqueId: pl.id }, orderBy: { at: 'desc' } }),
  ]);
  res.json({
    plaque: pl, url: pl.kind === 'JOIN' && pl.joinHost ? joinUrl(pl.joinHost.joinCode) : plaqueUrl(pl.code), scans30, lastScanAt: lastScan?.at ?? null,
    installPhotoUrl: pl.installPhotoId ? signedFileUrl(pl.installPhotoId) : null,
  });
}));
adminOps.get('/plaques/:id/qr.svg', requirePerm('plaques.read'), ah(async (req, res) => {
  const pl = await prisma.plaque.findUnique({ where: { id: req.params.id }, include: { joinHost: true } });
  if (!pl) throw notFound();
  const svg = await qrSvg(pl.kind === 'JOIN' && pl.joinHost ? joinUrl(pl.joinHost.joinCode) : plaqueUrl(pl.code));
  if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${pl.code}.svg"`);
  res.type('image/svg+xml').send(svg);
}));
adminOps.post('/plaques/:id/reassign', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ advertiserId: z.string(), hostId: z.string(), subscriptionId: z.string().nullable().optional(), reason: z.string().min(3).max(300) }), req.body);
  res.json(await reassignPlaque(req.params.id!, b.advertiserId, b.hostId, b.subscriptionId ?? null, actorFromReq(req), b.reason));
}));
adminOps.post('/plaques/:id/override', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ url: z.string().url().max(500).nullable() }), req.body);
  if (b.url && !/^https:\/\//.test(b.url)) throw badRequest('יש להזין כתובת https בלבד');
  res.json(await setOverride(req.params.id!, b.url, actorFromReq(req)));
}));
adminOps.post('/plaques/:id/disable', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ permanent: z.boolean().default(false), reason: z.string().min(3).max(300) }), req.body);
  res.json(await disableRoute(req.params.id!, actorFromReq(req), b.permanent, b.reason));
}));
adminOps.post('/plaques/:id/enable', requirePerm('plaques.write'), ah(async (req, res) => {
  res.json(await enableRoute(req.params.id!, actorFromReq(req)));
}));
adminOps.post('/plaques/:id/physical', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ action: z.enum(['receive', 'request_collection', 'collected', 'inspect', 'return_to_stock', 'mark_damaged', 'mark_lost', 'retire']), reason: z.string().max(300).optional(), condition: z.string().max(200).optional() }), req.body);
  res.json(await physicalAction(req.params.id!, b.action, actorFromReq(req), b));
}));
adminOps.post('/plaques/:id/replace', requirePerm('plaques.write'), ah(async (req, res) => {
  res.json(await replaceDamaged(req.params.id!, actorFromReq(req)));
}));
adminOps.post('/plaques/:id/schedule', requirePerm('installations.write'), ah(async (req, res) => {
  const b = parse(z.object({ hostId: z.string(), kind: z.enum(['INSTALL', 'JOIN_INSTALL', 'REPLACE', 'COLLECT', 'REPAIR']), subscriptionId: z.string().optional() }), req.body);
  res.json(await scheduleInstallation(req.params.id!, b.hostId, b.kind, actorFromReq(req), b.subscriptionId));
}));

// ───────────── Inventory & production ─────────────
adminOps.get('/inventory', requirePerm('plaques.read'), ah(async (_req, res) => {
  const [summary, orders, cats] = await Promise.all([
    inventorySummary(),
    prisma.productionOrder.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { _count: { select: { plaques: true } } } }),
    prisma.category.findMany({ select: { id: true, name: true } }),
  ]);
  const name = (id: string) => cats.find((c) => c.id === id)?.name ?? id;
  res.json({
    ...summary,
    orders: orders.map((o) => ({ ...o, items: Object.entries(safeJson(o.notes) as Record<string, number>).map(([categoryId, qty]) => ({ categoryId, name: name(categoryId), qty })) })),
  });
}));
function safeJson(s: string | null) {
  try { return s ? JSON.parse(s) : {}; } catch { return {}; }
}
adminOps.post('/production-orders', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ items: z.array(z.object({ categoryId: z.string(), qty: z.number().int().min(1).max(1000) })).min(1) }), req.body);
  res.json(await createProductionOrder(b.items, actorFromReq(req)));
}));
adminOps.put('/production-orders/:id', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ supplier: z.string().max(80).optional(), requiredBy: z.coerce.date().optional(), expectedAt: z.coerce.date().optional(), targetBatchDate: z.coerce.date().optional() }), req.body);
  const o = await prisma.productionOrder.update({ where: { id: req.params.id }, data: b });
  await audit(prisma, actorFromReq(req), 'ProductionOrder', o.id, 'production.update', { after: b });
  res.json(o);
}));
adminOps.post('/production-orders/:id/submit', requirePerm('plaques.write'), ah(async (req, res) => {
  res.json(await submitProductionOrder(req.params.id!, actorFromReq(req)));
}));
adminOps.post('/production-orders/:id/receive', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ plaqueIds: z.array(z.string()).optional() }), req.body ?? {});
  res.json({ received: await receiveProductionOrder(req.params.id!, actorFromReq(req), b.plaqueIds) });
}));
adminOps.post('/production-orders/:id/delay', requirePerm('plaques.write'), ah(async (req, res) => {
  const b = parse(z.object({ expectedAt: z.coerce.date() }), req.body);
  res.json(await markProductionDelayed(req.params.id!, b.expectedAt, actorFromReq(req)));
}));
adminOps.get('/production-orders/:id/file', requirePerm('plaques.read'), ah(async (req, res) => {
  // Print file for the supplier: plaque codes + QR URLs (CSV). Sending to supplier is a manual, approved step.
  const o = await prisma.productionOrder.findUnique({ where: { id: req.params.id }, include: { plaques: { include: { category: true } } } });
  if (!o) throw notFound();
  sendCsv(res, `${o.number}.csv`, o.plaques.map((p) => ({ code: p.code, serial: p.serial, category: p.category?.name ?? '', iconVersion: p.iconVersion ?? '', url: plaqueUrl(p.code) })));
}));

// ───────────── Catalog & AI ─────────────
adminOps.get('/categories', requirePerm('catalog.read'), ah(async (req, res) => {
  const status = req.query.status ? String(req.query.status) : undefined;
  const cats = await prisma.category.findMany({
    where: status ? { status: status as never } : {}, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: { synonyms: true, icons: { where: { isCurrent: true } }, _count: { select: { advertisers: true, plaques: true } } },
  });
  res.json(cats.map((c) => ({ ...c, icon: c.icons[0]?.svg ?? null, iconSource: c.icons[0]?.source ?? null, icons: undefined })));
}));
adminOps.post('/categories', requirePerm('catalog.write'), ah(async (req, res) => {
  const b = parse(z.object({ name: z.string().min(2).max(60), superCategory: z.string().max(60).optional() }), req.body);
  const dup = await prisma.category.findUnique({ where: { normalizedName: normalizeText(b.name) } });
  if (dup) throw badRequest('קטגוריה בשם זה כבר קיימת', { id: dup.id });
  const r = await createProposedCategory(b.name, b.name, { superCategory: b.superCategory, actorKey: `staff:${req.user!.id}` });
  await audit(prisma, actorFromReq(req), 'Category', r.categoryId, 'category.create', { after: b });
  res.json(r);
}));
adminOps.get('/categories/:id', requirePerm('catalog.read'), ah(async (req, res) => {
  const v = await categoryView(req.params.id!);
  const [icons, jobs, similar] = await Promise.all([
    prisma.categoryIcon.findMany({ where: { categoryId: req.params.id }, orderBy: { version: 'desc' } }),
    prisma.aiJob.findMany({ where: { categoryId: req.params.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    v ? similarCategories((v as { name: string }).name) : [],
  ]);
  res.json({ category: v, icons, aiJobs: jobs, similar: similar.filter((s: { id: string }) => s.id !== req.params.id) });
}));
adminOps.put('/categories/:id', requirePerm('catalog.write'), ah(async (req, res) => {
  const b = parse(z.object({ name: z.string().min(2).max(60).optional(), superCategory: z.string().max(60).nullable().optional(), defaultTemplate: z.enum(['CLASSIC', 'BOLD', 'WARM']).optional(), sortOrder: z.number().int().optional(), suggestedServices: z.array(z.string().max(60)).max(30).optional(), restrictedPhrases: z.array(z.string().max(60)).max(50).optional() }), req.body);
  const data: Record<string, unknown> = { ...b };
  if (b.name) data.normalizedName = normalizeText(b.name);
  const c = await prisma.category.update({ where: { id: req.params.id }, data });
  await audit(prisma, actorFromReq(req), 'Category', c.id, 'category.update', { after: b });
  res.json(c);
}));
adminOps.post('/categories/:id/synonyms', requirePerm('catalog.write'), ah(async (req, res) => {
  const b = parse(z.object({ text: z.string().min(2).max(60) }), req.body);
  res.json(await addSynonym(req.params.id!, b.text));
}));
adminOps.delete('/categories/:id/synonyms/:sid', requirePerm('catalog.write'), ah(async (req, res) => {
  await prisma.categorySynonym.delete({ where: { id: req.params.sid } });
  await audit(prisma, actorFromReq(req), 'Category', req.params.id!, 'category.synonym_removed', { after: { id: req.params.sid } });
  res.json({ ok: true });
}));
adminOps.post('/categories/:id/visibility', requirePerm('catalog.write'), ah(async (req, res) => {
  const b = parse(z.object({ hidden: z.boolean() }), req.body);
  const c = await prisma.category.findUniqueOrThrow({ where: { id: req.params.id } });
  if (!b.hidden && !c.productionApproved) throw badRequest('לא ניתן להציג קטגוריה שלא אושרה');
  const u = await prisma.category.update({ where: { id: c.id }, data: { status: b.hidden ? 'HIDDEN' : 'APPROVED' } });
  await audit(prisma, actorFromReq(req), 'Category', c.id, b.hidden ? 'category.hide' : 'category.show', {});
  res.json(u);
}));
adminOps.post('/categories/:id/icon/regenerate', requirePerm('catalog.write'), ah(async (req, res) => {
  const b = parse(z.object({ hint: z.string().max(200).optional() }), req.body ?? {});
  const c = await prisma.category.findUniqueOrThrow({ where: { id: req.params.id } });
  res.json(await generateIconVersion(c.id, c.name, b.hint, `staff:${req.user!.id}`));
}));
adminOps.post('/categories/:id/icon/upload', requirePerm('catalog.write'), upload.single('file'), ah(async (req, res) => {
  const svg = req.file ? req.file.buffer.toString('utf8') : String(req.body?.svg ?? '');
  const chk = checkIcon(svg);
  if (!chk.passed) throw badRequest('קובץ האייקון אינו עומד בכללי העיצוב', chk);
  res.json(await uploadManualIcon(req.params.id!, svg, actorFromReq(req)));
}));
adminOps.post('/categories/:id/icon/:version/current', requirePerm('catalog.write'), ah(async (req, res) => {
  const v = Number(req.params.version);
  await prisma.$transaction([
    prisma.categoryIcon.updateMany({ where: { categoryId: req.params.id, isCurrent: true }, data: { isCurrent: false } }),
    prisma.categoryIcon.update({ where: { categoryId_version: { categoryId: req.params.id!, version: v } }, data: { isCurrent: true } }),
  ]);
  await audit(prisma, actorFromReq(req), 'Category', req.params.id!, 'category.icon_selected', { after: { version: v } });
  res.json({ ok: true });
}));
adminOps.post('/categories/:id/approve', requirePerm('catalog.approve'), ah(async (req, res) => {
  res.json(await approveForCatalog(req.params.id!, actorFromReq(req)));
}));
adminOps.post('/categories/:id/reject', requirePerm('catalog.approve'), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().max(300).optional() }), req.body ?? {});
  res.json(await rejectDesign(req.params.id!, actorFromReq(req), b.reason));
}));
adminOps.post('/categories/:id/merge', requirePerm('catalog.approve'), ah(async (req, res) => {
  const b = parse(z.object({ targetId: z.string() }), req.body);
  res.json(await mergeCategories(req.params.id!, b.targetId, actorFromReq(req)));
}));
adminOps.post('/categories/:id/production', requirePerm('catalog.write'), ah(async (req, res) => {
  // Design → production requires human approval (DESIGN_TO_PRODUCTION executor in catalog domain).
  res.json(await requestApproval(prisma, { type: 'DESIGN_TO_PRODUCTION', title: 'אישור עיצוב לייצור', entityType: 'Category', entityId: req.params.id!, payload: { categoryId: req.params.id }, requestedById: req.user!.id }));
}));
adminOps.get('/ai-jobs', requirePerm('catalog.read'), ah(async (req, res) => {
  const p = page(req.query);
  const where = req.query.kind ? { kind: String(req.query.kind) } : {};
  const [rows, total, cost] = await Promise.all([
    prisma.aiJob.findMany({ where, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip, include: { category: { select: { name: true } } } }),
    prisma.aiJob.count({ where }),
    prisma.aiJob.aggregate({ _sum: { costUsd: true }, where: { createdAt: { gte: new Date(Date.now() - 30 * 864e5) } } }),
  ]);
  res.json({ rows, total, cost30Usd: cost._sum.costUsd?.toString() ?? '0', ...p });
}));

// ───────────── Installations ─────────────
adminOps.get('/installations', requirePerm('installations.read'), ah(async (req, res) => {
  const from = new Date(Date.now() - 60 * 864e5);
  const batches = await prisma.installationBatch.findMany({
    where: req.query.all ? {} : { date: { gte: from } }, orderBy: { date: 'asc' },
    include: { tasks: { include: { host: true, plaque: { include: { category: true } }, installer: { select: { id: true, name: true } } }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] } },
  });
  const [unbatched, installers] = await Promise.all([
    prisma.installationTask.findMany({ where: { batchId: null, status: { notIn: ['APPROVED', 'CANCELLED'] } }, include: { host: true, plaque: true } }),
    prisma.user.findMany({ where: { kind: 'STAFF', status: 'ACTIVE', role: { permissions: { some: { permissionKey: 'installations.own' } } } }, select: { id: true, name: true, phone: true } }),
  ]);
  res.json({ batches, unbatched, installers });
}));
adminOps.post('/installations/assign', requirePerm('installations.write'), ah(async (req, res) => {
  const b = parse(z.object({ taskIds: z.array(z.string()).min(1), installerId: z.string() }), req.body);
  await assignInstaller(b.taskIds, b.installerId, actorFromReq(req));
  res.json({ ok: true });
}));
adminOps.post('/installations/tasks/:id/move', requirePerm('installations.write'), ah(async (req, res) => {
  const b = parse(z.object({ date: z.coerce.date() }), req.body);
  await moveTask(req.params.id!, b.date, actorFromReq(req));
  res.json({ ok: true });
}));
adminOps.post('/installations/tasks/:id/sequence', requirePerm('installations.write'), ah(async (req, res) => {
  const b = parse(z.object({ sequence: z.number().int().min(0).max(999) }), req.body);
  res.json(await prisma.installationTask.update({ where: { id: req.params.id }, data: { sequence: b.sequence } }));
}));
adminOps.post('/installations/tasks/:id/done', requirePerm('installations.write'), ah(async (req, res) => {
  const b = parse(z.object({ notes: z.string().max(1000).optional(), photoFileId: z.string().optional() }), req.body ?? {});
  res.json(await markTaskDone(req.params.id!, actorFromReq(req), b));
}));
adminOps.post('/installations/tasks/:id/not-done', requirePerm('installations.write'), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().min(3).max(300) }), req.body);
  res.json(await markTaskNotDone(req.params.id!, b.reason, actorFromReq(req)));
}));
adminOps.post('/installations/batches/:id/close', requirePerm('installations.write'), ah(async (req, res) => {
  await closeBatch(req.params.id!, actorFromReq(req));
  res.json({ ok: true });
}));
adminOps.put('/installations/batches/:id', requirePerm('installations.write'), ah(async (req, res) => {
  const b = parse(z.object({ capacity: z.number().int().min(1).max(500).optional(), notes: z.string().max(1000).optional(), status: z.enum(['PLANNED', 'OPEN']).optional() }), req.body);
  res.json(await prisma.installationBatch.update({ where: { id: req.params.id }, data: b }));
}));
adminOps.get('/installations/batches/:id/print', requirePerm('installations.read'), ah(async (req, res) => {
  const b = await prisma.installationBatch.findUnique({ where: { id: req.params.id }, include: { tasks: { include: { host: true, plaque: { include: { category: true } }, installer: true }, orderBy: { sequence: 'asc' } } } });
  if (!b) throw notFound();
  const rows = b.tasks.map((t, i) => `<tr><td>${i + 1}</td><td>${esc(t.host.businessName)}</td><td>${esc(t.host.address)}, ${esc(t.host.city)}</td><td>${esc(t.host.phone)}</td><td>${t.plaque.code}</td><td>${esc(t.plaque.category?.name ?? 'הצטרפות')}</td><td>${t.kind}</td><td>${esc(t.installer?.name ?? '')}</td><td></td></tr>`).join('');
  res.type('html').send(`<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>סבב התקנות ${b.date.toISOString().slice(0, 10)}</title>
<style>body{font-family:system-ui;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;text-align:right}th{background:#0f2340;color:#fff}</style>
<h1>סבב התקנות ${b.date.toLocaleDateString('he-IL')}</h1><table><tr><th>#</th><th>מארח</th><th>כתובת</th><th>טלפון</th><th>קוד גלופה</th><th>מקצוע</th><th>סוג</th><th>מתקין</th><th>בוצע ✓</th></tr>${rows}</table><script nonce="${res.locals.cspNonce}">print()</script></html>`);
}));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// ───────────── Installer (mobile) — only own tasks ─────────────
installerRouter.get('/tasks', requirePerm('installations.own'), ah(async (req, res) => {
  const tasks = await prisma.installationTask.findMany({
    where: { installerId: req.user!.id, status: { in: ['ASSIGNED', 'NOT_DONE', 'DONE_PENDING_APPROVAL'] } },
    include: { host: { select: { businessName: true, address: true, city: true, phone: true, hours: true } }, plaque: { select: { code: true, kind: true, category: { select: { name: true } } } }, batch: { select: { date: true } } },
    orderBy: [{ batch: { date: 'asc' } }, { sequence: 'asc' }],
  });
  res.json(tasks.map((t) => ({ id: t.id, kind: t.kind, status: t.status, date: t.batch?.date, host: t.host, plaque: t.plaque, notes: t.notes })));
}));
installerRouter.post('/tasks/:id/photo', requirePerm('installations.own'), upload.single('photo'), ah(async (req, res) => {
  const t = await prisma.installationTask.findUnique({ where: { id: req.params.id } });
  if (!t || t.installerId !== req.user!.id) throw notFound();
  if (!req.file || !/^image\//.test(req.file.mimetype)) throw badRequest('יש לצרף תמונה');
  const { default: sharp } = await import('sharp');
  const buf = await sharp(req.file.buffer).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  const f = await saveFile(buf, { kind: 'INSTALL_PHOTO', mime: 'image/jpeg', ext: 'jpg', ownerType: 'InstallationTask', ownerId: t.id, hostId: t.hostId, createdById: req.user!.id });
  res.json({ fileId: f.id });
}));
installerRouter.post('/tasks/:id/done', requirePerm('installations.own'), ah(async (req, res) => {
  const b = parse(z.object({ notes: z.string().max(1000).optional(), photoFileId: z.string().optional() }), req.body ?? {});
  res.json(await markTaskDone(req.params.id!, actorFromReq(req), { ...b, installerOnly: true }));
}));
installerRouter.post('/tasks/:id/not-done', requirePerm('installations.own'), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().min(3).max(300) }), req.body);
  res.json(await markTaskNotDone(req.params.id!, b.reason, actorFromReq(req), true));
}));
