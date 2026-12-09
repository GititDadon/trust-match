// Finance center (spec p.52-60): payments, failed charges, refunds/credits, accounting documents, expenses,
// accounting export, host payouts (prepare → approve → transfer file → paid), and sandbox controls.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, dateTime, ils, phone, PAYMENT, PAYMENT_KIND } from '../../lib/format';
import { Badge, Button, Card, ErrorBox, Field, Input, KV, Loading, Modal, Notice, PageHeader, Section, Select, Stat, StatusBadge, Table, Tabs, Textarea, useToast } from '../../ui/kit';
import { Pager } from './Hosts';

type FinTab = 'payments' | 'failed' | 'refunds' | 'documents' | 'expenses' | 'export' | 'sandbox';
const REFUND_STATUS: Record<string, { label: string; tone: any }> = {
  PENDING_APPROVAL: { label: 'ממתין לאישור', tone: 'amber' }, APPROVED: { label: 'אושר', tone: 'blue' }, EXECUTED: { label: 'בוצע', tone: 'green' }, REJECTED: { label: 'נדחה', tone: 'gray' }, FAILED: { label: 'נכשל', tone: 'red' },
};
const EXPENSE_CAT: Record<string, string> = { PRODUCTION: 'ייצור', INSTALLATION: 'התקנה', SUPPLIER: 'ספק', MANUAL: 'ידני' };
const DOC_KIND: Record<string, string> = { RECEIPT: 'קבלה', TAX_INVOICE_RECEIPT: 'חשבונית מס/קבלה', INVOICE: 'חשבונית', CREDIT_NOTE: 'חשבונית זיכוי' };
const thisMonth = () => new Date().toISOString().slice(0, 7);

export function Finance() {
  const [sp, setSp] = useSearchParams();
  const { can } = useAuth();
  const tab = (sp.get('tab') as FinTab) ?? 'payments';
  const setTab = (t: FinTab) => setSp(new URLSearchParams({ tab: t }));
  const payId = sp.get('payment');
  return (
    <div>
      <PageHeader title="כספים" subtitle="תשלומים, כשלים, החזרים, מסמכים חשבונאיים והוצאות" />
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'payments', label: 'תשלומים' }, { key: 'failed', label: 'חיובים שנכשלו' }, { key: 'refunds', label: 'החזרים וזיכויים' },
        { key: 'documents', label: 'מסמכים חשבונאיים' }, { key: 'expenses', label: 'הוצאות' }, { key: 'export', label: 'ייצוא להנה"ח' },
        ...(can('settings.write') ? [{ key: 'sandbox' as FinTab, label: 'סביבת בדיקה' }] : []),
      ]} />
      <div className="mt-5">
        {tab === 'payments' && <Payments />}
        {tab === 'failed' && <Failed />}
        {tab === 'refunds' && <Refunds />}
        {tab === 'documents' && <Documents />}
        {tab === 'expenses' && <Expenses />}
        {tab === 'export' && <AccountingExport />}
        {tab === 'sandbox' && <SandboxControls />}
      </div>
      {payId && <PaymentModal id={payId} onClose={() => { const n = new URLSearchParams(sp); n.delete('payment'); setSp(n); }} />}
    </div>
  );
}

