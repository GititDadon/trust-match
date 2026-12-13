// CEO dashboard (spec p.47-48): finance, growth, operations; finance hidden without dashboard.finance.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, Banknote, CalendarClock, ClipboardCheck, Factory, ListTodo, Package, QrCode, ScanLine, Sparkles, Truck, UserPlus, Wallet, Wrench, type LucideIcon } from 'lucide-react';
import { CountUp, Sparkline, TrendPill, useReducedMotion } from '../../ui/motion';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { C, ChartTip, type Series } from '../../ui/charts';
import { date, ils, num, pct } from '../../lib/format';
import { Card, ErrorBox, Loading, Notice, Section, Stat, cx } from '../../ui/kit';

/** Legend tiles that also toggle a series (keyboard accessible) and show each series' total for the charted window.
 *  Colour follows the series, never its position. */
function Legend({ series, hidden, toggle, data, totalLabel }: { series: Series[]; hidden: Set<string>; toggle: (k: string) => void; data: any[]; totalLabel: string }) {
  return (
    <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2" role="group" aria-label={`סדרות בגרף · ${totalLabel}`}>
      {series.map((s) => {
        const off = hidden.has(s.key);
        const total = data.reduce((a, r) => a + (Number(r[s.key]) || 0), 0);
        return (
          <button key={s.key} type="button" aria-pressed={!off} onClick={() => toggle(s.key)} className={cx('press text-right rounded-xl border px-3.5 py-2.5 min-w-[132px] transition-colors', off ? 'border-paper-200 bg-paper-50 opacity-60' : 'border-paper-200 bg-white hover:border-brand-200 shadow-[0_1px_2px_rgb(23_32_57/.04)]')}>
            <span className="flex items-center gap-2 text-[12.5px] text-ink-600"><span aria-hidden="true" className={cx(s.kind === 'line' ? 'w-3.5 h-[3px] rounded-full' : 'size-2.5 rounded-[3px]')} style={{ background: s.color }} />{s.name}</span>
            <span className="block mt-1 text-[20px] leading-none font-semibold tracking-[-0.02em] text-ink-900 num">{s.fmt(total)}</span>
          </button>
        );
      })}
    </div>
  );
}
/** Chart card with a chart/table switch, so every value is reachable without hovering. */
function ChartCard({ title, subtitle, series, data, className, children, totalLabel = 'סה״כ בחלון המוצג' }: { title: string; subtitle: string; series: Series[]; data: any[]; className?: string; children: (hidden: Set<string>) => ReactNode; totalLabel?: string }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setHidden((h) => { const n = new Set(h); if (n.has(k)) n.delete(k); else if (n.size < series.length - 1) n.add(k); return n; });
  return (
    <Section title={title} subtitle={subtitle} className={className} actions={
      <div className="inline-flex rounded-lg bg-paper-100 p-0.5 text-xs" role="group" aria-label="תצוגה">
        {(['chart', 'table'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cx('h-7 px-3 rounded-md transition', view === v ? 'bg-white shadow-sm text-ink-800 font-medium' : 'text-ink-500 hover:text-ink-800')}>{v === 'chart' ? 'גרף' : 'טבלה'}</button>)}
      </div>
    }>
      {view === 'chart' ? (
        <>
          <Legend series={series} hidden={hidden} toggle={toggle} data={data} totalLabel={totalLabel} />
          <div className="h-72 sm:h-80 mt-5" dir="ltr">{children(hidden)}</div>
        </>
      ) : (
        <div className="overflow-x-auto -mx-5"><table className="w-full text-sm"><caption className="sr-only">{title}</caption>
          <thead><tr className="text-xs text-ink-500 border-b border-paper-200"><th scope="col" className="text-right font-medium px-5 py-2">חודש</th>{series.map((s) => <th key={s.key} scope="col" className="text-left font-medium px-5 py-2">{s.name}</th>)}</tr></thead>
          <tbody>{data.map((r) => <tr key={r.month} className="border-b border-paper-100 last:border-0"><th scope="row" className="text-right font-normal px-5 py-2 num">{r.month}</th>{series.map((s) => <td key={s.key} className="text-left px-5 py-2 num">{s.fmt(r[s.key] ?? 0)}</td>)}</tr>)}</tbody>
        </table></div>
      )}
    </Section>
  );
}
const axis = { tick: { fontSize: 11, fill: C.axis }, axisLine: false, tickLine: false } as const;
function GroupTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-ink-900 -mb-1 mt-4 flex items-center gap-2">{children}</h2>;
}

