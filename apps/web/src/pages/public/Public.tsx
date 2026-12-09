// Public pages: marketing home, OTP login, host approval link, sandbox hosted payment, payment-method update, sandbox inbox.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, ApiError, setCsrf } from '../../lib/api';
import { ils, dateTime, phone as fmtPhone } from '../../lib/format';
import { useAuth } from '../../lib/auth';
import { useIsSandbox } from '../../lib/env';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Logo, Notice, OtpInput, SandboxRibbon, Textarea, cx, useCountdown, useToast } from '../../ui/kit';
import { PlaqueBoard } from '../../ui/brand';

export function SimpleShell({ children, narrow = true }: { children: ReactNode; narrow?: boolean }) {
  const sandbox = useIsSandbox();
  return (
    <div className="min-h-dvh bg-sand-100">
      {sandbox && <SandboxRibbon />}
      <header className="bg-navy-800"><div className="max-w-5xl mx-auto px-5 py-4 flex items-center justify-between"><Link to="/"><Logo light /></Link></div></header>
      <main className={cx('mx-auto px-5 py-8 sm:py-12 rise', narrow ? 'max-w-md' : 'max-w-3xl')}>{children}</main>
    </div>
  );
}

// ───── Home ─────
export function Home() {
  const sandbox = useIsSandbox();
  const cat = useQuery({ queryKey: ['catalog'], queryFn: () => api.get<{ id: string; name: string; icon: string }[]>('/api/register/catalog') });
  const n = cat.data ?? [];
  return (
    <div className="min-h-dvh bg-sand-100">
      {sandbox && <SandboxRibbon />}
      <header className="bg-navy-800 text-white">
        <div className="max-w-6xl mx-auto px-5 py-4 flex items-center justify-between">
          <Logo light />
          <nav className="flex items-center gap-2 text-sm">
            <Link to="/login" className="px-3 py-2 rounded-lg hover:bg-white/10">כניסה למפרסמים ומארחים</Link>
            <Link to="/staff" className="px-3 py-2 rounded-lg hover:bg-white/10 text-white/70 hidden sm:block">צוות</Link>
          </nav>
        </div>
        <div className="max-w-6xl mx-auto px-5 pt-10 pb-20 grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <div className="text-teal-300 font-medium mb-3">רשת ההמלצות של העסקים השכונתיים</div>
            <h1 className="text-4xl sm:text-5xl font-semibold leading-[1.15] tracking-tight">ההמלצה של העסק השכונתי, <span className="text-teal-300">בסריקה אחת.</span></h1>
            <p className="text-white/75 text-lg mt-5 leading-8 max-w-xl">גלופות QR ממותגות בבתי עסק מקומיים מחברות לקוחות לבעלי מקצוע שהעסק סומך עליהם – ישירות לוואטסאפ או לכרטיס ביקור דיגיטלי.</p>
            <div className="flex flex-wrap gap-3 mt-8">
              <Link to="/register" className="inline-flex items-center h-12 px-6 rounded-xl bg-teal-500 text-navy-900 font-semibold hover:bg-teal-400">להצטרפות כבעל מקצוע</Link>
              <Link to="/login" className="inline-flex items-center h-12 px-6 rounded-xl border border-white/25 hover:bg-white/10">כניסה לאזור האישי</Link>
            </div>
          </div>
          <div className="max-w-sm w-full mx-auto lg:mr-auto"><PlaqueBoard hostName="מכולת השכונה" icon={n[0]?.icon} name={n[0]?.name ?? 'משפטים'} neighbours={n.slice(1, 6)} /></div>
        </div>
      </header>
      <section className="max-w-6xl mx-auto px-5 -mt-10 grid sm:grid-cols-3 gap-4">
        {[
          ['לבעלי מקצוע', 'נוכחות קבועה במקום שהשכנים כבר סומכים עליו. משלמים רק אחרי שבית העסק אישר, והחיוב החודשי מתחיל רק מההתקנה.'],
          ['לבתי עסק מארחים', 'ממליצים על אנשי מקצוע שאתם מכירים, מאשרים כל מצטרף ומקבלים תשלום חודשי על כל מנוי פעיל.'],
          ['ללקוחות', 'סורקים את הקוד על הלוח ומגיעים ישר לבעל המקצוע – בלי חיפושים, בלי פרסומות.'],
        ].map(([t, s]) => <Card key={t}><div className="font-semibold text-lg">{t}</div><p className="text-navy-500 mt-2 leading-7 text-[15px]">{s}</p></Card>)}
      </section>
      <section className="max-w-6xl mx-auto px-5 py-16">
        <h2 className="text-2xl font-semibold mb-6">תחומים ברשת</h2>
        <div className="flex flex-wrap gap-2">{n.map((c) => <span key={c.id} className="bg-white border border-sand-200 rounded-full px-4 py-2 text-sm">{c.name}</span>)}</div>
      </section>
      <footer className="border-t border-sand-200 py-8 text-center text-sm text-navy-400">© Trust Match · <Link to="/sandbox/inbox" className="underline">תיבת הודעות (סביבת בדיקה)</Link></footer>
    </div>
  );
}

