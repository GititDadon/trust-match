// Dynamic QR routing: fixed URL /q/{code} on the company domain, dynamic destination (spec p.15–16).
// Decision table is implemented exactly; inactive behaviour per status is a setting. Cache with immediate invalidation
// (in-process + Postgres NOTIFY for multi-instance), async scan logging, fallback page when DB is unavailable.
import pg from 'pg';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { getSetting } from '../lib/settings.js';
import { waDigits } from '../lib/phone.js';
import { logger } from '../lib/logger.js';
import { subscriptionShowsCard } from './cards.js';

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

// Bounded LRU cache (Map keeps insertion order; a hit is re-inserted at the end, the oldest entry is evicted).
const cache = new Map<string, { d: RouteDecision; at: number }>();
const TTL = 60_000;
/** While cross-instance invalidation is down, cached decisions live only this long, so other instances' changes still show within seconds. */
const DEGRADED_TTL = 5_000;
let CACHE_MAX = Math.max(100, Number(process.env.QR_CACHE_MAX ?? 50_000));
/** For tests and tuning: change the cache size limit at runtime. */
export function setRouteCacheMax(n: number) { CACHE_MAX = Math.max(1, n); while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string); }
let listenerUp = false;
export const routeCacheStats = () => ({ size: cache.size, max: CACHE_MAX, listenerUp, generation });

function cachePut(code: string, d: RouteDecision) {
  cache.delete(code);
  cache.set(code, { d, at: Date.now() });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

export function invalidateRoute(code?: string) {
  generation++;
  if (!code || code === '*') { cache.clear(); inflight.clear(); }
  else { cache.delete(code); inflight.delete(code); }
}

/**
 * Call inside a transaction whenever anything affecting a destination changes (card, subscription, plaque, route,
 * assignment, plan, settings). Clears this instance now, and – because pg_notify is delivered only on COMMIT – every
 * instance (this one included, via its listener) again after the change is visible, so a scan that raced the
 * transaction cannot leave a stale decision cached. Without a listener a short delayed re-clear covers the commit.
 */
export async function notifyRouteChange(db: { $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<unknown> }, code = '*') {
  invalidateRoute(code);
  await db.$executeRawUnsafe(`SELECT pg_notify('route_changed', $1)`, code);
  if (!listenerUp) for (const ms of [250, 1500]) setTimeout(() => invalidateRoute(code), ms).unref?.();
}

let listenerClient: pg.Client | null = null;
/** Backend PID of this process's LISTEN connection (tests terminate exactly this connection, nothing else). */
export const routeListenerPid = (): number | null => (listenerClient as unknown as { processID?: number } | null)?.processID ?? null;
let stopped = false;
/** LISTEN for changes from all instances; reconnects with backoff and clears the whole cache after any gap (missed notifications). */
export async function startRouteListener(): Promise<pg.Client | null> {
  stopped = false;
  let delay = 1000;
  const connect = async (): Promise<void> => {
    if (stopped) return;
    const client = new pg.Client({ connectionString: config.databaseUrl });
    let gone = false;
    const retry = () => {
      if (gone) return; // 'error' and 'end' both fire for one disconnect
      gone = true;
      if (listenerClient === client) listenerClient = null;
      if (listenerUp) logger.warn('route listener disconnected; QR cache in degraded mode until it reconnects');
      listenerUp = false;
      client.removeAllListeners();
      client.on('error', () => undefined); // a dead socket may still emit; never crash the process
      client.end().catch(() => undefined);
      if (stopped) return;
      setTimeout(() => void connect(), delay).unref?.();
      delay = Math.min(delay * 2, 30_000);
    };
    client.on('error', (e) => { logger.error(e, 'route listener error'); retry(); });
    client.on('end', () => retry());
    try {
      await client.connect();
      await client.query('LISTEN route_changed');
      client.on('notification', (m) => invalidateRoute(m.payload));
      listenerClient = client;
      listenerUp = true;
      delay = 1000;
      invalidateRoute('*'); // anything may have changed while we were not listening
    } catch (e) {
      logger.error(e, 'route listener failed to connect; retrying');
      retry();
    }
  };
  await connect();
  return listenerClient;
}
export async function stopRouteListener() {
  stopped = true;
  listenerUp = false;
  const c = listenerClient;
  listenerClient = null;
  if (c) { c.removeAllListeners(); await c.end().catch(() => undefined); }
}

export async function resolvePlaque(code: string): Promise<RouteDecision> {
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < (listenerUp ? TTL : DEGRADED_TTL)) { cache.delete(code); cache.set(code, hit); return hit.d; }
  // Single flight per code: a burst of scans of the same plaque after expiry costs one query, not hundreds.
  let p = inflight.get(code);
  if (!p) {
    const gen = generation;
    p = computeDecision(code)
      .then((d) => { if (gen === generation) cachePut(code, d); return d; })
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
  // Same rule as the card page itself (cards.ts), so a QR never leads to a card the page would hide.
  if (features.card && card && card.status === 'ACTIVE' && (await subscriptionShowsCard(sub))) {
    return { kind: 'redirect', url: `${config.publicBaseUrl}/c/${card.slug}?src=plaque`, scanType: 'REDIRECT_CARD', ctx };
  }
  const prefill = (await getSetting('routing.whatsappPrefill')) as { enabled: boolean; template: string };
  const text = prefill.enabled ? `?text=${encodeURIComponent(prefill.template.replace('{{host}}', a.host.businessName))}` : '';
  return { kind: 'redirect', url: `https://wa.me/${waDigits(a.advertiser.whatsapp)}${text}`, scanType: 'REDIRECT_WHATSAPP', ctx };
}
