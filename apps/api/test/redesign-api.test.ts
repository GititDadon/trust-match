// API additions for the redesigned screens: public plan comparison, dashboard period-over-period trend,
// and the card detail's physical-plaque reference (kept separate from the card's share link).
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost, app, staffAgent } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';

let cardId: string;
beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 2);
  const a = await actors();
  const h = await activeHost();
  const t = await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'PLUS', fullName: 'מפרסם עיצוב', businessName: 'עסק עיצוב', phone: '0500000881' });
  await hostResponds(t, 'APPROVE');
  await payJoinFee(t);
  const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000881' } });
  await installForAdvertiser(adv.id, a.installer, a.admin);
  cardId = (await prisma.digitalCard.findUniqueOrThrow({ where: { advertiserId: adv.id } })).id;
});

describe('public plans for the landing page', () => {
  it('lists exactly the signup-visible active plans with prices in agorot, no auth needed', async () => {
    const r = await request(app()).get('/api/register/plans');
    expect(r.status).toBe(200);
    const expected = await prisma.plan.findMany({ where: { status: 'ACTIVE', visibleInSignup: true, monthlyPrice: { not: null } } });
    expect(r.body.map((p: any) => p.code).sort()).toEqual(expected.map((p) => p.code).sort());
    for (const p of r.body) { expect(Number.isInteger(p.monthlyPrice)).toBe(true); expect(Number.isInteger(p.joinFee)).toBe(true); }
    expect(JSON.stringify(r.body)).not.toMatch(/visibleInSignup|status/);
  });
});

describe('dashboard trend', () => {
  it('returns current vs previous period for flow metrics, with null change when there is no baseline', async () => {
    const { agent } = await staffAgent('admin');
    const r = await agent.get('/api/admin/dashboard?range=month');
    expect(r.status).toBe(200);
    expect(r.body.range.previousFrom).toBeTruthy();
    for (const k of ['revenue', 'newJoiners', 'cancellations', 'newHosts', 'scans', 'visits', 'clicks']) {
      const m = r.body.trend[k];
      expect(m, k).toBeTruthy();
      expect(typeof m.current).toBe('number');
      expect(typeof m.previous).toBe('number');
      if (m.previous === 0) expect(m.change).toBeNull(); else expect(m.change).toBeCloseTo((m.current - m.previous) / m.previous);
    }
    expect(r.body.trend.newJoiners.current).toBe(r.body.growth.newJoiners);
  });
  it('ops (dashboard.ops without dashboard.finance) gets the dashboard but no finance block', async () => {
    const { agent } = await staffAgent('ops');
    const r = await agent.get('/api/admin/dashboard?range=month');
    expect(r.status).toBe(200);
    expect(r.body.finance).toBeUndefined();
    expect(r.body.trend.revenue).toBeUndefined();
    expect(r.body.trend.scans).toBeTruthy();
  });
});

describe('card detail – plaque QR is separate from the share link', () => {
  it('exposes the active plaque code and host, and the share URL is the /c/ link', async () => {
    const { agent } = await staffAgent('admin');
    const r = await agent.get(`/api/admin/cards/${cardId}`);
    expect(r.status).toBe(200);
    expect(r.body.url).toMatch(/\/c\/[a-z0-9-]+$/);
    expect(r.body.plaque).toMatchObject({ code: expect.stringMatching(/^PLQ/), hostName: expect.any(String) });
    expect(r.body.url).not.toContain(r.body.plaque.code);
  });
});
