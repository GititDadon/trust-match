// Control center: gallery of every digital business card in the network — grouped by category, with search,
// filters, sorting, grid / list views, a preview, the card's QR (view + SVG/PNG download) and quick links.
// Read-only screen; all data and permissions come from GET /api/admin/cards (advertisers.read).
import { useDeferredValue, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { date, num } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, IconSvg, Input, Loading, Modal, PageHeader, Select, Table, Tip, cx, useToast } from '../../ui/kit';
import { CardPreview, type CardData, type CardTemplate } from '../../ui/brand';
import { copyText } from '../../ui/CardShare';

type Row = {
  id: string; slug: string; url: string; status: string; statusLabel: string; isPublic: boolean; template: CardTemplate;
  imageUrl: string | null; iconSvg: string | null; businessName: string; fullName: string; title: string | null;
  advertiserId: string; advCode: string | null; category: string; categoryId: string; plan: string | null; planName: string | null;
  createdAt: string; updatedAt: string; visitsPlaque30: number; visitsShare30: number;
};
const tone = (r: Row) => (r.isPublic ? 'green' : r.status === 'INACTIVE' ? 'red' : 'amber') as 'green' | 'red' | 'amber';
const BAND: Record<string, string> = { CLASSIC: 'bg-ink-800', BOLD: 'bg-[#1e3a8a]', WARM: 'plaque-wood' };
const SORTS: Record<string, [string, (a: Row, b: Row) => number]> = {
  updated: ['עודכן לאחרונה', (a, b) => b.updatedAt.localeCompare(a.updatedAt)],
  created: ['נוצר לאחרונה', (a, b) => b.createdAt.localeCompare(a.createdAt)],
  name: ['שם העסק (א–ת)', (a, b) => a.businessName.localeCompare(b.businessName, 'he')],
  visits: ['הכי הרבה כניסות (30 יום)', (a, b) => (b.visitsPlaque30 + b.visitsShare30) - (a.visitsPlaque30 + a.visitsShare30)],
};
const I = (d: string) => <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const IC = {
  open: I('M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5'),
  copy: I('M9 9h11v11H9zM5 15H4V4h11v1'),
  qr: I('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2'),
  eye: I('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'),
  user: I('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0'),
  grid: I('M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'),
  list: I('M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01'),
};
const qrSrc = (id: string, f: 'svg' | 'png' = 'svg', dl = false) => `/api/admin/cards/${id}/qr?format=${f}${dl ? '&download=1' : ''}`;

