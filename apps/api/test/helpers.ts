import request from 'supertest';
import { prisma } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seedReference, seedDemoStaff, DEMO_DOMAIN, DEMO_PASSWORD, DEMO_TOTP_SECRET } from '../prisma/seed.js';
import { createPlaque } from '../src/domain/plaques.js';
import { SYSTEM } from '../src/lib/audit.js';
import { totpAt } from '../src/lib/totp.js';
import { clearSettingsCache } from '../src/lib/settings.js';
import { staffActor, onboardHost } from '../src/dev/scenario.js';

/** Empty every table of the test database (guarded: test DB only) and load reference data. */
export async function resetDb() {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('not a test database');
  const tables = await prisma.$queryRawUnsafe<{ tablename: string }[]>(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`);
  await prisma.$executeRawUnsafe(`SET session_replication_role = replica`); // bypass append-only audit trigger for cleanup
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(',')} RESTART IDENTITY CASCADE`);
  await prisma.$executeRawUnsafe(`SET session_replication_role = DEFAULT`);
  clearSettingsCache();
  await seedReference();
  await seedDemoStaff();
}

export async function stock(categoryName: string, n = 2) {
  const c = await prisma.category.findFirstOrThrow({ where: { name: categoryName } });
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < n; i++) await createPlaque(tx, { categoryId: c.id, physicalStatus: 'IN_STOCK' }, SYSTEM);
  });
}

export async function actors() {
  return {
    admin: await staffActor(`admin@${DEMO_DOMAIN}`),
    admin2: await staffActor(`admin2@${DEMO_DOMAIN}`),
    installer: await staffActor(`installer@${DEMO_DOMAIN}`),
    finance: await staffActor(`finance@${DEMO_DOMAIN}`),
    ops: await staffActor(`ops@${DEMO_DOMAIN}`),
  };
}

let hostN = 0;
export async function activeHost() {
  const a = await actors();
  hostN++;
  return onboardHost(
    { businessName: `מארח בדיקה ${hostN}`, businessType: 'מכולת', ownerName: 'בעלים', phone: `05000009${String(hostN).padStart(2, '0')}`, address: 'רחוב 1', city: 'עיר', taxId: `5140009${String(hostN).padStart(2, '0')}` },
    { rate: 0.3, installer: a.installer, admin: a.admin },
  );
}

export const app = () => createApp();

/** Logs a demo staff user in (password + TOTP) and returns an agent + csrf token. */
export async function staffAgent(role: string) {
  const agent = request.agent(app());
  const r = await agent.post('/api/auth/staff/login').send({ email: `${role}@${DEMO_DOMAIN}`, password: DEMO_PASSWORD });
  if (r.status !== 200) throw new Error(`login failed ${r.status} ${JSON.stringify(r.body)}`);
  const csrf = r.body.csrf as string;
  const v = await agent.post('/api/auth/staff/2fa/verify').set('x-csrf-token', csrf).send({ code: totpAt(DEMO_TOTP_SECRET) });
  if (v.status !== 200) throw new Error(`2fa failed ${JSON.stringify(v.body)}`);
  return { agent, csrf };
}
