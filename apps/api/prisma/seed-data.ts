// Message templates and agreement drafts. Wording is a working draft — final legal/marketing text is an open
// decision (OPEN_DECISIONS.md). Templates are editable in the admin (communication center).
type T = { key: string; name: string; channel: string; trigger: string; audience: string; body: string; variables: string[]; isMarketing?: boolean };

export const TEMPLATES: T[] = [
  { key: 'otp_code', name: 'קוד אימות', channel: 'SMS', trigger: 'התחברות / אימות טלפון', audience: 'ADVERTISERS', body: 'קוד האימות שלך ב-Trust Match: {{code}}. הקוד בתוקף {{minutes}} דקות. אין למסור אותו לאף אחד.', variables: ['code', 'minutes'] },
  { key: 'host_approval_request', name: 'בקשת אישור למארח', channel: 'WHATSAPP', trigger: 'מפרסם שלח בקשת הצטרפות', audience: 'HOSTS', body: 'שלום {{owner}}, {{advertiser}} ({{category}}) מבקש/ת להצטרף לרשת ההמלצות של {{host}}. לאישור או דחייה: {{link}}', variables: ['owner', 'advertiser', 'category', 'host', 'link'] },
  { key: 'host_approval_reminder', name: 'תזכורת אישור למארח', channel: 'WHATSAPP', trigger: 'בקשה ממתינה לאישור', audience: 'HOSTS', body: 'תזכורת: {{advertiser}} ({{category}}) עדיין ממתין/ה לאישורך להצטרף לרשת ההמלצות שלך. הקישור נשלח בהודעה הקודמת.', variables: ['owner', 'advertiser', 'category'] },
  { key: 'host_approved', name: 'המארח אישר', channel: 'WHATSAPP', trigger: 'המארח אישר את הבקשה', audience: 'ADVERTISERS', body: 'בשורות טובות {{name}}! בית העסק אישר את הצטרפותך. להשלמת ההרשמה ותשלום דמי ההצטרפות: {{link}}', variables: ['name', 'link'] },
  { key: 'host_rejected', name: 'המארח לא אישר', channel: 'WHATSAPP', trigger: 'המארח דחה את הבקשה', audience: 'ADVERTISERS', body: 'שלום {{name}}, הפעם בית העסק לא אישר את ההצטרפות. לא בוצע חיוב. נשמח לעזור למצוא מארח אחר – פשוט השיבו להודעה זו.', variables: ['name'] },
  { key: 'welcome', name: 'ברוכים הבאים', channel: 'WHATSAPP', trigger: 'דמי הצטרפות שולמו', audience: 'ADVERTISERS', body: 'ברוכים הבאים ל-Trust Match, {{name}}! ההצטרפות אצל {{host}} הושלמה. נעדכן כשהגלופה תותקן. לאזור האישי: {{link}}', variables: ['name', 'host', 'link'] },
  { key: 'billing_failed', name: 'כשל בחיוב', channel: 'WHATSAPP', trigger: 'חיוב חודשי נכשל', audience: 'ADVERTISERS', body: 'שלום {{name}}, החיוב החודשי על סך ₪{{amount}} לא עבר. לעדכון אמצעי התשלום בקישור מאובטח: {{link}}', variables: ['name', 'amount', 'link'] },
  { key: 'plaque_status', name: 'עדכון סטטוס גלופה', channel: 'WHATSAPP', trigger: 'שינוי סטטוס גלופה / מועד התקנה', audience: 'ADVERTISERS', body: 'עדכון מ-Trust Match: {{status}}. {{link}}', variables: ['name', 'status', 'link'] },
  { key: 'plan_changed', name: 'שינוי מסלול', channel: 'WHATSAPP', trigger: 'שדרוג / שינוי מסלול', audience: 'ADVERTISERS', body: 'שלום {{name}}, המסלול שלך עודכן ל{{plan}}. השינוי יחול מהחיוב הבא.', variables: ['name', 'plan'] },
  { key: 'farewell', name: 'סיום מנוי', channel: 'WHATSAPP', trigger: 'ביטול מנוי', audience: 'ADVERTISERS', body: 'שלום {{name}}, המנוי שלך ב-Trust Match הסתיים. תודה שהיית חלק מהרשת – נשמח לראותך שוב.', variables: ['name'] },
  { key: 'host_welcome', name: 'ברוכים הבאים למארח', channel: 'WHATSAPP', trigger: 'הפעלת מארח', audience: 'HOSTS', body: 'שלום {{owner}}, בית העסק שלך הופעל ברשת Trust Match. כניסה לאזור המארח: {{link}}', variables: ['owner', 'link'] },
  { key: 'host_terminated', name: 'סיום התקשרות מארח', channel: 'WHATSAPP', trigger: 'מארח סיים התקשרות', audience: 'ADVERTISERS', body: 'שלום {{name}}, בית העסק שבו הוצבה הגלופה שלך סיים את השתתפותו ברשת. נציג יחזור אליך עם הצעה למיקום חלופי.', variables: ['name'] },
  { key: 'host_payout_report', name: 'דוח תשלום למארח', channel: 'WHATSAPP', trigger: 'בוצעה העברה למארח', audience: 'HOSTS', body: 'שלום {{owner}}, הועברו ₪{{amount}} עבור {{period}}. הפירוט המלא זמין באזור המארח.', variables: ['owner', 'amount', 'period'] },
  { key: 'installer_list', name: 'רשימת התקנות למתקין', channel: 'WHATSAPP', trigger: 'לפני סבב התקנות', audience: 'STAFF', body: 'סבב התקנות {{date}}:\n{{list}}', variables: ['date', 'list'] },
  { key: 'registration_reminder', name: 'תזכורת להשלמת הרשמה', channel: 'WHATSAPP', trigger: 'הרשמה לא הושלמה', audience: 'ADVERTISERS', body: 'שלום {{name}}, נשאר רק עוד קצת להשלמת ההצטרפות ל-Trust Match: {{link}}', variables: ['name', 'link'], isMarketing: true },
  { key: 'monthly_report', name: 'דוח פעילות חודשי', channel: 'WHATSAPP', trigger: 'תחילת חודש', audience: 'ADVERTISERS', body: 'סיכום {{period}} ב-Trust Match: {{scans}} סריקות, {{visits}} כניסות לכרטיס, {{clicks}} פניות. לפירוט באזור האישי.', variables: ['period', 'scans', 'visits', 'clicks'] },
  { key: 'route_changed', name: 'עדכון יעד QR', channel: 'WHATSAPP', trigger: 'שינוי יעד ניתוב', audience: 'ADVERTISERS', body: 'עדכון: יעד הסריקה של הגלופה שלך עודכן. {{status}}', variables: ['status'] },
  { key: 'manual', name: 'הודעה ידנית', channel: 'WHATSAPP', trigger: 'שליחה פרטנית / מרוכזת', audience: 'ADVERTISERS', body: '{{body}}', variables: ['body'] },
];

