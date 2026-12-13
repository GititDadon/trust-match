// Control center: every digital business card — list with search/filters, and a card page with live preview,
// permanent link, publish / take down (with reason), edit and image, versions. Server enforces all permissions.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { date, dateTime, num } from '../../lib/format';
import { Badge, Button, Card, ErrorBox, IconSvg, Input, LinkButton, Loading, Notice, PageHeader, Section, Select, Stat, Table, useReasonDialog, useToast } from '../../ui/kit';
import { CardPreview, type CardData, type CardTemplate } from '../../ui/brand';
import { CardEditor } from '../../ui/CardEditor';
import { CardLinkPanel, CardSuccess, copyText } from '../../ui/CardShare';
import { Pager } from './Hosts';
import { Lock } from 'lucide-react';

const STATUS: Record<string, string> = { DRAFT: 'טיוטה', ACTIVE: 'מפורסם', INACTIVE: 'מושבת' };

export function CardsList() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const f = { q: sp.get('q') ?? '', status: sp.get('status') ?? '', plan: sp.get('plan') ?? '', visibility: sp.get('visibility') ?? '', page: sp.get('page') ?? '1' };
  const q = useQuery({ queryKey: ['cards', f], queryFn: () => api.get<any>(`/api/admin/cards${qs(f)}`) });
  const upd = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n); };
  return (
    <div>
      <PageHeader title="כרטיסי ביקור" subtitle="כל כרטיסי הביקור הדיגיטליים ברשת, כולל טיוטות שטרם פורסמו" actions={<LinkButton to="/admin/gallery" variant="secondary">תצוגת גלריה עם QR</LinkButton>} />
      <Card>
        <div className="flex flex-wrap gap-2 mb-4">
          <Input aria-label="חיפוש כרטיס" placeholder="חיפוש שם, עסק, טלפון, קוד או כתובת" defaultValue={f.q} onKeyDown={(e) => e.key === 'Enter' && upd('q', (e.target as HTMLInputElement).value.trim())} className="max-w-xs h-10" />
          <Select value={f.status} onChange={(e) => upd('status', e.target.value)} className="w-40 h-10"><option value="">כל הסטטוסים</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Select value={f.visibility} onChange={(e) => upd('visibility', e.target.value)} className="w-44 h-10"><option value="">גלוי ומוסתר</option><option value="public">גלוי לציבור</option><option value="hidden">לא גלוי לציבור</option></Select>
          <Select value={f.plan} onChange={(e) => upd('plan', e.target.value)} className="w-36 h-10"><option value="">כל המסלולים</option><option value="PLUS">פלוס</option><option value="BASIC">בסיס</option><option value="PREMIUM">פרימיום</option></Select>
        </div>
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : (
          <>
            <Table pageSize={Infinity} dense rows={q.data.rows} onRow={(r: any) => nav(`/admin/cards/${r.id}`)} empty="לא נמצאו כרטיסים" cols={[
              { key: 'img', label: '', className: 'w-14', render: (r: any) => <div className="size-11 rounded-xl bg-paper-100 grid place-items-center overflow-hidden text-brand-700">{r.imageUrl ? <img src={r.imageUrl} alt="" className="size-full object-cover" /> : <IconSvg svg={r.iconSvg} className="size-7" />}</div> },
              { key: 'name', label: 'עסק ומפרסם', sort: (r: any) => r.businessName, render: (r: any) => <div className="min-w-0"><div className="font-medium truncate">{r.businessName}</div><div className="text-xs text-ink-400 truncate">{r.fullName}{r.advCode ? <> · <bdi className="num">{r.advCode}</bdi></> : null}</div></div> },
              { key: 'category', label: 'תחום · מסלול', sort: (r: any) => r.category, className: 'max-w-[130px]', render: (r: any) => <div className="leading-5"><div>{r.category}</div><div className="text-xs text-ink-400">{r.planName ?? 'ללא מסלול'}</div></div> },
              { key: 'status', label: 'סטטוס', sort: (r: any) => r.statusLabel, render: (r: any) => <Badge dot tone={r.isPublic ? 'green' : r.status === 'INACTIVE' ? 'red' : 'amber'}>{r.statusLabel}</Badge> },
              { key: 'dates', label: 'נוצר · עודכן', sort: (r: any) => r.createdAt, render: (r: any) => <div className="text-xs num text-ink-500">{date(r.createdAt)}<br />{date(r.updatedAt)}</div> },
              { key: 'visits', label: 'כניסות 30 יום', sort: (r: any) => (r.visitsPlaque30 ?? 0) + (r.visitsShare30 ?? 0), render: (r: any) => <div className="text-xs whitespace-nowrap leading-5"><span className="num">{num(r.visitsPlaque30)}</span> מגלופה<br /><span className="num">{num(r.visitsShare30)}</span> משיתוף</div> },
              { key: 'link', label: 'קישור', render: (r: any) => <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <a className="text-brand-700 underline ltr text-xs truncate block max-w-[120px]" href={r.isPublic ? r.url : `/c/${r.slug}?preview=1`} target="_blank" rel="noopener">/c/{r.slug}</a>
                {/* Same rule as the gallery and the server (cardVisibility): no share link to copy until the card is public (QA 06). */}
                {r.isPublic
                  ? <button type="button" className="text-xs text-ink-500 hover:text-ink-800 underline" onClick={async () => (await copyText(r.url)) ? toast.ok('הקישור הועתק') : toast.err('לא ניתן להעתיק')} aria-label={`העתקה של הקישור לכרטיס ${r.businessName}`}>העתקה</button>
                  : <span className="text-xs text-ink-500 inline-flex items-center gap-1" title="שיתוף ייפתח לאחר פרסום הכרטיס"><Lock className="size-3" aria-hidden="true" />לא לשיתוף</span>}
              </div> },
            ]} />
            <Pager total={q.data.total} page={Number(f.page)} size={q.data.pageSize} onPage={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); }} />
          </>
        )}
      </Card>
    </div>
  );
}

