// Seed catalog knowledge: launch categories (open decision: final list), synonyms, keywords for the local classifier,
// default card template and suggested services. Examples only — not business data.
export interface Profession {
  name: string;
  super: string;
  icon: string;
  template: 'CLASSIC' | 'BOLD' | 'WARM';
  synonyms: string[];
  keywords: string[];
  services: string[];
  restricted?: string[];
  seed?: boolean;
}

export const PROFESSIONS: Profession[] = [
  { name: 'משפטים', super: 'שירותים מקצועיים', icon: 'scales', template: 'CLASSIC', seed: true, synonyms: ['עו"ד', 'עורך דין', 'עורכת דין', 'משרד עורכי דין'], keywords: ['עורך דין', 'עורכת דין', 'משפט', 'עוד', 'ליטיגציה', 'משפטי'], services: ['דיני משפחה', 'חוזים', 'הסכמי ממון', 'דיני עבודה', 'ליטיגציה', 'נדל"ן ומקרקעין', 'ירושות וצוואות', 'תאגידים'], restricted: ['הטוב ביותר', 'מוביל', 'מבטיח זכייה', 'מומחה'] },
  { name: 'תיווך', super: 'נדל"ן', icon: 'key', template: 'CLASSIC', seed: true, synonyms: ['מתווך', 'מתווכת', 'תיווך דירות'], keywords: ['תיווך', 'מתווך', 'מתווכת'], services: ['מכירת דירות', 'השכרה', 'נכסים מסחריים', 'הערכת שווי', 'ליווי עסקה'] },
  { name: 'נדל"ן', super: 'נדל"ן', icon: 'house', template: 'CLASSIC', seed: true, synonyms: ['נדלן', 'יזמות נדל"ן', 'השקעות נדל"ן'], keywords: ['נדלן', 'נכסים', 'דירות', 'יזמות'], services: ['השקעות', 'ייזום', 'ניהול נכסים', 'ליווי רכישה'] },
  { name: 'חשבונאות', super: 'שירותים מקצועיים', icon: 'calculator', template: 'CLASSIC', seed: true, synonyms: ['רו"ח', 'רואה חשבון', 'מנהל חשבונות', 'הנהלת חשבונות', 'יועץ מס'], keywords: ['רואה חשבון', 'רוח', 'חשבונות', 'מס', 'דוחות'], services: ['דוחות שנתיים', 'הנהלת חשבונות', 'החזרי מס', 'פתיחת עסק', 'ייעוץ מס', 'שכר'] },
  { name: 'אינסטלציה', super: 'שירותי בית', icon: 'wrench', template: 'BOLD', seed: true, synonyms: ['אינסטלטור', 'שרברב'], keywords: ['אינסטלציה', 'אינסטלטור', 'נזילה', 'נזילות', 'ביוב', 'צנרת', 'דוד'], services: ['איתור נזילות', 'ביוב', 'דוודים', 'התקנות', 'פתיחת סתימות'] },
  { name: 'חשמל', super: 'שירותי בית', icon: 'bolt', template: 'BOLD', seed: true, synonyms: ['חשמלאי', 'חשמלאית'], keywords: ['חשמל', 'חשמלאי', 'לוח חשמל', 'תאורה'], services: ['תיקוני חשמל', 'לוחות חשמל', 'תאורה', 'בדיקת מתקן', 'עמדות טעינה'] },
  { name: 'שיפוצים', super: 'שירותי בית', icon: 'tools', template: 'BOLD', seed: true, synonyms: ['קבלן שיפוצים', 'שיפוצניק'], keywords: ['שיפוץ', 'שיפוצים', 'קבלן', 'גבס', 'ריצוף', 'צבע'], services: ['שיפוץ כללי', 'מטבחים', 'אמבטיות', 'גבס', 'ריצוף', 'צבע'] },
  { name: 'רכב', super: 'רכב', icon: 'car', template: 'BOLD', seed: true, synonyms: ['מוסכניק', 'מכונאי רכב', 'מוסך'], keywords: ['רכב', 'מוסך', 'מכונאי', 'צמיגים', 'טסט'], services: ['טיפולים', 'תיקונים', 'הכנה לטסט', 'צמיגים', 'מיזוג'] },
  { name: 'טכנולוגיה', super: 'טכנולוגיה', icon: 'monitor', template: 'CLASSIC', seed: true, synonyms: ['טכנאי מחשבים', 'מחשבים', 'IT', 'פיתוח תוכנה'], keywords: ['מחשב', 'מחשבים', 'תוכנה', 'אתרים', 'רשתות', 'סייבר'], services: ['תיקון מחשבים', 'רשתות', 'בניית אתרים', 'גיבוי', 'אבטחת מידע'] },
  { name: 'ייעוץ עסקי', super: 'שירותים מקצועיים', icon: 'briefcase', template: 'CLASSIC', seed: true, synonyms: ['יועץ עסקי', 'יועצת עסקית', 'ליווי עסקים'], keywords: ['ייעוץ עסקי', 'יועץ', 'אסטרטגיה', 'ליווי עסקים', 'תוכנית עסקית'], services: ['תוכנית עסקית', 'ליווי צמיחה', 'גיוס הון', 'ייעול תהליכים', 'שיווק'] },
  { name: 'מערכות סולאריות', super: 'אנרגיה', icon: 'solar', template: 'WARM', seed: true, synonyms: ['סולארי', 'פאנלים סולאריים', 'מערכות סולאריות'], keywords: ['סולארי', 'סולאריות', 'פאנלים', 'אנרגיה סולארית', 'גגות'], services: ['גגות ביתיים', 'מסחרי', 'תחזוקה', 'ייעוץ', 'מערכות אגירה'] },
  { name: 'ביטוח', super: 'שירותים פיננסיים', icon: 'shield', template: 'CLASSIC', seed: true, synonyms: ['סוכן ביטוח', 'סוכנת ביטוח'], keywords: ['ביטוח', 'פנסיה', 'סוכן ביטוח'], services: ['ביטוח רכב', 'ביטוח דירה', 'ביטוח חיים', 'פנסיה', 'ביטוח בריאות'] },
  { name: 'צילום', super: 'אמנות ועיצוב', icon: 'camera', template: 'WARM', seed: true, synonyms: ['צלם', 'צלמת'], keywords: ['צילום', 'צלם', 'צלמת', 'אירועים'], services: ['אירועים', 'תדמית', 'משפחה', 'מוצרים', 'וידאו'] },
  { name: 'עיצוב פנים', super: 'אמנות ועיצוב', icon: 'brush', template: 'WARM', seed: true, synonyms: ['מעצב פנים', 'מעצבת פנים', 'אדריכלות פנים'], keywords: ['עיצוב פנים', 'מעצבת', 'אדריכל'], services: ['תכנון דירה', 'הום סטיילינג', 'ליווי שיפוץ', 'הדמיות'] },
  { name: 'רפואת שיניים', super: 'בריאות', icon: 'tooth', template: 'CLASSIC', seed: true, synonyms: ['רופא שיניים', 'רופאת שיניים'], keywords: ['שיניים', 'רופא שיניים'], services: ['טיפולי שיניים', 'הלבנה', 'שתלים', 'יישור שיניים'], restricted: ['ללא כאב', 'מבטיח'] },
  { name: 'כושר ואימון אישי', super: 'בריאות', icon: 'fitness', template: 'BOLD', seed: true, synonyms: ['מאמן כושר', 'מאמנת כושר', 'אימון אישי'], keywords: ['כושר', 'מאמן', 'אימון', 'אימונים'], services: ['אימון אישי', 'אימון זוגי', 'תזונה', 'ירידה במשקל'] },
  { name: 'הובלות', super: 'שירותי בית', icon: 'truck', template: 'BOLD', seed: true, synonyms: ['מוביל', 'הובלות דירה'], keywords: ['הובלה', 'הובלות', 'מוביל'], services: ['הובלת דירה', 'הובלות משרדים', 'אריזה', 'אחסון'] },
  { name: 'צביעה', super: 'שירותי בית', icon: 'paint', template: 'BOLD', synonyms: ['צבעי', 'צביעת דירות'], keywords: ['צביעה', 'צבעי', 'צבע'], services: ['צביעת דירות', 'צביעה דקורטיבית', 'תיקוני טיח'] },
  { name: 'גינון', super: 'שירותי בית', icon: 'leaf', template: 'WARM', synonyms: ['גנן', 'גננת', 'גינון ונוף'], keywords: ['גינה', 'גינון', 'גנן', 'דשא'], services: ['תחזוקת גינות', 'תכנון גינה', 'השקיה', 'גיזום'] },
  { name: 'שמאות', super: 'נדל"ן', icon: 'house', template: 'CLASSIC', synonyms: ['שמאי מקרקעין', 'שמאי'], keywords: ['שמאי', 'שמאות'], services: ['שמאות מקרקעין', 'הערכת שווי'] },
  { name: 'אילוף כלבים', super: 'בעלי חיים', icon: 'dog', template: 'WARM', synonyms: ['מאלף כלבים', 'מאלפת כלבים', 'ייעוץ התנהגותי לכלבים'], keywords: ['אילוף', 'מאלף', 'מאלפת', 'כלבים', 'כלב'], services: ['אילוף גורים', 'ייעוץ התנהגותי', 'אילוף בבית הלקוח'] },
  { name: 'מספרת כלבים', super: 'בעלי חיים', icon: 'scissors', template: 'WARM', synonyms: ['טיפוח כלבים', 'גרומינג'], keywords: ['טיפוח כלבים', 'מספרת כלבים', 'גרומינג'], services: ['תספורת', 'רחצה', 'גזיזת ציפורניים'] },
  { name: 'וטרינריה', super: 'בעלי חיים', icon: 'stethoscope', template: 'CLASSIC', synonyms: ['וטרינר', 'וטרינרית'], keywords: ['וטרינר', 'וטרינרית', 'חיות'], services: ['חיסונים', 'בדיקות', 'ניתוחים'] },
  { name: 'עיצוב גבות', super: 'יופי וטיפוח', icon: 'brush', template: 'WARM', synonyms: ['מעצבת גבות'], keywords: ['גבות', 'עיצוב גבות'], services: ['עיצוב גבות', 'הרמת ריסים', 'מיקרובליידינג'] },
  { name: 'הדברה', super: 'שירותי בית', icon: 'shield', template: 'BOLD', synonyms: ['מדביר'], keywords: ['הדברה', 'מדביר', 'ג׳וקים', 'מזיקים', 'טרמיטים'], services: ['הדברת מזיקים', 'טרמיטים', 'מכרסמים'] },
  { name: 'שיעורים פרטיים', super: 'חינוך', icon: 'book', template: 'WARM', synonyms: ['מורה פרטי', 'מורה פרטית'], keywords: ['שיעורים', 'מורה', 'בגרות', 'לימוד'], services: ['מתמטיקה', 'אנגלית', 'הכנה לבגרות', 'פסיכומטרי'] },
  { name: 'ייעוץ פיננסי', super: 'שירותים פיננסיים', icon: 'chart', template: 'CLASSIC', synonyms: ['יועץ השקעות', 'מתכנן פיננסי'], keywords: ['פיננסי', 'השקעות', 'משכנתא', 'חיסכון'], services: ['תכנון פיננסי', 'משכנתאות', 'השקעות'] },
  { name: 'מוזיקה', super: 'אמנות ועיצוב', icon: 'music', template: 'WARM', synonyms: ['מורה למוזיקה', 'דיג׳יי', 'נגן'], keywords: ['מוזיקה', 'נגינה', 'דיגיי', 'גיטרה', 'פסנתר'], services: ['שיעורי נגינה', 'הופעות', 'אירועים'] },
];

export const OFFENSIVE = ['זונה', 'סמים', 'הימורים', 'נשק', 'פורנו', 'ליווי אירוטי'];

export const GENERIC_QUESTIONS = [
  { key: 'services', title: 'אילו שירותים אתה מציע?', type: 'multi', optional: false },
  { key: 'audience', title: 'מי קהל הלקוחות העיקרי שלך?', type: 'multi', optional: true, options: ['משפחות', 'צעירים', 'מבוגרים', 'בעלי עסקים', 'סטודנטים', 'עצמאים'] },
  { key: 'segment', title: 'פרטיים, עסקים או שניהם?', type: 'single', optional: true, options: ['פרטיים', 'עסקים', 'שניהם'] },
  { key: 'contact', title: 'איך הכי נוח ליצור איתך קשר?', type: 'multi', optional: true, options: ['וואטסאפ', 'שיחת טלפון', 'דוא"ל'] },
  { key: 'unique', title: 'מה מייחד אותך?', type: 'multi', optional: true, options: ['זמינות גבוהה', 'יחס אישי', 'שקיפות במחירים', 'שירות מהיר', 'שפה ברורה'] },
  { key: 'links', title: 'אתר ורשתות חברתיות', type: 'links', optional: true },
] as const;
