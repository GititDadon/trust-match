// Public marketing landing page (/): hero with plaque + digital-card renders, how the network works, benefits per
// audience, live plan comparison (the same plans the signup offers), FAQ and clear join CTAs. Every number shown is
// read from the API (catalog, plans); the card in the phone mock-up is an illustration and is labelled as such.
// Joining keeps the host-business association from the spec: via the host's join code/QR, or directly – in which case
// the team assigns a host business before anything is charged.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, Check, ChevronDown, CreditCard, Handshake, IdCard, MessageCircle, QrCode, ScanLine, ShieldCheck, Sparkles, Store, TrendingUp, Users, Wrench, type LucideIcon } from 'lucide-react';
import { api } from '../../lib/api';
import { ils } from '../../lib/format';
import { useIsSandbox } from '../../lib/env';
import { IconSvg, Logo, SandboxRibbon, cx } from '../../ui/kit';
import { CardPreview, PlaqueBoard, type CardData } from '../../ui/brand';
import { Reveal } from '../../ui/motion';

type Cat = { id: string; name: string; icon: string };
type Plan = { id: string; code: string; name: string; description: string | null; monthlyPrice: number; joinFee: number; features: Record<string, boolean>; highlights: string[] };

const DEMO_CARD: CardData = {
  fullName: 'נועה לוי', businessName: 'לוי – עיצוב פנים', title: 'מעצבת פנים', description: 'תכנון ועיצוב דירות ומשרדים, מהסקיצה ועד המפתח.',
  services: ['תכנון מטבחים', 'הום סטיילינג', 'ליווי שיפוץ'], whatsapp: '0500000000', phone: '0500000000',
};

