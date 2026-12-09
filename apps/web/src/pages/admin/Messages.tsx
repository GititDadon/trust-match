// Communication center (spec p.61, p.79): templates (edit/preview), message log with resend, manual & bulk sends.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dateTime } from '../../lib/format';
import { Badge, Button, Card, Checkbox, ErrorBox, Field, Input, Loading, Modal, Notice, PageHeader, Section, Select, Stat, Table, Tabs, Textarea, useToast } from '../../ui/kit';
import { Pager } from './Hosts';

const CHANNEL: Record<string, string> = { WHATSAPP: 'WhatsApp', SMS: 'SMS', EMAIL: 'דוא״ל', WHATSAPP_EMAIL: 'WhatsApp + דוא״ל' };
const MSG_STATUS: Record<string, any> = { QUEUED: ['בתור', 'gray'], SENT: ['נשלח', 'blue'], DELIVERED: ['נמסר', 'green'], READ: ['נקרא', 'teal'], FAILED: ['נכשל', 'red'], SKIPPED_NO_CONSENT: ['לא נשלח – אין הסכמה', 'amber'] };
const AUD: Record<string, string> = { ADVERTISERS: 'מפרסמים', HOSTS: 'מארחים', STAFF: 'צוות' };

type MTab = 'templates' | 'log' | 'bulk';
export function Messages() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as MTab) ?? 'templates';
  const prov = useQuery({ queryKey: ['msg-provider'], queryFn: () => api.get<any>('/api/admin/messages/provider') });
  return (
    <div>
      <PageHeader title="מרכז תקשורת" subtitle="תבניות הודעה, יומן שליחות ושליחה ידנית או המונית" actions={prov.data && <Badge tone={prov.data.sandbox ? 'amber' : 'green'}>ספק: {prov.data.provider}{prov.data.sandbox ? ' (Sandbox)' : ''}</Badge>} />
      <Tabs value={tab} onChange={(t) => setSp({ tab: t })} tabs={[{ key: 'templates', label: 'תבניות' }, { key: 'log', label: 'יומן הודעות' }, { key: 'bulk', label: 'שליחה המונית' }]} />
      <div className="mt-5">{tab === 'templates' ? <Templates /> : tab === 'log' ? <Log /> : <Bulk />}</div>
    </div>
  );
}

