// Payment provider adapter (open decision #14). Only a SANDBOX adapter ships: no real money moves, test cards only.
// Card data never touches our servers' storage: the hosted page tokenises; we keep token + last4 + expiry.
import { prisma } from '../db.js';
import { config } from '../config.js';
import { hmac, randomToken, safeEqual } from '../lib/crypto.js';

export type ChargeResult =
  | { status: 'SUCCEEDED'; ref: string }
  | { status: 'DECLINED'; ref?: string; reason: string }
  | { status: 'TIMEOUT' }
  | { status: 'UNAVAILABLE'; reason: string };

export interface PaymentProvider {
  name: string;
  isSandbox: boolean;
  tokenize(card: { number: string; expiry: string; cvc: string }): Promise<{ token: string; last4: string; expiry: string } | { error: string }>;
  charge(p: { token: string; amount: number; idempotencyKey: string; description: string }): Promise<ChargeResult>;
  getCharge(idempotencyKey: string): Promise<{ status: 'SUCCEEDED' | 'DECLINED' | 'NOT_FOUND'; ref?: string; reason?: string }>;
  refund(p: { ref: string; amount: number; idempotencyKey: string }): Promise<{ ok: boolean; ref?: string; error?: string }>;
  signWebhook(body: string): string;
  verifyWebhook(body: string, signature: string | undefined): boolean;
}

export const TEST_CARDS: Record<string, { behaviour: string; label: string }> = {
  '4242424242424242': { behaviour: 'OK', label: 'הצלחה' },
  '4000000000000002': { behaviour: 'DECLINE', label: 'סירוב' },
  '4000000000009995': { behaviour: 'INSUFFICIENT', label: 'אין כיסוי' },
  '4000000000000119': { behaviour: 'TIMEOUT', label: 'Timeout (החיוב בוצע אצל הספק)' },
  '4000000000000341': { behaviour: 'FAIL_LATER', label: 'עובר בהצטרפות, נכשל בחיובים הבאים' },
};

let unavailable = false;
export const setSandboxUnavailable = (v: boolean) => (unavailable = v);

export class SandboxPayments implements PaymentProvider {
  name = 'sandbox';
  isSandbox = true;

  async tokenize(card: { number: string; expiry: string; cvc: string }) {
    const num = card.number.replace(/\D/g, '');
    const t = TEST_CARDS[num];
    if (!t) return { error: 'בסביבת Sandbox ניתן להשתמש רק בכרטיסי בדיקה' };
    if (!/^\d{2}\/\d{2}$/.test(card.expiry) || !/^\d{3,4}$/.test(card.cvc)) return { error: 'תוקף או CVC לא תקינים' };
    const token = `sbx_tok_${randomToken(12)}`;
    await prisma.sandboxToken.create({ data: { token, cardLast4: num.slice(-4), expiry: card.expiry, behaviour: t.behaviour } });
    return { token, last4: num.slice(-4), expiry: card.expiry };
  }

  async charge(p: { token: string; amount: number; idempotencyKey: string; description: string }): Promise<ChargeResult> {
    if (unavailable) return { status: 'UNAVAILABLE', reason: 'SANDBOX: provider unavailable' };
    const existing = await prisma.sandboxLedger.findUnique({ where: { idempotencyKey: p.idempotencyKey } });
    if (existing) {
      return existing.status === 'SUCCEEDED' || existing.status === 'REFUNDED'
        ? { status: 'SUCCEEDED', ref: existing.ref }
        : { status: 'DECLINED', ref: existing.ref, reason: existing.reason ?? 'declined' };
    }
    const tok = await prisma.sandboxToken.findUnique({ where: { token: p.token } });
    if (!tok) return { status: 'DECLINED', reason: 'token לא מוכר' };
    const isJoin = p.idempotencyKey.startsWith('join:');
    let status = 'SUCCEEDED';
    let reason: string | undefined;
    if (tok.behaviour === 'DECLINE') [status, reason] = ['DECLINED', 'הכרטיס סורב'];
    if (tok.behaviour === 'INSUFFICIENT') [status, reason] = ['DECLINED', 'אין כיסוי מספיק'];
    if (tok.behaviour === 'FAIL_LATER' && !isJoin) [status, reason] = ['DECLINED', 'הכרטיס סורב'];
    const ref = `sbx_ch_${randomToken(10)}`;
    // Atomic idempotency, like a real provider: the ledger row is inserted only if the key is new; a concurrent request
    // with the same key gets the stored result instead of a unique-constraint error. Other errors still propagate.
    const inserted = await prisma.sandboxLedger.createMany({ data: [{ idempotencyKey: p.idempotencyKey, ref, token: p.token, amount: p.amount, status, reason }], skipDuplicates: true });
    if (inserted.count === 0) {
      const l = await prisma.sandboxLedger.findUniqueOrThrow({ where: { idempotencyKey: p.idempotencyKey } });
      return l.status === 'SUCCEEDED' || l.status === 'REFUNDED' ? { status: 'SUCCEEDED', ref: l.ref } : { status: 'DECLINED', ref: l.ref, reason: l.reason ?? 'declined' };
    }
    if (tok.behaviour === 'TIMEOUT') return { status: 'TIMEOUT' }; // processed at provider, response lost
    return status === 'SUCCEEDED' ? { status: 'SUCCEEDED', ref } : { status: 'DECLINED', ref, reason: reason! };
  }

  async getCharge(idempotencyKey: string) {
    if (unavailable) throw new Error('SANDBOX: provider unavailable');
    const l = await prisma.sandboxLedger.findUnique({ where: { idempotencyKey } });
    if (!l) return { status: 'NOT_FOUND' as const };
    return { status: (l.status === 'DECLINED' ? 'DECLINED' : 'SUCCEEDED') as 'SUCCEEDED' | 'DECLINED', ref: l.ref, reason: l.reason ?? undefined };
  }

  async refund(p: { ref: string; amount: number; idempotencyKey: string }) {
    if (unavailable) return { ok: false, error: 'SANDBOX: provider unavailable' };
    const l = await prisma.sandboxLedger.findUnique({ where: { ref: p.ref } });
    if (!l || l.status !== 'SUCCEEDED') return { ok: false, error: 'חיוב לא נמצא או אינו ניתן להחזר' };
    return { ok: true, ref: `sbx_re_${randomToken(8)}` };
  }

  signWebhook(body: string) {
    return hmac(body, config.paymentWebhookSecret);
  }
  verifyWebhook(body: string, signature: string | undefined) {
    return !!signature && safeEqual(this.signWebhook(body), signature);
  }
}

let provider: PaymentProvider = new SandboxPayments();
export const payments = () => provider;
export const setPaymentProvider = (p: PaymentProvider) => (provider = p);
