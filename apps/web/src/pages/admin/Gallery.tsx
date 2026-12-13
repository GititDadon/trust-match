// Control center: gallery of every digital business card in the network – grouped by category, with search,
// filters, sorting, grid / list views, a live preview, the card's share QR (view + SVG/PNG download) and quick links.
// Two QR codes are kept apart on purpose: the card's *share* QR (its permanent /c/ link) and the physical *plaque* QR
// (/q/<code>, routed by the business rules to WhatsApp or the card). A card that is not cleared for publication is
// never offered for sharing: its share QR and link are locked until it is published.
// Read-only screen; all data and permissions come from GET /api/admin/cards (advertisers.read).
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { flushSync } from 'react-dom';
import { Copy, Download, ExternalLink, Eye, LayoutGrid, List, Lock, Pencil, QrCode, Search, SlidersHorizontal, UserRound, X } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { Pager } from './Hosts';
import { date, num } from '../../lib/format';
import { Badge, Button, Card, ErrorBoundary, ErrorBox, IconSvg, Input, Modal, Select, Table, Tip, cx, useToast } from '../../ui/kit';
import { CardPreview, type CardData, type CardTemplate } from '../../ui/brand';
import { copyText } from '../../ui/CardShare';
import { useReducedMotion } from '../../ui/motion';

type Row = {
  id: string; slug: string; url: string; status: string; statusLabel: string; isPublic: boolean; template: CardTemplate;
  imageUrl: string | null; iconSvg: string | null; businessName: string; fullName: string; title: string | null;
  advertiserId: string; advCode: string | null; category: string; categoryId: string; plan: string | null; planName: string | null;
  createdAt: string; updatedAt: string; visitsPlaque30: number; visitsShare30: number;
  hostName: string | null; services: string[]; hasWhatsapp: boolean; hasPhone: boolean;
};
const tone = (r: Row) => (r.isPublic ? 'green' : r.status === 'INACTIVE' ? 'red' : 'amber') as 'green' | 'red' | 'amber';
// Sorting, filtering, search, counts, category facets and paging all run on the server (QA 02/07): the gallery never
// loads every card, so a card is never "missing" past a page limit, and counts cover every match.
const SORTS: Record<string, string> = { updated: 'עודכן לאחרונה', created: 'נוצר לאחרונה', name: 'שם העסק (א–ת)', visits: 'הכי הרבה כניסות (30 יום)' };
const PAGE = 48;
type Resp = { rows: Row[]; total: number; counts: { all: number; published: number }; categories: { id: string; name: string; icon: string | null; count: number }[]; page: number; pageSize: number };
const qrSrc = (id: string, f: 'svg' | 'png' = 'svg', dl = false) => `/api/admin/cards/${id}/qr?format=${f}${dl ? '&download=1' : ''}`;
const iconBtn = 'press size-8 grid place-items-center rounded-lg text-ink-400 hover:text-brand-700 hover:bg-brand-100/70 transition-colors';
const lockedBtn = 'size-8 grid place-items-center rounded-lg text-ink-300 cursor-not-allowed';

/** Runs a state change inside a View Transition when the browser supports it (smooth filtering), else directly. */
function useSmooth() {
  const reduced = useReducedMotion();
  return (fn: () => void) => {
    const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!reduced && d.startViewTransition) d.startViewTransition(() => flushSync(fn)); else fn();
  };
}

