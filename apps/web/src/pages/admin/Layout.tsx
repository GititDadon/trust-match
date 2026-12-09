// Control-center shell: right-side navy sidebar (per spec mockups), global search, permission-aware navigation, staff login + 2FA.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, setCsrf } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useIsSandbox, useEnvInfo } from '../../lib/env';
import { Badge, Button, Card, ErrorBoundary, Field, Input, Loading, Logo, Notice, SandboxRibbon, cx, useToast } from '../../ui/kit';
import { dateTime } from '../../lib/format';
import { SimpleShell } from '../public/Public';

const ic = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0"><path d={d} /></svg>;
export const NAV: { to: string; label: string; perm: string[]; icon: ReactNode; group?: string }[] = [
  { to: '/admin', label: 'לוח בקרה', perm: ['dashboard.finance', 'dashboard.ops'], icon: ic('M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 4v4h6V4z') },
  { to: '/admin/work', label: 'התראות ומשימות', perm: ['alerts.read'], icon: ic('M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0') },
  { to: '/admin/hosts', label: 'מארחים', perm: ['hosts.read'], icon: ic('M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6'), group: 'רשת' },
  { to: '/admin/advertisers', label: 'מפרסמים', perm: ['advertisers.read'], icon: ic('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8') },
  { to: '/admin/cards', label: 'כרטיסי ביקור', perm: ['advertisers.read'], icon: ic('M3 5h18v14H3zM7 9h4M7 13h6M15 9h2v4h-2z') },
  { to: '/admin/gallery', label: 'גלריית כרטיסים', perm: ['advertisers.read'], icon: ic('M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM15 15h3v3h-3z') },
  { to: '/admin/requests', label: 'בקשות הצטרפות', perm: ['advertisers.read'], icon: ic('M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11') },
  { to: '/admin/plaques', label: 'גלופות ו-QR', perm: ['plaques.read'], icon: ic('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3'), group: 'תפעול' },
  { to: '/admin/inventory', label: 'מלאי וייצור', perm: ['plaques.read'], icon: ic('M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8') },
  { to: '/admin/installations', label: 'התקנות', perm: ['installations.read'], icon: ic('M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z') },
  { to: '/admin/catalog', label: 'קטלוג ו-AI', perm: ['catalog.read'], icon: ic('M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4-6.2-4.5-6.2 4.5 2.4-7.4L2 9.4h7.6z') },
  { to: '/admin/finance', label: 'כספים', perm: ['finance.read'], icon: ic('M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'), group: 'כספים' },
  { to: '/admin/payouts', label: 'תשלומים למארחים', perm: ['finance.read'], icon: ic('M2 7h20v12H2zM2 11h20M6 15h4') },
  { to: '/admin/messages', label: 'תקשורת', perm: ['messages.read'], icon: ic('M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'), group: 'מערכת' },
  { to: '/admin/settings', label: 'הגדרות ומסלולים', perm: ['settings.write'], icon: ic('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z') },
  { to: '/admin/users', label: 'משתמשים והרשאות', perm: ['users.manage'], icon: ic('M12 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0') },
  { to: '/admin/providers', label: 'ספקים חיצוניים', perm: ['settings.write'], icon: ic('M4 7h16M4 12h16M4 17h10M18 15l2 2-2 2') },
  { to: '/admin/audit', label: 'יומן שינויים', perm: ['audit.read'], icon: ic('M12 8v4l3 3M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5') },
];

