// Design system primitives — "Tech Luxury" (DESIGN_SYSTEM.md): cool canvas, soft-bordered white surfaces, violet primary. RTL-first.
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';
import { Children, Component, Fragment, createContext, useMemo, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ErrorInfo, type Ref, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import type { Tone } from '../lib/format';
import { ApiError } from '../lib/api';

export const cx = clsx;

type BtnVariant = 'primary' | 'teal' | 'secondary' | 'ghost' | 'danger' | 'outline';
const btn: Record<BtnVariant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-[0_1px_2px_rgb(23_32_57/.12),inset_0_1px_0_rgb(255_255_255/.14)] hover:shadow-[0_4px_14px_-4px_rgb(87_73_231/.55)]',
  teal: 'bg-ink-800 text-white hover:bg-ink-700 shadow-[0_1px_2px_rgb(0_0_0/.12),inset_0_1px_0_rgb(255_255_255/.08)]',
  secondary: 'bg-white text-ink-800 border border-paper-200 hover:border-ink-300 hover:bg-paper-50 shadow-[0_1px_2px_rgb(23_32_57/.04)]',
  outline: 'bg-transparent text-ink-800 border border-ink-200 hover:bg-ink-50',
  ghost: 'bg-transparent text-ink-600 hover:bg-ink-100/70 hover:text-ink-800',
  danger: 'bg-danger-600 text-white hover:bg-danger-700 shadow-[0_1px_2px_rgb(0_0_0/.12)]',
};
export function Button({ variant = 'primary', size = 'md', loading, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx(
        'press inline-flex items-center justify-center gap-2 rounded-lg font-medium disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap select-none',
        size === 'sm' && 'h-8 px-3 text-[13px]', size === 'md' && 'h-10 px-4 text-[14px]', size === 'lg' && 'h-12 px-6 text-[15px]',
        btn[variant], className,
      )}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}
export function LinkButton({ to, variant = 'primary', className, children }: { to: string; variant?: BtnVariant; className?: string; children: ReactNode }) {
  return <Link to={to} className={cx('press inline-flex items-center justify-center gap-2 rounded-lg font-medium h-10 px-4 text-[14px]', btn[variant], className)}>{children}</Link>;
}

export function Spinner({ className }: { className?: string }) {
  return <svg className={cx('animate-spin', className ?? 'size-5')} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" /><path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>;
}

export function Card({ className, children, pad = true }: { className?: string; children: ReactNode; pad?: boolean }) {
  const custom = /(^|\s)bg-/.test(className ?? '');
  return <div className={cx('rounded-xl shadow-card', !custom && 'bg-white border border-paper-200', pad && 'p-5 sm:p-6', className)}>{children}</div>;
}
export function Section({ title, actions, children, className, subtitle }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div><h3 className="font-semibold text-[16px] text-ink-900 tracking-[-0.01em]">{title}</h3>{subtitle && <p className="text-[13.5px] text-ink-500 mt-1 leading-5">{subtitle}</p>}</div>
        {actions && <div className="flex gap-2 flex-wrap">{actions}</div>}
      </div>
      {children}
    </Card>
  );
}

