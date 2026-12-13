// Control center: gallery of every digital business card in the network – grouped by category, with search,
// filters, sorting, grid / list views, a live preview, the card's share QR (view + SVG/PNG download) and quick links.
// Two QR codes are kept apart on purpose: the card's *share* QR (its permanent /c/ link) and the physical *plaque* QR
// (/q/<code>, routed by the business rules to WhatsApp or the card). A card that is not cleared for publication is
// never offered for sharing: its share QR and link are locked until it is published.
// Read-only screen; all data and permissions come from GET /api/admin/cards (advertisers.read).
import { useDeferredValue, useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { flushSync } from 'react-dom';
import { Copy, Download, ExternalLink, Eye, LayoutGrid, List, Lock, Pencil, QrCode, Search, SlidersHorizontal, UserRound, X } from 'lucide-react';
import { api } from '../../lib/api';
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
const SORTS: Record<string, [string, (a: Row, b: Row) => number]> = {
  updated: ['עודכן לאחרונה', (a, b) => b.updatedAt.localeCompare(a.updatedAt)],
  created: ['נוצר לאחרונה', (a, b) => b.createdAt.localeCompare(a.createdAt)],
  name: ['שם העסק (א–ת)', (a, b) => a.businessName.localeCompare(b.businessName, 'he')],
  visits: ['הכי הרבה כניסות (30 יום)', (a, b) => (b.visitsPlaque30 + b.visitsShare30) - (a.visitsPlaque30 + a.visitsShare30)],
};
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
  const set = (k: string, v: string) => smooth(() => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); });
  const view = sp.get('view') === 'list' ? 'list' : 'grid';
  const f = { q: sp.get('q') ?? '', cat: sp.get('cat') ?? '', plan: sp.get('plan') ?? '', status: sp.get('status') ?? '', sort: sp.get('sort') ?? 'updated', group: sp.get('group') === '1' };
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
  const copy = async (x: Row) => ((await copyText(x.url)) ? toast.ok('הקישור לשיתוף הכרטיס הועתק') : toast.err('לא ניתן להעתיק'));
  const published = all.filter((x) => x.isPublic).length;
  const filtered = !!(f.cat || f.plan || f.status || dq);
  const clear = () => smooth(() => { setQ(''); setSp(new URLSearchParams(view === 'list' ? { view } : {}), { replace: true }); });

  const secondary = (x: Row) => (
    <>
      {x.isPublic ? <>
        <Tip text="העתקת קישור לשיתוף"><button type="button" onClick={() => copy(x)} aria-label={`העתקת הקישור של ${x.businessName}`} className={iconBtn}><Copy className="size-4" aria-hidden="true" /></button></Tip>
        <Tip text="הורדת QR לשיתוף (PNG)"><a href={qrSrc(x.id, 'png', true)} download aria-label={`הורדת QR לשיתוף של ${x.businessName}`} className={iconBtn}><Download className="size-4" aria-hidden="true" /></a></Tip>
      </> : <Tip text="שיתוף ייפתח לאחר פרסום הכרטיס"><span tabIndex={0} aria-label="שיתוף נעול – הכרטיס אינו מפורסם" className={lockedBtn}><Lock className="size-4" aria-hidden="true" /></span></Tip>}
      <Tip text="פרטי המפרסם"><Link to={`/admin/advertisers/${x.advertiserId}`} aria-label={`פרטי המפרסם ${x.fullName}`} className={iconBtn}><UserRound className="size-4" aria-hidden="true" /></Link></Tip>
    </>
  );
  const actions = (x: Row) => (
    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      <Tip text="תצוגה מקדימה"><button type="button" onClick={() => setPreview(x)} aria-label={`תצוגה מקדימה של ${x.businessName}`} className={iconBtn}><Eye className="size-4" aria-hidden="true" /></button></Tip>
      <Tip text={x.isPublic ? 'פתיחת הכרטיס' : 'פתיחה בתצוגת צוות (לא מפורסם)'}><a href={x.isPublic ? x.url : `/c/${x.slug}?preview=1`} target="_blank" rel="noopener" aria-label={`פתיחת הכרטיס של ${x.businessName}`} className={iconBtn}><ExternalLink className="size-4" aria-hidden="true" /></a></Tip>
      <Tip text="עריכה וניהול"><Link to={`/admin/cards/${x.id}`} aria-label={`עריכת הכרטיס של ${x.businessName}`} className={iconBtn}><Pencil className="size-4" aria-hidden="true" /></Link></Tip>
      {x.isPublic ? <>
        <Tip text="העתקת קישור לשיתוף"><button type="button" onClick={() => copy(x)} aria-label={`העתקת הקישור של ${x.businessName}`} className={iconBtn}><Copy className="size-4" aria-hidden="true" /></button></Tip>
        <Tip text="הורדת QR לשיתוף (PNG)"><a href={qrSrc(x.id, 'png', true)} download aria-label={`הורדת QR לשיתוף של ${x.businessName}`} className={iconBtn}><Download className="size-4" aria-hidden="true" /></a></Tip>
      </> : <Tip text="שיתוף ייפתח לאחר פרסום הכרטיס"><span tabIndex={0} aria-label="שיתוף נעול – הכרטיס אינו מפורסם" className={lockedBtn}><Lock className="size-4" aria-hidden="true" /></span></Tip>}
      <Tip text="פרטי המפרסם"><Link to={`/admin/advertisers/${x.advertiserId}`} aria-label={`פרטי המפרסם ${x.fullName}`} className={iconBtn}><UserRound className="size-4" aria-hidden="true" /></Link></Tip>
    </div>
  );

  // Tile = a live, cropped render of the business's own card (its template, photo/logo, name, services), so every
  // business keeps its identity in the gallery. The render is decorative (inert); actions are explicit, labelled buttons.
  const tile = (x: Row) => (
    <li key={x.id} style={{ viewTransitionName: `card-${x.id}` } as CSSProperties} className="group relative rounded-[22px] bg-white border border-paper-200 shadow-card overflow-hidden flex flex-col transition duration-300 hover:shadow-lift hover:-translate-y-1 hover:border-brand-200">
      <div className="relative h-[290px] overflow-hidden bg-[linear-gradient(180deg,#eeecff_0%,#f7f8fc_70%)]">
        <div className="absolute inset-0 grid-bg opacity-60 [mask-image:linear-gradient(180deg,black,transparent_75%)]" aria-hidden="true" />
        <div className="absolute inset-x-0 top-5 flex justify-center pointer-events-none" aria-hidden="true" inert>
          <div className="w-[330px] shrink-0 origin-top scale-[.74] transition-transform duration-500 ease-[var(--ease-out)] group-hover:scale-[.765] rounded-[28px] overflow-hidden shadow-[0_24px_50px_-20px_rgb(23_32_57/.35)] ring-1 ring-ink-900/5 bg-paper-100">
            <CardPreview compact template={x.template} icon={x.iconSvg} imageUrl={x.imageUrl} hostName={x.hostName} category={x.category}
              data={{ fullName: x.fullName, businessName: x.businessName, title: x.title, services: x.services, whatsapp: x.hasWhatsapp ? 'yes' : null, phone: x.hasPhone ? 'yes' : null }} />
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-white via-white/85 to-transparent" aria-hidden="true" />
        <span className={cx('absolute top-3 end-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold shadow-card ring-1', x.isPublic ? 'bg-white text-success-700 ring-success-600/15' : 'bg-white text-ink-700 ring-ink-900/10')}>
          <span className={cx('size-1.5 rounded-full', x.isPublic ? 'bg-success-600' : x.status === 'INACTIVE' ? 'bg-danger-600' : 'bg-warning-600')} aria-hidden="true" />{x.statusLabel}
        </span>
        <span className="absolute top-3 start-3 rounded-xl bg-white p-1 shadow-card ring-1 ring-ink-900/5" title={x.isPublic ? 'QR לשיתוף הכרטיס' : 'QR לשיתוף נעול עד לפרסום'}>
          <img src={qrSrc(x.id)} alt="" loading="lazy" className={cx('size-12 rounded-md', !x.isPublic && 'opacity-25 blur-[1.5px]')} />
          {!x.isPublic && <Lock className="size-4 absolute inset-0 m-auto text-ink-600" aria-hidden="true" />}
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
          <Link to={`/admin/cards/${x.id}`} aria-label={`עריכה וניהול של ${x.businessName}`} className="press inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-brand-600 text-white text-[13px] font-medium hover:bg-brand-700"><Pencil className="size-3.5" aria-hidden="true" />עריכה</Link>
          <a href={x.isPublic ? x.url : `/c/${x.slug}?preview=1`} target="_blank" rel="noopener" aria-label={`פתיחת הכרטיס של ${x.businessName}`} className="press inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-paper-200 bg-white text-[13px] text-ink-700 hover:border-brand-300 hover:text-brand-700"><ExternalLink className="size-3.5" aria-hidden="true" />{x.isPublic ? 'פתיחה' : 'תצוגת צוות'}</a>
          <div className="ms-auto flex items-center">{secondary(x)}</div>
        </div>
      </div>
    </li>
  );

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-[26px] sm:text-[30px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">גלריית כרטיסי ביקור</h1>
          <p className="text-[13.5px] text-ink-500 mt-1">{r.data ? <><span className="num">{num(all.length)}</span> כרטיסים · <span className="num">{num(published)}</span> מפורסמים · <span className="num">{num(cats.length)}</span> תחומים</> : 'כל כרטיסי הביקור ברשת, לפי תחום'}</p>
        </div>
        <div className="inline-flex rounded-lg bg-white border border-paper-200 p-0.5 shadow-card" role="group" aria-label="תצוגה">
          {(['grid', 'list'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => set('view', v === 'grid' ? '' : v)} className={cx('press h-8 px-3 rounded-md text-[13px] inline-flex items-center gap-1.5 transition-colors', view === v ? 'bg-brand-600 text-white shadow-sm' : 'text-ink-500 hover:text-ink-900')}>{v === 'grid' ? <LayoutGrid className="size-4" aria-hidden="true" /> : <List className="size-4" aria-hidden="true" />}{v === 'grid' ? 'רשת' : 'רשימה'}</button>)}
        </div>
      </header>

      <div className="rounded-2xl bg-white/85 backdrop-blur-md border border-paper-200 shadow-card p-3 sm:p-4 mb-6 sticky top-0 z-10">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="size-4 absolute top-1/2 -translate-y-1/2 start-3 text-ink-400 pointer-events-none" aria-hidden="true" />
            <Input aria-label="חיפוש בגלריה" placeholder="שם עסק, בעל עסק, תחום או קוד" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => set('q', q.trim())} className="ps-9 pe-8" />
            {q && <button type="button" onClick={() => { setQ(''); set('q', ''); }} aria-label="ניקוי החיפוש" className="absolute top-1/2 -translate-y-1/2 end-2 size-6 grid place-items-center rounded-md text-ink-400 hover:text-ink-800 hover:bg-ink-100"><X className="size-3.5" aria-hidden="true" /></button>}
          </div>
          <Select aria-label="תחום" value={f.cat} onChange={(e) => set('cat', e.target.value)} className="w-44"><option value="">כל התחומים</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.count})</option>)}</Select>
          <Select aria-label="סטטוס" value={f.status} onChange={(e) => set('status', e.target.value)} className="w-40"><option value="">כל הסטטוסים</option><option value="public">גלוי לציבור</option><option value="hidden">לא גלוי לציבור</option><option value="DRAFT">טיוטה</option><option value="INACTIVE">מושבת</option></Select>
          <div className="inline-flex rounded-lg bg-paper-100 border border-paper-200 p-0.5" role="group" aria-label="מסלול">
            {[['', 'הכול'], ['BASIC', 'בסיס'], ['PLUS', 'פלוס']].map(([k, l]) => <button key={k} type="button" aria-pressed={f.plan === k} onClick={() => set('plan', k)} className={cx('press h-8 px-3 rounded-md text-[13px] transition-colors', f.plan === k ? 'bg-white text-brand-700 shadow-card font-medium' : 'text-ink-500 hover:text-ink-900')}>{l}</button>)}
          </div>
          <Select aria-label="מיון" value={f.sort} onChange={(e) => set('sort', e.target.value === 'updated' ? '' : e.target.value)} className="w-52">{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select>
          <label className="inline-flex items-center gap-2 text-[13px] text-ink-600 cursor-pointer select-none ms-auto">
            <span className="relative inline-flex"><input type="checkbox" role="switch" className="peer sr-only" checked={f.group} onChange={(e) => set('group', e.target.checked ? '1' : '')} /><span className="w-9 h-5 rounded-full bg-ink-200 peer-checked:bg-brand-600 transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-brand-600/20" /><span className="absolute top-0.5 start-0.5 size-4 rounded-full bg-white shadow transition-transform peer-checked:-translate-x-4" /></span>
            קיבוץ לפי תחום
          </label>
        </div>
        {cats.length > 1 && (
          <div className="flex gap-1.5 mt-3 overflow-x-auto pb-0.5 -mx-1 px-1" role="group" aria-label="סינון מהיר לפי תחום">
            <button type="button" aria-pressed={!f.cat} onClick={() => set('cat', '')} className={cx('press shrink-0 h-8 px-3 rounded-full text-[13px] border transition-colors', !f.cat ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-paper-200 text-ink-600 hover:border-brand-300 hover:text-brand-700')}>הכול <span className="num opacity-75">{all.length}</span></button>
            {cats.map((c) => <button key={c.id} type="button" aria-pressed={f.cat === c.id} onClick={() => set('cat', f.cat === c.id ? '' : c.id)} className={cx('press shrink-0 h-8 ps-2 pe-3 rounded-full text-[13px] border inline-flex items-center gap-1.5 transition-colors', f.cat === c.id ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-paper-200 text-ink-600 hover:border-brand-300 hover:text-brand-700')}><IconSvg svg={c.icon} className="size-4" />{c.name} <span className="num opacity-75">{c.count}</span></button>)}
          </div>
        )}
        {filtered && r.data && <div className="mt-3 flex items-center gap-2 text-[12.5px] text-ink-500"><SlidersHorizontal className="size-3.5" aria-hidden="true" />מוצגים <b className="num text-ink-800">{rows.length}</b> מתוך <span className="num">{all.length}</span><button type="button" onClick={clear} className="text-brand-700 hover:underline ms-1">ניקוי הסינון</button></div>}
      </div>

      <ErrorBoundary resetKey={view}>
        {r.isLoading ? <GallerySkeleton /> : r.error ? <ErrorBox error={r.error} retry={() => r.refetch()} /> : !rows.length ? (
          <div className="rounded-2xl border border-dashed border-paper-300 bg-white/60 py-16 px-6 text-center fade">
            <div className="mx-auto mb-4 size-14 rounded-2xl bg-brand-100 text-brand-600 grid place-items-center"><QrCode className="size-7" aria-hidden="true" /></div>
            <div className="font-semibold text-ink-900 text-[16px]">{all.length ? 'אין כרטיסים שמתאימים לסינון' : 'עדיין אין כרטיסי ביקור ברשת'}</div>
            <p className="text-[14px] text-ink-500 mt-1.5 max-w-sm mx-auto">{all.length ? 'נסו לשנות את החיפוש או את המסננים.' : 'כרטיסים נוצרים בהרשמה במסלול פלוס או מרשומת המפרסם.'}</p>
            {all.length > 0 && <Button variant="secondary" className="mt-5" onClick={clear}>ניקוי הסינון</Button>}
          </div>
        ) : view === 'grid' ? (
          f.group ? (
            // Grouped: one panel per category, flowing like a masonry so small categories sit side by side.
            <div className="columns-1 md:columns-2 xl:columns-3 2xl:columns-4 gap-5">
              {groups.map((g) => (
                <section key={g.key} aria-label={g.name} className="break-inside-avoid mb-5 rounded-[20px] bg-paper-50/80 border border-paper-200 p-2.5 fade">
                  <h2 className="flex items-center gap-2.5 px-1.5 pt-1 pb-2.5 text-[14px] font-semibold text-ink-900">
                    <span className="size-7 rounded-lg bg-white border border-paper-200 shadow-card grid place-items-center text-brand-600"><IconSvg svg={g.icon} className="size-4" /></span>
                    <span className="flex-1 truncate">{g.name}</span><span className="text-[11.5px] font-medium text-ink-500 bg-white border border-paper-200 rounded-full px-2 py-px num">{g.rows.length}</span>
                  </h2>
                  <ul className="grid gap-2.5">{g.rows.map(tile)}</ul>
                </section>
              ))}
            </div>
          ) : (
            <ul className="grid gap-5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 stagger">{rows.map(tile)}</ul>
          )
        ) : (
          <Card pad={false} className="overflow-hidden fade">
            <Table rows={rows} onRow={(x) => nav(`/admin/cards/${x.id}`)} caption="כרטיסי ביקור" cols={[
              { key: 'qr', label: 'QR', className: 'w-14', render: (x) => <img src={qrSrc(x.id)} alt="" loading="lazy" className={cx('size-10 rounded-md border border-paper-200 bg-white p-0.5', !x.isPublic && 'opacity-30')} /> },
              { key: 'name', label: 'עסק ובעל העסק', sort: (x) => x.businessName, render: (x) => <div className="flex items-center gap-3 min-w-0"><span className="size-9 shrink-0 rounded-lg bg-brand-100/60 text-brand-600 grid place-items-center overflow-hidden">{x.imageUrl ? <img src={x.imageUrl} alt="" className="size-full object-cover" /> : <IconSvg svg={x.iconSvg} className="size-5" />}</span><div className="min-w-0"><div className="font-medium truncate text-ink-900">{x.businessName}</div><div className="text-[12px] text-ink-400 truncate">{x.fullName}</div></div></div> },
              { key: 'category', label: 'תחום', sort: (x) => x.category },
              { key: 'plan', label: 'מסלול', sort: (x) => x.plan, render: (x) => x.plan ? <Badge tone={x.plan === 'PLUS' ? 'teal' : 'gray'}>{x.planName ?? x.plan}</Badge> : '—' },
              { key: 'status', label: 'סטטוס', sort: (x) => x.statusLabel, render: (x) => <Badge dot tone={tone(x)}>{x.statusLabel}</Badge> },
              { key: 'updated', label: 'עודכן', className: 'hidden lg:table-cell', sort: (x) => x.updatedAt, render: (x) => <span className="num text-[13px] text-ink-500">{date(x.updatedAt)}</span> },
              { key: 'act', label: 'פעולות', render: (x) => actions(x) },
            ]} />
          </Card>
        )}
      </ErrorBoundary>
      {preview && <PreviewModal row={preview} onClose={() => setPreview(null)} onCopy={() => copy(preview)} />}
    </div>
  );
}

function GallerySkeleton() {
  return (
    <ul className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-busy="true" aria-label="טוען כרטיסים">
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="rounded-2xl bg-white border border-paper-200 overflow-hidden">
          <div className="skeleton h-[290px] rounded-none" />
          <div className="p-4 grid gap-2.5"><div className="skeleton h-4 w-2/3" /><div className="skeleton h-3 w-1/2" /><div className="flex gap-1.5"><div className="skeleton h-5 w-12" /><div className="skeleton h-5 w-16" /></div></div>
        </li>
      ))}
    </ul>
  );
}

function PreviewModal({ row, onClose, onCopy }: { row: Row; onClose: () => void; onCopy: () => void }) {
  const d = useQuery({ queryKey: ['card', row.id], queryFn: () => api.get<any>(`/api/admin/cards/${row.id}`) });
  const plaque = d.data?.plaque as { id: string; code: string; routeStatus: string | null; hostName: string } | null | undefined;
  return (
    <Modal open wide onClose={onClose} title={row.businessName} footer={<>
      <a href={row.isPublic ? row.url : `/c/${row.slug}?preview=1`} target="_blank" rel="noopener" className="press inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-brand-600 text-white text-[14px] font-medium hover:bg-brand-700"><ExternalLink className="size-4" aria-hidden="true" />{row.isPublic ? 'פתיחת הכרטיס' : 'תצוגת צוות'}</a>
      <Link to={`/admin/cards/${row.id}`} className="press inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-paper-200 bg-white text-[14px] hover:border-ink-300"><Pencil className="size-4" aria-hidden="true" />עריכה וניהול</Link>
      {row.isPublic && <Button variant="secondary" onClick={onCopy}><Copy className="size-4" aria-hidden="true" />העתקת קישור</Button>}
      <Link to={`/admin/advertisers/${row.advertiserId}`} className="press inline-flex items-center gap-2 h-10 px-4 rounded-lg text-[14px] text-ink-600 hover:bg-ink-100"><UserRound className="size-4" aria-hidden="true" />פרטי המפרסם</Link>
    </>}>
      <div className="grid md:grid-cols-[minmax(0,1fr)_240px] gap-6 items-start">
        <div className="max-h-[62vh] overflow-y-auto rounded-2xl bg-paper-100 border border-paper-200 p-4">
          {d.isLoading ? <div className="grid gap-3"><div className="skeleton h-28" /><div className="skeleton h-5 w-1/2 mx-auto" /><div className="skeleton h-10" /><div className="skeleton h-24" /></div> : d.error ? <ErrorBox error={d.error} /> : <CardPreview data={d.data.data as CardData} template={d.data.template} icon={d.data.iconSvg} imageUrl={d.data.imageUrl} hostName={d.data.hostName} category={d.data.advertiser.category} compact />}
        </div>
        <div className="grid gap-4">
          <section className="rounded-xl border border-paper-200 p-3" aria-label="QR לשיתוף הכרטיס">
            <div className="flex items-center justify-between mb-2"><span className="text-[13px] font-semibold text-ink-800">QR לשיתוף הכרטיס</span><Badge dot tone={tone(row)}>{row.statusLabel}</Badge></div>
            {row.isPublic ? <>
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
