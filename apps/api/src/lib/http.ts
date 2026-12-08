import type { NextFunction, Request, Response, RequestHandler } from 'express';
import { z, ZodTypeAny } from 'zod';
import { badRequest } from './errors.js';

export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw badRequest('נתונים לא תקינים', r.error.flatten());
  }
  return r.data;
}

export function clientIp(req: Request): string {
  return (req.ip ?? req.socket.remoteAddress ?? 'unknown').replace('::ffff:', '');
}

export function page(q: Record<string, unknown>) {
  const take = Math.min(Math.max(Number(q.pageSize ?? 25) || 25, 1), 500);
  const pageNo = Math.max(Number(q.page ?? 1) || 1, 1);
  return { take, skip: (pageNo - 1) * take, page: pageNo, pageSize: take };
}
