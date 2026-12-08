// Installation batches (1st/15th) and tasks; final human approval activates QR + subscription + billing cycle
// in ONE transaction (spec p.57, p.72 #8, p.75).
import { prisma } from '../db.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { billingDayFor } from '../lib/calendar.js';
import { transitionPhysical, transitionRoute, transitionSubscription } from './state.js';
import { notifyRouteChange } from './routing.js';
import { raiseAlert } from './alerts.js';
import { requestApproval, registerApprovalExecutor } from './approvals.js';
import { notify, recipientForAdvertiser, recipientForHost } from './notifications.js';
import { firstChargeDate } from './billing.js';
import { scheduleInstallation } from './plaques.js';
import { getSetting } from '../lib/settings.js';
import { magicLinkFor } from '../auth/magic.js';

export async function markTaskDone(taskId: string, actor: Actor, opts: { photoFileId?: string; notes?: string; installerOnly?: boolean }) {
  const t = await prisma.installationTask.findUnique({ where: { id: taskId }, include: { plaque: true, host: true } });
  if (!t) throw notFound();
  if (opts.installerOnly && t.installerId !== actor.id) throw forbidden('המשימה אינה משויכת אליך');
  if (!['PLANNED', 'ASSIGNED'].includes(t.status)) throw conflict('המשימה אינה פתוחה');
  const cfg = (await getSetting('installations')) as { requirePhoto: boolean };
  if (cfg.requirePhoto && !opts.photoFileId && t.kind !== 'COLLECT') throw badRequest('נדרשת תמונת התקנה');
  const u = await prisma.installationTask.update({ where: { id: taskId }, data: { status: 'DONE_PENDING_APPROVAL', photoFileId: opts.photoFileId, notes: opts.notes, doneAt: new Date() } });
  await audit(prisma, actor, 'InstallationTask', taskId, 'installation.done', { after: { photo: !!opts.photoFileId } });
  await requestApproval(prisma, {
    type: 'INSTALL_FINAL',
    title: `אישור ${t.kind === 'COLLECT' ? 'איסוף' : 'התקנה'} – ${t.host.businessName} · ${t.plaque.code}`,
    entityType: 'InstallationTask',
    entityId: taskId,
    payload: { taskId },
    requestedById: actor.id,
  });
  return u;
}

registerApprovalExecutor('INSTALL_FINAL', async (tx, payload: { taskId: string }, actor) => {
  const t = await tx.installationTask.findUniqueOrThrow({ where: { id: payload.taskId }, include: { plaque: { include: { assignments: { where: { endedAt: null }, include: { subscription: { include: { advertiser: { include: { card: true } } } } } } } } } });
  if (t.status !== 'DONE_PENDING_APPROVAL') throw conflict('המשימה אינה ממתינה לאישור');
  await tx.installationTask.update({ where: { id: t.id }, data: { status: 'APPROVED', approvedById: actor.id, approvedAt: new Date() } });
  const now = new Date();
  if (t.kind === 'COLLECT') {
    await transitionPhysical(tx, t.plaqueId, 'COLLECTED', actor, 'איסוף אושר', { collectedAt: now });
    return;
  }
  await transitionPhysical(tx, t.plaqueId, 'INSTALLED', actor, 'התקנה אושרה', { installedAt: now, activatedAt: now, installPhotoId: t.photoFileId, installLocation: t.hostId });
  if (t.kind === 'JOIN_INSTALL') {
    await audit(tx, actor, 'Host', t.hostId, 'host.join_plaque_installed');
    return;
  }
  const a = t.plaque.assignments[0];
  if (!a?.subscription) throw conflict('לגלופה אין שיוך למנוי');
  const s = a.subscription;
  if (s.status === 'PENDING_INSTALLATION') {
    const billingDay = billingDayFor(now);
    await transitionSubscription(tx, s.id, 'ACTIVE', actor, {
      event: 'INSTALL_APPROVED',
      reason: 'התקנה אושרה',
      data: { activatedAt: now, billingDay, nextChargeDate: await firstChargeDate(now) },
    });
    if (s.advertiser.card) {
      await tx.digitalCard.update({ where: { id: s.advertiser.card.id }, data: { status: 'ACTIVE', publishedAt: s.advertiser.card.publishedAt ?? now } });
    }
  } else if (!['ACTIVE'].includes(s.status)) {
    throw conflict('המנוי אינו במצב המאפשר הפעלה');
  }
  await transitionRoute(tx, t.plaqueId, 'ACTIVE', actor, 'הפעלה לאחר אישור התקנה', { disabledReason: null });
  await notifyRouteChange(tx, t.plaque.code);
});

/** Post-commit notifications for approved installations (idempotent by dedupe key). */
export async function afterInstallApproved(taskId: string) {
  const t = await prisma.installationTask.findUnique({ where: { id: taskId }, include: { plaque: { include: { assignments: { where: { endedAt: null } } } } } });
  if (!t || t.status !== 'APPROVED') return;
  const a = t.plaque.assignments[0];
  if (a && t.kind !== 'COLLECT') {
    const adv = await prisma.advertiser.findUniqueOrThrow({ where: { id: a.advertiserId } });
    await notify('plaque_status', await recipientForAdvertiser(adv.id), { name: adv.fullName, status: 'הגלופה הותקנה והופעלה', link: await magicLinkFor({ advertiserId: adv.id }) }, { dedupeKey: `plaque-active-${t.id}` });
  }
}