export function CardDetail() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const reason = useReasonDialog();
  const [saved, setSaved] = useState<string | null>(null);
  const [imgBusy, setImgBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['card', id], queryFn: () => api.get<any>(`/api/admin/cards/${id}`) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const c = q.data;
  const viewHref = c.isPublic ? c.url : `/c/${c.slug}?preview=1`;
  const name = c.data.businessName || c.data.fullName;
  const canWrite = can('advertisers.write');
  const preview = <CardPreview data={c.data as CardData} template={c.template as CardTemplate} icon={c.iconSvg} imageUrl={c.imageUrl} hostName={c.hostName} category={c.advertiser.category} />;
  const refresh = () => qc.invalidateQueries({ queryKey: ['card', id] }).then(() => qc.invalidateQueries({ queryKey: ['cards'] }));

  if (sp.get('created') === '1') {
    return (
      <div className="max-w-xl mx-auto">
        <CardSuccess lockShare preview={preview} url={c.url} viewHref={viewHref} isPublic={c.isPublic} statusLabel={c.statusLabel} reason={c.visibilityReason} name={name}
          onEdit={() => { setSp({}); setEditing(true); }} primary={{ label: 'חזרה לרשימת הכרטיסים', href: '/admin/cards' }}
          secondary={<div className="text-center text-sm"><Link className="text-brand-700 underline" to={`/admin/advertisers/${c.advertiser.id}`}>לכרטיס המפרסם</Link></div>} />
      </div>
    );
  }

  const toggle = canWrite && (c.status === 'ACTIVE'
    ? <Button variant="danger" onClick={() => reason.ask({ title: 'השבתת הכרטיס', label: 'סיבת ההשבתה', confirm: 'השבתה', danger: true, run: (r) => api.post(`/api/admin/cards/${c.id}/status`, { status: 'INACTIVE', reason: r }).then(refresh) })}>השבתה</Button>
    : c.editable && <Button variant="teal" onClick={() => reason.ask({ title: 'פרסום הכרטיס', label: 'סיבה / אישור', confirm: 'פרסום', run: (r) => api.post(`/api/admin/cards/${c.id}/status`, { status: 'ACTIVE', reason: r }).then(refresh) })}>פרסום</Button>);

  return (
    <div className="grid gap-5">
      <PageHeader back="/admin/cards" title={name} subtitle={<>{c.advertiser.fullName} · {c.advertiser.category} · <Link className="underline" to={`/admin/advertisers/${c.advertiser.id}`}>כרטיס המפרסם</Link></>} actions={<>
        {canWrite && c.editable && !editing && <Button variant="secondary" onClick={() => setEditing(true)}>עריכת הכרטיס</Button>}
        {toggle}
      </>} />
      {saved && <Notice tone="green" title="השינויים נשמרו">{saved} <a className="underline font-medium" href={viewHref} target="_blank" rel="noopener">לצפייה בכרטיס</a></Notice>}
      {editing ? (
        <CardEditor key={c.version} initial={{ data: c.data, template: c.template }} editable={canWrite && c.editable} draftKey={`tm-admin-card-${c.id}`} icon={c.iconSvg} imageUrl={c.imageUrl} hostName={c.hostName} category={c.advertiser.category}
          header={<div className="flex items-center justify-between"><h2 className="text-lg font-semibold">עריכת הכרטיס</h2><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>סגירת העריכה</Button></div>}
          phoneHint="שינוי מספר: כרטיס המפרסם ← החלפת טלפון (באימות)"
          saveLabel={c.isPublic ? 'שמירה ופרסום' : 'שמירה'}
          onSave={async (d) => { await api.put(`/api/admin/cards/${c.id}`, d); toast.ok('הכרטיס נשמר'); setSaved(c.isPublic ? 'הכרטיס הציבורי עודכן. הקישור הקבוע לא השתנה.' : 'הכרטיס נשמר. הוא יוצג לציבור לאחר הפרסום.'); await refresh(); }}
          imageBusy={imgBusy}
          onImage={async (kind, file, crop) => { setImgBusy(true); try { const fd = new FormData(); fd.append('kind', kind); if (file) fd.append('file', file); if (crop) fd.append('crop', JSON.stringify(crop)); await api.upload(`/api/admin/cards/${c.id}/image`, fd); await refresh(); } finally { setImgBusy(false); } }} />
      ) : (
        <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
          <div className="grid gap-5 min-w-0">
            <CardLinkPanel lockShare url={c.url} viewHref={viewHref} isPublic={c.isPublic} statusLabel={c.statusLabel} reason={c.visibilityReason} name={name} />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Stat label="סריקות גלופה" value={num(c.stats30.scans)} sub="30 יום" />
              <Stat label="כניסות מהגלופה" value={num(c.stats30.visitsPlaque)} sub="30 יום" />
              <Stat label="כניסות משיתוף" value={num(c.stats30.visitsShare)} sub="30 יום" />
              <Stat label="פניות" value={num(c.stats30.clicks)} sub="30 יום" />
            </div>
            <Section title="פרטים">
              <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                {([['מסלול', c.planName ?? '—'], ['סטטוס פרסום', STATUS[c.status]], ['נוצר', dateTime(c.createdAt)], ['עודכן לאחרונה', dateTime(c.updatedAt)], ['פורסם לראשונה', c.publishedAt ? dateTime(c.publishedAt) : '—'], ['עיצוב', c.template]] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-paper-100 py-1.5"><span className="text-ink-400">{k}</span><span className="font-medium">{v}</span></div>)}
              </div>
              {!c.editable && <Notice tone="sand" className="mt-3">המנוי הנוכחי של המפרסם אינו כולל כרטיס ביקור, ולכן לא ניתן לערוך או לפרסם אותו.</Notice>}
            </Section>
            <Section title="גרסאות">
              <Table dense rows={c.versions.map((v: any) => ({ ...v, id: String(v.version) }))} cols={[{ key: 'version', label: 'גרסה', render: (v: any) => <span className="num">{v.version}</span> }, { key: 'source', label: 'מקור', render: (v: any) => ({ AI: 'הצעת AI', USER: 'המפרסם', ADMIN: 'צוות' } as Record<string, string>)[v.source] ?? v.source }, { key: 'createdAt', label: 'תאריך', render: (v: any) => dateTime(v.createdAt) }]} />
            </Section>
          </div>
          <div className="lg:sticky lg:top-6"><div className="text-sm text-ink-400 mb-2 text-center">כך הכרטיס נראה</div>{preview}</div>
        </div>
      )}
      {reason.dialog}
    </div>
  );
}
