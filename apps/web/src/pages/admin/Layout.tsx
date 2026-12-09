// Control-center shell: light collapsible sidebar (Lucide icons), ⌘K command palette, breadcrumbs, permission-aware navigation, staff login + 2FA.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, setCsrf } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useIsSandbox, useEnvInfo } from '../../lib/env';
import { Button, Card, ErrorBoundary, Field, Input, Loading, Logo, Notice, SandboxRibbon, cx, useToast } from '../../ui/kit';
import {
  Banknote, Bell as BellIcon, ChevronLeft, ClipboardCheck, CornerDownLeft, FileSearch, History, IdCard, Inbox, LayoutDashboard, LayoutGrid, LogOut, Mail, Menu,
  MessagesSquare, Package, PanelRightClose, PanelRightOpen, Plug, QrCode, Search, Settings, Sparkles, Store, UserCog, Users, Wallet, Wrench, type LucideIcon,
} from 'lucide-react';
import { dateTime } from '../../lib/format';
import { SimpleShell } from '../public/Public';

const ico = (I: LucideIcon) => <I className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />;
export const NAV: { to: string; label: string; perm: string[]; icon: ReactNode; Icon: LucideIcon; group?: string }[] = ([
  { to: '/admin', label: 'לוח בקרה', perm: ['dashboard.finance', 'dashboard.ops'], Icon: LayoutDashboard },
  { to: '/admin/work', label: 'התראות ומשימות', perm: ['alerts.read'], Icon: Inbox },
  { to: '/admin/hosts', label: 'מארחים', perm: ['hosts.read'], Icon: Store, group: 'רשת' },
  { to: '/admin/advertisers', label: 'מפרסמים', perm: ['advertisers.read'], Icon: Users },
  { to: '/admin/cards', label: 'כרטיסי ביקור', perm: ['advertisers.read'], Icon: IdCard },
  { to: '/admin/gallery', label: 'גלריית כרטיסים', perm: ['advertisers.read'], Icon: LayoutGrid },
  { to: '/admin/requests', label: 'בקשות הצטרפות', perm: ['advertisers.read'], Icon: ClipboardCheck },
  { to: '/admin/plaques', label: 'גלופות ו-QR', perm: ['plaques.read'], Icon: QrCode, group: 'תפעול' },
  { to: '/admin/inventory', label: 'מלאי וייצור', perm: ['plaques.read'], Icon: Package },
  { to: '/admin/installations', label: 'התקנות', perm: ['installations.read'], Icon: Wrench },
  { to: '/admin/catalog', label: 'קטלוג ו-AI', perm: ['catalog.read'], Icon: Sparkles },
  { to: '/admin/finance', label: 'כספים', perm: ['finance.read'], Icon: Wallet, group: 'כספים' },
  { to: '/admin/payouts', label: 'תשלומים למארחים', perm: ['finance.read'], Icon: Banknote },
  { to: '/admin/messages', label: 'תקשורת', perm: ['messages.read'], Icon: MessagesSquare, group: 'מערכת' },
  { to: '/admin/settings', label: 'הגדרות ומסלולים', perm: ['settings.write'], Icon: Settings },
  { to: '/admin/users', label: 'משתמשים והרשאות', perm: ['users.manage'], Icon: UserCog },
  { to: '/admin/providers', label: 'ספקים חיצוניים', perm: ['settings.write'], Icon: Plug },
  { to: '/admin/audit', label: 'יומן שינויים', perm: ['audit.read'], Icon: History },
] as const).map((n) => ({ ...n, perm: [...n.perm], icon: ico(n.Icon) }));

const COLLAPSE_KEY = 'tm.sidebar.collapsed';