const tones: Record<Tone, string> = {
  green: 'bg-success-50 text-success-700 ring-success-600/20', amber: 'bg-warning-50 text-warning-700 ring-warning-600/25', red: 'bg-danger-50 text-danger-700 ring-danger-600/20',
  blue: 'bg-blue-50 text-blue-800 ring-blue-700/15', gray: 'bg-ink-50 text-ink-600 ring-ink-700/10', navy: 'bg-ink-800 text-white ring-ink-800', teal: 'bg-brand-100 text-brand-700 ring-brand-600/20',
};
const dots: Record<Tone, string> = { green: 'bg-success-600', amber: 'bg-warning-600', red: 'bg-danger-600', blue: 'bg-blue-500', gray: 'bg-ink-300', navy: 'bg-ink-400', teal: 'bg-brand-600' };
export function Badge({ tone = 'gray', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return <span className={cx('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[12px] font-medium ring-1 ring-inset whitespace-nowrap', tones[tone], className)}>{dot && <span aria-hidden="true" className={cx('size-1.5 rounded-full', dots[tone])} />}{children}</span>;
}
/** Status pill: colour + dot + label (never colour alone). */
export function StatusBadge({ map, value }: { map: Record<string, { label: string; tone: Tone }>; value: string | null | undefined }) {
  if (!value) return <Badge>—</Badge>;
  const m = map[value];
  return <Badge dot tone={m?.tone ?? 'gray'}>{m?.label ?? value}</Badge>;
}
/** Hover/focus tooltip for icon buttons and terse values. The trigger must be focusable or contain a focusable element. */
export function Tip({ text, children, className }: { text: string; children: ReactNode; className?: string }) {
  const id = useMemo(() => 'tip-' + Math.random().toString(36).slice(2, 9), []);
  return (
    <span className={cx('tip inline-flex', className)} aria-describedby={id}>
      {children}
      <span role="tooltip" id={id} className="rounded-md bg-ink-900 text-white text-[12px] px-2 py-1 shadow-pop">{text}</span>
    </span>
  );
}

export function Field({ label, hint, error, children, required, className }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; required?: boolean; className?: string }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="block text-[13px] font-medium text-ink-700 mb-1.5">{label}{required && <span className="text-red-500 ms-0.5">*</span>}</span>}
      {children}
      {error ? <span className="block text-sm text-red-600 mt-1">{error}</span> : hint ? <span className="block text-[12.5px] text-ink-500 mt-1">{hint}</span> : null}
    </label>
  );
}
const inputCls = 'rounded-lg border border-paper-200 bg-white px-3 h-10 text-[14px] text-ink-800 placeholder:text-ink-400 shadow-[0_1px_1px_rgb(0_0_0/.02)] hover:border-ink-300 focus:border-brand-600 focus:ring-4 focus:ring-brand-600/15 outline-none transition disabled:bg-paper-100 disabled:text-ink-400';
// Full width unless the caller sets an explicit width (w-40 etc.) — avoids w-full overriding it in the cascade.
const widthCls = (c?: string) => (/(^|\s)w-/.test(c ?? '') ? '' : 'w-full');
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) => <input {...p} className={cx(inputCls, widthCls(className), className)} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(inputCls, widthCls(className), 'h-auto py-2.5 min-h-24', className)} />;
/** Filter selects without a visible label get an accessible name from their "all …" option (as a title, so a
 *  wrapping <Field> label still takes precedence for screen readers). */
export const Select = ({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => {
  const first = Children.toArray(children)[0] as { props?: { value?: unknown; children?: unknown } } | undefined;
  const auto = !p['aria-label'] && !p.title && first?.props?.value === '' && typeof first.props.children === 'string' ? first.props.children : undefined;
  return <select title={auto} {...p} className={cx(inputCls, widthCls(className), 'pe-8', className)}>{children}</select>;
};
export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 accent-brand-600 rounded" />
      <span className="text-sm text-ink-600 leading-6">{children}</span>
    </label>
  );
}

export function Stat({ label, value, sub, tone, icon, hint }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'up' | 'down'; icon?: ReactNode; hint?: string }) {
  return (
    <Card pad={false} className="relative overflow-hidden h-full p-3.5 sm:p-5 transition-shadow hover:shadow-lift">
      {hint && <span className="sr-only">{hint}</span>}
      <div className="flex items-start justify-between">
        <div className="text-[13px] sm:text-[14px] font-medium text-ink-600 leading-5">{label}</div>
        {icon && <div className="text-ink-400">{icon}</div>}
      </div>
      <div className="mt-2.5 text-[26px] sm:text-[30px] leading-none font-semibold tracking-[-0.02em] num text-ink-900 text-right">{value}</div>
      {sub && <div className={cx('mt-2.5 text-[12.5px]', tone === 'up' ? 'text-success-600' : tone === 'down' ? 'text-danger-600' : 'text-ink-500')}>{sub}</div>}
    </Card>
  );
}

