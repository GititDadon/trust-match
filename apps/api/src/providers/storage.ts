// File storage adapter (open decision #20). Local disk with signed, expiring URLs for private files.
import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { randomToken, signPayload, verifyPayload } from '../lib/crypto.js';

const root = () => path.resolve(config.storageDir);

export async function saveFile(buf: Buffer, opts: { kind: string; mime: string; ext: string; isPublic?: boolean; ownerType?: string; ownerId?: string; hostId?: string; createdById?: string }) {
  const rel = path.join(opts.kind.toLowerCase(), `${Date.now()}_${randomToken(8)}.${opts.ext}`);
  await fs.mkdir(path.join(root(), path.dirname(rel)), { recursive: true });
  await fs.writeFile(path.join(root(), rel), buf);
  return prisma.storedFile.create({
    data: { kind: opts.kind, mime: opts.mime, size: buf.length, path: rel, isPublic: !!opts.isPublic, ownerType: opts.ownerType, ownerId: opts.ownerId, hostId: opts.hostId, createdById: opts.createdById },
  });
}

export async function readFile(id: string) {
  const f = await prisma.storedFile.findUnique({ where: { id } });
  if (!f) return null;
  const full = path.join(root(), f.path);
  if (!full.startsWith(root())) return null;
  return { file: f, data: await fs.readFile(full) };
}

export const publicFileUrl = (id: string) => `/files/${id}`;
export const signedFileUrl = (id: string, ttl = 600) => `/files/s/${signPayload({ f: id }, ttl)}`;
export const verifyFileToken = (t: string) => verifyPayload<{ f: string }>(t)?.f ?? null;
