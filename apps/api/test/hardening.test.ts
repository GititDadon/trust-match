// Security regression suite (final hardening round): access control on the cards gallery + QR endpoint, SVG/XSS
// sanitization end to end, CSP without inline scripts, CSRF, input validation, injection-safe search, CSV formula
// guard, per-session rate limiting and uniform error envelopes.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { createApp } from '../src/app.js';
import { resetDb, stock, actors, activeHost, app, staffAgent } from './helpers.js';
import { registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { createCardForAdvertiser, updateCard } from '../src/domain/cards.js';
import { uploadManualIcon } from '../src/domain/catalog.js';
import { magicLinkFor } from '../src/auth/magic.js';
import { sanitizeSvg } from '../src/lib/svg.js';
import { sendCsv } from '../src/lib/csv.js';
import { ICONS } from '../src/ai/icons.js';

let advId: string;
let cardId: string;
let slug: string;
let categoryId: string;

async function advertiserAgent(advertiserId: string) {
  const agent = request.agent(app());
  const link = await magicLinkFor({ advertiserId });
  expect((await agent.get(new URL(link).pathname)).status).toBe(302);
  const me = await agent.get('/api/auth/me');
  return { agent, csrf: me.body.csrf as string };
}

beforeAll(async () => {
  await resetDb();
  await stock('חשמל', 2);
  const a = await actors();
  const h = await activeHost();
  const t = await registerAdvertiser({ joinCode: h.joinCode, category: 'חשמל', plan: 'PLUS', fullName: 'מפרסם הקשחה', businessName: 'עסק הקשחה', phone: '0500000871' });
  await hostResponds(t, 'APPROVE');
  await payJoinFee(t);
  const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: '+972500000871' } });
  advId = adv.id;
  categoryId = adv.categoryId;
  await installForAdvertiser(adv.id, a.installer, a.admin);
  const card = (await prisma.digitalCard.findUnique({ where: { advertiserId: adv.id } })) ?? (await createCardForAdvertiser(adv.id, a.admin));
  cardId = card.id;
  slug = card.slug;
});

describe('cards gallery & QR endpoint – broken access control / IDOR', () => {
  it('anonymous requests are refused', async () => {
    expect((await request(app()).get(`/api/admin/cards/${cardId}/qr`)).status).toBe(401);
    expect((await request(app()).get('/api/admin/cards')).status).toBe(401);
  });

  it('advertisers (even the card owner) cannot use staff card endpoints', async () => {
    const { agent } = await advertiserAgent(advId);
    expect((await agent.get(`/api/admin/cards/${cardId}/qr`)).status).toBe(403);
    expect((await agent.get('/api/admin/cards')).status).toBe(403);
  });

  it('staff without advertisers.read (installer) are refused', async () => {
    const { agent } = await staffAgent('installer');
    expect((await agent.get(`/api/admin/cards/${cardId}/qr`)).status).toBe(403);
    expect((await agent.get('/api/admin/cards')).status).toBe(403);
  });

  it('admin gets an SVG / PNG QR of the permanent card link, unknown ids 404', async () => {
    const { agent } = await staffAgent('admin');
    const svg = await agent.get(`/api/admin/cards/${cardId}/qr`).buffer(true);
    expect(svg.status).toBe(200);
    expect(svg.headers['content-type']).toMatch(/image\/svg\+xml/);
    expect(String(svg.body)).not.toMatch(/<script|on\w+=/i);
    const png = await agent.get(`/api/admin/cards/${cardId}/qr`).query({ format: 'png', download: '1' });
    expect(png.status).toBe(200);
    expect(png.headers['content-type']).toBe('image/png');
    expect(png.headers['content-disposition']).toMatch(new RegExp(`card-${slug}-qr\\.png`));
    expect((await agent.get('/api/admin/cards/nope-not-a-card/qr')).status).toBe(404);
    expect((await agent.get(`/api/admin/cards/${cardId}/qr`).query({ format: 'html' })).status).toBe(400);
  });

  it('gallery filters validate input (category id, plan) and survive injection-shaped search', async () => {
    const { agent } = await staffAgent('admin');
    expect((await agent.get('/api/admin/cards').query({ categoryId: "x' OR 1=1--" })).status).toBe(400);
    expect((await agent.get('/api/admin/cards').query({ plan: 'GOLD' })).status).toBe(400);
    const ok = await agent.get('/api/admin/cards').query({ categoryId, plan: 'PLUS' });
    expect(ok.status).toBe(200);
    expect(ok.body.rows.every((r: any) => r.categoryId === categoryId)).toBe(true);
    const inj = await agent.get('/api/admin/cards').query({ q: "'; DROP TABLE \"DigitalCard\"; --" });
    expect(inj.status).toBe(200);
    expect(inj.body.rows).toEqual([]);
    expect(await prisma.digitalCard.count()).toBeGreaterThan(0);
  });
});