function Payments() {
  const [sp, setSp] = useSearchParams();
  const { can } = useAuth();
  const f = { status: sp.get('status') ?? '', kind: sp.get('kind') ?? '', q: sp.get('q') ?? '', from: sp.get('from') ?? '', to: sp.get('to') ?? '', page: sp.get('page') ?? '1' };
  const q = useQuery({ queryKey: ['payments', f], queryFn: () => api.get<any>(`/api/admin/payments${qs(f)}`) });
  const upd = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n); };
  const sum = (s: string) => q.data?.sums.find((x: any) => x.status === s);
  return (
    <div className="grid gap-4">
      {q.data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Stat label="שולם" value={ils(sum('SUCCEEDED')?._sum.amount ?? 0)} sub={`${sum('SUCCEEDED')?._count ?? 0} תשלומים`} />
          <Stat label="נכשל" value={ils((sum('FAILED')?._sum.amount ?? 0) + (sum('UNKNOWN')?._sum.amount ?? 0))} sub={`${(sum('FAILED')?._count ?? 0) + (sum('UNKNOWN')?._count ?? 0)} תשלומים`} tone="down" />
          <Stat label="ממתין" value={ils(sum('PENDING')?._sum.amount ?? 0)} sub={`${sum('PENDING')?._count ?? 0} תשלומים`} />
          <Stat label="הוחזר" value={ils(sum('REFUNDED')?._sum.amount ?? 0)} sub={`${sum('REFUNDED')?._count ?? 0} תשלומים`} />
        </div>
      )}
      <Card>
        <div className="flex flex-wrap gap-2 mb-4 items-center">
          <Input placeholder="חיפוש מפרסם או קוד" defaultValue={f.q} onKeyDown={(e) => e.key === 'Enter' && upd('q', (e.target as HTMLInputElement).value)} className="max-w-xs h-10" />
          <Select value={f.status} onChange={(e) => upd('status', e.target.value)} className="w-40 h-10"><option value="">כל הסטטוסים</option>{Object.entries(PAYMENT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
          <Select value={f.kind} onChange={(e) => upd('kind', e.target.value)} className="w-40 h-10"><option value="">כל הסוגים</option>{Object.entries(PAYMENT_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Input type="date" value={f.from} onChange={(e) => upd('from', e.target.value)} className="w-40 h-10" aria-label="מתאריך" />
          <Input type="date" value={f.to} onChange={(e) => upd('to', e.target.value)} className="w-40 h-10" aria-label="עד תאריך" />
          {can('data.export') && <Button variant="secondary" size="sm" onClick={() => window.open(`/api/admin/payments${qs({ ...f, export: 1 })}`)}>ייצוא CSV</Button>}
        </div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <>
            <Table pageSize={Infinity} rows={q.data.rows} onRow={(r: any) => { const n = new URLSearchParams(sp); n.set('payment', r.id); setSp(n); }} cols={[
              { key: 'date', label: 'תאריך', sort: (r: any) => r.createdAt, render: (r: any) => <span className="num text-navy-500">{dateTime(r.createdAt)}</span> },
              { key: 'adv', label: 'מפרסם', render: (r: any) => <div><div className="font-medium">{r.advertiser.businessName || r.advertiser.fullName}</div><div className="text-xs text-navy-400">{r.advertiser.advCode} · {r.subscription?.host?.businessName ?? '—'}</div></div> },
              { key: 'kind', label: 'סוג', render: (r: any) => <span>{PAYMENT_KIND[r.kind] ?? r.kind}{r.periodKey && r.periodKey !== 'JOIN' && <span className="text-xs text-navy-400 num"> · {r.periodKey}</span>}</span> },
              { key: 'amount', label: 'סכום', sort: (r: any) => r.amount, render: (r: any) => <span className="num font-medium">{ils(r.amount, 2)}</span> },
              { key: 'status', label: 'סטטוס', render: (r: any) => <StatusBadge map={PAYMENT} value={r.status} /> },
              { key: 'doc', label: 'מסמך', render: (r: any) => r.documents.length ? r.documents.map((d: any) => <a key={d.id} href={`/api/admin/documents/${d.id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-teal-700 underline num text-xs me-2">{d.number}</a>) : <span className="text-navy-400">—</span> },
            ]} />
            <Pager total={q.data.total} page={Number(f.page)} size={q.data.pageSize} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); }} />
          </>
        )}
      </Card>
    </div>
  );
}

function PaymentModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['payment', id], queryFn: () => api.get<any>(`/api/admin/payments/${id}`) });
  const [refund, setRefund] = useState(false);
  const act = useMutation({
    mutationFn: (a: 'retry' | 'reconcile') => api.post<any>(`/api/admin/payments/${id}/${a}`),
    onSuccess: () => { toast.ok('הפעולה בוצעה'); qc.invalidateQueries({ queryKey: ['payment', id] }); qc.invalidateQueries({ queryKey: ['payments'] }); qc.invalidateQueries({ queryKey: ['failed'] }); },
    onError: toast.err,
  });
  const p = q.data;
  return (
    <Modal open onClose={onClose} wide title="פרטי תשלום" footer={p && <>
      {can('finance.write') && ['FAILED', 'UNKNOWN'].includes(p.status) && <Button loading={act.isPending} onClick={() => act.mutate('retry')}>ניסיון חיוב חוזר</Button>}
      {can('finance.write') && ['PENDING', 'UNKNOWN'].includes(p.status) && <Button variant="secondary" loading={act.isPending} onClick={() => act.mutate('reconcile')}>בדיקת סטטוס מול הספק</Button>}
      {can('refunds.prepare') && p.status === 'SUCCEEDED' && p.amount > p.refundedAmount && <Button variant="secondary" onClick={() => setRefund(true)}>החזר / זיכוי</Button>}
      <Button variant="ghost" onClick={onClose}>סגירה</Button>
    </>}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
        <div className="grid gap-5">
          <KV items={[
            ['מפרסם', <Link className="text-teal-700 underline" to={`/admin/advertisers/${p.advertiser.id}`}>{p.advertiser.businessName || p.advertiser.fullName} ({p.advertiser.advCode})</Link>],
            ['מארח', p.subscription?.host?.businessName], ['מסלול', p.subscription?.plan?.name],
            ['סוג', PAYMENT_KIND[p.kind] ?? p.kind], ['תקופה', p.periodKey], ['סכום', <span className="num">{ils(p.amount, 2)}</span>],
            ['הוחזר', <span className="num">{ils(p.refundedAmount, 2)}</span>], ['סטטוס', <StatusBadge map={PAYMENT} value={p.status} />],
            ['סיבת כשל', p.failureReason], ['מזהה אצל הספק', <span className="ltr num text-xs">{p.providerRef ?? '—'}</span>], ['נוצר', dateTime(p.createdAt)],
          ]} />
          <div>
            <h4 className="font-medium mb-2">ניסיונות חיוב</h4>
            {p.attemptLog.map((a: any) => <div key={a.id} className="text-sm py-1.5 border-b border-sand-100 flex gap-3"><span className="num text-navy-400">{dateTime(a.at)}</span><Badge tone={a.result === 'OK' || a.result === 'SUCCEEDED' ? 'green' : 'red'}>{a.result}</Badge><span className="text-navy-500">{a.error ?? ''}</span></div>)}
            {!p.attemptLog.length && <div className="text-sm text-navy-400">אין ניסיונות</div>}
          </div>
          {p.refunds.length > 0 && (
            <div><h4 className="font-medium mb-2">החזרים</h4>
              {p.refunds.map((r: any) => <div key={r.id} className="text-sm py-1.5 flex gap-3 items-center"><span className="num">{ils(r.amount, 2)}</span><StatusBadge map={REFUND_STATUS} value={r.status} /><span className="text-navy-500">{r.reason}</span></div>)}
            </div>
          )}
          {p.documents.length > 0 && (
            <div><h4 className="font-medium mb-2">מסמכים</h4>
              {p.documents.map((d: any) => <a key={d.id} href={`/api/admin/documents/${d.id}`} target="_blank" rel="noreferrer" className="block text-sm text-teal-700 underline">{DOC_KIND[d.kind] ?? d.kind} {d.number} · {ils(d.amount, 2)}</a>)}
            </div>
          )}
        </div>
      )}
      {refund && p && <RefundModal payment={p} onClose={() => setRefund(false)} />}
    </Modal>
  );
}

function RefundModal({ payment, onClose }: { payment: any; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const max = payment.amount - payment.refundedAmount;
  const [amount, setAmount] = useState(String(max / 100));
  const [kind, setKind] = useState<'REFUND' | 'CREDIT'>('REFUND');
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/api/admin/payments/${payment.id}/refund`, { amount: Math.round(Number(amount) * 100), kind, reason }),
    onSuccess: () => { toast.ok('בקשת ההחזר נשלחה לאישור'); qc.invalidateQueries(); onClose(); },
    onError: toast.err,
  });
  const amt = Math.round(Number(amount) * 100);
  return (
    <Modal open onClose={onClose} title="החזר או זיכוי" footer={<><Button loading={m.isPending} disabled={!(amt > 0 && amt <= max) || reason.trim().length < 3} onClick={() => m.mutate()}>שליחה לאישור</Button><Button variant="ghost" onClick={onClose}>ביטול</Button></>}>
      <div className="grid gap-4">
        <Notice tone="amber">החזר כספי דורש אישור מורשה נוסף לפני ביצוע. ההחזר מקטין את העמלה למארח באופן יחסי.</Notice>
        <Field label="סוג"><Select value={kind} onChange={(e) => setKind(e.target.value as any)}><option value="REFUND">החזר כספי לכרטיס</option><option value="CREDIT">זיכוי לחיוב הבא</option></Select></Field>
        <Field label={`סכום (עד ${ils(max, 2)})`}><Input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className="num" /></Field>
        <Field label="סיבה" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} /></Field>
      </div>
    </Modal>
  );
}

function Failed() {
  const [sp, setSp] = useSearchParams();
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['failed'], queryFn: () => api.get<any[]>('/api/admin/failed') });
  const link = useMutation({ mutationFn: (subId: string) => api.post(`/api/admin/subscriptions/${subId}/pay-link`), onSuccess: () => toast.ok('קישור לעדכון אמצעי תשלום נשלח'), onError: toast.err });
  const retry = useMutation({ mutationFn: (id: string) => api.post(`/api/admin/payments/${id}/retry`), onSuccess: () => { toast.ok('בוצע ניסיון חוזר'); qc.invalidateQueries({ queryKey: ['failed'] }); }, onError: toast.err });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <Card>
      <Table rows={q.data!} empty="אין חיובים שנכשלו 🎉" cols={[
        { key: 'adv', label: 'מפרסם', render: (r: any) => <Link to={`/admin/advertisers/${r.advertiser.id}`} className="font-medium hover:underline">{r.advertiser.businessName || r.advertiser.fullName}</Link> },
        { key: 'phone', label: 'טלפון', render: (r: any) => <span className="num">{phone(r.advertiser.phone)}</span> },
        { key: 'amount', label: 'סכום', sort: (r: any) => r.amount, render: (r: any) => <span className="num">{ils(r.amount, 2)}</span> },
        { key: 'reason', label: 'סיבה', render: (r: any) => <span className="text-navy-500">{r.failureReason ?? '—'}</span> },
        { key: 'att', label: 'ניסיונות', sort: (r: any) => r.attempts, render: (r: any) => <span className="num">{r.attempts}</span> },
        { key: 'sub', label: 'מנוי', render: (r: any) => r.subscription ? <Badge tone={r.subscription.status === 'PAST_DUE' ? 'red' : 'gray'}>{r.subscription.status}</Badge> : '—' },
        { key: 'act', label: '', render: (r: any) => <div className="flex gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => { const n = new URLSearchParams(sp); n.set('payment', r.id); setSp(n); }}>פרטים</Button>
          {can('finance.write') && <Button size="sm" loading={retry.isPending && retry.variables === r.id} onClick={() => retry.mutate(r.id)}>חיוב חוזר</Button>}
          {can('finance.paylink') && r.subscription && <Button size="sm" variant="outline" onClick={() => link.mutate(r.subscription.id)}>שליחת קישור עדכון</Button>}
        </div> },
      ]} />
    </Card>
  );
}

function Refunds() {
  const q = useQuery({ queryKey: ['refunds'], queryFn: () => api.get<any[]>('/api/admin/refunds') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <Card>
      <Notice tone="sand" className="mb-4">אישור או דחייה של החזר מתבצעים ב<Link to="/admin/work?tab=approvals" className="underline">תור האישורים</Link> על ידי מורשה שאינו מגיש הבקשה.</Notice>
      <Table rows={q.data!} empty="אין החזרים" cols={[
        { key: 'date', label: 'תאריך', render: (r: any) => <span className="num">{date(r.createdAt)}</span> },
        { key: 'adv', label: 'מפרסם', render: (r: any) => r.payment.advertiser.businessName || r.payment.advertiser.fullName },
        { key: 'kind', label: 'סוג', render: (r: any) => r.kind === 'CREDIT' ? 'זיכוי' : 'החזר' },
        { key: 'amount', label: 'סכום', render: (r: any) => <span className="num">{ils(r.amount, 2)}</span> },
        { key: 'reason', label: 'סיבה', render: (r: any) => <span className="text-navy-500">{r.reason}</span> },
        { key: 'status', label: 'סטטוס', render: (r: any) => <StatusBadge map={REFUND_STATUS} value={r.status} /> },
      ]} />
    </Card>
  );
}

function Documents() {
  const [pg, setPg] = useState(1);
  const toast = useToast();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['documents', pg], queryFn: () => api.get<any>(`/api/admin/documents${qs({ page: pg })}`) });
  const resend = useMutation({ mutationFn: (id: string) => api.post(`/api/admin/documents/${id}/resend`), onSuccess: () => toast.ok('המסמך נשלח שוב'), onError: toast.err });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <Card>
      <Table pageSize={Infinity} rows={q.data.rows} empty="אין מסמכים" cols={[
        { key: 'num', label: 'מספר', render: (r: any) => <span className="num font-medium">{r.number}</span> },
        { key: 'kind', label: 'סוג', render: (r: any) => <span>{DOC_KIND[r.kind] ?? r.kind} {r.isSandbox && <Badge tone="amber">Sandbox</Badge>}</span> },
        { key: 'cust', label: 'לקוח', render: (r: any) => r.payment?.advertiser?.fullName ?? '—' },
        { key: 'amount', label: 'סכום', render: (r: any) => <span className="num">{ils(r.amount, 2)}</span> },
        { key: 'date', label: 'הופק', render: (r: any) => <span className="num">{date(r.createdAt)}</span> },
        { key: 'sent', label: 'נשלח', render: (r: any) => r.sentAt ? <span className="num text-xs">{date(r.sentAt)} ({r.sendCount})</span> : <Badge tone="amber">לא נשלח</Badge> },
        { key: 'act', label: '', render: (r: any) => <div className="flex gap-1.5"><Button size="sm" variant="secondary" onClick={() => window.open(`/api/admin/documents/${r.id}`, '_blank')}>צפייה</Button>{can('finance.write') && <Button size="sm" variant="outline" onClick={() => resend.mutate(r.id)}>שליחה חוזרת</Button>}</div> },
      ]} />
      <Pager total={q.data.total} page={pg} size={q.data.pageSize} onPage={setPg} />
    </Card>
  );
}

