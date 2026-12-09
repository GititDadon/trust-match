// Catalog & AI (spec p.44-46): categories, synonyms, icon versions, design approval → production, merge, AI job log.
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dateTime, num } from '../../lib/format';
import { Badge, Button, Card, ErrorBox, Field, IconSvg, Input, KV, Loading, Modal, Notice, PageHeader, Section, Select, Table, Tabs, Textarea, cx, useReasonDialog, useToast } from '../../ui/kit';
import { Plate } from '../../ui/brand';

const C_STATUS: Record<string, [string, any]> = { PROPOSED: ['הוצע', 'gray'], PENDING_APPROVAL: ['ממתין לאישור', 'amber'], APPROVED: ['מאושר', 'green'], HIDDEN: ['מוסתר', 'gray'], MERGED: ['מוזג', 'gray'], REJECTED: ['נדחה', 'red'] };

export function CatalogList() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'cats' | 'ai'>('cats');
  const [add, setAdd] = useState(false);
  const [name, setName] = useState('');
  const status = sp.get('status') ?? '';
  const q = useQuery({ queryKey: ['cats', status], queryFn: () => api.get<any[]>(`/api/admin/categories${qs({ status })}`) });
  const ai = useQuery({ queryKey: ['ai-jobs'], queryFn: () => api.get<any>('/api/admin/ai-jobs?pageSize=100'), enabled: tab === 'ai' });
  const create = useMutation({ mutationFn: () => api.post<any>('/api/admin/categories', { name }), onSuccess: (r) => { toast.ok('התחום נוצר. מעבירים אותך לכרטיס התחום'); qc.invalidateQueries({ queryKey: ['cats'] }); setAdd(false); nav(`/admin/catalog/${r.categoryId}`); }, onError: toast.err });
  return (
    <div className="grid gap-5">
      <PageHeader title="קטלוג תחומים ו-AI" subtitle="תחום חדש מוצג ללקוחות ומיוצר רק לאחר אישור אנושי" actions={can('catalog.write') && <Button onClick={() => setAdd(true)}>+ תחום חדש</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'cats', label: 'תחומים', count: q.data?.length }, { key: 'ai', label: 'יומן AI' }]} />
      {tab === 'cats' && (
        <Card>
          <div className="flex gap-2 mb-4"><Select value={status} onChange={(e) => setSp(e.target.value ? { status: e.target.value } : {})} className="w-48 h-10"><option value="">כל הסטטוסים</option>{Object.entries(C_STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</Select></div>
          {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {q.data!.map((c) => (
                <button key={c.id} onClick={() => nav(`/admin/catalog/${c.id}`)} className="text-right bg-paper-50 hover:bg-white hover:shadow-card border border-paper-200 rounded-2xl p-4 transition flex gap-3 items-start">
                  <div className="size-12 shrink-0 rounded-xl bg-white grid place-items-center text-ink-700 border border-paper-200"><IconSvg svg={c.icon} className="size-8" /></div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{c.name}</div>
                    <div className="text-xs text-ink-400 truncate">{c.superCategory ?? '—'} · {c.synonyms.length} מילים נרדפות</div>
                    <div className="flex flex-wrap gap-1 mt-2">
                      <Badge tone={C_STATUS[c.status]?.[1]}>{C_STATUS[c.status]?.[0]}</Badge>
                      {c.productionApproved ? <Badge tone="teal">מאושר לייצור</Badge> : c.status !== 'MERGED' && <Badge tone="amber">טרם לייצור</Badge>}
                      {c.source === 'AI' && <Badge>AI</Badge>}
                      {c.iconSource === 'TEMPORARY' && <Badge tone="red">אייקון זמני</Badge>}
                    </div>
                    <div className="text-xs text-ink-400 mt-2 num">{c._count.advertisers} מפרסמים · {c._count.plaques} גלופות</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>
      )}
      {tab === 'ai' && (
        <Card>
          {ai.data && <div className="text-sm text-ink-500 mb-3">עלות 30 יום: <span className="num">${ai.data.cost30Usd}</span> · ספק: מקומי (ללא עלות) – ספק AI חיצוני דורש אישור</div>}
          {ai.isLoading ? <Loading /> : <Table dense rows={ai.data?.rows ?? []} cols={[
            { key: 'createdAt', label: 'זמן', render: (r: any) => dateTime(r.createdAt) },
            { key: 'kind', label: 'סוג', render: (r: any) => <Badge>{r.kind}</Badge> },
            { key: 'cat', label: 'תחום', render: (r: any) => r.category?.name ?? '—' },
            { key: 'input', label: 'קלט', render: (r: any) => <span className="text-xs line-clamp-1 ltr">{JSON.stringify(r.input).slice(0, 80)}</span> },
            { key: 'status', label: 'סטטוס', render: (r: any) => <Badge tone={r.status === 'SUCCEEDED' ? 'green' : r.status === 'FALLBACK' ? 'amber' : 'red'}>{r.status}</Badge> },
            { key: 'provider', label: 'ספק', render: (r: any) => <span className="text-xs">{r.provider}/{r.model}</span> },
            { key: 'ms', label: 'זמן (ms)', render: (r: any) => <span className="num text-xs">{r.durationMs}</span> },
          ]} />}
        </Card>
      )}
      <Modal open={add} onClose={() => setAdd(false)} title="תחום חדש" footer={<Button loading={create.isPending} disabled={name.length < 2} onClick={() => create.mutate()}>יצירה</Button>}>
        <Field label="שם התחום" hint="ייווצר אייקון ראשוני; התחום יוצג ללקוחות רק לאחר אישור"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}

export function CategoryDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const reason = useReasonDialog();
  const [syn, setSyn] = useState('');
  const [hint, setHint] = useState('');
  const [merge, setMerge] = useState(false);
  const [target, setTarget] = useState('');
  const q = useQuery({ queryKey: ['cat', id], queryFn: () => api.get<any>(`/api/admin/categories/${id}`) });
  const all = useQuery({ queryKey: ['cats', ''], queryFn: () => api.get<any[]>('/api/admin/categories'), enabled: merge });
  const full = useQuery({ queryKey: ['cats', ''], queryFn: () => api.get<any[]>('/api/admin/categories') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['cat', id] });
  const post = (path: string, body?: any) => api.post(`/api/admin/categories/${id}/${path}`, body).then(() => { toast.ok('בוצע'); refresh(); qc.invalidateQueries({ queryKey: ['cats'] }); }, toast.err);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { icons, aiJobs, similar } = q.data;
  const c = full.data?.find((x) => x.id === id) ?? q.data.category;
  const current = icons.find((i: any) => i.isCurrent);
  return (
    <div className="grid gap-5">
      <PageHeader back="/admin/catalog" title={<span className="flex items-center gap-3">{c.name} {c.status && <Badge tone={C_STATUS[c.status]?.[1]}>{C_STATUS[c.status]?.[0]}</Badge>}</span>} subtitle={c.originalInput ? `קלט מקורי: "${c.originalInput}"` : c.superCategory} actions={<>
        {can('catalog.approve') && c.status !== 'APPROVED' && c.status !== 'MERGED' && <Button onClick={() => post('approve')}>אישור לקטלוג</Button>}
        {can('catalog.write') && !c.productionApproved && c.status === 'APPROVED' && <Button variant="teal" onClick={() => post('production')}>בקשת אישור לייצור</Button>}
        {can('catalog.approve') && c.status !== 'MERGED' && <Button variant="secondary" onClick={() => setMerge(true)}>מיזוג לתחום קיים</Button>}
        {can('catalog.approve') && ['PENDING_APPROVAL', 'PROPOSED'].includes(c.status) && <Button variant="ghost" onClick={() => reason.ask({ title: 'דחיית עיצוב', label: 'סיבה', confirm: 'דחייה', danger: true, run: (r) => api.post(`/api/admin/categories/${id}/reject`, { reason: r }).then(refresh) })}>דחיית עיצוב</Button>}
        {can('catalog.write') && ['APPROVED', 'HIDDEN'].includes(c.status) && <Button variant="ghost" onClick={() => post('visibility', { hidden: c.status === 'APPROVED' })}>{c.status === 'APPROVED' ? 'הסתרה' : 'הצגה'}</Button>}
      </>} />
      {c.needsReview && <Notice tone="amber">התחום נוצר אוטומטית ודורש סקירה: שם, מילים נרדפות ועיצוב.</Notice>}
      {similar?.length > 0 && c.status !== 'APPROVED' && <Notice tone="blue" title="תחומים דומים קיימים">{similar.map((s: any) => `${s.name} (${Math.round(s.score * 100)}%)`).join(' · ')} – שקלו מיזוג.</Notice>}
      <div className="grid lg:grid-cols-[1fr_320px] gap-5 items-start">
        <div className="grid gap-5">
          <Section title="גרסאות אייקון" subtitle="אייקון קווי חד-צבעי, ללא טקסט, בעובי קו אחיד" actions={can('catalog.write') && <>
            <Input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="רמז לעיצוב (רשות)" className="h-8 w-44 text-sm" />
            <Button size="sm" variant="secondary" onClick={() => post('icon/regenerate', { hint: hint || undefined })}>יצירת גרסה</Button>
            <label className="inline-flex items-center h-8 px-3 rounded-xl border border-paper-300 text-sm cursor-pointer hover:bg-paper-50"><input type="file" accept=".svg,image/svg+xml" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); try { await api.upload(`/api/admin/categories/${id}/icon/upload`, fd); toast.ok('הועלה'); refresh(); } catch (er) { toast.err(er); } }} />העלאת SVG</label>
          </>}>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              {icons.map((i: any) => (
                <button key={i.id} disabled={!can('catalog.write')} onClick={() => post(`icon/${i.version}/current`)} className={cx('rounded-2xl border-2 p-3 bg-white text-center', i.isCurrent ? 'border-brand-600' : 'border-paper-200 hover:border-ink-200')}>
                  <IconSvg svg={i.svg} className="size-12 text-ink-700 mx-auto" />
                  <div className="text-xs mt-2 num">v{i.version} · {i.source}</div>
                  {i.checks && <div className={cx('text-[10px] mt-1', i.checks.passed ? 'text-emerald-700' : 'text-red-600')}>{i.checks.passed ? 'עובר בדיקות' : 'לא עומד בכללים'}</div>}
                </button>
              ))}
            </div>
          </Section>
          <Section title="מילים נרדפות" subtitle="משמשות לחיפוש ולזיהוי תחום אוטומטי">
            <div className="flex flex-wrap gap-2 mb-3">
              {(c.synonyms ?? []).map((s: any) => <span key={s.id} className="inline-flex items-center gap-1 bg-paper-100 rounded-full ps-3 pe-1.5 py-1 text-sm">{s.text}{can('catalog.write') && <button className="size-5 rounded-full hover:bg-paper-300 text-ink-400" onClick={() => api.del(`/api/admin/categories/${id}/synonyms/${s.id}`).then(() => qc.invalidateQueries({ queryKey: ['cats'] }))}>×</button>}</span>)}
            </div>
            {can('catalog.write') && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); post('synonyms', { text: syn }).then(() => { setSyn(''); qc.invalidateQueries({ queryKey: ['cats'] }); }); }}><Input value={syn} onChange={(e) => setSyn(e.target.value)} placeholder="מילה נרדפת" className="max-w-xs" /><Button variant="secondary" type="submit" disabled={syn.length < 2}>הוספה</Button></form>}
          </Section>
          <Section title="יומן AI לתחום">
            <Table dense rows={aiJobs} cols={[{ key: 'createdAt', label: 'זמן', render: (r: any) => dateTime(r.createdAt) }, { key: 'kind', label: 'סוג' }, { key: 'status', label: 'סטטוס', render: (r: any) => <Badge tone={r.status === 'SUCCEEDED' ? 'green' : 'amber'}>{r.status}</Badge> }, { key: 'err', label: 'הערה', render: (r: any) => r.error ?? '—' }]} />
          </Section>
        </div>
        <Card className="text-center">
          <div className="text-sm text-ink-400 mb-3">הדמיה על לוח עץ</div>
          <div className="plaque-wood rounded-2xl p-6 grid place-items-center"><Plate icon={current?.svg} name={c.name} /></div>
          <KV items={[['מפרסמים', num(c._count?.advertisers ?? 0)], ['גלופות', num(c._count?.plaques ?? 0)], ['תבנית כרטיס', c.defaultTemplate], ['אושר לייצור', c.productionApproved ? 'כן' : 'לא']]} />
        </Card>
      </div>
      <Modal open={merge} onClose={() => setMerge(false)} title="מיזוג לתחום קיים" footer={<Button variant="danger" disabled={!target} onClick={() => post('merge', { targetId: target }).then(() => setMerge(false))}>מיזוג</Button>}>
        <Field label="תחום יעד" hint="המפרסמים, הגלופות והמילים הנרדפות יעברו לתחום היעד"><Select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">בחירה…</option>{all.data?.filter((x) => x.id !== id && x.status === 'APPROVED').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
      </Modal>
      {reason.dialog}
    </div>
  );
}
