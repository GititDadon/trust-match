// Advertiser personal area (/me) and host portal (/host). The host sees only the restricted DTO.
import { useState, type ReactNode } from 'react';
import { NavLink, Navigate, Outlet } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useIsSandbox } from '../../lib/env';
import { date, ils, num, PAYMENT, PAYMENT_KIND, PHYSICAL } from '../../lib/format';
import { Badge, Button, Card, Checkbox, ErrorBox, Field, IconSvg, Input, Loading, Logo, Modal, Notice, SandboxRibbon, Section, Select, Stat, StatusBadge, Table, Tabs, Textarea, cx, errorText, useToast } from '../../ui/kit';
import { CropModal, type Crop } from '../../ui/Cropper';
import { CardPreview, TEMPLATES, type CardData, type CardTemplate } from '../../ui/brand';

type NavItem = { to: string; label: string; icon: ReactNode };
function PortalShell({ nav, mobileNav, children, subtitle, tone = 'navy' }: { nav: NavItem[]; mobileNav?: NavItem[]; children: ReactNode; subtitle?: string; tone?: 'navy' | 'wood' }) {
  const { me, logout } = useAuth();
  const sandbox = useIsSandbox();
  return (
    <div className="min-h-dvh bg-sand-100 pb-20 md:pb-0">
      {sandbox && <SandboxRibbon />}
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:right-2 bg-white text-navy-800 px-3 py-2 rounded-lg z-50">דילוג לתוכן</a>
      <header className={cx('text-white', tone === 'wood' ? 'bg-wood-600' : 'bg-navy-800')}>
        <div className="max-w-5xl mx-auto px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0"><Logo light />{subtitle && <span className="text-xs text-white/90 border-s border-white/30 ps-3 truncate">{subtitle}</span>}</div>
          <nav className="hidden md:flex gap-1" aria-label="ניווט ראשי">
            {nav.map((n) => <NavLink key={n.to} to={n.to} end className={({ isActive }) => cx('px-3 py-2 rounded-lg text-sm', isActive ? 'bg-white/15 text-white' : 'text-white/70 hover:text-white')}>{n.label}</NavLink>)}
          </nav>
          <div className="flex items-center gap-3 text-sm"><span className="text-white/90 hidden sm:inline">{me?.name}</span><button onClick={logout} className="text-white/90 hover:text-white underline-offset-4 hover:underline">יציאה</button></div>
        </div>
      </header>
      <main id="main" className="max-w-5xl mx-auto px-4 sm:px-5 py-6 rise">{children}</main>
      {(mobileNav ?? nav).length > 1 && <nav aria-label="ניווט" className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-sand-200 grid z-40 pb-[env(safe-area-inset-bottom)]" style={{ gridTemplateColumns: `repeat(${(mobileNav ?? nav).length}, 1fr)` }}>
        {(mobileNav ?? nav).map((n) => (
          <NavLink key={n.to} to={n.to} end className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-teal-700' : 'text-navy-400')}>
            <span className="size-5">{n.icon}</span>{n.label}
          </NavLink>
        ))}
      </nav>}
    </div>
  );
}
const I = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-5"><path d={d} /></svg>;

export function AdvertiserLayout() {
  const { me, loading } = useAuth();
  if (loading) return <Loading />;
  if (!me || me.kind !== 'ADVERTISER') return <Navigate to="/login" replace />;
  const home = { to: '/me', label: 'ראשי', icon: I('M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z') };
  const card = { to: '/me/card', label: 'הכרטיס שלי', icon: I('M3 5h18v14H3zM7 9h6M7 13h10') };
  const tracking = { to: '/me/tracking', label: 'מעקב גלופה', icon: I('M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z') };
  const stats = { to: '/me/stats', label: 'נתונים', icon: I('M4 20V10M10 20V4M16 20v-7M22 20H2') };
  const sub = { to: '/me/subscription', label: 'מנוי', icon: I('M3 7h18v12H3zM3 11h18') };
  const more = { to: '/me/more', label: 'עוד', icon: I('M5 12h.01M12 12h.01M19 12h.01') };
  return <PortalShell nav={[home, card, tracking, stats, sub]} mobileNav={[home, card, stats, sub, more]}><Outlet /></PortalShell>;
}

