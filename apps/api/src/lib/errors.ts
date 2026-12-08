export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new AppError(400, 'BAD_REQUEST', msg, details);
export const unauthorized = (msg = 'נדרשת התחברות') => new AppError(401, 'UNAUTHORIZED', msg);
export const forbidden = (msg = 'אין הרשאה לפעולה זו') => new AppError(403, 'FORBIDDEN', msg);
export const notFound = (msg = 'לא נמצא') => new AppError(404, 'NOT_FOUND', msg);
export const conflict = (msg: string, details?: unknown) => new AppError(409, 'CONFLICT', msg, details);
export const tooMany = (msg = 'יותר מדי ניסיונות. נסו שוב מאוחר יותר') => new AppError(429, 'RATE_LIMITED', msg);
export const blocked = (msg: string) => new AppError(423, 'BLOCKED', msg);
