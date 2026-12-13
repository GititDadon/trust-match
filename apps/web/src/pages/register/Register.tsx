// Advertiser registration wizard — the 13 join screens (spec "מסכי הצטרפות"). State lives on the server draft,
// so the flow can be resumed from any device via the personal resume link.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { ils, date } from '../../lib/format';
import { useIsSandbox } from '../../lib/env';
import { Button, Card, Checkbox, ErrorBox, Field, IconSvg, Input, Loading, Logo, Notice, OtpInput, SandboxRibbon, Textarea, cx, useToast } from '../../ui/kit';
import { CropModal, type Crop } from '../../ui/Cropper';
import { CardLinkPanel, CardSuccess } from '../../ui/CardShare';
import { CardPreview, PlaqueBoard, TEMPLATES, TemplateThumb, type CardData, type CardTemplate } from '../../ui/brand';
import { ArrowLeft, Check, CloudCheck, HeartHandshake, Hourglass, Plus, Search, Sparkles } from 'lucide-react';

type Screen = 'landing' | 'category' | 'other' | 'details' | 'verify' | 'plan' | 'mockup' | 'questionnaire' | 'image' | 'card' | 'cardDone' | 'summary';
interface Draft {
  step: string; status: string; host: { name: string } | null; category: { id: string; name: string; icon: string; defaultTemplate: string } | null; otherText: string | null;
  details: { fullName: string | null; businessName: string | null; phone: string | null; whatsapp: string | null; email: string | null; phoneVerified: boolean; contactConsent: boolean };
  planId: string | null; plan: { id: string; code: string; name: string; features: Record<string, boolean> } | null; priceMonthly: number | null; joinFee: number | null;
  answers: Record<string, any> | null; card: CardData | null; template: CardTemplate; imageKind: string; imageFileId: string | null; cardApproved: boolean;
  cardSlug: string | null; cardUrl: string | null; cardImageUrl: string | null; cardPublic: boolean;
  plans: { id: string; code: string; name: string; description: string; monthlyPrice: number; joinFee: number; features: Record<string, boolean>; highlights: string[] }[];
  approval: { status: string; sentAt: string } | null; agreement: { version: string; title: string; body: string } | null;
  payment: { status: string; failureReason: string | null } | null; completion: { advCode: string; subscriptionStatus: string; expectedInstallDate: string | null } | null;
  settings: { requireEmail: boolean };
}
const ORDER_BASIC: Screen[] = ['landing', 'category', 'details', 'verify', 'plan', 'mockup', 'summary'];
const ORDER_PLUS: Screen[] = ['landing', 'category', 'details', 'verify', 'plan', 'mockup', 'questionnaire', 'image', 'card', 'cardDone', 'summary'];
// Resume on the screen the registrant last saw (any screen name is a valid step; server-side step names are mapped).
const SCREENS: Screen[] = ['landing', 'category', 'other', 'details', 'verify', 'plan', 'mockup', 'questionnaire', 'image', 'card', 'cardDone', 'summary'];
const stepToScreen: Record<string, Screen> = { ...Object.fromEntries(SCREENS.map((s) => [s, s])), new_category: 'details', submit: 'summary' };

export default function Register() {
  const { token } = useParams();
  const nav = useNavigate();
  useEffect(() => {
    if (token) return;
    api.post<{ token: string }>('/api/register/start').then((r) => nav(`/register/${r.token}`, { replace: true }));
  }, [token, nav]);
  if (!token) return <Shell><Loading /></Shell>;
  return <Wizard token={token} />;
}

function Wizard({ token }: { token: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['draft', token], queryFn: () => api.get<Draft>(`/api/register/${token}`), retry: false });
  const [screen, setScreen] = useState<Screen | null>(null);
  const d = q.data;
  useEffect(() => {
    if (d && !screen) setScreen(d.details.phone && !d.details.phoneVerified && d.step === 'details' && d.details.fullName ? 'verify' : stepToScreen[d.step] ?? 'landing');
  }, [d, screen]);
  useEffect(() => {
    if (screen) api.post(`/api/register/${token}/step`, { step: screen }).catch(() => undefined);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [screen, token]);

  if (q.isLoading) return <Shell><Loading /></Shell>;
  if (q.error) return <Shell><Card><ErrorBox error={q.error} /><p className="text-sm text-ink-500 mt-3">ייתכן שהקישור אינו תקין. ניתן להתחיל הרשמה חדשה דרך סריקת קוד ההצטרפות בבית העסק.</p></Card></Shell>;
  if (!d || !screen) return <Shell><Loading /></Shell>;
  const set = (v: Draft) => qc.setQueryData(['draft', token], v);
  const refresh = () => qc.invalidateQueries({ queryKey: ['draft', token] });

  // Server-driven states after submission
  if (d.status === 'PENDING_HOST') return <Shell host={d.host?.name}><PendingHost d={d} token={token} onChange={set} /><MyCard d={d} token={token} /></Shell>;
  if (d.status === 'HOST_REJECTED') return <Shell host={d.host?.name}><Rejected /></Shell>;
  if (d.status === 'HOST_APPROVED' || d.status === 'PAYMENT_FAILED') return <Shell host={d.host?.name} step={[12, 13]} screen="payment" plus={!!d.plan?.features.card}><Payment d={d} token={token} /><MyCard d={d} token={token} /></Shell>;
  if (d.status === 'COMPLETED') return <Shell host={d.host?.name}><Done d={d} /><MyCard d={d} token={token} done /></Shell>;

  const order = d.plan?.features.card ? ORDER_PLUS : ORDER_BASIC;
  const idx = Math.max(0, order.indexOf(screen === 'other' ? 'category' : screen));
  const go = (s: Screen) => setScreen(s);
  const next = () => setScreen(order[Math.min(order.length - 1, idx + 1)]!);
  const back = idx > 0 ? () => setScreen(order[idx - 1]!) : undefined;
  const props = { d, token, set, refresh, go, next, back };

  return (
    <Shell host={d.host?.name} step={[idx + 1, order.length + 2]} screen={screen} plus={!!d.plan?.features.card}>
      {screen === 'landing' && <Landing {...props} />}
      {screen === 'category' && <Category {...props} />}
      {screen === 'other' && <Other {...props} />}
      {screen === 'details' && <Details {...props} />}
      {screen === 'verify' && <Verify {...props} />}
      {screen === 'plan' && <Plan {...props} />}
      {screen === 'mockup' && <Mockup {...props} />}
      {screen === 'questionnaire' && <Questionnaire {...props} />}
      {screen === 'image' && <ImageStep {...props} />}
      {screen === 'card' && <CardStep {...props} />}
      {screen === 'cardDone' && <CardDone {...props} />}
      {screen === 'summary' && <Summary {...props} />}
    </Shell>
  );
}
type P = { d: Draft; token: string; set: (d: Draft) => void; refresh: () => void; go: (s: Screen) => void; next: () => void; back?: () => void };

