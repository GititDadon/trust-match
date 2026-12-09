# פריסה, גיבוי ושחזור (טיוטה – פריסה מסחרית דורשת את אישורכם)

**לא בוצעה שום פריסה מסחרית.** המסמך מתאר מה נדרש כשתאשרו ספק אירוח (#20).

## דרישות סביבת ייצור
- Node 22, PostgreSQL 16 מנוהל עם גיבוי יומי מוצפן ו-PITR, אחסון קבצים פרטי, TLS, דומיין בבעלות החברה (#1).
- משתני סביבה: ראו `apps/api/.env.example`. בייצור השרת מסרב לעלות בלי `SESSION_SECRET`, `FIELD_ENCRYPTION_KEY`, `IP_HASH_SALT`, `PAYMENT_WEBHOOK_SECRET`.
- `NODE_ENV=production` מכבה אוטומטית: מצב דמו, תיבת Sandbox, seed דמו ופקדי Sandbox.
- `COOKIE_SECURE=true`, `PUBLIC_BASE_URL=https://<domain>`.

## צעדים
```bash
pnpm install --frozen-lockfile
pnpm --filter web build && pnpm --filter api build
cd apps/api && pnpm exec prisma migrate deploy
SEED_ADMIN_EMAIL=... SEED_ADMIN_PASSWORD=... pnpm exec tsx prisma/seed.ts   # נתוני ייחוס + מנהל ראשון
NODE_ENV=production node dist/server.js
```
מופע אחד מריץ את התור והמתזמן (`RUN_JOBS=true`); מופעים נוספים עם `RUN_JOBS=false`.

## גיבוי ושחזור
- גיבוי מנוהל יומי + PITR אצל ספק המסד; בנוסף `pg_dump` לילי מוצפן לאחסון נפרד.
- גיבוי תיקיית הקבצים (`STORAGE_DIR`).
- בדיקת שחזור רבעונית לסביבה נפרדת, כולל `migrate status` ובדיקת `/healthz`.
- לפני כל migration בייצור: snapshot.

## ניטור
`/healthz` לבדיקת זמינות; לוגים ב-JSON (pino); התראות מערכת נוצרות בתור ההתראות (QR health check יומי, התאמה יומית מול סליקה).

## משתני סביבה נוספים
| משתנה | תפקיד |
|---|---|
| `TRUST_PROXY` | מספר ה-proxies לפני השרת (ברירת מחדל 1), לזיהוי IP נכון בהגבלת קצב |
| `LIVE_PROVIDERS_APPROVED` | חייב להיות `true` כדי שספק אמיתי כלשהו יופעל. ללא אישור הלקוח, לא להגדיר |
| `PAYMENT_PROVIDER`, `DOCUMENTS_PROVIDER`, `WHATSAPP_PROVIDER`, `SMS_PROVIDER`, `EMAIL_PROVIDER`, `AI_PROVIDER` | בחירת מתאם לכל ספק (ברירת מחדל `sandbox`). השרת מסרב לעלות אם ספק חי מוגדר בלי אישור או בלי כל המפתחות שלו |

מצב הספקים מוצג ב-`/healthz` ובמסך "ספקים חיצוניים" בניהול (שמות משתנים בלבד, לעולם לא ערכים).

## גיבוי ושחזור
- `bash scripts/backup.sh` – pg_dump מוצפן (AES-256, PBKDF2) + קובץ SHA-256. דורש `BACKUP_PASSPHRASE`.
- `bash scripts/restore.sh <file> <new_db>` – משחזר למסד **חדש בלבד**, לא דורס מסד קיים.
- `bash scripts/backup-restore-test.sh` – תרגיל מלא: גיבוי, שחזור למסד נפרד, הרמת האפליקציה מולו והשוואת נתונים.
תזמון יומי ו-PITR ייקבעו עם בחירת האירוח (#20).
