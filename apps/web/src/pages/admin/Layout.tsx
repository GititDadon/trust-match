// Control-center shell: right-side navy sidebar (per spec mockups), global search, permission-aware navigation, staff login + 2FA.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, setCsrf } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useIsSandbox, useEnvInfo } from '../../lib/env';
import { Badge, Button, Card, Field, Input, Loading, Logo, Notice, SandboxRibbon, cx, useToast } from '../../ui/kit';
import { SimpleShell } from '../public/Public';

const ic = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0"><path d={d} /></svg>;
export const NAV: { to: string; label: string; perm: string[]; icon: ReactNode; group?: string }[] = [
  { to: '/admin', label: 'לוח בקרה', perm: ['dashboard.finance', 'dashboard.ops'], icon: ic('M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 4v4h6V4z') },
  { to: '/admin/work', label: 'התראות ומשימות', perm: ['alerts.read'], icon: ic('M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0') },
  { to: '/admin/hosts', label: 'מארחים', perm: ['hosts.read'], icon: ic('M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6'), group: 'רשת' },
  { to: '/admin/advertisers', label: 'מפרסמים', perm: ['advertisers.read'], icon: ic('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8') },
  { to: '/admin/cards', label: 'כרטיסי ביקור', perm: ['advertisers.read'], icon: ic('M3 5h18v14H3zM7 9h4M7 13h6M15 9h2v4h-2z') },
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
  if (loading) return <Loading />;
  if (!me || me.kind !== 'STAFF') return <Navigate to="/staff" replace />;
  if (me.requires2fa && !me.mfaPassed) return <Navigate to="/staff?step=2fa" replace />;
  if (me.permissions.includes('installations.own') && me.permissions.length <= 1) return <Navigate to="/installer" replace />;
  const items = NAV.filter((n) => n.perm.some(can));
  const side = (
    <aside className="bg-navy-800 text-white w-64 shrink-0 flex flex-col h-full">
      <div className="px-5 py-5"><Logo light /><div className="text-[11px] text-white/70 mt-1 me-1">מרכז שליטה</div></div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {items.map((n) => (
          <div key={n.to}>
            {n.group && <div className="text-[11px] text-white/60 px-3 pt-4 pb-1.5">{n.group}</div>}
            <NavLink to={n.to} end={n.to === '/admin'} onClick={() => setOpen(false)}
              className={({ isActive }) => cx('flex items-center gap-3 px-3 py-2 rounded-lg text-[14px] transition', isActive ? 'bg-white/12 text-white shadow-[inset_-3px_0_0_#14b8a6]' : 'text-white/80 hover:text-white hover:bg-white/5')}>
              {n.icon}{n.label}
            </NavLink>
          </div>
        ))}
      </nav>
      <div className="px-5 py-4 border-t border-white/10 text-sm">
        <div className="text-white/90">{me.name}</div>
        <div className="flex items-center justify-between mt-1"><span className="text-white/70 text-xs">{me.role}</span><button className="text-white/70 hover:text-white text-xs" onClick={logout}>יציאה</button></div>
      </div>
    </aside>
  );
  return (
    <div className="h-dvh flex flex-col bg-sand-100">
      {sandbox && <SandboxRibbon />}
      <div className="flex-1 flex min-h-0">
        <div className="hidden lg:block">{side}</div>
        {open && <div className="lg:hidden fixed inset-0 z-50 flex"><div className="h-full">{side}</div><div className="flex-1 bg-navy-900/40" onClick={() => setOpen(false)} /></div>}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 bg-white border-b border-sand-200 flex items-center gap-3 px-4 lg:px-8 shrink-0">
            <button className="lg:hidden size-9 grid place-items-center rounded-lg hover:bg-sand-100" onClick={() => setOpen(true)} aria-label="תפריט">☰</button>
            <GlobalSearch />
            <div className="flex-1" />
            <Link to="/sandbox/inbox" target="_blank" className="text-xs text-navy-400 hover:text-navy-700 hidden sm:block">תיבת הודעות (Sandbox)</Link>
          </header>
          <main className="flex-1 overflow-y-auto"><div className="max-w-[1400px] mx-auto px-4 lg:px-8 py-6 rise"><Outlet /></div></main>
        </div>
      </div>
    </div>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const r = useQuery({ queryKey: ['search', q], queryFn: () => api.get<{ results: any[] }>(`/api/admin/search?q=${encodeURIComponent(q)}`), enabled: q.trim().length >= 2 });
  return (
    <div className="relative w-full max-w-md">
      <Input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="חיפוש מפרסם, מארח, טלפון, קוד גלופה…" className="h-10 bg-sand-50" />
      {open && q.length >= 2 && (
        <div className="absolute top-12 inset-x-0 bg-white rounded-xl shadow-lift border border-sand-200 z-40 max-h-96 overflow-y-auto">
          {r.data?.results.length ? r.data.results.map((x) => (
            <button key={x.type + x.id} onMouseDown={() => { nav(x.href); setQ(''); }} className="w-full text-right px-4 py-2.5 hover:bg-sand-50 flex items-center gap-3">
              <Badge>{x.type}</Badge><span className="font-medium text-sm">{x.title}</span><span className="text-xs text-navy-400 truncate">{x.subtitle}</span>
            </button>
          )) : <div className="px-4 py-3 text-sm text-navy-400">{r.isFetching ? 'מחפש…' : 'לא נמצאו תוצאות'}</div>}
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
    <SimpleShell>
      <h1 className="text-2xl font-semibold">כניסת צוות</h1>
      <p className="text-navy-500 mt-1 mb-6">מרכז השליטה של Trust Match</p>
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
              <p className="text-sm text-navy-500 mb-3">סרקו את הקוד באפליקציית אימות (Google Authenticator / Microsoft Authenticator) והזינו את הקוד שמופיע בה.</p>
              <div className="mx-auto w-44 bg-white p-2 rounded-xl border border-sand-200" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
              <div className="text-xs text-navy-400 mt-2 ltr break-all">{setup.secret}</div>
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