describe('XSS – SVG icons and card content', () => {
  it('sanitizer keeps every built-in icon intact and strips active content', () => {
    for (const [k, v] of Object.entries(ICONS)) expect(sanitizeSvg(v), k).toBe(v);
    const evil = [
      '<svg onload="alert(1)"><path d="M1 1"/></svg>',
      '<svg><script>alert(1)</script><path d="M0 0"/></svg>',
      '<svg><foreignObject><img src=x onerror=alert(1)></foreignObject><circle r="2"/></svg>',
      '<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>',
      '<svg><use href="data:image/svg+xml,..."/></svg>',
      '<svg><path style="x:expression(alert(1))" fill="url(javascript:alert(1))" d="M0 0"/></svg>',
      '<svg><animate attributeName="href" to="javascript:alert(1)"/><path d="M0 0"/></svg>',
    ];
    for (const e of evil) {
      const out = sanitizeSvg(e) ?? '';
      expect(out).not.toMatch(/script|on\w+=|javascript:|foreignObject|<img|<a\b|<use|<animate|style=|url\(/i);
    }
    expect(sanitizeSvg('<svg/onload=alert(1)>')).toBeNull();
    expect(sanitizeSvg('<div>not svg</div>')).toBeNull();
  });

  it('manual icon upload rejects script-bearing SVG and stores only sanitized markup', async () => {
    const a = await actors();
    await expect(uploadManualIcon(categoryId, '<svg onload="alert(1)"><path d="M1 1"/></svg>', a.admin)).rejects.toThrow();
    await expect(uploadManualIcon(categoryId, '<svg><path d="M1 1"/><a href="javascript:alert(1)">x</a></svg>', a.admin)).rejects.toThrow();
    const icon = await uploadManualIcon(categoryId, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" data-x="1"><desc>d</desc><path d="M8 8h48" stroke="currentColor" stroke-width="3"/></svg>', a.admin);
    expect(icon.svg).not.toContain('data-x');
    expect(icon.svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 64 64">/);
  });

  it('a legacy malicious icon row and hostile card text render inert on the public card page', async () => {
    const a = await actors();
    await prisma.categoryIcon.updateMany({ where: { categoryId, isCurrent: true }, data: { isCurrent: false } });
    await prisma.categoryIcon.create({ data: { categoryId, version: 999, svg: '<svg onload="alert(1)"><script>alert(2)</script><path d="M1 1"/></svg>', source: 'MANUAL', checks: {} as never, isCurrent: true } });
    await updateCard(advId, { fullName: '<script>alert(3)</script>', businessName: '"><img src=x onerror=alert(4)>', phone: '0501234567', services: ['<b>x</b>'] } as never, undefined, a.admin, 'ADMIN');
    const r = await request(app()).get(`/c/${slug}`);
    expect(r.status).toBe(200);
    expect(r.text).not.toMatch(/<script>alert|<svg[^>]*onload|<img src=x/);
    expect(r.text).toContain('&quot;&gt;&lt;img src=x');
    expect(r.text).toContain('&lt;script&gt;alert(3)');
    // The page's only script carries the per-response nonce that the CSP header allows.
    const nonce = /<script nonce="([^"]+)">/.exec(r.text)?.[1];
    expect(nonce).toBeTruthy();
    expect(r.headers['content-security-policy']).toContain(`'nonce-${nonce}'`);
  });
});

describe('headers, CSRF, error envelope', () => {
  it('CSP forbids inline scripts, plugins and framing; no third-party font hosts', async () => {
    const r = await request(app()).get('/healthz');
    const csp = r.headers['content-security-policy'] as string;
    const scriptSrc = /script-src ([^;]+)/.exec(csp)?.[1] ?? '';
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(csp).toContain("script-src-attr 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/googleapis|gstatic/);
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });

  it('nonces differ per response', async () => {
    const n = async () => /'nonce-([^']+)'/.exec((await request(app()).get('/healthz')).headers['content-security-policy'] as string)?.[1];
    expect(await n()).not.toBe(await n());
  });

  it('staff mutations without a CSRF token are refused, with a token they pass the guard', async () => {
    const { agent, csrf } = await staffAgent('admin');
    expect((await agent.post(`/api/admin/cards/${cardId}/status`).send({ status: 'INACTIVE', reason: 'בדיקה' })).status).toBe(403);
    expect((await agent.post(`/api/admin/cards/${cardId}/status`).set('x-csrf-token', 'forged').send({ status: 'INACTIVE', reason: 'בדיקה' })).status).toBe(403);
    expect((await agent.post(`/api/admin/cards/${cardId}/status`).set('x-csrf-token', csrf).send({})).status).toBe(400);
  });

  it('unknown API routes and malformed JSON return the uniform error envelope without stack traces', async () => {
    const { agent, csrf } = await staffAgent('admin');
    const bad = await agent.post('/api/admin/cards/x/status').set('x-csrf-token', csrf).set('content-type', 'application/json').send('{"oops":');
    expect(bad.status).toBe(400);
    expect(bad.body.error?.code).toBeTruthy();
    expect(JSON.stringify(bad.body)).not.toMatch(/at \w+ \(|node_modules/);
  });
});

describe('CSV formula injection guard', () => {
  it('prefixes cells that start with = + - @ tab or carriage return', () => {
    let body = '';
    const res = { setHeader: () => undefined, send: (b: string) => { body = b; } } as never;
    sendCsv(res, 'x.csv', [{ a: '=HYPERLINK("http://x")', b: '\t=1+1', c: '\r@SUM(A1)', d: 'רגיל' }]);
    expect(body).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(body).toContain(`"'\t=1+1"`);
    expect(body).toContain(`"'\r@SUM(A1)"`);
    expect(body).toContain('"רגיל"');
  });
});

describe('per-session rate limit on authenticated APIs', () => {
  it('returns 429 with the error envelope once the per-minute budget is spent', async () => {
    const prev = config.apiRateLimit;
    (config as { apiRateLimit: number }).apiRateLimit = 5;
    try {
      const agent = request.agent(createApp());
      const { DEMO_DOMAIN, DEMO_PASSWORD, DEMO_TOTP_SECRET } = await import('../prisma/seed.js');
      const { totpAt } = await import('../src/lib/totp.js');
      const l = await agent.post('/api/auth/staff/login').send({ email: `admin@${DEMO_DOMAIN}`, password: DEMO_PASSWORD });
      await agent.post('/api/auth/staff/2fa/verify').set('x-csrf-token', l.body.csrf).send({ code: totpAt(DEMO_TOTP_SECRET) });
      const codes: number[] = [];
      for (let i = 0; i < 7; i++) codes.push((await agent.get('/api/admin/cards')).status);
      expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
      expect(codes.at(-1)).toBe(429);
      const r = await agent.get('/api/admin/cards');
      expect(r.body.error.code).toBe('RATE_LIMITED');
    } finally {
      (config as { apiRateLimit: number }).apiRateLimit = prev;
    }
  });
});

describe('optional staging password gate (DEMO_PASSWORD)', () => {
  it('asks for the password everywhere except /healthz, and lets the right one through', async () => {
    const prev = config.demoPassword;
    (config as { demoPassword: string }).demoPassword = 'staging-pass';
    try {
      const a = createApp();
      expect((await request(a).get('/healthz')).status).toBe(200);
      const no = await request(a).get('/api/auth/me');
      expect(no.status).toBe(401);
      expect(no.headers['www-authenticate']).toMatch(/Basic/);
      expect((await request(a).get('/').auth('x', 'wrong')).status).toBe(401);
      expect((await request(a).get('/api/auth/me').auth('anyone', 'staging-pass')).status).not.toBe(401);
    } finally {
      (config as { demoPassword: string }).demoPassword = prev;
    }
  });

  it('locks out repeated wrong passwords per address, marks pages noindex, and keeps /healthz open', async () => {
    const prev = config.demoPassword;
    const prevMax = config.gateMaxFailures;
    (config as { demoPassword: string }).demoPassword = 'staging-pass';
    (config as { gateMaxFailures: number }).gateMaxFailures = 3;
    try {
      const a = createApp();
      const ok = await request(a).get('/api/auth/me').auth('x', 'staging-pass');
      expect(ok.status).not.toBe(401);
      expect(ok.headers['x-robots-tag']).toMatch(/noindex/);
      // A request without credentials is the browser's first try: it does not count as a wrong password.
      for (let i = 0; i < 5; i++) expect((await request(a).get('/')).status).toBe(401);
      for (let i = 0; i < 3; i++) expect((await request(a).get('/').auth('x', `wrong-${i}`)).status).toBe(401);
      const locked = await request(a).get('/').auth('x', 'staging-pass');
      expect(locked.status).toBe(429);
      expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
      expect((await request(a).get('/healthz')).status).toBe(200);
    } finally {
      (config as { demoPassword: string }).demoPassword = prev;
      (config as { gateMaxFailures: number }).gateMaxFailures = prevMax;
    }
  });
});
