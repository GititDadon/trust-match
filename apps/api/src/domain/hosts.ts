// Host lifecycle (spec p.49–50, 65, 77): admin-created, terms with effective date (approval), encrypted bank details
// with audited reveal, join code + join plaque, activation conditions, freeze/terminate.
import { prisma } from '../db.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { decryptField, encryptField, randomCode } from '../lib/crypto.js';
import { normalizePhone } from '../lib/phone.js';
import { requestApproval, registerApprovalExecutor } from './approvals.js';
import { createPlaque, scheduleInstallation, createCollectionTask } from './plaques.js';
import { notify, recipientForHost } from './notifications.js';
import { raiseAlert, createTask } from './alerts.js';
import { magicLinkFor, ensureUser } from '../auth/magic.js';
import { transitionPhysical } from './state.js';
import { enqueue, registerJob } from '../jobs/queue.js';

export interface HostInput {
  businessName: string;
  businessType: string;
  ownerName: string;
  phone: string;
  email?: string | null;
  address: string;
  city: string;
  hours?: string | null;
  taxId: string;
  notes?: string | null;
}

function validate(i: HostInput) {
  for (const k of ['businessName', 'businessType', 'ownerName', 'phone', 'address', 'city', 'taxId'] as const) {
    if (!i[k] || !String(i[k]).trim()) throw badRequest(`שדה חובה חסר: ${k}`, { field: k });
  }
  const phone = normalizePhone(i.phone);
  if (!phone) throw badRequest('טלפון לא תקין', { field: 'phone' });
  if (!/^\d{8,9}$/.test(i.taxId.replace(/\D/g, ''))) throw badRequest('ע.מ / ח.פ לא תקין', { field: 'taxId' });
  return { ...i, phone, taxId: i.taxId.replace(/\D/g, '') };
}

async function uniqueHostCodes() {
  for (let i = 0; i < 10; i++) {
    const code = `HST-${randomCode(5)}`;
    const joinCode = `JOIN-${randomCode(6)}`;
    const ex = await prisma.host.findFirst({ where: { OR: [{ code }, { joinCode }] } });
    if (!ex) return { code, joinCode };
  }
  throw conflict('יצירת קוד נכשלה');
}

export async function createHost(input: HostInput, actor: Actor) {
  const data = validate(input);
  const codes = await uniqueHostCodes();
  const h = await prisma.host.create({ data: { ...data, ...codes, status: 'ONBOARDING' } });
  await audit(prisma, actor, 'Host', h.id, 'host.create', { after: { ...data, code: h.code } });
  return h;
}

export async function updateHost(id: string, input: Partial<HostInput>, actor: Actor) {
  const before = await prisma.host.findUnique({ where: { id } });
  if (!before) throw notFound();
  const merged = validate({ ...(before as unknown as HostInput), ...input });
  const u = await prisma.host.update({
    where: { id },
    data: { businessName: merged.businessName, businessType: merged.businessType, ownerName: merged.ownerName, phone: merged.phone, email: merged.email, address: merged.address, city: merged.city, hours: merged.hours, taxId: merged.taxId, notes: merged.notes },
  });
  await prisma.user.updateMany({ where: { hostId: id }, data: { phone: merged.phone, name: merged.ownerName } });
  await audit(prisma, actor, 'Host', id, 'host.update', { before, after: u });
  return u;
}

export async function setBank(id: string, bank: { holder: string; bank: string; branch: string; account: string }, actor: Actor) {
  if (!bank.holder || !/^\d{2,3}$/.test(bank.bank) || !/^\d{3}$/.test(bank.branch) || !/^\d{4,12}$/.test(bank.account)) throw badRequest('פרטי בנק לא תקינים');
  await prisma.host.update({
    where: { id },
    data: { bankHolderEnc: encryptField(bank.holder), bankNameEnc: encryptField(bank.bank), bankBranchEnc: encryptField(bank.branch), bankAccountEnc: encryptField(bank.account), bankLast4: bank.account.slice(-4) },
  });
  await audit(prisma, actor, 'Host', id, 'host.bank_update', { after: { bankLast4: bank.account.slice(-4) } });
  // payouts previously blocked for missing bank can now be prepared
  await prisma.payout.updateMany({ where: { hostId: id, status: 'BLOCKED_NO_BANK' }, data: { status: 'CANCELLED' } });
}

