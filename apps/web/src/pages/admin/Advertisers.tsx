// Advertisers list, record card (subscription terms, card, plaques, payments, messages) and join-request queue.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, dateTime, ils, num, phone, PAYMENT, PAYMENT_KIND, PHYSICAL, ROUTE, SUB_STATUS } from '../../lib/format';
import { Badge, Button, Card, Checkbox, ErrorBox, Field, Input, KV, Loading, Modal, Notice, PageHeader, Section, Select, Stat, StatusBadge, Table, Tabs, Textarea, useReasonDialog, useToast } from '../../ui/kit';
import { CardPreview } from '../../ui/brand';
import { History, Related } from './common';
import { Pager } from './Hosts';

export function AdvertisersList() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [sel, setSel] = useState<string[]>([]);
  const [bulk, setBulk] = useState(false);
  const f = { q: sp.get('q') ?? '', status: sp.get('status') ?? '', hostId: sp.get('hostId') ?? '', categoryId: sp.get('categoryId') ?? '', page: sp.get('page') ?? '1' };
  const q = useQuery({ queryKey: ['advertisers', f], queryFn: () => api.get<any>(`/api/admin/advertisers${qs(f)}`) });
  const cats = useQuery({ queryKey: ['cats-admin'], queryFn: () => api.get<any[]>('/api/admin/categories?status=APPROVED') });
  const upd = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n); };
  return (
    <div>
      <PageHeader title="מפרסמים" subtitle="בעלי המקצוע ברשת" actions={<>
        {can('messages.bulk') && sel.length > 0 && <Button variant="secondary" onClick={() => setBulk(true)}>הודעה ל-{sel.length} נבחרים</Button>}
        {can('data.export') && <Button variant="secondary" onClick={() => window.open(`/api/admin/advertisers${qs({ ...f, export: 1 })}`)}>ייצוא CSV</Button>}
      </>} />
      <Card>
        <div className="flex flex-wrap gap-2 mb-4">
          <Input placeholder="חיפוש שם, עסק, טלפון או קוד" defaultValue={f.q} onKeyDown={(e) => e.key === 'Enter' && upd('q', (e.target as HTMLInputElement).value)} className="max-w-xs h-10" />
          <Select value={f.status} onChange={(e) => upd('status', e.target.value)} className="w-48 h-10"><option value="">כל הסטטוסים</option>{Object.entries(SUB_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
          <Select value={f.categoryId} onChange={(e) => upd('categoryId', e.target.value)} className="w-44 h-10"><option value="">כל התחומים</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <>
            <Table pageSize={Infinity} rows={q.data.rows} onRow={(r: any) => nav(`/admin/advertisers/${r.id}`)} cols={[
              { key: 'sel', label: '', className: 'w-8', render: (r: any) => <input type="checkbox" aria-label="בחירת שורה" className="accent-brand-600" checked={sel.includes(r.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} /> },
              { key: 'name', label: 'מפרסם', className: 'min-w-40', sort: (r: any) => r.fullName, render: (r: any) => <div><div className="font-medium">{r.fullName}</div><div className="text-xs text-ink-400">{r.businessName}</div></div> },
              { key: 'category', label: 'תחום', sort: (r: any) => r.category },
              { key: 'host', label: 'מארח', className: 'min-w-32', sort: (r: any) => r.host, render: (r: any) => r.host ?? '—' },
              { key: 'plan', label: 'מסלול', sort: (r: any) => r.price, render: (r: any) => r.plan ? <span>{r.plan} <span className="text-xs text-ink-400 num">{ils(r.price)}</span></span> : '—' },
              { key: 'status', label: 'סטטוס', sort: (r: any) => SUB_STATUS[r.status]?.label ?? r.status, render: (r: any) => <StatusBadge map={SUB_STATUS} value={r.status} /> },
              { key: 'act', label: 'סריקות 30 יום', className: 'hidden xl:table-cell', sort: (r: any) => r.scans30, render: (r: any) => <span className="num">{num(r.scans30)}</span> },
              { key: 'fail', label: '', render: (r: any) => r.failedPayments ? <Badge tone="red">{r.failedPayments} כשלים</Badge> : null },
              { key: 'code', label: 'קוד', className: 'hidden xl:table-cell', sort: (r: any) => r.advCode, render: (r: any) => <span className="num text-xs text-ink-400">{r.advCode ?? '—'}</span> },
            ]} />
            <Pager total={q.data.total} page={Number(f.page)} size={q.data.pageSize} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); }} />
          </>
        )}
      </Card>
      <BulkMessage open={bulk} onClose={() => setBulk(false)} ids={sel} endpoint="/api/admin/advertisers/bulk" />
    </div>
  );
}

