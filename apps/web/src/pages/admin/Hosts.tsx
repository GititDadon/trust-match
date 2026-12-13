// Hosts list & host record card (spec p.24-30): onboarding, bank details, commission terms (approval), join QR, lifecycle.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, ils, num, pct, phone, HOST_STATUS, SUB_STATUS, TASK_KIND, TASK_STATUS, PHYSICAL } from '../../lib/format';
import { Badge, Button, Card, ErrorBox, Field, Input, KV, Loading, Modal, Notice, PageHeader, Section, Select, Stat, StatusBadge, Table, Tabs, Textarea, useReasonDialog, useToast } from '../../ui/kit';
import { History } from './common';

export function HostsList() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const f = { q: sp.get('q') ?? '', status: sp.get('status') ?? '', city: sp.get('city') ?? '', page: sp.get('page') ?? '1' };
  const q = useQuery({ queryKey: ['hosts', f], queryFn: () => api.get<any>(`/api/admin/hosts${qs(f)}`) });
  const upd = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n); };
  return (
    <div>
      <PageHeader title="מארחים" subtitle="בתי העסק שבהם מוצבים לוחות ההמלצות" actions={<>
        {can('data.export') && <Button variant="secondary" onClick={() => window.open(`/api/admin/hosts${qs({ ...f, export: 1 })}`)}>ייצוא CSV</Button>}
        {can('hosts.write') && <Button onClick={() => setOpen(true)}>+ מארח חדש</Button>}
      </>} />
      <Card>
        <div className="flex flex-wrap gap-2 mb-4">
          <Input placeholder="חיפוש שם, בעלים או קוד" defaultValue={f.q} onKeyDown={(e) => e.key === 'Enter' && upd('q', (e.target as HTMLInputElement).value)} className="max-w-xs h-10" />
          <Select value={f.status} onChange={(e) => upd('status', e.target.value)} className="w-40 h-10"><option value="">כל הסטטוסים</option>{Object.entries(HOST_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
          <Select value={f.city} onChange={(e) => upd('city', e.target.value)} className="w-40 h-10"><option value="">כל הערים</option>{q.data?.cities.map((c: string) => <option key={c}>{c}</option>)}</Select>
        </div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <>
            <Table pageSize={Infinity} rows={q.data.rows} onRow={(r: any) => nav(`/admin/hosts/${r.id}`)} cols={[
              { key: 'businessName', label: 'בית העסק', sort: (r: any) => r.businessName, render: (r: any) => <div><div className="font-medium">{r.businessName}</div><div className="text-xs text-ink-400">{r.businessType} · {r.city}</div></div> },
              { key: 'owner', label: 'בעלים', sort: (r: any) => r.ownerName, render: (r: any) => <div><div>{r.ownerName}</div><div className="text-xs text-ink-400 num">{phone(r.phone)}</div></div> },
              { key: 'status', label: 'סטטוס', sort: (r: any) => HOST_STATUS[r.status]?.label ?? r.status, render: (r: any) => <StatusBadge map={HOST_STATUS} value={r.status} /> },
              { key: 'active', label: 'מפרסמים פעילים', sort: (r: any) => r.activeAdvertisers, render: (r: any) => <span className="num">{r.activeAdvertisers}{r.pending ? <span className="text-ink-400"> (+{r.pending})</span> : null}</span> },
              { key: 'rev', label: 'הכנסה חודשית', sort: (r: any) => r.monthlyRevenue, render: (r: any) => <span className="num">{ils(r.monthlyRevenue)}</span> },
              ...(can('hosts.finance') ? [
                { key: 'rate', label: 'עמלה', render: (r: any) => <span className="num">{r.rate ? pct(Number(r.rate)) : '—'}</span> },
                { key: 'bal', label: 'יתרה', sort: (r: any) => r.balance, render: (r: any) => <span className="num">{ils(r.balance)}</span> },
                { key: 'bank', label: 'בנק', render: (r: any) => r.hasBank ? <Badge tone="green">✓</Badge> : <Badge tone="amber">חסר</Badge> },
              ] : []),
              { key: 'code', label: 'קוד', className: 'hidden xl:table-cell', sort: (r: any) => r.code, render: (r: any) => <span className="num text-xs text-ink-400">{r.code}</span> },
            ]} />
            <Pager total={q.data.total} page={Number(f.page)} size={q.data.pageSize} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); }} />
          </>
        )}
      </Card>
      <HostForm open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

