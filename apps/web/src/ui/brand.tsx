// Brand visuals: the physical plaque series (wood board + brushed-metal plates) and the digital card templates.
import { cx, IconSvg } from './kit';

/** Single brushed-metal plate as it appears on the host's wooden board (icon + profession + QR). */
export function Plate({ icon, name, small, highlight }: { icon?: string | null; name: string; small?: boolean; highlight?: boolean }) {
  return (
    <div className={cx('plaque-metal rounded-lg shadow-[inset_0_1px_0_rgba(255,255,255,.8),0_2px_6px_rgba(0,0,0,.25)] flex flex-col items-center justify-between text-navy-800 relative',
      small ? 'w-[78px] h-[104px] p-1.5' : 'w-36 h-48 p-3', highlight && 'ring-2 ring-teal-400 ring-offset-2 ring-offset-wood-500')}>
      <IconSvg svg={icon} className={small ? 'size-7 mt-1' : 'size-14 mt-2'} />
      <div className={cx('font-semibold text-center leading-tight', small ? 'text-[9px]' : 'text-sm')}>{name}</div>
      <QrGlyph className={small ? 'size-7' : 'size-14'} />
      <span className="absolute top-1 right-1 size-1 rounded-full bg-navy-300/70" /><span className="absolute top-1 left-1 size-1 rounded-full bg-navy-300/70" />
    </div>
  );
}

export function QrGlyph({ className }: { className?: string }) {
  // decorative QR-like pattern for mockups only (real QR codes are generated server-side)
  const cells = [1,1,1,0,1,0,1,1,1, 1,0,1,0,0,1,1,0,1, 1,1,1,0,1,0,1,1,1, 0,0,0,1,0,1,0,0,0, 1,0,1,1,1,0,1,1,0, 0,1,0,0,1,1,0,1,1, 1,1,1,0,0,1,1,0,1, 1,0,1,0,1,0,0,1,0, 1,1,1,0,1,1,1,0,1];
  return (
    <svg viewBox="0 0 9 9" className={className} shapeRendering="crispEdges">
      <rect width="9" height="9" fill="#fff" />
      {cells.map((c, i) => c ? <rect key={i} x={i % 9} y={Math.floor(i / 9)} width="1" height="1" fill="#0f2340" /> : null)}
    </svg>
  );
}

/** The host's wooden board with neighbouring plates; the advertiser's plate is highlighted. */
export function PlaqueBoard({ hostName, icon, name, neighbours = [] }: { hostName?: string | null; icon?: string | null; name: string; neighbours?: { icon: string; name: string }[] }) {
  const others = neighbours.slice(0, 5);
  return (
    <div className="plaque-wood rounded-2xl p-4 sm:p-5 shadow-lift">
      <div className="text-center text-sand-100/90 text-xs tracking-wide mb-3">
        <span className="font-semibold">{hostName ?? 'בית העסק המארח'}</span> ממליץ על
      </div>
      <div className="grid grid-cols-3 gap-2.5 justify-items-center">
        {others.slice(0, 2).map((n, i) => <Plate key={i} small icon={n.icon} name={n.name} />)}
        <Plate small highlight icon={icon} name={name} />
        {others.slice(2, 5).map((n, i) => <Plate key={`b${i}`} small icon={n.icon} name={n.name} />)}
      </div>
      <div className="text-center text-sand-100/70 text-[10px] mt-3 ltr">Trust Match</div>
    </div>
  );
}

export type CardTemplate = 'CLASSIC' | 'BOLD' | 'WARM';
export const TEMPLATES: { key: CardTemplate; name: string; desc: string }[] = [
  { key: 'CLASSIC', name: 'קלאסי', desc: 'כחול כהה ומאופק – למקצועות ייעוץ' },
  { key: 'BOLD', name: 'בולט', desc: 'כחול חזק ונמרץ – לבעלי מקצוע בשטח' },
  { key: 'WARM', name: 'חם', desc: 'גווני עץ חמים – לשירות אישי' },
];
const tpl = {
  CLASSIC: { hero: 'linear-gradient(150deg,#0b1a30 0%,#13294b 55%,#1d4e6b 100%)', accent: '#0f766e', deep: '#0b5d57', tint: '#ecf7f5', display: '' },
  BOLD: { hero: 'linear-gradient(150deg,#0b2a6f 0%,#1d4ed8 60%,#0ea5e9 100%)', accent: '#1d4ed8', deep: '#1e3a8a', tint: '#eef4ff', display: '' },
  WARM: { hero: 'linear-gradient(150deg,#3b2414 0%,#6b4423 55%,#a0703f 100%)', accent: '#8b5a2b', deep: '#6b4423', tint: '#faf3ea', display: 'font-serif' },
};

export interface CardData {
  fullName: string; businessName?: string | null; title?: string | null; description?: string | null; services?: string[];
  whatsapp?: string | null; phone?: string | null; email?: string | null; website?: string | null; facebook?: string | null; instagram?: string | null; linkedin?: string | null;
  address?: string | null; serviceAreas?: string[]; imageKind?: 'ICON' | 'LOGO' | 'PHOTO'; imageFileId?: string | null; aiSuggested?: string[];
}

