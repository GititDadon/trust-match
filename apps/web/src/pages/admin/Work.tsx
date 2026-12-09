// Work center (spec p.62-64, p.80): alerts, work tasks, and the approval queue (four-eyes; requester can't self-approve).
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dateTime } from '../../lib/format';
import { Badge, Button, Card, Checkbox, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea, useToast } from '../../ui/kit';

export const entityHref = (type?: string | null, id?: string | null) => {
  if (!type || !id) return null;
  const m: Record<string, string> = { Host: '/admin/hosts/', Advertiser: '/admin/advertisers/', Plaque: '/admin/plaques/', Category: '/admin/catalog/' };
  if (type === 'Payment') return `/admin/finance?payment=${id}`;
  if (type === 'Payout') return '/admin/payouts';
  if (type === 'Refund') return '/admin/finance?tab=refunds';
  return m[type] ? m[type] + id : null;
};
const SEV: Record<string, any> = { INFO: 'blue', WARNING: 'amber', CRITICAL: 'red' };
const TASK_TYPES: Record<string, string> = { SUPPORT: 'שירות', CANCELLATION_REQUEST: 'בקשת ביטול', DESIGN: 'עיצוב', MESSAGE_FAILURE: 'כשל הודעה', COLLECTION: 'איסוף', REPAIR: 'תיקון', OPS: 'תפעול' };
const APPROVAL_TYPES: Record<string, string> = {
  DESIGN_TO_PRODUCTION: 'עיצוב לייצור', PAYOUT: 'תשלום למארח', REFUND: 'החזר כספי', COMMISSION_CHANGE: 'שינוי עמלה', INSTALL_FINAL: 'אישור התקנה סופי',
  PLAN_PRICE_EXISTING: 'מחיר למנויים קיימים', HOST_APPROVAL_OVERRIDE: 'עקיפת אישור מארח', HOST_TERMINATE_BALANCE: 'סיום מארח עם יתרה', PRODUCTION_ORDER: 'הזמנת ייצור', BANK_REVEAL: 'חשיפת פרטי בנק', PRIVACY_ERASE: 'מחיקת פרטים אישיים',
};
const APPROVAL_STATUS: Record<string, any> = { PENDING: ['ממתין', 'amber'], APPROVED: ['אושר', 'blue'], EXECUTED: ['בוצע', 'green'], REJECTED: ['נדחה', 'gray'], FAILED: ['נכשל בביצוע', 'red'] };

type WTab = 'alerts' | 'tasks' | 'approvals';
export function Work() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as WTab) ?? 'alerts';
  const counts = useQuery({ queryKey: ['work-counts'], queryFn: async () => {
    const [a, t, p] = await Promise.all([api.get<any>('/api/admin/alerts'), api.get<any[]>('/api/admin/tasks'), api.get<any[]>('/api/admin/approvals')]);
    return { alerts: a.alerts.length, tasks: t.length, approvals: p.length };
  } });
  return (
    <div>
      <PageHeader title="התראות, משימות ואישורים" subtitle="כל מה שדורש טיפול של הצוות" />
      <Tabs value={tab} onChange={(t) => setSp({ tab: t })} tabs={[
        { key: 'alerts', label: 'התראות', count: counts.data?.alerts }, { key: 'tasks', label: 'משימות', count: counts.data?.tasks }, { key: 'approvals', label: 'תור אישורים', count: counts.data?.approvals },
      ]} />
      <div className="mt-5">{tab === 'alerts' ? <Alerts /> : tab === 'tasks' ? <Tasks /> : <Approvals />}</div>
    </div>
  );
}

