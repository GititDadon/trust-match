// Public pages: marketing home, OTP login, host approval link, sandbox hosted payment, payment-method update, sandbox inbox.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, ApiError, setCsrf } from '../../lib/api';
import { ils, dateTime, phone as fmtPhone } from '../../lib/format';
import { useAuth } from '../../lib/auth';
import { useIsSandbox } from '../../lib/env';
import { Badge, Button, Card, ErrorBox, Field, IconSvg, Input, Loading, Logo, Notice, OtpInput, SandboxRibbon, Textarea, cx, useCountdown, useToast } from '../../ui/kit';
import { PlaqueBoard } from '../../ui/brand';

export function SimpleShell({ children, narrow = true, brand }: { children: ReactNode; narrow?: boolean; brand?: { title: string; text: string } }) {
  const sandbox = useIsSandbox();
  const cat = useQuery({ queryKey: ['catalog'], queryFn: () => api.get<{ id: string; name: string; icon: string }[]>('/api/register/catalog'), enabled: !!brand, staleTime: 300_000 });
  const n = cat.data ?? [];
  if (brand) {
    // Split sign-in layout: the form on the start side, a calm brand panel with the plaque board on wide screens.
    return (
      <div className="min-h-dvh bg-paper-100 flex flex-col">
        {sandbox && <SandboxRibbon />}
        <div className="flex-1 grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          <div className="flex flex-col">
            <header className="px-6 sm:px-10 h-16 flex items-center"><Link to="/" aria-label="Trust Match – דף הבית"><Logo /></Link></header>
            <main className="flex-1 flex items-center justify-center px-5 sm:px-10 pb-12"><div className="w-full max-w-[400px] rise">{children}</div></main>
          </div>
          <aside aria-hidden="true" className="hidden lg:flex relative overflow-hidden m-3 rounded-2xl bg-ink-900 text-white flex-col justify-between p-12">
            <div className="absolute inset-0 opacity-[.07] [background-image:linear-gradient(rgb(255_255_255)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255)_1px,transparent_1px)] [background-size:32px_32px]" />
            <div className="relative">
              <div className="text-brand-300 text-[13px] font-medium tracking-wide">Trust Match</div>
              <div className="font-display text-[40px] leading-[1.1] mt-3 max-w-md">{brand.title}</div>
              <p className="text-white/65 mt-4 max-w-sm leading-7">{brand.text}</p>
            </div>
            <div className="relative max-w-[340px] w-full self-center"><PlaqueBoard hostName="מכולת השכונה" icon={n[0]?.icon} name={n[0]?.name ?? 'משפטים'} neighbours={n.slice(1, 6)} /></div>
          </aside>
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-dvh bg-paper-100">
      {sandbox && <SandboxRibbon />}
      <header className="border-b border-paper-200 bg-paper-100/85 backdrop-blur"><div className="max-w-5xl mx-auto px-5 h-16 flex items-center justify-between"><Link to="/" aria-label="Trust Match – דף הבית"><Logo /></Link></div></header>
      <main className={cx('mx-auto px-5 py-10 sm:py-14 rise', narrow ? 'max-w-md' : 'max-w-3xl')}>{children}</main>
    </div>
  );
}

// ───── Home: marketing landing page lives in Landing.tsx ─────
export { Home } from './Landing';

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
    <SimpleShell brand={{ title: 'האזור האישי של בעלי המקצוע ובתי העסק', text: 'סטטוס הגלופה, כרטיס הביקור, סריקות ופניות ותשלומים – במקום אחד.' }}>
      <h1 className="font-display text-[32px] leading-tight tracking-tight">כניסה לאזור האישי</h1>
      <p className="text-ink-500 mt-2 mb-7">למפרסמים ולבתי עסק מארחים. נשלח קוד חד-פעמי לנייד.</p>
      {sp.get('expired') && <Notice tone="amber" className="mb-4">הקישור פג תוקף. אפשר להתחבר עם קוד חד-פעמי.</Notice>}
      <Card>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!sent) req.mutate(); else if (code.length === 6) ver.mutate(code); }}>
          <Field label="מספר טלפון נייד"><Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="050-0000000" className="ltr text-right h-12" disabled={sent} /></Field>
          {captcha && <Field label={captcha.question} hint="בדיקת אבטחה קצרה"><Input value={answer} onChange={(e) => setAnswer(e.target.value)} inputMode="numeric" /></Field>}
          {!sent ? (
            <Button type="submit" size="lg" loading={req.isPending} disabled={phone.replace(/\D/g, '').length < 9}>שליחת קוד</Button>
          ) : (
            <>
              <div className="text-sm text-ink-500 text-center">שלחנו קוד בן 6 ספרות למספר <span className="num font-medium">{phone}</span></div>
              <OtpInput value={code} onChange={setCode} autoFocus onComplete={(c) => !ver.isPending && ver.mutate(c)} />
              <Button type="submit" size="lg" loading={ver.isPending} disabled={code.length < 6}>כניסה</Button>
              <div className="flex justify-between text-sm">
                <button type="button" className="text-ink-500 hover:text-ink-800" onClick={() => { setSent(false); setCode(''); }}>שינוי מספר</button>
                {cd.left > 0 ? <span className="text-ink-400">שליחה חוזרת בעוד <span className="num">{cd.left}</span> שניות</span> : <button type="button" className="text-brand-700 font-medium" disabled={req.isPending} onClick={() => req.mutate()}>שליחת קוד חדש</button>}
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
      <div className="text-sm text-brand-700 font-medium">שלום {a.ownerName}</div>
      <h1 className="text-2xl font-semibold mt-1">בקשת הצטרפות לרשת ההמלצות של {a.hostName}</h1>
      <Card className="mt-6">
        <div className="grid gap-3 text-[15px]">
          <div className="flex justify-between"><span className="text-ink-400">שם</span><span className="font-medium">{a.advertiser.fullName}</span></div>
          <div className="flex justify-between"><span className="text-ink-400">תחום</span><span className="font-medium">{a.advertiser.category}</span></div>
          <div className="flex justify-between"><span className="text-ink-400">שם העסק</span><span className="font-medium">{a.advertiser.businessName}</span></div>
        </div>
      </Card>
      <p className="text-sm text-ink-500 mt-4 leading-6">באישור הבקשה, הגלופה של בעל המקצוע תוצב על לוח ההמלצות בבית העסק שלך בסבב ההתקנות הקרוב.</p>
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
        <div className="flex items-center justify-between mb-6"><span className="font-semibold text-ink-700">SandboxPay · ספק סליקה לבדיקות</span><Badge tone="amber">TEST MODE</Badge></div>
        <Card className="grid gap-4">
          <div className="flex justify-between items-baseline"><span className="text-ink-500">{s.description ?? 'תשלום'}</span><span className="text-2xl font-semibold num">{ils(s.amount, 2)}</span></div>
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
              <button key={c.number} onClick={() => setCard({ ...card, number: c.number.replace(/(\d{4})/g, '$1 ').trim() })} className="flex justify-between text-sm px-3 py-2 rounded-lg hover:bg-paper-100 text-right">
                <span className="num">{c.number.replace(/(\d{4})/g, '$1 ').trim()}</span><span className="text-ink-500">{c.label}</span>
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
      <p className="text-ink-500 mt-1">שלום {d.name}</p>
      <Card className="mt-6 grid gap-3">
        {d.debt ? <Notice tone="amber" title={`יתרה לתשלום: ${ils(d.debt.amount)}`}>{d.debt.reason}</Notice> : <Notice tone="green">אין חוב פתוח.</Notice>}
        {d.card && <div className="text-sm text-ink-500">כרטיס נוכחי: <span className="num">•••• {d.card}</span></div>}
        <a href={`/sandbox/pay/${d.session}`} className="inline-flex items-center justify-center h-12 rounded-xl bg-ink-800 text-white font-medium">{d.debt ? 'עדכון כרטיס ותשלום' : 'עדכון כרטיס'}</a>
      </Card>
    </SimpleShell>
  );
}
export function PayDone() {
  return <SimpleShell><Card className="text-center py-10"><div className="text-4xl mb-3">✅</div><div className="font-semibold text-lg">אמצעי התשלום עודכן</div><p className="text-ink-500 mt-1 text-sm">תודה! אפשר לסגור את הדף.</p></Card></SimpleShell>;
}

