// Brand visuals: the physical plaque series (wood board + brushed-metal plates) and the digital card templates.
import type { ReactNode } from 'react';
import { cx, IconSvg } from './kit';

/** Single brushed-metal plate as it appears on the host's wooden board (icon + profession + QR). */
export function Plate({ icon, name, small, highlight }: { icon?: string | null; name: string; small?: boolean; highlight?: boolean }) {
  return (
    <div className={cx('plaque-metal rounded-lg shadow-[inset_0_1px_0_rgba(255,255,255,.8),0_2px_6px_rgba(0,0,0,.25)] flex flex-col items-center justify-between text-ink-800 relative',
      small ? 'w-[78px] h-[104px] p-1.5' : 'w-36 h-48 p-3', highlight && 'ring-2 ring-brand-400 ring-offset-2 ring-offset-wood-500')}>
      <IconSvg svg={icon} className={small ? 'size-7 mt-1' : 'size-14 mt-2'} />
      <div className={cx('font-semibold text-center leading-tight', small ? 'text-[9px]' : 'text-sm')}>{name}</div>
      <QrGlyph className={small ? 'size-7' : 'size-14'} />
      <span className="absolute top-1 right-1 size-1 rounded-full bg-ink-300/70" /><span className="absolute top-1 left-1 size-1 rounded-full bg-ink-300/70" />
    </div>
  );
}

export function QrGlyph({ className }: { className?: string }) {
  // decorative QR-like pattern for mockups only (real QR codes are generated server-side)
  const cells = [1,1,1,0,1,0,1,1,1, 1,0,1,0,0,1,1,0,1, 1,1,1,0,1,0,1,1,1, 0,0,0,1,0,1,0,0,0, 1,0,1,1,1,0,1,1,0, 0,1,0,0,1,1,0,1,1, 1,1,1,0,0,1,1,0,1, 1,0,1,0,1,0,0,1,0, 1,1,1,0,1,1,1,0,1];
  return (
    <svg viewBox="0 0 9 9" className={className} shapeRendering="crispEdges">
      <rect width="9" height="9" fill="#fff" />
      {cells.map((c, i) => c ? <rect key={i} x={i % 9} y={Math.floor(i / 9)} width="1" height="1" fill="#172039" /> : null)}
    </svg>
  );
}

/** The host's wooden board with neighbouring plates; the advertiser's plate is highlighted. */
export function PlaqueBoard({ hostName, icon, name, neighbours = [] }: { hostName?: string | null; icon?: string | null; name: string; neighbours?: { icon: string; name: string }[] }) {
  const others = neighbours.slice(0, 5);
  return (
    <div className="plaque-wood rounded-2xl p-4 sm:p-5 shadow-lift">
      <div className="text-center text-paper-100/90 text-xs tracking-wide mb-3">
        <span className="font-semibold">{hostName ?? 'בית העסק המארח'}</span> ממליץ על
      </div>
      <div className="grid grid-cols-3 gap-2.5 justify-items-center">
        {others.slice(0, 2).map((n, i) => <Plate key={i} small icon={n.icon} name={n.name} />)}
        <Plate small highlight icon={icon} name={name} />
        {others.slice(2, 5).map((n, i) => <Plate key={`b${i}`} small icon={n.icon} name={n.name} />)}
      </div>
      <div className="text-center text-paper-100/70 text-[10px] mt-3 ltr">Trust Match</div>
    </div>
  );
}