function Alerts() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ status: '', type: '', mine: '' });
  const q = useQuery({ queryKey: ['alerts', f], queryFn: () => api.get<any>(`/api/admin/alerts${qs(f)}`) });
  const upd = useMutation({ mutationFn: ({ id, ...b }: any) => api.post(`/api/admin/alerts/${id}`, b), onSuccess: () => { toast.ok('ההתראה עודכנה'); qc.invalidateQueries({ queryKey: ['alerts'] }); qc.invalidateQueries({ queryKey: ['work-counts'] }); }, onError: toast.err });
  return (
    <Card>
      <div className="flex flex-wrap gap-2 mb-4">
        <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} className="w-40 h-10"><option value="">פתוחות</option><option value="OPEN">חדשות</option><option value="ACK">בטיפול</option><option value="CLOSED">סגורות</option></Select>
        <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className="w-52 h-10"><option value="">כל הסוגים</option>{Object.entries(q.data?.types ?? {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select>
        <Button size="sm" variant={f.mine ? 'primary' : 'secondary'} className="h-10" onClick={() => setF({ ...f, mine: f.mine ? '' : '1' })}>שלי</Button>
      </div>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !q.data.alerts.length ? <Empty title="אין התראות פתוחות" /> : (
        <div className="grid gap-2">
          {q.data.alerts.map((a: any) => {
            const href = entityHref(a.entityType, a.entityId);
            return (
              <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-sand-200 px-4 py-3">
                <Badge tone={SEV[a.severity] ?? 'gray'}>{q.data.types[a.type] ?? a.type}</Badge>
                <div className="flex-1 min-w-48">
                  <div className="font-medium">{href ? <Link to={href} className="hover:underline">{a.title}</Link> : a.title}</div>
                  <div className="text-xs text-navy-400 num">{dateTime(a.createdAt)}{a.assignee && ` · ${a.assignee.name}`}{a.status === 'ACK' && ' · בטיפול'}</div>
                </div>
                {a.status !== 'CLOSED' && <div className="flex gap-1.5">
                  {!a.assigneeId && <Button size="sm" variant="secondary" onClick={() => upd.mutate({ id: a.id, assigneeId: me!.id, status: 'ACK' })}>אני מטפל</Button>}
                  {a.status === 'OPEN' && a.assigneeId && <Button size="sm" variant="secondary" onClick={() => upd.mutate({ id: a.id, status: 'ACK' })}>בטיפול</Button>}
                  <Button size="sm" variant="outline" onClick={() => upd.mutate({ id: a.id, status: 'CLOSED' })}>סגירה</Button>
                </div>}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function Tasks() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ status: '', type: '', mine: '' });
  const [newOpen, setNewOpen] = useState(false);
  const [closing, setClosing] = useState<any>(null);
  const [note, setNote] = useState('');
  const q = useQuery({ queryKey: ['tasks', f], queryFn: () => api.get<any[]>(`/api/admin/tasks${qs(f)}`) });
  const upd = useMutation({ mutationFn: ({ id, ...b }: any) => api.post(`/api/admin/tasks/${id}`, b), onSuccess: () => { toast.ok('המשימה עודכנה'); qc.invalidateQueries({ queryKey: ['tasks'] }); qc.invalidateQueries({ queryKey: ['work-counts'] }); setClosing(null); }, onError: toast.err });
  return (
    <Card>
      <div className="flex flex-wrap gap-2 mb-4">
        <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} className="w-40 h-10"><option value="">פתוחות</option><option value="OPEN">חדשות</option><option value="IN_PROGRESS">בטיפול</option><option value="DONE">הושלמו</option></Select>
        <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className="w-44 h-10"><option value="">כל הסוגים</option>{Object.entries(TASK_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Button size="sm" variant={f.mine ? 'primary' : 'secondary'} className="h-10" onClick={() => setF({ ...f, mine: f.mine ? '' : '1' })}>שלי</Button>
        <div className="flex-1" />
        <Button className="h-10" onClick={() => setNewOpen(true)}>+ משימה</Button>
      </div>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !q.data!.length ? <Empty title="אין משימות פתוחות" /> : (
        <div className="grid gap-2">
          {q.data!.map((t: any) => {
            const href = entityHref(t.entityType, t.entityId);
            return (
              <div key={t.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-sand-200 px-4 py-3">
                <Badge tone="navy">{TASK_TYPES[t.type] ?? t.type}</Badge>
                <div className="flex-1 min-w-48">
                  <div className="font-medium">{href ? <Link to={href} className="hover:underline">{t.title}</Link> : t.title}</div>
                  {t.details && <div className="text-sm text-navy-500">{t.details}</div>}
                  <div className="text-xs text-navy-400 num">{dateTime(t.createdAt)}{t.assignee && ` · ${t.assignee.name}`}{t.dueAt && ` · יעד ${dateTime(t.dueAt)}`}{t.closeNote && ` · ${t.closeNote}`}</div>
                </div>
                {t.status !== 'DONE' && <div className="flex gap-1.5">
                  {t.status === 'OPEN' && <Button size="sm" variant="secondary" onClick={() => upd.mutate({ id: t.id, status: 'IN_PROGRESS', assigneeId: t.assigneeId ?? me!.id })}>התחלת טיפול</Button>}
                  <Button size="sm" variant="outline" onClick={() => { setNote(''); setClosing(t); }}>סגירה</Button>
                </div>}
              </div>
            );
          })}
        </div>
      )}
      <Modal open={!!closing} onClose={() => setClosing(null)} title="סגירת משימה" footer={<><Button disabled={note.trim().length < 2} loading={upd.isPending} onClick={() => upd.mutate({ id: closing.id, status: 'DONE', closeNote: note })}>סגירה</Button><Button variant="ghost" onClick={() => setClosing(null)}>ביטול</Button></>}>
        <Field label="הערת סגירה (חובה)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
      <NewTask open={newOpen} onClose={() => setNewOpen(false)} />
    </Card>
  );
}

function NewTask({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ type: 'SUPPORT', title: '', details: '', dueAt: '' });
  const m = useMutation({ mutationFn: () => api.post('/api/admin/tasks', { ...f, dueAt: f.dueAt || undefined, details: f.details || undefined }), onSuccess: () => { toast.ok('המשימה נוצרה'); qc.invalidateQueries({ queryKey: ['tasks'] }); onClose(); setF({ type: 'SUPPORT', title: '', details: '', dueAt: '' }); }, onError: toast.err });
  return (
    <Modal open={open} onClose={onClose} title="משימה חדשה" footer={<><Button loading={m.isPending} disabled={f.title.length < 2} onClick={() => m.mutate()}>יצירה</Button><Button variant="ghost" onClick={onClose}>ביטול</Button></>}>
      <div className="grid gap-3">
        <Field label="סוג"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(TASK_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="כותרת" required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="פרטים"><Textarea value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></Field>
        <Field label="תאריך יעד"><Input type="datetime-local" value={f.dueAt} onChange={(e) => setF({ ...f, dueAt: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function Approvals() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [all, setAll] = useState(false);
  const [deciding, setDeciding] = useState<{ r: any; decision: 'APPROVE' | 'REJECT' } | null>(null);
  const [note, setNote] = useState('');
  const q = useQuery({ queryKey: ['approvals', all], queryFn: () => api.get<any[]>(`/api/admin/approvals${qs({ status: all ? 'all' : 'open' })}`) });
  const m = useMutation({
    mutationFn: () => api.post<any>(`/api/admin/approvals/${deciding!.r.id}`, { decision: deciding!.decision, note: note || undefined }),
    onSuccess: (r) => { toast.ok(r?.status === 'EXECUTED' ? 'אושר ובוצע' : r?.status === 'REJECTED' ? 'נדחה' : r?.status === 'FAILED' ? 'האישור נרשם אך הביצוע נכשל' : 'האישור נרשם, ממתין למאשר נוסף'); setDeciding(null); qc.invalidateQueries(); },
    onError: toast.err,
  });
  return (
    <Card>
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <p className="text-sm text-navy-500">פעולות רגישות מבוצעות רק לאחר אישור. מגיש הבקשה אינו יכול לאשר אותה בעצמו.</p>
        <Checkbox checked={all} onChange={setAll}>הצגת היסטוריה</Checkbox>
      </div>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !q.data!.length ? <Empty title="אין בקשות הממתינות לאישור" /> : (
        <div className="grid gap-2">
          {q.data!.map((r: any) => {
            const st = APPROVAL_STATUS[r.status] ?? [r.status, 'gray'];
            const mine = r.requestedById === me?.id;
            const href = entityHref(r.entityType, r.entityId);
            return (
              <div key={r.id} className="rounded-xl border border-sand-200 px-4 py-3 flex flex-wrap items-center gap-3">
                <Badge tone="navy">{APPROVAL_TYPES[r.type] ?? r.type}</Badge>
                <div className="flex-1 min-w-56">
                  <div className="font-medium">{href ? <Link to={href} className="hover:underline">{r.title}</Link> : r.title}</div>
                  <div className="text-xs text-navy-400 num">{dateTime(r.createdAt)} · הוגש ע״י {r.requestedBy ?? 'מערכת'} · אישורים {(r.approvals as any[]).length}/{r.requiredApprovals}{r.decidedBy && ` · הוחלט ע״י ${r.decidedBy}`}</div>
                  {r.note && <div className="text-sm text-navy-500 mt-0.5">{r.note}</div>}
                  {r.failureReason && <div className="text-sm text-red-600 mt-0.5">{r.failureReason}</div>}
                </div>
                <Badge tone={st[1]}>{st[0]}</Badge>
                {['PENDING', 'FAILED'].includes(r.status) && (
                  mine ? <span className="text-xs text-navy-400">בקשה שלך</span> : <div className="flex gap-1.5">
                    <Button size="sm" variant="teal" onClick={() => { setNote(''); setDeciding({ r, decision: 'APPROVE' }); }}>{r.status === 'FAILED' ? 'ניסיון חוזר' : 'אישור'}</Button>
                    <Button size="sm" variant="outline" onClick={() => { setNote(''); setDeciding({ r, decision: 'REJECT' }); }}>דחייה</Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <Modal open={!!deciding} onClose={() => setDeciding(null)} title={deciding?.decision === 'APPROVE' ? 'אישור בקשה' : 'דחיית בקשה'} footer={<>
        <Button variant={deciding?.decision === 'REJECT' ? 'danger' : 'teal'} loading={m.isPending} disabled={deciding?.decision === 'REJECT' && note.trim().length < 3} onClick={() => m.mutate()}>{deciding?.decision === 'APPROVE' ? 'אישור' : 'דחייה'}</Button>
        <Button variant="ghost" onClick={() => setDeciding(null)}>ביטול</Button>
      </>}>
        <div className="grid gap-3">
          <div className="font-medium">{deciding?.r.title}</div>
          <pre className="text-xs bg-sand-50 rounded-xl p-3 overflow-x-auto ltr text-left">{JSON.stringify(deciding?.r.payload, null, 2)}</pre>
          <Field label={deciding?.decision === 'REJECT' ? 'סיבת הדחייה (חובה)' : 'הערה'}><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
        </div>
      </Modal>
    </Card>
  );
}
