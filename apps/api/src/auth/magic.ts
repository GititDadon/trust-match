// Signed, single-use magic links to the personal area (sent by WhatsApp after registration / in monthly reports).
import { prisma } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/crypto.js';

export async function ensureUser(opts: { advertiserId?: string; hostId?: string }) {
  if (opts.advertiserId) {
    const a = await prisma.advertiser.findUniqueOrThrow({ where: { id: opts.advertiserId }, include: { user: true } });
    if (a.user) return a.user;
    return prisma.user.create({ data: { kind: 'ADVERTISER', name: a.fullName, phone: a.phone, advertiserId: a.id } });
  }
  const h = await prisma.host.findUniqueOrThrow({ where: { id: opts.hostId! }, include: { user: true } });
  if (h.user) return h.user;
  return prisma.user.create({ data: { kind: 'HOST', name: h.ownerName, phone: h.phone, hostId: h.id } });
}

export async function magicLinkFor(opts: { advertiserId?: string; hostId?: string }, ttlHours = 72) {
  const user = await ensureUser(opts);
  const token = randomToken(24);
  await prisma.magicLink.create({ data: { tokenHash: sha256(token), userId: user.id, expiresAt: new Date(Date.now() + ttlHours * 3600_000) } });
  return `${config.publicBaseUrl}/m/${token}`;
}

export async function consumeMagicLink(token: string) {
  const ml = await prisma.magicLink.findUnique({ where: { tokenHash: sha256(token) } });
  if (!ml || ml.usedAt || ml.expiresAt < new Date()) return null;
  const upd = await prisma.magicLink.updateMany({ where: { tokenHash: ml.tokenHash, usedAt: null }, data: { usedAt: new Date() } });
  if (!upd.count) return null;
  return prisma.user.findUnique({ where: { id: ml.userId } });
}
