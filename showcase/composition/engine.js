// Tiny deterministic motion engine: easing, keyframes, devices (phone / laptop), screen layers, taps, cursor, captions.
// Nothing here uses wall-clock time or CSS animations – every visual is set from `t` so frames render identically.
'use strict';
const W = 1920, H = 1080;
const CAP = '../captures/';
const MAN = window.MAN || {};
const clamp = (a, b, x) => Math.min(b, Math.max(a, x));
const P = (t, a, b) => clamp(0, 1, (t - a) / (b - a));
const L = (a, b, p) => a + (b - a) * p;
const E = {
  lin: (x) => x,
  io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  io5: (x) => (x < 0.5 ? 16 * x ** 5 : 1 - Math.pow(-2 * x + 2, 5) / 2),
  out: (x) => 1 - Math.pow(1 - x, 3),
  out5: (x) => 1 - Math.pow(1 - x, 5),
  expo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  inn: (x) => x * x * x,
  back: (x) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); },
  sine: (x) => -(Math.cos(Math.PI * x) - 1) / 2,
};
/** keyframes: [[t0, v0], [t1, v1, ease?], …]; values may be numbers or arrays. Ease applies to the segment ending at that key. */
function kf(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e] = keys[i];
    const [t0, v0] = keys[i - 1];
    if (t <= t1) {
      const p = (e || E.io)(t1 === t0 ? 1 : (t - t0) / (t1 - t0));
      return Array.isArray(v0) ? v0.map((a, j) => L(a, v1[j], p)) : L(v0, v1, p);
    }
  }
  return keys[keys.length - 1][1];
}
function el(tag, cls, parent, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}
const _cache = new WeakMap();
/** set styles, skipping unchanged values (cheap per-frame updates) */
function st(e, o) {
  let c = _cache.get(e);
  if (!c) { c = {}; _cache.set(e, c); }
  for (const k in o) { const v = o[k]; if (c[k] !== v) { e.style[k] = v; c[k] = v; } }
}
const IMGS = [];
function img(src, parent, cls) {
  const i = el('img', cls || '', parent);
  i.decoding = 'sync';
  i.src = src;
  IMGS.push(i);
  return i;
}
const fx = (o) => `blur(${o.toFixed(2)}px)`;

// ── Screen layers: a captured screen (viewport or full page with its fixed bars) inside a device
class Layer {
  constructor(parent, name, w, h, opts = {}) {
    const m = MAN[name];
    if (!m) throw new Error('missing capture ' + name);
    this.m = m;
    this.d = el('div', 'layer', parent);
    st(this.d, { width: w + 'px', height: h + 'px', opacity: '0' });
    this.im = img(CAP + name + '.png', this.d);
    st(this.im, { width: m.w + 'px', height: m.h + 'px' });
    this.bars = (m.overlays || []).map((o) => {
      const b = img(CAP + o.file, this.d, 'bar');
      st(b, { left: o.x + 'px', width: o.w + 'px', height: o.h + 'px', [o.anchor]: o.y + 'px', top: o.anchor === 'top' ? o.y + 'px' : 'auto' });
      return b;
    });
    this.extra = el('div', 'abs', this.d); // overlays positioned in page coordinates (typing, etc.)
    st(this.extra, { width: m.w + 'px', height: m.h + 'px' });
  }
  /** o: opacity, scroll: page scroll (css px), x/y: slide offsets, clipB: 0..1 reveal from top */
  set({ o = 1, scroll = 0, x = 0, y = 0, s = 1, clip = null, z = 1 } = {}) {
    st(this.d, { opacity: o.toFixed(4), transform: `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${s.toFixed(4)})`, display: o <= 0.001 ? 'none' : 'block', zIndex: String(z), clipPath: clip == null ? 'none' : `inset(0 0 ${(clip * 100).toFixed(3)}% 0)` });
    const tr = `translateY(${(-scroll).toFixed(2)}px)`;
    st(this.im, { transform: tr });
    st(this.extra, { transform: tr });
  }
}

