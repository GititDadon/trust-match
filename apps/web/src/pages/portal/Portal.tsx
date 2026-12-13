// Advertiser personal area (/me) and host portal (/host). The host sees only the restricted DTO.
import { useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useIsSandbox } from '../../lib/env';
import { date, dateTime, ils, num, PAYMENT, PAYMENT_KIND, PHYSICAL } from '../../lib/format';
import { Badge, Button, Card, Checkbox, ErrorBoundary, ErrorBox, Field, IconSvg, Input, Loading, Logo, Modal, Notice, SandboxRibbon, Section, Select, Stat, StatusBadge, Table, Textarea, cx, useToast } from '../../ui/kit';
import { type CardData, type CardTemplate } from '../../ui/brand';
import { CardEditor } from '../../ui/CardEditor';
import { CardLinkPanel, copyText } from '../../ui/CardShare';
import { CountUp, useReducedMotion } from '../../ui/motion';
import { BarChart3, CalendarDays, Headset, QrCode, Store, TrendingUp, Wallet, Wrench, Check, ChevronLeft, Copy, CreditCard, ExternalLink, Eye, Home, IdCard, Lock, LogOut, MapPin, MessageCircle, MoreHorizontal, Pencil, ScanLine, Share2, type LucideIcon } from 'lucide-react';
import { C, ChartTip, type Series } from '../../ui/charts';

type NavItem = { to: string; label: string; icon: ReactNode };
function EmptyLine({ icon: I, text }: { icon: LucideIcon; text: string }) {
  return <div className="flex items-center gap-2.5 py-3 text-[14px] text-ink-500"><I className="size-4 text-ink-400" aria-hidden="true" />{text}</div>;
}

