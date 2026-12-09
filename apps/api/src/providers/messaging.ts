// Messaging adapters (WhatsApp Business API / SMS / Email). Only a SANDBOX adapter ships: it records the message,
// never contacts a real network, and is clearly flagged as such (open decisions #16, SMS provider).
import { randomToken } from '../lib/crypto.js';

export interface SendResult {
  ok: boolean;
  providerRef?: string;
  error?: string;
  retryable?: boolean;
}

export interface MessagingProvider {
  name: string;
  isSandbox: boolean;
  send(channel: 'WHATSAPP' | 'SMS' | 'EMAIL', to: string, body: string, templateKey?: string | null): Promise<SendResult>;
}

/** Sandbox rules for testing failure paths:
 *  - WhatsApp to a number ending in 999 fails (→ SMS fallback)
 *  - any channel to a number ending in 998 fails on every channel (→ service task)
 */
export class SandboxMessaging implements MessagingProvider {
  name = 'sandbox';
  isSandbox = true;
  async send(channel: 'WHATSAPP' | 'SMS' | 'EMAIL', to: string): Promise<SendResult> {
    if (to.endsWith('998')) return { ok: false, error: 'SANDBOX: recipient unreachable', retryable: true };
    if (channel === 'WHATSAPP' && to.endsWith('999')) return { ok: false, error: 'SANDBOX: WhatsApp not available for number', retryable: false };
    return { ok: true, providerRef: `sbx_msg_${randomToken(8)}` };
  }
}

export type Channel = 'WHATSAPP' | 'SMS' | 'EMAIL';
/** Each channel has its own provider, so WhatsApp, SMS and e-mail vendors can be chosen and replaced independently. */
const providers: Record<Channel, MessagingProvider> = { WHATSAPP: new SandboxMessaging(), SMS: new SandboxMessaging(), EMAIL: new SandboxMessaging() };
export const messaging = (channel: Channel = 'WHATSAPP') => providers[channel];
/** Sets the provider of one channel, or of all channels when none is given. */
export const setMessagingProvider = (p: MessagingProvider, channel?: Channel) => {
  for (const c of channel ? [channel] : (Object.keys(providers) as Channel[])) providers[c] = p;
};