// ───── Sandbox inbox: simulated WhatsApp/SMS messages (preview only) ─────
export function SandboxInbox() {
  const [sp, setSp] = useSearchParams();
  const [p, setP] = useState(sp.get('phone') ?? '');
  const q = useQuery({ queryKey: ['inbox', sp.get('phone')], queryFn: () => api.get<any>(`/api/sandbox/inbox${sp.get('phone') ? `?phone=${encodeURIComponent(sp.get('phone')!)}` : ''}`), refetchInterval: 4000, retry: false });
  return (
    <SimpleShell narrow={false}>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <div><h1 className="text-2xl font-semibold">תיבת הודעות – סביבת בדיקה</h1><p className="text-ink-500 text-sm mt-1">הודעות וואטסאפ / SMS שהמערכת "שלחה". שום הודעה לא נשלחת באמת.</p></div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setSp(p ? { phone: p } : {}); }}>
          <Input placeholder="סינון לפי טלפון" value={p} onChange={(e) => setP(e.target.value)} className="w-48 ltr text-right" /><Button variant="secondary" type="submit">סינון</Button>
        </form>
      </div>
      {q.error ? <ErrorBox error={q.error} /> : q.isLoading ? <Loading /> : (
        <div className="grid gap-3">
          {q.data.rows.map((m: any) => (
            <Card key={m.id} className="!p-4">
              <div className="flex items-center justify-between gap-2 text-xs text-ink-400 mb-2">
                <span className="flex items-center gap-2"><Badge tone={m.channel === 'WHATSAPP' ? 'green' : m.channel === 'SMS' ? 'blue' : 'gray'}>{m.channel}</Badge><span className="num">{fmtPhone(m.toAddress)}</span>{m.templateKey && <span>· {m.templateKey}</span>}</span>
                <span>{dateTime(m.createdAt)} · {m.status}</span>
              </div>
              <div className="whitespace-pre-line text-[15px] leading-7 break-words">{linkify(m.body)}</div>
              {m.error && <div className="text-xs text-red-600 mt-1">{m.error}</div>}
            </Card>
          ))}
          {!q.data.rows.length && <Card><div className="text-center text-ink-400 py-8">אין הודעות</div></Card>}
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
    return <a key={i} href={href} className="text-brand-700 underline break-all">{part}</a>;
  });
}