function PrimaryCta({ children, to = '/register', className }: { children: ReactNode; to?: string; className?: string }) {
  return (
    <Link to={to} className={cx('press group inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl bg-brand-600 text-white font-medium shadow-[0_1px_2px_rgb(23_32_57/.2),inset_0_1px_0_rgb(255_255_255/.18)] hover:bg-brand-700 hover:shadow-glow transition', className)}>
      {children}<ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}

function SectionHead({ eyebrow, title, text }: { eyebrow: string; title: ReactNode; text?: string }) {
  return (
    <Reveal className="max-w-2xl mx-auto text-center">
      <div className="inline-flex items-center gap-1.5 rounded-full bg-brand-100 text-brand-700 px-3 py-1 text-[12.5px] font-medium">{eyebrow}</div>
      <h2 className="text-[30px] sm:text-[40px] leading-[1.12] font-semibold tracking-[-0.03em] text-ink-900 mt-4">{title}</h2>
      {text && <p className="text-ink-500 text-[16.5px] leading-8 mt-4">{text}</p>}
    </Reveal>
  );
}

/** Hero visual: the plaque board at the host business + the digital card it leads to, with gently floating notes. */
function HeroVisual({ cats }: { cats: Cat[] }) {
  return (
    <div className="relative mx-auto w-full max-w-[540px] h-[520px] sm:h-[560px]" aria-hidden="true">
      <div className="absolute inset-x-6 top-10 bottom-6 rounded-[48px] bg-[radial-gradient(60%_60%_at_60%_40%,rgb(87_73_231/.28),transparent_70%)] blur-2xl" />
      {/* phone with the digital card */}
      <div className="absolute end-0 sm:end-2 top-2 w-[250px] sm:w-[270px] rounded-[38px] bg-ink-900 p-2.5 shadow-[0_40px_80px_-24px_rgb(23_32_57/.55)] ring-1 ring-white/10 float-slow">
        <div className="absolute top-3.5 left-1/2 -translate-x-1/2 h-5 w-20 rounded-full bg-black z-10" />
        <div className="rounded-[30px] overflow-hidden bg-paper-100 h-[470px] sm:h-[510px] relative">
          <div className="scale-[.86] origin-top -mb-[14%] pt-5"><CardPreview data={DEMO_CARD} template="CLASSIC" icon={cats[0]?.icon} hostName="מכולת השכונה" category={cats[0]?.name ?? 'עיצוב פנים'} compact /></div>
          <div className="absolute bottom-0 inset-x-0 h-16 bg-gradient-to-t from-paper-100 to-transparent" />
        </div>
      </div>
      {/* plaque board */}
      <div className="absolute start-0 bottom-0 w-[230px] sm:w-[262px] -rotate-3 float">
        <PlaqueBoard hostName="מכולת השכונה" icon={cats[0]?.icon} name={cats[0]?.name ?? 'עיצוב פנים'} neighbours={cats.slice(1, 6)} />
      </div>
      {/* floating notes */}
      <div className="absolute start-6 sm:start-10 top-10 rounded-2xl bg-white/90 backdrop-blur shadow-lift ring-1 ring-ink-800/5 ps-2.5 pe-4 py-2.5 flex items-center gap-3 float">
        <span className="size-9 rounded-xl bg-brand-100 text-brand-600 grid place-items-center"><ScanLine className="size-[18px]" /></span>
        <span className="leading-tight"><span className="block text-[13px] font-semibold text-ink-900">סריקה חדשה</span><span className="block text-[11.5px] text-ink-500">מהגלופה במכולת השכונה</span></span>
      </div>
      <div className="absolute end-[200px] sm:end-[230px] top-[240px] rounded-2xl bg-white/90 backdrop-blur shadow-lift ring-1 ring-ink-800/5 ps-2.5 pe-4 py-2.5 flex items-center gap-3 float-slow">
        <span className="size-9 rounded-xl bg-success-50 text-success-600 grid place-items-center"><MessageCircle className="size-[18px]" /></span>
        <span className="leading-tight"><span className="block text-[13px] font-semibold text-ink-900">פנייה בוואטסאפ</span><span className="block text-[11.5px] text-ink-500">ישירות לבעל המקצוע</span></span>
      </div>
      <span className="absolute -bottom-1 end-4 text-[11px] text-ink-400">הדמיה</span>
    </div>
  );
}

const STEPS: [LucideIcon, string, string][] = [
  [Handshake, 'בית העסק ממליץ', 'מכולת, מספרה או בית קפה שכונתי מאשרים את בעלי המקצוע שהם סומכים עליהם.'],
  [Wrench, 'הגלופה מותקנת', 'גלופת עץ ומתכת עם קוד QR ייחודי מותקנת על לוח ההמלצות בבית העסק.'],
  [ScanLine, 'הלקוח סורק', 'השכנים סורקים את הקוד בטלפון – בלי אפליקציה ובלי חיפושים.'],
  [MessageCircle, 'פנייה ישירה', 'הסריקה מובילה לוואטסאפ של בעל המקצוע או לכרטיס הביקור הדיגיטלי שלו.'],
];

const AUDIENCES: [LucideIcon, string, string, string[]][] = [
  [BadgeCheck, 'לבעלי מקצוע', 'נוכחות קבועה במקום שהשכנים כבר סומכים עליו.', ['משלמים רק אחרי שבית העסק אישר', 'החיוב החודשי מתחיל מההתקנה', 'כרטיס ביקור דיגיטלי במסלול פלוס', 'נתוני סריקות ופניות באזור האישי']],
  [Store, 'לבתי עסק מארחים', 'ממליצים על אנשי מקצוע שאתם מכירים, ומרוויחים מזה.', ['אישור או דחייה של כל מצטרף', 'תשלום חודשי על כל מנוי פעיל', 'לוח המלצות מעוצב בבית העסק', 'אזור אישי עם סטטוס ותשלומים']],
  [Users, 'ללקוחות בשכונה', 'בעל מקצוע מומלץ, במרחק סריקה אחת.', ['המלצה של עסק מוכר מהשכונה', 'וואטסאפ או כרטיס ביקור בלחיצה', 'בלי פרסומות ובלי הרשמה', 'שמירת איש קשר לטלפון']],
];

const FAQ: [string, string][] = [
  ['מתי מחייבים אותי?', 'דמי ההצטרפות נגבים רק אחרי שבית העסק המארח אישר את ההצטרפות. החיוב החודשי מתחיל רק מיום התקנת הגלופה.'],
  ['איך נקבע בית העסק המארח?', 'בדרך כלל מצטרפים דרך קוד ההצטרפות של בית העסק שממליץ עליכם. אפשר גם להירשם ישירות כאן – הצוות ישייך אתכם לבית עסק מארח, ותשלום יתבצע רק לאחר אישורו.'],
  ['מה ההבדל בין ה-QR שעל הגלופה לבין כרטיס הביקור?', 'ה-QR שעל הגלופה הפיזית הוא קבוע ומנותב לפי המסלול שלכם – לוואטסאפ או לכרטיס הביקור. לכרטיס הביקור יש גם קישור משלו לשיתוף, שאפשר לשלוח ללקוחות בכל ערוץ.'],
  ['מה מקבלים במסלול פלוס?', 'בנוסף לגלופה, כרטיס ביקור דיגיטלי מעוצב עם תצוגה מקדימה, עריכה עצמית וקישור קבוע לשיתוף. פרטי המסלולים המעודכנים מופיעים בטבלת ההשוואה.'],
  ['איפה רואים את הנתונים?', 'באזור האישי: סטטוס הכנת הגלופה והתקנתה, מספר הסריקות והפניות, פרטי המנוי ועריכת הכרטיס – מותאם במיוחד לנייד.'],
  ['איך נכנסים לאזור האישי?', 'עם מספר הנייד בלבד – נשלח קוד חד-פעמי, בלי סיסמאות.'],
];

function PlanCompare({ plans }: { plans: Plan[] }) {
  if (!plans.length) return <div className="grid md:grid-cols-2 gap-5 max-w-4xl mx-auto">{[0, 1].map((i) => <div key={i} className="skeleton h-96 rounded-3xl" />)}</div>;
  const best = plans.find((p) => p.features?.card) ?? plans.at(-1)!;
  return (
    <div className={cx('grid gap-5 max-w-4xl mx-auto', plans.length > 2 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
      {plans.map((p, i) => {
        const hot = p.id === best.id;
        return (
          <Reveal key={p.id} delay={i * 90} className={cx('relative rounded-3xl p-7 flex flex-col', hot ? 'bg-ink-900 text-white shadow-[0_30px_60px_-20px_rgb(87_73_231/.45)] ring-1 ring-brand-500/40' : 'bg-white border border-paper-200 shadow-card')}>
            {hot && <div className="absolute -top-3 start-7 rounded-full bg-brand-600 text-white text-[12px] font-semibold px-3 py-1 shadow-glow inline-flex items-center gap-1"><Sparkles className="size-3.5" aria-hidden="true" />הכי משתלם</div>}
            <div className={cx('text-[15px] font-semibold', hot ? 'text-brand-200' : 'text-brand-700')}>{p.name}</div>
            {p.description && <p className={cx('text-[14px] mt-1.5 leading-6', hot ? 'text-white/65' : 'text-ink-500')}>{p.description}</p>}
            <div className="mt-6 flex items-baseline gap-1.5"><span className="text-[44px] leading-none font-semibold tracking-[-0.03em] num">{ils(p.monthlyPrice)}</span><span className={hot ? 'text-white/60' : 'text-ink-400'}>/ חודש</span></div>
            <div className={cx('text-[13px] mt-2', hot ? 'text-white/55' : 'text-ink-400')}>+ דמי הצטרפות חד-פעמיים <span className="num">{ils(p.joinFee)}</span>, רק אחרי אישור בית העסק</div>
            <ul className="grid gap-3 mt-7 text-[14.5px] flex-1">
              {(p.highlights ?? []).map((h) => <li key={h} className="flex gap-2.5"><span className={cx('mt-0.5 size-5 rounded-full grid place-items-center shrink-0', hot ? 'bg-brand-500/25 text-brand-200' : 'bg-brand-100 text-brand-600')}><Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" /></span>{h}</li>)}
            </ul>
            <Link to="/register" className={cx('press mt-8 inline-flex items-center justify-center gap-2 h-12 rounded-xl font-medium transition', hot ? 'bg-brand-600 text-white hover:bg-brand-500' : 'bg-paper-100 text-ink-900 hover:bg-brand-100 hover:text-brand-800')}>הצטרפות במסלול {p.name}<ArrowLeft className="size-4" aria-hidden="true" /></Link>
          </Reveal>
        );
      })}
    </div>
  );
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="max-w-3xl mx-auto divide-y divide-paper-200 rounded-3xl bg-white border border-paper-200 shadow-card">
      {FAQ.map(([q, a], i) => {
        const on = open === i;
        return (
          <div key={q}>
            <h3><button type="button" aria-expanded={on} aria-controls={`faq-${i}`} id={`faq-q-${i}`} onClick={() => setOpen(on ? null : i)} className="w-full flex items-center justify-between gap-4 text-right px-6 py-5 text-[16px] font-medium text-ink-900 hover:text-brand-700 transition-colors">
              {q}<ChevronDown className={cx('size-5 text-ink-400 shrink-0 transition-transform duration-300', on && 'rotate-180 text-brand-600')} aria-hidden="true" />
            </button></h3>
            <div id={`faq-${i}`} role="region" aria-labelledby={`faq-q-${i}`} className={cx('grid transition-[grid-template-rows] duration-300 ease-[var(--ease-out)]', on ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
              <div className="overflow-hidden"><p className="px-6 pb-5 text-ink-500 leading-7 text-[15px]">{a}</p></div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Home() {
  const sandbox = useIsSandbox();
  const cat = useQuery({ queryKey: ['catalog'], queryFn: () => api.get<Cat[]>('/api/register/catalog') });
  const plansQ = useQuery({ queryKey: ['public-plans'], queryFn: () => api.get<Plan[]>('/api/register/plans') });
  const n = cat.data ?? [];
  const plans = plansQ.data ?? [];
  const from = plans.length ? Math.min(...plans.map((p) => p.monthlyPrice)) : null;
  return (
    <div className="min-h-dvh bg-paper-100 overflow-x-clip">
      {sandbox && <SandboxRibbon />}
      <header className="sticky top-0 z-30 bg-paper-100/75 backdrop-blur-xl border-b border-ink-800/[.06]">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <Link to="/" aria-label="Trust Match – דף הבית"><Logo /></Link>
          <nav aria-label="ניווט בדף" className="hidden md:flex items-center gap-1 text-[14px] text-ink-500">
            {[['#how', 'איך זה עובד'], ['#benefits', 'יתרונות'], ['#plans', 'מסלולים'], ['#faq', 'שאלות נפוצות']].map(([h, l]) => <a key={h} href={h} className="px-3 py-2 rounded-lg hover:text-ink-900 hover:bg-ink-800/[.04] transition-colors">{l}</a>)}
          </nav>
          <div className="flex items-center gap-1.5">
            <Link to="/login" className="press hidden sm:inline-flex px-3.5 h-9 items-center rounded-lg text-[14px] text-ink-700 hover:bg-ink-800/[.05]">כניסה</Link>
            <Link to="/register" className="press inline-flex px-4 h-9 items-center rounded-lg bg-ink-900 text-white text-[14px] font-medium hover:bg-ink-700">הצטרפות</Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative">
        <div className="absolute inset-0 grid-bg [mask-image:radial-gradient(70%_60%_at_50%_0%,black,transparent)]" aria-hidden="true" />
        <div className="relative max-w-6xl mx-auto px-5 pt-14 sm:pt-20 pb-16 sm:pb-24 grid lg:grid-cols-[1.05fr_1fr] gap-12 lg:gap-8 items-center">
          <div className="stagger text-center lg:text-right">
            <a href="#how" className="inline-flex items-center gap-2 rounded-full bg-white border border-paper-200 ps-1.5 pe-3 py-1 text-[13px] text-ink-600 shadow-card hover:border-brand-200 transition-colors"><span className="rounded-full bg-brand-600 text-white px-2 py-px text-[11.5px] font-medium">חדש</span>רשת ההמלצות של העסקים השכונתיים</a>
            <h1 className="text-[40px] sm:text-[58px] leading-[1.04] font-semibold tracking-[-0.035em] text-ink-900 mt-6">ההמלצה של העסק השכונתי. <span className="text-gradient">בסריקה אחת.</span></h1>
            <p className="text-ink-500 text-[17px] sm:text-[19px] mt-6 leading-8 max-w-xl mx-auto lg:mx-0">גלופות QR ממותגות בבתי עסק מקומיים מחברות לקוחות לבעלי מקצוע שהעסק סומך עליהם – ישירות לוואטסאפ או לכרטיס ביקור דיגיטלי.</p>
            <div className="flex flex-wrap gap-3 mt-9 justify-center lg:justify-start">
              <PrimaryCta>להצטרפות כבעל מקצוע</PrimaryCta>
              <a href="#plans" className="press inline-flex items-center h-12 px-6 rounded-xl bg-white border border-paper-200 text-ink-800 hover:border-ink-300 shadow-card">השוואת מסלולים</a>
            </div>
            <ul className="flex flex-wrap gap-x-6 gap-y-2 mt-8 text-[13.5px] text-ink-500 justify-center lg:justify-start">
              {['תשלום רק אחרי אישור בית העסק', 'חיוב חודשי מההתקנה', from ? `החל מ-${ils(from)} לחודש` : null].filter(Boolean).map((t) => <li key={t} className="inline-flex items-center gap-1.5"><Check className="size-4 text-success-600" strokeWidth={2.5} aria-hidden="true" />{t}</li>)}
            </ul>
          </div>
          <HeroVisual cats={n} />
        </div>
      </section>

      {/* Proof strip */}
      <section className="border-y border-paper-200 bg-white">
        <div className="max-w-6xl mx-auto px-5 py-8 grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
          {([[QrCode, n.length ? `${n.length}` : '—', 'תחומי מקצוע ברשת'], [ShieldCheck, '100%', 'מצטרפים באישור בית העסק'], [CreditCard, '0 ₪', 'עד שבית העסק מאשר'], [IdCard, 'QR + כרטיס', 'וואטסאפ או כרטיס דיגיטלי']] as [LucideIcon, string, string][]).map(([I, v, l], i) => (
            <Reveal key={l} delay={i * 70}><I className="size-5 mx-auto text-brand-600" aria-hidden="true" /><div className="text-[22px] font-semibold tracking-tight text-ink-900 mt-2 num">{v}</div><div className="text-[13px] text-ink-500 mt-0.5">{l}</div></Reveal>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="max-w-6xl mx-auto px-5 py-20 sm:py-28 scroll-mt-16">
        <SectionHead eyebrow="איך זה עובד" title={<>מהמלצה של שכן <span className="text-gradient">לפנייה בוואטסאפ</span></>} text="רשת של בתי עסק שכונתיים שממליצים על בעלי מקצוע – עם גלופה פיזית אחת וקוד QR חכם." />
        <ol className="relative grid sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-14">
          <div className="hidden lg:block absolute top-9 inset-x-[12%] h-px bg-gradient-to-l from-transparent via-brand-300 to-transparent" aria-hidden="true" />
          {STEPS.map(([I, t, x], i) => (
            <Reveal as="li" key={t} delay={i * 110} className="relative rounded-3xl bg-white border border-paper-200 shadow-card p-6 lift">
              <div className="flex items-center justify-between">
                <span className="relative size-12 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white grid place-items-center shadow-glow"><I className="size-[22px]" aria-hidden="true" /></span>
                <span className="text-[13px] font-semibold text-ink-300 num">0{i + 1}</span>
              </div>
              <h3 className="font-semibold text-[17px] text-ink-900 mt-5">{t}</h3>
              <p className="text-ink-500 mt-2 leading-7 text-[14.5px]">{x}</p>
            </Reveal>
          ))}
        </ol>
      </section>

      {/* Benefits */}
      <section id="benefits" className="bg-white border-y border-paper-200 scroll-mt-16">
        <div className="max-w-6xl mx-auto px-5 py-20 sm:py-28">
          <SectionHead eyebrow="יתרונות" title="כולם מרוויחים מהמלצה טובה" text="בעלי המקצוע, בתי העסק המארחים והלקוחות – כל צד מקבל בדיוק את מה שהוא צריך." />
          <div className="grid md:grid-cols-3 gap-5 mt-14">
            {AUDIENCES.map(([I, t, sub, pts], i) => (
              <Reveal key={t} delay={i * 110} className="rounded-3xl border border-paper-200 bg-paper-50 p-7 hover:border-brand-200 hover:bg-white transition-colors duration-300">
                <span className="size-11 rounded-xl bg-brand-100 text-brand-600 grid place-items-center"><I className="size-5" aria-hidden="true" /></span>
                <h3 className="font-semibold text-[19px] text-ink-900 mt-5">{t}</h3>
                <p className="text-ink-500 mt-1.5 text-[14.5px]">{sub}</p>
                <ul className="grid gap-2.5 mt-5 text-[14.5px] text-ink-700">{pts.map((p) => <li key={p} className="flex gap-2.5"><Check className="size-4 mt-1 text-brand-600 shrink-0" strokeWidth={2.5} aria-hidden="true" />{p}</li>)}</ul>
              </Reveal>
            ))}
          </div>
          <Reveal className="mt-6 rounded-3xl bg-ink-900 text-white p-7 sm:p-9 grid md:grid-cols-[1fr_auto] gap-6 items-center overflow-hidden relative">
            <div className="absolute -top-24 -start-24 size-72 rounded-full bg-brand-600/40 blur-3xl" aria-hidden="true" />
            <div className="relative flex gap-4 items-start">
              <span className="size-11 rounded-xl bg-white/10 grid place-items-center shrink-0"><TrendingUp className="size-5 text-brand-200" aria-hidden="true" /></span>
              <div><h3 className="font-semibold text-[19px]">נתונים אמיתיים, לא הערכות</h3><p className="text-white/65 mt-1.5 leading-7 text-[15px] max-w-xl">כל סריקה, כניסה לכרטיס ופנייה נמדדות ומוצגות באזור האישי – כדי שתדעו בדיוק מה ההמלצה מביאה לכם.</p></div>
            </div>
            <PrimaryCta className="relative">התחילו עכשיו</PrimaryCta>
          </Reveal>
        </div>
      </section>

      {/* Plans */}
      <section id="plans" className="max-w-6xl mx-auto px-5 py-20 sm:py-28 scroll-mt-16">
        <SectionHead eyebrow="מסלולים" title="מסלול פשוט, בלי הפתעות" text="דמי הצטרפות חד-פעמיים נגבים רק אחרי אישור בית העסק, והמנוי החודשי מתחיל רק מההתקנה." />
        <div className="mt-14"><PlanCompare plans={plans} /></div>
      </section>

      {/* Categories */}
      {n.length > 0 && (
        <section className="max-w-6xl mx-auto px-5 pb-20">
          <Reveal className="text-center"><h2 className="text-[22px] font-semibold tracking-tight text-ink-900">תחומים ברשת</h2></Reveal>
          <Reveal className="flex flex-wrap justify-center gap-2 mt-6">{n.map((c) => <span key={c.id} className="inline-flex items-center gap-2 bg-white border border-paper-200 rounded-full ps-2 pe-3.5 py-1.5 text-[14px] text-ink-700 shadow-card hover:border-brand-200 hover:text-brand-700 transition-colors"><IconSvg svg={c.icon} className="size-5 text-brand-600" />{c.name}</span>)}</Reveal>
        </section>
      )}

      {/* FAQ */}
      <section id="faq" className="bg-white border-y border-paper-200 scroll-mt-16">
        <div className="max-w-6xl mx-auto px-5 py-20 sm:py-28">
          <SectionHead eyebrow="שאלות נפוצות" title="כל מה שרציתם לדעת" />
          <div className="mt-12"><Faq /></div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="max-w-6xl mx-auto px-5 py-20">
        <Reveal className="relative overflow-hidden rounded-[32px] bg-[radial-gradient(120%_120%_at_100%_0%,#6a5df0_0%,#3a2fa4_40%,#172039_100%)] text-white px-6 py-14 sm:px-14 sm:py-16 text-center">
          <div className="absolute inset-0 opacity-[.12] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:18px_18px]" aria-hidden="true" />
          <h2 className="relative text-[30px] sm:text-[42px] font-semibold tracking-[-0.03em] leading-tight">הצטרפו לרשת ההמלצות של השכונה</h2>
          <p className="relative text-white/70 mt-4 text-[16.5px] max-w-xl mx-auto leading-8">ההרשמה לוקחת כמה דקות. תשלום רק אחרי שבית העסק המארח מאשר.</p>
          <div className="relative flex flex-wrap gap-3 justify-center mt-8">
            <Link to="/register" className="press group inline-flex items-center gap-2 h-12 px-6 rounded-xl bg-white text-ink-900 font-medium hover:bg-brand-50 shadow-lift">להצטרפות<ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" /></Link>
            <Link to="/login" className="press inline-flex items-center h-12 px-6 rounded-xl bg-white/10 ring-1 ring-white/25 text-white hover:bg-white/15">כניסה לאזור האישי</Link>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-paper-200 bg-white">
        <div className="max-w-6xl mx-auto px-5 py-8 flex flex-wrap items-center justify-between gap-4 text-[13px] text-ink-400">
          <Logo />
          <nav className="flex flex-wrap gap-4" aria-label="קישורים">
            <Link to="/login" className="hover:text-ink-800">אזור אישי</Link><Link to="/staff" className="hover:text-ink-800">כניסת צוות</Link>
            {sandbox && <Link to="/sandbox/inbox" className="hover:text-ink-800">תיבת הודעות (סביבת בדיקה)</Link>}
          </nav>
          <span>© Trust Match</span>
        </div>
      </footer>
    </div>
  );
}