export function BulkMessage({ open, onClose, ids, endpoint }: { open: boolean; onClose: () => void; ids: string[]; endpoint: string }) {
  const toast = useToast();
  const [body, setBody] = useState('');
  const [marketing, setMarketing] = useState(false);
  const m = useMutation({ mutationFn: () => api.post<any>(endpoint, { ids, body, marketing }), onSuccess: (r) => { toast.ok(`נשלח: ${r.sent}${r.skipped ? ` · דולג (ללא הסכמה): ${r.skipped}` : ''}`); onClose(); }, onError: toast.err });
  return (
    <Modal open={open} onClose={onClose} title={`הודעה ל-${ids.length} נמענים`} footer={<Button loading={m.isPending} disabled={body.length < 2} onClick={() => m.mutate()}>שליחה</Button>}>
      <div className="grid gap-3"><Field label="תוכן ההודעה"><Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={1000} /></Field>
        <Checkbox checked={marketing} onChange={setMarketing}>הודעה שיווקית (תישלח רק למי שנתן הסכמה)</Checkbox></div>
    </Modal>
  );
}

export function AdvertiserDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const reason = useReasonDialog();
  const [tab, setTab] = useState<'overview' | 'card' | 'plaques' | 'payments' | 'messages' | 'history'>('overview');
  const [modal, setModal] = useState<null | 'plan' | 'charge' | 'refund' | 'transfer' | 'phone' | 'msg' | 'benefit' | 'billingDay'>(null);
  const [refundPayment, setRefundPayment] = useState<any>(null);
  const q = useQuery({ queryKey: ['adv', id], queryFn: () => api.get<any>(`/api/admin/advertisers/${id}`) });
  const subAct = (sid: string, action: string) => (body?: any) => api.post(`/api/admin/subscriptions/${sid}/${action}`, body).then(() => qc.invalidateQueries({ queryKey: ['adv', id] }));
  const portal = useMutation({ mutationFn: () => api.post(`/api/admin/advertisers/${id}/portal-link`), onSuccess: () => toast.ok('קישור כניסה נשלח'), onError: toast.err });
  if (q.isLoading) return <Loading variant="page" />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const { advertiser: a, payments, notifications, tracking, stats, home } = q.data;
  const s = a.subscriptions[0];
  const live = a.assignments.filter((x: any) => !x.endedAt);
  return (
    <div className="grid gap-5">
      <PageHeader back="/admin/advertisers" title={<span className="flex items-center gap-3">{a.fullName} {s && <StatusBadge map={SUB_STATUS} value={s.status} />}</span>} subtitle={`${a.businessName} · ${a.category.name} · ${a.advCode ?? 'טרם הושלם'}`} actions={<>
        {can('messages.send') && <Button variant="secondary" onClick={() => setModal('msg')}>שליחת הודעה</Button>}
        {can('advertisers.write') && <Button variant="secondary" onClick={() => portal.mutate()} loading={portal.isPending}>קישור לאזור האישי</Button>}
      </>} />
      <Related items={[
        s?.host && { label: 'מארח', value: s.host.businessName, to: `/admin/hosts/${s.hostId}` },
        ...live.map((x: any) => ({ label: 'גלופה', value: <span className="num">{x.plaque.code}</span>, to: `/admin/plaques/${x.plaque.id}` })),
        a.card && { label: 'כרטיס ביקור', value: a.card.slug ? <span className="ltr">/c/{a.card.slug}</span> : 'כרטיס', to: `/admin/cards/${a.card.id}` },
        can('finance.read') && payments.length > 0 && { label: 'תשלומים', value: <span className="num">{payments.length}</span>, to: `/admin/finance?q=${encodeURIComponent(a.advCode ?? a.phone ?? '')}` },
      ]} />
      {s?.cancelRequestedAt && <Notice tone="amber" title="המפרסם ביקש לבטל">התקבלה בקשת ביטול ב-{date(s.cancelRequestedAt)}. יש לטפל בבקשה מול הלקוח.</Notice>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="מסלול" value={s?.plan.name ?? '—'} sub={s ? `${ils(s.priceMonthly)} לחודש` : undefined} />
        <Stat label="מארח" value={s?.host?.businessName ?? '—'} />
        <Stat label="סריקות 30 יום" value={num(stats.totals.scans)} />
        <Stat label="החיוב הבא" value={s?.nextChargeDate ? date(s.nextChargeDate) : '—'} sub={s?.billingDay ? `יום חיוב: ${s.billingDay}` : undefined} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'overview', label: 'מנוי ופרטים' }, ...(a.card || s?.plan.features?.card ? [{ key: 'card' as const, label: 'כרטיס ביקור' }] : []), { key: 'plaques', label: 'גלופות', count: a.assignments.length }, ...(can('finance.read') ? [{ key: 'payments' as const, label: 'תשלומים', count: payments.length }] : []), { key: 'messages', label: 'הודעות', count: notifications.length }, { key: 'history', label: 'היסטוריה' }]} />
      {tab === 'overview' && (
        <div className="grid lg:grid-cols-2 gap-5">
          <Section title="פרטי מפרסם" actions={can('advertisers.write') && <Button size="sm" variant="ghost" onClick={() => setModal('phone')}>שינוי טלפון</Button>}>
            <KV items={[['טלפון', <span className="num">{phone(a.phone)}</span>], ['וואטסאפ', <span className="num">{phone(a.whatsapp)}</span>], ['דוא״ל', a.email], ['הסכמה לדיוור', a.contactConsent ? 'כן' : 'לא'], ['הצטרף', date(a.createdAt)], ['הסכמים', a.agreementAcceptances.map((x: any) => `${x.agreement.title} ${x.agreement.version} (${date(x.acceptedAt)})`).join(' · ') || '—'], ['הערות', a.notes]]} />
          </Section>
          {s && (
            <Section title="מנוי ותנאים" actions={can('advertisers.write') && <div className="flex flex-wrap gap-1.5">
              {can('advertisers.terms') && <Button size="sm" variant="secondary" onClick={() => setModal('plan')}>שינוי מסלול / מחיר</Button>}
              {s.status === 'ACTIVE' && <Button size="sm" variant="secondary" onClick={() => reason.ask({ title: 'הקפאת מנוי', label: 'סיבה', confirm: 'הקפאה', run: (r) => subAct(s.id, 'freeze')({ reason: r }) })}>הקפאה</Button>}
              {['FROZEN', 'PAST_DUE'].includes(s.status) && <Button size="sm" variant="secondary" onClick={() => subAct(s.id, 'reactivate')().then(() => toast.ok('הופעל מחדש'), toast.err)}>הפעלה מחדש</Button>}
              {!['CANCELLED', 'REJECTED'].includes(s.status) && <Button size="sm" variant="danger" onClick={() => reason.ask({ title: 'ביטול מנוי', label: 'סיבת הביטול (תיפתח משימת איסוף גלופה)', confirm: 'ביטול מנוי', danger: true, run: (r) => subAct(s.id, 'cancel')({ reason: r }) })}>ביטול</Button>}
            </div>}>
              <KV items={[
                ['סטטוס', <StatusBadge map={SUB_STATUS} value={s.status} />], ['מסלול', s.plan.name], ['מחיר חודשי', <span className="num">{ils(s.priceMonthly)}</span>], ['דמי הצטרפות', <span className="num">{ils(s.joinFee)}</span>],
                ['מארח', s.host ? <Link className="underline" to={`/admin/hosts/${s.hostId}`}>{s.host.businessName}</Link> : '—'], ['הופעל', date(s.activatedAt)], ['יום חיוב', s.billingDay ?? '—'], ['כרטיס', s.cardLast4 ? <span className="num">•••• {s.cardLast4} ({s.cardExpiry})</span> : '—'],
                ['הטבה', s.benefit ? `${s.benefit.description}${s.benefit.price ? ` · ${ils(s.benefit.price)}` : ''}` : '—'], ['תנאים מיוחדים', s.specialTerms],
              ]} />
              {can('advertisers.terms') && <div className="flex flex-wrap gap-1.5 mt-4">
                <Button size="sm" variant="ghost" onClick={() => setModal('transfer')}>העברה למארח אחר</Button>
                <Button size="sm" variant="ghost" onClick={() => setModal('benefit')}>הטבה</Button>
                {s.billingDay && <Button size="sm" variant="ghost" onClick={() => setModal('billingDay')}>שינוי יום חיוב</Button>}
                {can('finance.write') && s.hasPaymentMethod && <Button size="sm" variant="ghost" onClick={() => setModal('charge')}>חיוב חד-פעמי</Button>}
                {can('finance.paylink') && <Button size="sm" variant="ghost" onClick={() => api.post(`/api/admin/subscriptions/${s.id}/pay-link`).then(() => toast.ok('נשלח קישור לעדכון אמצעי תשלום'), toast.err)}>שליחת קישור לעדכון תשלום</Button>}
              </div>}
            </Section>
          )}
          {tracking && (
            <Section title="מעקב גלופה">
              <div className="grid gap-2">{tracking.steps.map((st: any) => <div key={st.key} className="flex justify-between text-sm"><span className={st.done ? '' : 'text-ink-400'}>{st.done ? '✓ ' : '○ '}{st.label}</span><span className="text-ink-400">{date(st.date)}</span></div>)}</div>
            </Section>
          )}
          <History type="Advertiser" id={id!} limit={5} onMore={() => setTab('history')} title="פעילות אחרונה" />
          {home?.card && <Section title="קישורים"><KV items={[['כרטיס', <a className="text-brand-700 underline ltr" href={`/c/${home.card.slug}`} target="_blank">/c/{home.card.slug}</a>], ['QR', home.card.plaqueUrl ? <span className="ltr text-xs">{home.card.plaqueUrl}</span> : '—']]} /></Section>}
        </div>
      )}
      {tab === 'card' && <AdminCard a={a} />}
      {tab === 'plaques' && (
        <Card><Table rows={a.assignments} cols={[
          { key: 'code', label: 'גלופה', render: (r: any) => <Link className="num underline" to={`/admin/plaques/${r.plaque.id}`}>{r.plaque.code}</Link> },
          { key: 'host', label: 'מארח', render: (r: any) => r.host.businessName },
          { key: 'phys', label: 'מצב פיזי', render: (r: any) => PHYSICAL[r.plaque.physicalStatus] },
          { key: 'route', label: 'ניתוב', render: (r: any) => <StatusBadge map={ROUTE} value={r.plaque.route?.status} /> },
          { key: 'from', label: 'שיוך', render: (r: any) => `${date(r.startedAt)}${r.endedAt ? ` – ${date(r.endedAt)}` : ''}` },
          { key: 'end', label: 'סיום', render: (r: any) => r.endReason ?? (live.includes(r) ? <Badge tone="green">פעיל</Badge> : '—') },
        ]} /></Card>
      )}
      {tab === 'payments' && (
        <Card><Table rows={payments} cols={[
          { key: 'createdAt', label: 'תאריך', sort: (r: any) => r.createdAt, render: (r: any) => date(r.createdAt) },
          { key: 'kind', label: 'סוג', render: (r: any) => PAYMENT_KIND[r.kind] },
          { key: 'period', label: 'תקופה', render: (r: any) => <span className="num text-xs">{r.periodKey}</span> },
          { key: 'amount', label: 'סכום', render: (r: any) => <span className="num">{ils(r.amount)}{r.refundedAmount ? <span className="text-xs text-red-600"> (−{ils(r.refundedAmount)})</span> : null}</span> },
          { key: 'status', label: 'סטטוס', render: (r: any) => <StatusBadge map={PAYMENT} value={r.status} /> },
          { key: 'doc', label: 'מסמך', render: (r: any) => r.documents.map((d: any) => <a key={d.id} target="_blank" href={`/api/admin/documents/${d.id}`} className="underline num text-xs me-2">{d.number}</a>) },
          { key: 'act', label: '', render: (r: any) => <div className="flex gap-1">
            {can('finance.write') && ['FAILED', 'UNKNOWN'].includes(r.status) && <Button size="sm" variant="secondary" onClick={() => api.post(`/api/admin/payments/${r.id}/retry`).then(() => { toast.ok('נשלח לחיוב'); qc.invalidateQueries(); }, toast.err)}>ניסיון חוזר</Button>}
            {can('refunds.prepare') && ['SUCCEEDED', 'PARTIALLY_REFUNDED'].includes(r.status) && <Button size="sm" variant="ghost" onClick={() => { setRefundPayment(r); setModal('refund'); }}>החזר</Button>}
          </div> },
        ]} /></Card>
      )}
      {tab === 'messages' && (
        <Card><Table rows={notifications} cols={[{ key: 'createdAt', label: 'זמן', render: (r: any) => dateTime(r.createdAt) }, { key: 'channel', label: 'ערוץ', render: (r: any) => <Badge>{r.channel}</Badge> }, { key: 'templateKey', label: 'תבנית' }, { key: 'body', label: 'תוכן', render: (r: any) => <span className="line-clamp-2 text-xs">{r.templateKey === 'otp_code' ? '••••••' : r.body}</span> }, { key: 'status', label: 'סטטוס', render: (r: any) => <Badge tone={r.status === 'FAILED' ? 'red' : 'gray'}>{r.status}</Badge> }]} /></Card>
      )}
      {tab === 'history' && <>
        <History type="Advertiser" id={id!} />
        {can('advertisers.write') && (
          <Card className="mt-4">
            <div className="text-sm font-semibold">פרטיות</div>
            <p className="text-sm text-ink-500 mt-1 leading-6">עיון: הורדת כל המידע שנשמר על המפרסם. מחיקה: הסרת הפרטים האישיים לאחר סיום המנוי, רק באישור עובד נוסף. רשומות כספיות ומסמכי מס נשמרים כנדרש בחוק.</p>
            <div className="flex flex-wrap gap-2 mt-3">
              <a className="h-10 px-4 rounded-xl border border-paper-300 bg-white text-sm font-medium inline-flex items-center hover:bg-paper-50" href={`/api/admin/advertisers/${id}/privacy-export`} download>הורדת המידע (JSON)</a>
              {!a.anonymizedAt && <Button variant="ghost" onClick={() => reason.ask({ title: 'בקשת מחיקת פרטים אישיים', label: 'סיבה / מקור הבקשה', confirm: 'שליחה לאישור', danger: true, run: (r) => api.post(`/api/admin/advertisers/${id}/privacy-erase`, { reason: r }).then(() => toast.ok('הבקשה נשלחה לאישור עובד נוסף (תור האישורים)')) })}>בקשת מחיקת פרטים</Button>}
              {a.anonymizedAt && <Badge tone="gray">הפרטים הוסרו ב-{date(a.anonymizedAt)}</Badge>}
            </div>
          </Card>
        )}
      </>}
      {s && <SubscriptionModals modal={modal} close={() => setModal(null)} s={s} advertiserId={id!} payment={refundPayment} />}
      {reason.dialog}
    </div>
  );
}