export type CardTemplate = 'CLASSIC' | 'BOLD' | 'WARM';
export const TEMPLATES: { key: CardTemplate; name: string; desc: string }[] = [
  { key: 'CLASSIC', name: 'קלאסי', desc: 'כרטיס מרכזי על פס כהה ונגיעות סגול – לייעוץ ולמשרדים' },
  { key: 'BOLD', name: 'בולט', desc: 'פס צבע מלא וסרגל חיוג קבוע – לבעלי מקצוע בשטח' },
  { key: 'WARM', name: 'חם', desc: 'נייר שמנת, עץ וכותרת מעוטרת – לשירות אישי' },
];
// Same values as the server-rendered card (apps/api/src/views/pages.ts); the preview mirrors each layout.
const tpl = {
  CLASSIC: { hero: '#172039', accent: '#5749e7', deep: '#483acb', tint: '#eeecff', page: '#f7f8fc' },
  BOLD: { hero: '#1e3a8a', accent: '#1d4ed8', deep: '#1e3a8a', tint: '#eef4ff', page: '#f4f6fb' },
  WARM: { hero: '#6b4423', accent: '#8b5a2b', deep: '#5c3a1c', tint: '#f6ecdd', page: '#faf5ec' },
};
const WOOD = 'repeating-linear-gradient(95deg,rgba(255,255,255,.05) 0 2px,transparent 2px 9px),linear-gradient(160deg,#9c6b3d,#6f4626)';

/** Small schematic of each template's layout, for the template picker. */
export function TemplateThumb({ k }: { k: CardTemplate }) {
  const t = tpl[k];
  if (k === 'BOLD') return (
    <div aria-hidden="true" className="h-16 rounded-lg overflow-hidden" style={{ background: t.page }}>
      <div className="h-8 flex items-center gap-1.5 px-2" style={{ background: t.hero }}><span className="size-5 rounded bg-white" /><span className="h-1.5 w-10 rounded bg-white/80" /></div>
      <div className="grid grid-cols-2 gap-1 p-1.5"><span className="h-2 rounded-sm" style={{ background: t.tint }} /><span className="h-2 rounded-sm" style={{ background: t.tint }} /></div>
      <div className="h-2.5 mx-1.5 rounded-sm" style={{ background: t.accent }} />
    </div>
  );
  if (k === 'WARM') return (
    <div aria-hidden="true" className="h-16 rounded-lg overflow-hidden" style={{ background: t.page }}>
      <div className="h-6" style={{ background: WOOD }} />
      <div className="-mt-3 mx-auto size-6 rounded-full bg-white ring-2 ring-gold-400" />
      <div className="mx-auto mt-1 h-1.5 w-12 rounded bg-[#5c3a1c]/70" /><div className="mx-auto mt-1.5 w-14 border-t border-gold-400/70" />
    </div>
  );
  return (
    <div aria-hidden="true" className="h-16 rounded-lg overflow-hidden" style={{ background: t.page }}>
      <div className="h-6" style={{ background: t.hero }} />
      <div className="-mt-3 mx-2 h-9 rounded-md bg-white shadow-sm grid justify-items-center pt-1 gap-1"><span className="size-3 rounded bg-brand-600/30" /><span className="h-1.5 w-10 rounded bg-ink-800/70" /></div>
    </div>
  );
}

export interface CardData {
  fullName: string; businessName?: string | null; title?: string | null; description?: string | null; services?: string[];
  whatsapp?: string | null; phone?: string | null; email?: string | null; website?: string | null; facebook?: string | null; instagram?: string | null; linkedin?: string | null;
  address?: string | null; serviceAreas?: string[]; imageKind?: 'ICON' | 'LOGO' | 'PHOTO'; imageFileId?: string | null; aiSuggested?: string[];
}

