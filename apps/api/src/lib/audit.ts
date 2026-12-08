import type { Request } from 'express';
import { prisma, type Db } from '../db.js';
import { clientIp } from './http.js';

export interface Actor {
  type: 'STAFF' | 'ADVERTISER' | 'HOST' | 'SYSTEM' | 'PUBLIC';
  id?: string | null;
  label?: string | null;
  ip?: string | null;
}

export const SYSTEM: Actor = { type: 'SYSTEM', label: 'system' };

export function actorFromReq(req: Request): Actor {
  const u = req.user;
  if (!u) return { type: 'PUBLIC', ip: clientIp(req) };
  return { type: u.kind as Actor['type'], id: u.id, label: `${u.name}${u.roleKey ? ` (${u.roleKey})` : ''}`, ip: clientIp(req) };
}

const SENSITIVE = /(Enc|password|token|secret|codeHash)$/i;
function scrub(v: unknown): unknown {
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(scrub);
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    out[k] = SENSITIVE.test(k) ? (val ? '[redacted]' : val) : typeof val === 'bigint' ? val.toString() : scrub(val);
  }
  return out;
}

export async function audit(
  db: Db,
  actor: Actor,
  entityType: string,
  entityId: string,
  action: string,
  opts: { before?: unknown; after?: unknown; reason?: string | null; approvedById?: string | null } = {},
) {
  await (db ?? prisma).auditLog.create({
    data: {
      actorType: actor.type,
      actorId: actor.id ?? null,
      actorLabel: actor.label ?? null,
      entityType,
      entityId,
      action,
      before: opts.before === undefined ? undefined : (scrub(JSON.parse(JSON.stringify(opts.before, bigintReplacer))) as never),
      after: opts.after === undefined ? undefined : (scrub(JSON.parse(JSON.stringify(opts.after, bigintReplacer))) as never),
      reason: opts.reason ?? null,
      approvedById: opts.approvedById ?? null,
      ip: actor.ip ?? null,
    },
  });
}

function bigintReplacer(_k: string, v: unknown) {
  return typeof v === 'bigint' ? v.toString() : v;
}
