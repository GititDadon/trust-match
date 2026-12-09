// Admin: finance (payments, failures, refunds, documents, accounting export — p.52-58) and host payouts (p.59-60),
// plus communication center (templates, log, manual/bulk sends, sandbox inbox — p.61, p.79).
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db.js';
import { ah, page, parse } from '../../lib/http.js';
import { requirePerm, can } from '../../auth/session.js';
import { actorFromReq, audit } from '../../lib/audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { sendCsv } from '../../lib/csv.js';
import { oneTimeCharge, paymentUpdateLink, reconcilePayment, requestRefund, retryPayment } from '../../domain/billing.js';
import { exportTransferFile, markPayoutPaid, payoutDetail, preparePayouts, prevMonth } from '../../domain/payouts.js';
import { notify, recipientForAdvertiser, recipientForHost, render } from '../../domain/notifications.js';
import { messaging } from '../../providers/messaging.js';
import { config } from '../../config.js';
import { providerStatus } from '../../providers/registry.js';
import { setSandboxUnavailable, TEST_CARDS } from '../../providers/payments.js';

export const adminMoney = Router();

// ───────────── Payments ─────────────
adminMoney.get('/payments', requirePerm('finance.read'), ah(async (req, res) => {
  const q = parse(z.object({ status: z.string().optional(), kind: z.string().optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), q: z.string().optional(), export: z.string().optional() }), req.query);
  const where: Record<string, unknown> = {};
  if (q.status) where.status = q.status === 'failed' ? { in: ['FAILED', 'UNKNOWN'] } : q.status;
  if (q.kind) where.kind = q.kind;
  if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) };
  if (q.q) where.advertiser = { OR: [{ fullName: { contains: q.q, mode: 'insensitive' } }, { businessName: { contains: q.q, mode: 'insensitive' } }, { advCode: { contains: q.q.toUpperCase() } }] };
  const p = page(req.query);
  const [list, total, sums] = await Promise.all([
    prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, take: q.export ? 50_000 : p.take, skip: q.export ? 0 : p.skip, include: { advertiser: { select: { fullName: true, businessName: true, advCode: true } }, subscription: { select: { host: { select: { businessName: true } }, plan: { select: { name: true } } } }, documents: { select: { id: true, number: true, kind: true } } } }),
    prisma.payment.count({ where }),
    prisma.payment.groupBy({ by: ['status'], where, _sum: { amount: true }, _count: true }),
  ]);
  if (q.export) {
    if (!can(req, 'data.export')) throw badRequest('אין הרשאת ייצוא');
    await audit(prisma, actorFromReq(req), 'Payment', '*', 'export', { after: { count: list.length } });
    return sendCsv(res, 'payments.csv', list.map((x) => ({ id: x.id, date: x.createdAt.toISOString(), advertiser: x.advertiser.fullName, business: x.advertiser.businessName, code: x.advertiser.advCode, host: x.subscription?.host?.businessName ?? '', plan: x.subscription?.plan.name ?? '', kind: x.kind, period: x.periodKey, amount: x.amount / 100, refunded: x.refundedAmount / 100, status: x.status, reason: x.failureReason ?? '', document: x.documents.map((d) => d.number).join(' ') })));
  }
  res.json({ rows: list, total, sums, ...p });
}));
adminMoney.get('/payments/:id', requirePerm('finance.read'), ah(async (req, res) => {
  const x = await prisma.payment.findUnique({ where: { id: req.params.id }, include: { advertiser: true, subscription: { include: { host: true, plan: true } }, attemptLog: { orderBy: { at: 'desc' } }, refunds: true, documents: { select: { id: true, number: true, kind: true, amount: true, createdAt: true, sentAt: true } }, commissions: true } });
  if (!x) throw notFound();
  res.json(x);
}));
adminMoney.post('/payments/:id/retry', requirePerm('finance.write'), ah(async (req, res) => {
  res.json(await retryPayment(req.params.id!, actorFromReq(req)));
}));
adminMoney.post('/payments/:id/reconcile', requirePerm('finance.write'), ah(async (req, res) => {
  res.json({ result: await reconcilePayment(req.params.id!) });
}));
adminMoney.post('/payments/:id/refund', requirePerm('refunds.prepare'), ah(async (req, res) => {
  const b = parse(z.object({ amount: z.number().int().positive(), reason: z.string().min(3).max(300), kind: z.enum(['REFUND', 'CREDIT']).default('REFUND') }), req.body);
  res.json(await requestRefund(req.params.id!, b.amount, b.reason, b.kind, actorFromReq(req)));
}));
adminMoney.post('/subscriptions/:id/charge', requirePerm('finance.write'), ah(async (req, res) => {
  const b = parse(z.object({ amount: z.number().int().positive().max(10_000_00), description: z.string().min(2).max(200) }), req.body);
  res.json(await oneTimeCharge(req.params.id!, b.amount, b.description, actorFromReq(req)));
}));
adminMoney.post('/subscriptions/:id/pay-link', requirePerm('finance.paylink'), ah(async (req, res) => {
  const s = await prisma.subscription.findUniqueOrThrow({ where: { id: req.params.id } });
  const link = paymentUpdateLink(s.id);
  await notify('billing_failed', await recipientForAdvertiser(s.advertiserId), { link, name: '' }, { sentById: req.user!.id, immediate: true });
  await audit(prisma, actorFromReq(req), 'Subscription', s.id, 'payment.update_link_sent', {});
  res.json({ ok: true, link });
}));
adminMoney.get('/refunds', requirePerm('finance.read'), ah(async (_req, res) => {
  res.json(await prisma.refund.findMany({ orderBy: { createdAt: 'desc' }, take: 300, include: { payment: { include: { advertiser: { select: { fullName: true, businessName: true } } } } } }));
}));
adminMoney.get('/failed', requirePerm('finance.read'), ah(async (_req, res) => {
  const list = await prisma.payment.findMany({ where: { status: { in: ['FAILED', 'UNKNOWN'] } }, orderBy: { updatedAt: 'desc' }, include: { advertiser: { select: { id: true, fullName: true, businessName: true, phone: true } }, subscription: { select: { id: true, status: true, cardLast4: true } } } });
  res.json(list);
}));
adminMoney.get('/documents', requirePerm('finance.read'), ah(async (req, res) => {
  const p = page(req.query);
  const [rows, total] = await Promise.all([
    prisma.accountingDocument.findMany({ orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip, select: { id: true, kind: true, number: true, amount: true, isSandbox: true, sentAt: true, sendCount: true, createdAt: true, payment: { select: { advertiser: { select: { fullName: true } } } } } }),
    prisma.accountingDocument.count(),
  ]);
  res.json({ rows, total, ...p });
}));
adminMoney.get('/documents/:id', requirePerm('finance.read'), ah(async (req, res) => {
  const d = await prisma.accountingDocument.findUnique({ where: { id: req.params.id } });
  if (!d) throw notFound();
  res.type('html').send(d.html ?? '');
}));
adminMoney.post('/documents/:id/resend', requirePerm('finance.write'), ah(async (req, res) => {
  const d = await prisma.accountingDocument.findUnique({ where: { id: req.params.id }, include: { payment: true } });
  if (!d?.payment) throw notFound();
  await notify('manual', await recipientForAdvertiser(d.payment.advertiserId), {}, { sentById: req.user!.id, immediate: true, bodyOverride: `מסמך ${d.number} על סך ₪${(d.amount / 100).toFixed(2)} זמין באזור האישי שלך ב-Trust Match.` });
  await prisma.accountingDocument.update({ where: { id: d.id }, data: { sentAt: new Date(), sendCount: { increment: 1 } } });
  await audit(prisma, actorFromReq(req), 'AccountingDocument', d.id, 'document.resent', {});
  res.json({ ok: true });
}));
/** Accounting export for the bookkeeper (period). */
adminMoney.get('/accounting-export', requirePerm('finance.read', 'data.export'), ah(async (req, res) => {
  const q = parse(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }), req.query);
  const from = new Date(`${q.month}-01T00:00:00Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const docs = await prisma.accountingDocument.findMany({ where: { createdAt: { gte: from, lt: to } }, orderBy: { number: 'asc' }, include: { payment: { include: { advertiser: true } }, refund: true } });
  await audit(prisma, actorFromReq(req), 'AccountingDocument', q.month, 'accounting.export', { after: { count: docs.length } });
  sendCsv(res, `accounting-${q.month}.csv`, docs.map((d) => ({ number: d.number, kind: d.kind, date: d.createdAt.toISOString().slice(0, 10), customer: d.payment?.advertiser.fullName ?? '', business: d.payment?.advertiser.businessName ?? '', amount: ((d.kind === 'CREDIT_NOTE' ? -1 : 1) * d.amount) / 100, paymentId: d.paymentId ?? '', sandbox: d.isSandbox ? 'כן' : 'לא' })));
}));

// ───────────── Host payouts ─────────────
adminMoney.get('/payouts', requirePerm('finance.read'), ah(async (req, res) => {
  const period = String(req.query.period ?? prevMonth());
  const [list, accrued] = await Promise.all([
    prisma.payout.findMany({ where: { periodMonth: period }, include: { host: { select: { id: true, businessName: true, code: true, bankLast4: true } } }, orderBy: { amount: 'desc' } }),
    prisma.hostCommission.aggregate({ where: { status: 'ACCRUED' }, _sum: { amount: true } }),
  ]);
  res.json({ period, payouts: list, accruedUnlocked: accrued._sum.amount ?? 0 });
}));
adminMoney.post('/payouts/prepare', requirePerm('payouts.prepare'), ah(async (req, res) => {
  const b = parse(z.object({ period: z.string().regex(/^\d{4}-\d{2}$/).optional() }), req.body ?? {});
  res.json(await preparePayouts(b.period ?? prevMonth(), actorFromReq(req)));
}));
adminMoney.get('/payouts/export', requirePerm('payouts.approve', 'data.export'), ah(async (req, res) => {
  const csv = await exportTransferFile(actorFromReq(req));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="payouts-transfer.csv"');
  res.send(csv);
}));
adminMoney.get('/payouts/:id', requirePerm('finance.read'), ah(async (req, res) => {
  res.json(await payoutDetail(req.params.id!));
}));
adminMoney.post('/payouts/:id/paid', requirePerm('payouts.approve'), ah(async (req, res) => {
  res.json(await markPayoutPaid(req.params.id!, actorFromReq(req)));
}));

// ───────────── Sandbox controls (never in production) ─────────────
adminMoney.get('/sandbox', requirePerm('settings.write'), ah(async (_req, res) => {
  res.json({ payments: config.paymentProvider, messaging: config.messagingProvider, documents: config.documentsProvider, ai: config.aiProvider, testCards: TEST_CARDS });
}));
// Status of every external provider (adapter, sandbox/live, missing secret NAMES only, configuration problems).
adminMoney.get('/providers', requirePerm('settings.write'), ah(async (_req, res) => {
  const list = providerStatus();
  const recent = await prisma.notification.groupBy({ by: ['channel', 'status'], where: { createdAt: { gt: new Date(Date.now() - 7 * 864e5) } }, _count: true });
  res.json({ providers: list, liveApproved: process.env.LIVE_PROVIDERS_APPROVED === 'true', isProd: config.isProd, messaging7d: recent.map((r) => ({ channel: r.channel, status: r.status, count: r._count })) });
}));
adminMoney.post('/sandbox/payments-unavailable', requirePerm('settings.write'), ah(async (req, res) => {
  if (config.isProd) throw badRequest('לא זמין בסביבת ייצור');
  const b = parse(z.object({ unavailable: z.boolean() }), req.body);
  setSandboxUnavailable(b.unavailable);
  await audit(prisma, actorFromReq(req), 'Sandbox', 'payments', 'sandbox.unavailable', { after: b });
  res.json(b);
}));

// ───────────── Messages ─────────────
adminMoney.get('/messages/templates', requirePerm('messages.read'), ah(async (_req, res) => {
  res.json(await prisma.messageTemplate.findMany({ orderBy: { key: 'asc' } }));
}));
adminMoney.put('/messages/templates/:id', requirePerm('messages.bulk'), ah(async (req, res) => {
  const b = parse(z.object({ name: z.string().min(2).max(80).optional(), body: z.string().min(2).max(2000).optional(), status: z.enum(['ACTIVE', 'DRAFT', 'DISABLED']).optional(), channel: z.enum(['WHATSAPP', 'SMS', 'EMAIL', 'WHATSAPP_EMAIL']).optional() }), req.body);
  const before = await prisma.messageTemplate.findUniqueOrThrow({ where: { id: req.params.id } });
  const t = await prisma.messageTemplate.update({ where: { id: before.id }, data: b });
  await audit(prisma, actorFromReq(req), 'MessageTemplate', t.id, 'template.update', { before: { body: before.body, status: before.status }, after: b });
  res.json(t);
}));
adminMoney.post('/messages/templates/:id/preview', requirePerm('messages.read'), ah(async (req, res) => {
  const t = await prisma.messageTemplate.findUniqueOrThrow({ where: { id: req.params.id } });
  const vars = { name: 'ישראל ישראלי', owner: 'דנה', advertiser: 'יוסי כהן', category: 'חשמלאי', host: 'מכולת השכונה', link: `${config.publicBaseUrl}/…`, amount: '150', period: '2026-11', code: '123456', status: 'הותקן', date: '01/12/2026', ...(req.body?.vars ?? {}) };
  res.json({ text: render(t.body, vars) });
}));
adminMoney.get('/messages/log', requirePerm('messages.read'), ah(async (req, res) => {
  const q = parse(z.object({ status: z.string().optional(), channel: z.string().optional(), templateKey: z.string().optional(), recipientId: z.string().optional() }), req.query);
  const where: Record<string, unknown> = {};
  for (const k of ['status', 'channel', 'templateKey', 'recipientId'] as const) if (q[k]) where[k] = q[k];
  const p = page(req.query);
  const [rows, total, stats] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip }),
    prisma.notification.count({ where }),
    prisma.notification.groupBy({ by: ['status'], _count: true, where: { createdAt: { gte: new Date(Date.now() - 30 * 864e5) } } }),
  ]);
  res.json({ rows: rows.map((r) => ({ ...r, body: r.templateKey === 'otp_code' ? '•••••• (קוד אימות מוסתר)' : r.body })), total, stats, ...p });
}));
adminMoney.post('/messages/:id/resend', requirePerm('messages.send'), ah(async (req, res) => {
  const n = await prisma.notification.findUnique({ where: { id: req.params.id } });
  if (!n) throw notFound();
  if (n.templateKey === 'otp_code') throw badRequest('לא ניתן לשלוח מחדש קוד אימות');
  const r = await notify(n.templateKey ?? 'manual', { type: n.recipientType as never, id: n.recipientId, phone: n.channel === 'EMAIL' ? null : n.toAddress, email: n.channel === 'EMAIL' ? n.toAddress : null }, {}, { bodyOverride: n.body, sentById: req.user!.id, immediate: true, consent: true });
  await audit(prisma, actorFromReq(req), 'Notification', n.id, 'notification.resend', {});
  res.json(r);
}));
adminMoney.post('/messages/send', requirePerm('messages.send'), ah(async (req, res) => {
  const b = parse(z.object({ to: z.enum(['ADVERTISER', 'HOST']), id: z.string(), body: z.string().min(2).max(1000), channel: z.enum(['WHATSAPP', 'SMS', 'EMAIL']).optional() }), req.body);
  const rcp = b.to === 'ADVERTISER' ? await recipientForAdvertiser(b.id) : await recipientForHost(b.id);
  const r = await notify('manual', rcp, {}, { bodyOverride: b.body, channel: b.channel, sentById: req.user!.id, immediate: true, consent: true });
  await audit(prisma, actorFromReq(req), b.to === 'ADVERTISER' ? 'Advertiser' : 'Host', b.id, 'message.manual', { after: { channel: b.channel } });
  res.json(r);
}));
adminMoney.post('/messages/bulk', requirePerm('messages.bulk'), ah(async (req, res) => {
  const b = parse(z.object({
    audience: z.enum(['ADVERTISERS', 'HOSTS']), body: z.string().min(2).max(1000), marketing: z.boolean().default(false),
    filter: z.object({ status: z.string().optional(), hostId: z.string().optional(), categoryId: z.string().optional(), city: z.string().optional() }).default({}),
    dryRun: z.boolean().default(true),
  }), req.body);
  let ids: string[];
  if (b.audience === 'ADVERTISERS') {
    const sub: Record<string, unknown> = {};
    if (b.filter.status) sub.status = b.filter.status;
    if (b.filter.hostId) sub.hostId = b.filter.hostId;
    const where: Record<string, unknown> = { ...(Object.keys(sub).length ? { subscriptions: { some: sub } } : {}), ...(b.filter.categoryId ? { categoryId: b.filter.categoryId } : {}) };
    if (b.marketing) where.contactConsent = true; // marketing only with consent
    ids = (await prisma.advertiser.findMany({ where, select: { id: true } })).map((a) => a.id);
  } else {
    ids = (await prisma.host.findMany({ where: { ...(b.filter.status ? { status: b.filter.status as never } : { status: 'ACTIVE' }), ...(b.filter.city ? { city: b.filter.city } : {}) }, select: { id: true } })).map((h) => h.id);
  }
  if (b.dryRun) return res.json({ recipients: ids.length, dryRun: true });
  if (ids.length > 2000) throw badRequest('יותר מדי נמענים בשליחה אחת');
  for (const id of ids) {
    const rcp = b.audience === 'ADVERTISERS' ? await recipientForAdvertiser(id) : await recipientForHost(id);
    await notify('manual', rcp, {}, { bodyOverride: b.body, sentById: req.user!.id, consent: b.marketing ? undefined : true, dedupeKey: undefined });
  }
  await audit(prisma, actorFromReq(req), b.audience === 'ADVERTISERS' ? 'Advertiser' : 'Host', '*', 'message.bulk', { after: { count: ids.length, marketing: b.marketing, filter: b.filter } });
  res.json({ recipients: ids.length, queued: ids.length });
}));
adminMoney.get('/messages/provider', requirePerm('messages.read'), ah(async (_req, res) => {
  const ch = (['WHATSAPP', 'SMS', 'EMAIL'] as const).map((c) => ({ channel: c, provider: messaging(c).name, sandbox: messaging(c).isSandbox }));
  res.json({ provider: messaging().name, sandbox: ch.every((c) => c.sandbox), channels: ch });
}));
