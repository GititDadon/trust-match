// Dynamic QR routing: fixed URL /q/{code} on the company domain, dynamic destination (spec p.15–16).
// Decision table is implemented exactly; inactive behaviour per status is a setting. Cache with immediate invalidation
// (in-process + Postgres NOTIFY for multi-instance), async scan logging, fallback page when DB is unavailable.
import pg from 'pg';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { getSetting } from '../lib/settings.js';
import { waDigits } from '../lib/phone.js';
import { logger } from '../lib/logger.js';

export type RouteDecision =
  | { kind: 'redirect'; url: string; scanType: 'REDIRECT_WHATSAPP' | 'REDIRECT_CARD' | 'OVERRIDE'; ctx: Ctx }
  | { kind: 'neutral'; variant: 'INACTIVE' | 'UNASSIGNED' | 'DISABLED' | 'NOT_FOUND'; scanType: string; ctx: Ctx };

interface Ctx {
  plaqueId: string | null;
  plaqueCode: string;
  assignmentId: string | null;
  hostId: string | null;
  advertiserId: string | null;
}

const cache = new Map<string, { d: RouteDecision; at: number }>();
const TTL = 60_000;

export function invalidateRoute(code?: string) {
  generation++;
  if (!code || code === '*') { cache.clear(); inflight.clear(); }
  else { cache.delete(code); inflight.delete(code); }
}

/** Call inside a transaction whenever anything affecting a destination changes; fires on commit. */
export async function notifyRouteChange(db: { $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<unknown> }, code = '*') {
  invalidateRoute(code);
  await db.$executeRawUnsafe(`SELECT pg_notify('route_changed', $1)`, code);
}

export async function startRouteListener() {
  try {
    const client = new pg.Client({ connectionString: config.databaseUrl });
    await client.connect();
    await client.query('LISTEN route_changed');
    client.on('notification', (m) => invalidateRoute(m.payload));
    client.on('error', (e) => logger.error(e, 'route listener error'));
    return client;
  } catch (e) {
    logger.error(e, 'route listener failed to start');
    return null;
  }
}

export async function resolvePlaque(code: string): Promise<RouteDecision> {
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < TTL) return hit.d;
  // Single flight per code: a burst of scans of the same plaque after expiry costs one query, not hundreds.
  let p = inflight.get(code);
  if (!p) {
    const gen = generation;
    p = computeDecision(code)
      .then((d) => { if (gen === generation) cache.set(code, { d, at: Date.now() }); return d; })
      .finally(() => inflight.delete(code));
    inflight.set(code, p);
  }
  return p;
}
const inflight = new Map<string, Promise<RouteDecision>>();
// Bumped on every invalidation so that a lookup that started before a change never re-caches stale data.
let generation = 0;

async function computeDecision(code: string): Promise<RouteDecision> {
  const ctx: Ctx = { plaqueId: null, plaqueCode: code, assignmentId: null, hostId: null, advertiserId: null };
  const route = await prisma.qrRoute.findUnique({
    where: { code },
    include: {
      plaque: {
        include: {
          assignments: {
            where: { endedAt: null },
            include: {
              host: true,
              advertiser: { include: { card: true } },
              subscription: { include: { plan: true } },
            },
          },
        },
      },
    },
  });
  if (!route || route.plaque.kind !== 'AD') return { kind: 'neutral', variant: 'NOT_FOUND', scanType: 'NOT_FOUND', ctx };
  ctx.plaqueId = route.plaqueId;
  if (route.status === 'PERM_DISABLED' || ['LOST', 'RETIRED'].includes(route.plaque.physicalStatus)) {
    return { kind: 'neutral', variant: 'DISABLED', scanType: 'DISABLED', ctx };
  }
  const a = route.plaque.assignments[0];
  if (!a || route.status === 'UNASSIGNED') return { kind: 'neutral', variant: 'UNASSIGNED', scanType: 'UNASSIGNED', ctx };
  ctx.assignmentId = a.id;
  ctx.hostId = a.hostId;
  ctx.advertiserId = a.advertiserId;
  const sub = a.subscription;

  if (route.status !== 'ACTIVE' || !sub || sub.status !== 'ACTIVE') {
    const behaviour = (await getSetting('routing.inactiveBehavior')) as Record<string, string>;
    const key = sub?.status === 'FROZEN' ? 'FROZEN' : sub?.status === 'CANCELLED' ? 'CANCELLED' : sub?.status === 'PAST_DUE' ? 'PAST_DUE' : 'PENDING';
    // Only debt may be configured to keep the destination (open decision #9); never bypass non-active route status.
    if (!(key === 'PAST_DUE' && behaviour.PAST_DUE === 'ACTIVE_DESTINATION' && route.status === 'ACTIVE')) {
      return { kind: 'neutral', variant: route.status === 'TEMP_DISABLED' || sub ? 'INACTIVE' : 'UNASSIGNED', scanType: 'INACTIVE', ctx };
    }
  }

  if (route.overrideUrl && route.overrideApprovedById) {
    return { kind: 'redirect', url: route.overrideUrl, scanType: 'OVERRIDE', ctx };
  }
  if (!sub) return { kind: 'neutral', variant: 'UNASSIGNED', scanType: 'UNASSIGNED', ctx };
  const features = (sub.plan.features ?? {}) as Record<string, boolean>;
  const card = a.advertiser.card;
  if (features.card && card && card.status === 'ACTIVE') {
    return { kind: 'redirect', url: `${config.publicBaseUrl}/c/${card.slug}?src=plaque`, scanType: 'REDIRECT_CARD', ctx };
  }
  const prefill = (await getSetting('routing.whatsappPrefill')) as { enabled: boolean; template: string };
  const text = prefill.enabled ? `?text=${encodeURIComponent(prefill.template.replace('{{host}}', a.host.businessName))}` : '';
  return { kind: 'redirect', url: `https://wa.me/${waDigits(a.advertiser.whatsapp)}${text}`, scanType: 'REDIRECT_WHATSAPP', ctx };
}