const DRAFT_NOTE = 'טיוטת עבודה לצורכי פיתוח ותצוגה. הנוסח המחייב ייקבע לאחר בדיקה משפטית (החלטה פתוחה).';

export const ADVERTISER_AGREEMENT = {
  type: 'ADVERTISER', version: '2026.1', title: 'תנאי התקשרות – מפרסם',
  body: [DRAFT_NOTE, '1. השירות: הצבת גלופה ממותגת עם קוד QR בבית עסק מארח, המובילה ללקוחות פוטנציאליים לוואטסאפ או לכרטיס ביקור דיגיטלי, לפי המסלול.',
    '2. דמי הצטרפות חד-פעמיים ודמי מנוי חודשיים לפי המסלול שנבחר, כפי שהוצגו בעת ההרשמה. החיוב החודשי מתחיל רק לאחר התקנת הגלופה ואישורה.',
    '3. מועד החיוב החודשי: ה-1 או ה-15 לחודש, לפי מועד ההפעלה.',
    '4. ביטול: באמצעות בקשה מהאזור האישי או מול השירות. הבקשה מטופלת על ידי נציג.',
    '5. פרטי אמצעי התשלום נשמרים אצל ספק הסליקה בלבד.'].join('\n\n'),
};

export const HOST_AGREEMENT = {
  type: 'HOST', version: '2026.1', title: 'הסכם מארח',
  body: [DRAFT_NOTE, '1. המארח מאפשר הצבת גלופות של בעלי מקצוע בבית העסק ומאשר כל מצטרף חדש.',
    '2. המארח זכאי לעמלה בשיעור שנקבע בתנאיו, על כל תשלום חודשי שנגבה בפועל ממפרסם המשויך אליו.',
    '3. התשלום למארח מבוצע אחת לחודש לאחר אישור, לחשבון הבנק שנמסר.',
    '4. המארח אינו חשוף לפרטי התשלום של המפרסמים.'].join('\n\n'),
};
