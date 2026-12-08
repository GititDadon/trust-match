export const ils = (agorot: number | null | undefined, digits = 0) =>
  agorot === null || agorot === undefined ? '—' : `₪${(agorot / 100).toLocaleString('he-IL', { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`;
export const date = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
export const dateTime = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
export const num = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('he-IL'));
export const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Math.round(n * 1000) / 10}%`);
export const phone = (p: string | null | undefined) => {
  if (!p) return '—';
  const m = p.replace('+972', '0');
  return m.length === 10 ? `${m.slice(0, 3)}-${m.slice(3)}` : m;
};

export const SUB_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'טיוטה', tone: 'gray' },
  PENDING_HOST_APPROVAL: { label: 'ממתין לאישור מארח', tone: 'amber' },
  PENDING_JOIN_PAYMENT: { label: 'ממתין לתשלום', tone: 'amber' },
  PENDING_INSTALLATION: { label: 'ממתין להתקנה', tone: 'blue' },
  ACTIVE: { label: 'פעיל', tone: 'green' },
  PAST_DUE: { label: 'בפיגור תשלום', tone: 'red' },
  FROZEN: { label: 'מוקפא', tone: 'gray' },
  CANCELLED: { label: 'בוטל', tone: 'gray' },
  REJECTED: { label: 'נדחה', tone: 'red' },
};
export const PHYSICAL: Record<string, string> = {
  IN_STOCK: 'במלאי', RESERVED: 'שמורה', IN_PRODUCTION: 'בייצור', RECEIVED: 'התקבלה', SCHEDULED: 'משובצת להתקנה', SHIPPED: 'בדרך',
  INSTALLED: 'מותקנת', PENDING_COLLECTION: 'ממתינה לאיסוף', COLLECTED: 'נאספה', INSPECTION: 'בבדיקה', DAMAGED: 'פגומה', LOST: 'אבדה', RETIRED: 'הוצאה משימוש',
};
export const ROUTE: Record<string, { label: string; tone: Tone }> = {
  UNASSIGNED: { label: 'לא משויך', tone: 'gray' },
  ASSIGNED_PENDING: { label: 'משויך – ממתין', tone: 'amber' },
  ACTIVE: { label: 'פעיל', tone: 'green' },
  TEMP_DISABLED: { label: 'מושבת זמנית', tone: 'red' },
  PERM_DISABLED: { label: 'מושבת לצמיתות', tone: 'red' },
};
export const PAYMENT: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: 'ממתין', tone: 'amber' }, PROCESSING: { label: 'בעיבוד', tone: 'blue' }, SUCCEEDED: { label: 'נגבה', tone: 'green' },
  FAILED: { label: 'נכשל', tone: 'red' }, UNKNOWN: { label: 'לא ידוע – בבירור', tone: 'amber' }, REFUNDED: { label: 'הוחזר', tone: 'gray' },
  PARTIALLY_REFUNDED: { label: 'הוחזר חלקית', tone: 'gray' }, CANCELLED: { label: 'בוטל', tone: 'gray' },
};
export const HOST_STATUS: Record<string, { label: string; tone: Tone }> = {
  ONBOARDING: { label: 'בהקמה', tone: 'amber' }, ACTIVE: { label: 'פעיל', tone: 'green' }, FROZEN: { label: 'מוקפא', tone: 'gray' }, TERMINATED: { label: 'סיים התקשרות', tone: 'red' },
};
export const PAYMENT_KIND: Record<string, string> = { JOIN_FEE: 'דמי הצטרפות', MONTHLY: 'מנוי חודשי', ONE_TIME: 'חיוב חד-פעמי' };
export const TASK_KIND: Record<string, string> = { INSTALL: 'התקנה', JOIN_INSTALL: 'גלופת הצטרפות', COLLECT: 'איסוף', REPAIR: 'תיקון', REPLACE: 'החלפה' };
export const TASK_STATUS: Record<string, { label: string; tone: Tone }> = {
  PLANNED: { label: 'מתוכנן', tone: 'gray' }, ASSIGNED: { label: 'שובץ מתקין', tone: 'blue' }, DONE_PENDING_APPROVAL: { label: 'בוצע – ממתין לאישור', tone: 'amber' },
  APPROVED: { label: 'אושר', tone: 'green' }, NOT_DONE: { label: 'לא בוצע', tone: 'red' }, RESCHEDULED: { label: 'נדחה', tone: 'gray' }, CANCELLED: { label: 'בוטל', tone: 'gray' },
};
export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'gray' | 'navy' | 'teal';
