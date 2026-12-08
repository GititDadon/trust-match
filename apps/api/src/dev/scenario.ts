// Scenario drivers: run the real domain flows end to end (used by the demo seed and by integration tests).
// Everything goes through the same functions the HTTP layer calls — no shortcuts that bypass state machines.
import sharp from 'sharp';
import { prisma } from '../db.js';
import type { Actor } from '../lib/audit.js';
import { createHost, setBank, createJoinPlaque, activateHost, type HostInput } from '../domain/hosts.js';
import { assignInstaller, markTaskDone, afterInstallApproved } from '../domain/installations.js';
import { decideApproval } from '../domain/approvals.js';
import { saveFile } from '../providers/storage.js';
import { payments } from '../providers/payments.js';
import {
  startFromJoin, setCategory, setDetails, markPhoneVerified, setPlan, saveAnswers, generateCardDraft, approveCard,
  submitRegistration, sendHostApproval, decideApproval as hostDecide, startPayment, payWithToken,
} from '../domain/registration.js';
import { cardDataSchema } from '../domain/cards.js';
import { sha256 } from '../lib/crypto.js';

export interface StaffActor extends Actor { perms: Set<string> }

export async function staffActor(email: string): Promise<StaffActor> {
  const u = await prisma.user.findUniqueOrThrow({ where: { email }, include: { role: { include: { permissions: true } } } });
  return { type: 'STAFF', id: u.id, label: u.name, perms: new Set(u.role?.permissions.map((p) => p.permissionKey) ?? []) };
}

let photoId: string | null = null;
async function installPhoto() {
  if (photoId && (await prisma.storedFile.findUnique({ where: { id: photoId } }))) return photoId;
  const buf = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 15, g: 35, b: 64 } } }).jpeg().toBuffer();
  photoId = (await saveFile(buf, { kind: 'INSTALL_PHOTO', mime: 'image/jpeg', ext: 'jpg' })).id;
  return photoId;
}

/** Installer marks the task done with a photo; an approver gives the final approval. */
export async function completeInstallTask(taskId: string, installer: StaffActor, approver: StaffActor) {
  await assignInstaller([taskId], installer.id!, approver);
  await markTaskDone(taskId, installer, { photoFileId: await installPhoto(), notes: 'הותקן', installerOnly: true });
  const ap = await prisma.approvalRequest.findFirstOrThrow({ where: { type: 'INSTALL_FINAL', entityId: taskId, status: 'PENDING' } });
  const r = await decideApproval(ap.id, approver, approver.perms, 'APPROVE');
  if (r?.status !== 'EXECUTED') throw new Error(`install approval not executed: ${r?.failureReason}`);
  await afterInstallApproved(taskId);
}

export async function onboardHost(input: HostInput, opts: { rate?: number; bank?: boolean; installer: StaffActor; admin: StaffActor }) {
  const h = await createHost(input, opts.admin);
  if (opts.rate !== undefined) await prisma.hostCommissionTerm.create({ data: { hostId: h.id, rate: opts.rate, effectiveFrom: new Date(Date.now() - 1000), reason: 'תנאי פתיחה' } });
  if (opts.bank !== false) await setBank(h.id, { holder: input.ownerName, bank: '12', branch: '600', account: '123456' }, opts.admin);
  const ag = await prisma.agreement.findFirstOrThrow({ where: { type: 'HOST', isCurrent: true } });
  await prisma.agreementAcceptance.create({ data: { agreementId: ag.id, hostId: h.id, hash: ag.hash, userAgent: 'ADMIN_RECORDED' } });
  const jp = await createJoinPlaque(h.id, opts.admin);
  const task = await prisma.installationTask.findFirstOrThrow({ where: { plaqueId: jp.id, kind: 'JOIN_INSTALL' } });
  await completeInstallTask(task.id, opts.installer, opts.admin);
  await activateHost(h.id, opts.admin);
  return prisma.host.findUniqueOrThrow({ where: { id: h.id } });
}

export interface AdvertiserInput {
  joinCode: string;
  category: string; // category name
  plan: 'BASIC' | 'PLUS';
  fullName: string;
  businessName: string;
  phone: string;
  email?: string;
  consent?: boolean;
}

/** Screens 1–11: from the join QR to "sent to host". Returns the resume token. */
export async function registerAdvertiser(a: AdvertiserInput) {
  const { token } = await startFromJoin(a.joinCode, '127.0.0.1', 'scenario');
  const cat = await prisma.category.findFirstOrThrow({ where: { name: a.category } });
  await setCategory(token, cat.id);
  const det = await setDetails(token, { fullName: a.fullName, businessName: a.businessName, phone: a.phone, sameWhatsapp: true, email: a.email, contactConsent: a.consent ?? true });
  if (det.existingAccount) throw new Error('existing account');
  await markPhoneVerified(token);
  const plan = await prisma.plan.findUniqueOrThrow({ where: { code: a.plan } });
  await setPlan(token, plan.id);
  if (a.plan === 'PLUS') {
    await saveAnswers(token, { services: [], audience: [], area: 'מרכז', years: '10' });
    await generateCardDraft(token);
    const d = await prisma.registrationDraft.findUniqueOrThrow({ where: { resumeTokenHash: sha256(token) } });
    await approveCard(token, cardDataSchema.parse(d.cardDraft), 'CLASSIC');
  }
  await submitRegistration(token);
  return token;
}

/** Host clicks the approval link (re-issued here because raw tokens are never stored). */
export async function hostResponds(resumeToken: string, decision: 'APPROVE' | 'REJECT', reason?: string) {
  const d = await prisma.registrationDraft.findUniqueOrThrow({ where: { resumeTokenHash: sha256(resumeToken) } });
  const t = await sendHostApproval(d.id);
  await hostDecide(t, decision, reason, '127.0.0.1', 'scenario');
  return t;
}

/** Screen 12: accept terms and pay the join fee on the sandbox hosted page. */
export async function payJoinFee(resumeToken: string, cardNumber = '4242424242424242') {
  const ag = await prisma.agreement.findFirstOrThrow({ where: { type: 'ADVERTISER', isCurrent: true } });
  const s = await startPayment(resumeToken, { agreementVersion: ag.version, consent: true }, '127.0.0.1', 'scenario');
  const tok = await payments().tokenize({ number: cardNumber, expiry: '12/30', cvc: '123' });
  if ('error' in tok) throw new Error(tok.error);
  return payWithToken(s.paymentId, tok);
}

export async function installForAdvertiser(advertiserId: string, installer: StaffActor, admin: StaffActor) {
  const sub = await prisma.subscription.findFirstOrThrow({ where: { advertiserId }, orderBy: { createdAt: 'desc' } });
  const task = await prisma.installationTask.findFirstOrThrow({ where: { subscriptionId: sub.id, kind: 'INSTALL', status: { in: ['PLANNED', 'ASSIGNED'] } } });
  await completeInstallTask(task.id, installer, admin);
  return prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
}
