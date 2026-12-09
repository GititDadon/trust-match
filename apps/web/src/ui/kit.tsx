// Design system primitives — navy / teal / sand palette from the spec mockups (premium, calm, RTL-first).
import { clsx } from 'clsx';
import { Children, Fragment, createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import type { Tone } from '../lib/format';
import { ApiError } from '../lib/api';

export const cx = clsx;

type BtnVariant = 'primary' | 'teal' | 'secondary' | 'ghost' | 'danger' | 'outline';
const btn: Record<BtnVariant, string> = {
  primary: 'bg-navy-800 text-white hover:bg-navy-700 shadow-sm',
  teal: 'bg-teal-600 text-white hover:bg-teal-700 shadow-sm',
  secondary: 'bg-white text-navy-800 border border-sand-300 hover:border-navy-300 hover:bg-sand-50',
  outline: 'bg-transparent text-navy-800 border border-navy-200 hover:bg-navy-50',
  ghost: 'bg-transparent text-navy-600 hover:bg-navy-50',
  danger: 'bg-red-600 text-white hover:bg-red-700',
};
export function Button({ variant = 'primary', size = 'md', loading, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' && 'h-8 px-3 text-sm', size === 'md' && 'h-10 px-4 text-[15px]', size === 'lg' && 'h-13 px-6 text-base py-3.5',
        btn[variant], className,
      )}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}
export function LinkButton({ to, variant = 'primary', className, children }: { to: string; variant?: BtnVariant; className?: string; children: ReactNode }) {
  return <Link to={to} className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-medium transition h-10 px-4 text-[15px]', btn[variant], className)}>{children}</Link>;
}

export function Spinner({ className }: { className?: string }) {
  return <svg className={cx('animate-spin', className ?? 'size-5')} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" /><path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>;
}

export function Card({ className, children, pad = true }: { className?: string; children: ReactNode; pad?: boolean }) {
  const custom = /(^|\s)bg-/.test(className ?? '');
  return <div className={cx('rounded-2xl shadow-card', !custom && 'bg-white border border-sand-200/70', pad && 'p-5', className)}>{children}</div>;
}
export function Section({ title, actions, children, className, subtitle }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div><h3 className="font-semibold text-navy-800">{title}</h3>{subtitle && <p className="text-sm text-navy-400 mt-0.5">{subtitle}</p>}</div>
        {actions && <div className="flex gap-2 flex-wrap">{actions}</div>}
      </div>
      {children}
    </Card>
  );
}

const tones: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15', amber: 'bg-amber-50 text-amber-700 ring-amber-600/20', red: 'bg-red-50 text-red-700 ring-red-600/15',
  blue: 'bg-sky-50 text-sky-700 ring-sky-600/15', gray: 'bg-sand-100 text-navy-500 ring-navy-600/10', navy: 'bg-navy-800 text-white ring-navy-800', teal: 'bg-teal-600/10 text-teal-700 ring-teal-600/20',
};
export function Badge({ tone = 'gray', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', tones[tone], className)}>{children}</span>;
}
export function StatusBadge({ map, value }: { map: Record<string, { label: string; tone: Tone }>; value: string | null | undefined }) {
  if (!value) return <Badge>—</Badge>;
  const m = map[value];
  return <Badge tone={m?.tone ?? 'gray'}>{m?.label ?? value}</Badge>;
}

export function Field({ label, hint, error, children, required, className }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; required?: boolean; className?: string }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="block text-sm font-medium text-navy-700 mb-1.5">{label}{required && <span className="text-red-500 ms-0.5">*</span>}</span>}
      {children}
      {error ? <span className="block text-sm text-red-600 mt-1">{error}</span> : hint ? <span className="block text-xs text-navy-400 mt-1">{hint}</span> : null}
    </label>
  );
}
const inputCls = 'rounded-xl border border-sand-300 bg-white px-3.5 h-11 text-[15px] text-navy-800 placeholder:text-navy-400 focus:border-teal-500 focus:ring-4 focus:ring-teal-500/10 outline-none transition disabled:bg-sand-100';
// Full width unless the caller sets an explicit width (w-40 etc.) — avoids w-full overriding it in the cascade.
const widthCls = (c?: string) => (/(^|\s)w-/.test(c ?? '') ? '' : 'w-full');
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, widthCls(className), className)} />;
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
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4.5 accent-teal-600 rounded" />
      <span className="text-sm text-navy-600 leading-6">{children}</span>
    </label>
  );
}

