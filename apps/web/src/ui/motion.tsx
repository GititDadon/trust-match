// Motion helpers (DESIGN_SYSTEM.md §Motion): small, CSS-driven, and all of them respect prefers-reduced-motion.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from './kit';

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const m = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** Counts up to `value` (ease-out, ~0.9s) the first time and eases between later values. Reduced motion: shows the value. */
export function CountUp({ value, format, duration = 900 }: { value: number | null | undefined; format: (v: number) => string; duration?: number }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced || value == null ? value ?? 0 : 0);
  const from = useRef(shown);
  useEffect(() => {
    if (value == null) return;
    if (reduced) { setShown(value); return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const e = 1 - Math.pow(1 - p, 3);
      const v = a + (value - a) * e;
      setShown(p === 1 ? value : v);
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced, duration]);
  if (value == null) return <>—</>;
  // Screen readers get the final value only, not every intermediate frame.
  return <><span aria-hidden="true">{format(Math.round(shown))}</span><span className="sr-only">{format(value)}</span></>;
}

/** Adds `.in` once the element scrolls into view (used with the `.reveal` class). */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { el.classList.add('in'); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

export function Reveal({ children, className, delay = 0, as: Tag = 'div' }: { children: ReactNode; className?: string; delay?: number; as?: 'div' | 'section' | 'li' }) {
  const ref = useReveal<HTMLDivElement>();
  return <Tag ref={ref as never} className={cx('reveal', className)} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>{children}</Tag>;
}

/** Tiny trend line for KPI tiles: real series only; draws in once. Decorative (the value and % change carry the data). */
export function Sparkline({ data, className, color = 'var(--color-brand-600)', wide }: { data: number[]; className?: string; color?: string; wide?: boolean }) {
  if (data.length < 2) return null;
  const w = wide ? 320 : 96, h = wide ? 56 : 32, max = Math.max(...data), min = Math.min(...data), span = max - min || 1;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const id = 'sp' + Math.round(data.reduce((a, b) => a + b, 0) * 7 + data.length);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cx('overflow-visible', className)} aria-hidden="true" preserveAspectRatio="none">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".22" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${w} ${h} L0 ${h} Z`} fill={`url(#${id})`} className="fade" />
      <path d={d} fill="none" stroke={color} strokeWidth={wide ? 2 : 1.75} vectorEffect={wide ? 'non-scaling-stroke' : undefined} strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="spark-line" />
      {!wide && <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="2.5" fill={color} />}
    </svg>
  );
}

/** "+12.5%" pill with an arrow; green up / red down (inverted for metrics where down is good). Null → nothing to compare. */
export function TrendPill({ change, invert, label = 'לעומת התקופה הקודמת', dark }: { change: number | null | undefined; invert?: boolean; label?: string; dark?: boolean }) {
  // Empty previous period (nothing to divide by): say so plainly, never a fake "+100%" (QA 08).
  if (change == null || !Number.isFinite(change)) return <span className={cx('text-[12.5px]', dark ? 'text-white/80' : 'text-ink-500')} title="בתקופה הקודמת לא היו נתונים">אין בסיס להשוואה</span>;
  const up = change > 0, flat = Math.abs(change) < 0.0005;
  const good = flat ? null : invert ? !up : up;
  const txt = `${up ? '+' : flat ? '' : '−'}${Math.abs(change * 100).toLocaleString('he-IL', { maximumFractionDigits: 1 })}%`;
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px]">
      <span className={cx('inline-flex items-center gap-0.5 rounded-md px-1.5 h-5 font-semibold num', dark ? 'bg-white/15 text-white' : good == null ? 'bg-ink-100 text-ink-500' : good ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700')}>
        <svg viewBox="0 0 12 12" className={cx('size-3', !up && 'rotate-180', flat && 'hidden')} aria-hidden="true"><path d="M6 2.5v7M3 5.5l3-3 3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="ltr">{txt}</span>
      </span>
      <span className={cx('truncate hidden sm:inline', dark ? 'text-white/80' : 'text-ink-500')}>{label}</span>
    </span>
  );
}
