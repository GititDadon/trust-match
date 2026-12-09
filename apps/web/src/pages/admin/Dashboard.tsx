// CEO dashboard (spec p.47-48): finance, growth, operations; finance hidden without dashboard.finance.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { C, ChartTip, type Series } from '../../ui/charts';
import { date, ils, num, pct } from '../../lib/format';
import { Card, ErrorBox, Loading, Notice, PageHeader, Section, Select, Stat, cx } from '../../ui/kit';

/** Legend that also toggles a series (keyboard accessible). Colour follows the series, never its position. */
function Legend({ series, hidden, toggle }: { series: Series[]; hidden: Set<string>; toggle: (k: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="סדרות בגרף">
      {series.map((s) => (
        <button key={s.key} type="button" aria-pressed={!hidden.has(s.key)} onClick={() => toggle(s.key)} className={cx('inline-flex items-center gap-2 h-8 px-2.5 rounded-lg text-xs border transition', hidden.has(s.key) ? 'border-sand-200 text-navy-400 bg-sand-50' : 'border-sand-300 text-navy-700 bg-white hover:border-navy-300')}>
          <span aria-hidden="true" className={cx(s.kind === 'line' ? 'w-3.5 h-[3px] rounded-full' : 'size-2.5 rounded-[3px]', hidden.has(s.key) && 'opacity-30')} style={{ background: s.color }} />{s.name}
        </button>
      ))}
    </div>
  );
}
/** Chart card with a chart/table switch, so every value is reachable without hovering. */
function ChartCard({ title, subtitle, series, data, className, children }: { title: string; subtitle: string; series: Series[]; data: any[]; className?: string; children: (hidden: Set<string>) => ReactNode }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setHidden((h) => { const n = new Set(h); if (n.has(k)) n.delete(k); else if (n.size < series.length - 1) n.add(k); return n; });
  return (
    <Section title={title} subtitle={subtitle} className={className} actions={
      <div className="inline-flex rounded-lg bg-sand-100 p-0.5 text-xs" role="group" aria-label="תצוגה">
        {(['chart', 'table'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cx('h-7 px-3 rounded-md transition', view === v ? 'bg-white shadow-sm text-navy-800 font-medium' : 'text-navy-500 hover:text-navy-800')}>{v === 'chart' ? 'גרף' : 'טבלה'}</button>)}
      </div>
    }>
      {view === 'chart' ? (
        <>
          <Legend series={series} hidden={hidden} toggle={toggle} />
          <div className="h-64 mt-3" dir="ltr">{children(hidden)}</div>
        </>
      ) : (
        <div className="overflow-x-auto -mx-5"><table className="w-full text-sm"><caption className="sr-only">{title}</caption>
          <thead><tr className="text-xs text-navy-500 border-b border-sand-200"><th scope="col" className="text-right font-medium px-5 py-2">חודש</th>{series.map((s) => <th key={s.key} scope="col" className="text-left font-medium px-5 py-2">{s.name}</th>)}</tr></thead>
          <tbody>{data.map((r) => <tr key={r.month} className="border-b border-sand-100 last:border-0"><th scope="row" className="text-right font-normal px-5 py-2 num">{r.month}</th>{series.map((s) => <td key={s.key} className="text-left px-5 py-2 num">{s.fmt(r[s.key] ?? 0)}</td>)}</tr>)}</tbody>
        </table></div>
      )}
    </Section>
  );
}
const axis = { tick: { fontSize: 11, fill: C.axis }, axisLine: false, tickLine: false } as const;
function GroupTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-xs font-semibold tracking-wide text-navy-500 -mb-2">{children}</h2>;
}

const ACTIVITY: Series[] = [
  { key: 'scans', name: 'סריקות', color: C.s1, fmt: (v) => num(v), kind: 'line' },
  { key: 'visits', name: 'כניסות לכרטיס', color: C.s2, fmt: (v) => num(v), kind: 'line' },
  { key: 'clicks', name: 'פניות', color: C.s3, fmt: (v) => num(v), kind: 'line' },
];

