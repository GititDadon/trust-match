// Provider contract tests. Every adapter registered for a capability must pass the same contract, so a future real
// vendor adapter can be dropped in and verified with these tests before it is ever enabled (in its own sandbox mode).
import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb } from './helpers.js';
import { SandboxPayments, TEST_CARDS, type PaymentProvider } from '../src/providers/payments.js';
import { SandboxMessaging, type MessagingProvider } from '../src/providers/messaging.js';
import { LocalAiProvider, factFilter, type AiProvider } from '../src/ai/provider.js';
import { providerStatus, registerAdapter } from '../src/providers/registry.js';

beforeAll(resetDb);

export function paymentContract(name: string, make: () => PaymentProvider, cards: { ok: string; decline: string }) {
  describe(`payments contract: ${name}`, () => {
    const p = make();
    it('tokenises a valid card and never returns the full number', async () => {
      const t = await p.tokenize({ number: cards.ok, expiry: '12/30', cvc: '123' });
      expect('token' in t).toBe(true);
      if ('token' in t) {
        expect(t.last4).toBe(cards.ok.slice(-4));
        expect(JSON.stringify(t)).not.toContain(cards.ok);
      }
    });
    it('rejects malformed card data without throwing', async () => {
      const t = await p.tokenize({ number: cards.ok, expiry: '1/2', cvc: 'x' });
      expect('error' in t).toBe(true);
    });
    it('is idempotent: the same key never charges twice', async () => {
      const t = await p.tokenize({ number: cards.ok, expiry: '12/30', cvc: '123' });
      if (!('token' in t)) throw new Error('tokenize failed');
      const key = `contract:${name}:${Date.now()}`;
      const a = await p.charge({ token: t.token, amount: 10000, idempotencyKey: key, description: 'בדיקה' });
      const b = await p.charge({ token: t.token, amount: 10000, idempotencyKey: key, description: 'בדיקה' });
      expect(a.status).toBe('SUCCEEDED');
      expect(b).toEqual(a);
      const g = await p.getCharge(key);
      expect(g.status).toBe('SUCCEEDED');
      if (a.status === 'SUCCEEDED') {
        const r = await p.refund({ ref: a.ref, amount: 5000, idempotencyKey: `${key}:r` });
        expect(r.ok).toBe(true);
      }
    });
    it('reports declines as DECLINED with a reason (not an exception)', async () => {
      const t = await p.tokenize({ number: cards.decline, expiry: '12/30', cvc: '123' });
      if (!('token' in t)) throw new Error('tokenize failed');
      const r = await p.charge({ token: t.token, amount: 10000, idempotencyKey: `contract:decl:${Date.now()}`, description: 'בדיקה' });
      expect(r.status).toBe('DECLINED');
      if (r.status === 'DECLINED') expect(r.reason.length).toBeGreaterThan(0);
    });
    it('unknown charge keys are NOT_FOUND', async () => {
      expect((await p.getCharge('contract:none')).status).toBe('NOT_FOUND');
    });
    it('webhook signatures verify and tampering is rejected', () => {
      const body = JSON.stringify({ event: 'charge.succeeded', id: 'x' });
      const sig = p.signWebhook(body);
      expect(p.verifyWebhook(body, sig)).toBe(true);
      expect(p.verifyWebhook(body + ' ', sig)).toBe(false);
      expect(p.verifyWebhook(body, undefined)).toBe(false);
      expect(p.verifyWebhook(body, sig.slice(0, -1) + (sig.endsWith('0') ? '1' : '0'))).toBe(false);
    });
  });
}

export function messagingContract(name: string, make: () => MessagingProvider) {
  describe(`messaging contract: ${name}`, () => {
    const m = make();
    it('sends on every channel and returns a provider reference', async () => {
      for (const ch of ['WHATSAPP', 'SMS', 'EMAIL'] as const) {
        const r = await m.send(ch, ch === 'EMAIL' ? 'a@example.com' : '+972500000111', 'בדיקה', 'otp_code');
        expect(r.ok).toBe(true);
        expect(r.providerRef).toBeTruthy();
      }
    });
    it('failures are returned (with retryable flag), never thrown', async () => {
      const r = await m.send('WHATSAPP', '+972500000998', 'בדיקה');
      expect(r.ok).toBe(false);
      expect(typeof r.retryable).toBe('boolean');
    });
    it('declares whether it is a sandbox', () => expect(typeof m.isSandbox).toBe('boolean'));
  });
}

export function aiContract(name: string, make: () => AiProvider) {
  describe(`AI contract: ${name}`, () => {
    const a = make();
    it('classifies into one of the allowed outcomes', async () => {
      for (const t of ['עורך דין לענייני משפחה', 'אני מאלפת כלבים', 'asdkjh']) {
        const r = await a.classify(t);
        expect(['OK', 'UNCLEAR', 'BLOCKED']).toContain(r.status);
        expect(r.confidence).toBeGreaterThanOrEqual(0);
        expect(r.confidence).toBeLessThanOrEqual(1);
      }
    });
    it('icons are plain SVG with no text, scripts or external references', async () => {
      const r = await a.generateIcon('אילוף כלבים');
      expect(r.svg.trim().startsWith('<svg')).toBe(true);
      expect(r.svg).not.toMatch(/<script|<text|href=|on\w+=/i);
      expect(r.costUsd).toBeGreaterThanOrEqual(0);
    });
    it('card content only uses facts that were given (fact filter)', async () => {
      const c = await a.cardContent({ fullName: 'דנה לוי', businessName: 'לוי משפטים', category: 'משפטים', services: ['חוזים'], audience: ['עסקים'], unique: [] } as never);
      const f = factFilter(`${c.title} ${c.description}`, 'דנה לוי לוי משפטים משפטים חוזים עסקים');
      expect(f.flagged).toEqual([]);
    });
  });
}