export function AdminLayout() {
  const { me, loading, can, logout } = useAuth();
  const sandbox = useIsSandbox();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => typeof localStorage !== 'undefined' && localStorage.getItem(COLLAPSE_KEY) === '1');
  const [palette, setPalette] = useState(false);
  const loc = useLocation();
  const alerts = useQuery({ queryKey: ['bell'], queryFn: () => api.get<{ alerts: any[] }>('/api/admin/alerts?status=OPEN'), enabled: !!me && me.kind === 'STAFF' && me.permissions.includes('alerts.read') && (!me.requires2fa || !!me.mfaPassed), refetchInterval: 60_000 });
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch { /* private mode */ } }, [collapsed]);
  // ⌘K / Ctrl+K opens the command palette from anywhere.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((v) => !v); } };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, []);
  if (loading) return <Loading variant="page" />;
  if (!me || me.kind !== 'STAFF') return <Navigate to="/staff" replace />;
  if (me.requires2fa && !me.mfaPassed) return <Navigate to="/staff?step=2fa" replace />;
  if (me.permissions.includes('installations.own') && me.permissions.length <= 1) return <Navigate to="/installer" replace />;
  const items = NAV.filter((n) => n.perm.some(can));
  const openAlerts = alerts.data?.alerts.length ?? 0;
  const current = [...items].sort((a, b) => b.to.length - a.to.length).find((n) => loc.pathname === n.to || loc.pathname.startsWith(n.to + '/'));
  const isDetail = !!current && loc.pathname !== current.to;
  const side = (mini: boolean) => (
    <aside className={cx('bg-white border-e border-paper-200 shrink-0 flex flex-col h-full transition-[width] duration-300 ease-[var(--ease-out)]', mini ? 'w-[68px]' : 'w-[252px]')} aria-label="ניווט ראשי">
      <div className={cx('h-16 flex items-center gap-2.5 border-b border-paper-200/70', mini ? 'justify-center px-2' : 'px-4')}>
        {mini ? <Logo className="[&>span:last-child]:hidden" /> : <><Logo /><span className="text-[11px] font-medium text-brand-700 bg-brand-100 rounded-md px-1.5 py-px">Admin</span></>}
      </div>
      <nav className={cx('flex-1 overflow-y-auto overflow-x-hidden pb-4 pt-2', mini ? 'px-2' : 'px-3')}>
        {items.map((n) => (
          <div key={n.to}>
            {n.group && (mini ? <div className="mx-2 my-3 h-px bg-paper-200" aria-hidden="true" /> : <div className="text-[11px] font-medium uppercase tracking-wider text-ink-400 px-2.5 pt-5 pb-1.5">{n.group}</div>)}
            <NavLink to={n.to} end={n.to === '/admin'} title={mini ? n.label : undefined}
              className={({ isActive }) => cx('press group relative flex items-center gap-2.5 h-9 rounded-lg text-[13.5px] my-px', mini ? 'justify-center' : 'px-2.5', isActive ? 'bg-brand-100/70 text-brand-700 font-medium' : 'text-ink-500 hover:text-ink-900 hover:bg-ink-100/70')}>
              {({ isActive }) => <>
                {isActive && <span className="absolute -start-3 top-2 bottom-2 w-[3px] rounded-e-full bg-brand-600" aria-hidden="true" />}
                <span className={cx('transition-colors', isActive ? 'text-brand-600' : 'text-ink-400 group-hover:text-ink-700')}>{n.icon}</span>
                <span className={cx('flex-1 truncate', mini && 'sr-only')}>{n.label}</span>
                {n.to === '/admin/work' && openAlerts > 0 && <span className={cx('num rounded-full bg-brand-600 text-white text-[10.5px] font-semibold grid place-items-center', mini ? 'absolute top-1 end-1 size-2 text-[0px]' : 'min-w-5 h-[18px] px-1.5')}>{openAlerts > 99 ? '99+' : openAlerts}</span>}
              </>}
            </NavLink>
          </div>
        ))}
      </nav>
      <div className={cx('border-t border-paper-200/70 p-3 grid gap-2', mini && 'px-2')}>
        {!mini && <div className="rounded-lg bg-paper-100 px-3 py-2 text-[12px] text-ink-500 flex items-center gap-2"><span className={cx('size-2 rounded-full ring-4', sandbox ? 'bg-warning-600 ring-warning-600/15' : 'bg-success-600 ring-success-600/15')} aria-hidden="true" />{sandbox ? 'סביבת בדיקה · ספקים מדומים' : 'סביבת ייצור'}</div>}
        <button onClick={() => setCollapsed(!mini)} className="press hidden lg:flex items-center gap-2 h-8 px-2.5 rounded-lg text-[12.5px] text-ink-400 hover:text-ink-800 hover:bg-ink-100/70 justify-center" aria-label={mini ? 'הרחבת תפריט הצד' : 'כיווץ תפריט הצד'} aria-expanded={!mini}>
          {mini ? <PanelRightOpen className="size-4" aria-hidden="true" /> : <><PanelRightClose className="size-4" aria-hidden="true" /><span className="flex-1 text-right">כיווץ תפריט הצד</span></>}
        </button>
      </div>
    </aside>
  );
  return (
    <div className="h-dvh flex flex-col bg-paper-100">
      {sandbox && <SandboxRibbon />}
      <div className="flex-1 flex min-h-0">
        <div className="hidden lg:block">{side(collapsed)}</div>
        {open && <div className="lg:hidden fixed inset-0 z-50 flex fade"><div className="h-full shadow-pop rise">{side(false)}</div><button aria-label="סגירת התפריט" className="flex-1 bg-ink-900/30 backdrop-blur-[2px]" onClick={() => setOpen(false)} /></div>}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 bg-white/80 backdrop-blur-md border-b border-paper-200 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 lg:px-8 shrink-0 sticky top-0 z-20">
            <button className="press lg:hidden size-9 grid place-items-center rounded-lg hover:bg-ink-100 text-ink-700" onClick={() => setOpen(true)} aria-label="תפריט" aria-expanded={open}><Menu className="size-5" aria-hidden="true" /></button>
            {current && (
              <nav aria-label="נתיב" className="hidden md:flex items-center gap-1 text-[13px] text-ink-400 shrink-0 me-2">
                <Link to="/admin" className="hover:text-ink-800 transition-colors">מרכז שליטה</Link><ChevronLeft className="size-3.5 text-ink-300" aria-hidden="true" />
                {isDetail ? <><Link to={current.to} className="hover:text-ink-800 transition-colors">{current.label}</Link><ChevronLeft className="size-3.5 text-ink-300" aria-hidden="true" /><span className="text-ink-800 font-medium" aria-current="page">פרטים</span></> : <span className="text-ink-800 font-medium" aria-current="page">{current.label}</span>}
              </nav>
            )}
            <div className="flex-1" />
            <button onClick={() => setPalette(true)} className="press group flex items-center gap-2 h-9 w-full max-w-[300px] min-w-0 rounded-lg border border-paper-200 bg-paper-50 hover:bg-white hover:border-ink-300 ps-3 pe-1.5 text-[13px] text-ink-400 transition">
              <Search className="size-4 shrink-0" aria-hidden="true" /><span className="flex-1 text-right truncate">חיפוש או פקודה…</span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 h-6 px-1.5 rounded-md border border-paper-200 bg-white text-[11px] text-ink-400 font-sans ltr" aria-hidden="true">Ctrl K</kbd>
            </button>
            {me.permissions.includes('alerts.read') && <Bell alerts={alerts.data?.alerts ?? []} />}
            <ProfileMenu name={me.name ?? ""} role={me.role ?? ""} onLogout={logout} />
          </header>
          <main className="flex-1 overflow-y-auto" id="main"><div className="max-w-[1360px] mx-auto px-4 lg:px-10 py-7 lg:py-9 page-in" key={loc.pathname}><ErrorBoundary resetKey={loc.pathname}><Outlet /></ErrorBoundary></div></main>
        </div>
      </div>
      {palette && <CommandPalette items={items} onClose={() => setPalette(false)} onLogout={logout} />}
    </div>
  );
}