const ACTIVITY: Series[] = [
  { key: 'scans', name: 'סריקות', color: C.s1, fmt: (v) => num(v), kind: 'line' },
  { key: 'visits', name: 'כניסות לכרטיס', color: C.s2, fmt: (v) => num(v), kind: 'line' },
  { key: 'clicks', name: 'פניות', color: C.s3, fmt: (v) => num(v), kind: 'line' },
];
const RANGES = [['today', 'היום'], ['week', 'השבוע'], ['month', 'החודש'], ['quarter', 'רבעון'], ['year', 'שנה']] as const;
const COLLECTION: Series[] = [{ key: 'expected', name: 'צפוי', color: C.ref, fmt: (v) => ils(v * 100), kind: 'ref' }, { key: 'collected', name: 'נגבה', color: C.s1, fmt: (v) => ils(v * 100), kind: 'bar' }];

/** Headline KPI: icon chip, large animated value, period-over-period change and a full-width sparkline of the real
 *  monthly series. The first tile is featured (dark violet) to anchor the row. */
function Kpi({ icon: I, label, value, format, change, invert, spark, to, foot, featured, bottom }: { icon: LucideIcon; label: string; value: number | null | undefined; format: (v: number) => string; change?: number | null; invert?: boolean; spark?: number[]; to?: string; foot?: string; featured?: boolean; bottom?: ReactNode }) {
  const body = (
    <div className={cx('group h-full rounded-2xl p-4 sm:p-6 lift relative overflow-hidden flex flex-col min-h-[168px] sm:min-h-[200px]',
      featured ? 'text-white bg-[radial-gradient(120%_130%_at_100%_0%,#6a5df0_0%,#3a2fa4_45%,#172039_100%)] shadow-[0_24px_48px_-24px_rgb(87_73_231/.65)]' : 'bg-white border border-paper-200 shadow-card')}>
      {featured && <div className="absolute inset-0 grid-bg opacity-[.12] pointer-events-none" aria-hidden="true" />}
      <div className="relative flex items-center justify-between gap-3">
        <span className={cx('text-[13px] sm:text-[14px] font-medium leading-tight', featured ? 'text-white/85' : 'text-ink-600')}>{label}</span>
        <span className={cx('size-9 rounded-xl grid place-items-center transition-transform group-hover:scale-105', featured ? 'bg-white/15 text-white' : 'bg-brand-100/70 text-brand-600')}><I className="size-[18px]" strokeWidth={2} aria-hidden="true" /></span>
      </div>
      <div className={cx('relative mt-3 sm:mt-4 text-[28px] sm:text-[40px] leading-none font-semibold tracking-[-0.035em] num', featured ? 'text-white' : 'text-ink-900')}><CountUp value={value} format={format} /></div>
      <div className="relative mt-2.5 min-h-5">{change !== undefined ? <TrendPill change={change} invert={invert} dark={featured} /> : foot ? <span className={cx('text-[12.5px]', featured ? 'text-white/75' : 'text-ink-500')}>{foot}</span> : null}</div>
      {spark && spark.length > 1 && <div className="relative mt-auto pt-3 -mx-4 sm:-mx-6 -mb-4 sm:-mb-6"><Sparkline wide data={spark} color={featured ? '#c9c3ff' : undefined} className="w-full h-12 sm:h-14 block" /></div>}
      {!spark && bottom && <div className="relative mt-auto pt-4">{bottom}</div>}
    </div>
  );
  return to ? <Link to={to} className="rounded-2xl block">{body}</Link> : body;
}