// ───── OTP login (advertisers & hosts) ─────
export function Login() {
  const [sp] = useSearchParams();
  const sandbox = useIsSandbox();
  const { refresh } = useAuth();
  const nav = useNavigate();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<{ question: string; token: string } | null>(null);
  const [answer, setAnswer] = useState('');
  const toast = useToast();
  const cd = useCountdown(60);
  const req = useMutation({
    mutationFn: () => api.post('/api/auth/otp/request', { phone, captchaToken: captcha?.token, captchaAnswer: answer }),
    onSuccess: () => { setSent(true); setCaptcha(null); setCode(''); cd.start(); },
    onError: (e) => { if (e instanceof ApiError && e.status === 428) setCaptcha(e.body.captcha); else toast.err(e); },
  });
  const ver = useMutation({
    mutationFn: (c: string = code) => api.post<{ kind: string; csrf: string }>('/api/auth/otp/verify', { phone, code: c }),
    onSuccess: async (r) => { setCsrf(r.csrf); await refresh(); nav(r.kind === 'HOST' ? '/host' : '/me'); },
    onError: toast.err,
  });
  return (
    <SimpleShell>
      <h1 className="text-2xl font-semibold">כניסה לאזור האישי</h1>
      <p className="text-navy-500 mt-1 mb-6">למפרסמים ולבתי עסק מארחים. נשלח קוד חד-פעמי לנייד.</p>
      {sp.get('expired') && <Notice tone="amber" className="mb-4">הקישור פג תוקף. אפשר להתחבר עם קוד חד-פעמי.</Notice>}
      <Card>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!sent) req.mutate(); else if (code.length === 6) ver.mutate(code); }}>
          <Field label="מספר טלפון נייד"><Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="050-0000000" className="ltr text-right h-12" disabled={sent} /></Field>
          {captcha && <Field label={captcha.question} hint="בדיקת אבטחה קצרה"><Input value={answer} onChange={(e) => setAnswer(e.target.value)} inputMode="numeric" /></Field>}
          {!sent ? (
            <Button type="submit" size="lg" loading={req.isPending} disabled={phone.replace(/\D/g, '').length < 9}>שליחת קוד</Button>
          ) : (
            <>
              <div className="text-sm text-navy-500 text-center">שלחנו קוד בן 6 ספרות למספר <span className="num font-medium">{phone}</span></div>
              <OtpInput value={code} onChange={setCode} autoFocus onComplete={(c) => !ver.isPending && ver.mutate(c)} />
              <Button type="submit" size="lg" loading={ver.isPending} disabled={code.length < 6}>כניסה</Button>
              <div className="flex justify-between text-sm">
                <button type="button" className="text-navy-500 hover:text-navy-800" onClick={() => { setSent(false); setCode(''); }}>שינוי מספר</button>
                {cd.left > 0 ? <span className="text-navy-400">שליחה חוזרת בעוד <span className="num">{cd.left}</span> שניות</span> : <button type="button" className="text-teal-700 font-medium" disabled={req.isPending} onClick={() => req.mutate()}>שליחת קוד חדש</button>}
              </div>
            </>
          )}
        </form>
      </Card>
      {sandbox && sent && <Notice tone="amber" className="mt-4">בסביבת הבדיקה הקוד מופיע ב<a className="underline font-medium" target="_blank" href={`/sandbox/inbox?phone=${encodeURIComponent(phone)}`}>תיבת ההודעות</a>. למשל המפרסמת לדוגמה: <span className="num">050-0000301</span>, המארחת: <span className="num">050-0000201</span>.</Notice>}
    </SimpleShell>
  );
}