// ───── Advertiser home ─────
export function MeHome() {
  const q = useQuery({ queryKey: ['me-home'], queryFn: () => api.get<any>('/api/me/home') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const h = q.data;
  const s = h.subscription;
  return (
    <div className="grid gap-5">
      <Card className="bg-navy-800 text-white border-0 relative overflow-hidden">
        <div className="absolute -left-10 -bottom-16 size-48 rounded-full bg-teal-500/20 blur-2xl" />
        <div className="flex items-center gap-4 relative">
          <div className="size-16 rounded-2xl bg-white/10 grid place-items-center overflow-hidden">{h.advertiser.imageUrl ? <img src={h.advertiser.imageUrl} className="size-full object-cover" alt="" /> : <IconSvg svg={h.advertiser.icon} className="size-9 text-white" />}</div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold truncate">שלום {h.advertiser.fullName} <span aria-hidden>👋</span></h1>
            <div className="text-white/70 text-sm">{h.advertiser.category} · <span className="num">{h.advertiser.advCode}</span></div>
          </div>
        </div>
        {s && <div className="flex flex-wrap gap-2 mt-4 relative"><Badge tone="teal" className="!bg-white/10 !text-white !ring-white/20">מסלול {s.plan.name}</Badge><Badge className="!bg-white/10 !text-white !ring-white/20">{s.statusLabel}</Badge>{s.hostName && <Badge className="!bg-white/10 !text-white !ring-white/20">אצל {s.hostName}</Badge>}</div>}
      </Card>
      {s?.status === 'PAST_DUE' && <Notice tone="red" title="החיוב האחרון לא עבר">יש לעדכן את אמצעי התשלום כדי להמשיך לקבל פניות. <a href="/me/subscription" className="underline font-medium">לעדכון</a></Notice>}
      {s?.status === 'PENDING_INSTALLATION' && <Notice tone="blue" title="הגלופה בדרך">נעדכן אותך כשהגלופה תותקן. אפשר לעקוב ב<a href="/me/tracking" className="underline">מעקב הגלופה</a>.</Notice>}
      <div className="grid grid-cols-3 gap-3">
        <Stat label="סריקות החודש" value={h.metrics ? num(h.metrics.scans) : '—'} />
        <Stat label="כניסות לכרטיס" value={h.metrics?.visits !== undefined ? num(h.metrics.visits) : '—'} sub={s?.plan.features.stats_visits ? undefined : 'במסלול פלוס'} />
        <Stat label="פניות" value={h.metrics?.clicks !== undefined ? num(h.metrics.clicks) : '—'} sub={s?.plan.features.stats_clicks ? undefined : 'במסלול פלוס'} />
      </div>
      {h.metrics?.updatedAt && <div className="text-xs text-navy-400 -mt-3">עודכן לאחרונה {date(h.metrics.updatedAt)}</div>}
      {h.card && (
        <Section title="כרטיס הביקור שלך" subtitle={h.card.status === 'ACTIVE' ? 'פעיל ומוצג ללקוחות' : 'יפורסם לאחר התקנת הגלופה'}>
          <div className="flex flex-wrap gap-2">
            <a href={`/c/${h.card.slug}`} target="_blank" className="inline-flex items-center h-10 px-4 rounded-xl bg-navy-800 text-white text-sm">צפייה בכרטיס</a>
            <ShareButton url={h.card.url} />
            <a href="/me/card" className="inline-flex items-center h-10 px-4 rounded-xl border border-sand-300 text-sm">עריכה</a>
          </div>
        </Section>
      )}
      {h.plaque ? (
        <Section title="הגלופה שלך" actions={<a href="/me/tracking" className="text-sm text-teal-700 hover:underline">מעקב מלא</a>}>
          <div className="flex items-center gap-4">
            <div className="plaque-wood rounded-xl p-1.5 shrink-0" aria-hidden><div className="size-12 rounded-lg bg-gradient-to-br from-white to-sand-200 grid place-items-center text-navy-700"><IconSvg svg={h.advertiser.icon} className="size-6" /></div></div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-1 text-sm flex-1">
              <div><div className="text-navy-400 text-xs">מזהה גלופה</div><div className="num font-medium">{h.plaque.code}</div></div>
              <div><div className="text-navy-400 text-xs">מצב</div><div className="font-medium">{PHYSICAL[h.plaque.physicalStatus] ?? h.plaque.physicalStatus}</div></div>
              <div><div className="text-navy-400 text-xs">{h.plaque.installedAt ? 'הותקנה' : 'הפניה'}</div><div className="font-medium">{h.plaque.installedAt ? date(h.plaque.installedAt) : <Badge tone={h.plaque.routeStatus === 'ACTIVE' ? 'green' : 'amber'}>{h.plaque.routeStatus === 'ACTIVE' ? 'פעילה' : 'בהכנה'}</Badge>}</div></div>
            </div>
          </div>
        </Section>
      ) : s && <Section title="הגלופה שלך"><div className="text-sm text-navy-400">הגלופה תוקצה לאחר אישור ההרשמה. <a href="/me/tracking" className="text-teal-700 underline">למעקב</a></div></Section>}
      <p className="text-xs text-navy-400">סריקות ולחיצות אינן מעידות על עסקאות שנסגרו.</p>
      <SupportBox />
    </div>
  );
}
function ShareButton({ url }: { url: string }) {
  const toast = useToast();
  return <Button variant="secondary" onClick={async () => {
    const shareUrl = `${url}${url.includes('?') ? '&' : '?'}src=share`;
    if (navigator.share) await navigator.share({ url: shareUrl }).catch(() => undefined);
    else { await navigator.clipboard.writeText(shareUrl); toast.ok('הקישור הועתק'); }
  }}>שיתוף</Button>;
}

function SupportBox({ endpoint = '/api/me/support' }: { endpoint?: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ subject: '', message: '' });
  const toast = useToast();
  const m = useMutation({ mutationFn: () => api.post(endpoint, f), onSuccess: () => { toast.ok('הפנייה נשלחה. נחזור אליך בהקדם'); setOpen(false); setF({ subject: '', message: '' }); }, onError: toast.err });
  return (
    <>
      <Card className="flex items-center justify-between gap-3"><div><div className="font-medium">צריכים עזרה?</div><div className="text-sm text-navy-400">צוות השירות זמין עבורך</div></div><Button variant="secondary" onClick={() => setOpen(true)}>פנייה לשירות</Button></Card>
      <Modal open={open} onClose={() => setOpen(false)} title="פנייה לשירות" footer={<Button loading={m.isPending} disabled={f.subject.length < 2 || f.message.length < 2} onClick={() => m.mutate()}>שליחה</Button>}>
        <div className="grid gap-3"><Field label="נושא"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field><Field label="הודעה"><Textarea value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} rows={5} /></Field></div>
      </Modal>
    </>
  );
}

