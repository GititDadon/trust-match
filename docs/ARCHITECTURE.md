# ארכיטקטורה

## תמונה כללית
```
דפדפן (React SPA, RTL)  ──HTTPS──►  Node 22 / Express (apps/api)  ──►  PostgreSQL 16 (Prisma)
סורק QR  ──► /q/:code (302) · /j/:code · /a/:token · /c/:slug (SSR)        │
                                                      ├─ תור משימות ב-Postgres (jobs) + מתזמן אוטומציות
                                                      ├─ LISTEN/NOTIFY לביטול מטמון ניתוב מיידי
                                                      └─ Adapters: payments · documents · messaging · AI · storage (Sandbox/מקומי)
```
שרת אחד מגיש גם את ה-API וגם את ה-SPA הבנוי (`apps/web/dist`), כך שסביבת Preview רצה על פורט אחד.

## מבנה הריפו (pnpm monorepo)
| תיקייה | תוכן |
|---|---|
| `apps/api/prisma` | סכמה, migrations, seed (נתוני ייחוס) ו-seed-demo (נתוני דמו מסומנים, נוצרים דרך התהליכים האמיתיים) |
| `apps/api/src/domain` | לוגיקה עסקית: registration, routing, plaques, subscriptions, billing, payouts, installations, catalog, cards, notifications, metrics, approvals, state machines |
| `apps/api/src/routes` | public (QR, כרטיס, webhooks), auth, registration, portal (מפרסם/מארח), admin/{core,people,ops,money} |
| `apps/api/src/providers` | adapters לספקים – כרגע Sandbox בלבד, מסומנים ככאלה ב-`/healthz` ובממשק |
| `apps/api/src/jobs` | תור משימות (dedupe, retries, dead-letter) ו-11 אוטומציות מתוזמנות (Asia/Jerusalem) |
| `apps/api/test` | בדיקות אינטגרציה מול מסד `_test` אמיתי |
| `apps/web/src` | React 19 + Vite + Tailwind v4: `pages/{public,register,portal,admin}`, `ui/kit.tsx` (מערכת עיצוב), `lib/` |

## החלטות מפתח
- **כסף באגורות (Int)**, אחוזים כ-Decimal. מחיר בפועל נשמר על המנוי.
- **מכונות מצבים** (`domain/state.ts`) לכל ציר: מנוי, גלופה פיזית, הפניית QR. כל מעבר מאומת ונרשם (`*StatusEvent` + Audit).
- **הרשאות כנתונים (RBAC)**: Role ↔ Permission בטבלאות; בדיקה בשרת בכל endpoint (`requirePerm`); בעלות לפי session בלבד.
- **אישורים (Four-Eyes)**: `ApprovalRequest` עם executors רשומים; המבקש אינו יכול לאשר; כשל ביצוע מחזיר לתור עם סיבה.
- **Idempotency**: מפתח לכל חיוב (מנוי+תקופה+סוג), unique על webhook event, unique חלקי לשיוך פעיל אחד לגלופה, עמלת BASE אחת לתשלום.
- **Audit append-only**: trigger במסד חוסם UPDATE/DELETE.
- **סשנים במסד** (cookie `tm_sid`, httpOnly, SameSite=Lax), CSRF בכותרת `x-csrf-token`, TOTP לצוות, OTP hashed ללקוחות.
- **הצפנת שדות** (AES-256-GCM) לפרטי בנק וסודות TOTP.
- **ניתוב QR**: מטמון בזיכרון עם ביטול מיידי דרך `NOTIFY`; רישום אירועים באצוות אסינכרוניות; dedup לפי IP hash בחלון מוגדר.
- **Host DTO**: אזור המארח מקבל אובייקט ייעודי עם רשימת מפתחות מותרת (נבדק בחוזה).

## ספקים (Adapters)
| ספק | ממשק | מימוש היום | למעבר לספק אמיתי |
|---|---|---|---|
| סליקה | tokenize, charge(idempotencyKey), lookup, refund, webhook | `sandbox` – כרטיסי בדיקה, timeout, כשל מאוחר | adapter חדש + אישור (#14) |
| מסמכים | issue(receipt/credit) | `sandbox` – מסמכי SBX ב-HTML | #15 |
| הודעות | send(WhatsApp→SMS fallback), status | `sandbox` – תיבה מדומה `/sandbox/inbox` | #16 |
| AI | classify, icon, questionnaire, card copy | `local` – ללא עלות | #17, #18 |
| אחסון | save/read קבצים פרטיים | דיסק מקומי | #20 |