// ── Devices. place(cx, cy, s, ry, rx, rz): device centre on stage, scale, rotations (deg).
class Device {
  place(cx, cy, s, ry = 0, rx = 0, rz = 0, o = 1, blur = 0) {
    const tx = cx - (this.w * s) / 2, ty = cy - (this.h * s) / 2;
    st(this.root, {
      transform: `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) translate(${(this.w * s) / 2}px,${(this.h * s) / 2}px) rotateY(${ry.toFixed(3)}deg) rotateX(${rx.toFixed(3)}deg) rotateZ(${rz.toFixed(3)}deg) translate(${(-this.w * s) / 2}px,${(-this.h * s) / 2}px) scale(${s.toFixed(5)})`,
      opacity: o.toFixed(4), filter: blur > 0.05 ? fx(blur) : 'none', display: o <= 0.001 ? 'none' : 'block',
    });
  }
  /** place so that content point (fx, fy) lands on stage point (tx, ty) at scale s */
  focus(fxp, fyp, tx, ty, s, ry = 0, rx = 0, o = 1) {
    const dx = this.cx0 + fxp - this.w / 2, dy = this.cy0 + fyp - this.h / 2;
    this.place(tx - dx * s, ty - dy * s, s, ry, rx, 0, o);
  }
  layer(name, opts) { return new Layer(this.content, name, this.cw, this.ch, opts); }
}
class Phone extends Device {
  constructor(parent) {
    super();
    this.w = 416; this.h = 910; this.cw = 390; this.ch = 844; this.cx0 = 13; this.cy0 = 13 + 40;
    this.root = el('div', 'dev phone', parent);
    this.scr = el('div', 'scr', this.root);
    this.sb = el('div', 'sb', this.scr, `<span>9:41</span><span style="display:flex;gap:6px;align-items:center"><svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" fill="#0d1327"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="#0d1327"/><rect x="10" y="3" width="3" height="9" rx="1" fill="#0d1327"/><rect x="15" y="0" width="3" height="12" rx="1" fill="#0d1327"/></svg><svg width="26" height="13" viewBox="0 0 26 13"><rect x=".5" y=".5" width="22" height="12" rx="3.5" fill="none" stroke="#0d1327" opacity=".4"/><rect x="2.5" y="2.5" width="17" height="8" rx="2" fill="#0d1327"/><rect x="23.5" y="4.5" width="2" height="4" rx="1" fill="#0d1327" opacity=".4"/></svg></span>`);
    this.content = el('div', 'content', this.scr);
    el('div', 'island', this.root);
    el('div', 'gloss', this.scr);
  }
  bar(color) { st(this.scr, { background: color }); }
}
class Laptop extends Device {
  constructor(parent) {
    super();
    this.w = 1484; this.h = 986; this.cw = 1440; this.ch = 900; this.cx0 = 22; this.cy0 = 22;
    this.root = el('div', 'dev laptop', parent);
    el('div', 'shadow', this.root);
    this.lid = el('div', 'lid', this.root);
    el('div', 'cam', this.lid);
    this.scr = el('div', 'scr', this.lid);
    this.content = el('div', 'content', this.scr);
    const base = el('div', 'base', this.root);
    el('div', 'notch', base);
  }
}

// ── Interaction marks (positions in device content coordinates)
class Tap {
  constructor(parent, x, y, t0) {
    this.t0 = t0;
    this.e = el('div', 'tap', parent);
    st(this.e, { left: x + 'px', top: y + 'px' });
    this.dot = el('div', 'dot', this.e);
    this.ring = el('div', 'ring', this.e);
  }
  update(t) {
    const t0 = this.t0;
    const a = P(t, t0 - 0.38, t0 - 0.12), press = P(t, t0 - 0.1, t0), rel = P(t, t0, t0 + 0.16), out = P(t, t0 + 0.12, t0 + 0.5);
    const s = L(1.35, 1, E.out(a)) * L(1, 0.82, E.out(press)) * L(1, 1.06, E.out(rel));
    st(this.dot, { opacity: (E.out(a) * (1 - out)).toFixed(3), transform: `scale(${s.toFixed(3)})` });
    const r = P(t, t0, t0 + 0.62);
    st(this.ring, { opacity: (r > 0 && r < 1 ? 0.85 * (1 - E.out(r)) : 0).toFixed(3), transform: `scale(${L(0.9, 2.6, E.out(r)).toFixed(3)})` });
    st(this.e, { display: t > t0 - 0.4 && t < t0 + 0.7 ? 'block' : 'none' });
  }
}
class Cursor {
  constructor(parent, keys, clicks = []) {
    this.keys = keys; this.clicks = clicks;
    this.e = el('div', 'cursor', parent);
    this.ring = el('div', 'ring', this.e);
    this.svg = el('div', '', this.e, '<svg viewBox="0 0 24 24"><path d="M4 2.5l15.5 9.2-6.6 1.5 3.9 7.1-2.9 1.6-3.9-7.2-5.2 4.4z" fill="#0d1327" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>');
  }
  update(t) {
    const [x, y, o] = kf(t, this.keys);
    let s = 1, ro = 0, rs = 1;
    for (const c of this.clicks) {
      s *= 1 - 0.18 * Math.sin(Math.PI * P(t, c - 0.08, c + 0.12));
      const r = P(t, c, c + 0.55);
      if (r > 0 && r < 1) { ro = 0.9 * (1 - E.out(r)); rs = L(0.6, 2.2, E.out(r)); }
    }
    st(this.e, { transform: `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`, opacity: o.toFixed(3) });
    st(this.svg.firstChild, { transform: `scale(${s.toFixed(3)})` });
    st(this.ring, { opacity: ro.toFixed(3), transform: `scale(${rs.toFixed(3)})` });
  }
}
/** typed text overlay; box in page coords; pad = inline-start padding (right side in RTL) */
class Typing {
  constructor(parent, box, text, t0, t1, { size = 14, pad = 36, bg = '#fff', weight = 400 } = {}) {
    Object.assign(this, { text, t0, t1 });
    this.e = el('div', 'typing', parent);
    st(this.e, { left: box.x + 4 + 'px', top: box.y + 3 + 'px', width: box.w - 8 + 'px', height: box.h - 6 + 'px', paddingRight: pad - 4 + 'px', fontSize: size + 'px', fontWeight: String(weight), background: bg, borderRadius: '8px' });
    this.span = el('span', '', this.e);
    this.caret = el('span', 'caret', this.e);
  }
  update(t, visible = true) {
    const n = Math.round(this.text.length * P(t, this.t0, this.t1));
    this.span.textContent = this.text.slice(0, n);
    st(this.e, { display: visible && t >= this.t0 - 0.4 ? 'flex' : 'none' });
    st(this.caret, { opacity: Math.floor(t * 2.4) % 2 === 0 || (t > this.t0 && t < this.t1) ? '1' : '0' });
  }
}

