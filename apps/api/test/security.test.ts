// Acceptance: permissions, cross-account access, host DTO contract, installer isolation, CSRF.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost, app, staffAgent } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { hostPortal, HOST_DTO_KEYS } from '../src/domain/portal.js';
import { magicLinkFor } from '../src/auth/magic.js';
import { runMonthlyBilling } from '../src/domain/billing.js';

let hostId: string;
const advIds: string[] = [];

async function advertiserAgent(advertiserId: string) {
  const agent = request.agent(app());
  const link = await magicLinkFor({ advertiserId });
  const r = await agent.get(new URL(link).pathname);
  expect(r.status).toBe(302);
  const me = await agent.get('/api/auth/me');
  return { agent, csrf: me.body.csrf as string };
}

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 4);
  const a = await actors();
  const h = await activeHost();
  hostId = h.id;
  for (const phone of ['0500000801', '0500000802']) {
    const t = await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'PLUS', fullName: `מפרסם ${phone}`, businessName: 'עסק', phone });
    await hostResponds(t, 'APPROVE');
    await payJoinFee(t);
    const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: `+972${phone.slice(1)}` } });
    const s = await installForAdvertiser(adv.id, a.installer, a.admin);
    await runMonthlyBilling(s.nextChargeDate!);
    advIds.push(adv.id);
  }
});

describe('host portal contract', () => {
  it('exposes only whitelisted keys — no advertiser names, plans, prices or card data', async () => {
    const dto = await hostPortal(hostId);
    expect(Object.keys(dto).sort()).toEqual([...HOST_DTO_KEYS].sort());
    const json = JSON.stringify(dto);
    expect(json).not.toMatch(/מפרסם 0500000801|PLUS|פלוס|10000|15000|cardLast4|\+9725000008/);
  });
});

describe('advertiser isolation', () => {
  it('cannot read another advertiser\'s accounting document', async () => {
    const { agent } = await advertiserAgent(advIds[0]!);
    const otherDoc = await prisma.accountingDocument.findFirstOrThrow({ where: { payment: { advertiserId: advIds[1] } } });
    const ownDoc = await prisma.accountingDocument.findFirstOrThrow({ where: { payment: { advertiserId: advIds[0] } } });
    expect((await agent.get(`/api/me/documents/${ownDoc.id}`)).status).toBe(200);
    expect([403, 404]).toContain((await agent.get(`/api/me/documents/${otherDoc.id}`)).status);
  });

  it('cannot reach admin or host APIs', async () => {
    const { agent } = await advertiserAgent(advIds[0]!);
    expect((await agent.get('/api/admin/advertisers')).status).toBe(403);
    expect((await agent.get('/api/host/dashboard')).status).toBe(403);
  });

  it('mutations without the CSRF header are refused', async () => {
    const { agent } = await advertiserAgent(advIds[0]!);
    expect((await agent.post('/api/me/support').send({ message: 'שלום' })).status).toBe(403);
  });
});

describe('staff permissions', () => {
  it('unauthenticated admin access is refused', async () => {
    expect((await request(app()).get('/api/admin/dashboard')).status).toBe(401);
  });

  it('ops cannot see finance, service cannot manage users, finance sees payments', async () => {
    const ops = await staffAgent('ops');
    expect((await ops.agent.get('/api/admin/payments')).status).toBe(403);
    expect((await ops.agent.get('/api/admin/plaques')).status).toBe(200);
    const dash = await ops.agent.get('/api/admin/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.finance).toBeUndefined();
    const service = await staffAgent('service');
    expect((await service.agent.get('/api/admin/users')).status).toBe(403);
    const fin = await staffAgent('finance');
    expect((await fin.agent.get('/api/admin/payments')).status).toBe(200);
  });

  it('host bank details are never returned in host records', async () => {
    const admin = await staffAgent('admin');
    const r = await admin.agent.get(`/api/admin/hosts/${hostId}`);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toMatch(/bankAccountEnc|123456/);
  });

  it('installer sees only own tasks and cannot complete someone else\'s', async () => {
    const a = await actors();
    const inst = await staffAgent('installer');
    const r = await inst.agent.get('/api/installer/tasks');
    expect(r.status).toBe(200);
    for (const t of r.body) {
      const row = await prisma.installationTask.findUniqueOrThrow({ where: { id: t.id } });
      expect(row.installerId).toBe(a.installer.id);
    }
    const foreign = await prisma.installationTask.create({
      data: { plaqueId: (await prisma.plaque.findFirstOrThrow()).id, hostId, kind: 'REPAIR', status: 'ASSIGNED', installerId: a.admin.id },
    });
    const done = await inst.agent.post(`/api/installer/tasks/${foreign.id}/done`).set('x-csrf-token', inst.csrf).send({});
    expect([403, 404]).toContain(done.status);
    expect((await inst.agent.get('/api/admin/hosts')).status).toBe(403);
  });

  it('staff without 2FA verification cannot use admin APIs', async () => {
    const agent = request.agent(app());
    await agent.post('/api/auth/staff/login').send({ email: 'admin@demo.trustmatch.test', password: 'Demo-Preview-2026' });
    expect([401, 403]).toContain((await agent.get('/api/admin/dashboard')).status);
  });
});

describe('audit log', () => {
  it('is append-only at the database level', async () => {
    await expect(prisma.$executeRawUnsafe(`UPDATE "AuditLog" SET action='x'`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "AuditLog"`)).rejects.toThrow();
  });
});
