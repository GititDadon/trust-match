// Where a digital card lives and how to reach it: permanent link, status, view / copy / WhatsApp share, and the
// success screen shown right after a card is created (registration, advertiser area and control center).
import type { ReactNode } from 'react';
import { Badge, Button, Card, cx, useToast } from './kit';

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers without the async clipboard API (or without permission).
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export const waShareHref = (url: string, name?: string | null) =>
  `https://wa.me/?text=${encodeURIComponent(`${name ? `${name} – ` : ''}כרטיס הביקור הדיגיטלי שלי:\n${url}`)}`;

const I = (d: string) => <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const ICONS = {
  open: 'M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  wa: 'M4 20l1.3-3.9A8 8 0 1 1 12 20a8 8 0 0 1-4.1-1.1z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
};

/** Permanent card link with status and the three sharing actions. */
/**
 * lockShare (control center): no copy / WhatsApp share while the card is not public, the same rule as the gallery and
 * the share-QR endpoint (QA 06). The advertiser's own screens keep sharing the permanent link before publication,
 * because sharing before installation is an open business decision (spec, registration step 10).
 */
export function CardLinkPanel({ url, viewHref, isPublic, statusLabel, reason, name, className, extra, lockShare = false }: {
  url: string; viewHref: string; isPublic: boolean; statusLabel: string; reason?: string; name?: string | null; className?: string; extra?: ReactNode; lockShare?: boolean;
}) {
  const locked = lockShare && !isPublic;
  const toast = useToast();
  const display = url.replace(/^https?:\/\//, '');
  return (
    <Card className={cx('grid gap-3', className)}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-sm font-semibold">הקישור הקבוע לכרטיס</div>
        <Badge tone={isPublic ? 'green' : 'amber'}>{statusLabel}</Badge>
      </div>
      <div className="rounded-xl border border-paper-200 bg-paper-50 overflow-hidden">
        <a href={viewHref} target="_blank" rel="noopener" className="block min-w-0 px-3 py-2.5 text-sm ltr text-left truncate text-brand-800 underline-offset-2 hover:underline" data-testid="card-url">{display}</a>
      </div>
      {reason && <p className="text-xs text-ink-500 leading-5">{reason}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <a href={viewHref} target="_blank" rel="noopener" className="press h-11 rounded-xl bg-brand-600 text-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-brand-700 shadow-glow">{I(ICONS.open)}צפייה בכרטיס המלא</a>
        {locked ? (
          <div className="sm:col-span-2 h-11 rounded-xl border border-dashed border-paper-300 bg-paper-50 text-sm text-ink-600 inline-flex items-center justify-center gap-2 px-3 text-center">שיתוף והעתקה ייפתחו לאחר פרסום הכרטיס</div>
        ) : <>
          <button type="button" onClick={async () => (await copyText(url)) ? toast.ok('הקישור הועתק') : toast.err('לא ניתן להעתיק. סמנו את הקישור והעתיקו ידנית')} className="h-11 rounded-xl border border-paper-300 bg-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-paper-50">{I(ICONS.copy)}העתקת קישור</button>
          <a href={waShareHref(url, name)} target="_blank" rel="noopener" className="h-11 rounded-xl bg-[#15803d] text-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#166534]">{I(ICONS.wa)}שיתוף בוואטסאפ</a>
        </>}
      </div>
      {!isPublic && !locked && !statusLabel.includes('מושבת') && <p className="text-xs text-ink-400">אפשר כבר לשמור ולשתף את הקישור. עד הפרסום, מי שיפתח אותו יראה הודעה שהכרטיס עדיין אינו זמין.</p>}
      {extra}
    </Card>
  );
}

/** Shown right after a card was saved for the first time. Only rendered after the server confirmed the save. */
export function CardSuccess({ preview, url, viewHref, isPublic, statusLabel, reason, name, onEdit, primary, secondary, lockShare }: {
  preview: ReactNode; url: string; viewHref: string; isPublic: boolean; statusLabel: string; reason?: string; name?: string | null; lockShare?: boolean;
  onEdit: () => void; primary: { label: string; onClick?: () => void; href?: string }; secondary?: ReactNode;
}) {
  return (
    <div className="grid gap-5" data-testid="card-success">
      <div className="text-center">
        <div className="mx-auto size-16 rounded-full bg-emerald-50 grid place-items-center"><svg viewBox="0 0 24 24" className="size-8 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
        <h1 className="text-2xl sm:text-[28px] font-semibold mt-4">כרטיס הביקור שלך נוצר בהצלחה!</h1>
        <p className="text-ink-500 mt-1.5 text-sm leading-6">הכרטיס נשמר במערכת וקיבל כתובת קבועה. אפשר לחזור אליו ולערוך אותו בכל עת.</p>
      </div>
      <div>{preview}</div>
      <CardLinkPanel lockShare={lockShare} url={url} viewHref={viewHref} isPublic={isPublic} statusLabel={statusLabel} reason={reason} name={name} />
      <div className="grid sm:grid-cols-2 gap-2">
        <Button size="lg" variant="secondary" onClick={onEdit}>{I(ICONS.edit)}<span className="ms-1.5">עריכת הכרטיס</span></Button>
        {primary.href ? <a href={primary.href} className="h-12 rounded-xl bg-brand-700 text-white font-medium inline-flex items-center justify-center hover:bg-brand-800">{primary.label}</a> : <Button size="lg" variant="teal" onClick={primary.onClick}>{primary.label}</Button>}
      </div>
      {secondary}
    </div>
  );
}