// ───── Host approval page (/approve/:token) — no prices or plans shown ─────
export function HostApproval() {
  const { token } = useParams();
  const toast = useToast();
  const q = useQuery({ queryKey: ['approval', token], queryFn: () => api.get<any>(`/api/approve/${token}`), retry: false });
  const [reject, setReject] = useState(false);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<'APPROVE' | 'REJECT' | null>(null);
  const decide = useMutation({ mutationFn: (decision: 'APPROVE' | 'REJECT') => api.post(`/api/approve/${token}`, { decision, reason: reason || undefined }), onSuccess: (_r, v) => setDone(v), onError: toast.err });
  if (q.isLoading) return <SimpleShell><Loading /></SimpleShell>;
  if (q.error) return <SimpleShell><ErrorBox error={q.error} /></SimpleShell>;
  const a = q.data;
  if (done || a.state !== 'OPEN') {
    const msg = done === 'APPROVE' || a.decision === 'APPROVED' ? 'אישרת את ההצטרפות. תודה!' : done === 'REJECT' || a.decision === 'REJECTED' ? 'הבקשה נדחתה. תודה על העדכון.' : a.state === 'EXPIRED' ? 'תוקף הקישור פג. המפרסם יכול לבקש שליחה חוזרת.' : 'הבקשה כבר טופלה.';
    return <SimpleShell><Card className="text-center py-10"><div className="text-4xl mb-3">{done === 'APPROVE' ? '✅' : 'ℹ️'}</div><div className="font-semibold text-lg">{msg}</div></Card></SimpleShell>;
  }
  return (
    <SimpleShell>
      <div className="text-sm text-teal-700 font-medium">שלום {a.ownerName}</div>
      <h1 className="text-2xl font-semibold mt-1">בקשת הצטרפות לרשת ההמלצות של {a.hostName}</h1>
      <Card className="mt-6">
        <div className="grid gap-3 text-[15px]">
          <div className="flex justify-between"><span className="text-navy-400">שם</span><span className="font-medium">{a.advertiser.fullName}</span></div>
          <div className="flex justify-between"><span className="text-navy-400">תחום</span><span className="font-medium">{a.advertiser.category}</span></div>
          <div className="flex justify-between"><span className="text-navy-400">שם העסק</span><span className="font-medium">{a.advertiser.businessName}</span></div>
        </div>
      </Card>
      <p className="text-sm text-navy-500 mt-4 leading-6">באישור הבקשה, הגלופה של בעל המקצוע תוצב על לוח ההמלצות בבית העסק שלך בסבב ההתקנות הקרוב.</p>
      {reject ? (
        <Card className="mt-4 grid gap-3">
          <Field label="סיבה (רשות)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} /></Field>
          <div className="flex gap-2"><Button variant="danger" loading={decide.isPending} onClick={() => decide.mutate('REJECT')}>דחיית הבקשה</Button><Button variant="ghost" onClick={() => setReject(false)}>חזרה</Button></div>
        </Card>
      ) : (
        <div className="grid gap-2 mt-6">
          <Button size="lg" variant="teal" loading={decide.isPending} onClick={() => decide.mutate('APPROVE')}>כן, אני מאשר/ת</Button>
          <Button variant="ghost" onClick={() => setReject(true)}>לא מכיר/ה · דחייה</Button>
        </div>
      )}
    </SimpleShell>
  );
}