function PortalShell({ nav, mobileNav, children, subtitle, tone = 'navy' }: { nav: NavItem[]; mobileNav?: NavItem[]; children: ReactNode; subtitle?: string; tone?: 'navy' | 'wood' }) {
  const { me, logout } = useAuth();
  const sandbox = useIsSandbox();
  const loc = useLocation();
  const initials = (me?.name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('');
  return (
    <div className="min-h-dvh bg-paper-100 pb-24 md:pb-0">
      {sandbox && <SandboxRibbon />}
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:right-2 bg-white text-ink-800 px-3 py-2 rounded-lg z-50">דילוג לתוכן</a>
      <header className="sticky top-0 z-30 bg-paper-100/80 backdrop-blur-xl border-b border-ink-800/[.06] pt-[env(safe-area-inset-top)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0"><Logo />{subtitle && <span className={cx('text-[12px] border-s ps-3 truncate', tone === 'wood' ? 'text-wood-600 border-wood-400/40' : 'text-ink-500 border-paper-300')}>{subtitle}</span>}</div>
          <nav className="hidden md:flex gap-0.5 rounded-xl bg-white/70 border border-paper-200 p-1" aria-label="ניווט ראשי">
            {nav.map((n) => <NavLink key={n.to} to={n.to} end className={({ isActive }) => cx('press px-3 h-8 inline-flex items-center gap-1.5 rounded-lg text-[13.5px] transition-colors', isActive ? 'bg-brand-600 text-white font-medium shadow-sm' : 'text-ink-500 hover:text-ink-900 hover:bg-ink-100/70')}>{n.label}</NavLink>)}
          </nav>
          <div className="flex items-center gap-2 text-[13px]">
            <span className="size-8 rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-white text-[11px] font-semibold grid place-items-center" aria-hidden="true">{initials}</span>
            <span className="text-ink-500 hidden sm:inline">{me?.name}</span>
            <button onClick={logout} className="press inline-flex h-8 px-2.5 md:px-3 items-center gap-1.5 rounded-lg border border-paper-200 bg-white text-ink-700 hover:border-ink-300"><LogOut className="size-3.5" aria-hidden="true" /><span className="sr-only md:not-sr-only">יציאה</span></button>
          </div>
        </div>
      </header>
      <main id="main" className="max-w-5xl mx-auto px-4 sm:px-5 py-5 sm:py-7 page-in" key={loc.pathname}><ErrorBoundary resetKey={loc.pathname}>{children}</ErrorBoundary></main>
      {(mobileNav ?? nav).length > 1 && <nav aria-label="ניווט" className="md:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-safe">
        <div className="mb-2 grid rounded-2xl bg-white/90 backdrop-blur-xl border border-paper-200 shadow-[0_10px_30px_-10px_rgb(23_32_57/.25)] px-1" style={{ gridTemplateColumns: `repeat(${(mobileNav ?? nav).length}, 1fr)` }}>
          {(mobileNav ?? nav).map((n) => (
            <NavLink key={n.to} to={n.to} end className={({ isActive }) => cx('press flex flex-col items-center gap-0.5 pt-2 pb-1.5 min-h-[58px] text-[10.5px] font-medium transition-colors', isActive ? 'text-brand-700' : 'text-ink-400')}>
              {({ isActive }) => <><span className={cx('h-7 w-11 rounded-full grid place-items-center transition-all duration-300', isActive ? 'bg-brand-100 text-brand-600 scale-100' : 'scale-95')}>{n.icon}</span>{n.label}</>}
            </NavLink>
          ))}
        </div>
      </nav>}
    </div>
  );
}
const ni = (I: LucideIcon) => <I className="size-5" strokeWidth={1.8} aria-hidden="true" />;

export function AdvertiserLayout() {
  const { me, loading } = useAuth();
  if (loading) return <Loading />;
  if (!me || me.kind !== 'ADVERTISER') return <Navigate to="/login" replace />;
  const home = { to: '/me', label: 'ראשי', icon: ni(Home) };
  const card = { to: '/me/card', label: 'הכרטיס שלי', icon: ni(IdCard) };
  const tracking = { to: '/me/tracking', label: 'מעקב גלופה', icon: ni(MapPin) };
  const stats = { to: '/me/stats', label: 'נתונים', icon: ni(BarChart3) };
  const sub = { to: '/me/subscription', label: 'מנוי', icon: ni(CreditCard) };
  const more = { to: '/me/more', label: 'עוד', icon: ni(MoreHorizontal) };
  return <PortalShell nav={[home, card, tracking, stats, sub]} mobileNav={[home, card, stats, sub, more]}><Outlet /></PortalShell>;
}

function hello() {
  const h = new Date().getHours();
  return h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 21 ? 'ערב טוב' : 'לילה טוב';
}

// ───── Advertiser home ─────
export function MeHome() {
  const q = useQuery({ queryKey: ['me-home'], queryFn: () => api.get<any>('/api/me/home') });
  const tr = useQuery({ queryKey: ['me-tracking'], queryFn: () => api.get<any>('/api/me/tracking') });
  const st = useQuery({ queryKey: ['me-stats', 'days=30'], queryFn: () => api.get<any>('/api/me/stats?days=30') });
  const reduced = useReducedMotion();
  const toast = useToast();
  if (q.isLoading) return <MeHomeSkeleton />;
  if (q.error) return <ErrorBox error={q.error} />;
  const h = q.data;
  const s = h.subscription;
  const t = tr.data;
  const series = (st.data?.series ?? []) as { date: string; scans: number; visits?: number }[];
  const steps = (t?.steps ?? []) as { key: string; label: string; date: string | null; done: boolean }[];
  const doneCount = steps.filter((x) => x.done).length;
  const current = steps.find((x) => !x.done);
  const pctDone = steps.length ? Math.round((doneCount / steps.length) * 100) : 0;
  const shareUrl = h.card ? `${h.card.url}${h.card.url.includes('?') ? '&' : '?'}src=share` : '';
  const copy = async () => ((await copyText(shareUrl)) ? toast.ok('הקישור לכרטיס הועתק') : toast.err('לא ניתן להעתיק'));
  return (
    <div className="grid gap-4 sm:gap-5 stagger">
      {/* Greeting + subscription */}
      <section className="relative overflow-hidden rounded-3xl bg-[radial-gradient(120%_120%_at_100%_0%,#6a5df0_0%,#3a2fa4_42%,#172039_100%)] text-white p-5 sm:p-7 shadow-[0_24px_50px_-24px_rgb(87_73_231/.6)]">
        <div aria-hidden="true" className="absolute inset-0 opacity-[.12] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:16px_16px]" />
        <div className="relative flex items-center gap-4">
          <div className="size-14 sm:size-16 rounded-2xl bg-white/12 ring-1 ring-white/20 grid place-items-center overflow-hidden shrink-0">{h.advertiser.imageUrl ? <img src={h.advertiser.imageUrl} className="size-full object-cover" alt="" /> : <IconSvg svg={h.advertiser.icon} className="size-8 text-white" />}</div>
          <div className="min-w-0">
            <div className="text-white/65 text-[13px]">{hello()}</div>
            <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.02em] leading-tight truncate">שלום {h.advertiser.fullName}</h1>
            <div className="text-white/65 text-[13px] truncate">{h.advertiser.category} · <span className="num">{h.advertiser.advCode}</span></div>
          </div>
        </div>
        {s && (
          <div className="relative mt-5 rounded-2xl bg-white/[.08] ring-1 ring-white/15 backdrop-blur p-3.5 sm:p-4 grid grid-cols-[1fr_auto] items-center gap-3">
            <div className="min-w-0">
              <div className="text-[12px] text-white/60">המנוי שלך</div>
              <div className="font-semibold text-[16px] mt-0.5">מסלול {s.plan.name}</div>
              <div className="text-[12.5px] text-white/70 mt-0.5 truncate">{s.hostName ? <>מוצג אצל <b className="font-medium text-white">{s.hostName}</b></> : 'ממתין לשיוך בית עסק מארח'}</div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium', s.status === 'ACTIVE' ? 'bg-success-600/90 text-white' : s.status === 'PAST_DUE' ? 'bg-danger-600 text-white' : 'bg-white/15 text-white')}><span className="size-1.5 rounded-full bg-current" aria-hidden="true" />{s.statusLabel}</span>
              <Link to="/me/subscription" className="text-[12.5px] text-white/80 hover:text-white inline-flex items-center gap-0.5">פרטי המנוי<ChevronLeft className="size-3.5" aria-hidden="true" /></Link>
            </div>
          </div>
        )}
      </section>

      {s?.status === 'PAST_DUE' && <Notice tone="red" title="החיוב האחרון לא עבר">יש לעדכן את אמצעי התשלום כדי להמשיך לקבל פניות. <a href="/me/subscription" className="underline font-medium">לעדכון</a></Notice>}

      {/* Activity */}
      <section className="rounded-3xl bg-white border border-paper-200 shadow-card p-4 sm:p-5" aria-labelledby="act-h">
        <div className="flex items-center justify-between"><h2 id="act-h" className="font-semibold text-[15px]">הפעילות שלך החודש</h2><Link to="/me/stats" className="text-[13px] text-brand-700 inline-flex items-center gap-0.5">כל הנתונים<ChevronLeft className="size-3.5" aria-hidden="true" /></Link></div>
        <div className="grid grid-cols-3 gap-2 mt-3">
          {([[ScanLine, 'סריקות', h.metrics?.scans, true], [Eye, 'כניסות לכרטיס', h.metrics?.visits, !!s?.plan.features.stats_visits], [MessageCircle, 'פניות', h.metrics?.clicks, !!s?.plan.features.stats_clicks]] as [LucideIcon, string, number | undefined, boolean][]).map(([Ic, l, v, on]) => (
            <div key={l} className="rounded-2xl bg-paper-100 p-3">
              <Ic className="size-4 text-brand-600" aria-hidden="true" />
              <div className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.02em] num text-ink-900 mt-1.5 leading-none">{on && v !== undefined ? <CountUp value={v} format={num} /> : '—'}</div>
              <div className="text-[11.5px] sm:text-[12.5px] text-ink-500 mt-1">{l}{!on && <span className="block text-[10.5px] text-brand-700">במסלול פלוס</span>}</div>
            </div>
          ))}
        </div>
        {series.length > 1 && (
          <div className="h-32 mt-3 -mx-1" dir="ltr" aria-hidden="true">
            <ResponsiveContainer>
              <AreaChart data={series} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                <defs><linearGradient id="me-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={C.s1} stopOpacity={0.25} /><stop offset="1" stopColor={C.s1} stopOpacity={0} /></linearGradient></defs>
                <XAxis dataKey="date" hide /><YAxis hide allowDecimals={false} />
                <Tooltip cursor={{ stroke: '#c4cad8', strokeDasharray: '3 3' }} content={<ChartTip series={[{ key: 'scans', name: 'סריקות', color: C.s1, fmt: num, kind: 'line' }]} />} />
                <Area type="monotone" dataKey="scans" stroke={C.s1} strokeWidth={2} fill="url(#me-g)" isAnimationActive={!reduced} animationDuration={900} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
        {series.length > 1 && <div className="text-[11.5px] text-ink-400 mt-1">סריקות ב-30 הימים האחרונים</div>}
        {h.metrics?.updatedAt && <div className="text-[11.5px] text-ink-400 mt-1">עודכן לאחרונה {date(h.metrics.updatedAt)}</div>}
      </section>

      {/* Plaque tracking */}
      <section className="rounded-3xl bg-white border border-paper-200 shadow-card p-4 sm:p-5" aria-labelledby="pl-h">
        <div className="flex items-center justify-between gap-3">
          <h2 id="pl-h" className="font-semibold text-[15px]">הגלופה שלך</h2>
          <Link to="/me/tracking" className="text-[13px] text-brand-700 inline-flex items-center gap-0.5">מעקב מלא<ChevronLeft className="size-3.5" aria-hidden="true" /></Link>
        </div>
        {h.plaque ? (
          <div className="flex items-center gap-3 mt-3">
            <div className="plaque-wood rounded-xl p-1.5 shrink-0" aria-hidden="true"><div className="size-11 rounded-lg plaque-metal grid place-items-center text-ink-700"><IconSvg svg={h.advertiser.icon} className="size-6" /></div></div>
            <div className="grid grid-cols-2 gap-x-5 gap-y-0.5 text-[13.5px] flex-1 min-w-0">
              <div><div className="text-ink-400 text-[11.5px]">מזהה גלופה</div><div className="num font-medium truncate">{h.plaque.code}</div></div>
              <div><div className="text-ink-400 text-[11.5px]">מצב</div><div className="font-medium truncate">{PHYSICAL[h.plaque.physicalStatus] ?? h.plaque.physicalStatus}</div></div>
            </div>
          </div>
        ) : s && <p className="text-[13.5px] text-ink-500 mt-2">הגלופה תוקצה לאחר אישור ההרשמה.</p>}
        {steps.length > 0 && (
          <div className="mt-4">
            <div className="flex items-center justify-between text-[12.5px]"><span className="text-ink-600 font-medium">{current ? current.label : 'הגלופה פעילה'}</span><span className="text-ink-400 num">{doneCount}/{steps.length}</span></div>
            <div className="mt-2 h-2 rounded-full bg-ink-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pctDone} aria-label="התקדמות הכנת הגלופה והתקנתה"><div className="h-full rounded-full bg-gradient-to-l from-brand-500 to-brand-700 grow-x origin-right" style={{ width: `${pctDone}%` }} /></div>
            <ol className="relative mt-3 flex gap-1 overflow-x-auto pb-1 -mx-1 px-1" aria-label="שלבי הגלופה">
              {steps.map((x) => (
                <li key={x.key} className={cx('shrink-0 inline-flex items-center gap-1.5 rounded-full px-2.5 h-7 text-[11.5px] border', x.done ? 'bg-brand-100/60 border-brand-200 text-brand-800' : x === current ? 'bg-white border-warning-600/40 text-warning-700' : 'bg-white border-paper-200 text-ink-400')}>
                  {x.done ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" /> : x === current ? <span className="size-1.5 rounded-full bg-warning-600 animate-pulse" aria-hidden="true" /> : <span className="size-1.5 rounded-full bg-ink-300" aria-hidden="true" />}
                  {x.label}<span className="sr-only">{x.done ? ' – הושלם' : x === current ? ' – בתהליך' : ' – טרם'}</span>
                </li>
              ))}
            </ol>
            {t?.delayed && <p className="text-[12.5px] text-warning-700 mt-2">ההתקנה מתעכבת. צוות התפעול יעדכן מועד חדש בהקדם.</p>}
            {!t?.delayed && current && (t?.expectedInstallDate || t?.nextBatch) && <p className="text-[12.5px] text-ink-500 mt-2 inline-flex items-center gap-1.5"><CalendarDays className="size-3.5" aria-hidden="true" />מועד התקנה משוער: {t.expectedInstallDate ? date(t.expectedInstallDate) : `סבב ${date(t.nextBatch)}`}</p>}
          </div>
        )}
      </section>

      {/* Business card quick access */}
      {h.card && (
        <section className="rounded-3xl bg-white border border-paper-200 shadow-card p-4 sm:p-5" aria-labelledby="card-h">
          <div className="flex items-center gap-3">
            <span className="size-11 rounded-2xl bg-brand-100 text-brand-600 grid place-items-center shrink-0"><IdCard className="size-5" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1"><h2 id="card-h" className="font-semibold text-[15px]">כרטיס הביקור שלך</h2><div className="text-[12.5px] text-ink-500 truncate">{h.card.status === 'ACTIVE' ? 'פעיל ומוצג ללקוחות' : 'יפורסם לאחר התקנת הגלופה'}</div></div>
            <Badge dot tone={h.card.status === 'ACTIVE' ? 'green' : 'amber'}>{h.card.status === 'ACTIVE' ? 'פעיל' : 'טיוטה'}</Badge>
          </div>
          {h.card.status === 'ACTIVE' && <div className="mt-3 flex items-center gap-2 rounded-xl bg-paper-100 border border-paper-200 ps-3 pe-1 h-10"><bdi className="ltr text-[12.5px] text-ink-600 truncate flex-1 text-left">{h.card.url.replace(/^https?:\/\//, '')}</bdi><button type="button" onClick={copy} className="press h-8 px-2.5 rounded-lg bg-white border border-paper-200 text-[12.5px] inline-flex items-center gap-1 hover:border-brand-300 hover:text-brand-700"><Copy className="size-3.5" aria-hidden="true" />העתקה</button></div>}
          <div className="grid grid-cols-3 gap-2 mt-3">
            <a href={`/c/${h.card.slug}${h.card.status === 'ACTIVE' ? '' : '?preview=1'}`} target="_blank" rel="noopener" className="press h-11 px-2 whitespace-nowrap rounded-xl bg-brand-600 text-white text-[13px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-brand-700"><ExternalLink className="size-4" aria-hidden="true" />צפייה בכרטיס</a>
            {h.card.status === 'ACTIVE' ? <ShareButton url={h.card.url} /> : <span className="h-11 rounded-xl border border-paper-200 text-[13.5px] text-ink-300 inline-flex items-center justify-center gap-1.5" aria-disabled="true"><Lock className="size-4" aria-hidden="true" />שיתוף</span>}
            <Link to="/me/card" className="press h-11 rounded-xl border border-paper-200 bg-white text-[13.5px] inline-flex items-center justify-center gap-1.5 hover:border-brand-300 hover:text-brand-700"><Pencil className="size-4" aria-hidden="true" />עריכה</Link>
          </div>
        </section>
      )}
      <p className="text-xs text-ink-400">סריקות ולחיצות אינן מעידות על עסקאות שנסגרו.</p>
      <SupportBox />
    </div>
  );
}

function MeHomeSkeleton() {
  return <div className="grid gap-4" aria-busy="true" aria-label="טוען"><div className="skeleton h-44 rounded-3xl" /><div className="skeleton h-48 rounded-3xl" /><div className="skeleton h-40 rounded-3xl" /></div>;
}
function ShareButton({ url }: { url: string }) {
  const toast = useToast();
  return <button type="button" className="press h-11 rounded-xl border border-paper-200 bg-white text-[13.5px] inline-flex items-center justify-center gap-1.5 hover:border-brand-300 hover:text-brand-700" onClick={async () => {
    const shareUrl = `${url}${url.includes('?') ? '&' : '?'}src=share`;
    if (navigator.share) await navigator.share({ url: shareUrl }).catch(() => undefined);
    else if (await copyText(shareUrl)) toast.ok('הקישור הועתק'); else toast.err('לא ניתן להעתיק');
  }}><Share2 className="size-4" aria-hidden="true" />שיתוף</button>;
}

function SupportBox({ endpoint = '/api/me/support' }: { endpoint?: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ subject: '', message: '' });
  const toast = useToast();
  const m = useMutation({ mutationFn: () => api.post(endpoint, f), onSuccess: () => { toast.ok('הפנייה נשלחה. נחזור אליך בהקדם'); setOpen(false); setF({ subject: '', message: '' }); }, onError: toast.err });
  return (
    <>
      <Card className="flex items-center justify-between gap-3"><div><div className="font-medium">צריכים עזרה?</div><div className="text-sm text-ink-400">צוות השירות זמין עבורך</div></div><Button variant="secondary" onClick={() => setOpen(true)}>פנייה לשירות</Button></Card>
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
    <a href={href} className="flex items-center justify-between py-3.5 border-b border-paper-100 last:border-0"><div><div className="font-medium">{title}</div><div className="text-xs text-ink-400">{sub}</div></div><span aria-hidden className="text-ink-400">‹</span></a>
  );
  return (
    <div className="grid gap-5 max-w-xl">
      <h1 className="text-2xl font-semibold">עוד</h1>
      <Card className="py-1">
        <Item href="/me/tracking" title="מעקב גלופה" sub="שלבי הייצור וההתקנה" />
        <Item href="/me/subscription" title="מנוי ותשלומים" sub="מסלול, אמצעי תשלום ומסמכים" />
        <Item href="/me/card" title="הכרטיס שלי" sub="עריכה ושיתוף" />
        <Item href="/api/me/privacy-export" title="הורדת המידע שלי" sub="כל מה שנשמר עליך במערכת (קובץ JSON)" />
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
  const [saved, setSaved] = useState<string | null>(null);
  const [imgBusy, setImgBusy] = useState(false);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const c = q.data;
  if (!c.card) return <BasicDetails basic={c.basic} />;
  const card = c.card;
  const name = (card.data as CardData).businessName || (card.data as CardData).fullName;
  const st = c.stats as { scans: number | null; visitsPlaque: number | null; visitsShare: number | null; clicks: number | null } | null;
  const header = (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div><h1 className="text-2xl font-semibold">כרטיס הביקור שלי</h1><p className="text-sm text-ink-500 mt-0.5">עודכן לאחרונה {dateTime(card.updatedAt)} · גרסה <span className="num">{card.version}</span></p></div>
      </div>
      {saved && <Notice tone="green" title="השינויים נשמרו">{saved} <a className="underline font-medium" href={card.isPublic ? card.url : `/c/${card.slug}?preview=1`} target="_blank" rel="noopener">לצפייה בכרטיס</a></Notice>}
      <CardLinkPanel url={card.url} viewHref={card.isPublic ? card.url : `/c/${card.slug}?preview=1`} isPublic={card.isPublic} statusLabel={card.statusLabel} reason={card.visibilityReason} name={name} />
      {st && (st.scans !== null || st.visitsPlaque !== null || st.clicks !== null) && (
        <Section title="פעילות הכרטיס" subtitle="30 הימים האחרונים" actions={<Link to="/me/stats" className="text-sm text-brand-700 underline">לכל הנתונים</Link>}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {st.scans !== null && <Stat label="סריקות גלופה" value={num(st.scans)} />}
            {st.visitsPlaque !== null && <Stat label="כניסות מהגלופה" value={num(st.visitsPlaque)} />}
            {st.visitsShare !== null && <Stat label="כניסות משיתוף" value={num(st.visitsShare)} />}
            {st.clicks !== null && <Stat label="פניות" value={num(st.clicks)} />}
          </div>
        </Section>
      )}
    </>
  );
  return (
    <CardEditor
      key={card.version}
      initial={{ data: card.data as CardData, template: card.template as CardTemplate }}
      editable={c.editable}
      draftKey={DRAFT_KEY}
      icon={home.data?.advertiser.icon}
      imageUrl={home.data?.advertiser.imageUrl}
      hostName={home.data?.subscription?.hostName}
      category={home.data?.advertiser.category}
      header={header}
      phoneHint="שינוי מספר מתבצע באימות קוד, בעמוד המנוי"
      saveLabel={card.isPublic ? 'שמירה ופרסום' : 'שמירה'}
      onSave={async (d) => {
        await api.put('/api/me/card', d);
        const msg = card.isPublic ? 'הכרטיס הציבורי עודכן. הקישור הקבוע לא השתנה.' : 'הכרטיס שמור ויפורסם בקישור הקבוע לאחר התקנת הגלופה.';
        toast.ok(card.isPublic ? 'הכרטיס נשמר ופורסם' : 'הכרטיס נשמר');
        setSaved(msg);
        await qc.invalidateQueries({ queryKey: ['me-card'] });
      }}
      imageBusy={imgBusy}
      onImage={async (kind, file, crop) => {
        setImgBusy(true);
        try {
          const fd = new FormData(); fd.append('kind', kind); if (file) fd.append('file', file); if (crop) fd.append('crop', JSON.stringify(crop));
          await api.upload('/api/me/card/image', fd);
          await qc.invalidateQueries();
        } finally { setImgBusy(false); }
      }}
      improve={(description) => api.post<any>('/api/me/card/improve', { description })}
    />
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
  if (!t) return <Card><div className="text-center py-8 text-ink-400">אין מנוי פעיל</div></Card>;
  const firstOpen = t.steps.findIndex((s: any) => !s.done);
  return (
    <div className="grid gap-5 max-w-xl">
      <h1 className="text-2xl font-semibold">מעקב גלופה</h1>
      <Card>
        <div className="grid grid-cols-2 gap-3 text-sm mb-5">
          <div><div className="text-ink-400">מספר הזמנה</div><div className="font-medium num">{t.orderId ?? '—'}</div></div>
          <div><div className="text-ink-400">בית העסק</div><div className="font-medium">{t.hostName ?? '—'}</div></div>
          <div><div className="text-ink-400">סטטוס</div><div className="font-medium">{firstOpen === -1 ? 'פעילה' : t.steps[firstOpen]?.label}</div></div>
          <div><div className="text-ink-400">מועד התקנה משוער</div><div className="font-medium">{t.expectedInstallDate ? date(t.expectedInstallDate) : `סבב ${date(t.nextBatch)}`}</div></div>
        </div>
        {t.delayed && <Notice tone="amber" className="mb-4">ההתקנה מתעכבת. צוות התפעול עדכן מועד חדש בהקדם.</Notice>}
        <ol className="relative border-s-2 border-paper-200 ms-3 grid gap-5">
          {t.steps.map((s: any, i: number) => (
            <li key={s.key} className="ms-6">
              <span className={cx('absolute -start-[11px] size-5 rounded-full grid place-items-center ring-4 ring-white text-[10px]', s.done ? 'bg-brand-600 text-white' : i === firstOpen ? 'bg-amber-400' : 'bg-paper-300')}>{s.done ? '✓' : ''}</span>
              <div className={cx('font-medium flex items-center gap-2', !s.done && 'text-ink-400')}>{s.label}{t.delayed && i === firstOpen && <Badge tone="amber">מתעכב</Badge>}</div>
              {s.date && <div className="text-xs text-ink-400">{date(s.date)}</div>}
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
  const meSeries: Series[] = [{ key: "scans", name: "סריקות", color: C.s1, fmt: num, kind: "line" }, ...(s.series[0]?.visits !== undefined ? [{ key: "visits", name: "כניסות", color: C.s2, fmt: num, kind: "line" as const }] : [])];
  const clicks = s.totals.clicksByChannel as Record<string, number> | undefined;
  const CH: Record<string, string> = { WHATSAPP: 'וואטסאפ', PHONE: 'חיוג', EMAIL: 'דוא״ל', WEBSITE: 'אתר', FACEBOOK: 'פייסבוק', INSTAGRAM: 'אינסטגרם', LINKEDIN: 'לינקדאין', VCARD: 'שמירת איש קשר', SHARE: 'שיתוף' };
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">נתונים</h1>
        <div role="group" aria-label="טווח זמן" className="inline-flex rounded-xl bg-white border border-paper-200 p-1 text-sm">
          {([[7, '7 ימים'], [30, '30 ימים'], [90, '3 חודשים'], ['custom', 'מותאם']] as const).map(([k, l]) => <button key={k} aria-pressed={days === k} onClick={() => setDays(k)} className={cx('px-3 h-8 rounded-lg transition', days === k ? 'bg-ink-800 text-white' : 'text-ink-500 hover:bg-paper-100')}>{l}</button>)}
        </div>
      </div>
      {days === 'custom' && <Card className="flex flex-wrap items-end gap-3"><Field label="מתאריך"><Input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} className="w-44" /></Field><Field label="עד תאריך"><Input type="date" value={range.to} min={range.from} max={today} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} className="w-44" /></Field><span className="text-xs text-ink-400 pb-2">עד שנה אחת</span></Card>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Stat label="סריקות" value={num(s.totals.scans)} />
        <Stat label="כניסות מהגלופה" value={s.totals.visitsFromPlaque !== undefined ? num(s.totals.visitsFromPlaque) : '—'} sub={s.totals.visitsFromPlaque === undefined ? 'במסלול פלוס' : undefined} />
        <Stat label="כניסות משיתוף" value={s.totals.visitsFromShare !== undefined ? num(s.totals.visitsFromShare) : '—'} sub={s.totals.visitsFromShare === undefined ? 'במסלול פלוס' : undefined} />
      </div>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3"><div className="font-medium">פעילות לאורך זמן</div>
          <div className="flex gap-3 text-xs text-ink-600">{meSeries.map((x) => <span key={x.key} className="flex items-center gap-1.5"><span aria-hidden="true" className="w-3.5 h-[3px] rounded-full" style={{ background: x.color }} />{x.name}</span>)}</div></div>
        <div className="h-64 -mx-2" dir="ltr">
          <ResponsiveContainer>
            <AreaChart data={s.series} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} minTickGap={20} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} width={28} />
              <Tooltip cursor={{ stroke: '#c4cad8', strokeDasharray: '3 3' }} content={<ChartTip series={meSeries} />} />
              <Area type="monotone" dataKey="scans" name="סריקות" stroke={C.s1} strokeWidth={2} fill={C.s1} fillOpacity={0.08} activeDot={{ r: 4.5, stroke: '#fff', strokeWidth: 2 }} />
              {s.series[0]?.visits !== undefined && <Area type="monotone" dataKey="visits" name="כניסות" stroke={C.s2} strokeWidth={2} fill="transparent" activeDot={{ r: 4.5, stroke: '#fff', strokeWidth: 2 }} />}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>
      {s.totals.visitsFromPlaque !== undefined && (
        <Card>
          <div className="font-medium mb-3">לפי מקור</div>
          <div className="grid gap-2 text-sm">
            {([['סריקות הגלופה', s.totals.scans], ['כניסות לכרטיס מהגלופה', s.totals.visitsFromPlaque], ['כניסות משיתוף עצמי וקישור ישיר', s.totals.visitsFromShare], ['שמירות איש קשר (vCard)', clicks?.VCARD ?? 0]] as [string, number][]).map(([l, v]) => <div key={l} className="flex justify-between py-1.5 border-b border-paper-100 last:border-0"><span className="text-ink-500">{l}</span><span className="num font-medium">{num(v)}</span></div>)}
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
                return <div key={k} className="flex items-center gap-3 text-sm"><span className="w-28 text-ink-500">{CH[k] ?? k}</span><div className="flex-1 h-2.5 bg-paper-100 rounded-full overflow-hidden"><div className="h-full bg-brand-600 rounded-full" style={{ width: `${(v / max) * 100}%` }} /></div><span className="num w-10 text-left">{v}</span></div>;
              })}
            </div>
          ) : <div className="text-sm text-ink-400">אין לחיצות בתקופה זו</div>}
        </Card>
      )}
      <p className="text-xs text-ink-400">{s.disclaimer}{s.updatedAt && ` · עודכן ${date(s.updatedAt)}`}</p>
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
  if (!s) return <Card><div className="text-center py-8 text-ink-400">אין מנוי</div></Card>;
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
          {s.upgrades.map((p: any) => <div key={p.id} className="flex items-center justify-between"><div><div className="font-medium">{p.name}</div><div className="text-sm text-ink-400">{ils(p.monthlyPrice)} לחודש · כרטיס ביקור דיגיטלי ונתונים מלאים</div></div><Button variant="teal" loading={upgrade.isPending} onClick={() => upgrade.mutate(p.id)}>שדרוג</Button></div>)}
        </Section>
      )}
      <Section title="היסטוריית תשלומים">
        <Table rows={s.payments} cols={[
          { key: 'date', label: 'תאריך', render: (p: any) => date(p.date) },
          { key: 'kind', label: 'סוג', render: (p: any) => PAYMENT_KIND[p.kind] ?? p.kind },
          { key: 'amount', label: 'סכום', render: (p: any) => <span className="num">{ils(p.amount)}</span> },
          { key: 'status', label: 'סטטוס', render: (p: any) => <StatusBadge map={PAYMENT} value={p.status} /> },
          { key: 'docs', label: 'מסמך', render: (p: any) => p.documents.map((d: any) => <a key={d.id} href={`/api/me/documents/${d.id}`} target="_blank" className="text-brand-700 underline num me-2">{d.number}</a>) },
        ]} />
      </Section>
      <Section title="הגדרות חשבון">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setPhoneOpen(true)}>שינוי מספר טלפון</Button>
          {!s.cancelRequested ? <Button variant="ghost" className="text-red-600" onClick={() => setCancel(true)}>בקשה לביטול מנוי</Button> : <Badge tone="amber">בקשת ביטול בטיפול</Badge>}
        </div>
      </Section>
      <Modal open={cancel} onClose={() => setCancel(false)} title="בקשה לביטול מנוי" footer={<><Button variant="danger" loading={cancelM.isPending} onClick={() => cancelM.mutate()}>שליחת בקשה</Button><Button variant="ghost" onClick={() => setCancel(false)}>חזרה</Button></>}>
        <p className="text-sm text-ink-500 mb-3">נציג יחזור אליך לטיפול בבקשה. המנוי נשאר פעיל עד לסיום הטיפול.</p>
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
  const money = (v: number | 'UPDATING') => (v === 'UPDATING' ? <span className="text-base text-ink-400">מתעדכן…</span> : ils(v));
  const tiles: [LucideIcon, string, ReactNode, ReactNode?][] = d ? [
    [QrCode, 'גלופות פעילות', <CountUp value={d.activeSubscriptions} format={num} />],
    [Wrench, 'ממתינות להתקנה', <CountUp value={d.pendingInstallation} format={num} />, d.installations[0] ? `התקנה הבאה: ${date(d.installations[0].date)}` : undefined],
    [TrendingUp, 'הכנסה צפויה החודש', money(d.expectedIncomeThisMonth)],
    [Wallet, 'צבור לתשלום', money(d.accrued), `מועד התשלום הבא: ${date(d.nextPaymentDate)}`],
  ] : [];
  return (
    <PortalShell subtitle="אזור אישי · צפייה בלבד" nav={[{ to: '/host', label: 'ראשי', icon: ni(Home) }]}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
        <div className="grid gap-5 page-in">
          <section className="relative overflow-hidden rounded-3xl bg-[radial-gradient(120%_120%_at_100%_0%,#6a5df0_0%,#3a2fa4_42%,#172039_100%)] text-white p-6 sm:p-8 shadow-[0_24px_50px_-24px_rgb(87_73_231/.6)]">
            <div className="absolute inset-0 grid-bg opacity-[.14]" aria-hidden="true" />
            <div className="relative flex items-start gap-4">
              <span className="size-12 sm:size-14 rounded-2xl bg-white/15 ring-1 ring-white/20 grid place-items-center shrink-0"><Store className="size-6 sm:size-7" aria-hidden="true" /></span>
              <div className="min-w-0"><div className="text-white/80 text-[14px]">שלום,</div><h1 className="text-[26px] sm:text-[30px] leading-tight font-semibold tracking-[-0.02em] truncate">{d.businessName}</h1><p className="text-white/80 text-[14px] mt-1.5 leading-6">כאן אפשר לראות את מצב הגלופות וההכנסות שלך. האזור לצפייה בלבד.</p></div>
            </div>
          </section>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 stagger">
            {tiles.map(([I, l, v, sub]) => (
              <div key={l} className="rounded-2xl bg-white border border-paper-200 shadow-card p-4 sm:p-5 lift">
                <div className="flex items-center justify-between gap-2"><span className="text-[13px] sm:text-[14px] font-medium text-ink-600 leading-tight">{l}</span><span className="size-8 rounded-lg bg-brand-100/70 text-brand-600 grid place-items-center shrink-0"><I className="size-4" aria-hidden="true" /></span></div>
                <div className="mt-3 text-[26px] sm:text-[32px] leading-none font-semibold tracking-[-0.03em] num text-ink-900">{v}</div>
                {sub && <div className="mt-2.5 text-[12.5px] text-ink-500">{sub}</div>}
              </div>
            ))}
          </div>
          <div className="grid md:grid-cols-2 gap-5">
            <Section title="התקנות קרובות" subtitle="סבבי ההתקנה המתוכננים בבית העסק שלך">
              {d.installations.length ? <ol className="grid gap-0">{d.installations.map((i: any, k: number) => (
                <li key={i.date} className="relative flex items-center gap-3 py-2.5">
                  {k < d.installations.length - 1 && <span aria-hidden="true" className="absolute start-[15px] top-9 bottom-0 w-px bg-paper-300" />}
                  <span className="size-8 rounded-full bg-brand-100 text-brand-700 grid place-items-center shrink-0"><CalendarDays className="size-4" aria-hidden="true" /></span>
                  <span className="flex-1 text-[14px] font-medium text-ink-900">{date(i.date)}</span><span className="num text-[13.5px] text-ink-600">{i.plaques} גלופות</span>
                </li>))}</ol> : <EmptyLine icon={CalendarDays} text="אין התקנות מתוכננות" />}
            </Section>
            <Section title="היסטוריית תשלומים" subtitle="תשלומים שהועברו אליך">
              {d.payments.length ? d.payments.map((p: any, i: number) => <div key={i} className="flex items-center justify-between py-2.5 border-b border-paper-100 last:border-0 text-[14px]"><span className="inline-flex items-center gap-2.5"><span className="size-8 rounded-lg bg-success-50 text-success-700 grid place-items-center"><Check className="size-4" aria-hidden="true" /></span>{date(p.date)}</span><span className="num font-semibold text-ink-900">{ils(p.amount)}</span></div>) : <EmptyLine icon={Wallet} text="טרם בוצעו תשלומים" />}
            </Section>
          </div>
          <p className="text-[12.5px] text-ink-500">ההכנסה מחושבת מחיובים שנגבו בפועל. פרטי המפרסמים והמחירים אינם מוצגים באזור זה.</p>
          <Card className="text-[14px] text-ink-600 flex items-center gap-3"><span className="size-9 rounded-xl bg-brand-100/70 text-brand-600 grid place-items-center shrink-0"><Headset className="size-[18px]" aria-hidden="true" /></span><span>שירות לקוחות: <a className="num text-brand-700 underline" href={`tel:${d.support.phone}`}>{d.support.phone}</a> · {d.support.hours}</span></Card>
          <SupportBox endpoint="/api/host/support" />
        </div>
      )}
    </PortalShell>
  );
}