function AdminCard({ a }: { a: any }) {
  const nav = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const qc = useQueryClient();
  const c = a.card;
  // A new card must show up at once in the cards list and the gallery (both cached under ['cards', …]).
  const create = useMutation({ mutationFn: () => api.post<any>(`/api/admin/advertisers/${a.id}/card`), onSuccess: async (r) => { await qc.invalidateQueries({ queryKey: ['cards'] }); nav(`/admin/cards/${r.id}?created=1`); }, onError: toast.err });
  if (!c) {
    return (
      <Section title="כרטיס ביקור דיגיטלי">
        <p className="text-sm text-ink-500 mb-3">למפרסם עדיין אין כרטיס ביקור. אפשר ליצור כרטיס מתוך הפרטים הקיימים שלו ולערוך אותו מיד.</p>
        {can('advertisers.write') ? <Button loading={create.isPending} disabled={create.isPending} onClick={() => create.mutate()}>יצירת כרטיס ביקור</Button> : <Notice tone="sand">אין לך הרשאה ליצור כרטיס.</Notice>}
      </Section>
    );
  }
  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-5 items-start">
      <Section title="כרטיס ביקור דיגיטלי" actions={<Link to={`/admin/cards/${c.id}`} className="inline-flex items-center h-9 px-4 rounded-xl bg-ink-800 text-white text-sm font-medium">ניהול הכרטיס</Link>}>
        <div className="text-sm grid gap-2">
          <div>כתובת קבועה: <a className="ltr text-brand-700 underline" href={`/c/${c.slug}${c.status === 'ACTIVE' ? '' : '?preview=1'}`} target="_blank" rel="noopener">/c/{c.slug}</a></div>
          <div>סטטוס: <Badge tone={c.status === 'ACTIVE' ? 'green' : c.status === 'INACTIVE' ? 'red' : 'amber'}>{({ DRAFT: 'טיוטה – טרם פורסם', ACTIVE: 'מפורסם', INACTIVE: 'מושבת' } as Record<string, string>)[c.status] ?? c.status}</Badge> · גרסה <span className="num">{c.version}</span> · עודכן {dateTime(c.updatedAt)}</div>
          <p className="text-ink-500">עריכה, פרסום והשבתה מתבצעים במסך ניהול הכרטיס.</p>
        </div>
      </Section>
      <CardPreview data={c.data} template={c.template} icon={a.category.icons?.[0]?.svg} category={a.category.name} compact />
    </div>
  );
}

