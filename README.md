# Trust Match

רשת המלצות עסקית מבוססת גלופות QR: בתי עסק מארחים מציבים גלופות ממותגות, לקוחותיהם בעלי המקצוע משלמים מנוי,
ולקוח סופי סורק ומגיע ישירות לוואטסאפ או לכרטיס ביקור דיגיטלי.

**מצב:** כל הדרישות המאושרות ממומשות מקצה לקצה (שרת, מסד נתונים, ממשק), 32 בדיקות אינטגרציה עוברות.
הספקים החיצוניים (סליקה, מסמכים, WhatsApp, AI) פועלים במצב **Sandbox** עד שתתקבל החלטה עסקית – ראו `docs/OPEN_DECISIONS.md`.

## צפייה מהירה
[יצירת Codespace חדש על ענף הבדיקה](https://codespaces.new/GititDadon/trust-match/tree/claude/tech-redesign) – הכול מותקן ועולה לבד, בלי טרמינל. פרטים וחשבונות דמו: [`docs/PREVIEW.md`](docs/PREVIEW.md).

## תיעוד
| מסמך | תוכן |
|---|---|
| [CLIENT_HANDOVER.md](CLIENT_HANDOVER.md) | **מסמך מסירה ללקוח**: סקירה, בדיקות קבלה, החלטות, ספקים ועלויות, מעבר ל-Production |
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) | מדריך משתמש לכל סוג משתמש וחשבונות ההדגמה |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | מיפוי כל דרישה לעמוד מקור, מימוש, בדיקה וסטטוס |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | ארכיטקטורה והחלטות טכניות |
| [docs/OPEN_DECISIONS.md](docs/OPEN_DECISIONS.md) | 24 החלטות פתוחות ואיך כל אחת מיוצגת במערכת |
| [docs/TASKS.md](docs/TASKS.md) | תוכנית משימות וסטטוס |
| [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | תוכנית בדיקות וכיסוי בדיקות הקבלה |
| [docs/PREVIEW.md](docs/PREVIEW.md) | סביבת Preview וחשבונות דמו |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | פריסה, גיבוי ושחזור (לאחר אישור) |
| [docs/PROGRESS.md](docs/PROGRESS.md) | יומן התקדמות |
| [docs/AUDIT.md](docs/AUDIT.md) | ביקורת מול האפיון, אבטחה, עומס QR, גיבוי ושחזור, נגישות |

## טכנולוגיה
Node 22 · Express · PostgreSQL 16 · Prisma · React 19 · Vite · Tailwind v4 · TanStack Query · pnpm monorepo.