function Expenses() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['expenses'], queryFn: () => api.get<any[]>('/api/admin/expenses') });
  const [f, setF] = useState({ category: 'PRODUCTION', amount: '', date: new Date().toISOString().slice(0, 10), description: '' });
  const add = useMutation({
    mutationFn: () => api.post('/api/admin/expenses', { ...f, amount: Math.round(Number(f.amount) * 100) }),
    onSuccess: () => { toast.ok('ההוצאה נרשמה'); setF({ ...f, amount: '', description: '' }); qc.invalidateQueries({ queryKey: ['expenses'] }); },
    onError: toast.err,
  });
  const total = (q.data ?? []).reduce((s, e) => s + e.amount, 0);
  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-4 items-start">
      <Section title="הוצאות" subtitle={`סה"כ ${ils(total)} · רק הוצאות שנרשמו נכללות בחישוב הרווח`}>
        {q.isLoading ? <Loading /> : <Table rows={q.data ?? []} empty="לא נרשמו הוצאות" cols={[
          { key: 'date', label: 'תאריך', render: (r: any) => <span className="num">{date(r.date)}</span> },
          { key: 'cat', label: 'קטגוריה', render: (r: any) => EXPENSE_CAT[r.category] ?? r.category },
          { key: 'desc', label: 'תיאור', render: (r: any) => r.description },
          { key: 'amount', label: 'סכום', render: (r: any) => <span className="num">{ils(r.amount, 2)}</span> },
        ]} />}
      </Section>
      {can('finance.write') && (
        <Section title="רישום הוצאה">
          <div className="grid gap-3">
            <Field label="קטגוריה"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(EXPENSE_CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="סכום (₪)"><Input type="number" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} className="num" /></Field>
            <Field label="תאריך"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            <Field label="תיאור"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
            <Button loading={add.isPending} disabled={!(Number(f.amount) > 0) || f.description.length < 2} onClick={() => add.mutate()}>שמירה</Button>
          </div>
        </Section>
      )}
    </div>
  );
}