function SubscriptionModals({ modal, close, s, advertiserId, payment }: { modal: string | null; close: () => void; s: any; advertiserId: string; payment: any }) {
  const qc = useQueryClient();
  const toast = useToast();
  const plans = useQuery({ queryKey: ['plans-admin'], queryFn: () => api.get<any[]>('/api/admin/plans'), enabled: modal === 'plan' });
  const hosts = useQuery({ queryKey: ['hosts-active'], queryFn: () => api.get<any>('/api/admin/hosts?status=ACTIVE&pageSize=500'), enabled: modal === 'transfer' });
  const [f, setF] = useState<any>({});
  const done = (msg = 'בוצע') => { toast.ok(msg); qc.invalidateQueries(); close(); setF({}); };
  const run = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: toast.err });
  const u = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const footer = (label: string, fn: () => Promise<unknown>, msg?: string) => <><Button loading={run.isPending} onClick={() => run.mutate(fn, { onSuccess: () => done(msg) })}>{label}</Button><Button variant="ghost" onClick={close}>ביטול</Button></>;
  return (
    <>
      <Modal open={modal === 'plan'} onClose={close} title="שינוי מסלול / מחיר" footer={footer('שמירה', () => api.post(`/api/admin/subscriptions/${s.id}/plan`, { planId: f.planId, price: f.price ? Math.round(Number(f.price) * 100) : undefined }))}>
        <div className="grid gap-3">
          <Field label="מסלול"><Select value={f.planId ?? ''} onChange={u('planId')} aria-label="בחירה…"><option value="">בחירה…</option>{plans.data?.filter((p) => p.monthlyPrice !== null && p.id !== s.planId).map((p) => <option key={p.id} value={p.id}>{p.name} · {ils(p.monthlyPrice)}</option>)}</Select></Field>
          <Field label="מחיר מיוחד (₪, רשות)" hint="ריק = מחיר המסלול"><Input type="number" value={f.price ?? ''} onChange={u('price')} /></Field>
          <Notice tone="sand">השינוי חל מהחיוב הבא ונרשם ביומן. הודעה תישלח ללקוח.</Notice>
        </div>
      </Modal>
      <Modal open={modal === 'charge'} onClose={close} title="חיוב חד-פעמי" footer={footer('חיוב', () => api.post(`/api/admin/subscriptions/${s.id}/charge`, { amount: Math.round(Number(f.amount) * 100), description: f.description }), 'החיוב נשלח')}>
        <div className="grid gap-3"><Field label="סכום (₪)"><Input type="number" value={f.amount ?? ''} onChange={u('amount')} /></Field><Field label="תיאור"><Input value={f.description ?? ''} onChange={u('description')} /></Field></div>
      </Modal>
      <Modal open={modal === 'refund'} onClose={close} title="בקשת החזר / זיכוי" footer={footer('שליחה לאישור', () => api.post(`/api/admin/payments/${payment?.id}/refund`, { amount: Math.round(Number(f.amount) * 100), reason: f.reason, kind: f.kind ?? 'REFUND' }), 'הבקשה נשלחה לאישור')}>
        <div className="grid gap-3">
          <div className="text-sm text-ink-500">תשלום: {ils(payment?.amount)} · הוחזר: {ils(payment?.refundedAmount)}</div>
          <Field label="סוג"><Select value={f.kind ?? 'REFUND'} onChange={u('kind')}><option value="REFUND">החזר לכרטיס</option><option value="CREDIT">זיכוי (מסמך בלבד)</option></Select></Field>
          <Field label="סכום (₪)"><Input type="number" value={f.amount ?? ''} onChange={u('amount')} /></Field>
          <Field label="סיבה"><Textarea value={f.reason ?? ''} onChange={u('reason')} rows={2} /></Field>
          <Notice tone="sand">החזר דורש אישור בעל הרשאה. העמלה למארח תקוזז אוטומטית.</Notice>
        </div>
      </Modal>
      <Modal open={modal === 'transfer'} onClose={close} title="העברה למארח אחר" footer={footer('העברה', () => api.post(`/api/admin/subscriptions/${s.id}/transfer`, { hostId: f.hostId }))}>
        <Field label="מארח חדש"><Select value={f.hostId ?? ''} onChange={u('hostId')} aria-label="בחירה…"><option value="">בחירה…</option>{hosts.data?.rows.filter((h: any) => h.id !== s.hostId).map((h: any) => <option key={h.id} value={h.id}>{h.businessName} · {h.city}</option>)}</Select></Field>
        <Notice tone="sand" className="mt-3">תיפתח משימת איסוף אצל המארח הנוכחי והתקנה אצל החדש. העמלות יעברו לפי תאריך ההעברה.</Notice>
      </Modal>
      <Modal open={modal === 'benefit'} onClose={close} title="הטבה למנוי" footer={<>{footer('שמירה', () => api.post(`/api/admin/subscriptions/${s.id}/benefit`, { benefit: { description: f.description, price: f.price ? Math.round(Number(f.price) * 100) : undefined } }))}<Button variant="ghost" onClick={() => run.mutate(() => api.post(`/api/admin/subscriptions/${s.id}/benefit`, { benefit: null }), { onSuccess: () => done() })}>הסרת הטבה</Button></>}>
        <div className="grid gap-3"><Field label="תיאור ההטבה"><Input value={f.description ?? s.benefit?.description ?? ''} onChange={u('description')} /></Field><Field label="מחיר בתקופת ההטבה (₪, רשות)"><Input type="number" value={f.price ?? ''} onChange={u('price')} /></Field></div>
      </Modal>
      <Modal open={modal === 'billingDay'} onClose={close} title="שינוי יום חיוב" footer={footer('שמירה', () => api.post(`/api/admin/subscriptions/${s.id}/billing-day`, { day: Number(f.day ?? (s.billingDay === 1 ? 15 : 1)) }))}>
        <Field label="יום חיוב"><Select value={f.day ?? (s.billingDay === 1 ? 15 : 1)} onChange={u('day')}><option value={1}>1 לחודש</option><option value={15}>15 לחודש</option></Select></Field>
      </Modal>
      <Modal open={modal === 'phone'} onClose={close} title="שינוי מספר טלפון (ע״י נציג)" footer={footer('עדכון', () => api.post(`/api/admin/advertisers/${advertiserId}/phone`, { phone: f.phone, whatsappToo: f.wa !== false }))}>
        <div className="grid gap-3"><Field label="מספר חדש"><Input value={f.phone ?? ''} onChange={u('phone')} className="ltr text-right" /></Field><Checkbox checked={f.wa !== false} onChange={(v) => setF({ ...f, wa: v })}>לעדכן גם וואטסאפ (יעד הסריקות)</Checkbox><Notice tone="amber">יש לוודא את זהות הלקוח לפני שינוי. הפעולה נרשמת ביומן.</Notice></div>
      </Modal>
      <Modal open={modal === 'msg'} onClose={close} title="הודעה למפרסם" footer={footer('שליחה', () => api.post('/api/admin/messages/send', { to: 'ADVERTISER', id: advertiserId, body: f.body, channel: f.channel || undefined }), 'ההודעה נשלחה')}>
        <div className="grid gap-3"><Field label="ערוץ"><Select value={f.channel ?? ''} onChange={u('channel')} aria-label="וואטסאפ (ברירת מחדל)"><option value="">וואטסאפ (ברירת מחדל)</option><option value="SMS">SMS</option><option value="EMAIL">דוא״ל</option></Select></Field><Field label="תוכן"><Textarea value={f.body ?? ''} onChange={u('body')} rows={5} /></Field></div>
      </Modal>
    </>
  );
}