export function CardsGallery() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const view = sp.get('view') === 'list' ? 'list' : 'grid';
  const f = { q: sp.get('q') ?? '', cat: sp.get('cat') ?? '', plan: sp.get('plan') ?? '', status: sp.get('status') ?? '', sort: sp.get('sort') ?? 'updated', group: sp.get('group') !== '0' };
  const [q, setQ] = useState(f.q);
  const dq = useDeferredValue(q.trim().toLowerCase());
  const [preview, setPreview] = useState<Row | null>(null);
  const r = useQuery({ queryKey: ['cards-gallery', f.status], queryFn: () => api.get<{ rows: Row[]; total: number }>(`/api/admin/cards?pageSize=500${f.status === 'public' || f.status === 'hidden' ? `&visibility=${f.status}` : f.status ? `&status=${f.status}` : ''}`) });
  const all = r.data?.rows ?? [];
  const cats = useMemo(() => {
    const m = new Map<string, { id: string; name: string; icon: string | null; count: number }>();
    for (const x of all) { const c = m.get(x.categoryId) ?? { id: x.categoryId, name: x.category, icon: x.iconSvg, count: 0 }; c.count++; m.set(x.categoryId, c); }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'he'));
  }, [all]);
  const rows = useMemo(() => {
    const out = all.filter((x) => (!f.cat || x.categoryId === f.cat) && (!f.plan || x.plan === f.plan) &&
      (!dq || [x.businessName, x.fullName, x.category, x.title, x.slug, x.advCode].some((v) => v && String(v).toLowerCase().includes(dq))));
    return out.sort(SORTS[f.sort]?.[1] ?? SORTS.updated[1]);
  }, [all, f.cat, f.plan, f.sort, dq]);
  const groups = useMemo(() => {
    if (!f.group) return [{ key: 'all', name: '', icon: null as string | null, rows }];
    const m = new Map<string, { key: string; name: string; icon: string | null; rows: Row[] }>();
    for (const x of rows) { const g = m.get(x.categoryId) ?? { key: x.categoryId, name: x.category, icon: x.iconSvg, rows: [] }; g.rows.push(x); m.set(x.categoryId, g); }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'he'));
  }, [rows, f.group]);
  const copy = async (x: Row) => ((await copyText(x.url)) ? toast.ok('הקישור הועתק') : toast.err('לא ניתן להעתיק'));
  const published = all.filter((x) => x.isPublic).length;
  const actions = (x: Row, compact?: boolean) => (
    <div className={cx('flex items-center', compact ? 'gap-0.5' : 'gap-1')} onClick={(e) => e.stopPropagation()}>
      <Tip text="תצוגה מקדימה"><button type="button" onClick={() => setPreview(x)} aria-label={`תצוגה מקדימה של ${x.businessName}`} className="press size-8 grid place-items-center rounded-md text-ink-500 hover:text-ink-900 hover:bg-ink-100">{IC.eye}</button></Tip>
      <Tip text="פתיחת הכרטיס"><a href={x.isPublic ? x.url : `/c/${x.slug}?preview=1`} target="_blank" rel="noopener" aria-label={`פתיחת הכרטיס של ${x.businessName}`} className="press size-8 grid place-items-center rounded-md text-ink-500 hover:text-ink-900 hover:bg-ink-100">{IC.open}</a></Tip>
      <Tip text="העתקת קישור"><button type="button" onClick={() => copy(x)} aria-label={`העתקת הקישור של ${x.businessName}`} className="press size-8 grid place-items-center rounded-md text-ink-500 hover:text-ink-900 hover:bg-ink-100">{IC.copy}</button></Tip>
      <Tip text="הורדת QR (PNG)"><a href={qrSrc(x.id, 'png', true)} download aria-label={`הורדת QR של ${x.businessName}`} className="press size-8 grid place-items-center rounded-md text-ink-500 hover:text-ink-900 hover:bg-ink-100">{IC.qr}</a></Tip>
      <Tip text="פרטי המפרסם"><Link to={`/admin/advertisers/${x.advertiserId}`} aria-label={`פרטי המפרסם ${x.fullName}`} className="press size-8 grid place-items-center rounded-md text-ink-500 hover:text-ink-900 hover:bg-ink-100">{IC.user}</Link></Tip>
    </div>
  );
  const tile = (x: Row) => (
    <li key={x.id} className="group lift rounded-xl bg-white border border-paper-200 shadow-card overflow-hidden flex flex-col">
      <button type="button" onClick={() => setPreview(x)} className="text-right" aria-label={`תצוגה מקדימה של ${x.businessName}`}>
        <div className={cx('h-14 relative', BAND[x.template] ?? BAND.CLASSIC)}>
          <span className="absolute top-2.5 start-3 text-[10px] text-white/80">{x.template === 'BOLD' ? 'בולט' : x.template === 'WARM' ? 'חם' : 'קלאסי'}</span>
        </div>
        <div className="relative px-4 -mt-7 flex items-end justify-between gap-3">
          <span className="size-14 rounded-xl bg-white ring-4 ring-white shadow-card grid place-items-center overflow-hidden text-ink-700">{x.imageUrl ? <img src={x.imageUrl} alt="" className="size-full object-cover" /> : <IconSvg svg={x.iconSvg} className="size-8" />}</span>
          <img src={qrSrc(x.id)} alt="" loading="lazy" className="size-14 rounded-md border border-paper-200 bg-white p-0.5 translate-y-1" />
        </div>
        <div className="px-4 pt-3">
          <div className="font-semibold text-[15px] leading-snug truncate text-ink-900">{x.businessName}</div>
          <div className="text-[13px] text-ink-500 truncate">{x.fullName}{x.title ? ` · ${x.title}` : ''}</div>
          <div className="flex flex-wrap items-center gap-1.5 mt-3">
            <Badge dot tone={tone(x)}>{x.statusLabel}</Badge>
            {x.plan && <Badge tone={x.plan === 'PLUS' ? 'teal' : 'gray'}>{x.planName ?? x.plan}</Badge>}
            <Badge>{x.category}</Badge>
          </div>
        </div>
      </button>
      <div className="mt-auto px-4 pt-3 pb-3 flex items-center justify-between gap-2">
        <span className="text-[12px] text-ink-400 num">{num(x.visitsPlaque30 + x.visitsShare30)} כניסות · 30 יום</span>
        {actions(x, true)}
      </div>
    </li>
  );
  return (
    <div>
      <PageHeader title="גלריית כרטיסי ביקור" subtitle={r.data ? `${num(all.length)} כרטיסים · ${num(published)} מפורסמים · ${num(cats.length)} תחומים` : 'כל כרטיסי הביקור ברשת, לפי תחום'} actions={
        <div className="inline-flex rounded-lg bg-white border border-paper-200 p-0.5 shadow-card" role="group" aria-label="תצוגה">
          {(['grid', 'list'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => set('view', v === 'grid' ? '' : v)} className={cx('press h-8 px-3 rounded-md text-[13px] inline-flex items-center gap-1.5', view === v ? 'bg-ink-800 text-white' : 'text-ink-500 hover:text-ink-900')}>{v === 'grid' ? IC.grid : IC.list}{v === 'grid' ? 'רשת' : 'רשימה'}</button>)}
        </div>
      } />
      <Card pad={false} className="p-3 sm:p-4 mb-5 sticky top-0 z-10">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <svg viewBox="0 0 24 24" className="size-4 absolute top-1/2 -translate-y-1/2 start-3 text-ink-400 pointer-events-none" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <Input aria-label="חיפוש בגלריה" placeholder="שם עסק, בעל עסק, תחום או קוד" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => set('q', q.trim())} className="ps-9" />
          </div>
          <Select aria-label="תחום" value={f.cat} onChange={(e) => set('cat', e.target.value)} className="w-44"><option value="">כל התחומים</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.count})</option>)}</Select>
          <Select aria-label="סטטוס" value={f.status} onChange={(e) => set('status', e.target.value)} className="w-40"><option value="">כל הסטטוסים</option><option value="public">גלוי לציבור</option><option value="hidden">לא גלוי לציבור</option><option value="DRAFT">טיוטה</option><option value="INACTIVE">מושבת</option></Select>
          <div className="inline-flex rounded-lg bg-paper-100 border border-paper-200 p-0.5" role="group" aria-label="מסלול">
            {[['', 'הכול'], ['BASIC', 'בסיס'], ['PLUS', 'פלוס']].map(([k, l]) => <button key={k} type="button" aria-pressed={f.plan === k} onClick={() => set('plan', k)} className={cx('press h-8 px-3 rounded-md text-[13px]', f.plan === k ? 'bg-white text-ink-900 shadow-card font-medium' : 'text-ink-500 hover:text-ink-900')}>{l}</button>)}
          </div>
          <Select aria-label="מיון" value={f.sort} onChange={(e) => set('sort', e.target.value === 'updated' ? '' : e.target.value)} className="w-52">{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select>
          <label className="inline-flex items-center gap-2 text-[13px] text-ink-600 cursor-pointer select-none ms-auto">
            <input type="checkbox" className="accent-ink-800 size-4" checked={f.group} onChange={(e) => set('group', e.target.checked ? '' : '0')} />קיבוץ לפי תחום
          </label>
        </div>
        {cats.length > 1 && (
          <div className="flex gap-1.5 mt-3 overflow-x-auto pb-0.5" role="group" aria-label="סינון מהיר לפי תחום">
            <button type="button" aria-pressed={!f.cat} onClick={() => set('cat', '')} className={cx('press shrink-0 h-8 px-3 rounded-full text-[13px] border', !f.cat ? 'bg-ink-800 text-white border-ink-800' : 'bg-white border-paper-300 text-ink-600 hover:border-ink-300')}>הכול <span className="num opacity-70">{all.length}</span></button>
            {cats.map((c) => <button key={c.id} type="button" aria-pressed={f.cat === c.id} onClick={() => set('cat', f.cat === c.id ? '' : c.id)} className={cx('press shrink-0 h-8 ps-2 pe-3 rounded-full text-[13px] border inline-flex items-center gap-1.5', f.cat === c.id ? 'bg-ink-800 text-white border-ink-800' : 'bg-white border-paper-300 text-ink-600 hover:border-ink-300')}><IconSvg svg={c.icon} className="size-4" />{c.name} <span className="num opacity-70">{c.count}</span></button>)}
          </div>
        )}
      </Card>
      {r.isLoading ? <Loading /> : r.error ? <ErrorBox error={r.error} retry={() => r.refetch()} /> : !rows.length ? (
        <Card><Empty title={all.length ? 'אין כרטיסים שמתאימים לסינון' : 'עדיין אין כרטיסי ביקור ברשת'} action={all.length ? <Button variant="secondary" onClick={() => { setQ(''); setSp(new URLSearchParams(view === 'list' ? { view } : {})); }}>ניקוי הסינון</Button> : undefined}>{all.length ? 'נסו לשנות את החיפוש או את המסננים.' : 'כרטיסים נוצרים בהרשמה במסלול פלוס או מרשומת המפרסם.'}</Empty></Card>
      ) : view === 'grid' ? (
        f.group ? (
          // Grouped: one column per category, flowing like a masonry so small categories sit side by side.
          <div className="columns-1 md:columns-2 xl:columns-3 gap-5">
            {groups.map((g) => (
              <section key={g.key} aria-label={g.name} className="break-inside-avoid mb-5 rounded-2xl bg-paper-50 border border-paper-200 p-3 fade">
                <h2 className="flex items-center gap-2.5 px-1 pt-1 pb-3 text-[14px] font-semibold text-ink-800"><span className="size-7 rounded-md bg-white border border-paper-200 grid place-items-center text-ink-600"><IconSvg svg={g.icon} className="size-4.5" /></span><span className="flex-1">{g.name}</span><span className="text-[12px] font-normal text-ink-400 num">{g.rows.length} כרטיסים</span></h2>
                <ul className="grid gap-3">{g.rows.map(tile)}</ul>
              </section>
            ))}
          </div>
        ) : (
          <ul className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 stagger">{rows.map(tile)}</ul>
        )
      ) : (
        <Card>
          <Table rows={rows} onRow={(x) => nav(`/admin/cards/${x.id}`)} caption="כרטיסי ביקור" cols={[
            { key: 'qr', label: 'QR', className: 'w-14', render: (x) => <img src={qrSrc(x.id)} alt="" loading="lazy" className="size-10 rounded border border-paper-200 bg-white" /> },
            { key: 'name', label: 'עסק ובעל העסק', sort: (x) => x.businessName, render: (x) => <div className="min-w-0"><div className="font-medium truncate">{x.businessName}</div><div className="text-[12px] text-ink-400 truncate">{x.fullName}</div></div> },
            { key: 'category', label: 'תחום', sort: (x) => x.category },
            { key: 'plan', label: 'מסלול', sort: (x) => x.plan, render: (x) => x.plan ? <Badge tone={x.plan === 'PLUS' ? 'teal' : 'gray'}>{x.planName ?? x.plan}</Badge> : '—' },
            { key: 'status', label: 'סטטוס', sort: (x) => x.statusLabel, render: (x) => <Badge dot tone={tone(x)}>{x.statusLabel}</Badge> },
            { key: 'updated', label: 'עודכן', className: 'hidden lg:table-cell', sort: (x) => x.updatedAt, render: (x) => <span className="num text-[13px] text-ink-500">{date(x.updatedAt)}</span> },
            { key: 'act', label: 'פעולות', render: (x) => actions(x, true) },
          ]} />
        </Card>
      )}
      {preview && <PreviewModal row={preview} onClose={() => setPreview(null)} onCopy={() => copy(preview)} />}
    </div>
  );
}

