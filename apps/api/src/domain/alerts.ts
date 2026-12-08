// Admin alerts (8 types, spec p.74) + work tasks + human approval queue (spec p.63, p.75).
import { prisma, type Db } from '../db.js';

export const ALERT_TYPES = {
  NEW_HOST: 'מארח חדש',
  NEW_ADVERTISER: 'מפרסם חדש',
  BILLING_FAILURE: 'כשל בגבייה',
  CANCELLATION: 'ביטול מנוי',
  AI_DESIGN_PENDING: 'עיצוב AI ממתין לאישור',
  PRODUCTION_DELAY: 'עיכוב בייצור או בהתקנה',
  NOT_COLLECTED: 'גלופה שטרם נאספה',
  SUBSCRIBER_DROP: 'ירידה חריגה במנויים אצל מארח',
  HOST_REJECTED: 'מארח דחה בקשה',
  INVALID_JOIN_CODE: 'סריקת קוד הצטרפות לא תקין',
  SYSTEM: 'תקלה / מערכת',
} as const;

export async function raiseAlert(
  a: { type: keyof typeof ALERT_TYPES; severity?: 'INFO' | 'WARNING' | 'CRITICAL'; title: string; entityType?: string; entityId?: string; dedupeKey?: string },
  db: Db = prisma,
) {
  if (a.dedupeKey) {
    const ex = await db.alert.findUnique({ where: { dedupeKey: a.dedupeKey } });
    if (ex) return ex;
  }
  try {
    return await db.alert.create({ data: { ...a, severity: a.severity ?? 'INFO' } });
  } catch (e: any) {
    if (e?.code === 'P2002') return null;
    throw e;
  }
}

export async function createTask(
  t: { type: string; title: string; details?: string; entityType?: string; entityId?: string; createdBy?: string; dueAt?: Date },
  db: Db = prisma,
) {
  return db.workTask.create({ data: t });
}
