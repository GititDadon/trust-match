// Outbound communication: templates, consent filter, WhatsApp → SMS fallback → service task (spec p.61, p.79).
import { prisma, type Db } from '../db.js';
import { enqueue, registerJob } from '../jobs/queue.js';
import { messaging } from '../providers/messaging.js';
import { raiseAlert } from './alerts.js';

export interface Recipient {
  type: 'ADVERTISER' | 'HOST' | 'STAFF' | 'PHONE';
  id?: string | null;
  phone?: string | null;
  email?: string | null;
}

export function render(body: string, vars: Record<string, unknown>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] === undefined || vars[k] === null ? '' : String(vars[k])));
}

const MAX_ATTEMPTS = 3;

export async function notify(
  templateKey: string,
  to: Recipient,
  vars: Record<string, unknown>,
  opts: { dedupeKey?: string; channel?: 'WHATSAPP' | 'SMS' | 'EMAIL'; consent?: boolean; db?: Db; sentById?: string; immediate?: boolean; bodyOverride?: string } = {},
) {
  const db = opts.db ?? prisma;
  if (opts.dedupeKey) {
    const ex = await db.notification.findUnique({ where: { dedupeKey: opts.dedupeKey } });
    if (ex) return ex;
  }
  const tpl = await db.messageTemplate.findUnique({ where: { key: templateKey } });
  const body = opts.bodyOverride ?? (tpl ? render(tpl.body, vars) : render(String(vars.body ?? ''), vars));
  let channel = opts.channel ?? (tpl?.channel === 'SMS' ? 'SMS' : tpl?.channel === 'EMAIL' ? 'EMAIL' : 'WHATSAPP');
  let address = channel === 'EMAIL' ? to.email : to.phone;
  if (!address && channel === 'EMAIL' && to.phone) {
    channel = 'WHATSAPP';
    address = to.phone;
  }
  if (!address && to.email) {
    channel = 'EMAIL';
    address = to.email;
  }
  const base = {
    channel,
    templateKey,
    recipientType: to.type,
    recipientId: to.id ?? null,
    toAddress: address ?? '—',
    body,
    provider: messaging(channel as never).name,
    isSandbox: messaging(channel as never).isSandbox,
    dedupeKey: opts.dedupeKey,
    sentById: opts.sentById,
  };
  if (!address) return db.notification.create({ data: { ...base, status: 'FAILED', error: 'אין כתובת למשלוח' } });
  if (tpl && tpl.status === 'DISABLED') return db.notification.create({ data: { ...base, status: 'SKIPPED_NO_CONSENT', error: 'התבנית מושבתת' } });
  if (tpl?.isMarketing && !opts.consent) {
    return db.notification.create({ data: { ...base, status: 'SKIPPED_NO_CONSENT', error: 'אין הרשאת דיוור' } });
  }
  const n = await db.notification.create({ data: { ...base, status: 'QUEUED' } });
  if (opts.immediate && db === prisma) {
    const ok = await attemptSend(n.id, 1).catch(() => false);
    if (ok) return n;
  }
  await enqueue('notification.send', { id: n.id }, { db, dedupeKey: `notif-${n.id}`, maxAttempts: MAX_ATTEMPTS });
  return n;
}

/** Returns true on success. Handles fallback when giving up. */
async function attemptSend(id: string, attempt: number): Promise<boolean> {
  const n = await prisma.notification.findUnique({ where: { id } });
  if (!n || ['SENT', 'DELIVERED', 'READ'].includes(n.status)) return true;
  const mp = messaging(n.channel as never);
  const r = await mp.send(n.channel as never, n.toAddress, n.body, n.templateKey);
  if (r.ok) {
    await prisma.notification.update({
      where: { id },
      data: { provider: mp.name, status: mp.isSandbox ? 'DELIVERED' : 'SENT', providerRef: r.providerRef, attempts: { increment: 1 }, error: null },
    });
    return true;
  }
  const giveUp = !r.retryable || attempt >= MAX_ATTEMPTS;
  await prisma.notification.update({
    where: { id },
    data: { attempts: { increment: 1 }, error: r.error, status: giveUp ? 'FAILED' : 'QUEUED' },
  });
  if (giveUp) await onFinalFailure(n.id);
  return false;
}

async function onFinalFailure(id: string) {
  const n = await prisma.notification.findUniqueOrThrow({ where: { id } });
  if (n.channel === 'WHATSAPP' && n.toAddress.startsWith('+')) {
    await notify(n.templateKey ?? 'fallback', { type: n.recipientType as never, id: n.recipientId, phone: n.toAddress }, {}, {
      channel: 'SMS',
      bodyOverride: n.body,
      dedupeKey: `fallback-${n.id}`,
    }).then((f) => prisma.notification.update({ where: { id: f.id }, data: { fallbackOfId: n.id } }));
    return;
  }
  await prisma.workTask.create({
    data: {
      type: 'MESSAGE_FAILURE',
      title: `הודעה לא נמסרה (${n.templateKey ?? 'הודעה'}) – ${n.toAddress}`,
      details: n.body,
      entityType: n.recipientType,
      entityId: n.recipientId,
    },
  });
  await raiseAlert({ type: 'SYSTEM', severity: 'WARNING', title: `כשל במשלוח הודעה – ${n.toAddress}`, entityType: 'Notification', entityId: n.id });
}

registerJob('notification.send', async (payload: { id: string }, job) => {
  const ok = await attemptSend(payload.id, job.attempts);
  const n = await prisma.notification.findUnique({ where: { id: payload.id } });
  if (!ok && n?.status === 'QUEUED') throw new Error(n.error ?? 'send failed');
});

export async function recipientForAdvertiser(advertiserId: string, db: Db = prisma): Promise<Recipient> {
  const a = await db.advertiser.findUniqueOrThrow({ where: { id: advertiserId } });
  return { type: 'ADVERTISER', id: a.id, phone: a.whatsapp || a.phone, email: a.email };
}
export async function recipientForHost(hostId: string, db: Db = prisma): Promise<Recipient> {
  const h = await db.host.findUniqueOrThrow({ where: { id: hostId } });
  return { type: 'HOST', id: h.id, phone: h.phone, email: h.email };
}
