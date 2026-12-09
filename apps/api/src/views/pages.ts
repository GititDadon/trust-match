// Server-rendered public pages: digital card (fast, OG tags, < 1.5s on 4G — no JS bundle), neutral pages, fallback.
import { config } from '../config.js';
import { displayPhone, waDigits } from '../lib/phone.js';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const BASE_CSS = `
*{box-sizing:border-box}html,body{margin:0}body{font-family:Heebo,'Assistant','Segoe UI',Arial,sans-serif;background:#f5f3ef;color:#0f2340;-webkit-font-smoothing:antialiased}
a{color:inherit}.wrap{max-width:460px;margin:0 auto;min-height:100vh;background:#fff;box-shadow:0 0 40px rgba(15,35,64,.08)}
.brand{font-size:12px;color:#64748b;text-align:center;padding:18px 0 28px}.brand b{color:#0f766e}`;

export function neutralPage(title: string, body: string, status = 200) {
  return {
    status,
    html: `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · ${esc(config.brandName)}</title><style>${BASE_CSS}
.n{padding:64px 28px;text-align:center}.n .logo{width:64px;height:64px;border-radius:18px;background:#0f2340;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:20px}
.n h1{font-size:22px;margin:0 0 10px}.n p{color:#475569;line-height:1.7;margin:0 0 24px}.btn{display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:14px 22px;border-radius:14px;font-weight:700}</style></head>
<body><main class="wrap"><div class="n"><div class="logo" aria-hidden="true">◆</div><h1>${esc(title)}</h1><p>${body}</p><a class="btn" href="/">לאתר ${esc(config.brandName)}</a></div>
<div class="brand">◆ חלק מרשת ההמלצות · <b>${esc(config.brandName)}</b></div></main></body></html>`,
  };
}

export function fallbackPage() {
  return neutralPage('השירות יחזור בקרוב', 'אנחנו מבצעים עבודת תחזוקה קצרה. נסו לסרוק שוב בעוד מספר דקות.', 503);
}

const TEMPLATES = {
  CLASSIC: { header: 'linear-gradient(160deg,#0f2340,#1b3a63)', accent: '#0f766e', accentText: '#0f766e', call: '#0f766e', radius: '14px', titleFont: "700 22px/1.3 Heebo,Arial" },
  BOLD: { header: 'linear-gradient(160deg,#1d4ed8,#2563eb)', accent: '#1d4ed8', accentText: '#1d4ed8', call: '#1d4ed8', radius: '999px', titleFont: "800 23px/1.25 Heebo,Arial" },
  WARM: { header: 'linear-gradient(160deg,#6b4423,#8b5a2b)', accent: '#8b5a2b', accentText: '#7c4a1e', call: '#8b5a2b', radius: '12px', titleFont: "700 22px/1.35 Georgia,'Frank Ruhl Libre',serif" },
} as const;

export interface CardRenderInput {
  slug: string;
  template: keyof typeof TEMPLATES;
  data: Record<string, any>;
  iconSvg: string;
  imageUrl: string | null;
  source: string;
  preview?: boolean;
}

const SOCIAL_ICON: Record<string, string> = {
  website: '<path d="M12 2a10 10 0 100 20 10 10 0 000-20zm0 0c3 3 3 17 0 20M12 2c-3 3-3 17 0 20M2 12h20"/>',
  facebook: '<path d="M14 8h3V4h-3a4 4 0 00-4 4v2H8v4h2v8h4v-8h3l1-4h-4V8z"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/>',
  linkedin: '<path d="M4 9h4v11H4zM6 3a2 2 0 110 4 2 2 0 010-4zM10 9h4v2c1-2 6-3 6 2v7h-4v-6c0-2-2-2-2 0v6h-4z"/>',
  email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
};
const LABEL: Record<string, string> = { website: 'אתר', facebook: 'פייסבוק', instagram: 'אינסטגרם', linkedin: 'לינקדאין', email: 'דוא"ל' };