export function Empty({ title, children, icon, action }: { title: string; children?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-14 px-4 fade">
      <div className="mx-auto mb-4 size-12 rounded-xl bg-white border border-paper-200 shadow-card grid place-items-center text-ink-400">{icon ?? <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7h16M4 12h10M4 17h7" strokeLinecap="round" /></svg>}</div>
      <div className="font-semibold text-ink-800">{title}</div>
      {children && <div className="text-sm text-ink-400 mt-1">{children}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

// ───── Skeletons (loading states keep the layout instead of a spinner) ─────
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cx('skeleton block', className ?? 'h-4 w-full')} />;
}
export function Loading({ label = 'טוען…', variant = 'block' }: { label?: string; variant?: 'page' | 'block' | 'inline' }) {
  if (variant === 'inline') return <span role="status" className="inline-flex items-center gap-2 text-ink-400"><Spinner className="size-4" />{label}</span>;
  return (
    <div role="status" aria-live="polite" className="fade grid gap-4 py-2">
      <span className="sr-only">{label}</span>
      {variant === 'page' && <div className="flex items-end justify-between gap-4"><div className="grid gap-2 w-1/3 min-w-40"><Skeleton className="h-7 w-full" /><Skeleton className="h-3.5 w-2/3" /></div><Skeleton className="h-10 w-28 rounded-xl" /></div>}
      {variant === 'page' && <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{[0, 1, 2, 3].map((i) => <div key={i} className="rounded-2xl bg-white border border-paper-200/70 p-5 grid gap-3"><Skeleton className="h-3.5 w-1/2" /><Skeleton className="h-7 w-2/3" /></div>)}</div>}
      <div className="rounded-2xl bg-white border border-paper-200/70 p-5 grid gap-3.5">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-4"><Skeleton className="size-8 rounded-lg shrink-0" /><Skeleton className="h-3.5 flex-1" /><Skeleton className="h-3.5 w-1/5" /></div>)}
      </div>
    </div>
  );
}

/** Catches render errors in a screen so the rest of the app (navigation, other screens) keeps working. */
/** A code chunk of a previous version that is gone after an update (dynamic import failed). */
export const isStaleChunk = (e: unknown) => /dynamically imported module|Importing a module script failed|error loading dynamically imported|Unable to preload/i.test(String((e as Error)?.message ?? e));
/** Reloads once onto the new version; never loops (at most once a minute per tab). */
export function reloadOnceForNewVersion() {
  const KEY = 'tm-stale-chunk-reload';
  const last = Number(sessionStorage.getItem(KEY) ?? 0);
  if (Date.now() - last < 60_000) return false;
  sessionStorage.setItem(KEY, String(Date.now()));
  window.location.reload();
  return true;
}
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('screen error', error, info.componentStack);
    if (isStaleChunk(error)) reloadOnceForNewVersion();
  }
  componentDidUpdate(prev: { resetKey?: string }) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="rounded-2xl bg-white border border-paper-200 p-8 text-center max-w-lg mx-auto mt-8 shadow-card">
        <div className="mx-auto mb-3 size-12 rounded-2xl bg-red-50 text-red-600 grid place-items-center text-xl" aria-hidden="true">!</div>
        <div className="font-semibold text-ink-800">{isStaleChunk(this.state.error) ? 'יש גרסה חדשה של המערכת' : 'המסך לא נטען כראוי'}</div>
        <p className="text-sm text-ink-500 mt-1">{isStaleChunk(this.state.error) ? 'שום מידע לא אבד. טעינה מחדש תפתח את הגרסה העדכנית.' : 'שום מידע לא אבד. אפשר לנסות שוב או לחזור למסך הקודם.'}</p>
        <div className="flex justify-center gap-2 mt-5">
          {isStaleChunk(this.state.error) ? <Button onClick={() => window.location.reload()}>טעינה מחדש</Button> : <Button onClick={() => this.setState({ error: null })}>נסו שוב</Button>}
          <Button variant="secondary" onClick={() => window.history.back()}>חזרה</Button>
        </div>
      </div>
    );
  }
}
export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = errorText(error);
  return (
    <div role="alert" className="rounded-xl bg-red-50 border border-red-100 text-red-700 px-4 py-3 text-sm flex items-center justify-between gap-3">
      <span className="flex items-center gap-2"><span aria-hidden="true" className="size-5 shrink-0 rounded-full bg-red-600 text-white grid place-items-center text-xs font-bold">!</span>{msg}</span>
      {retry && <Button size="sm" variant="secondary" onClick={retry}>נסו שוב</Button>}
    </div>
  );
}
export function Notice({ tone = 'blue', title, children, className }: { tone?: 'blue' | 'amber' | 'green' | 'red' | 'sand'; title?: ReactNode; children?: ReactNode; className?: string }) {
  const c = { blue: 'bg-blue-50/70 border-blue-100 text-blue-950', amber: 'bg-amber-50/80 border-amber-200/70 text-amber-950', green: 'bg-emerald-50/70 border-emerald-100 text-emerald-950', red: 'bg-red-50/80 border-red-100 text-red-900', sand: 'bg-paper-50 border-paper-200 text-ink-700' }[tone];
  return <div className={cx('rounded-lg border px-4 py-3 text-[14px] leading-6', c, className)}>{title && <div className="font-medium mb-0.5">{title}</div>}{children}</div>;
}
export function SandboxRibbon({ children = 'סביבת בדיקה – אין חיובים או הודעות אמיתיים' }: { children?: ReactNode }) {
  return <div className="bg-ink-900 text-white/85 text-[12px] text-center py-1.5 px-3 flex items-center justify-center gap-2"><span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 text-amber-950 px-2 py-px text-[11px] font-semibold">Sandbox</span><span className="truncate">{children}</span></div>;
}