// ───── Sandbox hosted payment page (simulates the provider's page) ─────
export function SandboxPay() {
  const { session } = useParams();
  const q = useQuery({ queryKey: ['sbx', session], queryFn: () => api.get<any>(`/api/sandbox/session/${session}`), retry: false });
  const [card, setCard] = useState({ number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123' });
  const [result, setResult] = useState<any>(null);
  const toast = useToast();
  const pay = useMutation({ mutationFn: () => api.post<any>(`/api/sandbox/pay/${session}`, { ...card, number: card.number.replace(/\s/g, '') }), onSuccess: setResult, onError: toast.err });
  useEffect(() => { if (result?.status === 'SUCCEEDED') { const t = setTimeout(() => (location.href = result.returnUrl), 1600); return () => clearTimeout(t); } }, [result]);
  if (q.isLoading) return <SimpleShell><Loading /></SimpleShell>;
  if (q.error) return <SimpleShell><ErrorBox error={q.error} /></SimpleShell>;
  const s = q.data;
  return (
    <div className="min-h-dvh bg-[#eef1f5]">
      <SandboxRibbon>עמוד תשלום מדומה של ספק סליקה (Sandbox) – לא מתבצע חיוב אמיתי. יש להשתמש בכרטיסי בדיקה בלבד</SandboxRibbon>
      <div className="max-w-md mx-auto px-5 py-10">
        <div className="flex items-center justify-between mb-6"><span className="font-semibold text-navy-700">SandboxPay · ספק סליקה לבדיקות</span><Badge tone="amber">TEST MODE</Badge></div>
        <Card className="grid gap-4">
          <div className="flex justify-between items-baseline"><span className="text-navy-500">{s.description ?? 'תשלום'}</span><span className="text-2xl font-semibold num">{ils(s.amount, 2)}</span></div>
          {result ? (
            result.status === 'SUCCEEDED' ? <Notice tone="green" title="התשלום אושר">מעבירים אותך חזרה…</Notice>
              : <Notice tone="red" title={result.status === 'UNKNOWN' ? 'הסטטוס בבירור' : 'התשלום נדחה'}>{result.failureReason ?? 'נסו כרטיס אחר.'}<div className="mt-3 flex gap-2"><Button size="sm" variant="secondary" onClick={() => setResult(null)}>ניסיון נוסף</Button><Button size="sm" variant="ghost" onClick={() => (location.href = result.returnUrl)}>חזרה</Button></div></Notice>
          ) : (
            <>
              <Field label="מספר כרטיס"><Input value={card.number} onChange={(e) => setCard({ ...card, number: e.target.value })} className="ltr num" inputMode="numeric" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="תוקף"><Input value={card.expiry} onChange={(e) => setCard({ ...card, expiry: e.target.value })} className="ltr num" placeholder="MM/YY" /></Field>
                <Field label="CVC"><Input value={card.cvc} onChange={(e) => setCard({ ...card, cvc: e.target.value })} className="ltr num" /></Field>
              </div>
              <Button size="lg" loading={pay.isPending} onClick={() => pay.mutate()}>תשלום {ils(s.amount, 2)}</Button>
            </>
          )}
        </Card>
        <Card className="mt-4">
          <div className="text-sm font-medium mb-2">כרטיסי בדיקה</div>
          <div className="grid gap-1.5">
            {s.testCards.map((c: any) => (
              <button key={c.number} onClick={() => setCard({ ...card, number: c.number.replace(/(\d{4})/g, '$1 ').trim() })} className="flex justify-between text-sm px-3 py-2 rounded-lg hover:bg-sand-100 text-right">
                <span className="num">{c.number.replace(/(\d{4})/g, '$1 ').trim()}</span><span className="text-navy-500">{c.label}</span>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

/** Payment-method update link from the "billing failed" message. */
export function PayUpdate() {
  const { token } = useParams();
  const q = useQuery({ queryKey: ['payupd', token], queryFn: () => api.get<any>(`/api/pay-update/${token}`), retry: false });
  if (q.isLoading) return <SimpleShell><Loading /></SimpleShell>;
  if (q.error) return <SimpleShell><ErrorBox error={q.error} /></SimpleShell>;
  const d = q.data;
  return (
    <SimpleShell>
      <h1 className="text-2xl font-semibold">עדכון אמצעי תשלום</h1>
      <p className="text-navy-500 mt-1">שלום {d.name}</p>
      <Card className="mt-6 grid gap-3">
        {d.debt ? <Notice tone="amber" title={`יתרה לתשלום: ${ils(d.debt.amount)}`}>{d.debt.reason}</Notice> : <Notice tone="green">אין חוב פתוח.</Notice>}
        {d.card && <div className="text-sm text-navy-500">כרטיס נוכחי: <span className="num">•••• {d.card}</span></div>}
        <a href={`/sandbox/pay/${d.session}`} className="inline-flex items-center justify-center h-12 rounded-xl bg-navy-800 text-white font-medium">{d.debt ? 'עדכון כרטיס ותשלום' : 'עדכון כרטיס'}</a>
      </Card>
    </SimpleShell>
  );
}
export function PayDone() {
  return <SimpleShell><Card className="text-center py-10"><div className="text-4xl mb-3">✅</div><div className="font-semibold text-lg">אמצעי התשלום עודכן</div><p className="text-navy-500 mt-1 text-sm">תודה! אפשר לסגור את הדף.</p></Card></SimpleShell>;
}

// ───── Sandbox inbox: simulated WhatsApp/SMS messages (preview only) ─────
export function SandboxInbox() {
  const [sp, setSp] = useSearchParams();
  const [p, setP] = useState(sp.get('phone') ?? '');
  const q = useQuery({ queryKey: ['inbox', sp.get('phone')], queryFn: () => api.get<any>(`/api/sandbox/inbox${sp.get('phone') ? `?phone=${encodeURIComponent(sp.get('phone')!)}` : ''}`), refetchInterval: 4000, retry: false });
  return (
    <SimpleShell narrow={false}>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <div><h1 className="text-2xl font-semibold">תיבת הודעות – סביבת בדיקה</h1><p className="text-navy-500 text-sm mt-1">הודעות וואטסאפ / SMS שהמערכת "שלחה". שום הודעה לא נשלחת באמת.</p></div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setSp(p ? { phone: p } : {}); }}>
          <Input placeholder="סינון לפי טלפון" value={p} onChange={(e) => setP(e.target.value)} className="w-48 ltr text-right" /><Button variant="secondary" type="submit">סינון</Button>
        </form>
      </div>
      {q.error ? <ErrorBox error={q.error} /> : q.isLoading ? <Loading /> : (
        <div className="grid gap-3">
          {q.data.rows.map((m: any) => (
            <Card key={m.id} className="!p-4">
              <div className="flex items-center justify-between gap-2 text-xs text-navy-400 mb-2">
                <span className="flex items-center gap-2"><Badge tone={m.channel === 'WHATSAPP' ? 'green' : m.channel === 'SMS' ? 'blue' : 'gray'}>{m.channel}</Badge><span className="num">{fmtPhone(m.toAddress)}</span>{m.templateKey && <span>· {m.templateKey}</span>}</span>
                <span>{dateTime(m.createdAt)} · {m.status}</span>
              </div>
              <div className="whitespace-pre-line text-[15px] leading-7 break-words">{linkify(m.body)}</div>
              {m.error && <div className="text-xs text-red-600 mt-1">{m.error}</div>}
            </Card>
          ))}
          {!q.data.rows.length && <Card><div className="text-center text-navy-400 py-8">אין הודעות</div></Card>}
        </div>
      )}
    </SimpleShell>
  );
}
function linkify(s: string) {
  return s.split(/(https?:\/\/\S+)/g).map((part, i) => {
    if (!/^https?:\/\//.test(part)) return part;
    let href = part;
    try { const u = new URL(part); href = u.pathname + u.search; } catch { /* keep */ }
    return <a key={i} href={href} className="text-teal-700 underline break-all">{part}</a>;
  });
}