/** Client-side preview of the public card page (/c/:slug) — same structure and rules per template: only filled-in fields are shown. */
export function CardPreview({ data, template, icon, imageUrl, hostName, compact, category }: { data: CardData; template: CardTemplate; icon?: string | null; imageUrl?: string | null; hostName?: string | null; compact?: boolean; category?: string | null }) {
  const k: CardTemplate = tpl[template] ? template : 'CLASSIC';
  const t = tpl[k];
  const bold = k === 'BOLD', warm = k === 'WARM';
  const heading = data.businessName || data.fullName || 'שם העסק';
  const role = data.title || category;
  const isUrl = (u?: string | null) => !!u && /^https?:\/\/\S+$/i.test(u);
  const socials = (['instagram', 'facebook', 'linkedin'] as const).filter((x) => isUrl(data[x]));
  const contacts = [
    data.phone && ['טלפון', data.phone.replace('+972', '0')],
    data.email && ['דוא״ל', data.email],
    isUrl(data.website) && ['אתר', data.website!.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')],
    data.address && ['כתובת', data.address],
  ].filter(Boolean) as [string, string][];
  const avatar = (
    <div className={cx('inline-grid place-items-center bg-white overflow-hidden shrink-0', bold ? 'size-16 rounded-2xl ring-[3px] ring-white/90' : warm ? 'size-20 rounded-full -mt-10 ring-4 ring-[#faf5ec] outline-2 outline-gold-400 outline-offset-4' : 'size-20 rounded-[22px] -mt-10 shadow-card ring-4 ring-white')} style={{ color: t.accent }}>
      {imageUrl ? <img src={imageUrl} alt="" className="size-full object-cover" /> : <IconSvg svg={icon} className={bold ? 'size-9' : 'size-11'} />}
    </div>
  );
  const ctas = (data.whatsapp || data.phone) && (
    <div className={cx('grid gap-2', data.whatsapp && data.phone ? 'grid-cols-2' : 'grid-cols-1', bold ? 'sticky bottom-0 z-[1] bg-white/95 backdrop-blur px-3 py-2.5 shadow-[0_-8px_20px_-12px_rgba(15,35,64,.35)]' : 'mt-4')}>
      {data.whatsapp && <div className={cx('h-11 grid place-items-center text-sm font-bold text-white', bold ? 'rounded-xl bg-[#15803d]' : warm ? 'rounded-full bg-[#2f6b3a]' : 'rounded-2xl bg-[#15803d]')}>WhatsApp</div>}
      {data.phone && <div className={cx('h-11 grid place-items-center text-sm font-bold text-white', bold ? 'rounded-xl' : warm ? 'rounded-full' : 'rounded-2xl')} style={{ background: warm ? t.deep : t.accent }}>חיוג</div>}
    </div>
  );
  const blk = (title: string, body: ReactNode) => warm
    ? <div className="mx-6 mt-2 pt-5 pb-1 text-center border-t border-[#e4d5bb] relative"><span aria-hidden="true" className="absolute -top-2 left-1/2 -translate-x-1/2 px-2 text-[10px] text-[#c2a26a]" style={{ background: t.page }}>◆</span><div className="font-display font-bold text-base mb-2" style={{ color: t.deep }}>{title}</div>{body}</div>
    : <div className={cx('bg-white p-4 ring-1 ring-ink-900/5', bold ? 'mx-3 mt-2.5 rounded-xl' : 'mx-4 mt-3 rounded-2xl')}><div className="text-[11px] font-bold tracking-wide mb-2" style={{ color: bold ? t.deep : '#64748b' }}>{title}</div>{body}</div>;
  return (
    <div className={cx('rounded-[30px] shadow-lift overflow-hidden ring-1 ring-ink-900/5 mx-auto text-ink-900 relative', compact ? 'max-w-[320px]' : 'max-w-sm', warm && 'text-[#2b1a0e]')} style={{ background: t.page }} aria-label="תצוגה מקדימה של כרטיס הביקור">
      <div className={cx('px-5 pt-4 text-white relative', bold ? 'pb-2' : warm ? 'pb-14' : 'pb-16')} style={{ background: warm ? WOOD : t.hero }}>
        <div className="flex items-center justify-between text-[11px] opacity-90"><span className="flex items-center gap-1.5"><span className={cx('size-2 rotate-45 rounded-[2px]', warm ? 'bg-gold-400' : 'bg-brand-300')} />כרטיס ביקור דיגיטלי</span>{hostName && <span className="truncate max-w-[55%]">הומלץ ב{hostName}</span>}</div>
      </div>
      {bold ? (
        <div className="px-5 pb-5 pt-2 text-white flex items-center gap-3.5" style={{ background: t.hero }}>
          {avatar}
          <div className="min-w-0">
            <div className="font-black text-xl leading-tight">{heading}</div>
            {data.businessName && data.fullName && <div className="text-sm text-white/80 mt-0.5">{data.fullName}</div>}
            {role && <div className="inline-block mt-2 px-2.5 py-0.5 rounded-md text-xs font-bold bg-white/15">{role}</div>}
          </div>
        </div>
      ) : (
        <div className={cx('relative -mt-12 px-5 pb-5 text-center', warm ? 'mx-4' : 'mx-4 bg-white rounded-3xl shadow-card ring-1 ring-ink-900/5 border-t-[3px]')} style={warm ? undefined : { borderTopColor: t.accent }}>
          {avatar}
          <div className={cx('mt-3 leading-tight', warm ? 'font-display font-bold text-2xl mt-4' : 'font-extrabold text-xl')}>{heading}</div>
          {data.businessName && data.fullName && <div className={cx('text-sm mt-0.5', warm ? 'italic text-[#6b5440]' : 'text-ink-500')}>{data.fullName}</div>}
          {role && <div className={cx('inline-block mt-2.5 px-3 py-1 rounded-full text-xs font-bold', warm && 'border border-gold-400 font-semibold')} style={warm ? { color: t.deep } : { background: t.tint, color: t.deep }}>{role}</div>}
          {ctas}
          {socials.length > 0 && <div className="flex justify-center gap-2 mt-3">{socials.map((x) => <span key={x} className={cx('size-9 grid place-items-center text-[10px] font-semibold', warm ? 'rounded-full border border-[#d9c4a0]' : 'rounded-xl')} style={warm ? { color: t.deep } : { background: t.tint, color: t.deep }}>{({ instagram: 'IG', facebook: 'FB', linkedin: 'in' } as const)[x]}</span>)}</div>}
        </div>
      )}
      {data.description && blk('אודות', <p className={cx('leading-6 whitespace-pre-line', warm ? 'text-[15px] leading-7' : 'text-sm text-ink-700')}>{data.description}</p>)}
      {(!!data.services?.length || !!data.serviceAreas?.length) && blk('שירותים ותחומי התמחות', <>
        <div className={cx(bold ? 'grid grid-cols-2 gap-1.5' : 'flex flex-wrap gap-1.5', warm && 'justify-center gap-x-0')}>{(data.services ?? []).slice(0, compact ? 6 : 12).map((x, i) => warm
          ? <span key={x} className="text-sm px-1.5">{i > 0 && <span className="text-[#c2a26a] me-2">·</span>}{x}</span>
          : <span key={x} className={cx('text-xs', bold ? 'px-2.5 py-2 rounded-lg font-semibold' : 'px-2.5 py-1 rounded-lg')} style={{ background: t.tint }}>✓ {x}</span>)}</div>
        {!!data.serviceAreas?.length && <div className="text-xs text-ink-500 mt-2">אזורי שירות: {data.serviceAreas.join(' · ')}</div>}
      </>)}
      {contacts.length > 0 && !compact && blk('פרטי התקשרות', <div className={cx(bold && 'grid gap-1.5')}>
        {contacts.map(([a, v]) => <div key={a} className={cx('flex justify-between gap-3 text-sm text-right', bold ? 'rounded-lg px-3 py-2' : 'py-2 border-b last:border-0', warm ? 'border-[#efe3cf]' : 'border-paper-100')} style={bold ? { background: t.tint } : undefined}><span className="text-ink-400">{a}</span><span className="font-medium truncate ltr">{v}</span></div>)}
      </div>)}
      <div className={cx('grid grid-cols-2 gap-2 mt-3', bold ? 'mx-3' : warm ? 'mx-6' : 'mx-4')}>{['שמירת איש קשר', 'שיתוף הכרטיס'].map((x) => <div key={x} className={cx('h-10 border grid place-items-center text-xs font-semibold', bold ? 'rounded-xl bg-white border-paper-200' : warm ? 'rounded-full border-[#e4d5bb]' : 'rounded-2xl bg-white border-paper-200')}>{x}</div>)}</div>
      <div className="text-center text-[11px] text-ink-500 py-4">◆ חלק מרשת ההמלצות · Trust Match</div>
      {bold && ctas}
    </div>
  );
}