/** Two real values side by side as thin bars (current vs previous period). */
function Compare({ items }: { items: [string, number | null | undefined][] }) {
  const max = Math.max(1, ...items.map(([, v]) => v ?? 0));
  return (
    <div className="grid gap-2">
      {items.map(([l, v], i) => (
        <div key={l} className="grid grid-cols-[1fr_auto] sm:grid-cols-[88px_1fr_28px] items-center gap-2 text-[12px] text-ink-500">
          <span>{l}</span>
          <span className="hidden sm:block h-1.5 rounded-full bg-ink-100 overflow-hidden"><span className={cx('block h-full rounded-full origin-right grow-x', i ? 'bg-ink-300' : 'bg-brand-600')} style={{ width: `${v == null ? 0 : Math.max(3, (v / max) * 100)}%` }} /></span>
          <span className="num text-ink-800 font-medium text-left">{v == null ? '—' : num(v)}</span>
        </div>
      ))}
    </div>
  );
}
/** Active subscriptions by plan as one stacked bar with a 2px gap between segments. */
function PlanSplit({ basic, plus }: { basic: number; plus: number }) {
  const tot = basic + plus;
  return (
    <div>
      <div className="flex gap-[2px] h-2 rounded-full overflow-hidden bg-ink-100" aria-hidden="true">
        {tot > 0 && <span className="bg-brand-600 grow-x origin-right" style={{ width: `${(plus / tot) * 100}%` }} />}
        {tot > 0 && <span className="bg-brand-200 grow-x origin-right" style={{ width: `${(basic / tot) * 100}%` }} />}
      </div>
      <div className="flex justify-between mt-2 text-[12px] text-ink-600">
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-[3px] bg-brand-600" aria-hidden="true" />פלוס <b className="num font-semibold text-ink-900">{num(plus)}</b></span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-[3px] bg-brand-200" aria-hidden="true" />בסיס <b className="num font-semibold text-ink-900">{num(basic)}</b></span>
      </div>
    </div>
  );
}

function Meter({ label, value, max, to, rank }: { label: string; value: number; max: number; to?: string; rank: number }) {
  const inner = (
    <>
      <div className="flex items-center justify-between text-[13.5px] gap-3"><span className="truncate"><span className="text-ink-400 num me-2 text-[12px]">{rank}</span>{label}</span><span className="num font-semibold text-ink-800">{num(value)}</span></div>
      <div className="mt-1.5 h-1.5 rounded-full bg-ink-100 overflow-hidden"><div className="h-full rounded-full bg-brand-600 origin-right grow-x" style={{ width: `${max ? Math.max(4, (value / max) * 100) : 0}%` }} /></div>
    </>
  );
  return to ? <Link to={to} className="block py-1.5 rounded-md hover:text-brand-700 transition-colors">{inner}</Link> : <div className="py-1.5">{inner}</div>;
}

const OPS: [string, string, LucideIcon, string][] = [
  ['activePlaques', 'גלופות פעילות', QrCode, '/admin/plaques?route=ACTIVE'],
  ['pendingInstall', 'ממתינות להתקנה', Wrench, '/admin/installations'],
  ['inProduction', 'בייצור', Factory, '/admin/inventory'],
  ['inStock', 'במלאי', Package, '/admin/inventory'],
  ['pendingCollection', 'ממתינות לאיסוף', Truck, '/admin/plaques?physical=PENDING_COLLECTION'],
  ['pendingApprovals', 'אישורים ממתינים', ClipboardCheck, '/admin/work?tab=approvals'],
  ['aiPending', 'עיצובי AI לאישור', Sparkles, '/admin/catalog?status=PENDING_APPROVAL'],
  ['openTasks', 'משימות פתוחות', ListTodo, '/admin/work?tab=tasks'],
  ['incidents', 'תקלות קריטיות', AlertTriangle, '/admin/work'],
];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 21 ? 'ערב טוב' : 'לילה טוב';
}

