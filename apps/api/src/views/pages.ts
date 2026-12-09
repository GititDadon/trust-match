// Server-rendered public pages: digital card (fast, OG tags, < 1.5s on 4G — no JS bundle), neutral pages, fallback.
import { config } from '../config.js';
import fs from 'node:fs';
import path from 'node:path';
import { displayPhone, waDigits } from '../lib/phone.js';
import { safeSvg } from '../lib/svg.js';
import { iconSvg as iconSvgFallback } from '../ai/icons.js';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const BASE_CSS = `
*{box-sizing:border-box}html,body{margin:0}body{font-family:'IBM Plex Sans Hebrew','Segoe UI',Arial,sans-serif;background:#f8f7f4;color:#18181b;-webkit-font-smoothing:antialiased}
a{color:inherit}.wrap{max-width:460px;margin:0 auto;min-height:100vh;background:#fff;box-shadow:0 0 40px rgba(15,35,64,.08)}
.brand{font-size:12px;color:#64748b;text-align:center;padding:18px 0 28px}.brand b{color:#8a6326}`;

export function neutralPage(title: string, body: string, status = 200) {
  return {
    status,
    html: `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · ${esc(config.brandName)}</title><style>${fontFace()}${BASE_CSS}
.n{padding:64px 28px;text-align:center}.n .logo{width:64px;height:64px;border-radius:16px;background:#18181b;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:20px}
.n h1{font-size:22px;margin:0 0 10px}.n p{color:#475569;line-height:1.7;margin:0 0 24px}.btn{display:inline-block;background:#18181b;color:#fff;text-decoration:none;padding:14px 22px;border-radius:14px;font-weight:700}</style></head>
<body><main class="wrap"><div class="n"><div class="logo" aria-hidden="true">◆</div><h1>${esc(title)}</h1><p>${body}</p><a class="btn" href="/">לאתר ${esc(config.brandName)}</a></div>
<div class="brand">◆ חלק מרשת ההמלצות · <b>${esc(config.brandName)}</b></div></main></body></html>`,
  };
}

export function fallbackPage() {
  return neutralPage('השירות יחזור בקרוב', 'אנחנו מבצעים עבודת תחזוקה קצרה. נסו לסרוק שוב בעוד מספר דקות.', 503);
}

// Three card templates (chosen by the advertiser). They differ in layout, typography and rhythm, not only colour:
//  CLASSIC – centred identity card floating over a navy band (consulting, offices).
//  BOLD    – full-bleed colour band with the identity beside the logo, tile grids and a fixed call bar (field trades).
//  WARM    – cream paper, wood-grain header, serif display type, open sections with ornaments (personal / boutique).
const TEMPLATES = {
  CLASSIC: { hero: '#18181b', glow: 'rgba(196,154,82,.22)', accent: '#8a6326', accentDeep: '#6d4d1d', tint: '#f5ebd8', ink: '#18181b', display: "'IBM Plex Sans Hebrew',system-ui,sans-serif", page: '#f8f7f4' },
  BOLD: { hero: '#1e3a8a', glow: 'rgba(125,211,252,.30)', accent: '#1d4ed8', accentDeep: '#1e3a8a', tint: '#eef4ff', ink: '#0b1f4d', display: "'IBM Plex Sans Hebrew',system-ui,sans-serif", page: '#f4f6fb' },
  WARM: { hero: '#6b4423', glow: 'rgba(251,191,36,.22)', accent: '#8b5a2b', accentDeep: '#5c3a1c', tint: '#f6ecdd', ink: '#2b1a0e', display: "'Frank Ruhl Libre','IBM Plex Sans Hebrew',Georgia,serif", page: '#faf5ec' },
} as const;