export function Pager({ total, page, size, onPage, note = ' · המיון חל על העמוד המוצג' }: { total: number; page: number; size: number; onPage: (p: number) => void; note?: string | null }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return <div className="text-xs text-ink-500 mt-3 num">{num(total)} רשומות</div>;
  return (
    <nav aria-label="דפדוף" className="flex flex-wrap items-center justify-between gap-2 mt-4 text-sm">
      <span className="text-ink-500 num">מציג {num((page - 1) * size + 1)}–{num(Math.min(page * size, total))} מתוך {num(total)}{note}</span>
      <div className="flex gap-1 items-center">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="העמוד הקודם">→ הקודם</Button>
        <span className="num text-ink-500 px-2" aria-live="polite">עמוד {page} מתוך {pages}</span>
        <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="העמוד הבא">הבא ←</Button>
      </div>
    </nav>
  );
}

function HostForm({ open, onClose, host }: { open: boolean; onClose: () => void; host?: any }) {
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const { can } = useAuth();
  const [f, setF] = useState<any>(host ? { businessName: host.businessName, businessType: host.businessType, ownerName: host.ownerName, phone: host.phone.replace('+972', '0'), email: host.email ?? '', address: host.address, city: host.city, hours: host.hours ?? '', taxId: host.taxId, notes: host.notes ?? '' } : { businessName: '', businessType: '', ownerName: '', phone: '', email: '', address: '', city: '', hours: '', taxId: '', notes: '', rate: '30' });
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, email: f.email || null, hours: f.hours || null, notes: f.notes || null, rate: f.rate ? Number(f.rate) / 100 : undefined };
      if (host) { delete body.rate; return api.put(`/api/admin/hosts/${host.id}`, body); }
      return api.post('/api/admin/hosts', body);
    },
    onSuccess: (r: any) => { toast.ok(host ? 'פרטי בית העסק נשמרו' : 'בית העסק נוצר. מעבירים אותך לכרטיס שלו'); qc.invalidateQueries(); onClose(); if (!host) nav(`/admin/hosts/${r.id}`); },
    onError: toast.err,
  });
  const u = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title={host ? 'עריכת מארח' : 'מארח חדש'} wide footer={<><Button loading={m.isPending} onClick={() => m.mutate()}>שמירה</Button><Button variant="ghost" onClick={onClose}>ביטול</Button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="שם העסק" required><Input value={f.businessName} onChange={u('businessName')} /></Field>
        <Field label="סוג העסק" required><Input value={f.businessType} onChange={u('businessType')} placeholder="מכולת, בית קפה, מספרה…" /></Field>
        <Field label="שם הבעלים" required><Input value={f.ownerName} onChange={u('ownerName')} /></Field>
        <Field label="טלפון" required><Input value={f.phone} onChange={u('phone')} className="ltr text-right" /></Field>
        <Field label="דוא״ל"><Input value={f.email} onChange={u('email')} className="ltr text-right" /></Field>
        <Field label="ע.מ / ח.פ" required><Input value={f.taxId} onChange={u('taxId')} className="ltr text-right" /></Field>
        <Field label="כתובת" required><Input value={f.address} onChange={u('address')} /></Field>
        <Field label="עיר" required><Input value={f.city} onChange={u('city')} /></Field>
        <Field label="שעות פעילות"><Input value={f.hours} onChange={u('hours')} /></Field>
        {!host && can('hosts.finance') && <Field label="אחוז עמלה (%)" hint="תנאי פתיחה; שינוי בהמשך דורש אישור"><Input value={f.rate} onChange={u('rate')} type="number" min={0} max={100} /></Field>}
        <Field label="הערות" className="sm:col-span-2"><Textarea value={f.notes} onChange={u('notes')} rows={2} /></Field>
      </div>
    </Modal>
  );
}