export async function markTaskNotDone(taskId: string, reason: string, actor: Actor, installerOnly = false) {
  if (!reason?.trim()) throw badRequest('חובה לציין סיבה');
  const t = await prisma.installationTask.findUnique({ where: { id: taskId } });
  if (!t) throw notFound();
  if (installerOnly && t.installerId !== actor.id) throw forbidden();
  if (!['PLANNED', 'ASSIGNED'].includes(t.status)) throw conflict('המשימה אינה פתוחה');
  await prisma.installationTask.update({ where: { id: taskId }, data: { status: 'RESCHEDULED', failReason: reason } });
  await audit(prisma, actor, 'InstallationTask', taskId, 'installation.not_done', { reason });
  const p = await prisma.plaque.findUniqueOrThrow({ where: { id: t.plaqueId } });
  if (p.physicalStatus === 'SCHEDULED') await prisma.$transaction((tx) => transitionPhysical(tx, t.plaqueId, 'RESERVED', actor, 'התקנה לא בוצעה'));
  const next = await scheduleInstallation(t.plaqueId, t.hostId, t.kind as never, actor, t.subscriptionId ?? undefined, t.batchId ? (await prisma.installationBatch.findUniqueOrThrow({ where: { id: t.batchId } })).date : new Date());
  await raiseAlert({ type: 'PRODUCTION_DELAY', severity: 'WARNING', title: `התקנה לא בוצעה – ${reason}`, entityType: 'InstallationTask', entityId: taskId, dedupeKey: `not-done-${taskId}` });
  if (t.subscriptionId) {
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: t.subscriptionId } });
    await notify('plaque_status', await recipientForAdvertiser(s.advertiserId), { status: `מועד ההתקנה עודכן ל-${next.batchDate?.toLocaleDateString('he-IL')}` }, { dedupeKey: `resched-${taskId}` });
  }
  return next;
}

export async function assignInstaller(taskIds: string[], installerId: string, actor: Actor) {
  const u = await prisma.user.findUnique({ where: { id: installerId }, include: { role: true } });
  if (!u || u.kind !== 'STAFF' || u.status !== 'ACTIVE') throw badRequest('מתקין לא תקין');
  await prisma.installationTask.updateMany({ where: { id: { in: taskIds }, status: { in: ['PLANNED', 'ASSIGNED'] } }, data: { installerId, status: 'ASSIGNED' } });
  await audit(prisma, actor, 'InstallationTask', taskIds.join(','), 'installation.assign_installer', { after: { installerId } });
}

export async function moveTask(taskId: string, date: Date, actor: Actor) {
  const t = await prisma.installationTask.findUniqueOrThrow({ where: { id: taskId } });
  if (!['PLANNED', 'ASSIGNED'].includes(t.status)) throw conflict('לא ניתן להעביר משימה זו');
  const batch = await prisma.installationBatch.upsert({ where: { date }, create: { date }, update: {} });
  if (batch.status === 'CLOSED') throw conflict('הסבב סגור');
  await prisma.installationTask.update({ where: { id: taskId }, data: { batchId: batch.id } });
  if (t.subscriptionId) await prisma.subscription.update({ where: { id: t.subscriptionId }, data: { expectedInstallDate: date } });
  await audit(prisma, actor, 'InstallationTask', taskId, 'installation.moved', { after: { date } });
  if (t.subscriptionId) {
    const s = await prisma.subscription.findUniqueOrThrow({ where: { id: t.subscriptionId } });
    await notify('plaque_status', await recipientForAdvertiser(s.advertiserId), { status: `מועד ההתקנה עודכן ל-${date.toLocaleDateString('he-IL')}` });
  }
}

export async function closeBatch(batchId: string, actor: Actor) {
  const open = await prisma.installationTask.count({ where: { batchId, status: { in: ['PLANNED', 'ASSIGNED', 'DONE_PENDING_APPROVAL'] } } });
  if (open) throw conflict(`יש ${open} משימות פתוחות בסבב`);
  await prisma.installationBatch.update({ where: { id: batchId }, data: { status: 'CLOSED', closedAt: new Date() } });
  await audit(prisma, actor, 'InstallationBatch', batchId, 'batch.closed');
}

/** Send installer task lists X days before a batch (automation logistics #6). */
export async function sendInstallerLists(today = new Date()) {
  const cfg = (await getSetting('installations')) as { installerListDaysBefore: number };
  const target = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + cfg.installerListDaysBefore));
  const batch = await prisma.installationBatch.findUnique({ where: { date: target }, include: { tasks: { where: { status: 'ASSIGNED' }, include: { installer: true, host: true } } } });
  if (!batch) return 0;
  const byInstaller = new Map<string, typeof batch.tasks>();
  for (const t of batch.tasks) if (t.installer) byInstaller.set(t.installerId!, [...(byInstaller.get(t.installerId!) ?? []), t]);
  for (const [, tasks] of byInstaller) {
    const inst = tasks[0]!.installer!;
    const list = tasks.map((t, i) => `${i + 1}. ${t.host.businessName}, ${t.host.address} ${t.host.city}`).join('\n');
    await notify('installer_list', { type: 'STAFF', id: inst.id, phone: inst.phone, email: inst.email }, { date: target.toLocaleDateString('he-IL'), list }, { dedupeKey: `inst-list-${batch.id}-${inst.id}` });
  }
  return byInstaller.size;
}

export { recipientForHost };