export default function Dashboard() {
  const [range, setRange] = useState('month');
  const q = useQuery({ queryKey: ['dash', range], queryFn: () => api.get<any>(`/api/admin/dashboard?range=${range}`), placeholderData: keepPreviousData });
  if (q.isLoading) return <Loading variant="page" />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const f = d.finance;
  const g = d.growth;
  const o = d.operations;
  return (
    <div className={cx('grid gap-6 transition-opacity', q.isFetching && q.isPlaceholderData && 'opacity-60')} aria-busy={q.isFetching}>
      <PageHeader title="לוח בקרה" subtitle={`${date(d.range.from)} – ${date(d.range.to)}`} actions={
        <Select aria-label="טווח זמן" value={range} onChange={(e) => setRange(e.target.value)} className="w-40 h-10">
          <option value="today">היום</option><option value="week">השבוע</option><option value="month">החודש</option><option value="prev_month">חודש קודם</option><option value="quarter">רבעון</option><option value="year">שנה</option>
        </Select>
      } />
      {f && (
        <>
          <GroupTitle>כספים</GroupTitle>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="הכנסות בתקופה" value={ils(f.totalRevenue)} sub={`מנויים ${ils(f.subscriptionRevenue)} · הצטרפות ${ils(f.joinRevenue)}`} />
            <Stat label="MRR" value={ils(f.mrr)} sub={`צפי חודשי: ${ils(f.forecast)}`} />
            <Stat label="חלק החברה" value={ils(f.companyShare)} sub={`עמלות לתשלום: ${ils(f.commissionsPayable)}`} />
            <Stat label="רווח תפעולי" value={ils(f.operatingProfit)} sub={`הוצאות ${ils(f.expenses)}`} tone={f.operatingProfit >= 0 ? 'up' : 'down'} />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="צפוי לגבייה בתקופה" value={ils(f.expected)} />
            <Stat label="נגבה בפועל" value={ils(f.collected)} sub={f.expected ? `${pct(f.collected / f.expected)} מהצפוי` : undefined} />
            <Link to="/admin/finance?tab=failed" className="rounded-2xl"><Stat label="חיובים שנכשלו" value={ils(f.failedAmount)} sub={`${num(f.failedCount)} חיובים`} tone={f.failedCount ? 'down' : undefined} /></Link>
            <Stat label="ממוצע הכנסה למארח" value={ils(g.avgRevenuePerHost ? Math.round(g.avgRevenuePerHost) : null)} />
          </div>
        </>
      )}
      <GroupTitle>צמיחה</GroupTitle>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="מנויים פעילים" value={num(g.activeSubscriptions)} sub={`בסיס ${g.byPlan.BASIC} · פלוס ${g.byPlan.PLUS}`} />
        <Stat label="מצטרפים חדשים" value={num(g.newJoiners)} sub={`ביטולים: ${num(g.cancellations)} · נטישה ${pct(g.churnRate)}`} />
        <Link to="/admin/hosts" className="rounded-2xl"><Stat label="מארחים פעילים" value={num(g.activeHosts)} sub={`חדשים בתקופה: ${num(g.newHosts)}`} /></Link>
        <Stat label="ממוצע מנויים למארח" value={g.avgSubsPerHost ? g.avgSubsPerHost.toFixed(1) : '—'} />
      </div>
      <div className="grid lg:grid-cols-3 gap-6">
        {f && (
          <ChartCard title="גבייה חודשית" subtitle="נגבה מול צפוי, ₪ (נתוני אמת)" className="lg:col-span-2" data={d.charts.series}
            series={[{ key: 'expected', name: 'צפוי', color: C.ref, fmt: (v) => ils(v * 100), kind: 'ref' }, { key: 'collected', name: 'נגבה', color: C.s1, fmt: (v) => ils(v * 100), kind: 'bar' }]}>
            {(hidden) => (
              <ResponsiveContainer>
                <BarChart data={d.charts.series} barGap={2} barCategoryGap="28%">
                  <CartesianGrid stroke={C.grid} vertical={false} />
                  <XAxis dataKey="month" {...axis} />
                  <YAxis {...axis} width={50} />
                  <Tooltip cursor={{ fill: 'rgb(15 35 64 / .04)' }} content={<ChartTip series={[{ key: 'expected', name: 'צפוי', color: C.ref, fmt: (v) => ils(v * 100), kind: 'ref' }, { key: 'collected', name: 'נגבה', color: C.s1, fmt: (v) => ils(v * 100), kind: 'bar' }]} />} />
                  {!hidden.has('expected') && <Bar dataKey="expected" name="צפוי" fill={C.ref} radius={[4, 4, 0, 0]} maxBarSize={22} />}
                  {!hidden.has('collected') && <Bar dataKey="collected" name="נגבה" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={22} />}
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        )}
        <Section title="תפעול" className={f ? '' : 'lg:col-span-3'}>
          <div className="grid gap-2.5 text-sm">
            {[
              ['גלופות פעילות', o.activePlaques, '/admin/plaques?route=ACTIVE'],
              ['ממתינות להתקנה', o.pendingInstall, '/admin/installations'],
              ['בייצור', o.inProduction, '/admin/inventory'],
              ['במלאי', o.inStock, '/admin/inventory'],
              ['ממתינות לאיסוף', o.pendingCollection, '/admin/plaques?physical=PENDING_COLLECTION'],
              ['אישורים ממתינים', o.pendingApprovals, '/admin/work?tab=approvals'],
              ['עיצובי AI לאישור', o.aiPending, '/admin/catalog?status=PENDING_APPROVAL'],
              ['משימות פתוחות', o.openTasks, '/admin/work?tab=tasks'],
              ['תקלות קריטיות', o.incidents, '/admin/work'],
            ].map(([l, v, to]) => (
              <Link key={l as string} to={to as string} className="flex justify-between items-center py-1.5 border-b border-sand-100 last:border-0 hover:text-teal-700"><span className="text-navy-500">{l}</span><span className="font-semibold num">{num(v as number)}</span></Link>
            ))}
            <div className="flex justify-between pt-2"><span className="text-navy-500">סבב ההתקנות הבא</span><span className="font-medium">{date(o.nextBatch)}</span></div>
          </div>
        </Section>
      </div>
      <div className="grid lg:grid-cols-3 gap-6">
        <ChartCard title="פעילות סריקות" subtitle="7 חודשים אחרונים" className="lg:col-span-2" data={d.charts.activity} series={ACTIVITY}>
          {(hidden) => (
            <ResponsiveContainer>
              <LineChart data={d.charts.activity} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={C.grid} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} width={40} allowDecimals={false} />
                <Tooltip cursor={{ stroke: '#8299c0', strokeWidth: 1, strokeDasharray: '3 3' }} content={<ChartTip series={ACTIVITY} />} />
                {ACTIVITY.filter((x) => !hidden.has(x.key)).map((x) => <Line key={x.key} dataKey={x.key} name={x.name} stroke={x.color} strokeWidth={2} dot={false} activeDot={{ r: 4.5, strokeWidth: 2, stroke: '#fff' }} isAnimationActive={false} />)}
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <Card>
          <div className="font-semibold mb-3">מארחים מובילים</div>
          {d.charts.topHosts.map((h: any, i: number) => <Link key={h.hostId} to={`/admin/hosts/${h.hostId}`} className="flex justify-between py-1.5 text-sm hover:text-teal-700"><span><span className="text-navy-400 num me-2">{i + 1}</span>{h.name}</span><span className="num font-medium">{h.count}</span></Link>)}
          <div className="font-semibold mb-3 mt-5">תחומים מובילים</div>
          {d.charts.topCategories.map((c: any, i: number) => <div key={c.categoryId} className="flex justify-between py-1.5 text-sm"><span><span className="text-navy-400 num me-2">{i + 1}</span>{c.name}</span><span className="num font-medium">{c.count}</span></div>)}
        </Card>
      </div>
      {d.definitionsStatus === 'PROPOSED' && <Notice tone="sand">הגדרות המדדים מוצעות וממתינות לאישור החברה ורואה החשבון (החלטה פתוחה). הנתונים מחושבים מנתוני אמת בלבד.</Notice>}
    </div>
  );
}
