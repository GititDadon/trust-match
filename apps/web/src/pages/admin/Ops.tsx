// Plaques & QR routing, inventory & production orders, installation batches, and the installer mobile app.
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, dateTime, ils, num, phone, PHYSICAL, ROUTE, TASK_KIND, TASK_STATUS } from '../../lib/format';
import { Badge, Button, Card, ErrorBox, Field, Input, KV, Loading, Logo, Modal, Notice, PageHeader, Section, Select, Stat, StatusBadge, Table, Tabs, Textarea, cx, useReasonDialog, useToast } from '../../ui/kit';
import { Pager } from './Hosts';
import { History } from './common';

export function PlaquesList() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [add, setAdd] = useState(false);
  const f = { q: sp.get('q') ?? '', physical: sp.get('physical') ?? '', route: sp.get('route') ?? '', kind: sp.get('kind') ?? '', page: sp.get('page') ?? '1' };
  const q = useQuery({ queryKey: ['plaques', f], queryFn: () => api.get<any>(`/api/admin/plaques${qs(f)}`) });
  const upd = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n); };
  return (
    <div>
      <PageHeader title="גלופות ו-QR" subtitle="כל גלופה עם קוד קבוע; היעד נקבע בשרת לפי מצב המנוי" actions={<>
        {can('data.export') && <Button variant="secondary" onClick={() => window.open(`/api/admin/plaques${qs({ ...f, export: 1 })}`)}>ייצוא CSV</Button>}
        {can('plaques.write') && <Button onClick={() => setAdd(true)}>+ הוספה למלאי</Button>}
      </>} />
      <Card>
        <div className="flex flex-wrap gap-2 mb-4">
          <Input placeholder="קוד גלופה" defaultValue={f.q} onKeyDown={(e) => e.key === 'Enter' && upd('q', (e.target as HTMLInputElement).value)} className="max-w-[180px] h-10 ltr text-right" />
          <Select value={f.physical} onChange={(e) => upd('physical', e.target.value)} className="w-44 h-10"><option value="">כל המצבים הפיזיים</option>{Object.entries(PHYSICAL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Select value={f.route} onChange={(e) => upd('route', e.target.value)} className="w-44 h-10"><option value="">כל מצבי הניתוב</option>{Object.entries(ROUTE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
          <Select value={f.kind} onChange={(e) => upd('kind', e.target.value)} className="w-36 h-10"><option value="">כל הסוגים</option><option value="AD">פרסום</option><option value="JOIN">הצטרפות</option></Select>
        </div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <>
            <Table pageSize={Infinity} rows={q.data.rows} onRow={(r: any) => nav(`/admin/plaques/${r.id}`)} cols={[
              { key: 'code', label: 'קוד', sort: (r: any) => r.code, render: (r: any) => <span className="num font-medium">{r.code}</span> },
              { key: 'kind', label: 'סוג', render: (r: any) => r.kind === 'JOIN' ? <Badge tone="teal">הצטרפות</Badge> : r.category },
              { key: 'phys', label: 'מצב פיזי', sort: (r: any) => PHYSICAL[r.physicalStatus], render: (r: any) => PHYSICAL[r.physicalStatus] },
              { key: 'route', label: 'ניתוב', render: (r: any) => <span className="flex items-center gap-1"><StatusBadge map={ROUTE} value={r.routeStatus} />{r.overrideUrl && <Badge tone="amber">עקיפה</Badge>}</span> },
              { key: 'adv', label: 'מפרסם', sort: (r: any) => r.advertiser, render: (r: any) => r.advertiser ?? '—' },
              { key: 'host', label: 'מארח', sort: (r: any) => r.host, render: (r: any) => r.host ?? '—' },
              { key: 'inst', label: 'הותקנה', className: 'hidden lg:table-cell', sort: (r: any) => r.installedAt, render: (r: any) => date(r.installedAt) },
            ]} />
            <Pager total={q.data.total} page={Number(f.page)} size={q.data.pageSize} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); }} />
          </>
        )}
      </Card>
      <AddStock open={add} onClose={() => setAdd(false)} />
    </div>
  );
}
function AddStock({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const cats = useQuery({ queryKey: ['cats-admin'], queryFn: () => api.get<any[]>('/api/admin/categories?status=APPROVED'), enabled: open });
  const [f, setF] = useState({ categoryId: '', qty: '10', supplier: '' });
  const m = useMutation({ mutationFn: () => api.post<any>('/api/admin/plaques', { categoryId: f.categoryId, qty: Number(f.qty), supplier: f.supplier || undefined }), onSuccess: (r) => { toast.ok(`נוספו ${r.created} גלופות`); qc.invalidateQueries(); onClose(); }, onError: toast.err });
  return (
    <Modal open={open} onClose={onClose} title="הוספת גלופות למלאי" footer={<Button loading={m.isPending} disabled={!f.categoryId} onClick={() => m.mutate()}>הוספה</Button>}>
      <div className="grid gap-3">
        <Field label="תחום (מאושר לייצור)"><Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">בחירה…</option>{cats.data?.filter((c) => c.productionApproved).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="כמות"><Input type="number" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="ספק"><Input value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export function PlaqueDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const reason = useReasonDialog();
  const [override, setOverride] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'events' | 'history'>('overview');
  const q = useQuery({ queryKey: ['plaque', id], queryFn: () => api.get<any>(`/api/admin/plaques/${id}`) });
  const post = (path: string, body?: any) => api.post(`/api/admin/plaques/${id}/${path}`, body).then(() => { toast.ok('בוצע'); qc.invalidateQueries({ queryKey: ['plaque', id] }); });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { plaque: p, url, scans30, lastScanAt, installPhotoUrl } = q.data;
  const r = p.route;
  const a = p.assignments.find((x: any) => !x.endedAt);
  const phys = (action: string, label: string, danger?: boolean) => <Button key={action} size="sm" variant={danger ? 'danger' : 'secondary'} onClick={() => reason.ask({ title: label, label: 'סיבה / הערה', confirm: label, danger, run: (x) => post('physical', { action, reason: x }) })}>{label}</Button>;
  return (
    <div className="grid gap-5">
      <PageHeader back="/admin/plaques" title={<span className="flex items-center gap-3 num">{p.code} <StatusBadge map={ROUTE} value={r?.status} /></span>} subtitle={`${p.kind === 'JOIN' ? 'גלופת הצטרפות' : p.category?.name ?? ''} · מס׳ סידורי ${p.serial} · ${PHYSICAL[p.physicalStatus]}`} />
      <div className="grid lg:grid-cols-[280px_1fr] gap-5 items-start">
        <Card className="text-center">
          <img src={`/api/admin/plaques/${id}/qr.svg`} alt="QR" className="w-full max-w-56 mx-auto bg-white rounded-xl border border-sand-200 p-2" />
          <div className="ltr text-xs text-navy-500 break-all mt-3">{url}</div>
          <div className="flex justify-center gap-4 mt-3 text-sm">
            <a className="text-teal-700 underline" href={`/api/admin/plaques/${id}/qr.svg?download=1`}>הורדת SVG לדפוס</a>
            {r?.code && <a className="text-teal-700 underline" href={`/q/${r.code}`} target="_blank" rel="noreferrer">בדיקת סריקה ↗</a>}
          </div>
          <div className="grid grid-cols-2 gap-2 mt-4 text-sm"><div className="bg-sand-50 rounded-xl p-2"><div className="text-navy-400 text-xs">סריקות 30 יום</div><div className="font-semibold num">{num(scans30)}</div></div><div className="bg-sand-50 rounded-xl p-2"><div className="text-navy-400 text-xs">סריקה אחרונה</div><div className="font-medium text-xs">{dateTime(lastScanAt)}</div></div></div>
        </Card>
        <div className="grid gap-5">
          <Tabs value={tab} onChange={setTab} tabs={[{ key: 'overview', label: 'פרטים ופעולות' }, { key: 'events', label: 'אירועי סטטוס', count: p.statusEvents.length }, { key: 'history', label: 'יומן' }]} />
          {tab === 'overview' && (
            <>
              <div className="grid md:grid-cols-2 gap-5">
                <Section title="שיוך נוכחי">
                  {a ? <KV items={[['מפרסם', <Link className="underline" to={`/admin/advertisers/${a.advertiserId}`}>{a.advertiser.fullName}</Link>], ['מארח', <Link className="underline" to={`/admin/hosts/${a.hostId}`}>{a.host.businessName}</Link>], ['מאז', date(a.startedAt)]]} />
                    : p.joinHost ? <KV items={[['מארח', <Link className="underline" to={`/admin/hosts/${p.joinHostId}`}>{p.joinHost.businessName}</Link>]]} /> : <div className="text-sm text-navy-400">לא משויכת</div>}
                </Section>
                <Section title="ניתוב QR">
                  <KV items={[['מצב', <StatusBadge map={ROUTE} value={r?.status} />], ['עקיפת יעד', r?.overrideUrl ? <span className="ltr text-xs break-all">{r.overrideUrl}</span> : '—'], ['סיבת השבתה', r?.disabledReason]]} />
                  {can('plaques.write') && <div className="flex flex-wrap gap-2 mt-4">
                    {['ACTIVE', 'ASSIGNED_PENDING'].includes(r?.status) && <Button size="sm" variant="secondary" onClick={() => reason.ask({ title: 'השבתה זמנית', label: 'סיבה', confirm: 'השבתה', run: (x) => post('disable', { permanent: false, reason: x }) })}>השבתה זמנית</Button>}
                    {r?.status === 'TEMP_DISABLED' && <Button size="sm" onClick={() => post('enable').catch(toast.err)}>הפעלה מחדש</Button>}
                    {r?.status !== 'PERM_DISABLED' && <Button size="sm" variant="danger" onClick={() => reason.ask({ title: 'השבתה לצמיתות', label: 'סיבה (בלתי הפיך)', confirm: 'השבתה לצמיתות', danger: true, run: (x) => post('disable', { permanent: true, reason: x }) })}>השבתה לצמיתות</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setOverride(r?.overrideUrl ?? '')}>עקיפת יעד</Button>
                  </div>}
                </Section>
              </div>
              <Section title="מצב פיזי" subtitle={PHYSICAL[p.physicalStatus]}>
                <KV items={[['ספק', p.supplier], ['הזמנת ייצור', p.productionOrder?.number], ['התקבלה', date(p.receivedAt)], ['שובצה', date(p.scheduledAt)], ['הותקנה', date(p.installedAt)], ['נאספה', date(p.collectedAt)], ['מצב', p.condition]]} />
                {installPhotoUrl && <img src={installPhotoUrl} alt="תמונת התקנה" className="mt-3 max-h-48 rounded-xl border border-sand-200" />}
                {can('plaques.write') && <div className="flex flex-wrap gap-2 mt-4">
                  {p.physicalStatus === 'IN_PRODUCTION' && phys('receive', 'סימון התקבלה')}
                  {p.physicalStatus === 'INSTALLED' && phys('request_collection', 'בקשת איסוף')}
                  {p.physicalStatus === 'PENDING_COLLECTION' && phys('collected', 'סימון נאספה')}
                  {p.physicalStatus === 'COLLECTED' && phys('inspect', 'העברה לבדיקה')}
                  {p.physicalStatus === 'INSPECTION' && phys('return_to_stock', 'החזרה למלאי')}
                  {!['DAMAGED', 'LOST', 'RETIRED'].includes(p.physicalStatus) && phys('mark_damaged', 'סימון פגומה', true)}
                  {!['LOST', 'RETIRED'].includes(p.physicalStatus) && phys('mark_lost', 'סימון אבדה', true)}
                  {['DAMAGED', 'INSTALLED'].includes(p.physicalStatus) && a && <Button size="sm" variant="secondary" onClick={() => post('replace').catch(toast.err)}>החלפת גלופה</Button>}
                  {['DAMAGED', 'COLLECTED', 'INSPECTION'].includes(p.physicalStatus) && phys('retire', 'הוצאה משימוש', true)}
                </div>}
              </Section>
              <Section title="היסטוריית שיוכים">
                <Table dense rows={p.assignments} cols={[{ key: 'adv', label: 'מפרסם', render: (x: any) => x.advertiser.fullName }, { key: 'host', label: 'מארח', render: (x: any) => x.host.businessName }, { key: 'from', label: 'תקופה', render: (x: any) => `${date(x.startedAt)} – ${x.endedAt ? date(x.endedAt) : 'היום'}` }, { key: 'end', label: 'סיבת סיום', render: (x: any) => x.endReason ?? '—' }]} />
              </Section>
            </>
          )}
          {tab === 'events' && <Card><Table dense rows={p.statusEvents} cols={[{ key: 'at', label: 'זמן', render: (e: any) => dateTime(e.at) }, { key: 'axis', label: 'ציר', render: (e: any) => e.axis === 'PHYSICAL' ? 'פיזי' : 'ניתוב' }, { key: 'from', label: 'מ-', render: (e: any) => e.fromStatus ?? '—' }, { key: 'to', label: 'ל-', render: (e: any) => e.toStatus }, { key: 'reason', label: 'סיבה', render: (e: any) => e.reason ?? '—' }]} /></Card>}
          {tab === 'history' && <History type="Plaque" id={id!} />}
        </div>
      </div>
      <Modal open={override !== null} onClose={() => setOverride(null)} title="עקיפת יעד QR" footer={<><Button onClick={() => post('override', { url: override || null }).then(() => setOverride(null), toast.err)}>{override ? 'שמירה' : 'הסרת עקיפה'}</Button><Button variant="ghost" onClick={() => setOverride(null)}>ביטול</Button></>}>
        <Field label="כתובת יעד (https בלבד)" hint="ריק = הסרת העקיפה. עקיפה גוברת על הניתוב הרגיל ונרשמת ביומן."><Input value={override ?? ''} onChange={(e) => setOverride(e.target.value)} className="ltr" placeholder="https://" /></Field>
      </Modal>
      {reason.dialog}
    </div>
  );
}

// ───── Inventory & production ─────
export function Inventory() {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const [order, setOrder] = useState<Record<string, number>>({});
  const [delay, setDelay] = useState<any>(null);
  const q = useQuery({ queryKey: ['inventory'], queryFn: () => api.get<any>('/api/admin/inventory') });
  const create = useMutation({ mutationFn: () => api.post('/api/admin/production-orders', { items: Object.entries(order).filter(([, v]) => v > 0).map(([categoryId, qty]) => ({ categoryId, qty })) }), onSuccess: () => { toast.ok('נוסף לטיוטת הזמנת הייצור'); setOrder({}); qc.invalidateQueries({ queryKey: ['inventory'] }); }, onError: toast.err });
  const act = (id: string, a: string, body?: any) => api.post(`/api/admin/production-orders/${id}/${a}`, body).then(() => { toast.ok('בוצע'); qc.invalidateQueries({ queryKey: ['inventory'] }); }, toast.err);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  const O_STATUS: Record<string, any> = { DRAFT: ['טיוטה', 'gray'], PENDING_APPROVAL: ['ממתין לאישור עלות', 'amber'], SENT: ['נשלח לספק', 'blue'], PARTIALLY_RECEIVED: ['התקבל חלקית', 'blue'], RECEIVED: ['התקבל', 'green'], DELAYED: ['מתעכב', 'red'], CANCELLED: ['בוטל', 'gray'] };
  return (
    <div className="grid gap-5">
      <PageHeader title="מלאי וייצור" subtitle="ביקוש = מנויים ששילמו וממתינים לגלופה. הזמנת ייצור נשלחת לספק רק לאחר אישור עלות." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="זמינות במלאי" value={num(d.totals.available)} /><Stat label="בייצור" value={num(d.totals.inProduction)} /><Stat label="ביקוש פתוח" value={num(d.rows.reduce((n: number, r: any) => n + r.demand, 0))} /><Stat label="ממתינות לאיסוף / בבדיקה" value={`${num(d.totals.pendingCollection)} / ${num(d.totals.inspection)}`} />
      </div>
      <Section title="מלאי לפי תחום" actions={can('plaques.write') && Object.values(order).some((v) => v > 0) && <Button loading={create.isPending} onClick={() => create.mutate()}>הוספה להזמנת ייצור</Button>}>
        <Table dense rows={d.rows.map((r: any) => ({ ...r, id: r.categoryId }))} cols={[
          { key: 'name', label: 'תחום', render: (r: any) => <span className="flex items-center gap-2">{r.name}{r.isNew && <Badge tone="teal">חדש</Badge>}{!r.productionApproved && <Badge tone="amber">טרם אושר לייצור</Badge>}</span> },
          { key: 'inStock', label: 'במלאי', sort: (r: any) => r.inStock, render: (r: any) => <span className="num">{r.inStock}</span> },
          { key: 'inProduction', label: 'בייצור', render: (r: any) => <span className="num">{r.inProduction}</span> },
          { key: 'demand', label: 'ביקוש', sort: (r: any) => r.demand, render: (r: any) => <span className="num">{r.demand}</span> },
          { key: 'gap', label: 'פער', sort: (r: any) => r.gap, render: (r: any) => r.gap < 0 ? <Badge tone="red">{-r.gap} חסרות</Badge> : <span className="text-navy-400 num">+{r.gap}</span> },
          { key: 'order', label: 'להזמנה', render: (r: any) => can('plaques.write') && r.productionApproved && <Input type="number" min={0} className="h-8 w-20" value={order[r.categoryId] ?? ''} placeholder={r.gap < 0 ? String(-r.gap) : '0'} onChange={(e) => setOrder({ ...order, [r.categoryId]: Number(e.target.value) })} /> },
        ]} />
      </Section>
      <Section title="הזמנות ייצור">
        <Table rows={d.orders} cols={[
          { key: 'number', label: 'מספר', render: (o: any) => <span className="num font-medium">{o.number}</span> },
          { key: 'supplier', label: 'ספק' },
          { key: 'items', label: 'פריטים', render: (o: any) => <span className="text-xs">{o.items.map((i: any) => `${i.name} ×${i.qty}`).join(', ') || `${o._count.plaques} גלופות`}</span> },
          { key: 'cost', label: 'עלות משוערת', render: (o: any) => <span className="num">{ils(o.estimatedCost)}</span> },
          { key: 'status', label: 'סטטוס', render: (o: any) => <Badge tone={O_STATUS[o.status]?.[1]}>{O_STATUS[o.status]?.[0] ?? o.status}</Badge> },
          { key: 'expected', label: 'צפי', render: (o: any) => date(o.expectedAt) },
          { key: 'act', label: '', render: (o: any) => can('plaques.write') && <div className="flex gap-1 flex-wrap">
            {o.status === 'DRAFT' && <Button size="sm" onClick={() => act(o.id, 'submit')}>שליחה לאישור עלות</Button>}
            {['SENT', 'DELAYED', 'PARTIALLY_RECEIVED'].includes(o.status) && <Button size="sm" variant="secondary" onClick={() => act(o.id, 'receive')}>קבלת סחורה</Button>}
            {['SENT', 'PARTIALLY_RECEIVED'].includes(o.status) && <Button size="sm" variant="ghost" onClick={() => setDelay(o)}>עיכוב</Button>}
            {o._count.plaques > 0 && <Button size="sm" variant="ghost" onClick={() => window.open(`/api/admin/production-orders/${o.id}/file`)}>קובץ לספק</Button>}
          </div> },
        ]} />
      </Section>
      <Modal open={!!delay} onClose={() => setDelay(null)} title="עדכון עיכוב בייצור" footer={<Button onClick={() => act(delay.id, 'delay', { expectedAt: delay.date }).then(() => setDelay(null))}>עדכון והודעה ללקוחות</Button>}>
        <Field label="צפי הגעה חדש"><Input type="date" value={delay?.date ?? ''} onChange={(e) => setDelay({ ...delay, date: e.target.value })} /></Field>
      </Modal>
    </div>
  );
}

// ───── Installations ─────
export function Installations() {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const reason = useReasonDialog();
  const q = useQuery({ queryKey: ['installations'], queryFn: () => api.get<any>('/api/admin/installations') });
  const [sel, setSel] = useState<string[]>([]);
  const [inst, setInst] = useState('');
  const [move, setMove] = useState<any>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['installations'] });
  const post = (path: string, body?: any) => api.post(`/api/admin/installations/${path}`, body).then(() => { toast.ok('בוצע'); refresh(); }, toast.err);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { batches, installers, unbatched } = q.data;
  const upcoming = batches.filter((b: any) => b.status !== 'CLOSED');
  return (
    <div className="grid gap-5">
      <PageHeader title="סבבי התקנות" subtitle="התקנות מתבצעות ב-1 וב-15 לחודש. הפעלת מנוי רק לאחר אישור סופי של ההתקנה." actions={can('installations.write') && sel.length > 0 && <div className="flex gap-2"><Select value={inst} onChange={(e) => setInst(e.target.value)} className="h-10 w-44"><option value="">בחירת מתקין…</option>{installers.map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select><Button disabled={!inst} onClick={() => post('assign', { taskIds: sel, installerId: inst }).then(() => setSel([]))}>שיבוץ {sel.length} משימות</Button></div>} />
      {unbatched.length > 0 && <Notice tone="amber">{unbatched.length} משימות ללא סבב משובץ.</Notice>}
      {upcoming.map((b: any) => {
        const open = b.tasks.filter((t: any) => !['APPROVED', 'CANCELLED', 'RESCHEDULED'].includes(t.status)).length;
        return (
          <Section key={b.id} title={<span className="flex items-center gap-3">סבב {date(b.date)} <Badge>{b.tasks.length}/{b.capacity}</Badge>{open === 0 && b.tasks.length > 0 && <Badge tone="green">הושלם</Badge>}</span>} actions={<>
            <Button size="sm" variant="ghost" onClick={() => window.open(`/api/admin/installations/batches/${b.id}/print`)}>הדפסת רשימה</Button>
            {can('installations.write') && <Button size="sm" variant="secondary" disabled={open > 0} onClick={() => post(`batches/${b.id}/close`)}>סגירת סבב</Button>}
          </>}>
            <Table dense rows={b.tasks} empty="אין משימות בסבב" cols={[
              { key: 'sel', label: '', className: 'w-8', render: (t: any) => ['PLANNED', 'ASSIGNED'].includes(t.status) && <input type="checkbox" aria-label="בחירת שורה" className="accent-teal-600" checked={sel.includes(t.id)} onChange={(e) => setSel(e.target.checked ? [...sel, t.id] : sel.filter((x) => x !== t.id))} /> },
              { key: 'host', label: 'מארח', render: (t: any) => <div><Link className="font-medium hover:text-teal-700" to={`/admin/hosts/${t.hostId}`}>{t.host.businessName}</Link><div className="text-xs text-navy-400">{t.host.address}, {t.host.city}</div></div> },
              { key: 'kind', label: 'סוג', render: (t: any) => TASK_KIND[t.kind] },
              { key: 'plaque', label: 'גלופה', render: (t: any) => <Link className="num underline text-xs" to={`/admin/plaques/${t.plaqueId}`}>{t.plaque.code}</Link> },
              { key: 'cat', label: 'תחום', render: (t: any) => t.plaque.category?.name ?? '—' },
              { key: 'inst', label: 'מתקין', render: (t: any) => t.installer?.name ?? '—' },
              { key: 'status', label: 'סטטוס', render: (t: any) => <StatusBadge map={TASK_STATUS} value={t.status} /> },
              { key: 'act', label: '', render: (t: any) => can('installations.write') && <div className="flex gap-1">
                {['PLANNED', 'ASSIGNED'].includes(t.status) && <Button size="sm" variant="ghost" onClick={() => setMove({ id: t.id, date: '' })}>העברה</Button>}
                {['PLANNED', 'ASSIGNED'].includes(t.status) && <Button size="sm" variant="ghost" onClick={() => reason.ask({ title: 'לא בוצע', label: 'סיבה (המשימה תשובץ לסבב הבא והלקוח יעודכן)', confirm: 'עדכון', run: (x) => api.post(`/api/admin/installations/tasks/${t.id}/not-done`, { reason: x }).then(refresh) })}>לא בוצע</Button>}
                {t.status === 'DONE_PENDING_APPROVAL' && <Link to="/admin/work?tab=approvals" className="text-xs text-teal-700 underline">לאישור</Link>}
              </div> },
            ]} />
          </Section>
        );
      })}
      {!upcoming.length && <Card><div className="text-center py-10 text-navy-400">אין סבבים פתוחים</div></Card>}
      <Modal open={!!move} onClose={() => setMove(null)} title="העברת משימה לסבב אחר" footer={<Button disabled={!move?.date} onClick={() => post(`tasks/${move.id}/move`, { date: move.date }).then(() => setMove(null))}>העברה</Button>}>
        <Field label="תאריך סבב (1 או 15 לחודש)"><Input type="date" value={move?.date ?? ''} onChange={(e) => setMove({ ...move, date: e.target.value })} /></Field>
      </Modal>
      {reason.dialog}
    </div>
  );
}

// ───── Installer mobile app (/installer) — only own tasks ─────
export function InstallerApp() {
  const { me, loading, logout } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const reason = useReasonDialog();
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['my-tasks'], queryFn: () => api.get<any[]>('/api/installer/tasks'), enabled: !!me?.permissions.includes('installations.own') });
  if (loading) return <Loading />;
  if (!me || me.kind !== 'STAFF') return <Navigate to="/staff" replace />;
  if (me.requires2fa && !me.mfaPassed) return <Navigate to="/staff" replace />;
  const done = async (t: any, file: File) => {
    setBusy(t.id);
    try {
      const fd = new FormData(); fd.append('photo', file);
      const r = await api.upload<{ fileId: string }>(`/api/installer/tasks/${t.id}/photo`, fd);
      await api.post(`/api/installer/tasks/${t.id}/done`, { photoFileId: r.fileId });
      toast.ok('סומן כבוצע – ממתין לאישור סופי');
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
    } catch (e) { toast.err(e); } finally { setBusy(null); }
  };
  const byDate = new Map<string, any[]>();
  for (const t of q.data ?? []) byDate.set(t.date ?? '', [...(byDate.get(t.date ?? '') ?? []), t]);
  return (
    <div className="min-h-dvh bg-sand-100">
      <header className="bg-navy-800 text-white px-5 py-4 flex items-center justify-between sticky top-0 z-10"><Logo light /><div className="text-sm flex items-center gap-3"><span className="text-white/70">{me.name}</span><button onClick={logout} className="text-white/50">יציאה</button></div></header>
      <main className="max-w-lg mx-auto p-4 grid gap-4">
        <h1 className="text-xl font-semibold">המשימות שלי</h1>
        {q.isLoading ? <Loading /> : !q.data?.length ? <Card><div className="text-center py-10 text-navy-400">אין משימות משובצות</div></Card> : [...byDate.entries()].map(([d, tasks]) => (
          <div key={d} className="grid gap-3">
            <div className="text-sm font-medium text-navy-500">סבב {date(d)}</div>
            {tasks.map((t: any, i: number) => (
              <Card key={t.id} className={cx(t.status === 'DONE_PENDING_APPROVAL' && 'opacity-60')}>
                <div className="flex items-start justify-between gap-3">
                  <div><div className="text-xs text-navy-400 num">#{i + 1} · {TASK_KIND[t.kind]}</div><div className="font-semibold text-lg">{t.host.businessName}</div><div className="text-sm text-navy-500">{t.host.address}, {t.host.city}</div></div>
                  <StatusBadge map={TASK_STATUS} value={t.status} />
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3 text-sm">
                  <a href={`tel:${t.host.phone}`} className="h-10 rounded-xl bg-sand-100 grid place-items-center">חיוג <span className="num ms-1">{phone(t.host.phone)}</span></a>
                  <a href={`https://waze.com/ul?q=${encodeURIComponent(`${t.host.address} ${t.host.city}`)}`} target="_blank" className="h-10 rounded-xl bg-sand-100 grid place-items-center">ניווט</a>
                </div>
                <div className="text-sm mt-3 flex justify-between"><span className="text-navy-400">גלופה</span><span className="num font-medium">{t.plaque.code} · {t.plaque.category?.name ?? 'הצטרפות'}</span></div>
                {t.host.hours && <div className="text-xs text-navy-400 mt-1">שעות: {t.host.hours}</div>}
                {['ASSIGNED', 'NOT_DONE'].includes(t.status) && (
                  <div className="grid grid-cols-[1fr_auto] gap-2 mt-4">
                    <label className={cx('h-12 rounded-xl bg-teal-600 text-white font-medium grid place-items-center cursor-pointer', busy === t.id && 'opacity-60')}>
                      <input type="file" accept="image/*" capture="environment" className="hidden" disabled={!!busy} onChange={(e) => e.target.files?.[0] && done(t, e.target.files[0])} />
                      {busy === t.id ? 'מעלה…' : '📷 צילום וסימון בוצע'}
                    </label>
                    <Button variant="secondary" className="h-12" onClick={() => reason.ask({ title: 'לא בוצע', label: 'מה קרה?', confirm: 'עדכון', run: (x) => api.post(`/api/installer/tasks/${t.id}/not-done`, { reason: x }).then(() => qc.invalidateQueries({ queryKey: ['my-tasks'] })) })}>לא בוצע</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        ))}
      </main>
      {reason.dialog}
    </div>
  );
}