/** Layout rules per template, layered over the shared base styles (same markup, same links and tracking). */
function templateCss(k: keyof typeof TEMPLATES, ctas: number) {
  const t = TEMPLATES[k] ?? TEMPLATES.CLASSIC;
  if (k === 'BOLD') return `
.hero{background:${t.hero};padding:18px 22px 8px}.hero:after{display:none}
.id{margin:0;border-radius:0;background:${t.hero};color:#fff;text-align:right;padding:14px 22px 26px;box-shadow:none;display:grid;grid-template-columns:auto 1fr;column-gap:16px;align-items:center}
.id>.av{grid-row:span 3;margin:0;width:88px;height:88px;border-radius:20px;box-shadow:0 0 0 3px rgba(255,255,255,.9)}
.id h1{margin:0;font-size:24px;font-weight:900;letter-spacing:-.02em}.id .who{color:rgba(255,255,255,.82)}
.id .role{justify-self:start;background:rgba(255,255,255,.14);color:#fff;margin-top:8px;border-radius:8px}
.id .socials{grid-column:1/-1;justify-content:flex-start}.id .so{background:rgba(255,255,255,.12);color:#fff;border-radius:12px}
.ctas{position:fixed;z-index:5;bottom:0;left:50%;transform:translateX(-50%);width:min(480px,100%);margin:0;padding:10px 14px calc(10px + env(safe-area-inset-bottom));background:rgba(255,255,255,.94);backdrop-filter:blur(10px);box-shadow:0 -8px 24px -12px rgba(15,35,64,.3);grid-template-columns:repeat(${Math.max(ctas, 1)},1fr)}
.cta{border-radius:12px;height:52px}.call{background:${t.accent};box-shadow:none}.wa{background:#15803d;box-shadow:none}
section.blk{margin:12px 14px 0;border-radius:14px;padding:18px}.blk h2{color:${t.accentDeep};text-transform:none;letter-spacing:.02em;font-size:14px}
.chips{display:grid;grid-template-columns:1fr 1fr;gap:8px}.chips li{border-radius:10px;padding:12px;background:${t.tint};font-weight:600;align-items:flex-start}
.blk .row{border:0;background:${t.tint};border-radius:12px;padding:10px 12px;margin-top:8px}.rt small{color:#475569}.blk .row:first-of-type{margin-top:0}.ri{background:#fff;border-radius:10px}
.acts{margin:12px 14px 0}.act{border-radius:12px}
.foot{padding-bottom:calc(${ctas ? 96 : 28}px + env(safe-area-inset-bottom))}
@media(min-width:560px){.wrap{overflow:visible}.hero{border-radius:32px 32px 0 0}}`;
  if (k === 'WARM') return `
body{background:#efe6d6}@media(min-width:560px){body{background:radial-gradient(1000px 500px at 50% -10%,rgba(214,178,110,.35),transparent),#ece2cf}}
.wrap{background:${t.page}}
.hero{background:repeating-linear-gradient(95deg,rgba(255,255,255,.05) 0 2px,transparent 2px 9px),repeating-linear-gradient(180deg,rgba(0,0,0,.04) 0 1px,transparent 1px 13px),linear-gradient(160deg,#9c6b3d,#6f4626);padding:20px 22px 92px}
.hero:after{display:none}.bar .dot{background:#d6b26e}
.id{background:transparent;box-shadow:none;margin-top:-66px;padding:0 26px 8px}
.av{border-radius:50%;box-shadow:0 0 0 4px ${t.page},0 0 0 6px #d6b26e,0 14px 30px -10px rgba(43,26,14,.45)}.av.ic{background:linear-gradient(160deg,#fff,${t.tint})}
h1{font-size:32px;font-weight:700;letter-spacing:0;margin-top:20px}.who{font-style:italic;color:#6b5440}
.role{background:transparent;border:1px solid #d6b26e;color:${t.accentDeep};border-radius:999px;font-weight:600}
.cta{border-radius:999px;height:52px}.call{background:${t.accentDeep};box-shadow:none}.wa{background:#2f6b3a;box-shadow:none}
.so{border-radius:50%;background:transparent;border:1px solid #d9c4a0;color:${t.accentDeep}}
section.blk{background:transparent;box-shadow:none;margin:6px 26px 0;padding:22px 0 6px;text-align:center;border-top:1px solid #e4d5bb;position:relative;border-radius:0}
section.blk:before{content:"◆";position:absolute;top:-9px;left:50%;transform:translateX(-50%);background:${t.page};color:#c2a26a;font-size:11px;padding:0 10px}
.blk h2{font-family:${t.display};font-size:18px;letter-spacing:0;color:${t.accentDeep};font-weight:700;margin-bottom:12px}
.about{font-size:17px;line-height:1.85;color:#3b2a1c}
.chips{justify-content:center;gap:4px 0}.chips li{background:transparent;padding:4px 10px;border-radius:0;font-size:15px;color:#3b2a1c}.chips li+li:before{content:"·";color:#c2a26a;margin-inline-end:10px}.chips li svg{display:none}
.blk .row{text-align:right;border-top:1px solid #efe3cf}.rt small,.areas{color:#6b5440}.foot{color:#6b5440}.ri{background:transparent;border:1px solid #e4d5bb;border-radius:50%}
.acts{margin:22px 26px 0}.act{border-radius:999px;border-color:#e4d5bb;background:transparent}
.foot b{color:${t.accentDeep}}`;
  return `
.hero{background:${t.hero}}.cta{box-shadow:none}.call{background:${t.accent}}.wa{background:#15803d}
.id{border-top:3px solid ${t.accent}}`;
}