/** Client-side preview of the public card page (/c/:slug) — same structure and rules: only filled-in fields are shown. */
export function CardPreview({ data, template, icon, imageUrl, hostName, compact, category }: { data: CardData; template: CardTemplate; icon?: string | null; imageUrl?: string | null; hostName?: string | null; compact?: boolean; category?: string | null }) {
  const t = tpl[template] ?? tpl.CLASSIC;
  const heading = data.businessName || data.fullName || 'שם העסק';
  const role = data.title || category;
  const isUrl = (u?: string | null) => !!u && /^https?:\/\/\S+$/i.test(u);
  const socials = (['instagram', 'facebook', 'linkedin'] as const).filter((k) => isUrl(data[k]));
  const contacts = [
    data.phone && ['טלפון', data.phone.replace('+972', '0')],
    data.email && ['דוא״ל', data.email],
    isUrl(data.website) && ['אתר', data.website!.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')],
    data.address && ['כתובת', data.address],
  ].filter(Boolean) as [string, string][];
  return (
    <div className={cx('bg-[#fbfbfa] rounded-[30px] shadow-lift overflow-hidden ring-1 ring-navy-900/5 mx-auto text-navy-900', compact ? 'max-w-[320px]' : 'max-w-sm')} aria-label="תצוגה מקדימה של כרטיס הביקור">
      <div className="px-5 pt-4 pb-16 text-white relative" style={{ background: t.hero }}>
        <div className="flex items-center justify-between text-[11px] opacity-90"><span className="flex items-center gap-1.5"><span className="size-2 rotate-45 rounded-[2px] bg-teal-300" />כרטיס ביקור דיגיטלי</span>{hostName && <span className="truncate max-w-[55%]">הומלץ ב{hostName}</span>}</div>
      </div>
      <div className="-mt-12 mx-4 bg-white rounded-3xl px-5 pb-5 text-center shadow-card ring-1 ring-navy-900/5">
        <div className="-mt-10 inline-grid place-items-center size-20 rounded-[22px] bg-white overflow-hidden shadow-card ring-4 ring-white" style={{ color: t.accent }}>
          {imageUrl ? <img src={imageUrl} alt="" className="size-full object-cover" /> : <IconSvg svg={icon} className="size-11" />}
        </div>
        <div className={cx('font-extrabold text-xl mt-3 leading-tight', t.display)}>{heading}</div>
        {data.businessName && data.fullName && <div className="text-sm text-navy-500 mt-0.5">{data.fullName}</div>}
        {role && <div className="inline-block mt-2.5 px-3 py-1 rounded-full text-xs font-bold" style={{ background: t.tint, color: t.deep }}>{role}</div>}
        {(data.whatsapp || data.phone) && (
          <div className={cx('grid gap-2 mt-4', data.whatsapp && data.phone ? 'grid-cols-2' : 'grid-cols-1')}>
            {data.whatsapp && <div className="h-11 rounded-2xl grid place-items-center text-sm font-bold text-white bg-gradient-to-b from-[#16a34a] to-[#15803d]">WhatsApp</div>}
            {data.phone && <div className="h-11 rounded-2xl grid place-items-center text-sm font-bold text-white" style={{ background: `linear-gradient(160deg,${t.accent},${t.deep})` }}>חיוג</div>}
          </div>
        )}
        {socials.length > 0 && <div className="flex justify-center gap-2 mt-3">{socials.map((k) => <span key={k} className="size-9 rounded-xl grid place-items-center text-[10px] font-semibold" style={{ background: t.tint, color: t.deep }}>{({ instagram: 'IG', facebook: 'FB', linkedin: 'in' } as const)[k]}</span>)}</div>}
      </div>
      {data.description && <div className="mx-4 mt-3 bg-white rounded-2xl p-4 ring-1 ring-navy-900/5"><div className="text-[11px] font-bold text-navy-400 tracking-wide mb-1">אודות</div><p className="text-sm leading-6 text-navy-700 whitespace-pre-line">{data.description}</p></div>}
      {(!!data.services?.length || !!data.serviceAreas?.length) && (
        <div className="mx-4 mt-3 bg-white rounded-2xl p-4 ring-1 ring-navy-900/5">
          <div className="text-[11px] font-bold text-navy-400 tracking-wide mb-2">שירותים ותחומי התמחות</div>
          <div className="flex flex-wrap gap-1.5">{(data.services ?? []).slice(0, compact ? 6 : 12).map((s) => <span key={s} className="text-xs px-2.5 py-1 rounded-lg" style={{ background: t.tint }}>✓ {s}</span>)}</div>
          {!!data.serviceAreas?.length && <div className="text-xs text-navy-500 mt-2">אזורי שירות: {data.serviceAreas.join(' · ')}</div>}
        </div>
      )}
      {contacts.length > 0 && !compact && (
        <div className="mx-4 mt-3 bg-white rounded-2xl px-4 py-2 ring-1 ring-navy-900/5">
          {contacts.map(([k, v]) => <div key={k} className="flex justify-between gap-3 py-2 border-b border-sand-100 last:border-0 text-sm"><span className="text-navy-400">{k}</span><span className="font-medium truncate ltr">{v}</span></div>)}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 mx-4 mt-3"><div className="h-10 rounded-2xl border border-sand-200 bg-white grid place-items-center text-xs font-semibold">שמירת איש קשר</div><div className="h-10 rounded-2xl border border-sand-200 bg-white grid place-items-center text-xs font-semibold">שיתוף הכרטיס</div></div>
      <div className="text-center text-[11px] text-navy-400 py-4">◆ חלק מרשת ההמלצות · Trust Match</div>
    </div>
  );
}