function Templates() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['templates'], queryFn: () => api.get<any[]>('/api/admin/messages/templates') });
  const [edit, setEdit] = useState<any>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <Card>
      <Table rows={q.data!} onRow={(r) => setEdit(r)} cols={[
        { key: 'name', label: 'תבנית', render: (r: any) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-navy-400 ltr text-right">{r.key}</div></div> },
        { key: 'trigger', label: 'טריגר', render: (r: any) => <span className="text-navy-500 text-sm">{r.trigger}</span> },
        { key: 'aud', label: 'קהל', render: (r: any) => AUD[r.audience] ?? r.audience },
        { key: 'ch', label: 'ערוץ', render: (r: any) => CHANNEL[r.channel] ?? r.channel },
        { key: 'st', label: 'סטטוס', render: (r: any) => <div className="flex gap-1"><Badge tone={r.status === 'ACTIVE' ? 'green' : r.status === 'DRAFT' ? 'amber' : 'gray'}>{r.status === 'ACTIVE' ? 'פעילה' : r.status === 'DRAFT' ? 'טיוטה' : 'מושבתת'}</Badge>{r.isMarketing && <Badge tone="blue">שיווקית</Badge>}</div> },
      ]} />
      {edit && <TemplateModal t={edit} canEdit={can('messages.bulk')} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function TemplateModal({ t, canEdit, onClose }: { t: any; canEdit: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: t.name, body: t.body, status: t.status, channel: t.channel });
  const [preview, setPreview] = useState<string | null>(null);
  const save = useMutation({ mutationFn: () => api.put(`/api/admin/messages/templates/${t.id}`, f), onSuccess: () => { toast.ok('התבנית נשמרה'); qc.invalidateQueries({ queryKey: ['templates'] }); onClose(); }, onError: toast.err });
  const prev = useMutation({ mutationFn: () => api.post<any>(`/api/admin/messages/templates/${t.id}/preview`), onSuccess: (r) => setPreview(r.text), onError: toast.err });
  const vars = Array.from(new Set((f.body.match(/\{\{?\s*(\w+)\s*\}?\}/g) ?? []) as string[]));
  return (
    <Modal open onClose={onClose} wide title={`תבנית: ${t.name}`} footer={<>
      {canEdit && <Button loading={save.isPending} onClick={() => save.mutate()}>שמירה</Button>}
      <Button variant="secondary" loading={prev.isPending} onClick={() => prev.mutate()}>תצוגה מקדימה (שמורה)</Button>
      <Button variant="ghost" onClick={onClose}>סגירה</Button>
    </>}>
      <div className="grid gap-4">
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="שם"><Input value={f.name} disabled={!canEdit} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="ערוץ"><Select value={f.channel} disabled={!canEdit} onChange={(e) => setF({ ...f, channel: e.target.value })}>{Object.entries(CHANNEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="סטטוס"><Select value={f.status} disabled={!canEdit || t.key === 'otp_code'} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="ACTIVE">פעילה</option><option value="DRAFT">טיוטה</option><option value="DISABLED">מושבתת</option></Select></Field>
        </div>
        <Field label="נוסח" hint={`משתנים: ${vars.join(' ') || '—'}`}><Textarea value={f.body} disabled={!canEdit} onChange={(e) => setF({ ...f, body: e.target.value })} rows={6} /></Field>
        <div className="text-xs text-navy-400">טריגר: {t.trigger} · אישור ספק (WhatsApp): {t.providerApproval}</div>
        {preview && <div className="rounded-2xl bg-[#e7f7e3] p-4 text-sm whitespace-pre-wrap max-w-md shadow-sm">{preview}</div>}
      </div>
    </Modal>
  );
}

function Log() {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState({ status: '', channel: '', templateKey: '', page: 1 });
  const q = useQuery({ queryKey: ['msg-log', f], queryFn: () => api.get<any>(`/api/admin/messages/log${qs(f)}`) });
  const resend = useMutation({ mutationFn: (id: string) => api.post(`/api/admin/messages/${id}/resend`), onSuccess: () => { toast.ok('ההודעה נשלחה שוב'); qc.invalidateQueries({ queryKey: ['msg-log'] }); }, onError: toast.err });
  const stat = (s: string) => q.data?.stats.find((x: any) => x.status === s)?._count ?? 0;
  return (
    <div className="grid gap-4">
      {q.data && <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="נשלחו (30 יום)" value={stat('SENT') + stat('DELIVERED') + stat('READ')} />
        <Stat label="נמסרו" value={stat('DELIVERED') + stat('READ')} />
        <Stat label="נכשלו" value={stat('FAILED')} tone="down" />
        <Stat label="ללא הסכמה" value={stat('SKIPPED_NO_CONSENT')} />
      </div>}
      <Card>
        <div className="flex flex-wrap gap-2 mb-4">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })} className="w-40 h-10"><option value="">כל הסטטוסים</option>{Object.entries(MSG_STATUS).map(([k, v]: any) => <option key={k} value={k}>{v[0]}</option>)}</Select>
          <Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value, page: 1 })} className="w-36 h-10"><option value="">כל הערוצים</option><option value="WHATSAPP">WhatsApp</option><option value="SMS">SMS</option><option value="EMAIL">דוא״ל</option></Select>
          <Input placeholder="מפתח תבנית" value={f.templateKey} onChange={(e) => setF({ ...f, templateKey: e.target.value, page: 1 })} className="w-44 h-10 ltr" />
        </div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <>
            <Table pageSize={Infinity} rows={q.data.rows} dense cols={[
              { key: 'at', label: 'זמן', render: (r: any) => <span className="num text-xs text-navy-500">{dateTime(r.createdAt)}</span> },
              { key: 'to', label: 'נמען', render: (r: any) => <span className="num ltr text-xs">{r.toAddress}</span> },
              { key: 'tpl', label: 'תבנית', render: (r: any) => <span className="text-xs">{r.templateKey ?? 'ידני'}</span> },
              { key: 'ch', label: 'ערוץ', render: (r: any) => <span className="text-xs">{CHANNEL[r.channel] ?? r.channel}</span> },
              { key: 'body', label: 'תוכן', render: (r: any) => <div className="max-w-md text-xs text-navy-600 line-clamp-2">{r.body}</div> },
              { key: 'st', label: 'סטטוס', render: (r: any) => { const s = MSG_STATUS[r.status] ?? [r.status, 'gray']; return <div><Badge tone={s[1]}>{s[0]}</Badge>{r.error && <div className="text-[11px] text-red-600 mt-0.5">{r.error}</div>}</div>; } },
              { key: 'act', label: '', render: (r: any) => can('messages.send') && r.status === 'FAILED' && r.templateKey !== 'otp_code' ? <Button size="sm" variant="secondary" onClick={() => resend.mutate(r.id)}>שליחה חוזרת</Button> : null },
            ]} />
            <Pager total={q.data.total} page={f.page} size={q.data.pageSize} onPage={(p) => setF({ ...f, page: p })} />
          </>
        )}
      </Card>
    </div>
  );
}