// ───── Modal & confirm ─────
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useMemo(() => 'dlg-' + Math.random().toString(36).slice(2, 9), []);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    // Escape closes; Tab stays inside the dialog (focus trap); focus returns to the opener on close.
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key !== 'Tab' || !ref.current) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex="0"]')];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener('keydown', k);
    (ref.current?.querySelector<HTMLElement>('input,textarea,select') ?? ref.current?.querySelector<HTMLElement>('.dlg-body button, footer button'))?.focus();
    return () => { document.removeEventListener('keydown', k); opener?.focus?.(); };
  }, [open]);
  if (!open) return null;
  // Portalled to <body> so page transitions (transforms on ancestors) never clip or re-anchor the dialog.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-6" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="absolute inset-0 bg-ink-900/35 backdrop-blur-[3px] fade" onClick={onClose} />
      <div ref={ref} className={cx('relative bg-white w-full rounded-t-2xl sm:rounded-2xl shadow-pop rise sm:[animation-name:scale-in] max-h-[92vh] flex flex-col', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h3 id={titleId} className="font-semibold text-[17px] tracking-tight">{title}</h3>
          <button onClick={onClose} className="press size-8 grid place-items-center rounded-md hover:bg-ink-100 text-ink-400 hover:text-ink-800" aria-label="סגירה"><svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </div>
        <div className="dlg-body px-5 pb-5 overflow-y-auto">{children}</div>
        {footer && <footer className="px-5 py-3.5 border-t border-paper-200 bg-paper-50 rounded-b-2xl flex gap-2 justify-start flex-wrap">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

// ───── Toasts ─────
type ToastT = { id: number; text: string; tone: 'ok' | 'err' };
const ToastCtx = createContext<(text: string, tone?: 'ok' | 'err') => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastT[]>([]);
  const push = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-20 sm:bottom-6 inset-x-0 z-[60] flex flex-col items-center gap-2 pointer-events-none px-4" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx('rise pointer-events-auto rounded-lg ps-3 pe-4 py-2.5 text-[14px] shadow-pop max-w-md flex items-center gap-2.5', t.tone === 'ok' ? 'bg-ink-900 text-white' : 'bg-red-700 text-white')}>
            <span aria-hidden="true" className={cx('size-5 shrink-0 rounded-full grid place-items-center text-[11px] font-bold', t.tone === 'ok' ? 'bg-success-600 text-white' : 'bg-white text-red-700')}>{t.tone === 'ok' ? '✓' : '!'}</span>{t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
/** A clear Hebrew message for any error: server messages are shown as-is, network and server faults get guidance. */
export function errorText(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e instanceof ApiError) {
    if (e.status >= 500 && !e.message) return 'אירעה תקלה זמנית. נסו שוב בעוד רגע';
    if (e.status === 429 && !e.message) return 'יותר מדי ניסיונות. נסו שוב בעוד דקה';
    return e.message || 'הפעולה לא הושלמה';
  }
  if (e instanceof TypeError) return 'אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב';
  if (e instanceof Error && e.message) return e.message;
  return 'אירעה שגיאה';
}
export const useToast = () => {
  const push = useContext(ToastCtx);
  return { ok: (t: string) => push(t, 'ok'), err: (e: unknown) => push(errorText(e), 'err') };
};

// ───── Table ─────
/** `sort`: value used for sorting (click the header; keyboard: Enter/Space on the header button). */
export interface Col<T> { key: string; label: ReactNode; render?: (r: T) => ReactNode; className?: string; sort?: (r: T) => string | number | null | undefined }
/** True below the `sm` breakpoint; tables switch to stacked cards so nothing scrolls sideways on a phone. */
export function useIsNarrow(query = '(max-width: 639px)') {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => { const mq = window.matchMedia(query); const f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [query]);
  return m;
}
const collator = new Intl.Collator('he', { numeric: true, sensitivity: 'base' });
function SortIcon({ dir }: { dir: 'asc' | 'desc' | null }) {
  return (
    <svg viewBox="0 0 12 12" className="size-3 shrink-0" aria-hidden="true">
      <path d="M6 2l3 3.5H3z" fill="currentColor" opacity={dir === 'asc' ? 1 : 0.28} />
      <path d="M6 10L3 6.5h6z" fill="currentColor" opacity={dir === 'desc' ? 1 : 0.28} />
    </svg>
  );
}
/**
 * Data table: sortable columns (cols with `sort`), client-side pagination (`pageSize`, default 25) with a
 * "showing x–y of n" footer, keyboard-activatable rows, and stacked cards on phones.
 */
export function Table<T extends { id?: string }>({ rows, cols, onRow, empty = 'אין נתונים להצגה', dense, pageSize = 25, emptyAction, caption }: { rows: T[]; cols: Col<T>[]; onRow?: (r: T) => void; empty?: string; dense?: boolean; pageSize?: number; emptyAction?: ReactNode; caption?: string }) {
  const narrow = useIsNarrow();
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    const c = sort && cols.find((x) => x.key === sort.key);
    if (!c?.sort) return rows;
    const f = c.sort;
    const out = [...rows].sort((a, b) => {
      const x = f(a), y = f(b);
      if (x === y) return 0;
      if (x === null || x === undefined || x === '') return 1;
      if (y === null || y === undefined || y === '') return -1;
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
      return sort!.dir === 'asc' ? r : -r;
    });
    return out;
  }, [rows, cols, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const cur = Math.min(page, pages - 1);
  useEffect(() => { if (page > pages - 1) setPage(0); }, [pages, page]);
  const visible = sorted.length > pageSize ? sorted.slice(cur * pageSize, (cur + 1) * pageSize) : sorted;
  if (!rows.length) return <Empty title={empty} action={emptyAction} />;
  const cell = (c: Col<T>, r: T) => (c.render ? c.render(r) : String((r as any)[c.key] ?? '—'));
  const toggle = (k: string) => setSort((s) => (s?.key !== k ? { key: k, dir: 'asc' } : s.dir === 'asc' ? { key: k, dir: 'desc' } : null));
  const pager = sorted.length > pageSize && (
    <nav aria-label="דפדוף בטבלה" className={cx('flex items-center justify-between gap-3 text-sm text-ink-500 pt-3', !narrow && 'px-0')}>
      <span className="num">מציג {cur * pageSize + 1}–{Math.min((cur + 1) * pageSize, sorted.length)} מתוך {sorted.length}</span>
      <span className="flex items-center gap-1">
        <Button size="sm" variant="secondary" disabled={cur === 0} onClick={() => setPage(cur - 1)} aria-label="העמוד הקודם">→ הקודם</Button>
        <span className="px-2 num" aria-live="polite">עמוד {cur + 1} מתוך {pages}</span>
        <Button size="sm" variant="secondary" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} aria-label="העמוד הבא">הבא ←</Button>
      </span>
    </nav>
  );
  if (narrow) {
    const sortable = cols.filter((c) => c.sort);
    return (
      <div>
        {sortable.length > 0 && (
          <div className="flex items-center gap-2 mb-2 text-sm">
            <label className="text-ink-500 shrink-0" htmlFor="tbl-sort">מיון</label>
            <select id="tbl-sort" className={cx(inputCls, 'h-9 w-auto flex-1 text-sm')} value={sort ? `${sort.key}:${sort.dir}` : ''} onChange={(e) => { const [k, d] = e.target.value.split(':'); setSort(k ? { key: k, dir: d as 'asc' | 'desc' } : null); }}>
              <option value="">ברירת מחדל</option>
              {sortable.flatMap((c) => [<option key={c.key + 'a'} value={`${c.key}:asc`}>{typeof c.label === 'string' ? c.label : c.key} (עולה)</option>, <option key={c.key + 'd'} value={`${c.key}:desc`}>{typeof c.label === 'string' ? c.label : c.key} (יורד)</option>])}
            </select>
          </div>
        )}
        <ul className="grid gap-2 -mx-1">
          {visible.map((r, i) => (
            <li key={r.id ?? i}>
              <div role={onRow ? 'button' : undefined} tabIndex={onRow ? 0 : undefined} onClick={onRow ? () => onRow(r) : undefined} onKeyDown={onRow ? (e) => e.key === 'Enter' && onRow(r) : undefined}
                className={cx('rounded-xl border border-paper-200 bg-white px-3.5 py-2.5 grid gap-1 text-sm', onRow && 'cursor-pointer active:bg-paper-50')}>
                {cols.map((c, k) => (
                  <div key={c.key} className={cx('flex items-start justify-between gap-3 min-w-0', k === 0 && 'font-medium')}>
                    {k > 0 && <span className="text-ink-400 text-xs shrink-0 pt-0.5">{c.label}</span>}
                    <span className={cx('min-w-0 break-words', k > 0 && 'text-left')}>{cell(c, r)}</span>
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {pager}
      </div>
    );
  }
  return (
    <div>
      <div className="overflow-x-auto -mx-5">
        <table className="w-full text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="sticky top-0 bg-paper-50/95 backdrop-blur z-[1]">
            <tr className="text-ink-500 text-[12.5px] border-y border-paper-200">
              {cols.map((c) => {
                const dir = sort?.key === c.key ? sort.dir : null;
                return (
                  <th key={c.key} scope="col" aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cx('font-medium text-right px-5 py-2.5 whitespace-nowrap', c.className)}>
                    {c.sort ? (
                      <button type="button" onClick={() => toggle(c.key)} className={cx('inline-flex items-center gap-1 rounded hover:text-ink-800', dir && 'text-ink-800')}>{c.label}<SortIcon dir={dir} /></button>
                    ) : c.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => (
              <tr key={r.id ?? i} onClick={onRow ? () => onRow(r) : undefined} tabIndex={onRow ? 0 : undefined} onKeyDown={onRow ? (e) => e.key === 'Enter' && onRow(r) : undefined} className={cx('border-b border-paper-200/70 last:border-0 transition-colors', onRow && 'cursor-pointer hover:bg-paper-50 focus-visible:bg-paper-50')}>
                {cols.map((c) => <td key={c.key} className={cx('px-5', dense ? 'py-2' : 'py-3', 'align-middle', c.className)}>{cell(c, r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pager}
    </div>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: ReactNode; count?: number }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="flex gap-0.5 border-b border-paper-200 overflow-x-auto">
      {tabs.map((t) => (
        <button key={t.key} aria-pressed={value === t.key} onClick={() => onChange(t.key)} className={cx('relative px-3 py-2.5 text-[14px] whitespace-nowrap transition-colors after:absolute after:inset-x-2 after:-bottom-px after:h-[2px] after:rounded-full after:transition-colors', value === t.key ? 'text-ink-900 font-medium after:bg-brand-600' : 'text-ink-400 hover:text-ink-800 after:bg-transparent')}>
          {t.label}{t.count !== undefined && <span className={cx('ms-1.5 text-[11px] rounded-full px-1.5 py-px', value === t.key ? 'bg-brand-100 text-brand-700' : 'bg-ink-100 text-ink-500')}><span className="num">{t.count}</span></span>}
        </button>
      ))}
    </div>
  );
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
      {items.map(([k, v], i) => (<Fragment key={i}><dt className="text-ink-400">{k}</dt><dd className="text-ink-800 min-w-0 break-words">{v ?? '—'}</dd></Fragment>))}
    </dl>
  );
}

// Defence in depth: the server sanitizes icons on write and render; the client re-checks before inlining.
const SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'title', 'desc']);
const SVG_ATTRS = new Set(['xmlns', 'viewBox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'fill-rule', 'clip-rule', 'opacity', 'fill-opacity', 'stroke-opacity', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'transform', 'aria-hidden', 'role', 'focusable', 'vector-effect']);
const svgCache = new Map<string, string>();
export function cleanSvg(svg: string | null | undefined): string {
  if (!svg || typeof DOMParser === 'undefined') return '';
  const hit = svgCache.get(svg);
  if (hit !== undefined) return hit;
  let out = '';
  try {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const root = doc.documentElement;
    if (root.nodeName === 'svg' && !doc.querySelector('parsererror')) {
      const walk = (el: Element) => {
        for (const child of [...el.children]) {
          if (!SVG_TAGS.has(child.nodeName)) { child.remove(); continue; }
          walk(child);
        }
        for (const a of [...el.attributes]) {
          if (!SVG_ATTRS.has(a.name) || /url\s*\(|javascript:|[<>"'&;:]/i.test(a.value)) el.removeAttribute(a.name);
        }
      };
      walk(root);
      out = new XMLSerializer().serializeToString(root);
    }
  } catch { out = ''; }
  svgCache.set(svg, out);
  return out;
}

export function IconSvg({ svg, className }: { svg: string | null | undefined; className?: string }) {
  return <span className={cx('icon-svg inline-block', className)} dangerouslySetInnerHTML={{ __html: cleanSvg(svg) }} />;
}

export function Logo({ light, className }: { light?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 font-semibold tracking-tight', light ? 'text-white' : 'text-ink-800', className)}>
      <span className={cx('size-8 rounded-lg grid place-items-center shadow-[inset_0_1px_0_rgb(255_255_255/.15)]', light ? 'bg-white/10' : 'bg-gradient-to-br from-brand-500 to-brand-700')}>
        <svg viewBox="0 0 64 64" className="size-5" aria-hidden="true"><path d="M18 22h28M32 22v24" stroke="#fff" strokeWidth="7" strokeLinecap="round" /><circle cx="46" cy="44" r="5" fill="#b7f0e6" /></svg>
      </span>
      <span className="ltr text-[16px] tracking-tight whitespace-nowrap">Trust Match</span>
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-7">
      <div className="min-w-0">
        {back && <Link to={back} className="press inline-flex items-center gap-1 text-[13px] text-ink-400 hover:text-ink-800 mb-2"><span aria-hidden="true">→</span> חזרה</Link>}
        <h1 className="text-[26px] sm:text-[32px] leading-[1.15] font-semibold tracking-[-0.025em] text-ink-900">{title}</h1>
        {subtitle && <p className="text-ink-500 mt-2 text-[15px] leading-6 max-w-2xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

/** Input that asks for a reason before running an action (destructive / audited operations). */
export function useReasonDialog() {
  const [state, setState] = useState<{ title: string; label: string; confirm: string; danger?: boolean; run: (reason: string) => Promise<unknown> } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const dialog = state && (
    <Modal open onClose={() => setState(null)} title={state.title}
      footer={<>
        <Button variant={state.danger ? 'danger' : 'primary'} loading={busy} disabled={reason.trim().length < 3} onClick={async () => {
          setBusy(true);
          try { await state.run(reason.trim()); toast.ok('בוצע'); setState(null); } catch (e) { toast.err(e); } finally { setBusy(false); }
        }}>{state.confirm}</Button>
        <Button variant="ghost" onClick={() => setState(null)}>ביטול</Button>
      </>}>
      <Field label={state.label} hint="נשמר ביומן השינויים"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} /></Field>
    </Modal>
  );
  return { dialog, ask: (s: NonNullable<typeof state>) => { setReason(''); setState(s); } };
}

/** Confirmation for actions that are not audited with a reason but still change data (delete a draft, send, publish). */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; body?: ReactNode; confirm: string; danger?: boolean; run: () => Promise<unknown> | unknown } | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const dialog = state && (
    <Modal open onClose={() => !busy && setState(null)} title={state.title}
      footer={<>
        <Button variant={state.danger ? 'danger' : 'primary'} loading={busy} onClick={async () => {
          setBusy(true);
          try { await state.run(); setState(null); } catch (e) { toast.err(e); } finally { setBusy(false); }
        }}>{state.confirm}</Button>
        <Button variant="ghost" onClick={() => setState(null)} disabled={busy}>ביטול</Button>
      </>}>
      {state.body && <div className="text-sm text-ink-600 leading-6">{state.body}</div>}
    </Modal>
  );
  return { dialog, confirm: (s: NonNullable<typeof state>) => setState(s) };
}

/** Six separate digit boxes for one-time codes. Accepts paste and SMS autofill; always left-to-right. */
export function OtpInput({ value, onChange, length = 6, autoFocus, onComplete }: { value: string; onChange: (v: string) => void; length?: number; autoFocus?: boolean; onComplete?: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const setAt = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return;
    const next = (value.slice(0, i) + digits + value.slice(i + digits.length)).slice(0, length);
    onChange(next);
    refs.current[Math.min(i + digits.length, length - 1)]?.focus();
    if (next.length === length) onComplete?.(next);
  };
  return (
    <div dir="ltr" className="flex justify-center gap-2" role="group" aria-label="קוד אימות">
      {Array.from({ length }, (_, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          value={value[i] ?? ''}
          autoFocus={autoFocus && i === 0}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`ספרה ${i + 1}`}
          maxLength={i === 0 ? length : 1}
          onChange={(e) => setAt(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace') { e.preventDefault(); onChange(value.slice(0, value[i] ? i : Math.max(0, i - 1)) + value.slice(i + 1)); if (!value[i]) refs.current[i - 1]?.focus(); }
            else if (e.key === 'ArrowLeft') refs.current[i - 1]?.focus();
            else if (e.key === 'ArrowRight') refs.current[i + 1]?.focus();
          }}
          onPaste={(e) => { e.preventDefault(); setAt(0, e.clipboardData.getData('text')); }}
          onFocus={(e) => e.target.select()}
          className={cx('num w-11 h-14 sm:w-[52px] sm:h-16 text-center text-[22px] font-semibold rounded-xl border bg-white focus:border-brand-600 focus:ring-4 focus:ring-brand-600/15 focus:-translate-y-0.5 outline-none transition duration-200 shadow-[0_1px_2px_rgb(23_32_57/.05)]', value[i] ? 'border-brand-300 text-ink-900 bg-[#fbfaff]' : 'border-paper-200')}
        />
      ))}
    </div>
  );
}

/** Seconds left until a resend is allowed. */
export function useCountdown(seconds: number) {
  const [left, setLeft] = useState(0);
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((l) => l - 1), 1000); return () => clearTimeout(t); }, [left]);
  return { left, start: () => setLeft(seconds) };
}