export default function Dashboard() {
  const [range, setRange] = useState('month');
  const { me } = useAuth();
  const reduced = useReducedMotion();
  const q = useQuery({ queryKey: ['dash', range], queryFn: () => api.get<any>(`/api/admin/dashboard?range=${range}`), placeholderData: keepPreviousData });
  if (q.isLoading) return <DashboardSkeleton />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const f = d.finance;
  const g = d.growth;
  const o = d.operations;
  const t = d.trend ?? {};
  const act = d.charts.activity as any[];
  const anim = { isAnimationActive: !reduced, animationDuration: 900, animationEasing: 'ease-out' as const };
  const maxHost = Math.max(0, ...d.charts.topHosts.map((h: any) => h.count));
  const maxCat = Math.max(0, ...d.charts.topCategories.map((c: any) => c.count));
  return (
    <div className={cx('grid gap-6 transition-opacity', q.isFetching && q.isPlaceholderData && 'opacity-60')} aria-busy={q.isFetching}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[14px] text-ink-500">{greeting()}{me?.name ? `, ${me.name.split(' ')[0]}` : ''}</p>
          <h1 className="text-[28px] sm:text-[34px] leading-tight font-semibold tracking-[-0.025em] text-ink-900 mt-0.5">לוח בקרה</h1>
          <p className="text-[13px] text-ink-500 mt-1 num">{date(d.range.from)} – {date(d.range.to)}{d.range.previousFrom ? <span className="text-ink-400 block sm:inline"><span className="hidden sm:inline"> · </span>השוואה ל-{date(d.range.previousFrom)} – {date(d.range.previousTo)}</span> : null}</p>
        </div>
        <div className="inline-flex rounded-lg bg-white border border-paper-200 p-0.5 shadow-card overflow-x-auto max-w-full" role="group" aria-label="טווח זמן">
          {RANGES.map(([k, l]) => <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)} className={cx('press h-8 px-3 rounded-md text-[13px] whitespace-nowrap transition-colors', range === k ? 'bg-brand-600 text-white font-medium shadow-sm' : 'text-ink-500 hover:text-ink-900 hover:bg-ink-50')}>{l}</button>)}
        </div>
      </header>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 stagger">
        {f
          ? <Kpi featured icon={Wallet} label="הכנסות בתקופה" value={t.revenue?.current ?? f.totalRevenue} format={ils} change={t.revenue?.change} spark={d.charts.series.map((x: any) => x.collected)} to="/admin/finance" />
          : <Kpi featured icon={UserPlus} label="מארחים חדשים" value={g.newHosts} format={num} change={t.newHosts?.change} to="/admin/hosts" />}
        <Kpi icon={UserPlus} label="מצטרפים חדשים" value={g.newJoiners} format={num} change={t.newJoiners?.change} to="/admin/requests"
          bottom={<Compare items={[['בתקופה הנוכחית', t.newJoiners?.current ?? g.newJoiners], ['בתקופה הקודמת', t.newJoiners?.previous]]} />} />
        <Kpi icon={ScanLine} label="סריקות QR" value={t.scans?.current} format={num} change={t.scans?.change} spark={act.map((x) => x.scans)} />
        <Kpi icon={Activity} label="מנויים פעילים" value={g.activeSubscriptions} format={num} foot={f ? `MRR ${ils(f.mrr)}` : undefined} to="/admin/advertisers"
          bottom={<PlanSplit basic={g.byPlan.BASIC ?? 0} plus={g.byPlan.PLUS ?? 0} />} />
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <ChartCard title="פעילות ברשת" subtitle="סריקות, כניסות לכרטיסים ופניות · 7 חודשים" totalLabel="סה״כ ב-7 חודשים" className="lg:col-span-2" data={act} series={ACTIVITY}>
          {(hidden) => (
            <ResponsiveContainer>
              <AreaChart data={act} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <defs>{ACTIVITY.map((x) => <linearGradient key={x.key} id={`g-${x.key}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={x.color} stopOpacity={0.26} /><stop offset="1" stopColor={x.color} stopOpacity={0} /></linearGradient>)}</defs>
                <CartesianGrid stroke={C.grid} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} width={40} allowDecimals={false} />
                <Tooltip cursor={{ stroke: '#c4cad8', strokeWidth: 1, strokeDasharray: '3 3' }} content={<ChartTip series={ACTIVITY} />} />
                {ACTIVITY.filter((x) => !hidden.has(x.key)).map((x) => <Area key={x.key} type="monotone" dataKey={x.key} name={x.name} stroke={x.color} strokeWidth={2.25} fill={`url(#g-${x.key})`} dot={false} activeDot={{ r: 4.5, strokeWidth: 2, stroke: '#fff' }} {...anim} />)}
              </AreaChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <Section title="תפעול" subtitle={<span className="inline-flex items-center gap-1.5"><CalendarClock className="size-3.5" aria-hidden="true" />סבב ההתקנות הבא: {date(o.nextBatch)}</span> as never}>
          <ul className="grid gap-0.5 -mx-2">
            {OPS.map(([k, l, I, to]) => {
              const v = o[k] as number; const alert = k === 'incidents' && v > 0;
              return (
                <li key={k}><Link to={to} className="group flex items-center gap-3 px-2 h-10 rounded-lg hover:bg-ink-50 transition-colors">
                  <span className={cx('size-7 rounded-md grid place-items-center', alert ? 'bg-danger-50 text-danger-600' : 'bg-ink-100/70 text-ink-500 group-hover:text-brand-600 group-hover:bg-brand-100/70')}><I className="size-[15px]" strokeWidth={1.9} aria-hidden="true" /></span>
                  <span className="flex-1 text-[13.5px] text-ink-600 group-hover:text-ink-900">{l}</span>
                  <span className={cx('num font-semibold text-[14px]', alert ? 'text-danger-600' : 'text-ink-900')}>{num(v)}</span>
                </Link></li>
              );
            })}
          </ul>
        </Section>
      </div>

      {f && (
        <>
          <GroupTitle><Banknote className="size-4 text-ink-400" aria-hidden="true" />כספים</GroupTitle>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="MRR" value={ils(f.mrr)} sub={`צפי חודשי: ${ils(f.forecast)}`} />
            <Stat label="חלק החברה" value={ils(f.companyShare)} sub={`עמלות לתשלום: ${ils(f.commissionsPayable)}`} />
            <Stat label="רווח תפעולי" value={ils(f.operatingProfit)} sub={`הוצאות ${ils(f.expenses)}`} tone={f.operatingProfit >= 0 ? 'up' : 'down'} />
            <Stat label="הכנסות בתקופה" value={ils(f.totalRevenue)} sub={`מנויים ${ils(f.subscriptionRevenue)} · הצטרפות ${ils(f.joinRevenue)}`} />
            <Stat label="צפוי לגבייה בתקופה" value={ils(f.expected)} />
            <Stat label="נגבה בפועל" value={ils(f.collected)} sub={f.expected ? `${pct(f.collected / f.expected)} מהצפוי` : undefined} />
            <Link to="/admin/finance?tab=failed" className="rounded-xl"><Stat label="חיובים שנכשלו" value={ils(f.failedAmount)} sub={`${num(f.failedCount)} חיובים`} tone={f.failedCount ? 'down' : undefined} /></Link>
            <Stat label="ממוצע הכנסה למארח" value={ils(g.avgRevenuePerHost ? Math.round(g.avgRevenuePerHost) : null)} />
          </div>
        </>
      )}

      <GroupTitle><Activity className="size-4 text-ink-400" aria-hidden="true" />צמיחה</GroupTitle>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="ביטולים בתקופה" value={num(g.cancellations)} sub={`נטישה ${pct(g.churnRate)}`} tone={g.cancellations ? 'down' : undefined} />
        <Link to="/admin/hosts" className="rounded-xl"><Stat label="מארחים פעילים" value={num(g.activeHosts)} sub={`חדשים בתקופה: ${num(g.newHosts)}`} /></Link>
        <Stat label="ממוצע מנויים למארח" value={g.avgSubsPerHost ? g.avgSubsPerHost.toFixed(1) : '—'} />
        <Stat label="פניות מכרטיסים" value={num(t.clicks?.current)} sub={`כניסות לכרטיסים: ${num(t.visits?.current)}`} />
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {f && (
          <ChartCard title="גבייה חודשית" subtitle="נגבה מול צפוי, ₪ · 12 חודשים" totalLabel="סה״כ ב-12 חודשים" className="lg:col-span-2" data={d.charts.series} series={COLLECTION}>
            {(hidden) => (
              <ResponsiveContainer>
                <BarChart data={d.charts.series} barGap={2} barCategoryGap="28%">
                  <CartesianGrid stroke={C.grid} vertical={false} />
                  <XAxis dataKey="month" {...axis} />
                  <YAxis {...axis} width={50} />
                  <Tooltip cursor={{ fill: 'rgb(87 73 231 / .05)' }} content={<ChartTip series={COLLECTION} />} />
                  {!hidden.has('expected') && <Bar dataKey="expected" name="צפוי" fill={C.ref} radius={[4, 4, 0, 0]} maxBarSize={22} {...anim} />}
                  {!hidden.has('collected') && <Bar dataKey="collected" name="נגבה" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={22} {...anim} />}
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        )}
        <Card className={f ? '' : 'lg:col-span-3'}>
          <div className="font-semibold text-[15px] mb-2">מארחים מובילים</div>
          {d.charts.topHosts.length ? d.charts.topHosts.map((h: any, i: number) => <Meter key={h.hostId} rank={i + 1} label={h.name} value={h.count} max={maxHost} to={`/admin/hosts/${h.hostId}`} />) : <p className="text-sm text-ink-400 py-3">עדיין אין מארחים עם מנויים פעילים</p>}
          <div className="font-semibold text-[15px] mb-2 mt-6">תחומים מובילים</div>
          {d.charts.topCategories.length ? d.charts.topCategories.map((c: any, i: number) => <Meter key={c.categoryId} rank={i + 1} label={c.name} value={c.count} max={maxCat} />) : <p className="text-sm text-ink-400 py-3">אין עדיין נתונים</p>}
        </Card>
      </div>
      {d.definitionsStatus === 'PROPOSED' && <Notice tone="sand">הגדרות המדדים מוצעות וממתינות לאישור החברה ורואה החשבון (החלטה פתוחה). הנתונים מחושבים מנתוני אמת בלבד; אחוזי השינוי משווים לתקופה המקבילה הקודמת.</Notice>}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    // A live status region with a real text name (QA 09): announced once, and the decorative blocks are hidden.
    <div className="grid gap-6" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">טוען את לוח הבקרה…</span>
      <div className="grid gap-2" aria-hidden="true"><div className="skeleton h-4 w-24" /><div className="skeleton h-8 w-48" /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-hidden="true">{[0, 1, 2, 3].map((i) => <div key={i} className="rounded-xl border border-paper-200 bg-white p-5 grid gap-4"><div className="skeleton h-4 w-24" /><div className="skeleton h-8 w-32" /><div className="skeleton h-4 w-40" /></div>)}</div>
      <div className="grid lg:grid-cols-3 gap-6" aria-hidden="true"><div className="lg:col-span-2 rounded-xl border border-paper-200 bg-white p-5"><div className="skeleton h-5 w-40 mb-4" /><div className="skeleton h-64" /></div><div className="rounded-xl border border-paper-200 bg-white p-5 grid gap-3">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton h-8" />)}</div></div>
    </div>
  );
}