// ───── "More" (mobile): tracking, support, account ─────
export function MeMore() {
  const { logout } = useAuth();
  const Item = ({ href, title, sub }: { href: string; title: string; sub: string }) => (
    <a href={href} className="flex items-center justify-between py-3.5 border-b border-sand-100 last:border-0"><div><div className="font-medium">{title}</div><div className="text-xs text-navy-400">{sub}</div></div><span aria-hidden className="text-navy-400">‹</span></a>
  );
  return (
    <div className="grid gap-5 max-w-xl">
      <h1 className="text-2xl font-semibold">עוד</h1>
      <Card className="py-1">
        <Item href="/me/tracking" title="מעקב גלופה" sub="שלבי הייצור וההתקנה" />
        <Item href="/me/subscription" title="מנוי ותשלומים" sub="מסלול, אמצעי תשלום ומסמכים" />
        <Item href="/me/card" title="הכרטיס שלי" sub="עריכה ושיתוף" />
      </Card>
      <SupportBox />
      <Button variant="secondary" onClick={logout}>יציאה מהחשבון</Button>
    </div>
  );
}

// ───── Card editing ─────
const DRAFT_KEY = 'tm-card-draft';
export function MeCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['me-card'], queryFn: () => api.get<any>('/api/me/card') });
  const home = useQuery({ queryKey: ['me-home'], queryFn: () => api.get<any>('/api/me/home') });
  // A draft that failed to save is kept locally so that nothing typed is lost.
  const [draft, setDraftState] = useState<{ data: CardData; template: CardTemplate } | null>(() => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null'); } catch { return null; } });
  const setDraft = (d: typeof draft) => { setDraftState(d); if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); else localStorage.removeItem(DRAFT_KEY); };
  const [tab, setTab] = useState<'details' | 'services' | 'links' | 'image'>('details');
  const [preview, setPreview] = useState(false);
  const [improve, setImprove] = useState<{ suggestion: string; flagged: string[] } | null>(null);
  const save = useMutation({ mutationFn: () => api.put('/api/me/card', draft), onSuccess: () => { toast.ok('הכרטיס נשמר ופורסם'); qc.invalidateQueries({ queryKey: ['me-card'] }); setDraft(null); }, onError: (e) => toast.err(`${errorText(e)} · הטיוטה נשמרה במכשיר`) });
  const imp = useMutation({ mutationFn: (description: string) => api.post<any>('/api/me/card/improve', { description }), onSuccess: setImprove, onError: toast.err });
  const img = useMutation({
    mutationFn: ({ kind, file, crop }: { kind: string; file?: File; crop?: Crop }) => { const fd = new FormData(); fd.append('kind', kind); if (file) fd.append('file', file); if (crop) fd.append('crop', JSON.stringify(crop)); return api.upload('/api/me/card/image', fd); },
    onSuccess: () => { toast.ok('התמונה עודכנה'); setCropFile(null); qc.invalidateQueries(); }, onError: toast.err,
  });
  const [cropFile, setCropFile] = useState<{ kind: 'LOGO' | 'PHOTO'; file: File } | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const c = q.data;
  if (!c.card) return <BasicDetails basic={c.basic} />;
  const cur = draft ?? { data: c.card.data as CardData, template: c.card.template as CardTemplate };
  const set = (patch: Partial<CardData>) => setDraft({ ...cur, data: { ...cur.data, ...patch } });
  const u = (k: keyof CardData) => (e: { target: { value: string } }) => set({ [k]: e.target.value });
  const list = (k: 'services' | 'serviceAreas') => (e: { target: { value: string } }) => set({ [k]: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) });
  const previewEl = <CardPreview data={cur.data} template={cur.template} icon={home.data?.advertiser.icon} imageUrl={home.data?.advertiser.imageUrl} hostName={home.data?.subscription?.hostName} />;
  return (
    <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
      <div className="grid gap-5">
        <div className="flex items-center justify-between gap-3"><h1 className="text-2xl font-semibold">הכרטיס שלי</h1><div className="flex items-center gap-2"><Badge tone={c.card.status === 'ACTIVE' ? 'green' : 'amber'}>{c.card.status === 'ACTIVE' ? 'פעיל' : 'ממתין להתקנה'}</Badge><Button size="sm" variant="secondary" className="lg:hidden" onClick={() => setPreview(true)}>תצוגה בנייד</Button></div></div>
        {!c.editable && <Notice tone="sand">עריכת הכרטיס זמינה במסלול פלוס.</Notice>}
        {draft && <Notice tone="blue">יש שינויים שטרם פורסמו. הם שמורים במכשיר הזה עד לשמירה.</Notice>}
        <Section title="עיצוב">
          <div className="grid grid-cols-3 gap-2">{TEMPLATES.map((t) => <button key={t.key} disabled={!c.editable} aria-pressed={cur.template === t.key} onClick={() => setDraft({ ...cur, template: t.key })} className={cx('rounded-xl border-2 p-3 text-right transition', cur.template === t.key ? 'border-teal-600 bg-teal-600/5' : 'border-sand-200 hover:border-sand-300')}><div className="font-medium text-sm">{t.name}</div><div className="text-xs text-navy-400 mt-0.5">{t.desc}</div></button>)}</div>
        </Section>
        <Card className="p-0 overflow-hidden">
          <div className="px-4 pt-1"><Tabs value={tab} onChange={setTab} tabs={[{ key: 'details', label: 'פרטים' }, { key: 'services', label: 'שירותים' }, { key: 'links', label: 'קישורים' }, { key: 'image', label: 'תמונה' }]} /></div>
          <fieldset disabled={!c.editable} className="grid gap-3 p-5">
            {tab === 'details' && <>
              <div className="grid sm:grid-cols-2 gap-3"><Field label="שם"><Input value={cur.data.fullName} onChange={u('fullName')} maxLength={80} /></Field><Field label="שם העסק"><Input value={cur.data.businessName ?? ''} onChange={u('businessName')} maxLength={100} /></Field></div>
              <Field label="כותרת מקצועית"><Input value={cur.data.title ?? ''} onChange={u('title')} maxLength={120} /></Field>
              <Field label="תיאור" hint={`${(cur.data.description ?? '').length}/500 · אפשר לבקש הצעת ניסוח. רק מה שתאשרו יישמר`}>
                <Textarea value={cur.data.description ?? ''} onChange={u('description')} rows={4} maxLength={500} />
              </Field>
              <div><Button size="sm" variant="ghost" loading={imp.isPending} onClick={() => imp.mutate(cur.data.description ?? '')}>✨ הצעת ניסוח</Button></div>
              {improve && <Notice tone="blue" title="הצעה לניסוח">{improve.suggestion}{improve.flagged.length > 0 && <div className="text-xs mt-1 text-amber-700">הוסרו טענות שלא ניתן לאמת: {improve.flagged.join(', ')}</div>}<div className="mt-2 flex gap-2"><Button size="sm" onClick={() => { set({ description: improve.suggestion }); setImprove(null); }}>שימוש בהצעה</Button><Button size="sm" variant="ghost" onClick={() => setImprove(null)}>ביטול</Button></div></Notice>}
              <Field label="טלפון ווואטסאפ" hint="שינוי מספר מתבצע באימות קוד, בעמוד המנוי"><Input value={cur.data.phone ?? ''} disabled className="ltr text-right" /></Field>
            </>}
            {tab === 'services' && <>
              <Field label="שירותים ותחומי התמחות" hint="מופרדים בפסיק"><Textarea rows={3} value={(cur.data.services ?? []).join(', ')} onChange={list('services')} /></Field>
              {(cur.data.services ?? []).length > 0 && <div className="flex flex-wrap gap-1.5">{cur.data.services!.map((x) => <Badge key={x}>{x}</Badge>)}</div>}
              <Field label="אזורי שירות" hint="מופרדים בפסיק"><Input value={(cur.data.serviceAreas ?? []).join(', ')} onChange={list('serviceAreas')} /></Field>
              <Field label="כתובת" hint="רשות. מוצגת בכרטיס רק אם הוזנה"><Input value={cur.data.address ?? ''} onChange={u('address')} maxLength={200} /></Field>
            </>}
            {tab === 'links' && <div className="grid sm:grid-cols-2 gap-3">
              <Field label="דוא״ל"><Input type="email" value={cur.data.email ?? ''} onChange={u('email')} className="ltr text-right" /></Field>
              <Field label="אתר"><Input value={cur.data.website ?? ''} onChange={u('website')} className="ltr text-right" placeholder="https://" /></Field>
              <Field label="פייסבוק"><Input value={cur.data.facebook ?? ''} onChange={u('facebook')} className="ltr text-right" placeholder="https://facebook.com/…" /></Field>
              <Field label="אינסטגרם"><Input value={cur.data.instagram ?? ''} onChange={u('instagram')} className="ltr text-right" placeholder="https://instagram.com/…" /></Field>
              <Field label="לינקדאין"><Input value={cur.data.linkedin ?? ''} onChange={u('linkedin')} className="ltr text-right" placeholder="https://linkedin.com/in/…" /></Field>
            </div>}
            {tab === 'image' && <div className="grid gap-3">
              <p className="text-sm text-navy-500">בחרו מה יוצג בראש הכרטיס: הסמל המקצועי, הלוגו של העסק או תמונה אישית.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" loading={img.isPending && img.variables?.kind === 'ICON'} onClick={() => img.mutate({ kind: 'ICON' })}>סמל התחום</Button>
                {(['LOGO', 'PHOTO'] as const).map((k) => (
                  <label key={k} className="inline-flex items-center h-8 px-3 rounded-xl border border-sand-300 text-sm cursor-pointer hover:bg-sand-50 focus-within:ring-2 focus-within:ring-teal-500">
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (f.size > 8 * 1024 * 1024) return toast.err('הקובץ גדול מדי (עד 8MB)'); setCropFile({ kind: k, file: f }); }} />{k === 'LOGO' ? 'העלאת לוגו' : 'העלאת תמונה'}
                  </label>
                ))}
              </div>
              <p className="text-xs text-navy-400">PNG, JPG או WEBP עד 8MB. אחרי הבחירה אפשר לחתוך ולמקם.</p>
            </div>}
          </fieldset>
        </Card>
        {draft && <div className="sticky bottom-20 md:bottom-4 flex gap-2 bg-sand-100/90 backdrop-blur rounded-2xl p-2 -m-2"><Button size="lg" loading={save.isPending} onClick={() => save.mutate()}>שמירה ופרסום</Button><Button size="lg" variant="secondary" onClick={() => setDraft(null)}>ביטול שינויים</Button></div>}
      </div>
      <div className="hidden lg:block lg:sticky lg:top-6"><div className="text-sm text-navy-400 mb-2 text-center">תצוגה מקדימה</div>{previewEl}</div>
      <Modal open={preview} onClose={() => setPreview(false)} title="תצוגה מקדימה">{previewEl}</Modal>
      <CropModal file={cropFile?.file ?? null} busy={img.isPending} onCancel={() => setCropFile(null)} onDone={(crop) => cropFile && img.mutate({ kind: cropFile.kind, file: cropFile.file, crop })} />
    </div>
  );
}
function BasicDetails({ basic }: { basic: any }) {
  const toast = useToast();
  const [f, setF] = useState({ fullName: basic.fullName, businessName: basic.businessName, email: basic.email ?? '', serviceAreas: (basic.serviceAreas ?? []) as string[], address: basic.address ?? '' });
  const m = useMutation({ mutationFn: () => api.put('/api/me/details', f), onSuccess: () => toast.ok('הפרטים נשמרו'), onError: toast.err });
  return (
    <div className="grid gap-5 max-w-xl">
      <h1 className="text-2xl font-semibold">הפרטים שלי</h1>
      <Notice tone="sand">במסלול בסיס, סריקת הגלופה פותחת שיחת וואטסאפ ישירה למספר <span className="num font-medium">{basic.whatsapp?.replace('+972', '0')}</span>. כרטיס ביקור דיגיטלי זמין במסלול פלוס.</Notice>
      <Card className="grid gap-3">
        <Field label="שם"><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
        <Field label="שם העסק"><Input value={f.businessName} onChange={(e) => setF({ ...f, businessName: e.target.value })} /></Field>
        <Field label="דוא״ל"><Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="ltr text-right" /></Field>
        <Field label="אזורי שירות" hint="מופרדים בפסיק"><Input value={f.serviceAreas.join(', ')} onChange={(e) => setF({ ...f, serviceAreas: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></Field>
        <Button loading={m.isPending} onClick={() => m.mutate()}>שמירה</Button>
      </Card>
    </div>
  );
}

// ───── Plaque tracking ─────
export function MeTracking() {
  const q = useQuery({ queryKey: ['me-tracking'], queryFn: () => api.get<any>('/api/me/tracking') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const t = q.data;
  if (!t) return <Card><div className="text-center py-8 text-navy-400">אין מנוי פעיל</div></Card>;
  const firstOpen = t.steps.findIndex((s: any) => !s.done);
  return (
    <div className="grid gap-5 max-w-xl">
      <h1 className="text-2xl font-semibold">מעקב גלופה</h1>
      <Card>
        <div className="grid grid-cols-2 gap-3 text-sm mb-5">
          <div><div className="text-navy-400">מספר הזמנה</div><div className="font-medium num">{t.orderId ?? '—'}</div></div>
          <div><div className="text-navy-400">בית העסק</div><div className="font-medium">{t.hostName ?? '—'}</div></div>
          <div><div className="text-navy-400">סטטוס</div><div className="font-medium">{firstOpen === -1 ? 'פעילה' : t.steps[firstOpen]?.label}</div></div>
          <div><div className="text-navy-400">מועד התקנה משוער</div><div className="font-medium">{t.expectedInstallDate ? date(t.expectedInstallDate) : `סבב ${date(t.nextBatch)}`}</div></div>
        </div>
        {t.delayed && <Notice tone="amber" className="mb-4">ההתקנה מתעכבת. צוות התפעול עדכן מועד חדש בהקדם.</Notice>}
        <ol className="relative border-s-2 border-sand-200 ms-3 grid gap-5">
          {t.steps.map((s: any, i: number) => (
            <li key={s.key} className="ms-6">
              <span className={cx('absolute -start-[11px] size-5 rounded-full grid place-items-center ring-4 ring-white text-[10px]', s.done ? 'bg-teal-600 text-white' : i === firstOpen ? 'bg-amber-400' : 'bg-sand-300')}>{s.done ? '✓' : ''}</span>
              <div className={cx('font-medium flex items-center gap-2', !s.done && 'text-navy-400')}>{s.label}{t.delayed && i === firstOpen && <Badge tone="amber">מתעכב</Badge>}</div>
              {s.date && <div className="text-xs text-navy-400">{date(s.date)}</div>}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

// ───── Statistics ─────
export function MeStats() {
  const [days, setDays] = useState<number | 'custom'>(30);
  const today = new Date().toISOString().slice(0, 10);
  const [range, setRange] = useState({ from: new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10), to: today });
  const qs = days === 'custom' ? `from=${range.from}&to=${range.to}` : `days=${days}`;
  const q = useQuery({ queryKey: ['me-stats', qs], queryFn: () => api.get<any>(`/api/me/stats?${qs}`), placeholderData: (p) => p });
  if (q.isLoading && !q.data) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const s = q.data;
  const clicks = s.totals.clicksByChannel as Record<string, number> | undefined;
  const CH: Record<string, string> = { WHATSAPP: 'וואטסאפ', PHONE: 'חיוג', EMAIL: 'דוא״ל', WEBSITE: 'אתר', FACEBOOK: 'פייסבוק', INSTAGRAM: 'אינסטגרם', LINKEDIN: 'לינקדאין', VCARD: 'שמירת איש קשר', SHARE: 'שיתוף' };
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">נתונים</h1>
        <div role="group" aria-label="טווח זמן" className="inline-flex rounded-xl bg-white border border-sand-200 p-1 text-sm">
          {([[7, '7 ימים'], [30, '30 ימים'], [90, '3 חודשים'], ['custom', 'מותאם']] as const).map(([k, l]) => <button key={k} aria-pressed={days === k} onClick={() => setDays(k)} className={cx('px-3 h-8 rounded-lg transition', days === k ? 'bg-navy-800 text-white' : 'text-navy-500 hover:bg-sand-100')}>{l}</button>)}
        </div>
      </div>
      {days === 'custom' && <Card className="flex flex-wrap items-end gap-3"><Field label="מתאריך"><Input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} className="w-44" /></Field><Field label="עד תאריך"><Input type="date" value={range.to} min={range.from} max={today} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} className="w-44" /></Field><span className="text-xs text-navy-400 pb-2">עד שנה אחת</span></Card>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Stat label="סריקות" value={num(s.totals.scans)} />
        <Stat label="כניסות מהגלופה" value={s.totals.visitsFromPlaque !== undefined ? num(s.totals.visitsFromPlaque) : '—'} sub={s.totals.visitsFromPlaque === undefined ? 'במסלול פלוס' : undefined} />
        <Stat label="כניסות משיתוף" value={s.totals.visitsFromShare !== undefined ? num(s.totals.visitsFromShare) : '—'} sub={s.totals.visitsFromShare === undefined ? 'במסלול פלוס' : undefined} />
      </div>
      <Card>
        <div className="font-medium mb-3">פעילות לאורך זמן</div>
        <div className="h-64 -mx-2" dir="ltr">
          <ResponsiveContainer>
            <AreaChart data={s.series} margin={{ left: 0, right: 8, top: 8 }}>
              <defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0f766e" stopOpacity={0.25} /><stop offset="1" stopColor="#0f766e" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid stroke="#ebe7df" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#8299c0' }} tickLine={false} axisLine={false} minTickGap={20} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#8299c0' }} tickLine={false} axisLine={false} width={28} />
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #ebe7df', direction: 'rtl' }} />
              <Area type="monotone" dataKey="scans" name="סריקות" stroke="#0f766e" strokeWidth={2} fill="url(#g1)" />
              {s.series[0]?.visits !== undefined && <Area type="monotone" dataKey="visits" name="כניסות" stroke="#0f2340" strokeWidth={2} fill="transparent" />}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>
      {s.totals.visitsFromPlaque !== undefined && (
        <Card>
          <div className="font-medium mb-3">לפי מקור</div>
          <div className="grid gap-2 text-sm">
            {([['סריקות הגלופה', s.totals.scans], ['כניסות לכרטיס מהגלופה', s.totals.visitsFromPlaque], ['כניסות משיתוף עצמי וקישור ישיר', s.totals.visitsFromShare], ['שמירות איש קשר (vCard)', clicks?.VCARD ?? 0]] as [string, number][]).map(([l, v]) => <div key={l} className="flex justify-between py-1.5 border-b border-sand-100 last:border-0"><span className="text-navy-500">{l}</span><span className="num font-medium">{num(v)}</span></div>)}
          </div>
        </Card>
      )}
      {clicks && (
        <Card>
          <div className="font-medium mb-3">לחיצות ליצירת קשר לפי ערוץ</div>
          {Object.keys(clicks).length ? (
            <div className="grid gap-2">
              {Object.entries(clicks).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
                const max = Math.max(...Object.values(clicks));
                return <div key={k} className="flex items-center gap-3 text-sm"><span className="w-28 text-navy-500">{CH[k] ?? k}</span><div className="flex-1 h-2.5 bg-sand-100 rounded-full overflow-hidden"><div className="h-full bg-teal-600 rounded-full" style={{ width: `${(v / max) * 100}%` }} /></div><span className="num w-10 text-left">{v}</span></div>;
              })}
            </div>
          ) : <div className="text-sm text-navy-400">אין לחיצות בתקופה זו</div>}
        </Card>
      )}
      <p className="text-xs text-navy-400">{s.disclaimer}{s.updatedAt && ` · עודכן ${date(s.updatedAt)}`}</p>
    </div>
  );
}

// ───── Subscription & payments ─────
export function MeSubscription() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['me-sub'], queryFn: () => api.get<any>('/api/me/subscription') });
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [phoneOpen, setPhoneOpen] = useState(false);
  const upgrade = useMutation({ mutationFn: (planId: string) => api.post('/api/me/upgrade', { planId }), onSuccess: () => { toast.ok('המסלול שודרג'); qc.invalidateQueries(); }, onError: toast.err });
  const cancelM = useMutation({ mutationFn: () => api.post('/api/me/cancel-request', { reason }), onSuccess: () => { toast.ok('בקשת הביטול התקבלה. נציג יחזור אליך'); setCancel(false); qc.invalidateQueries(); }, onError: toast.err });
  const pm = useMutation({ mutationFn: () => api.post<{ hostedUrl: string }>('/api/me/payment-method'), onSuccess: (r) => (location.href = r.hostedUrl), onError: toast.err });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const s = q.data;
  if (!s) return <Card><div className="text-center py-8 text-navy-400">אין מנוי</div></Card>;
  return (
    <div className="grid gap-5">
      <h1 className="text-2xl font-semibold">המנוי שלי</h1>
      <div className="grid sm:grid-cols-3 gap-3">
        <Stat label="מסלול" value={s.plan.name} sub={s.statusLabel} />
        <Stat label="מחיר חודשי" value={ils(s.priceMonthly)} sub={s.billingDay ? `חיוב ב-${s.billingDay} לחודש` : 'החיוב מתחיל לאחר ההתקנה'} />
        <Stat label="החיוב הבא" value={s.nextChargeDate ? date(s.nextChargeDate) : '—'} />
      </div>
      <Section title="אמצעי תשלום" actions={<Button variant="secondary" size="sm" loading={pm.isPending} onClick={() => pm.mutate()}>עדכון כרטיס</Button>}>
        <div className="text-sm">{s.card ? <>כרטיס <span className="num">•••• {s.card.last4}</span> · תוקף <span className="num">{s.card.expiry}</span></> : '—'}</div>
      </Section>
      {s.upgrades.length > 0 && (
        <Section title="שדרוג מסלול">
          {s.upgrades.map((p: any) => <div key={p.id} className="flex items-center justify-between"><div><div className="font-medium">{p.name}</div><div className="text-sm text-navy-400">{ils(p.monthlyPrice)} לחודש · כרטיס ביקור דיגיטלי ונתונים מלאים</div></div><Button variant="teal" loading={upgrade.isPending} onClick={() => upgrade.mutate(p.id)}>שדרוג</Button></div>)}
        </Section>
      )}
      <Section title="היסטוריית תשלומים">
        <Table rows={s.payments} cols={[
          { key: 'date', label: 'תאריך', render: (p: any) => date(p.date) },
          { key: 'kind', label: 'סוג', render: (p: any) => PAYMENT_KIND[p.kind] ?? p.kind },
          { key: 'amount', label: 'סכום', render: (p: any) => <span className="num">{ils(p.amount)}</span> },
          { key: 'status', label: 'סטטוס', render: (p: any) => <StatusBadge map={PAYMENT} value={p.status} /> },
          { key: 'docs', label: 'מסמך', render: (p: any) => p.documents.map((d: any) => <a key={d.id} href={`/api/me/documents/${d.id}`} target="_blank" className="text-teal-700 underline num me-2">{d.number}</a>) },
        ]} />
      </Section>
      <Section title="הגדרות חשבון">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setPhoneOpen(true)}>שינוי מספר טלפון</Button>
          {!s.cancelRequested ? <Button variant="ghost" className="text-red-600" onClick={() => setCancel(true)}>בקשה לביטול מנוי</Button> : <Badge tone="amber">בקשת ביטול בטיפול</Badge>}
        </div>
      </Section>
      <Modal open={cancel} onClose={() => setCancel(false)} title="בקשה לביטול מנוי" footer={<><Button variant="danger" loading={cancelM.isPending} onClick={() => cancelM.mutate()}>שליחת בקשה</Button><Button variant="ghost" onClick={() => setCancel(false)}>חזרה</Button></>}>
        <p className="text-sm text-navy-500 mb-3">נציג יחזור אליך לטיפול בבקשה. המנוי נשאר פעיל עד לסיום הטיפול.</p>
        <Field label="סיבה (רשות)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} /></Field>
      </Modal>
      <PhoneChange open={phoneOpen} onClose={() => setPhoneOpen(false)} />
    </div>
  );
}
function PhoneChange({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const sandbox = useIsSandbox();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [wa, setWa] = useState(true);
  const req = useMutation({ mutationFn: () => api.post('/api/me/phone/request', { phone }), onSuccess: () => setSent(true), onError: toast.err });
  const ver = useMutation({ mutationFn: () => api.post('/api/me/phone/verify', { phone, code, whatsappToo: wa }), onSuccess: () => { toast.ok('המספר עודכן. הגלופה מפנה כעת למספר החדש'); qc.invalidateQueries(); onClose(); }, onError: toast.err });
  return (
    <Modal open={open} onClose={onClose} title="שינוי מספר טלפון">
      <div className="grid gap-3">
        <Field label="מספר חדש"><Input value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr text-right" disabled={sent} /></Field>
        <Checkbox checked={wa} onChange={setWa}>לעדכן גם את מספר הוואטסאפ שאליו מגיעות הפניות</Checkbox>
        {!sent ? <Button loading={req.isPending} onClick={() => req.mutate()}>שליחת קוד למספר החדש</Button> : (
          <>
            <Field label="קוד אימות"><Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className="text-center num tracking-[0.4em]" /></Field>
            <Button loading={ver.isPending} disabled={code.length < 6} onClick={() => ver.mutate()}>אימות ועדכון</Button>
            {sandbox && <a className="text-xs underline text-amber-700" target="_blank" href={`/sandbox/inbox?phone=${encodeURIComponent(phone)}`}>הקוד בתיבת ההודעות של סביבת הבדיקה</a>}
          </>
        )}
      </div>
    </Modal>
  );
}

// ───── Host portal (restricted DTO only) ─────
export function HostPortal() {
  const { me, loading } = useAuth();
  const q = useQuery({ queryKey: ['host-dash'], queryFn: () => api.get<any>('/api/host/dashboard'), enabled: me?.kind === 'HOST' });
  if (loading) return <Loading />;
  if (!me || me.kind !== 'HOST') return <Navigate to="/login" replace />;
  const d = q.data;
  const money = (v: number | 'UPDATING') => (v === 'UPDATING' ? <span className="text-base text-navy-400">מתעדכן…</span> : ils(v));
  return (
    <PortalShell tone="wood" subtitle="אזור אישי · צפייה בלבד" nav={[{ to: '/host', label: 'ראשי', icon: I('M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z') }]}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
        <div className="grid gap-5">
          <Card className="bg-wood-600 text-white border-0 relative overflow-hidden">
            <div className="absolute -left-12 -top-12 size-48 rounded-full bg-gold-400/20 blur-2xl" />
            <div className="relative"><div className="text-white/90 text-sm">שלום,</div><h1 className="text-2xl font-semibold">{d.businessName}</h1><div className="text-white/90 text-sm mt-1">כאן אפשר לראות את מצב הגלופות וההכנסות שלך. האזור לצפייה בלבד.</div></div>
          </Card>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="גלופות פעילות" value={num(d.activeSubscriptions)} />
            <Stat label="ממתינות להתקנה" value={num(d.pendingInstallation)} sub={d.installations[0] ? `התקנה הבאה: ${date(d.installations[0].date)}` : undefined} />
            <Stat label="הכנסה צפויה החודש" value={money(d.expectedIncomeThisMonth)} />
            <Stat label="צבור לתשלום" value={money(d.accrued)} sub={`מועד התשלום הבא: ${date(d.nextPaymentDate)}`} />
          </div>
          <div className="grid md:grid-cols-2 gap-5">
            <Section title="התקנות קרובות">
              {d.installations.length ? d.installations.map((i: any) => <div key={i.date} className="flex justify-between py-2 border-b border-sand-100 last:border-0 text-sm"><span>{date(i.date)}</span><span className="num">{i.plaques} גלופות</span></div>) : <div className="text-sm text-navy-400">אין התקנות מתוכננות</div>}
            </Section>
            <Section title="היסטוריית תשלומים">
              {d.payments.length ? d.payments.map((p: any, i: number) => <div key={i} className="flex justify-between py-2 border-b border-sand-100 last:border-0 text-sm"><span>{date(p.date)}</span><span className="num font-medium">{ils(p.amount)}</span></div>) : <div className="text-sm text-navy-400">טרם בוצעו תשלומים</div>}
            </Section>
          </div>
          <p className="text-xs text-navy-400">ההכנסה מחושבת מחיובים שנגבו בפועל. פרטי המפרסמים והמחירים אינם מוצגים באזור זה.</p>
          <Card className="text-sm text-navy-500">שירות לקוחות: <a className="num text-teal-700 underline" href={`tel:${d.support.phone}`}>{d.support.phone}</a> · {d.support.hours}</Card>
          <SupportBox endpoint="/api/host/support" />
        </div>
      )}
    </PortalShell>
  );
}