// ───── Join requests ─────
export function Requests() {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const reason = useReasonDialog();
  const [status, setStatus] = useState('');
  const q = useQuery({ queryKey: ['requests', status], queryFn: () => api.get<any[]>(`/api/admin/requests${qs({ status })}`) });
  const STATUS: Record<string, { label: string; tone: any }> = { IN_PROGRESS: { label: 'בהרשמה', tone: 'gray' }, PENDING_HOST: { label: 'ממתין למארח', tone: 'amber' }, HOST_APPROVED: { label: 'אושר – ממתין לתשלום', tone: 'blue' }, HOST_REJECTED: { label: 'נדחה ע״י המארח', tone: 'red' }, PAYMENT_FAILED: { label: 'תשלום נכשל', tone: 'red' } };
  const act = (path: string) => api.post(path).then(() => { toast.ok('בוצע'); qc.invalidateQueries({ queryKey: ['requests'] }); }, toast.err);
  return (
    <div>
      <PageHeader title="בקשות הצטרפות" subtitle="הרשמות שטרם הושלמו – ממתינות למארח, לתשלום או נעצרו באמצע" />
      <Card>
        <div className="flex gap-2 mb-4"><Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-56 h-10"><option value="">כל הפתוחות</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <Table rows={q.data!} cols={[
            { key: 'name', label: 'שם', sort: (r: any) => r.fullName, render: (r: any) => <div><div className="font-medium">{r.fullName ?? '—'}</div><div className="text-xs text-ink-400 num">{phone(r.phone)}</div></div> },
            { key: 'category', label: 'תחום', render: (r: any) => r.category ?? '—' },
            { key: 'host', label: 'מארח', render: (r: any) => r.host ?? <Badge tone="amber">ללא מארח</Badge> },
            { key: 'plan', label: 'מסלול', render: (r: any) => r.plan ? `${r.plan} · ${ils(r.price)}` : '—' },
            { key: 'status', label: 'סטטוס', render: (r: any) => <Badge tone={STATUS[r.status]?.tone}>{STATUS[r.status]?.label ?? r.status}</Badge> },
            { key: 'step', label: 'שלב', render: (r: any) => <span className="text-xs text-ink-400">{r.step}</span> },
            { key: 'approval', label: 'אישור מארח', render: (r: any) => r.approval ? <span className="text-xs">{date(r.approval.sentAt)}{r.approval.reminders ? ` · ${r.approval.reminders} תזכורות` : ''}{r.approval.reason ? ` · ${r.approval.reason}` : ''}</span> : '—' },
            { key: 'last', label: 'פעילות אחרונה', sort: (r: any) => r.lastActivityAt, render: (r: any) => dateTime(r.lastActivityAt) },
            { key: 'act', label: '', render: (r: any) => can('advertisers.write') && <div className="flex gap-1">
              {r.status === 'PENDING_HOST' && <Button size="sm" variant="secondary" onClick={() => act(`/api/admin/requests/${r.id}/remind-host`)}>תזכורת למארח</Button>}
              {r.status === 'PENDING_HOST' && can('terms.approve') && <Button size="sm" variant="ghost" onClick={() => reason.ask({ title: 'אישור ללא המארח', label: 'נימוק (דורש הפעלה בהגדרות + אישור)', confirm: 'שליחה לאישור', run: (x) => api.post(`/api/admin/requests/${r.id}/override-host`, { reason: x }) })}>עקיפה</Button>}
              {['IN_PROGRESS', 'HOST_APPROVED', 'PAYMENT_FAILED'].includes(r.status) && <Button size="sm" variant="ghost" onClick={() => act(`/api/admin/requests/${r.id}/resume-link`)}>שליחת קישור המשך</Button>}
            </div> },
          ]} />
        )}
      </Card>
      {reason.dialog}
    </div>
  );
}
