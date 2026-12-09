// Provider registry: one place that decides which adapter serves each external capability (payments, accounting
// documents, WhatsApp, SMS, e-mail, AI). Only sandbox/local adapters ship. A real vendor adapter is added by calling
// registerAdapter() from its own module once the business decision is made (OPEN_DECISIONS #14–#17); no vendor is
// chosen here. Safety rules enforced at startup:
//   1. An unknown adapter name is a configuration error (never a silent fallback that looks live).
//   2. A live adapter is refused unless LIVE_PROVIDERS_APPROVED=true (explicit client approval: real money/messages).
//   3. A live adapter is refused if any of its required secrets is missing.
//   4. In production a sandbox adapter is allowed but reported loudly (healthz + status screen + banner).
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { SandboxPayments, setPaymentProvider, type PaymentProvider } from './payments.js';
import { SandboxMessaging, setMessagingProvider, type MessagingProvider } from './messaging.js';
import { SandboxDocuments, setDocumentsProvider, type DocumentsProvider } from './documents.js';
import { LocalAiProvider, setAiProvider, type AiProvider } from '../ai/provider.js';

export type ProviderKind = 'payments' | 'documents' | 'whatsapp' | 'sms' | 'email' | 'ai';

export interface AdapterDef<T = unknown> {
  name: string;
  live: boolean;
  /** Environment variables (secrets/config) the adapter needs. Only names are ever reported, never values. */
  requiredEnv: string[];
  description: string;
  create?: () => T;
}

export const KIND_LABELS: Record<ProviderKind, { label: string; decision: string; env: string }> = {
  payments: { label: 'סליקה וחיובים', decision: '#14', env: 'PAYMENT_PROVIDER' },
  documents: { label: 'חשבוניות וקבלות', decision: '#15', env: 'DOCUMENTS_PROVIDER' },
  whatsapp: { label: 'WhatsApp Business', decision: '#16', env: 'WHATSAPP_PROVIDER' },
  sms: { label: 'SMS (גיבוי לוואטסאפ ו-OTP)', decision: '#16', env: 'SMS_PROVIDER' },
  email: { label: 'דוא״ל', decision: '#16', env: 'EMAIL_PROVIDER' },
  ai: { label: 'בינה מלאכותית (סיווג, סמלים, ניסוח)', decision: '#17', env: 'AI_PROVIDER' },
};

const adapters: Record<ProviderKind, Map<string, AdapterDef>> = {
  payments: new Map(), documents: new Map(), whatsapp: new Map(), sms: new Map(), email: new Map(), ai: new Map(),
};

export function registerAdapter(kind: ProviderKind, def: AdapterDef) {
  if (!def.live && def.requiredEnv.length) throw new Error('Sandbox adapters must not require secrets');
  adapters[kind].set(def.name, def);
}

// Built-in sandbox/local adapters.
registerAdapter('payments', { name: 'sandbox', live: false, requiredEnv: [], description: 'עמוד תשלום מדומה עם כרטיסי בדיקה. אין חיוב אמיתי', create: () => new SandboxPayments() });
registerAdapter('documents', { name: 'sandbox', live: false, requiredEnv: [], description: 'מסמכי בדיקה SBX-… שאינם מסמכי מס', create: () => new SandboxDocuments() });
registerAdapter('whatsapp', { name: 'sandbox', live: false, requiredEnv: [], description: 'הודעות נשמרות בתיבת הבדיקה ואינן נשלחות', create: () => new SandboxMessaging() });
registerAdapter('sms', { name: 'sandbox', live: false, requiredEnv: [], description: 'הודעות נשמרות בתיבת הבדיקה ואינן נשלחות', create: () => new SandboxMessaging() });
registerAdapter('email', { name: 'sandbox', live: false, requiredEnv: [], description: 'הודעות נשמרות בתיבת הבדיקה ואינן נשלחות', create: () => new SandboxMessaging() });
registerAdapter('ai', { name: 'local', live: false, requiredEnv: [], description: 'מנוע כללים מקומי ללא עלות וללא שליחת מידע החוצה', create: () => new LocalAiProvider() });