export function CardsGallery() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const smooth = useSmooth();
  // Unchanged parameters are not written again: a no-op URL update (e.g. on the search box's blur) would otherwise
  // replace the history entry while a link click is navigating away and send the user back to the gallery.
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); if (k !== 'page' && k !== 'view') n.delete('page');
    if (n.toString() === sp.toString()) return;
    smooth(() => setSp(n, { replace: true }));
  };
  const view = sp.get('view') === 'list' ? 'list' : 'grid';
  const f = { q: sp.get('q') ?? '', cat: sp.get('cat') ?? '', plan: sp.get('plan') ?? '', status: sp.get('status') ?? '', sort: sp.get('sort') ?? 'updated', group: sp.get('group') === '1', page: Math.max(1, Number(sp.get('page')) || 1) };
  const [q, setQ] = useState(f.q);
  // Search is sent to the server a moment after typing stops (and on blur / Enter).
  useEffect(() => { const t = setTimeout(() => { if (q.trim() !== f.q) set('q', q.trim()); }, 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const [preview, setPreview] = useState<Row | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const params = { q: f.q, categoryId: f.cat, plan: f.plan, ...(f.status === 'public' || f.status === 'hidden' ? { visibility: f.status } : { status: f.status }), sort: f.sort === 'updated' ? '' : f.sort, group: f.group ? '1' : '', page: String(f.page), pageSize: String(PAGE) };
  // Key under ['cards', …]: creating, editing, publishing or disabling a card invalidates ['cards'] and so refreshes
  // both the list and the gallery (QA 02).
  const r = useQuery({ queryKey: ['cards', 'gallery', params], queryFn: () => api.get<Resp>(`/api/admin/cards${qs(params)}`), placeholderData: keepPreviousData });
  const rows = r.data?.rows ?? [];
  const cats = r.data?.categories ?? [];
  const total = r.data?.total ?? 0;
  const catCount = useMemo(() => new Map(cats.map((c) => [c.id, c.count])), [cats]);
  // Grouped view: the server orders by category, so a page holds whole runs of a category. Categories with a single
  // matching card are gathered in one shared section instead of a row of near-empty panels.
  const groups = useMemo(() => {
    if (!f.group) return [{ key: 'all', name: '', icon: null as string | null, rows, count: rows.length }];
    const m = new Map<string, { key: string; name: string; icon: string | null; rows: Row[]; count: number }>();
    for (const x of rows) { const g = m.get(x.categoryId) ?? { key: x.categoryId, name: x.category, icon: x.iconSvg, rows: [], count: catCount.get(x.categoryId) ?? 0 }; g.rows.push(x); m.set(x.categoryId, g); }
    const big = [...m.values()].filter((g) => g.count > 1);
    const singles = [...m.values()].filter((g) => g.count <= 1).flatMap((g) => g.rows);
    return singles.length ? [...big, { key: 'singles', name: 'תחומים עם כרטיס אחד', icon: null, rows: singles, count: singles.length }] : big;
  }, [rows, f.group, catCount]);
  const copy = async (x: Row) => ((await copyText(x.url)) ? toast.ok('הקישור לשיתוף הכרטיס הועתק') : toast.err('לא ניתן להעתיק'));
  const filtered = !!(f.cat || f.plan || f.status || f.q);
  const secondaryCount = [f.plan, f.status, f.sort !== 'updated' ? f.sort : '', f.group ? '1' : ''].filter(Boolean).length;
  const clear = () => smooth(() => { setQ(''); setSp(new URLSearchParams(view === 'list' ? { view } : {}), { replace: true }); });
  const openHref = (x: Row) => (x.isPublic ? x.url : `/c/${x.slug}?preview=1`);
  const openLabel = (x: Row) => (x.isPublic ? 'פתיחה' : 'תצוגת צוות');
  // A locked share action: a real (disabled) button with a text name, so it is announced and focusable (QA 08).
  const locked = (x: Row) => <Tip text="שיתוף ייפתח לאחר פרסום הכרטיס"><button type="button" aria-disabled="true" onClick={(e) => e.preventDefault()} aria-label={`שיתוף נעול: הכרטיס של ${x.businessName} אינו מפורסם`} className={lockedBtn}><Lock className="size-4" aria-hidden="true" /></button></Tip>;
  const share = (x: Row) => x.isPublic ? <>
    <Tip text="העתקת קישור לשיתוף"><button type="button" onClick={() => copy(x)} aria-label={`העתקת הקישור של ${x.businessName}`} className={iconBtn}><Copy className="size-4" aria-hidden="true" /></button></Tip>
    <Tip text="הורדת QR לשיתוף (PNG)"><a href={qrSrc(x.id, 'png', true)} download aria-label={`הורדת QR לשיתוף של ${x.businessName}`} className={iconBtn}><Download className="size-4" aria-hidden="true" /></a></Tip>
  </> : locked(x);

  const secondary = (x: Row) => (
    <>
      {share(x)}
      <Tip text="פרטי המפרסם"><Link to={`/admin/advertisers/${x.advertiserId}`} aria-label={`פרטי המפרסם ${x.fullName}`} className={iconBtn}><UserRound className="size-4" aria-hidden="true" /></Link></Tip>
    </>
  );
  const actions = (x: Row) => (
    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      <Tip text="תצוגה מקדימה"><button type="button" onClick={() => setPreview(x)} aria-label={`תצוגה מקדימה של ${x.businessName}`} className={iconBtn}><Eye className="size-4" aria-hidden="true" /></button></Tip>
      <Tip text={x.isPublic ? 'פתיחת הכרטיס' : 'פתיחה בתצוגת צוות (לא מפורסם)'}><a href={openHref(x)} target="_blank" rel="noopener" aria-label={`${x.isPublic ? 'פתיחת הכרטיס' : 'תצוגת צוות'} של ${x.businessName}`} className={iconBtn}><ExternalLink className="size-4" aria-hidden="true" /></a></Tip>
      <Tip text="עריכה וניהול"><Link to={`/admin/cards/${x.id}`} aria-label={`עריכת הכרטיס של ${x.businessName}`} className={iconBtn}><Pencil className="size-4" aria-hidden="true" /></Link></Tip>
      {secondary(x)}
    </div>
  );

  // Tile = a live, cropped render of the business's own card (its template, photo/logo, name, services), so every
  // business keeps its identity in the gallery. The render is decorative (inert); actions are explicit, labelled buttons.
  const tile = (x: Row) => (
    <li key={x.id} style={{ viewTransitionName: `card-${x.id}` } as CSSProperties} className="group relative rounded-[22px] bg-white border border-paper-200 shadow-card overflow-hidden flex flex-col transition duration-300 hover:shadow-lift hover:-translate-y-1 hover:border-brand-200">
      <div className="relative h-[236px] sm:h-[330px] overflow-hidden bg-[linear-gradient(180deg,#eeecff_0%,#f7f8fc_70%)]">
        <div className="absolute inset-0 grid-bg opacity-60 [mask-image:linear-gradient(180deg,black,transparent_75%)]" aria-hidden="true" />
        <div className="absolute inset-x-0 top-5 flex justify-center pointer-events-none" aria-hidden="true" inert>
          <div className="w-[330px] shrink-0 origin-top scale-[.62] sm:scale-[.82] transition-transform duration-500 ease-[var(--ease-out)] sm:group-hover:scale-[.845] rounded-[28px] overflow-hidden shadow-[0_24px_50px_-20px_rgb(23_32_57/.35)] ring-1 ring-ink-900/5 bg-paper-100">
            <CardPreview compact template={x.template} icon={x.iconSvg} imageUrl={x.imageUrl} hostName={x.hostName} category={x.category}
              data={{ fullName: x.fullName, businessName: x.businessName, title: x.title, services: x.services, whatsapp: x.hasWhatsapp ? 'yes' : null, phone: x.hasPhone ? 'yes' : null }} />
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-white via-white/85 to-transparent" aria-hidden="true" />
        <span className={cx('absolute top-3 end-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold shadow-card ring-1', x.isPublic ? 'bg-white text-success-700 ring-success-600/15' : 'bg-white text-ink-700 ring-ink-900/10')}>
          <span className={cx('size-1.5 rounded-full', x.isPublic ? 'bg-success-600' : x.status === 'INACTIVE' ? 'bg-danger-600' : 'bg-warning-600')} aria-hidden="true" />{x.statusLabel}
        </span>
        {/* The share QR is requested only for a public card; a locked card shows a lock, never its QR (QA 06). */}
        <span className="absolute top-3 start-3 rounded-xl bg-white p-1 shadow-card ring-1 ring-ink-900/5" title={x.isPublic ? 'QR לשיתוף הכרטיס' : 'QR לשיתוף נעול עד לפרסום'}>
          {x.isPublic ? <img src={qrSrc(x.id)} alt="" loading="lazy" className="size-12 rounded-md" /> : <span className="size-12 rounded-md bg-paper-100 grid place-items-center text-ink-500"><Lock className="size-4" aria-hidden="true" /></span>}
        </span>
        <button type="button" onClick={() => setPreview(x)} aria-label={`תצוגה מקדימה של ${x.businessName}`} className="absolute inset-0 grid place-items-end justify-center pb-5 focus-visible:outline-offset-[-4px]">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-900/85 text-white text-[12.5px] font-medium px-3.5 h-8 backdrop-blur opacity-0 translate-y-1 transition duration-300 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100"><Eye className="size-3.5" aria-hidden="true" />תצוגה מקדימה</span>
        </button>
      </div>
      <div className="px-5 pt-1 pb-4 flex-1 flex flex-col">
        <div className="flex items-start gap-3">
          <span className="size-10 shrink-0 rounded-xl bg-brand-100/70 text-brand-600 grid place-items-center overflow-hidden ring-1 ring-brand-600/10">{x.imageUrl ? <img src={x.imageUrl} alt="" className="size-full object-cover" /> : <IconSvg svg={x.iconSvg} className="size-5" />}</span>
          <div className="min-w-0">
            <h3 className="font-semibold text-[16.5px] leading-snug truncate text-ink-900">{x.businessName}</h3>
            <p className="text-[13.5px] text-ink-500 truncate">{x.fullName}{x.title ? ` · ${x.title}` : ''}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 mt-3">
          {x.plan && <Badge tone={x.plan === 'PLUS' ? 'teal' : 'gray'}>{x.planName ?? x.plan}</Badge>}
          <Badge>{x.category}</Badge>
          <span className="text-[12px] text-ink-500 ms-auto num">{num(x.visitsPlaque30 + x.visitsShare30)} כניסות · 30 יום</span>
        </div>
        <div className="mt-4 pt-3 border-t border-paper-200/80 flex items-center gap-2">
          <Link to={`/admin/cards/${x.id}`} aria-label={`עריכה של ${x.businessName}`} className="press inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-brand-600 text-white text-[13px] font-medium hover:bg-brand-700"><Pencil className="size-3.5" aria-hidden="true" />עריכה</Link>
          <a href={openHref(x)} target="_blank" rel="noopener" aria-label={`${openLabel(x)} של ${x.businessName}`} className="press inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-paper-200 bg-white text-[13px] text-ink-700 hover:border-brand-300 hover:text-brand-700"><ExternalLink className="size-3.5" aria-hidden="true" />{openLabel(x)}</a>
          <div className="ms-auto flex items-center">{secondary(x)}</div>
        </div>
      </div>
    </li>
  );

  const statusSel = (cls = '') => <Select aria-label="סטטוס" value={f.status} onChange={(e) => set('status', e.target.value)} className={cls}><option value="">כל הסטטוסים</option><option value="public">גלוי לציבור</option><option value="hidden">לא גלוי לציבור</option><option value="DRAFT">טיוטה</option><option value="INACTIVE">מושבת</option></Select>;
  const planSeg = <div className="inline-flex rounded-lg bg-paper-100 border border-paper-200 p-0.5" role="group" aria-label="מסלול">
    {[['', 'הכול'], ['BASIC', 'בסיס'], ['PLUS', 'פלוס']].map(([k, l]) => <button key={k} type="button" aria-pressed={f.plan === k} onClick={() => set('plan', k)} className={cx('press h-8 px-3 rounded-md text-[13px] transition-colors', f.plan === k ? 'bg-white text-brand-700 shadow-card font-medium' : 'text-ink-500 hover:text-ink-900')}>{l}</button>)}
  </div>;
  const sortSel = (cls = '') => <Select aria-label="מיון" value={f.sort} onChange={(e) => set('sort', e.target.value === 'updated' ? '' : e.target.value)} className={cls}>{Object.entries(SORTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>;
  const groupSwitch = <label className="inline-flex items-center gap-2 text-[13px] text-ink-600 cursor-pointer select-none">
    <span className="relative inline-flex"><input type="checkbox" role="switch" className="peer sr-only" checked={f.group} onChange={(e) => set('group', e.target.checked ? '1' : '')} /><span className="w-9 h-5 rounded-full bg-ink-200 peer-checked:bg-brand-600 transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-brand-600/20" /><span className="absolute top-0.5 start-0.5 size-4 rounded-full bg-white shadow transition-transform peer-checked:-translate-x-4" /></span>
    קיבוץ לפי תחום
  </label>;

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-3 mb-4 sm:mb-6">
        <div className="min-w-0">
          <h1 className="text-[22px] sm:text-[30px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">גלריית כרטיסי ביקור</h1>
          <p className="text-[13px] sm:text-[13.5px] text-ink-500 mt-0.5 sm:mt-1">{r.data ? <><span className="num">{num(r.data.counts.all)}</span> כרטיסים · <span className="num">{num(r.data.counts.published)}</span> מפורסמים · <span className="num">{num(cats.length)}</span> תחומים</> : 'כל כרטיסי הביקור ברשת, לפי תחום'}</p>
        </div>
        <div className="hidden sm:inline-flex rounded-lg bg-white border border-paper-200 p-0.5 shadow-card" role="group" aria-label="תצוגה">
          {(['grid', 'list'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => set('view', v === 'grid' ? '' : v)} className={cx('press h-8 px-3 rounded-md text-[13px] inline-flex items-center gap-1.5 transition-colors', view === v ? 'bg-brand-600 text-white shadow-sm' : 'text-ink-500 hover:text-ink-900')}>{v === 'grid' ? <LayoutGrid className="size-4" aria-hidden="true" /> : <List className="size-4" aria-hidden="true" />}{v === 'grid' ? 'רשת' : 'רשימה'}</button>)}
        </div>
      </header>

      <div className="rounded-2xl bg-white/90 backdrop-blur-md border border-paper-200 shadow-card p-2.5 sm:p-4 mb-4 sm:mb-6 sm:sticky sm:top-0 z-10">
        <div className="flex flex-wrap gap-2 items-center">
          <form role="search" className="relative flex-1 min-w-0 sm:min-w-[220px] sm:max-w-sm" onSubmit={(e) => { e.preventDefault(); set('q', q.trim()); }}>
            <Search className="size-4 absolute top-1/2 -translate-y-1/2 start-3 text-ink-400 pointer-events-none" aria-hidden="true" />
            <Input aria-label="חיפוש בגלריה" placeholder="שם עסק, בעל עסק, תחום או קוד" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => { if (q.trim() !== f.q) set('q', q.trim()); }} className="ps-9 pe-8" />
            {q && <button type="button" onClick={() => { setQ(''); set('q', ''); }} aria-label="ניקוי החיפוש" className="absolute top-1/2 -translate-y-1/2 end-2 size-6 grid place-items-center rounded-md text-ink-400 hover:text-ink-800 hover:bg-ink-100"><X className="size-3.5" aria-hidden="true" /></button>}
          </form>
          <button type="button" onClick={() => setFiltersOpen(true)} className="sm:hidden press h-10 px-3 rounded-lg border border-paper-200 bg-white text-[13.5px] text-ink-700 inline-flex items-center gap-1.5" aria-haspopup="dialog">
            <SlidersHorizontal className="size-4" aria-hidden="true" />מסננים{secondaryCount > 0 && <span className="num text-[11px] font-semibold rounded-full bg-brand-600 text-white px-1.5">{secondaryCount}</span>}
          </button>
          <div className="hidden sm:contents">
            {statusSel('w-40')}
            {planSeg}
            {sortSel('w-52')}
            <span className="ms-auto">{groupSwitch}</span>
          </div>
        </div>
        {cats.length > 1 && (
          <div className="flex gap-1.5 mt-2.5 sm:mt-3 overflow-x-auto pb-0.5 -mx-1 px-1 no-scrollbar" role="group" aria-label="סינון לפי תחום">
            <button type="button" aria-pressed={!f.cat} onClick={() => set('cat', '')} className={cx('press shrink-0 h-8 px-3 rounded-full text-[13px] border transition-colors', !f.cat ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-paper-200 text-ink-600 hover:border-brand-300 hover:text-brand-700')}>כל התחומים</button>
            {cats.map((c) => <button key={c.id} type="button" aria-pressed={f.cat === c.id} onClick={() => set('cat', f.cat === c.id ? '' : c.id)} className={cx('press shrink-0 h-8 ps-2 pe-3 rounded-full text-[13px] border inline-flex items-center gap-1.5 transition-colors', f.cat === c.id ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-paper-200 text-ink-600 hover:border-brand-300 hover:text-brand-700')}><IconSvg svg={c.icon} className="size-4" />{c.name} <span className="num opacity-75">{c.count}</span></button>)}
          </div>
        )}
        {r.data && <div className="mt-2 sm:mt-3 flex items-center gap-2 text-[12.5px] text-ink-500" aria-live="polite"><span><b className="num text-ink-800">{num(total)}</b> {filtered ? `מתוך ${num(r.data.counts.all)} תואמים` : 'כרטיסים'}</span>{filtered && <button type="button" onClick={clear} className="text-brand-700 hover:underline ms-1">ניקוי הסינון</button>}{r.isFetching && <span className="text-ink-400">· מתעדכן…</span>}</div>}
      </div>

      <Modal open={filtersOpen} onClose={() => setFiltersOpen(false)} title="מסננים ומיון" footer={<><Button onClick={() => setFiltersOpen(false)}>הצגת {num(total)} כרטיסים</Button>{filtered && <Button variant="ghost" onClick={() => { clear(); setFiltersOpen(false); }}>ניקוי הכול</Button>}</>}>
        <div className="grid gap-4">
          <label className="grid gap-1.5 text-[13px] text-ink-700">סטטוס{statusSel('w-full')}</label>
          <div className="grid gap-1.5 text-[13px] text-ink-700"><span>מסלול</span>{planSeg}</div>
          <label className="grid gap-1.5 text-[13px] text-ink-700">מיון{sortSel('w-full')}</label>
          {groupSwitch}
        </div>
      </Modal>

      <ErrorBoundary resetKey={view}>
        {r.isLoading ? <GallerySkeleton /> : r.error ? <ErrorBox error={r.error} retry={() => r.refetch()} /> : !rows.length ? (
          <div className="rounded-2xl border border-dashed border-paper-300 bg-white/60 py-12 sm:py-16 px-6 text-center fade">
            <div className="mx-auto mb-4 size-14 rounded-2xl bg-brand-100 text-brand-600 grid place-items-center"><QrCode className="size-7" aria-hidden="true" /></div>
            <div className="font-semibold text-ink-900 text-[16px]">{r.data?.counts.all ? 'אין כרטיסים שמתאימים לסינון' : 'עדיין אין כרטיסי ביקור ברשת'}</div>
            <p className="text-[14px] text-ink-500 mt-1.5 max-w-sm mx-auto">{r.data?.counts.all ? 'נסו לשנות את החיפוש או את המסננים.' : 'כרטיסים נוצרים בהרשמה במסלול פלוס או מרשומת המפרסם.'}</p>
            {!!r.data?.counts.all && <Button variant="secondary" className="mt-5" onClick={clear}>ניקוי הסינון</Button>}
          </div>
        ) : view === 'grid' ? (
          f.group ? (
            <div className="grid gap-6">
              {groups.map((g) => (
                <section key={g.key} aria-label={g.name} className="fade">
                  <h2 className="flex items-center gap-2.5 mb-3 text-[15px] font-semibold text-ink-900">
                    <span className="size-8 rounded-lg bg-white border border-paper-200 shadow-card grid place-items-center text-brand-600">{g.icon ? <IconSvg svg={g.icon} className="size-4" /> : <LayoutGrid className="size-4" aria-hidden="true" />}</span>
                    <span className="truncate">{g.name}</span><span className="text-[12px] font-medium text-ink-500 bg-white border border-paper-200 rounded-full px-2 py-px num">{g.count}</span>
                    {g.key !== 'singles' && g.count > g.rows.length && <span className="text-[12px] font-normal text-ink-500">· מוצגים {g.rows.length} בעמוד זה</span>}
                  </h2>
                  <ul className="grid gap-4 sm:gap-5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{g.rows.map(tile)}</ul>
                </section>
              ))}
            </div>
          ) : (
            <ul className="grid gap-4 sm:gap-5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 stagger">{rows.map(tile)}</ul>
          )
        ) : (
          <Card pad={false} className="overflow-hidden fade">
            <Table rows={rows} pageSize={Infinity} onRow={(x) => nav(`/admin/cards/${x.id}`)} caption="כרטיסי ביקור" cols={[
              { key: 'qr', label: 'QR', className: 'w-14', render: (x) => x.isPublic ? <img src={qrSrc(x.id)} alt="" loading="lazy" className="size-10 rounded-md border border-paper-200 bg-white p-0.5" /> : <span className="size-10 rounded-md border border-paper-200 bg-paper-100 grid place-items-center text-ink-500" title="QR לשיתוף נעול עד לפרסום"><Lock className="size-4" aria-hidden="true" /></span> },
              { key: 'name', label: 'עסק ובעל העסק', render: (x) => <div className="flex items-center gap-3 min-w-0"><span className="size-9 shrink-0 rounded-lg bg-brand-100/60 text-brand-600 grid place-items-center overflow-hidden">{x.imageUrl ? <img src={x.imageUrl} alt="" className="size-full object-cover" /> : <IconSvg svg={x.iconSvg} className="size-5" />}</span><div className="min-w-0"><div className="font-medium truncate text-ink-900">{x.businessName}</div><div className="text-[12px] text-ink-500 truncate">{x.fullName}</div></div></div> },
              { key: 'category', label: 'תחום' },
              { key: 'plan', label: 'מסלול', render: (x) => x.plan ? <Badge tone={x.plan === 'PLUS' ? 'teal' : 'gray'}>{x.planName ?? x.plan}</Badge> : '—' },
              { key: 'status', label: 'סטטוס', render: (x) => <Badge dot tone={tone(x)}>{x.statusLabel}</Badge> },
              { key: 'updated', label: 'עודכן', className: 'hidden lg:table-cell', render: (x) => <span className="num text-[13px] text-ink-500">{date(x.updatedAt)}</span> },
              { key: 'act', label: 'פעולות', render: (x) => actions(x) },
            ]} />
          </Card>
        )}
      </ErrorBoundary>
      {r.data && total > PAGE && <Pager total={total} page={f.page} size={PAGE} note={null} onPage={(p) => { set('page', p > 1 ? String(p) : ''); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
      {preview && <PreviewModal row={preview} onClose={() => setPreview(null)} onCopy={() => copy(preview)} />}
    </div>
  );
}

function GallerySkeleton() {
  return (
    <div role="status" aria-live="polite" aria-busy="true"><span className="sr-only">טוען כרטיסים…</span>
    <ul className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="rounded-2xl bg-white border border-paper-200 overflow-hidden">
          <div className="skeleton h-[290px] rounded-none" />
          <div className="p-4 grid gap-2.5"><div className="skeleton h-4 w-2/3" /><div className="skeleton h-3 w-1/2" /><div className="flex gap-1.5"><div className="skeleton h-5 w-12" /><div className="skeleton h-5 w-16" /></div></div>
        </li>
      ))}
    </ul>
    </div>
  );
}

function PreviewModal({ row, onClose, onCopy }: { row: Row; onClose: () => void; onCopy: () => void }) {
  const d = useQuery({ queryKey: ['card', row.id], queryFn: () => api.get<any>(`/api/admin/cards/${row.id}`) });
  const isPublic: boolean = d.data ? !!d.data.isPublic : row.isPublic; // the card's own, fresh visibility wins
  const plaque = d.data?.plaque as { id: string; code: string; routeStatus: string | null; hostName: string } | null | undefined;
  return (
    <Modal open wide onClose={onClose} title={row.businessName} footer={<>
      <a href={isPublic ? row.url : `/c/${row.slug}?preview=1`} target="_blank" rel="noopener" className="press inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-brand-600 text-white text-[14px] font-medium hover:bg-brand-700"><ExternalLink className="size-4" aria-hidden="true" />{isPublic ? 'פתיחת הכרטיס' : 'תצוגת צוות'}</a>
      <Link to={`/admin/cards/${row.id}`} className="press inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-paper-200 bg-white text-[14px] hover:border-ink-300"><Pencil className="size-4" aria-hidden="true" />עריכה וניהול</Link>
      {isPublic && <Button variant="secondary" onClick={onCopy}><Copy className="size-4" aria-hidden="true" />העתקת קישור</Button>}
      <Link to={`/admin/advertisers/${row.advertiserId}`} className="press inline-flex items-center gap-2 h-10 px-4 rounded-lg text-[14px] text-ink-600 hover:bg-ink-100"><UserRound className="size-4" aria-hidden="true" />פרטי המפרסם</Link>
    </>}>
      <div className="grid md:grid-cols-[minmax(0,1fr)_240px] gap-6 items-start">
        <div className="max-h-[62vh] overflow-y-auto rounded-2xl bg-paper-100 border border-paper-200 p-4">
          {d.isLoading ? <div className="grid gap-3"><div className="skeleton h-28" /><div className="skeleton h-5 w-1/2 mx-auto" /><div className="skeleton h-10" /><div className="skeleton h-24" /></div> : d.error ? <ErrorBox error={d.error} /> : <CardPreview data={d.data.data as CardData} template={d.data.template} icon={d.data.iconSvg} imageUrl={d.data.imageUrl} hostName={d.data.hostName} category={d.data.advertiser.category} compact />}
        </div>
        <div className="grid gap-4">
          <section className="rounded-xl border border-paper-200 p-3" aria-label="QR לשיתוף הכרטיס">
            <div className="flex items-center justify-between mb-2"><span className="text-[13px] font-semibold text-ink-800">QR לשיתוף הכרטיס</span><Badge dot tone={isPublic ? 'green' : tone(row)}>{d.data?.statusLabel ?? row.statusLabel}</Badge></div>
            {isPublic ? <>
              <img src={qrSrc(row.id)} alt={`QR לשיתוף הכרטיס של ${row.businessName}`} className="w-full aspect-square rounded-lg bg-white" />
              <div className="text-[11.5px] text-ink-500 leading-5 mt-1.5">קישור קבוע לכרטיס: <bdi className="ltr text-ink-700 break-all">{row.url}</bdi></div>
              <div className="grid grid-cols-2 gap-2 mt-2.5">
                <a href={qrSrc(row.id, 'png', true)} download className="press h-9 inline-flex items-center justify-center gap-1.5 rounded-lg border border-paper-200 bg-white text-[13px] hover:border-brand-300 hover:text-brand-700"><Download className="size-3.5" aria-hidden="true" />PNG</a>
                <a href={qrSrc(row.id, 'svg', true)} download className="press h-9 inline-flex items-center justify-center gap-1.5 rounded-lg border border-paper-200 bg-white text-[13px] hover:border-brand-300 hover:text-brand-700"><Download className="size-3.5" aria-hidden="true" />SVG</a>
              </div>
            </> : (
              <div className="rounded-lg bg-paper-100 py-8 px-3 text-center"><Lock className="size-6 mx-auto text-ink-400" aria-hidden="true" /><p className="text-[12.5px] text-ink-500 mt-2 leading-5">הכרטיס אינו מורשה לפרסום עדיין, ולכן אין QR או קישור לשיתוף.{d.data?.visibilityReason ? ` ${d.data.visibilityReason}` : ''}</p></div>
            )}
          </section>
          <section className="rounded-xl border border-paper-200 p-3" aria-label="QR של הגלופה הפיזית">
            <div className="text-[13px] font-semibold text-ink-800 mb-1">QR של הגלופה הפיזית</div>
            <p className="text-[11.5px] text-ink-500 leading-5">קוד נפרד, מודפס על הגלופה אצל בית העסק המארח. הסריקה מנותבת לפי כללי המערכת (וואטסאפ או הכרטיס).</p>
            {plaque ? <Link to={`/admin/plaques/${plaque.id}`} className="mt-2 flex items-center gap-2 rounded-lg bg-paper-100 hover:bg-brand-100/60 px-2.5 py-2 text-[13px] transition-colors"><QrCode className="size-4 text-brand-600" aria-hidden="true" /><span className="ltr font-medium">{plaque.code}</span><span className="text-ink-400 truncate">· {plaque.hostName}</span></Link>
              : <p className="mt-2 text-[12.5px] text-ink-400">{d.isLoading ? 'טוען…' : 'אין גלופה פעילה למפרסם.'}</p>}
          </section>
          <div className="flex flex-wrap gap-1.5">{row.plan && <Badge tone={row.plan === 'PLUS' ? 'teal' : 'gray'}>{row.planName ?? row.plan}</Badge>}<Badge>{row.category}</Badge></div>
        </div>
      </div>
    </Modal>
  );
}