function PreviewModal({ row, onClose, onCopy }: { row: Row; onClose: () => void; onCopy: () => void }) {
  const d = useQuery({ queryKey: ['card', row.id], queryFn: () => api.get<any>(`/api/admin/cards/${row.id}`) });
  return (
    <Modal open wide onClose={onClose} title={row.businessName} footer={<>
      <a href={row.isPublic ? row.url : `/c/${row.slug}?preview=1`} target="_blank" rel="noopener" className="press inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-ink-800 text-white text-[14px] font-medium hover:bg-ink-700">{IC.open}פתיחת הכרטיס</a>
      <Button variant="secondary" onClick={onCopy}>{IC.copy}העתקת קישור</Button>
      <Link to={`/admin/advertisers/${row.advertiserId}`} className="press inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-paper-300 bg-white text-[14px] hover:border-ink-300">{IC.user}פרטי המפרסם</Link>
      <Link to={`/admin/cards/${row.id}`} className="press inline-flex items-center h-10 px-4 rounded-lg text-[14px] text-ink-600 hover:bg-ink-100">ניהול הכרטיס</Link>
    </>}>
      <div className="grid md:grid-cols-[minmax(0,1fr)_220px] gap-6 items-start">
        <div className="max-h-[60vh] overflow-y-auto rounded-2xl bg-paper-100 p-4">
          {d.isLoading ? <Loading /> : d.error ? <ErrorBox error={d.error} /> : <CardPreview data={d.data.data as CardData} template={d.data.template} icon={d.data.iconSvg} imageUrl={d.data.imageUrl} hostName={d.data.hostName} category={d.data.advertiser.category} compact />}
        </div>
        <div className="grid gap-3">
          <img src={qrSrc(row.id)} alt={`QR לכרטיס של ${row.businessName}`} className="w-full aspect-square rounded-lg border border-paper-200 bg-white p-2" />
          <div className="text-[12px] text-ink-500 leading-5">הקוד מוביל לקישור הקבוע של הכרטיס: <bdi className="ltr text-ink-700 break-all">{row.url}</bdi></div>
          <div className="grid grid-cols-2 gap-2">
            <a href={qrSrc(row.id, 'png', true)} download className="press h-9 inline-flex items-center justify-center rounded-lg border border-paper-300 bg-white text-[13px] hover:border-ink-300">הורדת PNG</a>
            <a href={qrSrc(row.id, 'svg', true)} download className="press h-9 inline-flex items-center justify-center rounded-lg border border-paper-300 bg-white text-[13px] hover:border-ink-300">הורדת SVG</a>
          </div>
          <div className="flex flex-wrap gap-1.5"><Badge dot tone={tone(row)}>{row.statusLabel}</Badge>{row.plan && <Badge tone={row.plan === 'PLUS' ? 'teal' : 'gray'}>{row.planName ?? row.plan}</Badge>}<Badge>{row.category}</Badge></div>
        </div>
      </div>
    </Modal>
  );
}
