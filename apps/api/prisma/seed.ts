// Seed: reference data (roles, permissions, plans, agreements, templates, launch categories) — idempotent.
// Demo data (SEED_DEMO=true, never in production) is created by driving the real domain flows and is clearly marked.
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { PERMISSIONS, ROLES } from '../src/auth/permissions.js';
import { PROFESSIONS } from '../src/ai/dictionary.js';
import { ICONS } from '../src/ai/icons.js';
import { normalizeText } from '../src/lib/normalize.js';
import { sha256, encryptField } from '../src/lib/crypto.js';
import { TEMPLATES, ADVERTISER_AGREEMENT, HOST_AGREEMENT } from './seed-data.js';

export const DEMO_DOMAIN = 'demo.trustmatch.test';
export const DEMO_PASSWORD = 'Demo-Preview-2026';
/** Fixed TOTP secret for demo staff in preview only (the 2FA screen can show the current code in demo mode). */
export const DEMO_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

export async function seedReference() {
  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({ where: { key }, create: { key, description }, update: { description } });
  }
  for (const [key, r] of Object.entries(ROLES)) {
    const role = await prisma.role.upsert({ where: { key }, create: { key, name: r.name, isSystem: true, requires2fa: r.requires2fa }, update: { name: r.name } });
    const have = await prisma.rolePermission.count({ where: { roleId: role.id } });
    if (!have) await prisma.rolePermission.createMany({ data: r.permissions.map((p) => ({ roleId: role.id, permissionKey: p })) });
  }

  const plans = [
    { code: 'BASIC', name: 'בסיס', description: 'סריקה מובילה ישירות לוואטסאפ', monthlyPrice: 10000, routing: 'WHATSAPP', sortOrder: 1,
      features: { card: false, share: false, edit_card: false, stats_scans: true, stats_visits: false, stats_clicks: false },
      highlights: ['גלופה בעיצוב אחיד אצל המארח', 'סריקה מובילה ישירות לוואטסאפ', 'הודעה מוכנה מראש', 'מספר סריקות חודשי'] },
    { code: 'PLUS', name: 'פלוס', description: 'כרטיס ביקור דיגיטלי מלא', monthlyPrice: 15000, routing: 'CARD', sortOrder: 2,
      features: { card: true, share: true, edit_card: true, stats_scans: true, stats_visits: true, stats_clicks: true },
      highlights: ['כל מה שבבסיס', 'כרטיס ביקור דיגיטלי', 'עריכה עצמית ושיתוף', 'סטטיסטיקות סריקות, כניסות והקלקות'] },
    { code: 'PREMIUM', name: 'פרימיום', description: 'מסלול עתידי – תכולה ומחיר טרם הוגדרו', monthlyPrice: null, routing: 'CARD', sortOrder: 3, status: 'HIDDEN', visibleInSignup: false,
      features: { card: true, share: true, edit_card: true, stats_scans: true, stats_visits: true, stats_clicks: true }, highlights: [] },
  ];
  for (const p of plans) {
    await prisma.plan.upsert({ where: { code: p.code }, create: { ...p, features: p.features as never, highlights: p.highlights as never }, update: {} });
  }

  for (const a of [ADVERTISER_AGREEMENT, HOST_AGREEMENT]) {
    const ex = await prisma.agreement.findUnique({ where: { type_version: { type: a.type, version: a.version } } });
    if (!ex) {
      const cur = await prisma.agreement.findFirst({ where: { type: a.type, isCurrent: true } });
      await prisma.agreement.create({ data: { ...a, hash: sha256(a.body), isCurrent: !cur } });
    }
  }

  for (const t of TEMPLATES) {
    await prisma.messageTemplate.upsert({ where: { key: t.key }, create: { ...t, variables: t.variables as never }, update: {} });
  }

  for (const [i, p] of PROFESSIONS.filter((x) => x.seed).entries()) {
    const normalizedName = normalizeText(p.name);
    let c = await prisma.category.findUnique({ where: { normalizedName } });
    if (!c) {
      c = await prisma.category.create({
        data: {
          name: p.name, normalizedName, superCategory: p.super, status: 'APPROVED', source: 'MANUAL', productionApproved: true, productionApprovedAt: new Date(),
          defaultTemplate: p.template, suggestedServices: p.services as never, restrictedPhrases: (p.restricted ?? []) as never, sortOrder: i + 1,
        },
      });
      await prisma.categoryIcon.create({ data: { categoryId: c.id, version: 1, svg: ICONS[p.icon] ?? ICONS.briefcase!, source: 'LIBRARY', isCurrent: true, checks: { passed: true } as never } });
      const syn = [...new Set(p.synonyms.map((s) => ({ text: s, normalized: normalizeText(s) })).filter((s) => s.normalized !== normalizedName).map((s) => JSON.stringify(s)))].map((s) => JSON.parse(s));
      if (syn.length) await prisma.categorySynonym.createMany({ data: syn.map((s) => ({ categoryId: c!.id, ...s })), skipDuplicates: true });
    }
  }

  // First admin from env (production) — never a hard-coded password outside demo.
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (email && password) {
    const role = await prisma.role.findUniqueOrThrow({ where: { key: 'admin' } });
    await prisma.user.upsert({ where: { email: email.toLowerCase() }, create: { kind: 'STAFF', name: 'מנהל המערכת', email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 12), roleId: role.id }, update: {} });
  }
}

export async function seedDemoStaff() {
  const staff = [
    { key: 'admin', name: 'מנהלת החברה (דמו)' },
    { key: 'ops', name: 'עובד תפעול (דמו)' },
    { key: 'installer', name: 'מתקין (דמו)', phone: '+972500000101' },
    { key: 'service', name: 'איש שירות (דמו)' },
    { key: 'finance', name: 'מנהל כספים (דמו)' },
    { key: 'admin', name: 'מנהל שני – לאישור כפול (דמו)', email: `admin2@${DEMO_DOMAIN}` },
  ];
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const s of staff) {
    const role = await prisma.role.findUniqueOrThrow({ where: { key: s.key } });
    const email = s.email ?? `${s.key}@${DEMO_DOMAIN}`;
    await prisma.user.upsert({
      where: { email },
      create: { kind: 'STAFF', name: s.name, email, phone: s.phone, passwordHash: hash, roleId: role.id, totpSecretEnc: encryptField(DEMO_TOTP_SECRET), totpEnabled: true },
      update: {},
    });
  }
}

async function main() {
  await seedReference();
  console.log('✓ reference data');
  if (process.env.SEED_DEMO === 'true') {
    if (config.isProd) throw new Error('Demo data is never seeded in production');
    await seedDemoStaff();
    const { seedDemoData } = await import('./seed-demo.js');
    await seedDemoData();
    console.log(`✓ demo data. Staff logins: admin|ops|installer|service|finance@${DEMO_DOMAIN} / ${DEMO_PASSWORD}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .then(() => prisma.$disconnect())
    .catch(async (e) => {
      console.error(e);
      await prisma.$disconnect();
      process.exit(1);
    });
}
