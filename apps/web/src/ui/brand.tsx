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
  CLASSIC: { head: 'bg-gradient-to-br from-navy-800 to-navy-600', accent: 'bg-navy-800', chip: 'bg-navy-50 text-navy-700' },
  BOLD: { head: 'bg-gradient-to-br from-[#1e40af] to-[#0ea5e9]', accent: 'bg-[#1e40af]', chip: 'bg-sky-50 text-sky-800' },
  WARM: { head: 'bg-gradient-to-br from-wood-600 to-wood-400', accent: 'bg-wood-600', chip: 'bg-amber-50 text-amber-900' },
};

export interface CardData {
  fullName: string; businessName?: string | null; title?: string | null; description?: string | null; services?: string[];
  whatsapp?: string | null; phone?: string | null; email?: string | null; website?: string | null; facebook?: string | null; instagram?: string | null; linkedin?: string | null;
  address?: string | null; serviceAreas?: string[]; imageKind?: 'ICON' | 'LOGO' | 'PHOTO'; imageFileId?: string | null; aiSuggested?: string[];
}

/** Client-side preview of the public card page (/c/:slug), same structure as the server-rendered page. */
export function CardPreview({ data, template, icon, imageUrl, hostName, compact }: { data: CardData; template: CardTemplate; icon?: string | null; imageUrl?: string | null; hostName?: string | null; compact?: boolean }) {
  const t = tpl[template] ?? tpl.CLASSIC;
  const actions = [
    data.whatsapp && { label: 'וואטסאפ', primary: true },
    data.phone && { label: 'חיוג' },
    data.email && { label: 'דוא״ל' },
    data.website && { label: 'אתר' },
  ].filter(Boolean) as { label: string; primary?: boolean }[];
  return (
    <div className={cx('bg-white rounded-[28px] shadow-lift overflow-hidden border border-sand-200 mx-auto', compact ? 'max-w-[300px]' : 'max-w-sm')}>
      <div className={cx('px-6 pt-8 pb-14 text-white text-center relative', t.head)}>
        {hostName && <div className="text-[11px] opacity-80 mb-3">הומלץ על ידי {hostName}</div>}
        <div className="font-semibold text-xl">{data.fullName || 'השם שלך'}</div>
        {data.businessName && <div className="opacity-85 text-sm mt-0.5">{data.businessName}</div>}
      </div>
      <div className="-mt-10 flex justify-center">
        <div className="size-20 rounded-full bg-white shadow-card grid place-items-center overflow-hidden ring-4 ring-white text-navy-700">
          {imageUrl ? <img src={imageUrl} alt="" className="size-full object-cover" /> : <IconSvg svg={icon} className="size-11" />}
        </div>
      </div>
      <div className="px-6 pb-6 pt-3 text-center">
        {data.title && <div className="font-medium text-navy-700">{data.title}</div>}
        {data.description && <p className="text-sm text-navy-500 mt-2 leading-6">{data.description}</p>}
        {!!data.services?.length && (
          <div className="flex flex-wrap gap-1.5 justify-center mt-4">
            {data.services.slice(0, 8).map((s) => <span key={s} className={cx('text-xs px-2.5 py-1 rounded-full', t.chip)}>{s}</span>)}
          </div>
        )}
        {!!data.serviceAreas?.length && <div className="text-xs text-navy-400 mt-3">אזורי שירות: {data.serviceAreas.join(' · ')}</div>}
        <div className="grid gap-2 mt-5">
          {actions.map((a) => (
            <div key={a.label} className={cx('h-11 rounded-xl grid place-items-center text-sm font-medium', a.primary ? 'bg-[#25d366] text-white' : 'bg-sand-100 text-navy-700')}>{a.label}</div>
          ))}
          <div className="h-10 rounded-xl grid place-items-center text-sm text-navy-500 border border-sand-200">שמירת איש קשר · שיתוף</div>
        </div>
      </div>
    </div>
  );
}
