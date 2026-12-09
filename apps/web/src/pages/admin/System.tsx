// System administration (spec p.65-72, p.81): business settings & open-decision parameters, holidays, plans (data,
// with price-impact and approval for existing subscribers), agreements (versions + hash), users, roles, audit log.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, dateTime, ils, pct } from '../../lib/format';
import { Badge, Button, Card, Checkbox, ErrorBox, Field, Input, KV, Loading, Modal, Notice, PageHeader, Section, Select, Table, Tabs, Textarea, useToast } from '../../ui/kit';
import { Pager } from './Hosts';

type STab = 'settings' | 'plans' | 'agreements' | 'holidays';
const GROUPS: Record<string, string> = { billing: 'חיוב ותשלומים', calendar: 'לוח שנה', routing: 'ניתוב QR', otp: 'אימות', approvals: 'אישורים', registration: 'הרשמה', card: 'כרטיס ביקור', ai: 'בינה מלאכותית', analytics: 'אנליטיקה', alerts: 'התראות', installations: 'התקנות', hostPortal: 'אזור מארח', reports: 'דוחות', production: 'ייצור' };

export function Settings() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as STab) ?? 'settings';
  return (
    <div>
      <PageHeader title="הגדרות ומסלולים" subtitle="פרמטרים עסקיים, החלטות פתוחות, מסלולים והסכמים. כל שינוי נרשם ביומן." />
      <Tabs value={tab} onChange={(t) => setSp({ tab: t })} tabs={[{ key: 'settings', label: 'פרמטרים' }, { key: 'plans', label: 'מסלולים ומחירים' }, { key: 'agreements', label: 'הסכמים' }, { key: 'holidays', label: 'חגים' }]} />
      <div className="mt-5">{tab === 'settings' ? <SettingsEditor /> : tab === 'plans' ? <Plans /> : tab === 'agreements' ? <Agreements /> : <Holidays />}</div>
    </div>
  );
}

function SettingsEditor() {
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<any>('/api/admin/settings') });
  const [edit, setEdit] = useState<string | null>(null);
  const grouped = useMemo(() => {
    const g: Record<string, [string, any][]> = {};
    for (const [k, v] of Object.entries(q.data?.settings ?? {})) (g[k.split('.')[0]!] ??= []).push([k, v]);
    return g;
  }, [q.data]);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <div className="grid gap-4">
      <Notice tone="sand">ערכים המסומנים "פתוח" הם החלטות עסקיות שטרם התקבלו לפי מסמך האפיון. המערכת שומרת אותם כפרמטרים כדי שאפשר יהיה להחליט מאוחר יותר בלי שינוי קוד.</Notice>
      <div className="grid lg:grid-cols-2 gap-4">
        {Object.entries(grouped).map(([g, items]) => (
          <Section key={g} title={GROUPS[g] ?? g}>
            <div className="grid gap-0">
              {items.map(([k, v]) => (
                <button key={k} onClick={() => setEdit(k)} className="text-right py-2.5 border-b border-sand-100 last:border-0 hover:bg-sand-50 -mx-2 px-2 rounded-lg grid gap-0.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">{v.description}</span>
                    {/פתוח/.test(v.description) && <Badge tone="amber">פתוח</Badge>}
                  </div>
                  <span className="text-xs text-navy-500 ltr text-right num truncate">{fmtVal(k, v.value)}</span>
                </button>
              ))}
            </div>
          </Section>
        ))}
      </div>
      {edit && <SettingModal k={edit} v={q.data.settings[edit]} onClose={() => setEdit(null)} />}
    </div>
  );
}
const fmtVal = (k: string, v: unknown) => k === 'billing.joinFee' ? ils(v as number) : typeof v === 'object' ? JSON.stringify(v) : String(v);