function selectedName(kind: ProviderKind, env: NodeJS.ProcessEnv = process.env): string {
  const legacy: Partial<Record<ProviderKind, string>> = { payments: config.paymentProvider, documents: config.documentsProvider, ai: config.aiProvider, whatsapp: config.messagingProvider, sms: config.messagingProvider, email: config.messagingProvider };
  return (env[KIND_LABELS[kind].env] ?? process.env[KIND_LABELS[kind].env] ?? legacy[kind] ?? (kind === 'ai' ? 'local' : 'sandbox')).trim();
}

export interface ProviderStatus {
  kind: ProviderKind;
  label: string;
  decision: string;
  envVar: string;
  adapter: string;
  mode: 'SANDBOX' | 'LIVE';
  ready: boolean;
  problems: string[];
  missingEnv: string[];
  description: string;
  available: { name: string; live: boolean }[];
}

/** Status of every capability, without secret values. Used by healthz, the status screen and startup validation. */
export function providerStatus(env: NodeJS.ProcessEnv = process.env): ProviderStatus[] {
  const approved = env.LIVE_PROVIDERS_APPROVED === 'true';
  return (Object.keys(adapters) as ProviderKind[]).map((kind) => {
    const name = selectedName(kind, env);
    const def = adapters[kind].get(name);
    const problems: string[] = [];
    const missingEnv = def ? def.requiredEnv.filter((k) => !env[k]) : [];
    if (!def) problems.push(`ספק לא מוכר: "${name}". הספקים הזמינים: ${[...adapters[kind].keys()].join(', ')}`);
    if (def?.live && !approved) problems.push('ספק אמיתי דורש אישור מפורש של הלקוח (LIVE_PROVIDERS_APPROVED=true)');
    if (missingEnv.length) problems.push(`חסרים משתני סביבה: ${missingEnv.join(', ')}`);
    return {
      kind, label: KIND_LABELS[kind].label, decision: KIND_LABELS[kind].decision, envVar: KIND_LABELS[kind].env,
      adapter: name, mode: def?.live ? 'LIVE' : 'SANDBOX', ready: !!def && problems.length === 0, problems, missingEnv,
      description: def?.description ?? '', available: [...adapters[kind].values()].map((a) => ({ name: a.name, live: a.live })),
    };
  });
}

/** Validates configuration and installs the selected adapters. Throws on any unsafe or broken configuration. */
export function initProviders() {
  const status = providerStatus();
  const bad = status.filter((s) => !s.ready);
  if (bad.length) throw new Error(`Provider configuration refused:\n${bad.map((s) => `  ${s.kind}: ${s.problems.join('; ')}`).join('\n')}`);
  const make = <T>(kind: ProviderKind) => adapters[kind].get(selectedName(kind))?.create?.() as T | undefined;
  // Every capability is installed from its own selection, so each vendor can be replaced on its own.
  const p = make<PaymentProvider>('payments'); if (p) setPaymentProvider(p);
  const d = make<DocumentsProvider>('documents'); if (d) setDocumentsProvider(d);
  const w = make<MessagingProvider>('whatsapp'); if (w) setMessagingProvider(w, 'WHATSAPP');
  const sm = make<MessagingProvider>('sms'); if (sm) setMessagingProvider(sm, 'SMS');
  const em = make<MessagingProvider>('email'); if (em) setMessagingProvider(em, 'EMAIL');
  const a = make<AiProvider>('ai'); if (a) setAiProvider(a);
  const sandbox = status.filter((s) => s.mode === 'SANDBOX').map((s) => s.kind);
  if (config.isProd && sandbox.length) logger.warn({ sandbox }, 'Production is running with sandbox providers: no real charges, documents or messages');
  return status;
}

export const allSandbox = () => providerStatus().every((s) => s.mode === 'SANDBOX');