/** Masked by default; full reveal is a documented, audited action (spec p.50, p.82). */
export async function revealBank(id: string, actor: Actor, reason: string) {
  if (!reason?.trim()) throw badRequest('חובה לציין סיבת חשיפה');
  const h = await prisma.host.findUniqueOrThrow({ where: { id } });
  await audit(prisma, actor, 'Host', id, 'host.bank_reveal', { reason });
  return { holder: decryptField(h.bankHolderEnc), bank: decryptField(h.bankNameEnc), branch: decryptField(h.bankBranchEnc), account: decryptField(h.bankAccountEnc) };
}

/** Commission change = change of commercial terms → effective date + human approval (spec p.50, p.63). */
export async function requestCommissionChange(hostId: string, rate: number, effectiveFrom: Date, reason: string, actor: Actor) {
  if (!(rate >= 0 && rate <= 1)) throw badRequest('שיעור עמלה לא תקין');
  const h = await prisma.host.findUniqueOrThrow({ where: { id: hostId } });
  return requestApproval(prisma, {
    type: 'COMMISSION_CHANGE',
    title: `שינוי עמלה – ${h.businessName} ${Math.round(rate * 100)}% מ-${effectiveFrom.toISOString().slice(0, 10)}`,
    entityType: 'Host',
    entityId: hostId,
    payload: { hostId, rate, effectiveFrom: effectiveFrom.toISOString(), reason },
    requestedById: actor.id,
  });
}

registerApprovalExecutor('COMMISSION_CHANGE', async (tx, p: { hostId: string; rate: number; effectiveFrom: string; reason: string }, actor) => {
  const prev = await tx.hostCommissionTerm.findFirst({ where: { hostId: p.hostId }, orderBy: { effectiveFrom: 'desc' } });
  await tx.hostCommissionTerm.create({ data: { hostId: p.hostId, rate: p.rate, effectiveFrom: new Date(p.effectiveFrom), reason: p.reason, approvedById: actor.id } });
  await audit(tx, actor, 'Host', p.hostId, 'commission.update', { before: { rate: prev ? Number(prev.rate) : null }, after: { rate: p.rate, from: p.effectiveFrom }, reason: p.reason, approvedById: actor.id });
});

/** Create the host's dedicated join plaque (unique QR to /j/{joinCode}) and schedule its installation. */
export async function createJoinPlaque(hostId: string, actor: Actor) {
  const existing = await prisma.plaque.findFirst({ where: { kind: 'JOIN', joinHostId: hostId, physicalStatus: { notIn: ['RETIRED', 'LOST', 'DAMAGED'] } } });
  if (existing) return existing;
  const p = await prisma.$transaction((tx) => createPlaque(tx, { kind: 'JOIN', joinHostId: hostId, physicalStatus: 'IN_STOCK' }, actor));
  await scheduleInstallation(p.id, hostId, 'JOIN_INSTALL', actor);
  return p;
}

/** Regenerate join code (old code stops working immediately). */
export async function regenerateJoinCode(hostId: string, actor: Actor) {
  const { joinCode } = await uniqueHostCodes();
  const before = await prisma.host.findUniqueOrThrow({ where: { id: hostId } });
  await prisma.host.update({ where: { id: hostId }, data: { joinCode } });
  await audit(prisma, actor, 'Host', hostId, 'host.join_code_regenerated', { before: { joinCode: before.joinCode }, after: { joinCode } });
  return joinCode;
}

/** Activation conditions (proposal p.77): signed agreement uploaded + join plaque installed. Bank required before first payout, not activation. */
export async function activationChecklist(hostId: string) {
  const h = await prisma.host.findUniqueOrThrow({ where: { id: hostId } });
  const agreement = await prisma.agreementAcceptance.findFirst({ where: { hostId } });
  const joinInstalled = await prisma.plaque.findFirst({ where: { kind: 'JOIN', joinHostId: hostId, physicalStatus: 'INSTALLED' } });
  return { agreementSigned: !!agreement, joinPlaqueInstalled: !!joinInstalled, bankDetails: !!h.bankAccountEnc };
}