export function Stat({ label, value, sub, tone, icon }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'up' | 'down'; icon?: ReactNode }) {
  return (
    <Card className="relative overflow-hidden">
      <div className="flex items-start justify-between">
        <div className="text-sm text-navy-400">{label}</div>
        {icon && <div className="text-teal-600 opacity-80">{icon}</div>}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight num text-navy-800 text-right">{value}</div>
      {sub && <div className={cx('mt-1 text-xs', tone === 'up' ? 'text-emerald-700' : tone === 'down' ? 'text-red-600' : 'text-navy-400')}>{sub}</div>}
    </Card>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="text-center py-12 px-4">
      <div className="mx-auto mb-3 size-12 rounded-2xl bg-sand-100 grid place-items-center text-navy-400">{icon ?? <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7h16M4 12h10M4 17h7" strokeLinecap="round" /></svg>}</div>
      <div className="font-medium text-navy-700">{title}</div>
      {children && <div className="text-sm text-navy-400 mt-1">{children}</div>}
    </div>
  );
}

export function Loading({ label = 'טוען…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-navy-400"><Spinner /> {label}</div>;
}
export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = errorText(error);
  return (
    <div role="alert" className="rounded-xl bg-red-50 border border-red-100 text-red-700 px-4 py-3 text-sm flex items-center justify-between gap-3">
      <span>{msg}</span>
      {retry && <button onClick={retry} className="underline">נסו שוב</button>}
    </div>
  );
}
export function Notice({ tone = 'blue', title, children, className }: { tone?: 'blue' | 'amber' | 'green' | 'red' | 'sand'; title?: ReactNode; children?: ReactNode; className?: string }) {
  const c = { blue: 'bg-sky-50 border-sky-100 text-sky-900', amber: 'bg-amber-50 border-amber-100 text-amber-900', green: 'bg-emerald-50 border-emerald-100 text-emerald-900', red: 'bg-red-50 border-red-100 text-red-800', sand: 'bg-sand-100 border-sand-200 text-navy-700' }[tone];
  return <div className={cx('rounded-xl border px-4 py-3 text-sm', c, className)}>{title && <div className="font-medium mb-0.5">{title}</div>}{children}</div>;
}
export function SandboxRibbon({ children = 'סביבת בדיקה (Sandbox) – לא מתבצעים חיובים או הודעות אמיתיים' }: { children?: ReactNode }) {
  return <div className="bg-amber-400/95 text-amber-950 text-xs font-medium text-center py-1.5 px-3">{children}</div>;
}

// ───── Modal & confirm ─────
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    ref.current?.querySelector<HTMLElement>('input,textarea,select,button')?.focus();
    return () => document.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-navy-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={ref} className={cx('relative bg-white w-full rounded-t-3xl sm:rounded-2xl shadow-lift rise max-h-[92vh] flex flex-col', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h3 className="font-semibold text-lg">{title}</h3>
          <button onClick={onClose} className="size-8 grid place-items-center rounded-lg hover:bg-sand-100 text-navy-400" aria-label="סגירה">✕</button>
        </div>
        <div className="px-5 pb-5 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-4 border-t border-sand-200 flex gap-2 justify-start flex-wrap">{footer}</div>}
      </div>
    </div>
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
      <div className="fixed bottom-4 inset-x-0 z-[60] flex flex-col items-center gap-2 pointer-events-none px-4">
        {items.map((t) => (
          <div key={t.id} className={cx('rise pointer-events-auto rounded-xl px-4 py-2.5 text-sm shadow-lift max-w-md', t.tone === 'ok' ? 'bg-navy-800 text-white' : 'bg-red-600 text-white')}>{t.text}</div>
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
export interface Col<T> { key: string; label: ReactNode; render?: (r: T) => ReactNode; className?: string }
/** True below the `sm` breakpoint; tables switch to stacked cards so nothing scrolls sideways on a phone. */
export function useIsNarrow(query = '(max-width: 639px)') {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => { const mq = window.matchMedia(query); const f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [query]);
  return m;
}
export function Table<T extends { id?: string }>({ rows, cols, onRow, empty = 'אין נתונים להצגה', dense }: { rows: T[]; cols: Col<T>[]; onRow?: (r: T) => void; empty?: string; dense?: boolean }) {
  const narrow = useIsNarrow();
  if (!rows.length) return <Empty title={empty} />;
  const cell = (c: Col<T>, r: T) => (c.render ? c.render(r) : String((r as any)[c.key] ?? '—'));
  if (narrow) {
    return (
      <ul className="grid gap-2 -mx-1">
        {rows.map((r, i) => (
          <li key={r.id ?? i}>
            <div role={onRow ? 'button' : undefined} tabIndex={onRow ? 0 : undefined} onClick={onRow ? () => onRow(r) : undefined} onKeyDown={onRow ? (e) => e.key === 'Enter' && onRow(r) : undefined}
              className={cx('rounded-xl border border-sand-200 bg-white px-3.5 py-2.5 grid gap-1 text-sm', onRow && 'cursor-pointer active:bg-sand-50')}>
              {cols.map((c, k) => (
                <div key={c.key} className={cx('flex items-start justify-between gap-3 min-w-0', k === 0 && 'font-medium')}>
                  {k > 0 && <span className="text-navy-400 text-xs shrink-0 pt-0.5">{c.label}</span>}
                  <span className={cx('min-w-0 break-words', k > 0 && 'text-left')}>{cell(c, r)}</span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="overflow-x-auto -mx-5">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-navy-400 text-xs border-b border-sand-200">
            {cols.map((c) => <th key={c.key} scope="col" className={cx('font-medium text-right px-5 py-2.5 whitespace-nowrap', c.className)}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? i} onClick={onRow ? () => onRow(r) : undefined} tabIndex={onRow ? 0 : undefined} onKeyDown={onRow ? (e) => e.key === 'Enter' && onRow(r) : undefined} className={cx('border-b border-sand-100 last:border-0 transition-colors', onRow && 'cursor-pointer hover:bg-sand-50 focus-visible:bg-sand-50')}>
              {cols.map((c) => <td key={c.key} className={cx('px-5', dense ? 'py-2' : 'py-3', 'align-middle', c.className)}>{cell(c, r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: ReactNode; count?: number }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="flex gap-1 border-b border-sand-200 overflow-x-auto">
      {tabs.map((t) => (
        <button key={t.key} onClick={() => onChange(t.key)} className={cx('px-3.5 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px transition', value === t.key ? 'border-teal-600 text-navy-800 font-medium' : 'border-transparent text-navy-400 hover:text-navy-700')}>
          {t.label}{t.count !== undefined && <span className="ms-1.5 text-xs text-navy-400"><span className="num">{t.count}</span></span>}
        </button>
      ))}
    </div>
  );
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
      {items.map(([k, v], i) => (<Fragment key={i}><dt className="text-navy-400">{k}</dt><dd className="text-navy-800 min-w-0 break-words">{v ?? '—'}</dd></Fragment>))}
    </dl>
  );
}

export function IconSvg({ svg, className }: { svg: string | null | undefined; className?: string }) {
  return <span className={cx('icon-svg inline-block', className)} dangerouslySetInnerHTML={{ __html: svg ?? '' }} />;
}

export function Logo({ light, className }: { light?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 font-semibold tracking-tight', light ? 'text-white' : 'text-navy-800', className)}>
      <span className={cx('size-8 rounded-xl grid place-items-center', light ? 'bg-white/10' : 'bg-navy-800')}>
        <svg viewBox="0 0 64 64" className="size-5"><path d="M18 22h28M32 22v24" stroke="#f5f3ef" strokeWidth="7" strokeLinecap="round" /><circle cx="46" cy="44" r="5" fill="#14b8a6" /></svg>
      </span>
      <span className="ltr text-[17px]">Trust Match</span>
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
      <div>
        {back && <Link to={back} className="text-sm text-navy-400 hover:text-navy-700">→ חזרה</Link>}
        <h1 className="text-2xl font-semibold tracking-tight text-navy-800">{title}</h1>
        {subtitle && <p className="text-navy-400 mt-1 text-sm">{subtitle}</p>}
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
          className="num w-11 h-13 sm:w-12 sm:h-14 text-center text-xl font-semibold rounded-xl border border-sand-300 bg-white focus:border-teal-600 focus:ring-2 focus:ring-teal-500/30 outline-none transition"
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