// Progress: the 13 screens are grouped into the stages a registrant recognises. Each screen keeps its own place.
const STAGE_OF: Record<string, number> = { landing: 0, category: 0, other: 0, details: 0, verify: 0, plan: 1, mockup: 1, questionnaire: 2, image: 2, card: 2, cardDone: 2, summary: 3 };
function stageInfo(screen?: string, plus?: boolean) {
  const stages = plus ? ['פרטים', 'מסלול', 'כרטיס', 'סיום'] : ['פרטים', 'מסלול', 'סיום'];
  const cur = screen === 'payment' ? stages.length - 1 : Math.min(STAGE_OF[screen ?? 'landing'] ?? 0, 3);
  return { stages, at: plus ? cur : cur === 3 ? 2 : cur };
}
function Progress({ step, screen, plus }: { step: [number, number]; screen?: string; plus?: boolean }) {
  const { stages, at } = stageInfo(screen, plus);
  return (
    <div className="max-w-xl lg:max-w-none mx-auto px-5 pb-3 lg:hidden">
      <div className="flex items-center justify-between text-[12px] text-ink-500 mb-2">
        <span className="num">שלב {step[0]} מתוך {step[1]}</span>
        <span className="inline-flex items-center gap-1 text-success-700"><CloudCheck className="size-3.5" aria-hidden="true" />ההתקדמות נשמרת</span>
      </div>
      <ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0,1fr))` }} aria-label="התקדמות ההרשמה">
        {stages.map((st, i) => (
          <li key={st} aria-current={i === at ? 'step' : undefined}>
            <div className="h-1.5 rounded-full bg-ink-100 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-l from-brand-500 to-brand-700 transition-[width] duration-700 ease-[var(--ease-out)]" style={{ width: i < at ? '100%' : i === at ? `${Math.max(12, Math.round(((step[0] - 1) / Math.max(1, step[1] - 1)) * 100))}%` : '0%' }} /></div>
            <div className={cx('text-[11.5px] mt-1.5 transition-colors', i < at ? 'text-brand-700 font-medium' : i === at ? 'text-ink-900 font-semibold' : 'text-ink-400')}>{i < at && <span aria-hidden="true">✓ </span>}{st}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
/** Desktop side panel: vertical stepper and the promises that matter before paying. */
function Journey({ step, screen, plus, host }: { step: [number, number]; screen?: string; plus?: boolean; host?: string | null }) {
  const { stages, at } = stageInfo(screen, plus);
  return (
    <aside className="hidden lg:block sticky top-24 self-start">
      <div className="rounded-2xl bg-white border border-paper-200 shadow-card p-6">
        <div className="flex items-center justify-between text-[12.5px] text-ink-500"><span className="num">שלב {step[0]} מתוך {step[1]}</span><span className="num font-semibold text-brand-700">{Math.round(((step[0] - 1) / Math.max(1, step[1] - 1)) * 100)}%</span></div>
        <div className="mt-2 h-1.5 rounded-full bg-ink-100 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-l from-brand-500 to-brand-700 transition-[width] duration-700 ease-[var(--ease-out)]" style={{ width: `${Math.max(4, Math.round(((step[0] - 1) / Math.max(1, step[1] - 1)) * 100))}%` }} /></div>
        <ol className="mt-4 grid gap-0" aria-label="התקדמות ההרשמה">
          {stages.map((st, i) => (
            <li key={st} aria-current={i === at ? 'step' : undefined} className="relative flex items-center gap-3 pb-5 last:pb-0">
              {i < stages.length - 1 && <span aria-hidden="true" className={cx('absolute start-[11px] top-6 bottom-0 w-px', i < at ? 'bg-brand-600' : 'bg-paper-300')} />}
              <span aria-hidden="true" className={cx('relative size-6 rounded-full grid place-items-center text-[11px] font-semibold transition-colors', i < at ? 'bg-brand-600 text-white' : i === at ? 'bg-white text-brand-700 ring-2 ring-brand-600 ring-pulse' : 'bg-paper-100 text-ink-400 ring-1 ring-paper-300')}>{i < at ? '✓' : i + 1}</span>
              <span className={cx('text-[14px]', i === at ? 'text-ink-900 font-semibold' : i < at ? 'text-ink-700' : 'text-ink-400')}>{st}</span>
            </li>
          ))}
        </ol>
      </div>
      <ul className="mt-4 grid gap-3 text-[13px] text-ink-500 px-1">
        {host && <li className="flex gap-2"><span aria-hidden="true" className="text-brand-600">◆</span>הצטרפות דרך {host}</li>}
        <li className="flex gap-2"><span aria-hidden="true" className="text-brand-600">◆</span>תשלום רק אחרי אישור בית העסק</li>
        <li className="flex gap-2"><span aria-hidden="true" className="text-brand-600">◆</span>החיוב החודשי מתחיל מההתקנה</li>
        <li className="flex gap-2"><span aria-hidden="true" className="text-brand-600">◆</span>ההתקדמות נשמרת – אפשר לחזור בכל רגע</li>
      </ul>
    </aside>
  );
}

function Shell({ children, host, step, screen, plus }: { children: ReactNode; host?: string | null; step?: [number, number]; screen?: string; plus?: boolean }) {
  const sandbox = useIsSandbox();
  return (
    <div className="min-h-dvh bg-paper-100 overflow-x-clip">
      {sandbox && <SandboxRibbon />}
      <header className="sticky top-0 z-30 bg-paper-100/85 backdrop-blur-md border-b border-paper-200">
        <div className="max-w-5xl mx-auto px-5 h-14 sm:h-16 flex items-center justify-between">
          <Logo />
          {host && <span className="text-[12px] text-ink-500 truncate max-w-[50%]">דרך <span className="text-ink-800 font-medium">{host}</span></span>}
        </div>
        {step && <Progress step={step} screen={screen} plus={plus} />}
      </header>
      <div className={cx('mx-auto px-5', step ? 'max-w-5xl lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-14' : 'max-w-xl')}>
        <main className="max-w-xl w-full py-7 sm:py-12 step-in" key={screen ?? step?.[0]}>{children}</main>
        {step && <div className="py-12"><Journey step={step} screen={screen} plus={plus} host={host} /></div>}
      </div>
    </div>
  );
}

function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return <div className="mb-7"><h1 className="font-display text-[30px] sm:text-[34px] leading-[1.15] tracking-tight text-ink-900">{children}</h1>{sub && <p className="text-ink-500 mt-3 leading-7">{sub}</p>}</div>;
}
function Nav({ back, children }: { back?: () => void; children: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-5 px-5 py-4 mt-8 bg-gradient-to-t from-paper-100 via-paper-100 to-transparent flex gap-3 items-center">
      <div className="flex-1 grid">{children}</div>
      {back && <Button variant="ghost" onClick={back}>חזרה</Button>}
    </div>
  );
}

// 1 ─ Landing
function Landing({ d, next }: P) {
  const cat = useQuery({ queryKey: ['catalog'], queryFn: () => api.get<{ id: string; name: string; icon: string }[]>('/api/register/catalog'), staleTime: 300_000 });
  return (
    <div>
      <div className="rounded-[28px] text-white p-6 sm:p-8 relative overflow-hidden bg-[radial-gradient(120%_120%_at_100%_0%,#6a5df0_0%,#3a2fa4_45%,#172039_100%)] shadow-[0_30px_60px_-30px_rgb(87_73_231/.7)]">
        <div className="absolute inset-0 grid-bg opacity-[.15]" aria-hidden="true" />
        <div className="relative text-brand-200 text-sm font-medium mb-2">רשת ההמלצות של העסקים השכונתיים</div>
        <h1 className="relative text-[28px] sm:text-[32px] leading-tight font-semibold tracking-[-0.02em]">{d.host ? <>להיות בעל המקצוע המומלץ של <span className="text-brand-200">{d.host.name}</span></> : 'להיות בעל המקצוע המומלץ בשכונה'}</h1>
        <p className="relative text-white/80 mt-3 leading-7">גלופה ממותגת עם קוד QR מוצבת בבית העסק. לקוחות סורקים ומגיעים ישירות אליך, לוואטסאפ או לכרטיס ביקור דיגיטלי.</p>
        <div className="relative flex flex-wrap gap-2 mt-5 text-sm">
          {d.plans.length > 0 && <span className="rounded-full bg-white/10 ring-1 ring-white/15 px-3 py-1">החל מ-<span className="num">{ils(Math.min(...d.plans.map((p) => p.monthlyPrice)))}</span> לחודש</span>}
          <span className="rounded-full bg-white/10 ring-1 ring-white/15 px-3 py-1">ההתקדמות נשמרת אוטומטית</span>
          <span className="rounded-full bg-white/10 ring-1 ring-white/15 px-3 py-1">ללא התחייבות עד אישור המארח</span>
        </div>
      </div>
      <div className="mt-6 relative">
        <PlaqueBoard hostName={d.host?.name} name="המקצוע שלך" neighbours={(cat.data ?? []).slice(0, 5)} />
        <span className="absolute top-2 left-2 rounded-full bg-white/90 text-ink-700 text-[11px] font-medium px-2.5 py-1">הדמיה</span>
      </div>
      <div className="grid sm:grid-cols-3 gap-3 mt-6">
        {[['פניות מלקוחות שכבר סומכים', 'ההמלצה מגיעה מבית עסק שהלקוחות מכירים.'], ['בלי אפליקציה ובלי הרשמה', 'הלקוח סורק ומגיע אליך ישירות.'], ['נתונים באזור האישי', 'סריקות, כניסות ולחיצות בכל רגע.']].map(([t, x]) => (
          <div key={t} className="rounded-2xl bg-white border border-paper-200 p-4 lift"><div className="font-semibold text-[14px] text-ink-900">{t}</div><div className="text-[13px] text-ink-500 mt-1 leading-5">{x}</div></div>
        ))}
      </div>
      <h2 className="font-semibold mt-8">איך זה עובד</h2>
      <div className="grid gap-3 mt-3">
        {[
          ['בוחרים תחום ומסלול', 'מסלול בסיס: פנייה ישירה בוואטסאפ. מסלול פלוס: כרטיס ביקור דיגיטלי.'],
          ['בית העסק מאשר', 'המארח מקבל בקשה ומאשר את הצטרפותך. רק אחרי האישור משלמים דמי הצטרפות.'],
          ['מתקינים ומתחילים', 'הגלופה מותקנת בסבב ההתקנות הקרוב. החיוב החודשי מתחיל רק אחרי ההתקנה.'],
        ].map(([t, s], i) => (
          <Card key={i} className="flex gap-4 items-start">
            <div className="size-9 shrink-0 rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white grid place-items-center font-semibold num shadow-glow">{i + 1}</div>
            <div><div className="font-medium">{t}</div><div className="text-sm text-ink-500 mt-0.5 leading-6">{s}</div></div>
          </Card>
        ))}
      </div>
      {!d.host && <Notice tone="amber" className="mt-4" title="לא זוהה בית עסק מארח">אפשר להמשיך בהרשמה. נציג ישייך אותך לבית עסק מתאים לפני שליחת הבקשה.</Notice>}
      <Nav><Button size="lg" onClick={next}>בואו נתחיל</Button></Nav>
    </div>
  );
}

// 2 ─ Category
function Category({ d, token, set, go }: P) {
  const cat = useQuery({ queryKey: ['catalog'], queryFn: () => api.get<{ id: string; name: string; synonyms: string[]; icon: string }[]>('/api/register/catalog') });
  const [s, setS] = useState('');
  const toast = useToast();
  const pick = useMutation({ mutationFn: (id: string) => api.post<Draft>(`/api/register/${token}/category`, { categoryId: id }), onSuccess: (v) => { set(v); go('details'); }, onError: toast.err });
  const list = useMemo(() => {
    const t = s.trim();
    if (!t) return cat.data ?? [];
    return (cat.data ?? []).filter((c) => c.name.includes(t) || c.synonyms.some((x) => x.includes(t)));
  }, [cat.data, s]);
  return (
    <div>
      <Title sub="בחרו את התחום שבו אתם עוסקים. כך יופיע על הגלופה.">מה תחום העיסוק שלך?</Title>
      <div className="relative mb-4"><Search className="size-4 absolute top-1/2 -translate-y-1/2 start-4 text-ink-400 pointer-events-none" aria-hidden="true" /><Input aria-label="חיפוש תחום" placeholder="חיפוש: עורך דין, חשמלאי, מאמן כושר…" value={s} onChange={(e) => setS(e.target.value)} className="h-12 ps-10 text-[15px]" /></div>
      {cat.isLoading ? <Loading /> : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 stagger">
          {list.map((c) => {
            const on = d.category?.id === c.id, busy = pick.isPending && pick.variables === c.id;
            return (
              <button key={c.id} onClick={() => pick.mutate(c.id)} disabled={pick.isPending} aria-pressed={on}
                className={cx('press group relative bg-white rounded-2xl border p-4 pt-5 text-center transition duration-300 hover:-translate-y-0.5 hover:shadow-lift hover:border-brand-300', on ? 'border-brand-600 ring-4 ring-brand-600/10' : 'border-paper-200 shadow-card', busy && 'ring-4 ring-brand-600/20')}>
                {on && <span className="absolute top-2 end-2 size-5 rounded-full bg-brand-600 text-white grid place-items-center scale-in" aria-hidden="true"><Check className="size-3" strokeWidth={3} /></span>}
                <span className={cx('mx-auto size-14 rounded-2xl grid place-items-center transition-colors duration-300', on ? 'bg-brand-600 text-white' : 'bg-brand-100/70 text-brand-700 group-hover:bg-brand-600 group-hover:text-white')}><IconSvg svg={c.icon} className="size-8" /></span>
                <div className="mt-2.5 text-[14px] font-medium text-ink-900">{c.name}</div>
              </button>
            );
          })}
          <button onClick={() => go('other')} className="press rounded-2xl border border-dashed border-brand-300 p-4 pt-5 text-center hover:bg-white hover:border-brand-500 transition">
            <span className="mx-auto size-14 rounded-2xl grid place-items-center bg-white text-brand-600 border border-brand-200"><Plus className="size-6" aria-hidden="true" /></span>
            <div className="mt-2.5 text-[14px] font-medium text-ink-700">תחום אחר</div>
          </button>
        </div>
      )}
      {!list.length && !cat.isLoading && <Notice tone="sand" className="mt-4">לא מצאנו תחום תואם. אפשר לבחור "תחום אחר" ולתאר אותו במילים שלך.</Notice>}
    </div>
  );
}

// 2b ─ Other (AI classification)
function Other({ d, token, set, go }: P) {
  const [text, setText] = useState(d.otherText ?? '');
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const send = useMutation({
    mutationFn: () => api.post<{ result: any; category?: any }>(`/api/register/${token}/other`, { text }),
    onSuccess: async (r) => {
      if (r.result.status === 'MATCHED' || r.result.status === 'CREATED') {
        set(await api.get<Draft>(`/api/register/${token}`));
      }
      setRes(r.result);
    },
    onError: toast.err,
  });
  const resolve = useMutation({ mutationFn: (b: { categoryId?: string; createNew?: string }) => api.post<Draft>(`/api/register/${token}/similar`, b), onSuccess: (v) => { set(v); go('details'); }, onError: toast.err });
  const r = res;
  return (
    <div>
      <Title sub="תארו בכמה מילים במה אתם עוסקים. נמצא את התחום המתאים או ניצור עבורכם תחום חדש.">ספרו לנו על התחום שלכם</Title>
      <Field label="תחום העיסוק" hint="לדוגמה: מאלף כלבים, יועצת שינה לתינוקות">
        <Input value={text} maxLength={80} onChange={(e) => setText(e.target.value)} className="h-12" />
      </Field>
      <div className="text-xs text-ink-400 mt-1 num text-left">{text.trim().length}/80</div>
      {send.isPending && <AiProgress />}
      {!r && !send.isPending && <Nav back={() => go('category')}><Button size="lg" disabled={text.trim().length < 2} onClick={() => send.mutate()}>המשך</Button></Nav>}
      {r?.status === 'MATCHED' && (
        <ResultCard icon={d.category?.icon} title={`מצאנו: ${r.name}`} text="התחום שתיארתם קיים במערכת. נמשיך איתו.">
          <Button size="lg" onClick={() => go('details')}>מצוין, המשך</Button>
          <Button variant="ghost" className="mt-2" onClick={() => setRes(null)}>זה לא התחום שלי</Button>
        </ResultCard>
      )}
      {r?.status === 'CREATED' && (
        <ResultCard icon={d.category?.icon} title={r.name} text="זה התחום שלך ברשת. כך יופיע הסמל על הגלופה.">
          <Button size="lg" onClick={() => go('details')}>מצוין, המשך</Button>
          <Button variant="ghost" className="mt-2" onClick={() => setRes(null)}>זה לא התחום שלי</Button>
        </ResultCard>
      )}
      {r?.status === 'SIMILAR' && (
        <Card className="mt-6">
          <div className="font-medium mb-3">האם התכוונתם לאחד מאלה?</div>
          <div className="grid gap-2">
            {r.candidates.map((c: any) => <Button key={c.id} variant="secondary" onClick={() => resolve.mutate({ categoryId: c.id })}>{c.name}</Button>)}
            <Button variant="ghost" onClick={() => resolve.mutate({ createNew: r.proposedName })}>לא, זה תחום אחר: {r.proposedName}</Button>
          </div>
        </Card>
      )}
      {r?.status === 'UNCLEAR' && (
        <Card className="mt-6">
          <div className="font-medium mb-1">לא הצלחנו להבין את התחום</div>
          <p className="text-sm text-ink-500 mb-3">נסו לנסח אחרת, או בחרו אחד מהתחומים הבאים:</p>
          <div className="flex flex-wrap gap-2">{r.suggestions.map((c: any) => <Button key={c.id} size="sm" variant="secondary" onClick={() => resolve.mutate({ categoryId: c.id })}>{c.name}</Button>)}</div>
          <Button variant="ghost" className="mt-3" onClick={() => setRes(null)}>לנסח מחדש</Button>
        </Card>
      )}
      {r?.status === 'BLOCKED' && (
        <Notice tone="red" className="mt-6" title="לא ניתן להצטרף עם תחום זה">התחום שתיארתם אינו מתאים לרשת. לשאלות ניתן לפנות לשירות.<div className="mt-2"><Button size="sm" variant="secondary" onClick={() => setRes(null)}>לנסות שוב</Button></div></Notice>
      )}
    </div>
  );
}
function AiProgress() {
  const steps = ['מנתחים את התיאור', 'מזהים את תחום העיסוק', 'בודקים תחומים קיימים', 'מכינים סמל מקצועי'];
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => Math.min(x + 1, steps.length - 1)), 700); return () => clearInterval(t); }, [steps.length]);
  return (
    <Card className="mt-6" aria-live="polite">
      <ol className="grid gap-2.5">
        {steps.map((s, k) => (
          <li key={s} className={cx('flex items-center gap-3 text-sm', k > i && 'text-ink-400')}>
            <span className={cx('size-5 rounded-full grid place-items-center text-[10px]', k < i ? 'bg-brand-600 text-white' : k === i ? 'border-2 border-brand-600 border-t-transparent animate-spin' : 'bg-paper-200')}>{k < i ? '✓' : ''}</span>{s}
          </li>
        ))}
      </ol>
    </Card>
  );
}
function ResultCard({ icon, title, text, children }: { icon?: string | null; title: string; text: string; children: ReactNode }) {
  return (
    <Card className="mt-6 text-center rise">
      <div className="mx-auto size-16 rounded-2xl bg-paper-100 grid place-items-center text-ink-700"><IconSvg svg={icon} className="size-10" /></div>
      <div className="font-semibold text-lg mt-3">{title}</div>
      <p className="text-sm text-ink-500 mt-1 mb-5">{text}</p>
      <div className="grid">{children}</div>
    </Card>
  );
}

// 3 ─ Details
function Details({ d, token, set, go, back }: P) {
  const [f, setF] = useState({ fullName: d.details.fullName ?? '', businessName: d.details.businessName ?? '', phone: d.details.phone?.replace('+972', '0') ?? '', sameWhatsapp: !d.details.whatsapp || d.details.whatsapp === d.details.phone, whatsapp: d.details.whatsapp?.replace('+972', '0') ?? '', email: d.details.email ?? '', contactConsent: d.details.contactConsent });
  const [err, setErr] = useState<Record<string, string>>({});
  const [existing, setExisting] = useState(false);
  const save = useMutation({
    mutationFn: () => api.post<{ existingAccount: boolean; view?: Draft }>(`/api/register/${token}/details`, { ...f, whatsapp: f.sameWhatsapp ? undefined : f.whatsapp, email: f.email || undefined }),
    onSuccess: (r) => {
      if (r.existingAccount) return setExisting(true);
      set(r.view!);
      go(r.view!.details.phoneVerified ? 'plan' : 'verify');
    },
    onError: (e) => { if (e instanceof ApiError && e.details?.field) setErr({ [e.details.field]: e.message }); else setErr({ _: e instanceof ApiError ? e.message : 'שגיאה' }); },
  });
  const u = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div>
      <Title sub={d.category ? <span className="inline-flex items-center gap-2"><IconSvg svg={d.category.icon} className="size-5" /> {d.category.name}</span> : undefined}>הפרטים שלך</Title>
      {existing ? (
        <Notice tone="amber" title="המספר כבר רשום במערכת">נראה שכבר יש לך חשבון פעיל. ניתן להתחבר לאזור האישי עם קוד חד-פעמי.<div className="mt-3"><a href="/login" className="font-medium underline">כניסה לאזור האישי</a></div></Notice>
      ) : (
        <div className="grid gap-4">
          <Field label="שם מלא" required error={err.fullName}><Input value={f.fullName} onChange={u('fullName')} autoComplete="name" /></Field>
          <Field label="שם העסק" required error={err.businessName}><Input value={f.businessName} onChange={u('businessName')} autoComplete="organization" /></Field>
          <Field label="טלפון נייד" required error={err.phone} hint="נשלח קוד אימות למספר זה"><Input value={f.phone} onChange={u('phone')} inputMode="tel" autoComplete="tel" className="ltr text-right" /></Field>
          <Checkbox checked={f.sameWhatsapp} onChange={(v) => setF({ ...f, sameWhatsapp: v })}>זה גם מספר הוואטסאפ שאליו יגיעו הפניות</Checkbox>
          {!f.sameWhatsapp && <Field label="מספר וואטסאפ" error={err.whatsapp}><Input value={f.whatsapp} onChange={u('whatsapp')} inputMode="tel" className="ltr text-right" /></Field>}
          <Field label="דוא״ל" hint="לקבלת חשבוניות וקבלות" required={d.settings.requireEmail} error={err.email}><Input value={f.email} onChange={u('email')} type="email" autoComplete="email" className="ltr text-right" /></Field>
          <Checkbox checked={f.contactConsent} onChange={(v) => setF({ ...f, contactConsent: v })}>אני מסכים/ה לקבל עדכונים ותזכורות מ-Trust Match (ניתן לבטל בכל עת)</Checkbox>
          {err._ && <ErrorBox error={new ApiError(400, '', err._)} />}
        </div>
      )}
      <Nav back={back}>{!existing && <Button size="lg" loading={save.isPending} onClick={() => { setErr({}); save.mutate(); }}>המשך</Button>}</Nav>
    </div>
  );
}

// 4 ─ OTP
function Verify({ d, token, set, go }: P) {
  const sandbox = useIsSandbox();
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const toast = useToast();
  const send = useMutation({ mutationFn: () => api.post<{ resendSeconds: number }>(`/api/register/${token}/otp/send`), onSuccess: (r) => setWait(r.resendSeconds ?? 45), onError: toast.err });
  const verify = useMutation({ mutationFn: (c: string = code) => api.post<Draft>(`/api/register/${token}/otp/verify`, { code: c }), onSuccess: (v) => { set(v); go('plan'); }, onError: toast.err });
  useEffect(() => { send.mutate(); /* eslint-disable-next-line */ }, []);
  useEffect(() => { if (wait > 0) { const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); } }, [wait]);
  return (
    <div>
      <Title sub={<>שלחנו קוד בן 6 ספרות למספר <span className="num font-medium">{d.details.phone?.replace('+972', '0')}</span></>}>אימות מספר הטלפון</Title>
      <OtpInput value={code} onChange={setCode} autoFocus onComplete={(c) => !verify.isPending && verify.mutate(c)} />
      <div className="flex items-center justify-between mt-4 text-sm">
        <button className="text-brand-700 disabled:text-ink-400" disabled={wait > 0 || send.isPending} onClick={() => send.mutate()}>{wait > 0 ? `שליחה חוזרת בעוד ${wait} שניות` : 'שליחת קוד חדש'}</button>
        <button className="text-ink-400" onClick={() => go('details')}>שינוי מספר</button>
      </div>
      {sandbox && <Notice tone="amber" className="mt-5" title="סביבת בדיקה">הודעות אינן נשלחות באמת. את הקוד אפשר לראות ב<a className="underline font-medium" href={`/sandbox/inbox?phone=${encodeURIComponent(d.details.phone ?? '')}`} target="_blank">תיבת ההודעות של סביבת הבדיקה</a>.</Notice>}
      <Nav back={() => go('details')}><Button size="lg" disabled={code.length < 6} loading={verify.isPending} onClick={() => verify.mutate(code)}>אימות והמשך</Button></Nav>
    </div>
  );
}

// 5 ─ Plan
function Plan({ d, token, set, next, back }: P) {
  const toast = useToast();
  const [sel, setSel] = useState(d.planId);
  const save = useMutation({ mutationFn: () => api.post<Draft>(`/api/register/${token}/plan`, { planId: sel }), onSuccess: (v) => { set(v); next(); }, onError: toast.err });
  return (
    <div>
      <Title sub="המחיר שמוצג כאן הוא המחיר שיחול עליך. דמי ההצטרפות נגבים רק לאחר אישור בית העסק.">בחירת מסלול</Title>
      <div className="grid gap-4 md:grid-cols-2 md:items-stretch" role="group" aria-label="מסלולים">
        {d.plans.map((p) => (
          <button key={p.id} aria-pressed={sel === p.id} onClick={() => setSel(p.id)} className={cx('press text-right bg-white rounded-3xl border-2 p-6 transition duration-300 relative hover:-translate-y-1', sel === p.id ? 'border-brand-600 shadow-[0_24px_48px_-24px_rgb(87_73_231/.55)] bg-[linear-gradient(180deg,#f6f5ff,#fff_40%)]' : 'border-paper-200 shadow-card hover:border-brand-200')}>
            {p.features.card && <span className="absolute -top-3 start-5 bg-brand-600 text-white text-[12px] font-semibold px-3 py-1 rounded-full inline-flex items-center gap-1 shadow-glow"><Sparkles className="size-3.5" aria-hidden="true" />כולל כרטיס דיגיטלי</span>}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className={cx('mt-1 size-5 rounded-full border-2 grid place-items-center shrink-0 transition', sel === p.id ? 'border-brand-600 bg-brand-600' : 'border-paper-300')}>{sel === p.id && <svg viewBox="0 0 12 12" className="size-3 text-white"><path d="M2.5 6.2l2.3 2.3 4.7-4.9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>
                <div><div className="font-semibold text-lg">{p.name}</div><div className="text-sm text-ink-500">{p.description}</div></div>
              </div>
              <div className="text-left shrink-0"><div className="text-[34px] leading-none font-semibold num tracking-[-0.03em] text-ink-900">{ils(p.monthlyPrice)}</div><div className="text-xs text-ink-500 mt-1">לחודש</div></div>
            </div>
            <ul className="mt-4 grid gap-1.5 text-sm text-ink-600">
              {p.highlights?.map((h) => <li key={h} className="flex gap-2.5"><span aria-hidden="true" className="mt-0.5 size-[18px] rounded-full bg-brand-100 text-brand-700 grid place-items-center shrink-0"><Check className="size-3" strokeWidth={3} /></span>{h}</li>)}
            </ul>
            <div className="mt-4 pt-3 border-t border-paper-200 text-xs text-ink-400">דמי הצטרפות חד-פעמיים: <span className="num">{ils(p.joinFee)}</span></div>
          </button>
        ))}
      </div>
      <Nav back={back}><Button size="lg" disabled={!sel} loading={save.isPending} onClick={() => save.mutate()}>המשך</Button></Nav>
    </div>
  );
}

// 6 ─ Plaque mockup
function Mockup({ d, next, back }: P) {
  const cat = useQuery({ queryKey: ['catalog'], queryFn: () => api.get<{ id: string; name: string; icon: string }[]>('/api/register/catalog') });
  const neighbours = (cat.data ?? []).filter((c) => c.id !== d.category?.id).slice(0, 5);
  return (
    <div>
      <Title sub="כך תיראה הגלופה שלך על לוח ההמלצות בבית העסק. העיצוב אחיד לכל בעלי המקצוע ברשת.">הגלופה שלך</Title>
      <div className="relative">
        <PlaqueBoard hostName={d.host?.name} icon={d.category?.icon} name={d.category?.name ?? ''} neighbours={neighbours} />
        <span className="absolute top-2 left-2 rounded-full bg-white/90 text-ink-700 text-[11px] font-medium px-2.5 py-1">הדמיה בלבד</span>
      </div>
      <div className="grid grid-cols-2 gap-3 mt-4 text-sm">
        <Card className="py-3"><div className="text-ink-400 text-xs">מיקום</div><div className="font-medium">{d.host?.name ?? 'ייקבע לפני ההתקנה'}</div></Card>
        <Card className="py-3"><div className="text-ink-400 text-xs">תחום על הגלופה</div><div className="font-medium">{d.category?.name}</div></Card>
      </div>
      <Notice tone="sand" className="mt-4">לקוחות שסורקים את הקוד {d.plan?.features.card ? 'יגיעו לכרטיס הביקור הדיגיטלי שלך' : 'יפתחו איתך שיחת וואטסאפ עם הודעה מוכנה מראש'}.</Notice>
      <Nav back={back}><Button size="lg" onClick={next}>{d.plan?.features.card ? 'המשך לבניית הכרטיס' : 'המשך לסיכום'}</Button></Nav>
    </div>
  );
}

// 7 ─ Questionnaire (PLUS)
function Questionnaire({ d, token, next, back }: P) {
  const toast = useToast();
  const q = useQuery({ queryKey: ['questions', token], queryFn: () => api.get<{ key: string; title: string; type: string; optional: boolean; options: string[] }[]>(`/api/register/${token}/questions`) });
  const [a, setA] = useState<Record<string, any>>(d.answers ?? {});
  const [custom, setCustom] = useState('');
  const save = useMutation({ mutationFn: () => api.post(`/api/register/${token}/answers`, a), onSuccess: next, onError: toast.err });
  const toggle = (k: string, v: string) => setA((x) => ({ ...x, [k]: (x[k] ?? []).includes(v) ? x[k].filter((y: string) => y !== v) : [...(x[k] ?? []), v] }));
  if (q.isLoading) return <Loading label="מכינים שאלות מותאמות…" />;
  return (
    <div>
      <Title sub="כמה שאלות קצרות כדי שנכין עבורך כרטיס ביקור מקצועי. אפשר לדלג על שאלות שמסומנות כרשות.">נכיר את העסק שלך</Title>
      <div className="grid gap-4">
        {q.data?.map((qq) => (
          <Card key={qq.key}>
            <div className="font-medium mb-3">{qq.title}{qq.optional && <span className="text-xs text-ink-400 ms-2">רשות</span>}</div>
            {qq.type === 'links' ? (
              <div className="grid gap-2">
                {[['website', 'אתר'], ['facebook', 'פייסבוק'], ['instagram', 'אינסטגרם'], ['linkedin', 'לינקדאין']].map(([k, l]) => (
                  <Input key={k} placeholder={l} className="ltr text-right" value={a.links?.[k!] ?? ''} onChange={(e) => setA({ ...a, links: { ...(a.links ?? {}), [k!]: e.target.value } })} />
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {[...qq.options, ...(qq.key === 'services' ? (a.services ?? []).filter((s: string) => !qq.options.includes(s)) : [])].map((o) => {
                  const on = qq.type === 'single' ? a[qq.key] === o : (a[qq.key] ?? []).includes(o);
                  return <button key={o} onClick={() => (qq.type === 'single' ? setA({ ...a, [qq.key]: o }) : toggle(qq.key, o))} className={cx('px-3.5 py-2 rounded-full text-sm border transition', on ? 'bg-ink-800 text-white border-ink-800' : 'bg-white border-paper-300 hover:border-ink-300')}>{o}</button>;
                })}
                {qq.key === 'services' && (
                  <form className="flex gap-2 w-full mt-1" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { toggle('services', custom.trim()); setCustom(''); } }}>
                    <Input placeholder="הוספת שירות" value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={60} />
                    <Button variant="secondary" type="submit">הוספה</Button>
                  </form>
                )}
              </div>
            )}
          </Card>
        ))}
      </div>
      <Nav back={back}><Button size="lg" loading={save.isPending} disabled={!(a.services ?? []).length} onClick={() => save.mutate()}>המשך</Button></Nav>
    </div>
  );
}

// 8 ─ Image
function ImageStep({ d, token, set, refresh, next, back }: P) {
  const toast = useToast();
  const [kind, setKind] = useState<'ICON' | 'LOGO' | 'PHOTO'>((d.imageKind as any) ?? 'ICON');
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const pickFile = (f: File) => {
    if (f.size > 8 * 1024 * 1024) return toast.err('הקובץ גדול מדי (עד 8MB)');
    setPending(f);
  };
  const upload = async (f: File, crop: Crop) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('kind', kind === 'ICON' ? 'LOGO' : kind);
      fd.append('file', f);
      fd.append('crop', JSON.stringify(crop));
      const r = await api.upload<{ url: string }>(`/api/register/${token}/image`, fd);
      setPreview(r.url);
      setPending(null);
      refresh();
    } catch (e) { toast.err(e); } finally { setBusy(false); }
  };
  const useIcon = async () => { set(await api.post<Draft>(`/api/register/${token}/image/default`)); setPreview(null); };
  return (
    <div>
      <Title sub="התמונה תופיע בכרטיס הביקור הדיגיטלי. אפשר להשתמש באייקון התחום, בלוגו או בתמונה אישית.">תמונה לכרטיס</Title>
      <div className="grid grid-cols-3 gap-2.5">
        {([['ICON', 'אייקון התחום'], ['LOGO', 'לוגו'], ['PHOTO', 'תמונה אישית']] as const).map(([k, l]) => (
          <button key={k} onClick={() => { setKind(k); if (k === 'ICON') useIcon(); }} className={cx('rounded-2xl border-2 p-4 text-sm bg-white', kind === k ? 'border-brand-600' : 'border-paper-200')}>{l}</button>
        ))}
      </div>
      <Card className="mt-4 text-center">
        <div className="mx-auto size-28 rounded-full bg-paper-100 overflow-hidden grid place-items-center text-ink-700">
          {kind !== 'ICON' && preview ? <img src={preview} alt="" className="size-full object-cover" /> : <IconSvg svg={d.category?.icon} className="size-14" />}
        </div>
        {kind !== 'ICON' && (
          <label className="mt-4 inline-flex">
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { if (e.target.files?.[0]) pickFile(e.target.files[0]); e.target.value = ''; }} />
            <span className="inline-flex items-center gap-2 rounded-xl border border-paper-300 px-4 h-10 cursor-pointer hover:bg-paper-50">{busy ? 'מעלה…' : 'בחירת קובץ'}</span>
          </label>
        )}
        <p className="text-xs text-ink-400 mt-3">JPG / PNG / WEBP עד 8MB. אחרי הבחירה אפשר לחתוך ולמקם.</p>
      </Card>
      <CropModal file={pending} busy={busy} onCancel={() => setPending(null)} onDone={(c) => pending && upload(pending, c)} />
      <Nav back={back}><Button size="lg" onClick={next}>המשך</Button></Nav>
    </div>
  );
}

// 9 ─ Card draft (AI) & approval
function CardStep({ d, token, set, go, back }: P) {
  const toast = useToast();
  const [card, setCard] = useState<CardData | null>(d.card);
  const [template, setTemplate] = useState<CardTemplate>(d.template ?? 'CLASSIC');
  const gen = useMutation({ mutationFn: () => api.post<Draft>(`/api/register/${token}/card/generate`), onSuccess: (v) => { set(v); setCard(v.card); }, onError: toast.err });
  useEffect(() => { if (!d.card) gen.mutate(); /* eslint-disable-next-line */ }, []);
  // The success screen is shown only after the server confirmed the save (never on failure).
  const approve = useMutation({ mutationFn: () => api.post<Draft>(`/api/register/${token}/card/approve`, { card, template }), onSuccess: (v) => { set(v); go('cardDone'); }, onError: toast.err });
  if (!card) return <Loading label="מכינים עבורך טיוטת כרטיס…" />;
  const u = (k: keyof CardData) => (e: { target: { value: string } }) => setCard({ ...card, [k]: e.target.value });
  return (
    <div>
      <Title sub="הכנו טיוטה על סמך התשובות שלך. אפשר לערוך כל שדה ולבחור עיצוב. רק מה שתאשרו יפורסם.">כרטיס הביקור הדיגיטלי שלך</Title>
      <div className="flex gap-2 mb-4 overflow-x-auto">
        {TEMPLATES.map((t) => <button key={t.key} aria-pressed={template === t.key} onClick={() => setTemplate(t.key)} className={cx('w-28 shrink-0 p-2 rounded-xl border-2 text-sm text-right transition', template === t.key ? 'border-brand-600 bg-brand-600/5' : 'bg-white border-paper-200 hover:border-paper-300')}><TemplateThumb k={t.key} /><span className="block mt-1.5 font-medium">{t.name}</span></button>)}
      </div>
      <CardPreview data={card} template={template} icon={d.category?.icon} imageUrl={d.cardImageUrl} hostName={d.host?.name} category={d.category?.name} />
      <Card className="mt-5 grid gap-3">
        <Field label="כותרת"><Input value={card.title ?? ''} onChange={u('title')} maxLength={120} /></Field>
        <Field label="תיאור קצר" hint="עד 500 תווים. ללא הבטחות או סופרלטיבים."><Textarea value={card.description ?? ''} onChange={u('description')} maxLength={500} rows={4} /></Field>
        <Field label="שירותים" hint="מופרדים בפסיק"><Input value={(card.services ?? []).join(', ')} onChange={(e) => setCard({ ...card, services: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></Field>
        <Field label="אזורי שירות" hint="מופרדים בפסיק"><Input value={(card.serviceAreas ?? []).join(', ')} onChange={(e) => setCard({ ...card, serviceAreas: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></Field>
        <Button variant="ghost" size="sm" loading={gen.isPending} onClick={() => gen.mutate()}>יצירת טיוטה מחדש</Button>
      </Card>
      <Nav back={back}><Button size="lg" loading={approve.isPending} disabled={approve.isPending} onClick={() => approve.mutate()}>{d.cardApproved ? 'שמירת השינויים בכרטיס' : 'יצירת הכרטיס'}</Button></Nav>
    </div>
  );
}

// 10b ─ Card created: what was saved, where it lives and what happens next
function CardDone({ d, token, go, next }: P) {
  if (!d.card || !d.cardUrl || !d.cardSlug) return <Loading />;
  return (
    <CardSuccess
      preview={<CardPreview data={d.card} template={d.template} icon={d.category?.icon} imageUrl={d.cardImageUrl} hostName={d.host?.name} category={d.category?.name} />}
      url={d.cardUrl}
      viewHref={`/c/${d.cardSlug}?rt=${encodeURIComponent(token)}`}
      isPublic={false}
      statusLabel="נשמר · יפורסם לאחר ההתקנה"
      reason="הכרטיס נשמר יחד עם בקשת ההצטרפות שלך. הוא יפורסם בכתובת הזו מיד לאחר התקנת הגלופה, והגלופה תוביל אליו."
      name={d.card.businessName || d.card.fullName}
      onEdit={() => go('card')}
      primary={{ label: 'המשך להשלמת ההרשמה', onClick: next }}
      secondary={<p className="text-xs text-center text-ink-400">לאחר ההצטרפות הכרטיס יופיע באזור האישי, תחת "כרטיס הביקור שלי", שם אפשר לערוך אותו בכל עת.</p>}
    />
  );
}

/** After submission the card is part of the advertiser's account; keep it visible on every later screen. */
function MyCard({ d, token, done }: { d: Draft; token: string; done?: boolean }) {
  if (!d.card || !d.cardUrl || !d.cardSlug) return null;
  return (
    <div className="mt-8 grid gap-3 text-right">
      <h2 className="text-lg font-semibold">כרטיס הביקור שלך</h2>
      <CardLinkPanel
        url={d.cardUrl}
        viewHref={d.cardPublic ? d.cardUrl : `/c/${d.cardSlug}?rt=${encodeURIComponent(token)}`}
        isPublic={d.cardPublic}
        statusLabel={d.cardPublic ? 'מפורסם' : 'נשמר · יפורסם לאחר ההתקנה'}
        reason={done ? 'לעריכה: אזור אישי ← כרטיס הביקור שלי.' : 'הכרטיס שמור בחשבונך ויפורסם בכתובת הזו מיד לאחר התקנת הגלופה.'}
        name={d.card.businessName || d.card.fullName}
      />
    </div>
  );
}

// 10/11 ─ Summary & submit
function Summary({ d, token, set, back, go }: P) {
  const toast = useToast();
  const submit = useMutation({ mutationFn: () => api.post<Draft>(`/api/register/${token}/submit`), onSuccess: set, onError: toast.err });
  const rows: [string, ReactNode, Screen][] = [
    ['תחום', d.category?.name, 'category'],
    ['שם', d.details.fullName, 'details'],
    ['עסק', d.details.businessName, 'details'],
    ['טלפון', <span className="num">{d.details.phone?.replace('+972', '0')}</span>, 'details'],
    ['מסלול', <>{d.plan?.name} · <span className="num">{ils(d.priceMonthly)}</span> לחודש</>, 'plan'],
    ['דמי הצטרפות', <span className="num">{ils(d.joinFee)}</span>, 'plan'],
  ];
  return (
    <div>
      <Title sub={`הבקשה תישלח ל${d.host?.name ?? 'בית העסק'} לאישור. לאחר האישור נשלח אליך קישור לתשלום דמי ההצטרפות.`}>סיכום ושליחה</Title>
      <Card pad={false}>
        {rows.map(([k, v, s]) => (
          <div key={k} className="flex items-center justify-between px-5 py-3.5 border-b border-paper-100 last:border-0 text-sm">
            <span className="text-ink-400 w-28 shrink-0">{k}</span><span className="flex-1 font-medium">{v}</span>
            <button className="text-brand-700 text-xs" onClick={() => go(s)}>עריכה</button>
          </div>
        ))}
      </Card>
      {d.plan?.features.card && d.card && <div className="mt-5 grid gap-2"><CardPreview data={d.card} template={d.template} icon={d.category?.icon} imageUrl={d.cardImageUrl} category={d.category?.name} compact />{d.cardUrl && <div className="text-center text-xs text-ink-500">הכרטיס שמור בכתובת <span className="ltr font-medium">{d.cardUrl.replace(/^https?:\/\//, '')}</span> · <button className="text-brand-700 underline" onClick={() => go('card')}>עריכה</button></div>}</div>}
      <Notice tone="sand" className="mt-5">לא יבוצע חיוב בשלב זה. החיוב החודשי יתחיל רק לאחר התקנת הגלופה.</Notice>
      <Nav back={back}><Button size="lg" loading={submit.isPending} onClick={() => submit.mutate()}>שליחת הבקשה לבית העסק</Button></Nav>
    </div>
  );
}

// 11b ─ Pending host / rejected
function PendingHost({ d, token, onChange }: { d: Draft; token: string; onChange: (d: Draft) => void }) {
  const toast = useToast();
  const expired = d.approval?.status === 'EXPIRED';
  const resend = useMutation({ mutationFn: () => api.post<Draft>(`/api/register/${token}/resend-approval`), onSuccess: (v) => { onChange(v); toast.ok('הבקשה נשלחה שוב'); }, onError: toast.err });
  return (
    <div className="text-center">
      <div className="mx-auto size-20 rounded-full bg-brand-100 text-brand-600 grid place-items-center ring-pulse"><Hourglass className="size-9" aria-hidden="true" /></div>
      <h1 className="text-2xl font-semibold mt-5">הבקשה נשלחה ל{d.host?.name ?? 'בית העסק'}</h1>
      <p className="text-ink-500 mt-2 leading-7">ברגע שבית העסק יאשר, נשלח אליך הודעת וואטסאפ עם קישור להשלמת ההרשמה ותשלום דמי ההצטרפות. אפשר לסגור את הדף.</p>
      {expired && (
        <Notice tone="amber" className="mt-6 text-right" title="תוקף הבקשה פג">בית העסק לא הגיב בזמן. אפשר לשלוח את הבקשה שוב.
          <div className="mt-3"><Button size="sm" loading={resend.isPending} onClick={() => resend.mutate()}>שליחה חוזרת</Button></div>
        </Notice>
      )}
      {d.approval && <div className="text-xs text-ink-400 mt-6">נשלח ב-{date(d.approval.sentAt)}</div>}
    </div>
  );
}
function Rejected() {
  return (
    <div className="text-center">
      <div className="mx-auto size-20 rounded-full bg-paper-200 text-ink-500 grid place-items-center"><HeartHandshake className="size-9" aria-hidden="true" /></div>
      <h1 className="text-2xl font-semibold mt-5">הפעם בית העסק לא אישר</h1>
      <p className="text-ink-500 mt-2 leading-7">לא בוצע שום חיוב. נשמח לעזור לך למצוא בית עסק מארח אחר – צוות השירות שלנו יחזור אליך.</p>
    </div>
  );
}

// 12 ─ Terms & payment
function Payment({ d, token }: { d: Draft; token: string }) {
  const toast = useToast();
  const [ok, setOk] = useState(false);
  const [open, setOpen] = useState(false);
  const pay = useMutation({ mutationFn: () => api.post<{ hostedUrl: string }>(`/api/register/${token}/pay`, { agreementVersion: d.agreement?.version, consent: ok }), onSuccess: (r) => { location.href = r.hostedUrl; }, onError: toast.err });
  return (
    <div>
      <Title sub={`${d.host?.name ?? 'בית העסק'} אישר את הצטרפותך. נותר רק לאשר את התנאים ולשלם את דמי ההצטרפות.`}>כמעט סיימנו</Title>
      {d.status === 'PAYMENT_FAILED' && <Notice tone="red" className="mb-4" title="התשלום לא עבר">{d.payment?.failureReason ?? 'נסו שוב או השתמשו בכרטיס אחר.'}</Notice>}
      <Card pad={false}>
        <div className="flex justify-between px-5 py-4 border-b border-paper-100"><span className="text-ink-500">דמי הצטרפות (חד-פעמי)</span><span className="font-semibold num">{ils(d.joinFee)}</span></div>
        <div className="flex justify-between px-5 py-4"><span className="text-ink-500">מנוי {d.plan?.name} – החל מההתקנה</span><span className="num">{ils(d.priceMonthly)} / חודש</span></div>
      </Card>
      <Card className="mt-4">
        <Checkbox checked={ok} onChange={setOk}>קראתי ואני מסכים/ה ל<button className="underline text-brand-700" onClick={(e) => { e.preventDefault(); setOpen(!open); }}>{d.agreement?.title ?? 'תנאי ההתקשרות'}</button> (גרסה <span className="num">{d.agreement?.version}</span>)</Checkbox>
        {open && <div className="mt-3 max-h-64 overflow-y-auto text-sm text-ink-600 whitespace-pre-line bg-paper-50 rounded-xl p-4 leading-6">{d.agreement?.body}</div>}
      </Card>
      <p className="text-xs text-ink-400 mt-4 leading-5">התשלום מתבצע בעמוד מאובטח של ספק הסליקה. פרטי הכרטיס אינם נשמרים במערכת Trust Match.</p>
      <Nav><Button size="lg" variant="teal" disabled={!ok} loading={pay.isPending} onClick={() => pay.mutate()}>תשלום <span className="num">{ils(d.joinFee)}</span> והשלמת ההרשמה</Button></Nav>
    </div>
  );
}

// 13 ─ Done
function Done({ d }: { d: Draft }) {
  return (
    <div className="text-center">
      <div className="relative mx-auto size-24">
        <div className="absolute inset-0 rounded-full bg-success-50 scale-in" aria-hidden="true" />
        <div className="absolute inset-2 rounded-full bg-gradient-to-br from-success-500 to-success-700 grid place-items-center shadow-[0_16px_32px_-12px_rgb(7_132_97/.6)] ring-pulse scale-in"><svg viewBox="0 0 24 24" className="size-11 text-white" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true"><path className="check-draw" d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
      </div>
      <h1 className="text-[28px] font-semibold tracking-[-0.02em] mt-6 rise">ברוכים הבאים ל-Trust Match!</h1>
      <p className="text-ink-500 mt-2 leading-7">התשלום התקבל וההצטרפות הושלמה. שלחנו אליך הודעת וואטסאפ עם קישור לאזור האישי.</p>
      <Card className="mt-6 text-right">
        <ol className="grid gap-2.5 text-sm mb-4 pb-4 border-b border-paper-100">
          {([['ההרשמה הושלמה', true], ['בית העסק אישר', true], ['דמי ההצטרפות שולמו', true], ['הכנת הגלופה', false], ['התקנה והפעלה', false]] as const).map(([l, ok]) => (
            <li key={l} className={cx('flex items-center gap-3', !ok && 'text-ink-400')}><span className={cx('size-6 rounded-full grid place-items-center', ok ? 'bg-brand-600 text-white' : 'bg-paper-100 ring-1 ring-paper-300')}>{ok && <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />}</span>{l}</li>
          ))}
        </ol>
        <div className="grid gap-3 text-sm">
          <div className="flex justify-between"><span className="text-ink-400">מספר מפרסם</span><span className="font-semibold num">{d.completion?.advCode}</span></div>
          <div className="flex justify-between"><span className="text-ink-400">מועד התקנה משוער</span><span className="font-medium">{d.completion?.expectedInstallDate ? date(d.completion.expectedInstallDate) : 'יעודכן בקרוב'}</span></div>
          <div className="flex justify-between"><span className="text-ink-400">החיוב החודשי</span><span>מתחיל לאחר ההתקנה</span></div>
        </div>
      </Card>
      <div className="mt-6 grid"><a href="/login" className="press inline-flex items-center justify-center gap-2 h-12 rounded-xl bg-brand-600 text-white font-medium shadow-glow hover:bg-brand-700">לאזור האישי<ArrowLeft className="size-4" aria-hidden="true" /></a></div>
    </div>
  );
}