function AccountingExport() {
  const [month, setMonth] = useState(thisMonth());
  const { can } = useAuth();
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <Section title="ייצוא חודשי לרואה החשבון" subtitle="כל המסמכים שהופקו בחודש, כולל זיכויים בסימן שלילי">
        <div className="flex gap-2 items-end">
          <Field label="חודש"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
          <Button disabled={!can('data.export')} onClick={() => window.open(`/api/admin/accounting-export${qs({ month })}`)}>הורדת CSV</Button>
        </div>
      </Section>
      <Section title="ייצוא נתונים מלא" subtitle="החברה היא הבעלים של המידע. כל ייצוא נרשם ביומן.">
        <div className="flex flex-wrap gap-2">
          {['hosts', 'advertisers', 'subscriptions', 'plaques', 'assignments', 'payments', 'commissions', 'payouts', 'categories'].map((e) => (
            <Button key={e} size="sm" variant="secondary" disabled={!can('data.export')} onClick={() => window.open(`/api/admin/export/${e}`)}>{e}</Button>
          ))}
        </div>
      </Section>
    </div>
  );
}

function SandboxControls() {
  const toast = useToast();
  const q = useQuery({ queryKey: ['sandbox'], queryFn: () => api.get<any>('/api/admin/sandbox') });
  const [down, setDown] = useState(false);
  const m = useMutation({ mutationFn: (v: boolean) => api.post<any>('/api/admin/sandbox/payments-unavailable', { unavailable: v }), onSuccess: (r) => { setDown(r.unavailable); toast.ok(r.unavailable ? 'ספק התשלומים מדמה תקלה' : 'ספק התשלומים חזר לפעול'); }, onError: toast.err });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <Section title="ספקים פעילים">
        <KV items={[['תשלומים', <Badge tone="amber">{q.data.payments}</Badge>], ['הודעות', <Badge tone="amber">{q.data.messaging}</Badge>], ['מסמכים חשבונאיים', <Badge tone="amber">{q.data.documents}</Badge>], ['AI', <Badge tone="amber">{q.data.ai}</Badge>]]} />
        <Notice tone="amber" className="mt-4">כל הספקים מדומים (Sandbox). לא מתבצעים חיובים, הודעות או מסמכים אמיתיים. חיבור ספק אמיתי ידרוש את אישורכם.</Notice>
      </Section>
      <Section title="כרטיסי בדיקה">
        <div className="grid gap-2 text-sm">
          {Object.entries(q.data.testCards ?? {}).map(([k, v]: any) => <div key={k} className="flex justify-between gap-3"><span className="ltr num">{k.replace(/(\d{4})(?=\d)/g, '$1 ')}</span><span className="text-navy-500">{v.label}</span></div>)}
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant={down ? 'teal' : 'danger'} loading={m.isPending} onClick={() => m.mutate(!down)}>{down ? 'החזרת ספק התשלומים לפעולה' : 'הדמיית תקלה בספק התשלומים'}</Button>
        </div>
      </Section>
    </div>
  );
}

