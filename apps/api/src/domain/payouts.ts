// Host commissions → monthly payouts on the 1st (spec p.59, p.73 #5–7). Payout locks its commissions (no double pay),
// blocked without bank details (balance accrues), negative balances carry forward, human approval (four-eyes proposal).
import { prisma } from '../db.js';
import { audit, type Actor } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { getSetting } from '../lib/settings.js';
import { decryptField } from '../lib/crypto.js';
import { requestApproval, registerApprovalExecutor } from './approvals.js';
import { notify, recipientForHost } from './notifications.js';
import dayjs from 'dayjs';

export const prevMonth = (d = new Date()) => dayjs.utc(d).subtract(1, 'month').format('YYYY-MM');

/** Prepare payout drafts for commissions collected up to `periodMonth` (inclusive) that are not yet paid. */
export async function preparePayouts(periodMonth = prevMonth(), actor: Actor) {
  const hosts = await prisma.host.findMany({ where: { commissions: { some: { status: 'ACCRUED', payoutId: null, periodMonth: { lte: periodMonth } } } } });
  const required = (await getSetting('billing.payoutApprovals')) as number;
  const results = [];
  for (const h of hosts) {
    const r = await prisma.$transaction(async (tx) => {
      const existing = await tx.payout.findUnique({ where: { hostId_periodMonth: { hostId: h.id, periodMonth } } });
      if (existing && !['CANCELLED', 'BLOCKED_NO_BANK'].includes(existing.status)) return { hostId: h.id, status: 'EXISTS', payoutId: existing.id };
      const comms = await tx.hostCommission.findMany({ where: { hostId: h.id, status: 'ACCRUED', payoutId: null, periodMonth: { lte: periodMonth } } });
      const amount = comms.reduce((s, c) => s + c.amount, 0);
      if (amount <= 0) return { hostId: h.id, status: 'NEGATIVE_CARRIED', amount }; // stays accrued, nets next month
      const hasBank = !!h.bankAccountEnc;
      const data = { amount, status: hasBank ? 'PENDING_APPROVAL' : 'BLOCKED_NO_BANK', preparedById: actor.id, approvals: [] as never };
      const payout = existing
        ? await tx.payout.update({ where: { id: existing.id }, data })
        : await tx.payout.create({ data: { hostId: h.id, periodMonth, ...data } });
      if (hasBank) {
        // lock commissions atomically into this payout
        const locked = await tx.hostCommission.updateMany({ where: { id: { in: comms.map((c) => c.id) }, status: 'ACCRUED', payoutId: null }, data: { status: 'LOCKED', payoutId: payout.id } });
        if (locked.count !== comms.length) throw conflict('עמלות השתנו במהלך החישוב');
        await requestApproval(tx, { type: 'PAYOUT', title: `תשלום למארח ${h.businessName} · ₪${amount / 100} (${periodMonth})`, entityType: 'Payout', entityId: payout.id, payload: { payoutId: payout.id }, requiredApprovals: required, requestedById: actor.id });
      }
      await audit(tx, actor, 'Payout', payout.id, 'payout.prepared', { after: { amount, status: payout.status, commissions: comms.length } });
      return { hostId: h.id, status: payout.status, amount, payoutId: payout.id };
    });
    results.push(r);
  }
  return results;
}

registerApprovalExecutor('PAYOUT', async (tx, p: { payoutId: string }, actor) => {
  const po = await tx.payout.findUniqueOrThrow({ where: { id: p.payoutId }, include: { host: true } });
  if (po.status !== 'PENDING_APPROVAL') throw conflict('התשלום אינו ממתין לאישור');
  if (!po.host.bankAccountEnc) throw conflict('חסרים פרטי בנק');
  const approvals = (await tx.approvalRequest.findFirst({ where: { entityId: po.id, type: 'PAYOUT' } }))?.approvals ?? [];
  await tx.payout.update({ where: { id: po.id }, data: { status: 'APPROVED', approvals: approvals as never } });
  await audit(tx, actor, 'Payout', po.id, 'payout.approved', { approvedById: actor.id });
});
registerApprovalExecutor('PAYOUT:reject', async (tx, p: { payoutId: string }) => {
  await tx.hostCommission.updateMany({ where: { payoutId: p.payoutId, status: 'LOCKED' }, data: { status: 'ACCRUED', payoutId: null } });
  await tx.payout.update({ where: { id: p.payoutId }, data: { status: 'CANCELLED' } });
});

