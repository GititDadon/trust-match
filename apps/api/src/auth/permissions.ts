// RBAC as data (spec p.62, p.81). Seeded into Role/Permission tables; enforcement on every endpoint.
export const PERMISSIONS = {
  'dashboard.finance': 'לוח בקרה כספי',
  'dashboard.ops': 'לוח בקרה תפעולי',
  'hosts.read': 'מארחים – קריאה',
  'hosts.write': 'מארחים – עריכה',
  'hosts.finance': 'מארחים – בנק, עמלות ותנאים',
  'advertisers.read': 'מפרסמים – קריאה',
  'advertisers.write': 'מפרסמים – טיפול ועריכה',
  'advertisers.terms': 'מנויים – שינוי מסלול ותנאים',
  'plaques.read': 'גלופות ומלאי – קריאה',
  'plaques.write': 'גלופות ומלאי – ניהול',
  'installations.read': 'התקנות – קריאה',
  'installations.write': 'התקנות – ניהול',
  'installations.approve': 'התקנות – אישור סופי',
  'installations.own': 'התקנות – משימות שלי (מתקין)',
  'catalog.read': 'קטלוג – קריאה',
  'catalog.write': 'קטלוג ו-AI – ניהול',
  'catalog.approve': 'אישור עיצוב לקטלוג ולייצור',
  'finance.read': 'כספים – קריאה',
  'finance.write': 'כספים – פעולות גבייה',
  'finance.paylink': 'שליחת קישור לעדכון אמצעי תשלום',
  'refunds.prepare': 'החזרים – הכנה',
  'refunds.approve': 'החזרים – אישור',
  'payouts.prepare': 'תשלומים למארחים – חישוב והכנה',
  'payouts.approve': 'תשלומים למארחים – אישור',
  'messages.read': 'תקשורת – קריאה',
  'messages.send': 'תקשורת – שליחה פרטנית',
  'messages.bulk': 'תקשורת – הודעות מרוכזות ותבניות',
  'alerts.read': 'התראות ומשימות',
  'terms.approve': 'אישור שינוי תנאים מסחריים / חריגות',
  'production.approve': 'אישור הזמנת ייצור (עלות)',
  'settings.write': 'הגדרות מערכת',
  'users.manage': 'משתמשים והרשאות',
  'audit.read': 'יומן שינויים',
  'data.export': 'ייצוא נתונים',
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

const ALL = Object.keys(PERMISSIONS) as PermissionKey[];

export const ROLES: Record<string, { name: string; permissions: PermissionKey[]; requires2fa: boolean }> = {
  admin: { name: 'מנהל החברה', permissions: ALL.filter((p) => p !== 'installations.own'), requires2fa: true },
  ops: {
    name: 'עובד תפעול',
    requires2fa: true,
    permissions: [
      'dashboard.ops', 'hosts.read', 'advertisers.read', 'plaques.read', 'plaques.write', 'installations.read',
      'installations.write', 'catalog.read', 'catalog.write', 'alerts.read', 'messages.read',
    ],
  },
  installer: { name: 'מתקין', requires2fa: true, permissions: ['installations.own'] },
  service: {
    name: 'איש שירות',
    requires2fa: true,
    permissions: [
      'dashboard.ops', 'hosts.read', 'advertisers.read', 'advertisers.write', 'plaques.read', 'installations.read',
      'messages.read', 'messages.send', 'finance.paylink', 'alerts.read',
    ],
  },
  finance: {
    name: 'מנהל כספים',
    requires2fa: true,
    permissions: [
      'dashboard.finance', 'dashboard.ops', 'hosts.read', 'hosts.finance', 'advertisers.read', 'advertisers.terms',
      'finance.read', 'finance.write', 'finance.paylink', 'refunds.prepare', 'payouts.prepare', 'alerts.read', 'data.export',
    ],
  },
};
