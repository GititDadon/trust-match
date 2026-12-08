// Thin fetch client: JSON, cookies, CSRF header, uniform error shape { error: { code, message, details } }.
let csrf: string | null = null;
export const setCsrf = (t: string | null | undefined) => { csrf = t ?? null; };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any, public body?: any) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown, opts: { form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (csrf && method !== 'GET') headers['x-csrf-token'] = csrf;
  let payload: BodyInit | undefined;
  if (opts.form) payload = opts.form;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    const e = (data && typeof data === 'object' && 'error' in data ? (data as any).error : null) ?? {};
    throw new ApiError(res.status, e.code ?? String(res.status), e.message ?? 'אירעה שגיאה. נסו שוב.', e.details, data);
  }
  return data as T;
}

export const api = {
  get: <T = any>(url: string) => request<T>('GET', url),
  post: <T = any>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T = any>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  del: <T = any>(url: string) => request<T>('DELETE', url),
  upload: <T = any>(url: string, form: FormData) => request<T>('POST', url, undefined, { form }),
};

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