/** Bank transfer file (CSV) for approved payouts — actual transfer is manual (no bank API; open decision). */
export async function exportTransferFile(actor: Actor) {
  const list = await prisma.payout.findMany({ where: { status: { in: ['APPROVED', 'EXPORTED'] } }, include: { host: true } });
  const rows = [['host_code', 'beneficiary', 'bank', 'branch', 'account', 'amount_ils', 'period', 'payout_id']];
  for (const p of list) {
    rows.push([p.host.code, decryptField(p.host.bankHolderEnc) ?? '', decryptField(p.host.bankNameEnc) ?? '', decryptField(p.host.bankBranchEnc) ?? '', decryptField(p.host.bankAccountEnc) ?? '', (p.amount / 100).toFixed(2), p.periodMonth, p.id]);
  }
  await prisma.payout.updateMany({ where: { id: { in: list.map((p) => p.id) }, status: 'APPROVED' }, data: { status: 'EXPORTED', exportedAt: new Date() } });
  await audit(prisma, actor, 'Payout', list.map((p) => p.id).join(',') || '-', 'payout.export_file', { after: { count: list.length } });
  return '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
}

/** Mark transfer executed → commissions PAID, host gets a report through the restricted DTO only. */
export async function markPayoutPaid(payoutId: string, actor: Actor) {
  const po = await prisma.payout.findUnique({ where: { id: payoutId }, include: { host: true } });
  if (!po) throw notFound();
  if (!['APPROVED', 'EXPORTED'].includes(po.status)) throw conflict('ניתן לסמן כבוצע רק תשלום מאושר');
  await prisma.$transaction(async (tx) => {
    const u = await tx.payout.updateMany({ where: { id: payoutId, status: { in: ['APPROVED', 'EXPORTED'] } }, data: { status: 'PAID', paidAt: new Date(), paidById: actor.id } });
    if (!u.count) throw conflict('התשלום כבר סומן');
    await tx.hostCommission.updateMany({ where: { payoutId, status: 'LOCKED' }, data: { status: 'PAID' } });
    await audit(tx, actor, 'Payout', payoutId, 'payout.paid');
  });
  await notify('host_payout_report', await recipientForHost(po.hostId), { owner: po.host.ownerName, amount: (po.amount / 100).toLocaleString('he-IL'), period: po.periodMonth }, { dedupeKey: `payout-report-${payoutId}` });
  await prisma.payout.update({ where: { id: payoutId }, data: { reportSentAt: new Date() } });
  return { ok: true };
}

export async function payoutDetail(payoutId: string) {
  const po = await prisma.payout.findUnique({ where: { id: payoutId }, include: { host: true, commissions: { include: { payment: { include: { subscription: { include: { plan: true } } } } } } } });
  if (!po) throw notFound();
  const byPlan: Record<string, { count: number; amount: number }> = {};
  let reversals = 0;
  for (const c of po.commissions) {
    if (c.kind === 'REVERSAL') {
      reversals += c.amount;
      continue;
    }
    const k = c.payment?.subscription?.plan.code ?? 'OTHER';
    byPlan[k] = { count: (byPlan[k]?.count ?? 0) + 1, amount: (byPlan[k]?.amount ?? 0) + c.amount };
  }
  return { ...po, host: { id: po.host.id, businessName: po.host.businessName, bankLast4: po.host.bankLast4 }, byPlan, reversals };
}