paymentContract('sandbox', () => new SandboxPayments(), { ok: '4242424242424242', decline: Object.entries(TEST_CARDS).find(([, v]) => v.behaviour === 'DECLINE')![0] });
messagingContract('sandbox', () => new SandboxMessaging());
aiContract('local', () => new LocalAiProvider());

describe('provider registry safety', () => {
  it('ships only sandbox/local adapters, all ready', () => {
    const s = providerStatus({});
    expect(s.map((x) => x.kind).sort()).toEqual(['ai', 'documents', 'email', 'payments', 'sms', 'whatsapp']);
    expect(s.every((x) => x.mode === 'SANDBOX' && x.ready)).toBe(true);
  });
  it('an unknown adapter name is refused, never silently replaced', () => {
    const s = providerStatus({ PAYMENT_PROVIDER: 'nonexistent' }).find((x) => x.kind === 'payments')!;
    expect(s.ready).toBe(false);
    expect(s.problems[0]).toContain('ספק לא מוכר');
  });
  it('a live adapter needs explicit approval and all its secrets; only secret names are reported', () => {
    registerAdapter('sms', { name: 'contract-live-test', live: true, requiredEnv: ['CONTRACT_SMS_KEY'], description: 'test only' });
    const prev = process.env.SMS_PROVIDER;
    process.env.SMS_PROVIDER = 'contract-live-test';
    try {
      const noApproval = providerStatus({ CONTRACT_SMS_KEY: 'secret-value' }).find((x) => x.kind === 'sms')!;
      expect(noApproval.ready).toBe(false);
      expect(noApproval.problems.join(' ')).toContain('LIVE_PROVIDERS_APPROVED');
      const noSecret = providerStatus({ LIVE_PROVIDERS_APPROVED: 'true' }).find((x) => x.kind === 'sms')!;
      expect(noSecret.ready).toBe(false);
      expect(noSecret.missingEnv).toEqual(['CONTRACT_SMS_KEY']);
      const ok = providerStatus({ LIVE_PROVIDERS_APPROVED: 'true', CONTRACT_SMS_KEY: 'secret-value' }).find((x) => x.kind === 'sms')!;
      expect(ok.ready).toBe(true);
      expect(JSON.stringify(ok)).not.toContain('secret-value');
    } finally {
      if (prev === undefined) delete process.env.SMS_PROVIDER; else process.env.SMS_PROVIDER = prev;
    }
  });
  it('sandbox adapters may not declare secrets', () => {
    expect(() => registerAdapter('ai', { name: 'bad', live: false, requiredEnv: ['X'], description: '' })).toThrow();
  });
});

// Review finding 9: each capability is installed from its own selection and can be replaced on its own.
describe('each provider can be replaced independently', () => {
  it('a different SMS vendor and documents vendor take effect alone; WhatsApp, e-mail and payments stay as they were', async () => {
    const { initProviders } = await import('../src/providers/registry.js');
    const { messaging } = await import('../src/providers/messaging.js');
    const { documents, issueDocument } = await import('../src/providers/documents.js');
    const { payments } = await import('../src/providers/payments.js');
    const { prisma } = await import('../src/db.js');
    const sent: string[] = [];
    const issued: string[] = [];
    registerAdapter('sms', { name: 'test-sms', live: false, requiredEnv: [], description: 'test', create: () => ({ name: 'test-sms', isSandbox: true, send: async (ch: string, to: string) => { sent.push(`${ch}:${to}`); return { ok: true, providerRef: 'x' }; } }) });
    registerAdapter('documents', { name: 'test-docs', live: false, requiredEnv: [], description: 'test', create: () => ({ name: 'test-docs', isSandbox: true, issue: async (_db: unknown, p: { kind: string }) => { issued.push(p.kind); return { id: 'doc', number: 'TEST-1' }; } }) });
    const prev = { SMS_PROVIDER: process.env.SMS_PROVIDER, DOCUMENTS_PROVIDER: process.env.DOCUMENTS_PROVIDER };
    process.env.SMS_PROVIDER = 'test-sms';
    process.env.DOCUMENTS_PROVIDER = 'test-docs';
    try {
      initProviders();
      expect(messaging('SMS').name).toBe('test-sms');
      expect(messaging('WHATSAPP').name).toBe('sandbox');
      expect(messaging('EMAIL').name).toBe('sandbox');
      expect(documents().name).toBe('test-docs');
      expect(payments().name).toBe('sandbox');
      await messaging('SMS').send('SMS', '+972500000000', 'hi');
      expect(sent).toEqual(['SMS:+972500000000']);
      expect(await issueDocument(prisma, { kind: 'RECEIPT', amount: 100, customerName: 'x', description: 'x' })).toEqual({ id: 'doc', number: 'TEST-1' });
      expect(issued).toEqual(['RECEIPT']);
    } finally {
      process.env.SMS_PROVIDER = prev.SMS_PROVIDER ?? 'sandbox';
      process.env.DOCUMENTS_PROVIDER = prev.DOCUMENTS_PROVIDER ?? 'sandbox';
      initProviders();
    }
    expect(messaging('SMS').name).toBe('sandbox');
    expect(documents().name).toBe('sandbox');
  });
});