// ── Captions: word-by-word reveal (rise + un-blur), whole-block exit
function words(text, parent) {
  const out = [];
  let hl = false; // *highlighted phrase* may span several words
  text.split('\n').forEach((line, li) => {
    if (li) el('br', '', parent);
    line.split(' ').forEach((w, wi, arr) => {
      let on = hl;
      if (w.startsWith('*')) { w = w.slice(1); on = hl = true; }
      if (w.endsWith('*')) { w = w.slice(0, -1); hl = false; }
      const s = el('span', 'w' + (on ? ' hl' : ''), parent);
      s.textContent = w + (wi < arr.length - 1 ? ' ' : '');
      out.push(s);
    });
  });
  return out;
}
class Caption {
  constructor(parent, { eyebrow, title, sub, x, y, w = 640, align = 'right', titleSize, subSize }) {
    this.e = el('div', 'cap' + (align === 'center' ? ' center' : ''), parent);
    st(this.e, align === 'center' ? { left: (x - w / 2) + 'px', top: y + 'px', width: w + 'px' } : { right: x + 'px', top: y + 'px', width: w + 'px' });
    this.parts = [];
    if (eyebrow) { const e = el('div', 'eyebrow', this.e, '<i></i>' + eyebrow); this.parts.push({ e, kind: 'eb' }); }
    if (title) { const d = el('div', 'title', this.e); if (titleSize) st(d, { fontSize: titleSize + 'px' }); this.tw = words(title, d); }
    if (sub) { const d = el('div', 'sub', this.e); if (subSize) st(d, { fontSize: subSize + 'px' }); this.sw = words(sub, d); }
  }
  update(t, tin, tout = 1e9) {
    const out = P(t, tout, tout + 0.45);
    st(this.e, { display: t < tin - 0.05 || out >= 1 ? 'none' : 'block', opacity: (1 - E.inn(out)).toFixed(3), filter: out > 0 ? fx(out * 10) : 'none', transform: `translateY(${(-24 * E.inn(out)).toFixed(2)}px)` });
    const rev = (e, t0, d = 0.7, dy = 34) => {
      const p = E.out5(P(t, t0, t0 + d));
      st(e, { opacity: p.toFixed(3), transform: `translateY(${((1 - p) * dy).toFixed(2)}px)`, filter: p < 1 ? fx((1 - p) * 12) : 'none' });
    };
    let k = tin;
    for (const p of this.parts) { rev(p.e, k, 0.6, 16); k += 0.12; }
    (this.tw || []).forEach((w, i) => rev(w, k + i * 0.055));
    k += (this.tw || []).length * 0.055 + 0.15;
    (this.sw || []).forEach((w, i) => rev(w, k + i * 0.022, 0.6, 18));
  }
}
class Chip {
  constructor(parent, { icon, color, bg, t1, t2, x, y }) {
    this.e = el('div', 'chip', parent, `<span class="ic" style="background:${bg};color:${color}">${icon}</span><span><div class="t1">${t1}</div>${t2 ? `<div class="t2">${t2}</div>` : ''}</span>`);
    st(this.e, { left: x + 'px', top: y + 'px' });
  }
  update(t, tin, tout = 1e9, float = 0) {
    const p = E.back(P(t, tin, tin + 0.55)), o = P(t, tin, tin + 0.3) * (1 - P(t, tout, tout + 0.35));
    st(this.e, { opacity: o.toFixed(3), display: o <= 0 ? 'none' : 'flex', transform: `translateY(${((1 - p) * 30 + Math.sin(t * 1.3 + float) * 6).toFixed(2)}px) scale(${L(0.85, 1, p).toFixed(3)})` });
  }
}

const ICON = {
  scan: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/></svg>',
  wa: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/></svg>',
  phone: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
  user: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 21a8 8 0 0 1 13.3-6M19 16v6M22 19h-6"/><circle cx="10" cy="8" r="5"/></svg>',
  check: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
};