/** ⌘K command palette: jump to any screen, search records (server search), quick actions. Keyboard-first, accessible combobox. */
function CommandPalette({ items, onClose, onLogout }: { items: typeof NAV; onClose: () => void; onLogout: () => void }) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const nav = useNavigate();
  const inp = useRef<HTMLInputElement>(null);
  const term = q.trim();
  const r = useQuery({ queryKey: ['search', term], queryFn: () => api.get<{ results: any[] }>(`/api/admin/search?q=${encodeURIComponent(term)}`), enabled: term.length >= 2 });
  type Row = { key: string; label: string; hint?: string; icon: ReactNode; group: string; run: () => void };
  const screens: Row[] = items.filter((n) => !term || n.label.includes(term)).map((n) => ({ key: n.to, label: n.label, hint: n.group, icon: n.icon, group: 'מסכים', run: () => nav(n.to) }));
  const records: Row[] = (r.data?.results ?? []).map((x) => ({ key: x.type + x.id, label: x.title, hint: `${x.type}${x.subtitle ? ' · ' + x.subtitle : ''}`, icon: ico(FileSearch), group: 'רשומות', run: () => nav(x.href) }));
  const actions: Row[] = [
    { key: 'inbox', label: 'תיבת הודעות מדומה (Sandbox)', icon: ico(Mail), group: 'פעולות', run: () => window.open('/sandbox/inbox', '_blank') },
    { key: 'logout', label: 'יציאה מהמערכת', icon: ico(LogOut), group: 'פעולות', run: onLogout },
  ].filter((a) => !term || a.label.includes(term));
  const rows = [...records, ...screens, ...actions];
  useEffect(() => setHi(0), [term]);
  useEffect(() => { inp.current?.focus(); }, []);
  const go = (row?: Row) => { if (!row) return; onClose(); row.run(); };
  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center pt-[12vh] px-4" role="dialog" aria-modal="true" aria-label="לוח פקודות">
      <div className="absolute inset-0 bg-ink-900/35 backdrop-blur-[3px] fade" onClick={onClose} />
      <div className="relative w-full max-w-xl bg-white rounded-2xl shadow-pop overflow-hidden scale-in">
        <div className="flex items-center gap-3 px-4 h-14 border-b border-paper-200">
          <Search className="size-[18px] text-ink-400" aria-hidden="true" />
          <input ref={inp} value={q} onChange={(e) => setQ(e.target.value)} role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant={rows[hi] ? `cmdk-${hi}` : undefined} aria-label="חיפוש מסך, רשומה או פעולה"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, rows.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); go(rows[hi]); }
              else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
            }}
            placeholder="חפשו מפרסם, מארח, טלפון, קוד גלופה או מסך…" className="no-ring flex-1 h-full bg-transparent outline-none focus-visible:outline-none text-[15px] placeholder:text-ink-400" />
          {r.isFetching && <span className="size-4 rounded-full border-2 border-brand-200 border-t-brand-600 animate-spin" aria-label="מחפש" />}
          <kbd className="h-6 px-1.5 rounded-md border border-paper-200 text-[11px] text-ink-400 grid place-items-center font-sans" aria-hidden="true">Esc</kbd>
        </div>
        <ul id="cmdk-list" role="listbox" className="max-h-[52vh] overflow-y-auto p-2">
          {rows.map((row, i) => {
            const head = row.group !== lastGroup ? (lastGroup = row.group) : null;
            return (
              <li key={row.key} role="presentation">
                {head && <div className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-ink-400">{head}</div>}
                <button id={`cmdk-${i}`} role="option" aria-selected={i === hi} onMouseMove={() => setHi(i)} onClick={() => go(row)}
                  className={cx('w-full flex items-center gap-3 h-10 px-2.5 rounded-lg text-right text-[14px] transition-colors', i === hi ? 'bg-brand-100/70 text-brand-800' : 'text-ink-700')}>
                  <span className={i === hi ? 'text-brand-600' : 'text-ink-400'}>{row.icon}</span>
                  <span className="truncate font-medium">{row.label}</span>
                  {row.hint && <span className="text-[12px] text-ink-400 truncate">{row.hint}</span>}
                  {i === hi && <CornerDownLeft className="size-3.5 ms-auto text-brand-500 shrink-0" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
          {!rows.length && <li className="py-10 text-center text-sm text-ink-400">{term.length >= 2 && r.isFetching ? 'מחפש…' : 'לא נמצאו תוצאות'}</li>}
        </ul>
        <div className="flex items-center gap-4 px-4 h-10 border-t border-paper-200 bg-paper-50 text-[11.5px] text-ink-400">
          <span><kbd className="font-sans">↑↓</kbd> ניווט</span><span><kbd className="font-sans">Enter</kbd> פתיחה</span><span className="ms-auto ltr">Ctrl / ⌘ K</span>
        </div>
      </div>
    </div>
  );
}

/** Closes a popover on outside click and Escape, and returns focus to its trigger. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector<HTMLElement>('button')?.focus(); } };
    document.addEventListener('mousedown', click); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);
  return { open, setOpen, ref };
}

const ENTITY_HREF: Record<string, string> = { Advertiser: '/admin/advertisers/', Host: '/admin/hosts/', Plaque: '/admin/plaques/', Category: '/admin/catalog/', DigitalCard: '/admin/cards/' };
const SEV: Record<string, string> = { CRITICAL: 'bg-danger-600', WARNING: 'bg-warning-600', INFO: 'bg-brand-500' };
function Bell({ alerts }: { alerts: any[] }) {
  const p = usePopover();
  const n = alerts.length;
  return (
    <div className="relative" ref={p.ref}>
      <button onClick={() => p.setOpen(!p.open)} aria-expanded={p.open} aria-haspopup="true" className="press relative size-9 grid place-items-center rounded-md hover:bg-ink-100 text-ink-500 hover:text-ink-800">
        <span className="sr-only">{n ? 'התראות פתוחות:' : 'התראות: אין התראות פתוחות'}</span>
        <BellIcon className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        {n > 0 && <span className="absolute -top-0.5 -end-0.5 min-w-4 h-4 px-1 rounded-full bg-danger-600 ring-2 ring-white text-white text-[10px] font-semibold grid place-items-center num">{n > 99 ? '99+' : n}</span>}
      </button>
      {p.open && (
        <div className="absolute top-11 end-0 w-[min(92vw,380px)] bg-white rounded-xl shadow-pop z-40 pop overflow-hidden" role="dialog" aria-label="התראות פתוחות">
          <div className="px-4 py-3 border-b border-paper-200 flex items-center justify-between"><span className="font-semibold text-sm">התראות פתוחות</span><Link to="/admin/work" onClick={() => p.setOpen(false)} className="text-[12px] text-ink-500 hover:text-ink-900">לכל ההתראות ←</Link></div>
          <ul className="max-h-96 overflow-y-auto">
            {alerts.slice(0, 8).map((a) => {
              const href = a.entityType && a.entityId && ENTITY_HREF[a.entityType] ? ENTITY_HREF[a.entityType] + a.entityId : '/admin/work';
              return (
                <li key={a.id}>
                  <Link to={href} onClick={() => p.setOpen(false)} className="flex gap-3 px-4 py-3 hover:bg-paper-50 border-b border-paper-100 last:border-0">
                    <span className={cx('mt-1.5 size-2 rounded-full shrink-0', SEV[a.severity] ?? 'bg-sky-500')} aria-hidden="true" />
                    <span className="min-w-0"><span className="block text-sm text-ink-800 leading-5">{a.title}</span><span className="block text-xs text-ink-400 mt-0.5 num">{dateTime(a.createdAt)}{a.severity === 'CRITICAL' ? ' · קריטי' : a.severity === 'WARNING' ? ' · אזהרה' : ''}</span></span>
                  </Link>
                </li>
              );
            })}
            {!n && <li className="px-4 py-8 text-center text-sm text-ink-400">אין התראות פתוחות</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

function ProfileMenu({ name, role, onLogout }: { name: string; role: string; onLogout: () => void }) {
  const p = usePopover();
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('');
  return (
    <div className="relative" ref={p.ref}>
      <button onClick={() => p.setOpen(!p.open)} aria-expanded={p.open} aria-haspopup="true" className="press flex items-center gap-2 h-9 ps-1 pe-1 sm:pe-2.5 rounded-md hover:bg-ink-100">
        <span className="sr-only">תפריט משתמש</span>
        <span className="size-7 rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-white text-[11px] font-semibold grid place-items-center ring-2 ring-white shadow-sm">{initials}</span>
        <span className="hidden md:block text-right leading-tight"><span className="block text-sm text-ink-800 font-medium max-w-36 truncate">{name}</span><span className="block text-[11px] text-ink-400">{role}</span></span>
      </button>
      {p.open && (
        <div className="absolute top-11 end-0 w-60 bg-white rounded-xl shadow-pop z-40 pop py-1.5" role="menu">
          <div className="px-4 py-2.5 border-b border-paper-100"><div className="text-sm font-medium truncate">{name}</div><div className="text-xs text-ink-400">{role}</div></div>
          <Link role="menuitem" to="/sandbox/inbox" target="_blank" className="block mx-1.5 px-2.5 py-2 rounded-md text-[13.5px] hover:bg-ink-100/70">תיבת הודעות (Sandbox)</Link>
          <button role="menuitem" onClick={onLogout} className="block w-[calc(100%-12px)] mx-1.5 text-right px-2.5 py-2 rounded-md text-[13.5px] text-danger-600 hover:bg-danger-50">יציאה</button>
        </div>
      )}
    </div>
  );
}

/** Staff sign-in: email + password, then TOTP (setup with QR on first login). */
export function StaffLogin() {
  const { me, refresh } = useAuth();
  const env = useEnvInfo();
  const nav = useNavigate();
  const toast = useToast();
  const [f, setF] = useState({ email: '', password: '' });
  const [captcha, setCaptcha] = useState<{ question: string; token: string } | null>(null);
  const [answer, setAnswer] = useState('');
  const [mfa, setMfa] = useState<'VERIFY' | 'SETUP' | null>(null);
  const [setup, setSetup] = useState<{ qrSvg: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [demoCode, setDemoCode] = useState<string | null>(null);
  useEffect(() => { if (me?.kind === 'STAFF') { if (me.mfaPassed || !me.requires2fa) nav('/admin', { replace: true }); else setMfa(me.totpEnabled ? 'VERIFY' : 'SETUP'); } }, [me, nav]);
  useEffect(() => {
    if (mfa === 'SETUP' && !setup) api.post<any>('/api/auth/staff/2fa/setup').then(setSetup).catch(toast.err);
    if (mfa === 'VERIFY') api.get<{ code: string }>('/api/auth/staff/2fa/demo-code').then((r) => setDemoCode(r.code)).catch(() => setDemoCode(null));
  }, [mfa]); // eslint-disable-line
  const login = useMutation({
    mutationFn: () => api.post<any>('/api/auth/staff/login', { ...f, captchaToken: captcha?.token, captchaAnswer: answer }),
    onSuccess: async (r) => { setCsrf(r.csrf); if (r.mfa === 'NONE') { await refresh(); nav('/admin'); } else setMfa(r.mfa); },
    onError: (e: any) => { if (e.status === 428) setCaptcha(e.body.captcha); else toast.err(e); },
  });
  const verify = useMutation({ mutationFn: () => api.post('/api/auth/staff/2fa/verify', { code }), onSuccess: async () => { await refresh(); nav('/admin'); }, onError: toast.err });
  return (
    <SimpleShell brand={{ title: 'מרכז השליטה של הרשת', text: 'מארחים, מפרסמים, גלופות, התקנות וכספים – עם הרשאות לפי תפקיד, אימות דו-שלבי ויומן שינויים מלא.' }}>
      <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em]">כניסת צוות</h1>
      <p className="text-ink-500 mt-2 mb-7">מרכז השליטה של Trust Match</p>
      {!mfa ? (
        <form onSubmit={(e) => { e.preventDefault(); login.mutate(); }}><Card className="grid gap-4">
          <Field label="דוא״ל"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="ltr text-right" autoComplete="username" /></Field>
          <Field label="סיסמה"><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="ltr text-right" autoComplete="current-password" /></Field>
          {captcha && <Field label={captcha.question}><Input value={answer} onChange={(e) => setAnswer(e.target.value)} /></Field>}
          <Button type="submit" size="lg" loading={login.isPending}>המשך</Button>
        </Card></form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) verify.mutate(); }}><Card className="grid gap-4">
          <div className="font-medium">{mfa === 'SETUP' ? 'הגדרת אימות דו-שלבי' : 'אימות דו-שלבי'}</div>
          {mfa === 'SETUP' && setup && (
            <div className="text-center">
              <p className="text-sm text-ink-500 mb-3">סרקו את הקוד באפליקציית אימות (Google Authenticator / Microsoft Authenticator) והזינו את הקוד שמופיע בה.</p>
              <div className="mx-auto w-44 bg-white p-2 rounded-xl border border-paper-200" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
              <div className="text-xs text-ink-400 mt-2 ltr break-all">{setup.secret}</div>
            </div>
          )}
          <Field label="קוד בן 6 ספרות"><Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" className="text-center text-xl tracking-[0.4em] num h-12" autoFocus /></Field>
          <Button type="submit" size="lg" loading={verify.isPending} disabled={code.length < 6}>כניסה</Button>
          {demoCode && <Notice tone="amber" title="חשבון דמו (סביבת Preview)">הקוד הנוכחי: <button type="button" className="num font-semibold underline" onClick={() => setCode(demoCode)}>{demoCode}</button></Notice>}
        </Card></form>
      )}
      {env.data?.env !== 'production' && !mfa && (
        <Notice tone="sand" className="mt-4" title="חשבונות דמו לסביבת ה-Preview">
          <div className="text-xs leading-6">
            {['admin', 'ops', 'installer', 'service', 'finance'].map((u) => <button type="button" key={u} className="block ltr text-right underline-offset-2 hover:underline" onClick={() => setF({ email: `${u}@demo.trustmatch.test`, password: 'Demo-Preview-2026' })}>{u}@demo.trustmatch.test</button>)}
            סיסמה: <span className="ltr num">Demo-Preview-2026</span> · לחיצה על חשבון ממלאת את הפרטים
          </div>
        </Notice>
      )}
    </SimpleShell>
  );
}