export function HostDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const [tab, setTab] = useState<'overview' | 'advertisers' | 'finance' | 'installations' | 'history'>('overview');
  const [edit, setEdit] = useState(false);
  const [bank, setBank] = useState(false);
  const [comm, setComm] = useState(false);
  const [revealed, setRevealed] = useState<any>(null);
  const [preview, setPreview] = useState<any>(null);
  const reason = useReasonDialog();
  const q = useQuery({ queryKey: ['host', id], queryFn: () => api.get<any>(`/api/admin/hosts/${id}`) });
  const agreements = useQuery({ queryKey: ['agreements'], queryFn: () => api.get<any[]>('/api/admin/agreements'), enabled: can('settings.write') });
  const act = useMutation({ mutationFn: ({ path, body }: { path: string; body?: any }) => api.post(`/api/admin/hosts/${id}/${path}`, body), onSuccess: () => { toast.ok('בוצע'); qc.invalidateQueries({ queryKey: ['host', id] }); }, onError: toast.err });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { host: h, summary: s, checklist, advertisers, payouts, commissions, tasks, joinUrl } = q.data;
  const joinPlaque = h.plaques?.find((p: any) => p.kind === 'JOIN');
  return (
    <div className="grid gap-5">
      <PageHeader back="/admin/hosts" title={<span className="flex items-center gap-3">{h.businessName} <StatusBadge map={HOST_STATUS} value={h.status} /></span>} subtitle={`${h.businessType} · ${h.address}, ${h.city} · ${h.code}`} actions={<>
        {can('hosts.write') && <Button variant="secondary" onClick={() => setEdit(true)}>עריכה</Button>}
        {can('hosts.write') && h.status === 'ONBOARDING' && <Button onClick={() => act.mutate({ path: 'activate' })} disabled={!checklist.agreementSigned || !checklist.joinPlaqueInstalled}>הפעלת מארח</Button>}
        {can('hosts.write') && h.status === 'FROZEN' && <Button onClick={() => act.mutate({ path: 'activate' })}>הפעלה מחדש</Button>}
        {can('hosts.write') && h.status === 'ACTIVE' && <Button variant="secondary" onClick={() => reason.ask({ title: 'הקפאת מארח', label: 'סיבת ההקפאה', confirm: 'הקפאה', run: (r) => api.post(`/api/admin/hosts/${id}/freeze`, { reason: r }).then(() => qc.invalidateQueries()) })}>הקפאה</Button>}
        {can('hosts.write') && h.status !== 'TERMINATED' && <Button variant="danger" onClick={() => reason.ask({ title: 'סיום התקשרות עם מארח', label: 'סיבה (אם יש יתרה פתוחה – יידרש אישור)', confirm: 'סיום התקשרות', danger: true, run: (r) => api.post(`/api/admin/hosts/${id}/terminate`, { reason: r }).then(() => qc.invalidateQueries()) })}>סיום התקשרות</Button>}
      </>} />
      {h.status === 'ONBOARDING' && (
        <Card>
          <div className="font-semibold mb-3">תנאי הפעלה</div>
          <div className="grid sm:grid-cols-3 gap-3 text-sm">
            {[['הסכם מארח חתום', checklist.agreementSigned], ['גלופת הצטרפות מותקנת', checklist.joinPlaqueInstalled], ['פרטי בנק (נדרש לפני תשלום ראשון)', checklist.bankDetails]].map(([l, ok]) => (
              <div key={l as string} className="flex items-center gap-2"><span className={ok ? 'text-emerald-700' : 'text-ink-400'}>{ok ? '✓' : '○'}</span>{l}</div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            {!checklist.agreementSigned && can('hosts.write') && agreements.data && <Button size="sm" variant="secondary" onClick={() => { const a = agreements.data!.find((x: any) => x.type === 'HOST' && x.isCurrent); if (a) act.mutate({ path: 'agreement', body: { agreementId: a.id } }); }}>רישום חתימה על הסכם</Button>}
            {!joinPlaque && can('hosts.write') && <Button size="sm" variant="secondary" onClick={() => act.mutate({ path: 'join-plaque' })}>יצירת גלופת הצטרפות ושיבוץ להתקנה</Button>}
          </div>
        </Card>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="מפרסמים פעילים" value={num(s.activeAdvertisers)} sub={s.pending ? `${s.pending} בתהליך` : undefined} />
        <Stat label="הכנסה חודשית מהמארח" value={ils(s.monthlyRevenue)} />
        {can('hosts.finance') && <Stat label="עמלה נוכחית" value={s.rate ? pct(Number(s.rate)) : '—'} />}
        {can('hosts.finance') && <Stat label="יתרה לתשלום" value={ils(s.balance)} />}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'overview', label: 'פרטים' }, { key: 'advertisers', label: 'מפרסמים', count: advertisers.length }, ...(can('hosts.finance') ? [{ key: 'finance' as const, label: 'כספים' }] : []), { key: 'installations', label: 'התקנות', count: tasks.length }, { key: 'history', label: 'היסטוריה' }]} />
      {tab === 'overview' && (
        <div className="grid lg:grid-cols-2 gap-5">
          <Section title="פרטי קשר">
            <KV items={[['בעלים', h.ownerName], ['טלפון', <span className="num">{phone(h.phone)}</span>], ['דוא״ל', h.email], ['ע.מ / ח.פ', <span className="num">{h.taxId}</span>], ['שעות', h.hours], ['הצטרף', date(h.joinedAt)], ['הופעל', date(h.activatedAt)], ['הערות', h.notes]]} />
          </Section>
          <Section title="קוד הצטרפות" subtitle="סריקה פותחת הרשמה של בעל מקצוע חדש אצל המארח" actions={can('hosts.write') && <Button size="sm" variant="ghost" onClick={() => reason.ask({ title: 'החלפת קוד הצטרפות', label: 'סיבה (הקוד הישן יפסיק לעבוד מיד)', confirm: 'החלפה', run: () => api.post(`/api/admin/hosts/${id}/join-code/regenerate`).then(() => qc.invalidateQueries()) })}>החלפת קוד</Button>}>
            <div className="flex gap-4 items-center">
              <img src={`/api/admin/hosts/${id}/join-qr.svg`} className="size-32 rounded-xl border border-paper-200 bg-white p-1" alt="QR" />
              <div className="text-sm grid gap-1.5 min-w-0">
                <div className="ltr text-xs text-ink-500 break-all">{joinUrl}</div>
                <div>סטטוס: {h.joinCodeActive ? <Badge tone="green">פעיל</Badge> : <Badge tone="gray">לא פעיל</Badge>}</div>
                {joinPlaque && <div>גלופת הצטרפות: <Link className="underline num" to={`/admin/plaques/${joinPlaque.id}`}>{joinPlaque.code}</Link> · {PHYSICAL[joinPlaque.physicalStatus]}</div>}
                <a className="text-brand-700 underline" href={`/api/admin/hosts/${id}/join-qr.svg`} download={`${h.code}-join.svg`}>הורדת QR</a>
              </div>
            </div>
          </Section>
          {can('hosts.finance') && (
            <Section title="פרטי בנק" actions={<><Button size="sm" variant="secondary" onClick={() => setBank(true)}>{h.bankLast4 ? 'עדכון' : 'הוספה'}</Button>{h.bankLast4 && <Button size="sm" variant="ghost" onClick={() => reason.ask({ title: 'הצגת פרטי בנק מלאים', label: 'סיבת הצפייה (נרשם ביומן)', confirm: 'הצגה', run: async (r) => setRevealed(await api.post(`/api/admin/hosts/${id}/bank/reveal`, { reason: r })) })}>הצגה</Button>}</>}>
              {revealed ? <KV items={[['בעל החשבון', revealed.holder], ['בנק', revealed.bank], ['סניף', revealed.branch], ['חשבון', <span className="num">{revealed.account}</span>]]} /> : <div className="text-sm">{h.bankLast4 ? <>חשבון המסתיים ב-<span className="num">{h.bankLast4}</span></> : <span className="text-amber-700">לא הוזנו פרטי בנק</span>}</div>}
            </Section>
          )}
          {can('hosts.finance') && (
            <Section title="תנאי עמלה" actions={<Button size="sm" variant="secondary" onClick={() => setComm(true)}>בקשת שינוי</Button>}>
              {h.commissionTerms.map((t: any) => <div key={t.id} className="flex justify-between text-sm py-1.5 border-b border-paper-100 last:border-0"><span className="num">{pct(Number(t.rate))}</span><span className="text-ink-400">מ-{date(t.effectiveFrom)}{t.reason ? ` · ${t.reason}` : ''}</span></div>)}
            </Section>
          )}
          <Section title="אזור המארח" actions={<><Button size="sm" variant="secondary" onClick={async () => setPreview(await api.get(`/api/admin/hosts/${id}/portal-preview`))}>תצוגה כפי שהמארח רואה</Button>{can('hosts.write') && h.status === 'ACTIVE' && <Button size="sm" variant="ghost" onClick={() => act.mutate({ path: 'portal-link', body: { send: true } })}>שליחת קישור כניסה</Button>}</>}>
            <p className="text-sm text-ink-500">המארח רואה רק מספר מנויים, הכנסה צפויה, צבירה ותשלומים – ללא פרטי מפרסמים, מחירים או מסלולים.</p>
          </Section>
        </div>
      )}
      {tab === 'advertisers' && (
        <Card><Table rows={advertisers} onRow={undefined} cols={[
          { key: 'name', label: 'מפרסם', sort: (r: any) => r.name, render: (r: any) => <Link className="font-medium hover:text-brand-700" to={`/admin/advertisers/${r.advertiserId}`}>{r.name}</Link> },
          { key: 'category', label: 'תחום' }, { key: 'plan', label: 'מסלול' },
          ...(can('hosts.finance') ? [{ key: 'price', label: 'מחיר', render: (r: any) => <span className="num">{ils(r.price)}</span> }] : []),
          { key: 'status', label: 'סטטוס', render: (r: any) => <StatusBadge map={SUB_STATUS} value={r.status} /> },
          { key: 'since', label: 'מאז', sort: (r: any) => r.since, render: (r: any) => date(r.since) },
        ]} /></Card>
      )}
      {tab === 'finance' && (
        <div className="grid lg:grid-cols-2 gap-5">
          <Section title="תשלומים למארח"><Table rows={payouts} cols={[{ key: 'periodMonth', label: 'חודש' }, { key: 'amount', label: 'סכום', render: (r: any) => <span className="num">{ils(r.amount)}</span> }, { key: 'status', label: 'סטטוס', render: (r: any) => <Badge>{r.status}</Badge> }, { key: 'paidAt', label: 'שולם', render: (r: any) => date(r.paidAt) }]} /></Section>
          <Section title="עמלות"><Table dense rows={commissions} cols={[{ key: 'createdAt', label: 'תאריך', render: (r: any) => date(r.createdAt) }, { key: 'kind', label: 'סוג', render: (r: any) => r.kind === 'BASE' ? 'עמלה' : r.kind === 'REVERSAL' ? 'קיזוז' : r.kind }, { key: 'amount', label: 'סכום', render: (r: any) => <span className={`num ${r.amount < 0 ? 'text-red-600' : ''}`}>{ils(r.amount)}</span> }, { key: 'status', label: 'סטטוס', render: (r: any) => <Badge>{r.status}</Badge> }]} /></Section>
        </div>
      )}
      {tab === 'installations' && (
        <Card><Table rows={tasks} cols={[{ key: 'date', label: 'סבב', render: (r: any) => date(r.batch?.date) }, { key: 'kind', label: 'סוג', render: (r: any) => TASK_KIND[r.kind] }, { key: 'plaque', label: 'גלופה', render: (r: any) => <span className="num">{r.plaque.code}</span> }, { key: 'status', label: 'סטטוס', render: (r: any) => <StatusBadge map={TASK_STATUS} value={r.status} /> }]} /></Card>
      )}
      {tab === 'history' && <History type="Host" id={id!} />}
      {edit && <HostForm open onClose={() => setEdit(false)} host={h} />}
      <BankModal open={bank} onClose={() => setBank(false)} id={id!} />
      <CommissionModal open={comm} onClose={() => setComm(false)} id={id!} />
      <Modal open={!!preview} onClose={() => setPreview(null)} title="תצוגת אזור המארח (נתונים מוגבלים)">
        <pre className="text-xs bg-paper-50 rounded-xl p-3 overflow-auto ltr text-left">{JSON.stringify(preview, null, 2)}</pre>
      </Modal>
      {reason.dialog}
    </div>
  );
}
function BankModal({ open, onClose, id }: { open: boolean; onClose: () => void; id: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState({ holder: '', bank: '', branch: '', account: '' });
  const m = useMutation({ mutationFn: () => api.post(`/api/admin/hosts/${id}/bank`, f), onSuccess: () => { toast.ok('פרטי הבנק נשמרו (מוצפנים)'); qc.invalidateQueries(); onClose(); }, onError: toast.err });
  return (
    <Modal open={open} onClose={onClose} title="פרטי בנק" footer={<Button loading={m.isPending} onClick={() => m.mutate()}>שמירה</Button>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="שם בעל החשבון" className="col-span-2"><Input value={f.holder} onChange={(e) => setF({ ...f, holder: e.target.value })} /></Field>
        <Field label="בנק"><Input value={f.bank} onChange={(e) => setF({ ...f, bank: e.target.value })} className="num" /></Field>
        <Field label="סניף"><Input value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })} className="num" /></Field>
        <Field label="מספר חשבון" className="col-span-2"><Input value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })} className="num" /></Field>
      </div>
      <Notice tone="sand" className="mt-3">הפרטים נשמרים מוצפנים ומוצגים רק למורשי כספים, עם תיעוד ביומן.</Notice>
    </Modal>
  );
}
function CommissionModal({ open, onClose, id }: { open: boolean; onClose: () => void; id: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState({ rate: '', effectiveFrom: new Date().toISOString().slice(0, 10), reason: '' });
  const m = useMutation({ mutationFn: () => api.post(`/api/admin/hosts/${id}/commission`, { rate: Number(f.rate) / 100, effectiveFrom: f.effectiveFrom, reason: f.reason }), onSuccess: () => { toast.ok('הבקשה נשלחה לאישור'); qc.invalidateQueries(); onClose(); }, onError: toast.err });
  return (
    <Modal open={open} onClose={onClose} title="בקשת שינוי עמלה" footer={<Button loading={m.isPending} onClick={() => m.mutate()}>שליחה לאישור</Button>}>
      <div className="grid gap-3">
        <Field label="אחוז עמלה חדש (%)"><Input type="number" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field>
        <Field label="בתוקף מ-"><Input type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></Field>
        <Field label="סיבה"><Textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} rows={2} /></Field>
        <Notice tone="sand">השינוי חל רק על תשלומים שייגבו מהתאריך שנבחר, ונכנס לתוקף לאחר אישור בעל הרשאה.</Notice>
      </div>
    </Modal>
  );
}
