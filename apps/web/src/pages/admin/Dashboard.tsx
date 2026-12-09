// CEO dashboard (spec p.47-48): finance, growth, operations; finance hidden without dashboard.finance.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { date, ils, num, pct } from '../../lib/format';
import { Card, ErrorBox, Loading, Notice, PageHeader, Section, Select, Stat } from '../../ui/kit';

const tip = { contentStyle: { borderRadius: 12, border: '1px solid #ebe7df', direction: 'rtl' as const, fontSize: 13 } };

export default function Dashboard() {
  const [range, setRange] = useState('month');
  const q = useQuery({ queryKey: ['dash', range], queryFn: () => api.get<any>(`/api/admin/dashboard?range=${range}`) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  const f = d.finance;
  const g = d.growth;
  const o = d.operations;
  return (
    <div className="grid gap-6">
      <PageHeader title="לוח בקרה" subtitle={`${date(d.range.from)} – ${date(d.range.to)}`} actions={
        <Select aria-label="טווח זמן" value={range} onChange={(e) => setRange(e.target.value)} className="w-40 h-10">
          <option value="today">היום</option><option value="week">השבוע</option><option value="month">החודש</option><option value="prev_month">חודש קודם</option><option value="quarter">רבעון</option><option value="year">שנה</option>
        </Select>
      } />
      {f && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="הכנסות בתקופה" value={ils(f.totalRevenue)} sub={`מנויים ${ils(f.subscriptionRevenue)} · הצטרפות ${ils(f.joinRevenue)}`} />
            <Stat label="MRR" value={ils(f.mrr)} sub={`צפי חודשי: ${ils(f.forecast)}`} />
            <Stat label="חלק החברה" value={ils(f.companyShare)} sub={`עמלות לתשלום: ${ils(f.commissionsPayable)}`} />
            <Stat label="רווח תפעולי" value={ils(f.operatingProfit)} sub={`הוצאות ${ils(f.expenses)}`} tone={f.operatingProfit >= 0 ? 'up' : 'down'} />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="צפוי לגבייה בתקופה" value={ils(f.expected)} />
            <Stat label="נגבה בפועל" value={ils(f.collected)} sub={f.expected ? `${pct(f.collected / f.expected)} מהצפוי` : undefined} />
            <Link to="/admin/finance?tab=failed"><Stat label="חיובים שנכשלו" value={ils(f.failedAmount)} sub={`${num(f.failedCount)} חיובים`} tone={f.failedCount ? 'down' : undefined} /></Link>
            <Stat label="ממוצע הכנסה למארח" value={ils(g.avgRevenuePerHost ? Math.round(g.avgRevenuePerHost) : null)} />
          </div>
        </>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="מנויים פעילים" value={num(g.activeSubscriptions)} sub={`בסיס ${g.byPlan.BASIC} · פלוס ${g.byPlan.PLUS}`} />
        <Stat label="מצטרפים חדשים" value={num(g.newJoiners)} sub={`ביטולים: ${num(g.cancellations)} · נטישה ${pct(g.churnRate)}`} />
        <Stat label="מארחים פעילים" value={num(g.activeHosts)} sub={`חדשים בתקופה: ${num(g.newHosts)}`} />
        <Stat label="ממוצע מנויים למארח" value={g.avgSubsPerHost ? g.avgSubsPerHost.toFixed(1) : '—'} />
      </div>
      <div className="grid lg:grid-cols-3 gap-6">
        {f && (
          <Section title="גבייה חודשית" subtitle="נגבה מול צפוי (₪)" className="lg:col-span-2">
            <div className="h-72" dir="ltr">
              <ResponsiveContainer>
                <BarChart data={d.charts.series} barGap={2}>
                  <CartesianGrid stroke="#ebe7df" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#8299c0' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#8299c0' }} axisLine={false} tickLine={false} width={50} />
                  <Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="expected" name="צפוי" fill="#d9e1ee" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="collected" name="נגבה" fill="#0f2340" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Section>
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
        <Section title="פעילות סריקות" subtitle="7 חודשים אחרונים" className="lg:col-span-2">
          <div className="h-64" dir="ltr">
            <ResponsiveContainer>
              <LineChart data={d.charts.activity}>
                <CartesianGrid stroke="#ebe7df" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#8299c0' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#8299c0' }} axisLine={false} tickLine={false} width={40} />
                <Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="scans" name="סריקות" stroke="#0f766e" strokeWidth={2.5} dot={false} />
                <Line dataKey="visits" name="כניסות לכרטיס" stroke="#0f2340" strokeWidth={2} dot={false} />
                <Line dataKey="clicks" name="פניות" stroke="#b98a5a" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Section>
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
