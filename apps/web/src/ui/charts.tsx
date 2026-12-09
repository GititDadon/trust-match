// Shared chart pieces (DESIGN_SYSTEM.md §6).
import { cx } from './kit';

// Chart roles (DESIGN_SYSTEM.md §6): categorical order series-1..3, validated against the white surface; the
// "expected" bars are a reference, drawn in a recessive tint. Text never wears a series colour.
export const C = { s1: 'var(--color-series-1)', s2: 'var(--color-series-2)', s3: 'var(--color-series-3)', ref: 'var(--color-series-ref)', grid: '#ebe7df', axis: '#5b6b80' };
export type Series = { key: string; name: string; color: string; fmt: (v: number) => string; kind: 'bar' | 'line' | 'ref' };

/** Value-led tooltip: every series at the hovered month, keyed with a short stroke of its colour. */
export function ChartTip({ active, payload, label, series }: { active?: boolean; payload?: any[]; label?: string; series: Series[] }) {
  if (!active || !payload?.length) return null;
  return (
    <div dir="rtl" className="rounded-xl bg-white shadow-pop px-3.5 py-2.5 text-sm min-w-40">
      <div className="text-xs text-navy-500 mb-1.5 num">{label}</div>
      {series.map((s) => {
        const v = payload.find((p) => p.dataKey === s.key)?.value;
        if (v === undefined) return null;
        return <div key={s.key} className="flex items-center justify-between gap-4 py-0.5"><span className="flex items-center gap-2 text-navy-500"><span aria-hidden="true" className="w-3 h-[3px] rounded-full" style={{ background: s.color }} />{s.name}</span><b className="num text-navy-900 font-semibold">{s.fmt(v)}</b></div>;
      })}
    </div>
  );
}