function SettingModal({ k, v, onClose }: { k: string; v: { value: unknown; description: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const kind = typeof v.value;
  const [text, setText] = useState(kind === 'object' ? JSON.stringify(v.value, null, 2) : String(v.value));
  const [bool, setBool] = useState(v.value === true);
  const [reason, setReason] = useState('');
  let parsed: unknown; let err: string | null = null;
  try { parsed = kind === 'boolean' ? bool : kind === 'number' ? (text.trim() === '' || isNaN(Number(text)) ? (() => { throw 0; })() : Number(text)) : kind === 'object' ? JSON.parse(text) : text; } catch { err = 'ערך לא תקין'; }
  const m = useMutation({ mutationFn: () => api.put(`/api/admin/settings/${k}`, { value: parsed, reason: reason || undefined }), onSuccess: () => { toast.ok('ההגדרה עודכנה'); qc.invalidateQueries({ queryKey: ['settings'] }); onClose(); }, onError: toast.err });
  return (
    <Modal open onClose={onClose} title={v.description} footer={<><Button loading={m.isPending} disabled={!!err} onClick={() => m.mutate()}>שמירה</Button><Button variant="ghost" onClick={onClose}>ביטול</Button></>}>
      <div className="grid gap-4">
        <div className="text-xs text-navy-400 ltr text-right">{k}</div>
        {kind === 'boolean' ? <Checkbox checked={bool} onChange={setBool}>מופעל</Checkbox>
          : kind === 'object' ? <Field label="ערך (JSON)" error={err}><Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className="ltr text-left font-mono text-sm" /></Field>
          : <Field label="ערך" error={err} hint={k === 'billing.joinFee' ? 'באגורות. 20000 = ₪200' : undefined}><Input value={text} onChange={(e) => setText(e.target.value)} className="ltr text-left num" /></Field>}
        <Field label="סיבת השינוי"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

const FEATURES: Record<string, string> = { card: 'כרטיס ביקור דיגיטלי', share: 'קישור שיתוף', edit_card: 'עריכת כרטיס', stats_scans: 'סטטיסטיקת סריקות', stats_visits: 'סטטיסטיקת כניסות', stats_clicks: 'סטטיסטיקת קליקים' };
function Plans() {
  const q = useQuery({ queryKey: ['plans'], queryFn: () => api.get<any[]>('/api/admin/plans') });
  const [edit, setEdit] = useState<any>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <div className="grid gap-4">
      <div className="grid md:grid-cols-3 gap-4">
        {q.data!.map((p) => (
          <Card key={p.id} className="grid gap-3">
            <div className="flex items-center justify-between">
              <div><div className="text-lg font-semibold">{p.name}</div><div className="text-xs text-navy-400 ltr text-right">{p.code}</div></div>
              <Badge tone={p.status === 'ACTIVE' ? 'green' : p.status === 'HIDDEN' ? 'gray' : 'amber'}>{p.status === 'ACTIVE' ? 'פעיל' : p.status === 'HIDDEN' ? 'מוסתר' : 'טיוטה'}</Badge>
            </div>
            <div className="text-3xl font-semibold num">{p.monthlyPrice === null ? <span className="text-base text-navy-400">מחיר טרם נקבע</span> : <>{ils(p.monthlyPrice)}<span className="text-sm text-navy-400 font-normal"> / חודש</span></>}</div>
            <KV items={[['ניתוב', p.routing === 'CARD' ? 'כרטיס ביקור' : 'וואטסאפ'], ['עמלת מארח', pct(Number(p.hostShareRate))], ['מנויים פעילים', <span className="num">{p._count.subscriptions}</span>], ['מוצג בהרשמה', p.visibleInSignup ? 'כן' : 'לא']]} />
            <div className="flex flex-wrap gap-1">{Object.entries(p.features ?? {}).filter(([, v]) => v).map(([k]) => <Badge key={k} tone="teal">{FEATURES[k] ?? k}</Badge>)}</div>
            <Button variant="secondary" onClick={() => setEdit(p)}>עריכה</Button>
            {p.priceHistory.length > 0 && <div className="text-xs text-navy-400 border-t border-sand-100 pt-2">{p.priceHistory.map((h: any) => <div key={h.id}>{date(h.createdAt)}: {ils(h.oldPrice)} ← {ils(h.newPrice)} {h.applyToExisting ? '(כולל קיימים)' : '(חדשים בלבד)'}</div>)}</div>}
          </Card>
        ))}
      </div>
      {edit && <PlanModal p={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function PlanModal({ p, onClose }: { p: any; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: p.name, description: p.description ?? '', price: p.monthlyPrice === null ? '' : String(p.monthlyPrice / 100), hostShareRate: String(Number(p.hostShareRate) * 100), status: p.status, visibleInSignup: p.visibleInSignup, features: { ...p.features } as Record<string, boolean>, routing: p.routing, highlights: ((p.highlights as string[]) ?? []).join('\n') });
  const [applyToExisting, setApply] = useState(false);
  const [reason, setReason] = useState('');
  const newPrice = f.price === '' ? null : Math.round(Number(f.price) * 100);
  const priceChanged = newPrice !== p.monthlyPrice;
  const impact = useQuery({ queryKey: ['plan-impact', p.id, newPrice], enabled: priceChanged && newPrice !== null, queryFn: () => api.get<any>(`/api/admin/plans/${p.id}/impact${qs({ price: newPrice })}`) });
  const m = useMutation({
    mutationFn: () => api.put(`/api/admin/plans/${p.id}`, { name: f.name, description: f.description || null, monthlyPrice: newPrice, hostShareRate: Number(f.hostShareRate) / 100, status: f.status, visibleInSignup: f.visibleInSignup, features: f.features, routing: f.routing, highlights: f.highlights.split('\n').map((s) => s.trim()).filter(Boolean), applyToExisting: priceChanged ? applyToExisting : undefined, reason: reason || undefined }),
    onSuccess: () => { toast.ok(applyToExisting && priceChanged ? 'נשמר. החלת המחיר על מנויים קיימים נשלחה לאישור' : 'המסלול נשמר'); qc.invalidateQueries({ queryKey: ['plans'] }); onClose(); },
    onError: toast.err,
  });
  return (
    <Modal open onClose={onClose} wide title={`עריכת מסלול ${p.name}`} footer={<><Button loading={m.isPending} onClick={() => m.mutate()}>שמירה</Button><Button variant="ghost" onClick={onClose}>ביטול</Button></>}>
      <div className="grid gap-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="שם"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="מחיר חודשי (₪)" hint="ריק = טרם נקבע"><Input type="number" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className="num" /></Field>
          <Field label="עמלת מארח (%)" hint="פנימי בלבד, לא מוצג למארח"><Input type="number" value={f.hostShareRate} onChange={(e) => setF({ ...f, hostShareRate: e.target.value })} className="num" /></Field>
          <Field label="ניתוב סריקה"><Select value={f.routing} onChange={(e) => setF({ ...f, routing: e.target.value })}><option value="WHATSAPP">וואטסאפ ישיר</option><option value="CARD">כרטיס ביקור דיגיטלי</option></Select></Field>
          <Field label="סטטוס"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="ACTIVE">פעיל</option><option value="HIDDEN">מוסתר</option><option value="DRAFT">טיוטה</option></Select></Field>
          <div className="pt-7"><Checkbox checked={f.visibleInSignup} onChange={(v) => setF({ ...f, visibleInSignup: v })}>מוצג בתהליך ההרשמה</Checkbox></div>
        </div>
        <Field label="תיאור"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="נקודות בולטות (שורה לכל נקודה)"><Textarea value={f.highlights} onChange={(e) => setF({ ...f, highlights: e.target.value })} rows={3} /></Field>
        <div><div className="text-sm font-medium mb-2">יכולות</div><div className="grid sm:grid-cols-2 gap-2">{Object.entries(FEATURES).map(([k, v]) => <Checkbox key={k} checked={!!f.features[k]} onChange={(c) => setF({ ...f, features: { ...f.features, [k]: c } })}>{v}</Checkbox>)}</div></div>
        {priceChanged && (
          <Notice tone="amber" title="שינוי מחיר">
            ברירת המחדל: המחיר החדש חל רק על מנויים חדשים.
            {impact.data && <div className="mt-1">מנויים קיימים במסלול: <b className="num">{impact.data.count}</b> · השפעה על הכנסה חודשית אם יוחל עליהם: <b className="num">{ils(impact.data.mrrDelta)}</b></div>}
            <div className="mt-2"><Checkbox checked={applyToExisting} onChange={setApply}>להחיל גם על מנויים קיימים (דורש אישור נוסף)</Checkbox></div>
          </Notice>
        )}
        <Field label="סיבת השינוי"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function Agreements() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['agreements'], queryFn: () => api.get<any[]>('/api/admin/agreements') });
  const [view, setView] = useState<any>(null);
  const [nw, setNw] = useState<any>(null);
  const m = useMutation({ mutationFn: () => api.post('/api/admin/agreements', nw), onSuccess: () => { toast.ok('גרסת הסכם חדשה נוצרה'); qc.invalidateQueries({ queryKey: ['agreements'] }); setNw(null); }, onError: toast.err });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <Card>
      <div className="flex justify-between items-center mb-4 gap-3 flex-wrap">
        <Notice tone="amber" className="flex-1">נוסחי ההסכמים הם טיוטה הממתינה לבדיקה משפטית. כל אישור של לקוח נשמר עם גרסה, תאריך וטביעת אצבע (hash) של הנוסח.</Notice>
        <Button onClick={() => { const cur = q.data!.find((a) => a.type === 'ADVERTISER' && a.isCurrent); setNw({ type: 'ADVERTISER', version: '', title: cur?.title ?? '', body: cur?.body ?? '', makeCurrent: true }); }}>+ גרסה חדשה</Button>
      </div>
      <Table rows={q.data!} onRow={setView} cols={[
        { key: 'type', label: 'סוג', render: (r: any) => r.type === 'HOST' ? 'הסכם מארח' : 'הסכם מפרסם' },
        { key: 'ver', label: 'גרסה', render: (r: any) => <span className="num">{r.version}</span> },
        { key: 'title', label: 'כותרת', render: (r: any) => r.title },
        { key: 'cur', label: '', render: (r: any) => r.isCurrent ? <Badge tone="green">נוכחית</Badge> : null },
        { key: 'acc', label: 'אישורים', render: (r: any) => <span className="num">{r._count.acceptances}</span> },
        { key: 'hash', label: 'Hash', render: (r: any) => <span className="ltr num text-xs text-navy-400">{r.hash.slice(0, 12)}…</span> },
      ]} />
      {view && <Modal open wide onClose={() => setView(null)} title={`${view.title} · ${view.version}`}><div className="whitespace-pre-wrap text-sm leading-7">{view.body}</div></Modal>}
      {nw && <Modal open wide onClose={() => setNw(null)} title="גרסת הסכם חדשה" footer={<><Button loading={m.isPending} disabled={!nw.version || nw.body.length < 10} onClick={() => m.mutate()}>יצירה</Button><Button variant="ghost" onClick={() => setNw(null)}>ביטול</Button></>}>
        <div className="grid gap-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="סוג"><Select value={nw.type} onChange={(e) => { const cur = q.data!.find((a) => a.type === e.target.value && a.isCurrent); setNw({ ...nw, type: e.target.value, title: cur?.title ?? '', body: cur?.body ?? '' }); }}><option value="ADVERTISER">מפרסם</option><option value="HOST">מארח</option></Select></Field>
            <Field label="גרסה"><Input value={nw.version} onChange={(e) => setNw({ ...nw, version: e.target.value })} placeholder="2027.1" className="ltr" /></Field>
          </div>
          <Field label="כותרת"><Input value={nw.title} onChange={(e) => setNw({ ...nw, title: e.target.value })} /></Field>
          <Field label="נוסח"><Textarea value={nw.body} onChange={(e) => setNw({ ...nw, body: e.target.value })} rows={12} /></Field>
          <Checkbox checked={nw.makeCurrent} onChange={(v) => setNw({ ...nw, makeCurrent: v })}>להפוך לגרסה הנוכחית</Checkbox>
        </div>
      </Modal>}
    </Card>
  );
}

function Holidays() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<any>('/api/admin/settings') });
  const [f, setF] = useState({ date: '', name: '' });
  const add = useMutation({ mutationFn: () => api.post('/api/admin/holidays', f), onSuccess: () => { toast.ok('החג נוסף ללוח השנה'); setF({ date: '', name: '' }); qc.invalidateQueries({ queryKey: ['settings'] }); }, onError: toast.err });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/api/admin/holidays/${id}`), onSuccess: () => { toast.ok('החג הוסר מלוח השנה'); qc.invalidateQueries({ queryKey: ['settings'] }); }, onError: toast.err });
  if (q.isLoading) return <Loading />;
  return (
    <Section title="חגים וימים ללא חיוב" subtitle="משמש את כלל הטיפול בשבת/חג (פרמטר calendar.rule)">
      <div className="flex gap-2 items-end mb-4 flex-wrap">
        <Field label="תאריך"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="שם"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Button disabled={!f.date || !f.name} loading={add.isPending} onClick={() => add.mutate()}>הוספה</Button>
      </div>
      <Table rows={q.data?.holidays ?? []} empty="לא הוגדרו חגים" cols={[
        { key: 'date', label: 'תאריך', render: (r: any) => <span className="num">{date(r.date)}</span> },
        { key: 'name', label: 'שם', render: (r: any) => r.name },
        { key: 'x', label: '', render: (r: any) => <Button size="sm" variant="ghost" onClick={() => del.mutate(r.id)}>הסרה</Button> },
      ]} />
    </Section>
  );
}

// ───── Users & roles ─────
export function Users() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['users'], queryFn: () => api.get<any>('/api/admin/users') });
  const [tab, setTab] = useState<'users' | 'roles'>('users');
  const [newU, setNewU] = useState(false);
  const [role, setRole] = useState<any>(null);
  const upd = useMutation({ mutationFn: ({ id, ...b }: any) => api.post(`/api/admin/users/${id}`, b), onSuccess: () => { toast.ok('עודכן'); qc.invalidateQueries({ queryKey: ['users'] }); }, onError: toast.err });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  return (
    <div>
      <PageHeader title="משתמשים והרשאות" subtitle="הרשאות לפי תפקיד. אימות דו-שלבי חובה לתפקידים רגישים." actions={tab === 'users' ? <Button onClick={() => setNewU(true)}>+ משתמש</Button> : <Button onClick={() => setRole({ key: '', name: '', permissions: [], isNew: true })}>+ תפקיד</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'users', label: 'משתמשים', count: d.users.length }, { key: 'roles', label: 'תפקידים', count: d.roles.length }]} />
      <Card className="mt-5">
        {tab === 'users' ? (
          <Table rows={d.users} cols={[
            { key: 'name', label: 'שם', render: (u: any) => <div><div className="font-medium">{u.name}{u.id === me?.id && <span className="text-xs text-navy-400"> (את/ה)</span>}</div><div className="text-xs text-navy-400 ltr text-right">{u.email}</div></div> },
            { key: 'role', label: 'תפקיד', render: (u: any) => <Select aria-label={`תפקיד של ${u.name}`} value={u.role ?? ''} className="h-9 w-44 text-sm" onChange={(e) => upd.mutate({ id: u.id, roleKey: e.target.value })}>{d.roles.map((r: any) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select> },
            { key: '2fa', label: '2FA', render: (u: any) => u.totpEnabled ? <Badge tone="green">פעיל</Badge> : <Badge tone="amber">לא הוגדר</Badge> },
            { key: 'status', label: 'סטטוס', render: (u: any) => u.status === 'ACTIVE' ? <Badge tone="green">פעיל</Badge> : <Badge tone="red">חסום</Badge> },
            { key: 'last', label: 'כניסה אחרונה', render: (u: any) => <span className="num text-xs">{dateTime(u.lastLoginAt)}</span> },
            { key: 'act', label: '', render: (u: any) => u.id === me?.id ? null : <div className="flex gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => upd.mutate({ id: u.id, status: u.status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE' })}>{u.status === 'ACTIVE' ? 'חסימה' : 'שחרור'}</Button>
              {u.totpEnabled && <Button size="sm" variant="ghost" onClick={() => upd.mutate({ id: u.id, reset2fa: true })}>איפוס 2FA</Button>}
            </div> },
          ]} />
        ) : (
          <Table rows={d.roles} onRow={setRole} cols={[
            { key: 'name', label: 'תפקיד', render: (r: any) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-navy-400 ltr text-right">{r.key}</div></div> },
            { key: 'n', label: 'הרשאות', render: (r: any) => <span className="num">{r.permissions.length}</span> },
            { key: '2fa', label: '2FA חובה', render: (r: any) => r.requires2fa ? <Badge tone="teal">כן</Badge> : <Badge>לא</Badge> },
            { key: 'sys', label: '', render: (r: any) => r.isSystem ? <Badge tone="gray">מערכת</Badge> : null },
          ]} />
        )}
      </Card>
      {newU && <NewUser roles={d.roles} onClose={() => setNewU(false)} />}
      {role && <RoleModal role={role} perms={d.permissions} onClose={() => setRole(null)} />}
    </div>
  );
}

function NewUser({ roles, onClose }: { roles: any[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: '', email: '', phone: '', roleKey: roles[0]?.key ?? '', password: '' });
  const m = useMutation({ mutationFn: () => api.post('/api/admin/users', { ...f, phone: f.phone || undefined }), onSuccess: () => { toast.ok('המשתמש נוצר'); qc.invalidateQueries({ queryKey: ['users'] }); onClose(); }, onError: toast.err });
  return (
    <Modal open onClose={onClose} title="משתמש צוות חדש" footer={<><Button loading={m.isPending} disabled={f.password.length < 10 || !f.email || f.name.length < 2} onClick={() => m.mutate()}>יצירה</Button><Button variant="ghost" onClick={onClose}>ביטול</Button></>}>
      <div className="grid gap-3">
        <Field label="שם"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="דוא״ל"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="ltr" /></Field>
        <Field label="טלפון"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className="ltr" /></Field>
        <Field label="תפקיד"><Select value={f.roleKey} onChange={(e) => setF({ ...f, roleKey: e.target.value })}>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select></Field>
        <Field label="סיסמה ראשונית" hint="לפחות 10 תווים. המשתמש יגדיר אימות דו-שלבי בכניסה הראשונה."><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="ltr" /></Field>
      </div>
    </Modal>
  );
}

function RoleModal({ role, perms, onClose }: { role: any; perms: Record<string, string>; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [sel, setSel] = useState<Set<string>>(new Set(role.permissions));
  const [name, setName] = useState(role.name);
  const [key, setKey] = useState(role.key);
  const [req2fa, setReq2fa] = useState(!!role.requires2fa);
  const m = useMutation({
    mutationFn: () => role.isNew ? api.post('/api/admin/roles', { key, name, permissions: [...sel] }) : api.post(`/api/admin/roles/${role.key}`, { permissions: [...sel], requires2fa: req2fa, name }),
    onSuccess: () => { toast.ok('התפקיד נשמר'); qc.invalidateQueries({ queryKey: ['users'] }); onClose(); }, onError: toast.err,
  });
  const groups = Object.entries(perms).reduce<Record<string, [string, string][]>>((g, [k, v]) => ((g[k.split('.')[0]!] ??= []).push([k, v]), g), {});
  return (
    <Modal open wide onClose={onClose} title={role.isNew ? 'תפקיד חדש' : `הרשאות: ${role.name}`} footer={<><Button loading={m.isPending} onClick={() => m.mutate()}>שמירה</Button><Button variant="ghost" onClick={onClose}>ביטול</Button></>}>
      <div className="grid gap-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="שם"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          {role.isNew ? <Field label="מפתח (אנגלית)"><Input value={key} onChange={(e) => setKey(e.target.value)} className="ltr" /></Field> : <div className="pt-7"><Checkbox checked={req2fa} onChange={setReq2fa}>אימות דו-שלבי חובה</Checkbox></div>}
        </div>
        <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4">
          {Object.entries(groups).map(([g, items]) => (
            <div key={g}><div className="text-xs font-semibold text-navy-400 mb-1.5 ltr text-right">{g}</div>
              {items.map(([k, v]) => <Checkbox key={k} checked={sel.has(k)} onChange={(c) => { const n = new Set(sel); c ? n.add(k) : n.delete(k); setSel(n); }}>{v}</Checkbox>)}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

// ───── Audit ─────
export function Audit() {
  const [sp, setSp] = useSearchParams();
  const { can } = useAuth();
  const f = { entityType: sp.get('entityType') ?? '', entityId: sp.get('entityId') ?? '', action: sp.get('action') ?? '', page: sp.get('page') ?? '1' };
  const q = useQuery({ queryKey: ['audit', f], queryFn: () => api.get<any>(`/api/admin/audit${qs(f)}`) });
  const [row, setRow] = useState<any>(null);
  const upd = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n); };
  return (
    <div>
      <PageHeader title="יומן שינויים" subtitle="כל פעולה רגישה נרשמת: מי, מתי, מה היה ומה השתנה" actions={can('data.export') && <Button variant="secondary" onClick={() => window.open(`/api/admin/audit${qs({ ...f, export: 1 })}`)}>ייצוא CSV</Button>} />
      <Card>
        <div className="flex flex-wrap gap-2 mb-4">
          <Select value={f.entityType} onChange={(e) => upd('entityType', e.target.value)} className="w-44 h-10"><option value="">כל הישויות</option>{['Host', 'Advertiser', 'Subscription', 'Plaque', 'Payment', 'Refund', 'Payout', 'Category', 'User', 'Role', 'SystemSetting', 'Plan', 'MessageTemplate', 'Agreement'].map((t) => <option key={t}>{t}</option>)}</Select>
          <Input placeholder="פעולה (למשל plan.update)" defaultValue={f.action} onKeyDown={(e) => e.key === 'Enter' && upd('action', (e.target as HTMLInputElement).value)} className="w-56 h-10 ltr" />
          <Input placeholder="מזהה ישות" defaultValue={f.entityId} onKeyDown={(e) => e.key === 'Enter' && upd('entityId', (e.target as HTMLInputElement).value)} className="w-56 h-10 ltr" />
        </div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
          <>
            <Table pageSize={Infinity} rows={q.data.rows} dense onRow={setRow} cols={[
              { key: 'at', label: 'זמן', render: (r: any) => <span className="num text-xs">{dateTime(r.at)}</span> },
              { key: 'actor', label: 'מבצע', render: (r: any) => <span className="text-sm">{r.actorLabel ?? r.actorType}</span> },
              { key: 'action', label: 'פעולה', render: (r: any) => <span className="ltr text-xs font-medium">{r.action}</span> },
              { key: 'entity', label: 'ישות', render: (r: any) => <span className="text-xs">{r.entityType} <span className="text-navy-400 ltr">{r.entityId.slice(0, 10)}</span></span> },
              { key: 'reason', label: 'סיבה', render: (r: any) => <span className="text-xs text-navy-500">{r.reason ?? ''}</span> },
            ]} />
            <Pager total={q.data.total} page={Number(f.page)} size={q.data.pageSize} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); }} />
          </>
        )}
      </Card>
      {row && <Modal open wide onClose={() => setRow(null)} title={row.action}>
        <div className="grid gap-3">
          <KV items={[['זמן', dateTime(row.at)], ['מבצע', `${row.actorLabel ?? ''} (${row.actorType})`], ['ישות', `${row.entityType} · ${row.entityId}`], ['סיבה', row.reason], ['אושר ע״י', row.approvedById], ['IP', row.ip]]} />
          <div className="grid md:grid-cols-2 gap-3">
            <div><div className="text-xs text-navy-400 mb-1">לפני</div><pre className="text-xs bg-sand-50 rounded-xl p-3 overflow-auto max-h-72 ltr text-left">{JSON.stringify(row.before, null, 2) ?? '—'}</pre></div>
            <div><div className="text-xs text-navy-400 mb-1">אחרי</div><pre className="text-xs bg-sand-50 rounded-xl p-3 overflow-auto max-h-72 ltr text-left">{JSON.stringify(row.after, null, 2) ?? '—'}</pre></div>
          </div>
        </div>
      </Modal>}
    </div>
  );
}

// ───── External providers status (payments, documents, WhatsApp, SMS, e-mail, AI) ─────
const CH: Record<string, string> = { WHATSAPP: 'וואטסאפ', SMS: 'SMS', EMAIL: 'דוא״ל' };
export function Providers() {
  const q = useQuery({ queryKey: ['providers'], queryFn: () => api.get<any>('/api/admin/providers') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  const allSandbox = d.providers.every((p: any) => p.mode === 'SANDBOX');
  return (
    <div className="grid gap-5">
      <PageHeader title="ספקים חיצוניים" subtitle="סליקה, מסמכים חשבונאיים, הודעות ו-AI. בחירת ספק אמיתי היא החלטה עסקית פתוחה ודורשת אישור הלקוח." />
      {allSandbox
        ? <Notice tone="amber" title="כל הספקים במצב Sandbox">לא מתבצעים חיובים אמיתיים, לא מופקים מסמכי מס ולא נשלחות הודעות. ההודעות נשמרות בתיבת הבדיקה.</Notice>
        : <Notice tone="red" title="ספק אמיתי פעיל">לפחות ספק אחד פועל מול שירות אמיתי. כל פעולה עלולה לחייב או לשלוח הודעות ללקוחות.</Notice>}
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {d.providers.map((p: any) => (
          <Card key={p.kind} className="grid gap-3 content-start">
            <div className="flex items-start justify-between gap-3">
              <div><div className="font-semibold">{p.label}</div><div className="text-xs text-navy-400 mt-0.5">החלטה פתוחה {p.decision}</div></div>
              <Badge tone={p.mode === 'LIVE' ? 'red' : 'amber'}>{p.mode === 'LIVE' ? 'אמיתי' : 'Sandbox'}</Badge>
            </div>
            <KV items={[['מתאם פעיל', <span className="num">{p.adapter}</span>], ['משתנה הגדרה', <span className="num ltr">{p.envVar}</span>], ['תקינות', p.ready ? <Badge tone="green">תקין</Badge> : <Badge tone="red">לא תקין</Badge>]]} />
            <p className="text-sm text-navy-500">{p.description}</p>
            {p.problems.length > 0 && <Notice tone="red">{p.problems.join(' · ')}</Notice>}
          </Card>
        ))}
      </div>
      <Section title="הודעות ב-7 הימים האחרונים" subtitle="לפי ערוץ וסטטוס מסירה">
        <Table rows={d.messaging7d.map((r: any, i: number) => ({ ...r, id: String(i) }))} empty="לא נשלחו הודעות" cols={[
          { key: 'channel', label: 'ערוץ', render: (r: any) => CH[r.channel] ?? r.channel },
          { key: 'status', label: 'סטטוס' },
          { key: 'count', label: 'כמות', render: (r: any) => <span className="num">{r.count}</span> },
        ]} />
      </Section>
      <Section title="איך מחברים ספק אמיתי">
        <ol className="list-decimal ps-5 grid gap-1.5 text-sm text-navy-600">
          <li>הלקוח בוחר ספק ומאשר את העלויות (החלטות פתוחות #14–#17).</li>
          <li>מפתחים מתאם לפי הממשק הקיים ומריצים עליו את בדיקות החוזה (apps/api/test/providers.test.ts) מול סביבת הבדיקה של הספק.</li>
          <li>מגדירים את הסודות כמשתני סביבה בשרת בלבד (לא ב-Git) ובוחרים את המתאם במשתנה ההגדרה.</li>
          <li>מפעילים רק עם <span className="num ltr">LIVE_PROVIDERS_APPROVED=true</span>. בלי האישור הזה השרת מסרב לעלות עם ספק אמיתי.</li>
        </ol>
      </Section>
    </div>
  );
}