export interface CardRenderInput {
  slug: string;
  template: keyof typeof TEMPLATES;
  data: Record<string, any>;
  iconSvg: string;
  /** CSP nonce for the inline beacon script (res.locals.cspNonce). */
  nonce?: string;
  imageUrl: string | null;
  source: string;
  preview?: boolean;
  category?: string | null;
}

const ICON: Record<string, string> = {
  website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  facebook: '<path d="M14 8h3V4h-3a4 4 0 00-4 4v2H8v4h2v8h4v-8h3l1-4h-4V8z"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/>',
  linkedin: '<path d="M4 9h4v11H4zM6 3a2 2 0 110 4 2 2 0 010-4zM10 9h4v2c1-2 6-3 6 2v7h-4v-6c0-2-2-2-2 0v6h-4z"/>',
  email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  phone: '<path d="M5 4h3l2 5-2.5 1.5a11 11 0 005 5L14 13l5 2v3a2 2 0 01-2 2A15 15 0 013 6a2 2 0 012-2"/>',
  whatsapp: '<path d="M4 20l1.3-3.9A8 8 0 1112 20a8 8 0 01-4.1-1.1z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 01-2-2l.8-1-1-2z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  save: '<path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};
const svg = (k: string, size = 20) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
const SOCIAL_LABEL: Record<string, string> = { website: 'אתר', facebook: 'פייסבוק', instagram: 'אינסטגרם', linkedin: 'לינקדאין' };
const safeUrl = (u: unknown) => (typeof u === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

// IBM Plex Sans Hebrew is bundled with the web app; the card page reuses those files (no third-party font request).
let fontCss: string | null = null;
let serifCss: string | null = null;
/** Frank Ruhl Libre (display serif of the WARM template), served from the web app's bundled font files. */
function serifFace() {
  if (serifCss !== null) return serifCss;
  serifCss = '';
  try {
    const dir = path.join(path.resolve(config.webDistDir), 'assets');
    const f = fs.readdirSync(dir).find((x) => /^frank-ruhl-libre-hebrew-wght-normal-.*\.woff2$/.test(x));
    const l = fs.readdirSync(dir).find((x) => /^frank-ruhl-libre-latin-wght-normal-.*\.woff2$/.test(x));
    if (f) serifCss += `@font-face{font-family:'Frank Ruhl Libre';font-style:normal;font-display:swap;font-weight:300 900;src:url(/assets/${f}) format('woff2');unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F}`;
    if (l) serifCss += `@font-face{font-family:'Frank Ruhl Libre';font-style:normal;font-display:swap;font-weight:300 900;src:url(/assets/${l}) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212,U+2215}`;
  } catch { /* fonts are optional */ }
  return serifCss;
}
function fontFace() {
  if (fontCss !== null) return fontCss;
  fontCss = '';
  try {
    const dir = path.join(path.resolve(config.webDistDir), 'assets');
    const files = fs.readdirSync(dir);
    for (const w of [400, 500, 600, 700]) {
      const f = files.find((x) => new RegExp(`^ibm-plex-sans-hebrew-hebrew-${w}-normal-.*\\.woff2$`).test(x));
      const l = files.find((x) => new RegExp(`^ibm-plex-sans-hebrew-latin-${w}-normal-.*\\.woff2$`).test(x));
      if (f) fontCss += `@font-face{font-family:'IBM Plex Sans Hebrew';font-style:normal;font-display:swap;font-weight:${w};src:url(/assets/${f}) format('woff2');unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F}`;
      if (l) fontCss += `@font-face{font-family:'IBM Plex Sans Hebrew';font-style:normal;font-display:swap;font-weight:${w};src:url(/assets/${l}) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212,U+2215}`;
    }
  } catch { /* fonts are optional */ }
  return fontCss;
}

/** Public digital business card (mobile first, no JS bundle). Only fields that were filled in are shown. */
export function cardPage(c: CardRenderInput) {
  const t = TEMPLATES[c.template] ?? TEMPLATES.CLASSIC;
  const d = c.data;
  const url = `${config.publicBaseUrl}/c/${c.slug}`;
  const name = String(d.fullName ?? '').trim();
  const biz = String(d.businessName ?? '').trim();
  const heading = biz || name;
  const role = String(d.title ?? '').trim() || c.category || '';
  const title = `${heading}${role ? ' · ' + role : ''}`;
  const desc = String(d.description ?? '').trim();
  const services: string[] = (Array.isArray(d.services) ? d.services : []).map((x: unknown) => String(x).trim()).filter(Boolean);
  const areas: string[] = (Array.isArray(d.serviceAreas) ? d.serviceAreas : []).map((x: unknown) => String(x).trim()).filter(Boolean);
  const address = String(d.address ?? '').trim();
  const wa = d.whatsapp ? waDigits(d.whatsapp) : '';
  const tel = typeof d.phone === 'string' && /^\+?\d{7,15}$/.test(d.phone) ? d.phone : '';
  const email = typeof d.email === 'string' && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(d.email) ? d.email : '';
  const socials = (['website', 'instagram', 'facebook', 'linkedin'] as const).map((k) => [k, safeUrl(d[k])] as const).filter(([, v]) => v) as [string, string][];
  const mapUrl = address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : '';
  const waText = encodeURIComponent(`שלום${name ? ' ' + name.split(' ')[0] : ''}, הגעתי דרך כרטיס הביקור הדיגיטלי שלך`);

  const avatar = c.imageUrl
    ? `<img class="av" src="${esc(c.imageUrl)}" alt="${esc(heading)}" width="112" height="112">`
    : `<div class="av ic" role="img" aria-label="${esc(c.category ?? 'סמל מקצועי')}">${safeSvg(c.iconSvg, iconSvgFallback('generic'))}</div>`;
  const primary = [
    wa && `<a class="cta wa" data-ch="WHATSAPP" href="https://wa.me/${esc(wa)}?text=${waText}" rel="noopener">${svg('whatsapp', 22)}<span>WhatsApp</span></a>`,
    tel && `<a class="cta call" data-ch="PHONE" href="tel:${esc(tel)}">${svg('phone', 22)}<span>חיוג</span></a>`,
  ].filter(Boolean);
  const contacts = [
    tel && `<a class="row" data-ch="PHONE" href="tel:${esc(tel)}"><span class="ri">${svg('phone')}</span><span class="rt"><small>טלפון</small><b class="ltr">${esc(displayPhone(tel))}</b></span></a>`,
    wa && wa !== waDigits(tel || '') && `<a class="row" data-ch="WHATSAPP" href="https://wa.me/${esc(wa)}" rel="noopener"><span class="ri">${svg('whatsapp')}</span><span class="rt"><small>WhatsApp</small><b class="ltr">${esc(displayPhone(d.whatsapp))}</b></span></a>`,
    email && `<a class="row" data-ch="EMAIL" href="mailto:${esc(email)}"><span class="ri">${svg('email')}</span><span class="rt"><small>דוא״ל</small><b class="ltr">${esc(email)}</b></span></a>`,
    safeUrl(d.website) && `<a class="row" data-ch="WEBSITE" href="${esc(d.website)}" rel="noopener" target="_blank"><span class="ri">${svg('website')}</span><span class="rt"><small>אתר</small><b class="ltr">${esc(hostOf(d.website))}</b></span></a>`,
    address && `<a class="row" href="${esc(mapUrl)}" rel="noopener" target="_blank"><span class="ri">${svg('pin')}</span><span class="rt"><small>כתובת</small><b>${esc(address)}</b></span></a>`,
  ].filter(Boolean);
  const social = socials.filter(([k]) => k !== 'website').map(([k, v]) => `<a class="so" data-ch="${k.toUpperCase()}" href="${esc(v)}" rel="noopener" target="_blank" aria-label="${SOCIAL_LABEL[k]}">${svg(k, 22)}</a>`).join('');

  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(desc || role || 'כרטיס ביקור דיגיטלי')}"><meta name="theme-color" content="${t.accentDeep}">
<meta property="og:type" content="profile"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc || role || 'כרטיס ביקור דיגיטלי')}"><meta property="og:url" content="${esc(url)}">
${c.imageUrl && !c.preview ? `<meta property="og:image" content="${esc(config.publicBaseUrl + c.imageUrl)}">` : ''}<meta name="twitter:card" content="summary">
${c.preview ? '<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">' : ''}<link rel="canonical" href="${esc(url)}">
<style>${fontFace()}${c.template === 'WARM' ? serifFace() : ''}
*{box-sizing:border-box}html,body{margin:0}
body{font-family:'IBM Plex Sans Hebrew',system-ui,-apple-system,'Segoe UI',Arial,sans-serif;color:${t.ink};background:#eef0f3;-webkit-font-smoothing:antialiased;line-height:1.5}
@media(min-width:560px){body{background:radial-gradient(1200px 600px at 50% -10%,${t.glow},transparent),#e9ecf1;padding:32px 0}}
a{color:inherit;text-decoration:none}a:focus-visible,button:focus-visible{outline:3px solid ${t.accent};outline-offset:3px;border-radius:14px}
.ltr{direction:ltr;unicode-bidi:isolate}
.wrap{max-width:480px;margin:0 auto;background:#fbfbfa;min-height:100dvh;position:relative;overflow:hidden}
@media(min-width:560px){.wrap{min-height:auto;border-radius:32px;box-shadow:0 30px 80px -20px rgba(15,35,64,.35),0 0 0 1px rgba(15,35,64,.06)}}
.note{background:#fff7db;color:#6b4e00;text-align:center;font-size:13px;padding:9px 16px;font-weight:500}
.hero{background:${t.hero};color:#fff;padding:22px 22px 86px;position:relative;isolation:isolate}
.hero:before{content:"";position:absolute;inset:0;background:radial-gradient(420px 220px at 85% 0%,${t.glow},transparent 70%),radial-gradient(300px 200px at 0% 100%,rgba(255,255,255,.08),transparent 70%);z-index:-1}
.hero:after{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px);background-size:22px 22px;mask-image:linear-gradient(#000,transparent);z-index:-1}
.bar{display:flex;align-items:center;justify-content:space-between;font-size:12px;letter-spacing:.02em;opacity:.9}
.bar .mk{display:flex;align-items:center;gap:8px}.bar .dot{width:8px;height:8px;border-radius:2px;background:#d6b26e;transform:rotate(45deg)}
.ib{display:inline-grid;place-items:center;width:40px;height:40px;border-radius:14px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.18);color:#fff;cursor:pointer;backdrop-filter:blur(6px)}
.id{margin:-70px 20px 0;background:#fff;border-radius:28px;padding:0 22px 22px;text-align:center;box-shadow:0 18px 50px -18px rgba(15,35,64,.28),0 0 0 1px rgba(15,35,64,.05);position:relative}
.av{display:inline-grid;place-items:center;width:112px;height:112px;border-radius:30px;object-fit:cover;background:#fff;margin-top:-56px;box-shadow:0 12px 30px -8px rgba(15,35,64,.35),0 0 0 5px #fff;color:${t.accent}}
.av.ic{background:linear-gradient(160deg,#fff,${t.tint})}.av.ic svg{width:60px;height:60px}
h1{font-family:${t.display};font-size:26px;line-height:1.2;font-weight:800;margin:16px 0 4px;letter-spacing:-.01em}
.who{font-size:15px;color:#475569;font-weight:500}.role{display:inline-flex;align-items:center;gap:6px;margin-top:12px;padding:6px 14px;border-radius:999px;background:${t.tint};color:${t.accentDeep};font-weight:700;font-size:13px}
.ctas{display:grid;grid-template-columns:repeat(${Math.max(primary.length, 1)},1fr);gap:10px;margin-top:20px}
.cta{display:flex;align-items:center;justify-content:center;gap:8px;height:54px;border-radius:18px;font-weight:700;font-size:16px;color:#fff;transition:transform .15s ease,box-shadow .15s ease}
.cta:active{transform:scale(.98)}.wa{background:linear-gradient(160deg,#16a34a,#15803d);box-shadow:0 10px 22px -10px rgba(21,128,61,.7)}.call{background:linear-gradient(160deg,${t.accent},${t.accentDeep});box-shadow:0 10px 22px -10px ${t.accentDeep}}
.socials{display:flex;justify-content:center;gap:10px;margin-top:16px}.so{display:grid;place-items:center;width:46px;height:46px;border-radius:16px;background:${t.tint};color:${t.accentDeep}}
section.blk{margin:14px 20px 0;background:#fff;border-radius:24px;padding:20px 20px;box-shadow:0 0 0 1px rgba(15,35,64,.05)}
.blk h2{margin:0 0 10px;font-size:13px;font-weight:700;color:#64748b;letter-spacing:.06em}
.about{font-size:16px;line-height:1.75;color:#1e293b;margin:0;white-space:pre-line}
.chips{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}.chips li{display:inline-flex;align-items:center;gap:6px;padding:8px 13px;border-radius:14px;background:${t.tint};color:${t.ink};font-size:14px;font-weight:500}
.chips li svg{color:${t.accent}}.areas{margin-top:12px;font-size:14px;color:#475569}
.row{display:flex;align-items:center;gap:14px;padding:12px 4px;border-top:1px solid #f1f5f9}.row:first-of-type{border-top:0}
.ri{display:grid;place-items:center;width:42px;height:42px;border-radius:14px;background:${t.tint};color:${t.accentDeep};flex:none}
.rt{display:grid;min-width:0}.rt small{font-size:12px;color:#64748b}.rt b{font-weight:600;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.acts{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:16px 20px 0}
.act{display:flex;align-items:center;justify-content:center;gap:8px;height:52px;border-radius:18px;border:1px solid #e2e8f0;background:#fff;font:600 15px 'IBM Plex Sans Hebrew',system-ui,sans-serif;color:${t.ink};cursor:pointer}
.foot{text-align:center;font-size:12px;color:#5b6b80;padding:22px 0 calc(28px + env(safe-area-inset-bottom))}.foot b{color:${t.accent}}
.toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,20px);background:#0f172a;color:#fff;padding:10px 18px;border-radius:999px;font-size:14px;opacity:0;transition:all .2s;pointer-events:none}.toast.on{opacity:1;transform:translate(-50%,0)}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
${templateCss(c.template in TEMPLATES ? c.template : 'CLASSIC', primary.length)}
</style></head>
<body class="t-${String(c.template).toLowerCase()}"><main class="wrap">${config.demoMode ? '<div class="note" role="note">סביבת הדגמה – עסק ופרטי קשר בדויים</div>' : ''}${c.preview ? '<div class="note" role="note">תצוגה מקדימה פרטית – הכרטיס עדיין אינו ציבורי</div>' : ''}
<header class="hero"><div class="bar"><span class="mk"><span class="dot" aria-hidden="true"></span>כרטיס ביקור דיגיטלי</span><button type="button" class="ib" data-share aria-label="שיתוף הכרטיס">${svg('share', 18)}</button></div></header>
<section class="id" aria-label="פרטי העסק">${avatar}<h1>${esc(heading)}</h1>${biz && name ? `<div class="who">${esc(name)}</div>` : ''}${role ? `<div class="role">${esc(role)}</div>` : ''}
${primary.length ? `<div class="ctas">${primary.join('')}</div>` : ''}${social ? `<div class="socials">${social}</div>` : ''}</section>
${desc ? `<section class="blk"><h2>אודות</h2><p class="about">${esc(desc)}</p></section>` : ''}
${services.length || areas.length ? `<section class="blk"><h2>שירותים ותחומי התמחות</h2>${services.length ? `<ul class="chips">${services.map((x) => `<li>${svg('check', 16)}${esc(x)}</li>`).join('')}</ul>` : ''}${areas.length ? `<div class="areas">אזורי שירות: ${esc(areas.join(' · '))}</div>` : ''}</section>` : ''}
${contacts.length ? `<section class="blk"><h2>פרטי התקשרות</h2>${contacts.join('')}</section>` : ''}
<div class="acts"><a class="act" data-ch="VCARD" href="/c/${esc(c.slug)}/vcard"${c.preview ? ' aria-disabled="true" tabindex="-1" style="opacity:.5;pointer-events:none"' : ''}>${svg('save')}<span>שמירת איש קשר</span></a><button type="button" class="act" data-share data-ch="SHARE">${svg('share')}<span>שיתוף הכרטיס</span></button></div>
<div class="foot">◆ חלק מרשת ההמלצות · <b>${esc(config.brandName)}</b></div><div class="toast" role="status" aria-live="polite" id="toast"></div></main>
<script${c.nonce ? ` nonce="${esc(c.nonce)}"` : ''}>(function(){var s=${JSON.stringify(c.source)},u='/api/c/${esc(c.slug)}/click',pv=${c.preview ? 'true' : 'false'},url=${JSON.stringify(url)};
function t(ch){if(pv)return;try{var b=JSON.stringify({channel:ch,source:s});navigator.sendBeacon?navigator.sendBeacon(u,new Blob([b],{type:'application/json'})):fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:b,keepalive:true})}catch(e){}}
function toast(m){var e=document.getElementById('toast');e.textContent=m;e.classList.add('on');setTimeout(function(){e.classList.remove('on')},2200)}
document.querySelectorAll('[data-ch]').forEach(function(a){if(a.hasAttribute('data-share'))return;a.addEventListener('click',function(){t(a.getAttribute('data-ch'))})});
document.querySelectorAll('[data-share]').forEach(function(b){b.addEventListener('click',function(){t('SHARE');if(navigator.share){navigator.share({title:document.title,url:url}).catch(function(){})}else if(navigator.clipboard){navigator.clipboard.writeText(url).then(function(){toast('הקישור הועתק')},function(){toast(url)})}else{toast(url)}})});})();</script>
</body></html>`;
}

export function vcard(d: Record<string, any>, url: string) {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${d.fullName}`, `N:${d.fullName};;;;`];
  if (d.businessName) lines.push(`ORG:${d.businessName}`);
  if (d.title) lines.push(`TITLE:${d.title}`);
  if (d.phone) lines.push(`TEL;TYPE=CELL:${d.phone}`);
  if (d.whatsapp && d.whatsapp !== d.phone) lines.push(`TEL;TYPE=WORK:${d.whatsapp}`);
  if (d.email) lines.push(`EMAIL:${d.email}`);
  if (d.website) lines.push(`URL:${d.website}`);
  lines.push(`URL;TYPE=card:${url}`, 'END:VCARD');
  return lines.join('\r\n');
}