// ───── Host payouts ─────
const PAYOUT_STATUS: Record<string, { label: string; tone: any }> = {
  DRAFT: { label: 'טיוטה', tone: 'gray' }, BLOCKED_NO_BANK: { label: 'חסרים פרטי בנק', tone: 'red' }, PENDING_APPROVAL: { label: 'ממתין לאישור', tone: 'amber' },
  APPROVED: { label: 'אושר', tone: 'blue' }, EXPORTED: { label: 'יוצא לקובץ', tone: 'teal' }, PAID: { label: 'שולם', tone: 'green' }, CANCELLED: { label: 'בוטל', tone: 'gray' },
};
const prevMonthStr = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); };

export function Payouts() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [period, setPeriod] = useState(prevMonthStr());
  const [detail, setDetail] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['payouts', period], queryFn: () => api.get<any>(`/api/admin/payouts${qs({ period })}`) });
  const prep = useMutation({
    mutationFn: () => api.post<any[]>('/api/admin/payouts/prepare', { period }),
    onSuccess: (r: any) => { toast.ok(`הוכנו ${Array.isArray(r) ? r.length : 0} רשומות תשלום`); qc.invalidateQueries({ queryKey: ['payouts'] }); },
    onError: toast.err,
  });
  const rows = q.data?.payouts ?? [];
  const total = rows.reduce((s: number, p: any) => s + p.amount, 0);
  return (
    <div>
      <PageHeader title="תשלומים למארחים" subtitle="עמלה מחושבת רק מתשלומים שהתקבלו בפועל, בניכוי החזרים" actions={<>
        <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-44 h-10" />
        {can('payouts.prepare') && <Button loading={prep.isPending} onClick={() => prep.mutate()}>הכנת תשלומים לתקופה</Button>}
        {can('payouts.approve') && can('data.export') && <Button variant="secondary" onClick={() => { window.open('/api/admin/payouts/export'); setTimeout(() => qc.invalidateQueries({ queryKey: ['payouts'] }), 1500); }}>קובץ העברות בנקאיות</Button>}
      </>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <Stat label="סה״כ לתקופה" value={ils(total)} />
        <Stat label="מארחים" value={rows.length} />
        <Stat label="ממתינים לאישור" value={rows.filter((r: any) => r.status === 'PENDING_APPROVAL').length} />
        <Stat label="עמלות שנצברו וטרם שויכו" value={ils(q.data?.accruedUnlocked ?? 0)} />
      </div>
      <Card>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <Table rows={rows} onRow={(r: any) => setDetail(r.id)} empty="אין תשלומים לתקופה. לחצו 'הכנת תשלומים'." cols={[
            { key: 'host', label: 'מארח', render: (r: any) => <div><div className="font-medium">{r.host.businessName}</div><div className="text-xs text-navy-400 num">{r.host.code}</div></div> },
            { key: 'amount', label: 'סכום', render: (r: any) => <span className="num font-medium">{ils(r.amount, 2)}</span> },
            { key: 'bank', label: 'חשבון', render: (r: any) => r.host.bankLast4 ? <span className="num">••{r.host.bankLast4}</span> : <Badge tone="red">חסר</Badge> },
            { key: 'status', label: 'סטטוס', render: (r: any) => <StatusBadge map={PAYOUT_STATUS} value={r.status} /> },
            { key: 'appr', label: 'אישורים', render: (r: any) => <span className="num text-xs">{(r.approvals as any[]).length}</span> },
            { key: 'paid', label: 'שולם', render: (r: any) => r.paidAt ? <span className="num">{date(r.paidAt)}</span> : '—' },
          ]} />
        )}
      </Card>
      {detail && <PayoutModal id={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

function PayoutModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['payout', id], queryFn: () => api.get<any>(`/api/admin/payouts/${id}`) });
  const paid = useMutation({ mutationFn: () => api.post(`/api/admin/payouts/${id}/paid`), onSuccess: () => { toast.ok('סומן כשולם, דוח נשלח למארח'); qc.invalidateQueries(); onClose(); }, onError: toast.err });
  const p = q.data;
  return (
    <Modal open onClose={onClose} title="פירוט תשלום למארח" wide footer={<>
      {p && can('payouts.approve') && p.status === 'EXPORTED' && <Button loading={paid.isPending} onClick={() => paid.mutate()}>סימון כשולם</Button>}
      <Button variant="ghost" onClick={onClose}>סגירה</Button>
    </>}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
        <div className="grid gap-5">
          <KV items={[['מארח', <Link to={`/admin/hosts/${p.host.id}`} className="text-teal-700 underline">{p.host.businessName}</Link>], ['תקופה', <span className="num">{p.periodMonth}</span>], ['סכום', <span className="num">{ils(p.amount, 2)}</span>], ['קיזוז החזרים', <span className="num">{ils(p.reversals, 2)}</span>], ['סטטוס', <StatusBadge map={PAYOUT_STATUS} value={p.status} />]]} />
          <div>
            <h4 className="font-medium mb-2">לפי מסלול</h4>
            {Object.entries(p.byPlan).map(([k, v]: any) => <div key={k} className="flex justify-between text-sm py-1 border-b border-sand-100"><span>{k}</span><span className="num">{v.count} × · {ils(v.amount, 2)}</span></div>)}
          </div>
          {p.status === 'PENDING_APPROVAL' && <Notice tone="amber">התשלום ממתין לאישור בתור האישורים.</Notice>}
          {p.status === 'BLOCKED_NO_BANK' && <Notice tone="red">לא ניתן לשלם: חסרים פרטי בנק במארח.</Notice>}
        </div>
      )}
    </Modal>
  );
}