export function AdminLayout() {
  const { me, loading, can, logout } = useAuth();
  const sandbox = useIsSandbox();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const alerts = useQuery({ queryKey: ['bell'], queryFn: () => api.get<{ alerts: any[] }>('/api/admin/alerts?status=OPEN'), enabled: !!me && me.kind === 'STAFF' && me.permissions.includes('alerts.read') && (!me.requires2fa || !!me.mfaPassed), refetchInterval: 60_000 });
  useEffect(() => setOpen(false), [loc.pathname]);
  if (loading) return <Loading variant="page" />;
  if (!me || me.kind !== 'STAFF') return <Navigate to="/staff" replace />;
  if (me.requires2fa && !me.mfaPassed) return <Navigate to="/staff?step=2fa" replace />;
  if (me.permissions.includes('installations.own') && me.permissions.length <= 1) return <Navigate to="/installer" replace />;
  const items = NAV.filter((n) => n.perm.some(can));
  const openAlerts = alerts.data?.alerts.length ?? 0;
  const current = [...items].sort((a, b) => b.to.length - a.to.length).find((n) => loc.pathname === n.to || loc.pathname.startsWith(n.to + '/'));
  const isDetail = !!current && loc.pathname !== current.to;
  const side = (
    <aside className="bg-white border-e border-paper-200 w-[248px] shrink-0 flex flex-col h-full" aria-label="ניווט ראשי">
      <div className="px-4 h-16 flex items-center gap-2.5"><Logo /><span className="text-[11px] font-medium text-brand-700 bg-brand-50 ring-1 ring-brand-200 rounded-md px-1.5 py-px">ניהול</span></div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {items.map((n) => (
          <div key={n.to}>
            {n.group && <div className="text-[11px] font-medium tracking-wide text-ink-400 px-2.5 pt-5 pb-1.5">{n.group}</div>}
            <NavLink to={n.to} end={n.to === '/admin'}
              className={({ isActive }) => cx('press group flex items-center gap-2.5 px-2.5 h-8 rounded-md text-[13.5px]', isActive ? 'bg-ink-800/[.055] text-ink-900 font-medium shadow-[inset_-2px_0_0_var(--color-brand-500)]' : 'text-ink-500 hover:text-ink-900 hover:bg-ink-800/[.035]')}>
              {({ isActive }) => <>
                <span className={cx('transition-colors', isActive ? 'text-ink-800' : 'text-ink-400 group-hover:text-ink-700')}>{n.icon}</span><span className="flex-1">{n.label}</span>
                {n.to === '/admin/work' && openAlerts > 0 && <span className="num min-w-5 h-[18px] px-1.5 rounded-full bg-ink-800 text-white text-[10.5px] font-semibold grid place-items-center">{openAlerts > 99 ? '99+' : openAlerts}</span>}
              </>}
            </NavLink>
          </div>
        ))}
      </nav>
      <div className="m-3 rounded-lg bg-paper-100 border border-paper-200 px-3 py-2.5 text-[12px] text-ink-500 flex items-center gap-2"><span className={cx('size-2 rounded-full ring-4', sandbox ? 'bg-amber-500 ring-amber-500/15' : 'bg-emerald-500 ring-emerald-500/15')} aria-hidden="true" />{sandbox ? 'סביבת בדיקה · ספקים מדומים' : 'סביבת ייצור'}</div>
    </aside>
  );
  return (
    <div className="h-dvh flex flex-col bg-paper-100">
      {sandbox && <SandboxRibbon />}
      <div className="flex-1 flex min-h-0">
        <div className="hidden lg:block">{side}</div>
        {open && <div className="lg:hidden fixed inset-0 z-50 flex fade"><div className="h-full shadow-pop rise">{side}</div><button aria-label="סגירת התפריט" className="flex-1 bg-ink-900/25 backdrop-blur-[2px]" onClick={() => setOpen(false)} /></div>}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 bg-paper-100/85 backdrop-blur-md border-b border-paper-200 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 lg:px-8 shrink-0 sticky top-0 z-20">
            <button className="press lg:hidden size-9 grid place-items-center rounded-md hover:bg-ink-100 text-ink-700" onClick={() => setOpen(true)} aria-label="תפריט" aria-expanded={open}>
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            {current && (
              <nav aria-label="נתיב" className="hidden xl:flex items-center gap-1.5 text-[13px] text-ink-400 shrink-0 me-3">
                <Link to="/admin" className="hover:text-ink-800">מרכז שליטה</Link><span aria-hidden="true">/</span>
                {isDetail ? <><Link to={current.to} className="hover:text-ink-800">{current.label}</Link><span aria-hidden="true">/</span><span className="text-ink-800 font-medium" aria-current="page">פרטים</span></> : <span className="text-ink-800 font-medium" aria-current="page">{current.label}</span>}
              </nav>
            )}
            <GlobalSearch />
            <div className="flex-1" />
            {me.permissions.includes('alerts.read') && <Bell alerts={alerts.data?.alerts ?? []} />}
            <ProfileMenu name={me.name ?? ""} role={me.role ?? ""} onLogout={logout} />
          </header>
          <main className="flex-1 overflow-y-auto" id="main"><div className="max-w-[1360px] mx-auto px-4 lg:px-10 py-7 lg:py-9 rise" key={loc.pathname}><ErrorBoundary resetKey={loc.pathname}><Outlet /></ErrorBoundary></div></main>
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
const SEV: Record<string, string> = { CRITICAL: 'bg-red-500', WARNING: 'bg-amber-500', INFO: 'bg-sky-500' };
function Bell({ alerts }: { alerts: any[] }) {
  const p = usePopover();
  const n = alerts.length;
  return (
    <div className="relative" ref={p.ref}>
      <button onClick={() => p.setOpen(!p.open)} aria-expanded={p.open} aria-haspopup="true" className="press relative size-9 grid place-items-center rounded-md hover:bg-ink-100 text-ink-600">
        <span className="sr-only">{n ? 'התראות פתוחות:' : 'התראות: אין התראות פתוחות'}</span>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" /></svg>
        {n > 0 && <span className="absolute -top-0.5 -end-0.5 min-w-4 h-4 px-1 rounded-full bg-red-600 ring-2 ring-paper-100 text-white text-[10px] font-semibold grid place-items-center num">{n > 99 ? '99+' : n}</span>}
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
        <span className="size-7 rounded-full bg-gradient-to-b from-brand-300 to-brand-500 text-white text-[11px] font-semibold grid place-items-center ring-2 ring-white shadow-sm">{initials}</span>
        <span className="hidden md:block text-right leading-tight"><span className="block text-sm text-ink-800 font-medium max-w-36 truncate">{name}</span><span className="block text-[11px] text-ink-400">{role}</span></span>
      </button>
      {p.open && (
        <div className="absolute top-11 end-0 w-60 bg-white rounded-xl shadow-pop z-40 pop py-1.5" role="menu">
          <div className="px-4 py-2.5 border-b border-paper-100"><div className="text-sm font-medium truncate">{name}</div><div className="text-xs text-ink-400">{role}</div></div>
          <Link role="menuitem" to="/sandbox/inbox" target="_blank" className="block mx-1.5 px-2.5 py-2 rounded-md text-[13.5px] hover:bg-ink-100/70">תיבת הודעות (Sandbox)</Link>
          <button role="menuitem" onClick={onLogout} className="block w-[calc(100%-12px)] mx-1.5 text-right px-2.5 py-2 rounded-md text-[13.5px] text-red-700 hover:bg-red-50">יציאה</button>
        </div>
      )}
    </div>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const inp = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  const r = useQuery({ queryKey: ['search', q], queryFn: () => api.get<{ results: any[] }>(`/api/admin/search?q=${encodeURIComponent(q)}`), enabled: q.trim().length >= 2 });
  const results = r.data?.results ?? [];
  // "/" focuses search from anywhere (except while typing in a field).
  useEffect(() => {
    const k = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable) { e.preventDefault(); inp.current?.focus(); } };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, []);
  useEffect(() => setHi(0), [q]);
  const go = (x: any) => { nav(x.href); setQ(''); setOpen(false); inp.current?.blur(); };
  return (
    <div className="relative w-full max-w-md min-w-0">
      <svg viewBox="0 0 24 24" className="size-4 absolute top-1/2 -translate-y-1/2 start-3 text-ink-400 pointer-events-none" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
      <Input ref={inp} role="combobox" aria-expanded={open && q.length >= 2} aria-controls="search-results" aria-label="חיפוש במערכת" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, results.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter' && results[hi]) { e.preventDefault(); go(results[hi]); }
          else if (e.key === 'Escape') { setQ(''); inp.current?.blur(); }
        }}
        placeholder="חיפוש מפרסם, מארח, טלפון, קוד גלופה…" className="h-9 bg-white ps-9 pe-10 border-paper-200" />
      <kbd className="hidden sm:grid absolute top-1/2 -translate-y-1/2 end-2.5 h-6 min-w-6 px-1.5 place-items-center rounded-md border border-paper-300 bg-white text-[11px] text-ink-400 font-sans" aria-hidden="true">/</kbd>
      {open && q.length >= 2 && (
        <div id="search-results" role="listbox" className="absolute top-11 inset-x-0 bg-white rounded-xl shadow-pop z-40 max-h-96 overflow-y-auto p-1.5 pop">
          {results.length ? results.map((x, i) => (
            <button key={x.type + x.id} role="option" aria-selected={i === hi} onMouseEnter={() => setHi(i)} onMouseDown={() => go(x)} className={cx('w-full text-right px-2.5 py-2 rounded-md flex items-center gap-3', i === hi && 'bg-ink-100/70')}>
              <Badge>{x.type}</Badge><span className="font-medium text-sm">{x.title}</span><span className="text-xs text-ink-400 truncate">{x.subtitle}</span>
            </button>
          )) : <div className="px-4 py-3 text-sm text-ink-400">{r.isFetching ? 'מחפש…' : 'לא נמצאו תוצאות'}</div>}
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
      <h1 className="font-display text-[32px] leading-tight tracking-tight">כניסת צוות</h1>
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
