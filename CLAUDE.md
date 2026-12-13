# CLAUDE.md – הנחיות עבודה בריפו

## מקורות אמת
- אפיון עיקרי: `QR_PRODUCT_SPEC.md` (תקציר עבודה); משלים והדמיות: PDF האפיון (90 עמ'). אצל הלקוח, לא בריפו.
- מיפוי דרישות וסטטוס: `docs/REQUIREMENTS.md`. החלטות פתוחות: `docs/OPEN_DECISIONS.md` – **אין לקבע אותן בקוד**; פרמטר/adapter בלבד.

## כללים
- אין חיובים, הודעות, מסמכים או פריסה אמיתיים ללא אישור הלקוח. ספקים מדומים מסומנים ככאלה (`/healthz`, פס Sandbox).
- סודות ו-`.env` לא נכנסים ל-Git. `apps/api/.env.example` הוא התבנית.
- אכיפת הרשאות בשרת בלבד (`requirePerm` / בעלות לפי session). ה-UI אינו שכבת אבטחה.
- כסף באגורות (Int). כל מעבר סטטוס דרך `domain/state.ts`. כל פעולה רגישה → `audit()`; פעולות כספיות/ייצור/התקנה סופית → `requestApproval()`.
- אזור המארח מחזיר רק את `HostPortalDTO` (בדיקת חוזה ב-`test/security.test.ts`).
- אין להחליש בדיקות כדי שיעברו.
- מסד ייעודי לכל סוג הרצה לפי סיומת: `_test` (Vitest), `_e2e` (Playwright), `_load` (עומס/מדידה). סקריפט עוצר רק תהליכים שהוא הפעיל.
- תיקוני ביקורת ה-QA וראיות: `docs/QA_FIXES.md`, `docs/qa-evidence/`.

## פקודות
```bash
pnpm install
bash scripts/preview-setup.sh && bash scripts/preview-start.sh   # סביבת דמו מקומית על :4000
pnpm --filter api test           # בדיקות (מסד *_test בלבד)
pnpm -r typecheck
pnpm --filter web build
pnpm --filter web dev            # Vite על :5173 עם proxy ל-API
BASE=http://localhost:4000 node scripts/ui-smoke.cjs
pnpm e2e                         # Playwright E2E + נגישות, על מסד trustmatch_e2e ופורט 4100
bash scripts/load-qr.sh          # בדיקת עומס QR (מסד trustmatch_load ושרת משלו בפורט 4300)
bash scripts/measure-cards.sh    # מדידת רשימת הכרטיסים ב-10/500/5000/10000 (מסד trustmatch_perf_load)
bash scripts/backup-restore-test.sh  # תרגיל גיבוי ושחזור
OUT=design-screenshots/after node scripts/design-shots.cjs  # צילומי מסך ב-6 רוחבים + בדיקת גלילה אופקית
bash scripts/preview-update.sh   # עדכון ה-Preview מ-GitHub בלי למחוק נתונים (צילום מסד קודם)
```

## מבנה
ראו `docs/ARCHITECTURE.md`. Codespaces: מכולה אחת (`.devcontainer/Dockerfile`, Node 22 + PostgreSQL 16, בלי Compose), נבדקת ב-`.github/workflows/devcontainer.yml`. עיצוב: `DESIGN_SYSTEM.md` (טוקנים, רכיבים, גרפים, תבניות כרטיס). שינוי סכמה: `pnpm exec prisma migrate dev --name <name>` ב-`apps/api`.
