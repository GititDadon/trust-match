// Human approval queue: the system prepares a Draft Action, an authorized user approves (spec p.63, p.75).
import { prisma, type Tx } from '../db.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { PermissionKey } from '../auth/permissions.js';
import { getSetting } from '../lib/settings.js';

export const APPROVAL_PERMISSION: Record<string, PermissionKey> = {
  DESIGN_TO_PRODUCTION: 'catalog.approve',
  PAYOUT: 'payouts.approve',
  REFUND: 'refunds.approve',
  COMMISSION_CHANGE: 'terms.approve',
  INSTALL_FINAL: 'installations.approve',
  PLAN_PRICE_EXISTING: 'terms.approve',
  HOST_APPROVAL_OVERRIDE: 'terms.approve',
  HOST_TERMINATE_BALANCE: 'terms.approve',
  PRODUCTION_ORDER: 'production.approve',
  SUBSCRIPTION_TERMS: 'terms.approve',
  PRIVACY_ERASE: 'users.manage',
};

type Executor = (tx: Tx, payload: any, actor: Actor, approvalId: string) => Promise<void>;
const executors = new Map<string, Executor>();
export const registerApprovalExecutor = (type: string, fn: Executor) => executors.set(type, fn);

export async function requestApproval(
  db: Tx | typeof prisma,
  r: { type: string; title: string; entityType?: string; entityId?: string; payload: Record<string, unknown>; requiredApprovals?: number; requestedById?: string | null; note?: string },
) {
  // one open request per (type, entity)
  if (r.entityId) {
    const open = await db.approvalRequest.findFirst({ where: { type: r.type, entityId: r.entityId, status: { in: ['PENDING', 'FAILED'] } } });
    if (open) return open;
  }
  return db.approvalRequest.create({
    data: {
      type: r.type,
      title: r.title,
      entityType: r.entityType,
      entityId: r.entityId,
      payload: r.payload as never,
      requiredApprovals: r.requiredApprovals ?? 1,
      requestedById: r.requestedById ?? null,
      note: r.note,
    },
  });
}

export async function decideApproval(id: string, actor: Actor, perms: Set<string>, decision: 'APPROVE' | 'REJECT', note?: string) {
  const req = await prisma.approvalRequest.findUnique({ where: { id } });
  if (!req) throw notFound();
  const perm = APPROVAL_PERMISSION[req.type];
  if (!perm || !perms.has(perm)) throw forbidden('אין לך הרשאה לאשר פעולה מסוג זה');
  if (!['PENDING', 'FAILED'].includes(req.status)) throw conflict('הבקשה כבר טופלה');

  if (decision === 'REJECT') {
    await prisma.$transaction(async (tx) => {
      await tx.approvalRequest.update({ where: { id }, data: { status: 'REJECTED', decidedById: actor.id, decidedAt: new Date(), note } });
      await audit(tx, actor, 'ApprovalRequest', id, 'approval.reject', { reason: note });
      const rej = executors.get(`${req.type}:reject`);
      if (rej) await rej(tx, req.payload, actor, id);
    });
    return prisma.approvalRequest.findUnique({ where: { id } });
  }

  const approvals = (req.approvals as { userId: string; at: string }[]) ?? [];
  if (req.status === 'PENDING') {
    if (approvals.some((a) => a.userId === actor.id)) throw conflict('כבר אישרת בקשה זו');
    if (req.requestedById && req.requestedById === actor.id) {
      // Separation of duties: the requester never counts as an approver of a multi-approver request,
      // and may approve a single-approver request only if the company explicitly allows it.
      if (req.requiredApprovals > 1) throw badRequest('נדרש מאשר שונה ממגיש הבקשה (אישור כפול)');
      if (!(await getSetting('approvals.allowSelfApproval'))) throw forbidden('לא ניתן לאשר בקשה שהגשת בעצמך. נדרש אישור של עובד אחר');
    }
    approvals.push({ userId: actor.id!, at: new Date().toISOString() });
  }
  if (approvals.length < req.requiredApprovals) {
    await prisma.approvalRequest.update({ where: { id }, data: { approvals: approvals as never } });
    await audit(prisma, actor, 'ApprovalRequest', id, 'approval.partial', { after: { approvals: approvals.length, required: req.requiredApprovals } });
    return prisma.approvalRequest.findUnique({ where: { id } });
  }
  const exec = executors.get(req.type);
  try {
    await prisma.$transaction(async (tx) => {
      if (exec) await exec(tx, req.payload, actor, id);
      await tx.approvalRequest.update({
        where: { id },
        data: { status: 'EXECUTED', approvals: approvals as never, decidedById: actor.id, decidedAt: new Date(), failureReason: null, note },
      });
      await audit(tx, actor, req.entityType ?? 'ApprovalRequest', req.entityId ?? id, `approval.${req.type.toLowerCase()}.executed`, {
        after: req.payload,
        approvedById: actor.id,
      });
    });
  } catch (e: any) {
    // Approved but failed → back to the queue with the reason (spec p.63)
    await prisma.approvalRequest.update({
      where: { id },
      data: { status: 'FAILED', approvals: approvals as never, failureReason: String(e?.message ?? e).slice(0, 500) },
    });
    throw badRequest(`הפעולה אושרה אך נכשלה בביצוע: ${e?.message ?? e}`);
  }
  return prisma.approvalRequest.findUnique({ where: { id } });
}
