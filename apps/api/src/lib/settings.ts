import { prisma, type Db } from '../db.js';

/** Every open business decision is a parameter (QR_PRODUCT_SPEC §13). Values marked UNDECIDED must not be treated as policy. */
export const DEFAULT_SETTINGS = {
  'billing.joinFee': { value: 20000, description: 'דמי הצטרפות (באגורות)' },
  'billing.defaultHostRate': { value: 0.3, description: 'עמלת מארח ברירת מחדל (פנימי בלבד)' },
  'billing.vatMode': { value: 'UNDECIDED', description: 'מע"מ: INCLUDED / ADDED / UNDECIDED (פתוח #3)' },
  'billing.vatRate': { value: 0.18, description: 'שיעור מע"מ (פרמטר)' },
  'billing.commissionBase': { value: 'UNDECIDED', description: 'בסיס עמלה: GROSS / NET_OF_VAT / UNDECIDED (פתוח #4). עד להחלטה: הסכום שנגבה' },
  'billing.billingDays': { value: [1, 15], description: 'ימי חיוב בחודש' },
  'billing.dunning': {
    value: { maxAttempts: 3, retryAfterDays: [3, 7, 14], disableRouteOnDebt: false, autoDisableAfterMax: false, decided: false },
    description: 'מדיניות גבייה חוזרת (פתוח #9). השבתה אוטומטית כבויה עד החלטה',
  },
  'billing.payoutDay': { value: 1, description: 'יום העברת עמלות למארחים' },
  'billing.payoutApprovals': { value: 2, description: 'מספר מאשרים לתשלום למארחים (Four-Eyes, הצעה)' },
  'billing.refundApprovals': { value: 1, description: 'מספר מאשרים להחזר כספי' },
  'calendar.rule': { value: 'NONE', description: 'טיפול בשבת/חג: NONE / ADVANCE / POSTPONE / NEXT_BUSINESS_DAY (פתוח #13)' },
  'calendar.weekendDays': { value: [5, 6], description: 'ימי סוף שבוע (0=ראשון)' },
  'routing.inactiveBehavior': {
    value: { FROZEN: 'NEUTRAL', CANCELLED: 'NEUTRAL', PAST_DUE: 'NEUTRAL', PENDING: 'NEUTRAL' },
    description: 'התנהגות QR למנוי לא פעיל: NEUTRAL / ACTIVE_DESTINATION (פתוח)',
  },
  'routing.whatsappPrefill': { value: { enabled: true, template: 'היי, הגעתי אליך דרך {{host}}' }, description: 'הודעת וואטסאפ מוכנה' },
  'routing.neutralTitle': { value: 'השירות אינו זמין כרגע', description: 'כותרת עמוד ניטרלי' },
  'otp': { value: { length: 6, ttlSeconds: 300, maxAttempts: 5, lockMinutes: 15, resendSeconds: 45, captchaAfterFailures: 3 }, description: 'מדיניות OTP' },
  'approvals.hostLink': { value: { ttlHours: 72, reminderAfterHours: 24, maxReminders: 2 }, description: 'קישור אישור מארח (פתוח)' },
  'approvals.allowSelfApproval': { value: false, description: 'האם עובד רשאי לאשר בקשה שהוא עצמו הגיש (הפרדת תפקידים). כבוי כברירת מחדל' },
  'approvals.adminOverrideHostApproval': { value: false, description: 'האם מנהל רשאי לאשר מפרסם בלי המארח (פתוח). כבוי' },
  'registration': { value: { requireEmail: false, otpStage: 'DETAILS', reminderAfterHours: 24, maxReminders: 1 }, description: 'הרשמה' },
  'card.publishBeforeInstall': { value: false, description: 'פרסום כרטיס לשיתוף עצמאי לפני התקנה (פתוח)' },
  'ai': {
    value: { similarityHigh: 0.88, similarityMedium: 0.6, monthlyBudgetUsd: 20, perUserDailyCalls: 30, iconTimeoutMs: 8000 },
    description: 'ספי AI ותקציב',
  },
  'analytics.dedupWindowMinutes': { value: 30, description: 'חלון כפילות סריקות' },
  'alerts.thresholds': {
    value: { subscriberDropPct: 20, notCollectedDays: 14, productionDelayDays: 3, zeroScanDays: 45 },
    description: 'ספי התראות',
  },
  'installations': { value: { defaultCapacity: 40, installerListDaysBefore: 2, requirePhoto: true }, description: 'התקנות' },
  'hostPortal.showPlanBreakdown': { value: false, description: 'פילוח מנויים לפי מסלול למארח (פתוח, כבוי למניעת הסקה)' },
  'reports.monthly': { value: { day: 1, hour: 10 }, description: 'מועד דוח חודשי (פתוח)' },
  'production': { value: { defaultSupplier: 'ספק ייצור (טרם נבחר)', unitCostEstimate: 8000, leadDays: 10 }, description: 'ייצור (פתוח #11, #24)' },
} as const;

export type SettingKey = keyof typeof DEFAULT_SETTINGS;

const cache = new Map<string, { v: unknown; at: number }>();

export async function getSetting<K extends SettingKey>(key: K, db: Db = prisma): Promise<(typeof DEFAULT_SETTINGS)[K]['value']> {
  const c = cache.get(key);
  if (c && Date.now() - c.at < 5_000) return c.v as never;
  if (db !== prisma) return load(key, db) as never; // inside a transaction: read through, no sharing
  // Single flight: concurrent readers of an expired key share one query (no thundering herd under load).
  let p = inflight.get(key);
  if (!p) {
    p = load(key, db).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return (await p) as never;
}
const inflight = new Map<string, Promise<unknown>>();
async function load(key: SettingKey, db: Db) {
  const row = await db.systemSetting.findUnique({ where: { key } });
  const v = row ? row.value : DEFAULT_SETTINGS[key].value;
  cache.set(key, { v, at: Date.now() });
  return v;
}

export async function setSetting(key: SettingKey, value: unknown, actorId?: string) {
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value: value as never, description: DEFAULT_SETTINGS[key].description, updatedById: actorId },
    update: { value: value as never, updatedById: actorId },
  });
  cache.delete(key);
}

export function clearSettingsCache() {
  cache.clear();
}