export function cardPage(c: CardRenderInput) {
  const t = TEMPLATES[c.template] ?? TEMPLATES.CLASSIC;
  const d = c.data;
  const url = `${config.publicBaseUrl}/c/${c.slug}`;
  const title = `${d.fullName}${d.businessName ? ' · ' + d.businessName : ''}`;
  const desc = d.title || d.description || 'כרטיס ביקור דיגיטלי';
  const img = c.imageUrl
    ? `<img src="${esc(c.imageUrl)}" alt="" width="96" height="96" style="width:96px;height:96px;border-radius:24px;object-fit:cover">`
    : `<div class="ic" aria-hidden="true">${c.iconSvg}</div>`;
  const services = (d.services ?? []).map((s: string) => `<li>${esc(s)}</li>`).join('');
  const areas = (d.serviceAreas ?? []).join(' · ');
  const wa = d.whatsapp ? `<a class="b wa" data-ch="WHATSAPP" href="https://wa.me/${waDigits(d.whatsapp)}" rel="noopener">וואטסאפ</a>` : '';
  const call = d.phone ? `<a class="b call" data-ch="PHONE" href="tel:${esc(d.phone)}">שיחה · ${esc(displayPhone(d.phone))}</a>` : '';
  const links = ['website', 'facebook', 'instagram', 'linkedin', 'email']
    .filter((k) => d[k])
    .map((k) => `<a class="l" data-ch="${k.toUpperCase()}" href="${k === 'email' ? 'mailto:' + esc(d.email) : esc(d[k])}" rel="noopener" target="_blank" aria-label="${LABEL[k]}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${SOCIAL_ICON[k]}</svg><span>${LABEL[k]}</span></a>`)
    .join('');
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="profile"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">
${c.imageUrl ? `<meta property="og:image" content="${esc(config.publicBaseUrl + c.imageUrl)}">` : ''}<meta name="twitter:card" content="summary">
${c.preview ? '<meta name="robots" content="noindex">' : ''}<link rel="canonical" href="${esc(url)}">
<style>${BASE_CSS}
.hd{background:${t.header};height:120px;color:#fff;font-size:12px;opacity:.95;text-align:center;padding-top:14px}
.top{margin-top:-52px;text-align:center;padding:0 24px}.ic,.top img{display:inline-flex;width:96px;height:96px;border-radius:24px;background:#fff;box-shadow:0 8px 24px rgba(15,35,64,.15);align-items:center;justify-content:center;color:${t.accent}}
.ic svg{width:56px;height:56px}h1{font:${t.titleFont};margin:16px 0 2px}.biz{color:#64748b;font-size:14px}.ttl{color:${t.accentText};font-weight:700;margin:12px 0 6px;font-size:16px}
.desc{color:#334155;line-height:1.7;font-size:15px;margin:0 0 14px}ul{list-style:none;padding:0;margin:0 0 18px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center}
li{border:1px solid #e2e8f0;border-radius:999px;padding:6px 12px;font-size:13px;color:#334155;background:#f8fafc}
.cta{display:grid;gap:10px;padding:0 24px}.b{display:block;text-align:center;text-decoration:none;font-weight:700;padding:15px;border-radius:${t.radius};font-size:16px}
.wa{background:#15803d;color:#fff}.call{background:${t.call};color:#fff}.row{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;padding:18px 24px 6px}
.l{display:flex;flex-direction:column;align-items:center;gap:4px;text-decoration:none;color:#334155;font-size:11px;min-width:58px;padding:8px;border-radius:12px;background:#f1f5f9}
.area{color:#64748b;font-size:13px;text-align:center;padding:6px 24px}.sec{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:14px 24px}
.sec a,.sec button{font:600 14px Heebo,Arial;border:1px solid #cbd5e1;background:#fff;border-radius:12px;padding:12px;color:#0f2340;text-decoration:none;text-align:center;cursor:pointer}
.pv{background:#fff3cd;color:#7a5b00;text-align:center;font-size:13px;padding:8px}</style></head>
<body><main class="wrap">${config.demoMode ? '<div class="pv" role="note">סביבת הדגמה – עסק ופרטי קשר בדויים</div>' : ''}${c.preview ? '<div class="pv">תצוגה מקדימה – הכרטיס עדיין אינו ציבורי</div>' : ''}
<div class="hd">כרטיס ביקור דיגיטלי</div>
<section class="top">${img}<h1>${esc(d.fullName)}</h1>${d.businessName ? `<div class="biz">${esc(d.businessName)}</div>` : ''}
${d.title ? `<div class="ttl">${esc(d.title)}</div>` : ''}${d.description ? `<p class="desc">${esc(d.description)}</p>` : ''}${services ? `<ul>${services}</ul>` : ''}</section>
<div class="cta">${wa}${call}</div>${links ? `<div class="row">${links}</div>` : ''}
${d.address || areas ? `<div class="area">${esc(d.address ?? '')}${d.address && areas ? ' · ' : ''}${areas ? 'אזורי שירות: ' + esc(areas) : ''}</div>` : ''}
<div class="sec"><a data-ch="VCARD" href="/c/${esc(c.slug)}/vcard">שמירת איש קשר</a><button type="button" id="share" data-ch="SHARE">שיתוף הכרטיס</button></div>
<div class="brand">◆ חלק מרשת ההמלצות · <b>${esc(config.brandName)}</b></div></main>
<script>(function(){var s=${JSON.stringify(c.source)},u='/api/c/${esc(c.slug)}/click',pv=${c.preview ? 'true' : 'false'};
function t(ch){if(pv)return;try{var b=JSON.stringify({channel:ch,source:s});navigator.sendBeacon?navigator.sendBeacon(u,new Blob([b],{type:'application/json'})):fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:b,keepalive:true})}catch(e){}}
document.querySelectorAll('[data-ch]').forEach(function(a){a.addEventListener('click',function(){t(a.getAttribute('data-ch'))})});
document.getElementById('share').addEventListener('click',function(){var url=location.origin+'/c/${esc(c.slug)}';if(navigator.share){navigator.share({title:document.title,url:url}).catch(function(){})}else{navigator.clipboard&&navigator.clipboard.writeText(url);this.textContent='הקישור הועתק ✓'}});})();</script>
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
