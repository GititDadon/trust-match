// QA finding 05: a scan answered before a flush is always written by that flush, even when the registration is still
// waiting for its dedup check; nothing is written twice; shutdown waits too. The dedup lookup is made deliberately
// slow here so the race the review saw (0 scans read after flushEvents) is reproduced on every run, not by chance.
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/settings.js', async (orig) => {
  const m = await orig<typeof import('../src/lib/settings.js')>();
  return {
    ...m,
    getSetting: async (k: string) => {
      if (k === 'analytics.dedupWindowMinutes') await new Promise((r) => setTimeout(r, 40)); // slow dedup check
      return m.getSetting(k as never);
    },
  };
});

import { prisma } from '../src/db.js';
import { resetDb, stock, actors, activeHost, app } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { flushEvents, pendingRegistrations, recordVisit } from '../src/domain/events.js';
import { invalidateRoute } from '../src/domain/routing.js';
import { reassignPlaque } from '../src/domain/plaques.js';

let code = '';
let plaqueId = '';
let advId = '';
const scan = (ip: string) => request(app()).get(`/q/${code}`).set('user-agent', 'Mozilla/5.0 (iPhone)').set('x-forwarded-for', ip);
const count = (where: object = {}) => prisma.scanEvent.count({ where: { plaqueCode: code, isBot: false, ...where } });

async function basicAdvertiser(phone: string) {
  const a = await actors();
  const h = await activeHost();
  const token = await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'BASIC', fullName: `QA05 ${phone}`, businessName: `QA05 ${phone}`, phone });
  await hostResponds(token, 'APPROVE');
  await payJoinFee(token);
  const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: `+972${phone.slice(1)}` } });
  const sub = await installForAdvertiser(adv.id, a.installer, a.admin);
  const as = await prisma.plaqueAssignment.findFirstOrThrow({ where: { advertiserId: adv.id, endedAt: null }, include: { plaque: { include: { route: true } } } });
  return { adv, sub, host: h, plaque: as.plaque };
}

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 4);
  const b = await basicAdvertiser('0500000951');
  code = b.plaque.route!.code; plaqueId = b.plaque.id; advId = b.adv.id;
  invalidateRoute();
}, 60_000);

describe('QA 05: flushEvents waits for registrations not yet in the queue', () => {
  it('BASIC: 10 isolated repetitions, scan → flush → exactly one new event each time', async () => {
    for (let i = 0; i < 10; i++) {
      const before = await count();
      const r = await scan(`10.5.0.${i + 1}`);
      expect(r.status).toBe(302);
      expect(pendingRegistrations()).toBeGreaterThan(0); // the race window is really open
      await flushEvents();
      expect(await count()).toBe(before + 1);
      await flushEvents(); // a second flush writes nothing again (no duplicates)
      expect(await count()).toBe(before + 1);
    }
  });

  it('a burst of 30 concurrent scans is fully written by one flush, once', async () => {
    const before = await count();
    await Promise.all(Array.from({ length: 30 }, (_, i) => scan(`10.6.0.${i + 1}`)));
    await flushEvents();
    expect(await count()).toBe(before + 30);
    await flushEvents();
    expect(await count()).toBe(before + 30);
  });

  it('a repeat visitor inside the dedup window is stored once as a duplicate, not lost and not double-counted', async () => {
    const before = await count();
    const dupBefore = await count({ isDuplicate: true });
    await scan('10.7.0.1');
    await scan('10.7.0.1');
    await flushEvents();
    expect(await count()).toBe(before + 2);
    expect(await count({ isDuplicate: true })).toBe(dupBefore + 1);
  });

  it('registrations started during a flush are waited for as well (shutdown path)', async () => {
    const before = await prisma.cardVisit.count({ where: { advertiserId: advId } });
    void recordVisit({ cardId: 'qa05-card', advertiserId: advId, source: 'SHARE', referrer: null }, '10.8.0.1', 'Mozilla/5.0');
    const f = flushEvents();
    void recordVisit({ cardId: 'qa05-card', advertiserId: advId, source: 'SHARE', referrer: null }, '10.8.0.2', 'Mozilla/5.0');
    await f;
    expect(pendingRegistrations()).toBe(0);
    await flushEvents();
    expect(await prisma.cardVisit.count({ where: { advertiserId: advId } })).toBe(before + 2);
  });

  it('reassignment: the printed code keeps its history per advertiser, with no lost or duplicated scans', async () => {
    const oldBefore = await count({ advertiserId: advId });
    await scan('10.9.0.1');
    await flushEvents();
    expect(await count({ advertiserId: advId })).toBe(oldBefore + 1);
    const second = await basicAdvertiser('0500000952');
    const a = await actors();
    await reassignPlaque(plaqueId, second.adv.id, second.host.id, second.sub.id, a.admin);
    invalidateRoute();
    for (let i = 0; i < 10; i++) {
      const r = await scan(`10.9.1.${i + 1}`);
      expect(r.headers.location).toContain('wa.me/972500000952');
      await flushEvents();
      expect(await count({ advertiserId: second.adv.id })).toBe(i + 1);
    }
    expect(await count({ advertiserId: advId })).toBe(oldBefore + 1); // old history untouched
  });
});