function Bulk() {
  const { can } = useAuth();
  const toast = useToast();
  const cats = useQuery({ queryKey: ['categories-lite'], queryFn: () => api.get<any>('/api/admin/categories') });
  const [f, setF] = useState({ audience: 'ADVERTISERS', body: '', marketing: false, status: '', city: '', categoryId: '' });
  const [count, setCount] = useState<number | null>(null);
  const payload = (dryRun: boolean) => ({ audience: f.audience, body: f.body, marketing: f.marketing, dryRun, filter: { ...(f.status ? { status: f.status } : {}), ...(f.city ? { city: f.city } : {}), ...(f.categoryId ? { categoryId: f.categoryId } : {}) } });
  const dry = useMutation({ mutationFn: () => api.post<any>('/api/admin/messages/bulk', payload(true)), onSuccess: (r) => setCount(r.recipients), onError: toast.err });
  const send = useMutation({ mutationFn: () => api.post<any>('/api/admin/messages/bulk', payload(false)), onSuccess: (r) => { toast.ok(`${r.queued} הודעות נכנסו לתור השליחה`); setCount(null); setF({ ...f, body: '' }); }, onError: toast.err });
  const catList: any[] = Array.isArray(cats.data) ? cats.data : cats.data?.rows ?? cats.data?.categories ?? [];
  if (!can('messages.bulk')) return <Notice tone="amber">אין לך הרשאה לשליחה המונית.</Notice>;
  return (
    <div className="grid lg:grid-cols-[1fr_320px] gap-4 items-start">
      <Section title="הודעה המונית" subtitle="הודעות שיווקיות נשלחות רק למי שנתן הסכמה. כל שליחה נרשמת ביומן.">
        <div className="grid gap-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="קהל"><Select value={f.audience} onChange={(e) => { setF({ ...f, audience: e.target.value, status: '' }); setCount(null); }}><option value="ADVERTISERS">מפרסמים</option><option value="HOSTS">מארחים</option></Select></Field>
            <Field label="סטטוס">
              <Select value={f.status} onChange={(e) => { setF({ ...f, status: e.target.value }); setCount(null); }}>
                <option value="">{f.audience === 'HOSTS' ? 'פעילים' : 'כולם'}</option>
                {f.audience === 'ADVERTISERS' ? <><option value="ACTIVE">מנוי פעיל</option><option value="PAST_DUE">בפיגור תשלום</option><option value="PENDING_INSTALLATION">ממתין להתקנה</option><option value="FROZEN">מוקפא</option></> : <><option value="ONBOARDING">בהקמה</option><option value="FROZEN">מוקפא</option></>}
              </Select>
            </Field>
            {f.audience === 'ADVERTISERS'
              ? <Field label="קטגוריה"><Select value={f.categoryId} onChange={(e) => { setF({ ...f, categoryId: e.target.value }); setCount(null); }}><option value="">כל הקטגוריות</option>{catList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              : <Field label="עיר"><Input value={f.city} onChange={(e) => { setF({ ...f, city: e.target.value }); setCount(null); }} /></Field>}
          </div>
          <Field label="נוסח ההודעה"><Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} rows={5} /></Field>
          <Checkbox checked={f.marketing} onChange={(v) => { setF({ ...f, marketing: v }); setCount(null); }}>הודעה שיווקית (תישלח רק לנמענים שאישרו קבלת דיוור)</Checkbox>
          <div className="flex gap-2">
            <Button variant="secondary" loading={dry.isPending} onClick={() => dry.mutate()}>בדיקת מספר נמענים</Button>
            <Button disabled={count === null || count === 0 || f.body.trim().length < 2} loading={send.isPending} onClick={() => send.mutate()}>שליחה ל-{count ?? '?'} נמענים</Button>
          </div>
          {count !== null && <Notice tone={count ? 'blue' : 'amber'}>{count ? `ההודעה תישלח ל-${count} נמענים.` : 'אין נמענים העונים לסינון.'}</Notice>}
        </div>
      </Section>
      {f.body && <Section title="תצוגה מקדימה"><div className="rounded-2xl bg-[#e7f7e3] p-4 text-sm whitespace-pre-wrap shadow-sm">{f.body}</div></Section>}
    </div>
  );
}