export async function activateHost(hostId: string, actor: Actor) {
  const h = await prisma.host.findUniqueOrThrow({ where: { id: hostId } });
  if (!['ONBOARDING', 'FROZEN'].includes(h.status)) throw conflict('לא ניתן להפעיל מארח במצב זה');
  const c = await activationChecklist(hostId);
  if (!c.agreementSigned || !c.joinPlaqueInstalled) throw conflict('תנאי הפעלה חסרים: הסכם חתום וגלופת הצטרפות מותקנת');
  await prisma.host.update({ where: { id: hostId }, data: { status: 'ACTIVE', joinCodeActive: true, activatedAt: h.activatedAt ?? new Date(), frozenAt: null } });
  await audit(prisma, actor, 'Host', hostId, 'host.activate', { before: { status: h.status }, after: { status: 'ACTIVE' } });
  await ensureUser({ hostId });
  if (h.status === 'ONBOARDING') {
    await notify('host_welcome', await recipientForHost(hostId), { owner: h.ownerName, link: await magicLinkFor({ hostId }) }, { dedupeKey: `host-welcome-${hostId}` });
    await raiseAlert({ type: 'NEW_HOST', title: `מארח חדש הופעל – ${h.businessName}`, entityType: 'Host', entityId: hostId, dedupeKey: `new-host-${hostId}` });
  }
}

export async function freezeHost(hostId: string, actor: Actor, reason: string) {
  const h = await prisma.host.update({ where: { id: hostId }, data: { status: 'FROZEN', joinCodeActive: false, frozenAt: new Date() } });
  await audit(prisma, actor, 'Host', hostId, 'host.freeze', { reason });
  return h;
}

/** Termination: blocked with an open balance unless approved; freezes join code, collection tasks, notifies advertisers. */
export async function terminateHost(hostId: string, actor: Actor, reason: string, opts: { approved?: boolean } = {}) {
  const balance = await prisma.hostCommission.aggregate({ _sum: { amount: true }, where: { hostId, status: { in: ['ACCRUED', 'LOCKED'] } } });
  const open = balance._sum.amount ?? 0;
  if (open !== 0 && !opts.approved) {
    return requestApproval(prisma, { type: 'HOST_TERMINATE_BALANCE', title: `סיום התקשרות עם יתרה פתוחה ₪${open / 100}`, entityType: 'Host', entityId: hostId, payload: { hostId, reason }, requestedById: actor.id });
  }
  await doTerminate(hostId, actor, reason);
  return { ok: true };
}

async function doTerminate(hostId: string, actor: Actor, reason: string) {
  const h = await prisma.host.update({ where: { id: hostId }, data: { status: 'TERMINATED', joinCodeActive: false, terminatedAt: new Date() } });
  await audit(prisma, actor, 'Host', hostId, 'host.terminate', { reason });
  const assignments = await prisma.plaqueAssignment.findMany({ where: { hostId, endedAt: null }, include: { plaque: true, advertiser: true } });
  for (const a of assignments) {
    await createTask({ type: 'OPS', title: `מארח סיים התקשרות – הצעת העברה למפרסם ${a.advertiser.fullName}`, entityType: 'Advertiser', entityId: a.advertiserId });
    await notify('host_terminated', { type: 'ADVERTISER', id: a.advertiserId, phone: a.advertiser.whatsapp }, { name: a.advertiser.fullName }, { dedupeKey: `host-term-${hostId}-${a.advertiserId}` });
  }
  const installed = await prisma.plaque.findMany({ where: { OR: [{ joinHostId: hostId }, { assignments: { some: { hostId, endedAt: null } } }], physicalStatus: 'INSTALLED' } });
  for (const p of installed) {
    await prisma.$transaction((tx) => transitionPhysical(tx, p.id, 'PENDING_COLLECTION', actor, 'מארח סיים התקשרות'));
    await createCollectionTask(p.id, hostId, actor, 'מארח סיים התקשרות');
  }
  return h;
}

registerApprovalExecutor('HOST_TERMINATE_BALANCE', async (tx, p: { hostId: string; reason: string }, actor) => {
  await enqueue('host.terminate', { hostId: p.hostId, reason: p.reason, actor }, { db: tx, dedupeKey: `host-terminate-${p.hostId}` });
});

registerJob('host.terminate', async (d: { hostId: string; reason: string; actor: Actor }) => {
  await doTerminate(d.hostId, d.actor, d.reason);
});
