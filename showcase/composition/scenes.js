// Trust Match × LOOPA – showcase storyboard. All screens are real captures of the running product (../captures).
// Timing is on a 96 BPM grid (one bar = 2.5 s) so scene changes land on the music's downbeats.
'use strict';
const stage = document.getElementById('stage');
const Q = new URLSearchParams(location.search);
const CUT = Q.get('cut') || 'full';

// ── persistent background
const bg = el('div', 'bg', stage);
const grid = el('div', 'grid', bg);
const orbs = [
  [el('div', 'orb', bg), 760, 'rgba(106,93,240,.20)'],
  [el('div', 'orb', bg), 680, 'rgba(143,132,243,.18)'],
  [el('div', 'orb', bg), 420, 'rgba(188,181,251,.30)'],
];
orbs.forEach(([e, s, c]) => st(e, { width: s + 'px', height: s + 'px', background: c }));
function bgUpdate(t) {
  const pos = [[1450 + 90 * Math.sin(t * 0.11), -160 + 70 * Math.cos(t * 0.09)], [-180 + 80 * Math.cos(t * 0.1), 640 + 60 * Math.sin(t * 0.13)], [820 + 260 * Math.sin(t * 0.05), 820 + 50 * Math.cos(t * 0.07)]];
  orbs.forEach(([e], i) => st(e, { transform: `translate(${pos[i][0].toFixed(1)}px,${pos[i][1].toFixed(1)}px)` }));
  st(grid, { transform: `translate(${(-(t * 6) % 64).toFixed(2)}px,0)` });
}

// ── scene registry
const SCENES = {};
function scene(name, build) {
  const root = el('div', 'scene', stage);
  const persp = el('div', 'persp', root);
  const top = el('div', 'abs', root); // captions & chips above devices
  st(top, { width: W + 'px', height: H + 'px' });
  const update = build({ root, persp, top });
  SCENES[name] = { root, update };
}
const CAP_R = 150;

// ── seq: sequence of captured screens inside one device
class Seq {
  constructor(dev, items) {
    this.items = items.map((it, i) => ({ mode: 'push', d: 0.5, ...it, layer: dev.layer(it.name), z: i + 1 }));
    this.items.forEach((it) => it.taps = (it.taps || []).map(([x, y, t]) => new Tap(dev.content, x, y, t)));
    this.dev = dev;
  }
  update(t) {
    const its = this.items;
    for (let i = 0; i < its.length; i++) {
      const it = its[i], nx = its[i + 1];
      const pin = it.mode === 'cut' ? (t >= it.t ? 1 : 0) : P(t, it.t, it.t + it.d);
      let o = i === 0 && it.t <= 0 ? 1 : (it.mode === 'push' ? E.out(pin) : E.io(pin));
      let x = it.mode === 'push' ? -140 * (1 - E.out5(pin)) : 0;
      let clip = it.mode === 'reveal' ? 1 - E.io(pin) : null;
      if (it.mode === 'reveal') o = t >= it.t ? 1 : 0;
      if (nx) {
        const pout = P(t, nx.t, nx.t + nx.d);
        if (nx.mode === 'push') { o *= 1 - E.out(pout); x += 70 * E.out(pout); }
        else if (pout >= 1) o = 0;
      }
      const scroll = Array.isArray(it.scroll) ? kf(t, it.scroll) : (it.scroll || 0);
      it.layer.set({ o: t < it.t ? 0 : o, x, scroll, clip, z: it.z });
      if (it.typing) it.typing.update(t, t < (nx ? nx.t + nx.d : 1e9));
    }
    for (const it of its) it.taps.forEach((tp) => tp.update(t));
  }
}

// ═════ S1 · Opening
scene('intro', ({ top }) => {
  const box = el('div', 'abs', top); st(box, { width: W + 'px', height: H + 'px' });
  const row = el('div', 'abs', box); st(row, { left: '0', top: '420px', width: W + 'px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '44px', direction: 'ltr' });
  const loopa = el('div', 'lat', row, 'LOOPA'); st(loopa, { font: '600 74px Inter', color: '#0d1327' });
  const x = el('div', 'lat', row, '×'); st(x, { font: '300 64px Inter', color: '#8f84f3' });
  const tm = el('div', '', row); st(tm, { display: 'flex', alignItems: 'center', gap: '24px' });
  const logo = img('tm-logo.svg', tm); st(logo, { width: '92px', height: '92px', borderRadius: '22px', boxShadow: '0 20px 40px -14px rgba(87,73,231,.6)' });
  const tmt = el('div', 'lat', tm, 'Trust Match'); st(tmt, { font: '700 80px Inter', letterSpacing: '-0.035em', color: '#0d1327' });
  const tag = el('div', 'cap center', box); st(tag, { left: '0', width: W + 'px', top: '590px' });
  const tagT = el('div', 'sub', tag); st(tagT, { fontSize: '40px', color: '#36405a', fontWeight: '500' });
  const tw = words('רשת ההמלצות של העסקים השכונתיים', tagT);
  const line = el('div', 'abs', box); st(line, { left: '860px', top: '560px', width: '200px', height: '2px', background: 'linear-gradient(90deg,transparent,#8f84f3,transparent)' });
  const note = el('div', 'he', box, 'תצוגת מוצר · גרסת פיתוח'); st(note, { position: 'absolute', left: '0', width: W + 'px', textAlign: 'center', top: '930px', fontSize: '21px', color: '#627189', letterSpacing: '0.02em' });
  return (t) => {
    const a = E.out5(P(t, 0.25, 1.6));
    st(loopa, { opacity: a.toFixed(3), letterSpacing: L(0.75, 0.3, a).toFixed(3) + 'em', filter: fx((1 - a) * 14) });
    const b = E.out(P(t, 0.95, 1.6));
    st(x, { opacity: b.toFixed(3), transform: `rotate(${L(-120, 0, b).toFixed(2)}deg) scale(${L(0.4, 1, b).toFixed(3)})` });
    const c = E.back(P(t, 1.2, 2.0));
    st(logo, { opacity: P(t, 1.2, 1.5).toFixed(3), transform: `scale(${L(0.3, 1, c).toFixed(3)}) rotate(${L(-14, 0, c).toFixed(2)}deg)` });
    const d = E.out5(P(t, 1.45, 2.4));
    st(tmt, { opacity: d.toFixed(3), transform: `translateX(${L(40, 0, d).toFixed(2)}px)`, filter: fx((1 - d) * 12) });
    const up = E.io(P(t, 2.4, 3.2));
    st(row, { transform: `translateY(${(-40 * up).toFixed(2)}px) scale(${L(1, 0.94, up).toFixed(4)})` });
    st(line, { opacity: P(t, 2.6, 3.0).toFixed(3), transform: `scaleX(${E.out(P(t, 2.6, 3.4)).toFixed(3)})` });
    tw.forEach((w, i) => { const p = E.out5(P(t, 2.75 + i * 0.08, 3.5 + i * 0.08)); st(w, { opacity: p.toFixed(3), transform: `translateY(${((1 - p) * 26).toFixed(2)}px)`, filter: fx((1 - p) * 10) }); });
    st(note, { opacity: (0.9 * P(t, 3.3, 3.9)).toFixed(3) });
  };
});

// ═════ S2 · The idea: a QR plaque at the host business → a digital business card
scene('idea', ({ persp, top }) => {
  const board = { w: 350, h: 305, cx0: 0, cy0: 0 };
  Object.setPrototypeOf(board, Device.prototype);
  board.root = el('div', 'dev', persp);
  const bim = img(CAP + 'plaque-board.png', board.root); st(bim, { width: '350px', height: '305px', borderRadius: '14px', boxShadow: '0 40px 70px -30px rgba(60,35,10,.55)' });
  const ring = el('div', 'abs', board.root); st(ring, { left: '242px', top: '42px', width: '84px', height: '110px', borderRadius: '11px', border: '3px solid #8f84f3', boxShadow: '0 0 24px 4px rgba(143,132,243,.55)' });
  const ph = new Phone(persp);
  // camera feed: the same plaque board, framed on the "משפטים" plaque's QR
  const cam = el('div', 'abs', ph.content); st(cam, { width: '390px', height: '844px', overflow: 'hidden', background: '#1a1410' });
  const feed = img(CAP + 'plaque-board.png', cam); st(feed, { position: 'absolute', width: '1190px', height: '1037px', left: '-771px', top: '-35px', filter: 'saturate(1.05) contrast(1.05)' });
  const vig = el('div', 'abs', cam); st(vig, { width: '390px', height: '844px', background: 'radial-gradient(70% 45% at 50% 47%, transparent 40%, rgba(0,0,0,.55) 100%)' });
  const frame = el('div', 'scanframe', cam); st(frame, { left: '80px', top: '285px', width: '230px', height: '230px' });
  [['0', '0', '14px 0 0 0', 'borderRight', 'borderBottom'], ['0', 'auto', '0 14px 0 0', 'borderLeft', 'borderBottom', true], ['auto', '0', '0 0 0 14px', 'borderRight', 'borderTop', false, true], ['auto', 'auto', '0 0 14px 0', 'borderLeft', 'borderTop', true, true]].forEach(([tp, lf, r, n1, n2, right, bottom]) => {
    const b = el('b', '', frame); st(b, { borderRadius: r, [n1]: 'none', [n2]: 'none', ...(right ? { right: '0' } : { left: '0' }), ...(bottom ? { bottom: '0' } : { top: '0' }) });
  });
  const sl = el('div', 'scanline', frame);
  const flash = el('div', 'abs', cam); st(flash, { width: '390px', height: '844px', background: '#fff' });
  const card = ph.layer('card-mobile-top');
  const capA = new Caption(top, { eyebrow: 'הרעיון', title: 'גלופת QR\nבבית העסק השכונתי', sub: 'מכולת, מספרה או בית קפה שכונתי ממליצים על בעלי המקצוע שהם סומכים עליהם.', x: CAP_R, y: 330, w: 620 });
  const capB = new Caption(top, { eyebrow: 'סריקה אחת', title: 'ישירות לכרטיס\n*הביקור הדיגיטלי*', sub: 'בלי אפליקציה ובלי הרשמה: הלקוח סורק ומגיע לבעל המקצוע, לוואטסאפ או לכרטיס ביקור דיגיטלי.', x: CAP_R, y: 330, w: 620 });
  const chip = new Chip(top, { icon: ICON.scan, color: '#5749e7', bg: '#eeecff', t1: 'סריקה חדשה', t2: 'מהגלופה במכולת השכונה', x: 150, y: 250 });
  return (t) => {
    const m = E.io(P(t, 6.3, 7.7));
    board.place(L(560, 430, m) + 10 * Math.sin(t * 0.6), L(560, 600, m), L(2.05, 1.55, m) + 0.02 * t, kf(t, [[0, 24], [6, 12], [10.4, 8]]), 5, 0, L(1, 0.5, m), 5 * m);
    st(ring, { opacity: (P(t, 3.8, 4.3) * (0.65 + 0.35 * Math.sin(t * 6)) * (1 - P(t, 6.2, 6.8))).toFixed(3) });
    const enter = E.out5(P(t, 3.0, 4.5));
    ph.place(L(L(980, 870, enter), 760, m), L(L(1500, 560, enter), 565, m), L(0.8, 0.95, m), L(L(-22, -10, enter), -6, m) + 2 * Math.sin(t * 0.5), L(8, 0, m), L(-8, 0, enter), P(t, 3.0, 3.3));
    // camera viewfinder: drift, scan line, detection pulse, flash
    st(feed, { transform: `translate(${(6 * Math.sin(t * 1.7)).toFixed(2)}px,${(5 * Math.cos(t * 1.3)).toFixed(2)}px) scale(${L(1.06, 1, E.out(P(t, 4.0, 5.6))).toFixed(4)})` });
    const sy = P(t, 4.5, 5.6);
    st(sl, { top: (12 + 200 * E.sine(sy < 1 ? (sy * 2) % 1 : 0)).toFixed(1) + 'px', opacity: (sy > 0 && sy < 1 ? 1 : 0).toFixed(2) });
    const det = P(t, 5.7, 6.1);
    st(frame, { transform: `scale(${L(1, 0.86, E.back(det)).toFixed(3)})` });
    frame.querySelectorAll('b').forEach((b) => st(b, { borderColor: det > 0 ? '#bcb5fb' : '#fff' }));
    st(flash, { opacity: (0.85 * Math.sin(Math.PI * P(t, 6.05, 6.45))).toFixed(3) });
    st(ph.sb, { color: t < 6.6 ? '#fff' : '#0d1327' });
    const cardIn = E.out5(P(t, 6.3, 7.1));
    card.set({ o: P(t, 6.3, 6.35), y: L(844, 0, cardIn), z: 10 });
    ph.bar(t < 6.6 ? '#000' : '#fef6d8');
    capA.update(t, 0.5, 5.9);
    capB.update(t, 6.9);
    chip.update(t, 7.9, 9.9, 1);
  };
});

// ═════ S3 · Landing page (desktop + mobile)
scene('landing', ({ persp, top }) => {
  const lp = new Laptop(persp);
  const ld = lp.layer('landing-desktop');
  const ph = new Phone(persp); ph.bar('#ffffff');
  const lm = ph.layer('landing-mobile');
  const cap = new Caption(top, { eyebrow: 'דף הנחיתה', title: 'כל הסיפור\nבעמוד אחד', sub: 'איך זה עובד, היתרונות לבתי העסק ולבעלי המקצוע, השוואת מסלולים ושאלות נפוצות.', x: CAP_R, y: 300, w: 500, titleSize: 62 });
  return (t) => {
    lp.place(kf(t, [[0, 760], [7.9, 720]]), kf(t, [[0, 570], [7.9, 545]]), kf(t, [[0, 0.58], [7.9, 0.62]]), kf(t, [[0, -18], [7.9, -6]]), kf(t, [[0, 10], [7.9, 4]]));
    ld.set({ scroll: kf(t, [[1.4, 0], [6.9, 2350, E.io]]) });
    const pe = E.out5(P(t, 2.0, 3.2));
    ph.place(L(1240, 1140, pe), L(820, 650, pe), 0.56, kf(t, [[2, -16], [7.9, -8]]), 4, 0, P(t, 2.0, 2.4));
    lm.set({ scroll: kf(t, [[3.0, 0], [7.4, 2000, E.io]]) });
    cap.update(t, 0.6);
  };
});

// ═════ S4 · Advertiser registration (mobile, real wizard screens)
scene('register', ({ persp, top }) => {
  const ph = new Phone(persp); ph.bar('#ffffff');
  const b = (n, k) => MAN[n].boxes[k];
  const c = (bx) => [bx.x + bx.w / 2, bx.y + bx.h / 2];
  const sq = new Seq(ph, [
    { name: 'reg-01-landing', t: 0, scroll: [[0.5, 0], [1.7, 230]], taps: [[195, 804, 2.0]] },
    { name: 'reg-02-category', t: 2.25 },
    { name: 'reg-03-category-search', t: 3.75, mode: 'fade', d: 0.2, taps: [[...c(b('reg-03-category-search', 'tile')), 4.35]] },
    { name: 'reg-04-details-empty', t: 4.65 },
    { name: 'reg-05-details-filled', t: 5.3, mode: 'reveal', d: 1.1, taps: [[...c(b('reg-05-details-filled', 'next')), 6.9]] },
    { name: 'reg-06-verify', t: 7.2 },
    { name: 'reg-07-plan', t: 8.5, scroll: [[9.0, 0], [9.9, 300]], taps: [[c(b('reg-08-plan-selected', 'plus'))[0], b('reg-08-plan-selected', 'plus').y + 120 - 300, 10.45]] },
    { name: 'reg-08-plan-selected', t: 10.55, mode: 'fade', d: 0.2, scroll: 300 },
  ]);
  const sbox = b('reg-02-category', 'search');
  sq.items[1].typing = new Typing(sq.items[1].layer.extra, sbox, 'עיצוב', 2.95, 3.55, { size: 15, pad: 40, bg: '#fff' });
  const cap = new Caption(top, { eyebrow: 'הצטרפות', title: 'הרשמת מפרסם', sub: 'מסך אחר מסך, מהטלפון.\nההתקדמות נשמרת אוטומטית.', x: CAP_R, y: 170, w: 600 });
  const steps = el('div', 'stepper', top); st(steps, { right: CAP_R + 'px', top: '520px', width: '600px' });
  const SN = [['סריקת קוד ההצטרפות בבית העסק', 0], ['בחירת תחום העיסוק', 2.25], ['פרטים ואימות טלפון', 4.65], ['בחירת מסלול', 8.5]];
  const rows = SN.map(([txt], i) => { const r = el('div', 'st', steps, `<span class="n">${String(i + 1).padStart(2, '0')}</span><span>${txt}</span>`); return r; });
  return (t) => {
    const [fxp, fyp, tx, ty, s] = kf(t, [[0, [195, 422, 720, 565, 0.96]], [2.4, [195, 422, 720, 565, 0.96]], [3.0, [195, 330, 720, 470, 1.22]], [4.5, [195, 330, 720, 470, 1.22]], [5.0, [195, 422, 720, 565, 0.96]], [8.7, [195, 422, 720, 565, 0.96]], [9.3, [195, 460, 720, 560, 1.08]], [12.9, [195, 460, 720, 560, 1.1]]]);
    ph.focus(fxp, fyp, tx, ty, s, -8 + 3 * Math.sin(t * 0.5), 2);
    sq.update(t);
    cap.update(t, 0.4);
    rows.forEach((r, i) => {
      const on = t >= SN[i][1] && (i === 3 || t < SN[i + 1][1]);
      const done = i < 3 && t >= SN[i + 1][1];
      const p = E.out5(P(t, 1.0 + i * 0.12, 1.7 + i * 0.12));
      st(r, { opacity: p.toFixed(3), transform: `translateY(${((1 - p) * 20).toFixed(1)}px)`, color: on ? '#0d1327' : done ? '#483acb' : '#627189', fontWeight: on ? '600' : '400' });
      st(r.firstChild, { background: on ? '#5749e7' : done ? '#eeecff' : '#fff', color: on ? '#fff' : done ? '#483acb' : '#627189', boxShadow: on ? '0 10px 24px -8px rgba(87,73,231,.7)' : 'inset 0 0 0 1px #e6e9f2' });
      r.firstChild.textContent = done ? '✓' : String(i + 1).padStart(2, '0');
    });
  };
});

// ═════ S5 · Card creation & customisation
scene('card', ({ persp, top }) => {
  const pb = new Phone(persp), pc = new Phone(persp), pa = new Phone(persp);
  [pa, pb, pc].forEach((p) => p.bar('#ffffff'));
  const b = (n) => { const x = MAN[n].boxes.tpl; return [x.x + x.w / 2, x.y + x.h / 2]; };
  const sq = new Seq(pa, [
    { name: 'reg-15-card-classic-top', t: 0, taps: [[...b('reg-13-card-bold'), 1.0]] },
    { name: 'reg-13-card-bold', t: 1.1, mode: 'fade', d: 0.25, taps: [[...b('reg-14-card-warm'), 2.0]] },
    { name: 'reg-14-card-warm', t: 2.1, mode: 'fade', d: 0.25, taps: [[...b('reg-15-card-classic-top'), 3.0]] },
    { name: 'reg-15-card-classic-top', t: 3.1, mode: 'fade', d: 0.25 },
    { name: 'reg-16-card-done', t: 3.95, mode: 'push' },
  ]);
  pb.layer('reg-13-card-bold').set({});
  pc.layer('reg-14-card-warm').set({});
  const cap1 = new Caption(top, { eyebrow: 'כרטיס ביקור דיגיטלי', title: 'יצירה\nוהתאמה אישית', sub: 'טיוטה מוכנה על סמך התשובות שלך. בוחרים עיצוב, עורכים כל שדה ומאשרים.', x: CAP_R, y: 300, w: 600 });
  const cap2 = new Caption(top, { title: 'קלאסי · בולט · חם', sub: 'שלוש תבניות עיצוב, ורק מה שתאשרו יפורסם.', x: W / 2, y: 70, w: 1400, align: 'center', titleSize: 60 });
  return (t) => {
    const f = E.io5(P(t, 3.7, 5.0));
    pa.place(L(720, 960, f), L(545, 640, f), L(0.96, 0.7, f), L(-8 + 3 * Math.sin(t * 0.6), 0, f), L(2, 0, f));
    const g = E.out5(P(t, 4.1, 5.3));
    pb.place(L(960, 610, g), L(650, 680, g), L(0.6, 0.62, g), L(0, 14, g), 0, L(0, -6, g), g);
    pc.place(L(960, 1310, g), L(650, 680, g), L(0.6, 0.62, g), L(0, -14, g), 0, L(0, 6, g), g);
    sq.update(t);
    cap1.update(t, 0.35, 3.4);
    cap2.update(t, 4.3);
  };
});

// ═════ S6 · Card gallery: search & filter (desktop, real staff screens)
scene('gallery', ({ persp, top }) => {
  const lp = new Laptop(persp);
  const sb = MAN['gallery-01'].boxes.search, ch = MAN['gallery-03-filter'].boxes.chip;
  const sq = new Seq(lp, [
    { name: 'gallery-01', t: 0 },
    { name: 'gallery-02-search', t: 3.25, mode: 'fade', d: 0.3 },
    { name: 'gallery-01', t: 4.05, mode: 'fade', d: 0.25 },
    { name: 'gallery-03-filter', t: 4.9, mode: 'fade', d: 0.3 },
  ]);
  sq.items[0].typing = new Typing(sq.items[0].layer.extra, sb, 'עיצוב', 2.5, 3.05, { size: 14, pad: 36 });
  const cx = ch.x + ch.w / 2, cy = ch.y + ch.h / 2, sx = sb.x + sb.w - 140, sy = sb.y + sb.h / 2;
  const cur = new Cursor(lp.content, [[1.0, [1250, 640, 0]], [1.3, [1250, 640, 1]], [2.3, [sx, sy, 1]], [3.6, [sx, sy, 1]], [3.9, [sb.x + 20, sy, 1]], [4.7, [cx, cy, 1]], [5.6, [1050, 560, 1]], [6.0, [1050, 560, 0]]], [2.35, 3.95, 4.75]);
  const cap = new Caption(top, { eyebrow: 'גלריית כרטיסי הביקור', title: 'חיפוש וסינון\nבשניות', sub: 'לפי שם, תחום, מסלול וסטטוס, בתצוגת רשת או רשימה.', x: CAP_R, y: 330, w: 520, titleSize: 62 });
  const cap2 = new Caption(top, { eyebrow: 'גלריית כרטיסי הביקור', title: 'חיפוש וסינון\nבשניות', sub: 'לפי שם, תחום, מסלול וסטטוס, בתצוגת רשת או רשימה.', x: CAP_R, y: 330, w: 520, titleSize: 62 });
  return (t) => {
    const [fxp, fyp, tx, ty, s, ry] = kf(t, [[0, [720, 450, 740, 560, 0.6, -12]], [1.5, [720, 450, 740, 560, 0.62, -9]], [2.3, [900, 250, 900, 470, 1.3, 0]], [4.9, [880, 250, 900, 470, 1.3, 0]], [6.0, [720, 450, 740, 560, 0.62, -7]], [7.9, [720, 450, 740, 560, 0.635, -5]]]);
    lp.focus(fxp, fyp, tx, ty, s, ry, kf(t, [[0, 6], [2, 0], [4.9, 0], [6, 4]]));
    sq.update(t);
    cur.update(t);
    cap.update(t, 0.3, 1.3);
    cap2.update(t, 6.0);
  };
});

// ═════ S7 · Public digital card: contact in one tap
scene('contact', ({ persp, top }) => {
  const ph = new Phone(persp);
  const a = ph.layer('card-mobile-top'), bL = ph.layer('card-mobile-contact');
  const wa = MAN['card-mobile-top'].boxes.wa, SY = MAN['card-mobile-contact'].scrollY || 234;
  const taps = [new Tap(ph.content, wa.x + wa.w / 2, wa.y + wa.h / 2, 1.6), new Tap(ph.content, 200, 515, 5.0), new Tap(ph.content, 285, 686, 6.2)];
  const cap = new Caption(top, { eyebrow: 'כרטיס ביקור ציבורי', title: 'יצירת קשר\nבלחיצה אחת', sub: 'וואטסאפ, חיוג, שמירת איש קשר ושיתוף הכרטיס.', x: CAP_R, y: 330, w: 560 });
  const chips = [
    new Chip(top, { icon: ICON.wa, color: '#078461', bg: '#ecfdf6', t1: 'פנייה בוואטסאפ', t2: 'ישירות לבעל המקצוע', x: 120, y: 330 }),
    new Chip(top, { icon: ICON.phone, color: '#5749e7', bg: '#eeecff', t1: 'חיוג', t2: 'מהכרטיס, בלי לחפש מספר', x: 150, y: 520 }),
    new Chip(top, { icon: ICON.user, color: '#5749e7', bg: '#eeecff', t1: 'שמירת איש קשר', t2: 'ישירות לאנשי הקשר בטלפון', x: 120, y: 710 }),
  ];
  return (t) => {
    ph.focus(195, 422, 720, 565, 0.96, kf(t, [[0, 14], [7.9, 5]]), 2);
    const s = kf(t, [[2.9, 0], [4.1, SY, E.io]]);
    a.set({ scroll: s, z: 1 });
    bL.set({ scroll: s - SY, o: P(s, SY * 0.55, SY), z: 2 });
    const k = P(s, 0, 60);
    ph.bar(`rgb(${Math.round(L(254, 247, k))},${Math.round(L(246, 248, k))},${Math.round(L(216, 252, k))})`);
    taps.forEach((tp) => tp.update(t));
    cap.update(t, 0.3);
    chips[0].update(t, 1.75, 1e9, 0); chips[1].update(t, 5.15, 1e9, 1.3); chips[2].update(t, 6.35, 1e9, 2.1);
  };
});

// ═════ S8 · Control centre: KPIs and charts (desktop)
scene('dashboard', ({ persp, top }) => {
  const lp = new Laptop(persp);
  const sq = new Seq(lp, [
    { name: 'admin-dashboard', t: 0 },
    { name: 'admin-plaques', t: 6.0, mode: 'fade', d: 0.35 },
    { name: 'admin-finance', t: 6.9, mode: 'fade', d: 0.35 },
  ]);
  const mk = () => new Caption(top, { eyebrow: 'מרכז השליטה', title: 'כל הרשת\nבמבט אחד', sub: 'מדדים וגרפים, גלופות, התקנות וכספים, עם הרשאות לפי תפקיד.', x: CAP_R, y: 330, w: 520, titleSize: 62 });
  const cap = mk(), cap2 = mk();
  return (t) => {
    const [fxp, fyp, tx, ty, s, ry] = kf(t, [[0, [720, 450, 740, 560, 0.6, -14]], [1.5, [720, 450, 740, 560, 0.63, -9]], [2.3, [1015, 330, 1060, 520, 1.3, 0]], [3.4, [330, 330, 860, 520, 1.3, 0]], [4.0, [780, 690, 960, 560, 1.1, 0]], [5.2, [760, 690, 960, 560, 1.12, 0]], [6.0, [720, 450, 740, 560, 0.62, -7]], [7.9, [720, 450, 740, 560, 0.635, -5]]]);
    lp.focus(fxp, fyp, tx, ty, s, ry, kf(t, [[0, 7], [2, 0], [5.2, 0], [6, 4]]));
    sq.update(t);
    cap.update(t, 0.25, 1.3);
    cap2.update(t, 6.05);
  };
});

// ═════ S9 · Personal areas: advertiser & host
scene('portals', ({ persp, top }) => {
  const host = new Phone(persp), adv = new Phone(persp);
  host.bar('#f7f8fc'); adv.bar('#f7f8fc');
  const la = adv.layer('me-home-mobile'), lh = host.layer('host-mobile');
  const cap = new Caption(top, { eyebrow: 'אזור אישי', title: 'למפרסם ולבית העסק', sub: 'מפרסמים רואים סריקות, כניסות ולחיצות. בתי העסק רואים גלופות, התקנות ותשלומים.', x: W / 2, y: 46, w: 1500, align: 'center', titleSize: 58, subSize: 25 });
  const l1 = el('div', 'label', top, 'מפרסם'), l2 = el('div', 'label', top, 'בית עסק מארח');
  return (t) => {
    const a = E.out5(P(t, 0.2, 1.2)), h = E.out5(P(t, 0.4, 1.4));
    adv.place(1190, L(760, 640, a), 0.72, -9 + 2 * Math.sin(t * 0.5), 3, 0, P(t, 0.2, 0.5));
    host.place(730, L(760, 640, h), 0.72, 9 - 2 * Math.sin(t * 0.5), 3, 0, P(t, 0.4, 0.7));
    la.set({ scroll: kf(t, [[1.6, 0], [6.8, 760, E.io]]) });
    lh.set({ scroll: kf(t, [[2.0, 0], [6.8, 400, E.io]]) });
    cap.update(t, 0.3);
    [[l1, 1190, 1.0], [l2, 730, 1.2]].forEach(([e, x, t0]) => { const p = E.out5(P(t, t0, t0 + 0.6)); st(e, { left: (x - e.offsetWidth / 2) + 'px', top: '985px', opacity: p.toFixed(3), transform: `translateY(${((1 - p) * 16).toFixed(1)}px)` }); });
  };
});

// ═════ S10 · Desktop & mobile
scene('devices', ({ persp, top }) => {
  const lp = new Laptop(persp), ph = new Phone(persp);
  ph.bar('#f7f8fc');
  const ll = lp.layer('me-home-desktop'), pl = ph.layer('me-stats-mobile');
  const cap = new Caption(top, { title: 'חוויה אחת. *בכל מסך.*', sub: 'מותאם למחשב, לטאבלט ולטלפון.', x: W / 2, y: 70, w: 1400, align: 'center', titleSize: 64 });
  return (t) => {
    const k = P(t, 0, 5.4);
    lp.place(L(840, 800, k), 620, L(0.55, 0.57, k), L(-16, 2, E.sine(k)), 5);
    ph.place(L(1300, 1270, k), 680, L(0.6, 0.62, k), L(18, -2, E.sine(k)), 3, 0, 1);
    ll.set({ scroll: kf(t, [[0.6, 0], [5.2, 450]]) });
    pl.set({ scroll: kf(t, [[0.8, 0], [5.2, 520]]) });
    cap.update(t, 0.3);
  };
});

// ═════ S11 · Outro
scene('outro', ({ top }) => {
  const box = el('div', 'abs', top); st(box, { width: W + 'px', height: H + 'px' });
  const lg = img('tm-logo.svg', box); st(lg, { position: 'absolute', left: (W / 2 - 60) + 'px', top: '250px', width: '120px', height: '120px', borderRadius: '28px', boxShadow: '0 30px 60px -20px rgba(87,73,231,.6)' });
  const name = el('div', 'lat', box, 'Trust Match'); st(name, { position: 'absolute', left: '0', width: W + 'px', textAlign: 'center', top: '395px', font: '700 104px Inter', letterSpacing: '-0.04em', color: '#0d1327' });
  const tg = el('div', 'cap center', box); st(tg, { left: '0', width: W + 'px', top: '535px' });
  const tgt = el('div', 'sub', tg); st(tgt, { fontSize: '36px', color: '#36405a', fontWeight: '500', marginTop: '0' });
  const tw = words('רשת ההמלצות של העסקים השכונתיים', tgt);
  const line = el('div', 'abs', box); st(line, { left: (W / 2 - 160) + 'px', top: '660px', width: '320px', height: '1.5px', background: 'linear-gradient(90deg,transparent,#bcb5fb,transparent)' });
  const by = el('div', 'lat', box, 'DESIGNED &amp; DEVELOPED BY'); st(by, { position: 'absolute', left: '0', width: W + 'px', textAlign: 'center', top: '700px', font: '500 21px Inter', letterSpacing: '0.34em', color: '#627189' });
  const lo = el('div', 'lat', box, 'LOOPA'); st(lo, { position: 'absolute', left: '0', width: W + 'px', textAlign: 'center', top: '745px', font: '600 70px Inter', color: '#0d1327' });
  const note = el('div', 'he', box, 'תצוגת מוצר בגרסת פיתוח · כל הנתונים בסרטון הם נתוני הדגמה'); st(note, { position: 'absolute', left: '0', width: W + 'px', textAlign: 'center', top: '960px', fontSize: '20px', color: '#627189' });
  return (t) => {
    const a = E.back(P(t, 0.2, 1.0));
    st(lg, { opacity: P(t, 0.2, 0.5).toFixed(3), transform: `scale(${L(0.4, 1, a).toFixed(3)})` });
    const b = E.out5(P(t, 0.45, 1.4));
    st(name, { opacity: b.toFixed(3), transform: `translateY(${((1 - b) * 40).toFixed(1)}px)`, filter: fx((1 - b) * 12) });
    tw.forEach((w, i) => { const p = E.out5(P(t, 1.0 + i * 0.08, 1.7 + i * 0.08)); st(w, { opacity: p.toFixed(3), transform: `translateY(${((1 - p) * 22).toFixed(2)}px)`, filter: fx((1 - p) * 10) }); });
    st(line, { opacity: P(t, 2.4, 2.8).toFixed(3), transform: `scaleX(${E.out(P(t, 2.4, 3.3)).toFixed(3)})` });
    const c = E.out5(P(t, 2.7, 3.7));
    st(by, { opacity: c.toFixed(3), letterSpacing: L(0.6, 0.34, c).toFixed(3) + 'em' });
    const d = E.out5(P(t, 3.0, 4.2));
    st(lo, { opacity: d.toFixed(3), letterSpacing: L(0.7, 0.32, d).toFixed(3) + 'em', filter: fx((1 - d) * 12) });
    st(note, { opacity: (0.95 * P(t, 4.0, 4.6)).toFixed(3) });
  };
});

// ═════ Cover still
scene('cover', ({ persp, top }) => {
  const lp = new Laptop(persp), ph = new Phone(persp);
  lp.layer('admin-dashboard').set({});
  ph.layer('card-mobile-top').set({}); ph.bar('#fef6d8');
  lp.place(640, 580, 0.58, -16, 6); ph.place(1040, 650, 0.64, -14, 4, 0);
  const box = el('div', 'abs', top); st(box, { left: 'auto', right: CAP_R + 'px', top: '330px', width: '600px', direction: 'rtl', textAlign: 'right' });
  el('div', '', box, `<div style="display:flex;align-items:center;gap:18px;direction:ltr;justify-content:flex-end"><span style="font:700 76px Inter;letter-spacing:-0.035em;color:#0d1327">Trust Match</span><img src="tm-logo.svg" style="width:80px;height:80px;border-radius:20px;box-shadow:0 20px 40px -14px rgba(87,73,231,.6)"></div>`);
  el('div', 'he', box, 'רשת ההמלצות של העסקים השכונתיים').setAttribute('style', 'margin-top:22px;font-size:36px;font-weight:500;color:#36405a;line-height:1.4');
  el('div', 'he', box, 'סרטון תדמית · תצוגת מוצר').setAttribute('style', 'margin-top:34px;display:inline-flex;height:46px;align-items:center;padding:0 22px;border-radius:999px;background:#eeecff;color:#483acb;font-size:22px;font-weight:600');
  el('div', 'lat', box, 'DESIGNED &amp; DEVELOPED BY <b style="font-weight:700;color:#0d1327;letter-spacing:.3em">LOOPA</b>').setAttribute('style', 'margin-top:70px;font:500 19px Inter;letter-spacing:.28em;color:#627189;direction:ltr;text-align:right');
  return () => {};
});

// ── persistent chrome: development-preview note and brand bug
const devnote = el('div', 'devnote', stage, '<i></i><span>תצוגת מוצר · גרסת פיתוח · נתוני הדגמה</span>');
const bug = el('div', 'bug', stage, '<img src="tm-logo.svg"><span>Trust Match</span><span class="x">×</span><span class="loopa">LOOPA</span>');
const fade = el('div', 'abs', stage); st(fade, { width: W + 'px', height: H + 'px', background: '#fff', zIndex: '50' });

// ── cuts
const CUTS = {
  full: [['intro', 0, 0, 5.4], ['idea', 5.0, 0, 10.4], ['landing', 15.0, 0, 7.9], ['register', 22.5, 0, 12.9], ['card', 35.0, 0, 7.9], ['gallery', 42.5, 0, 7.9], ['contact', 50.0, 0, 7.9], ['dashboard', 57.5, 0, 7.9], ['portals', 65.0, 0, 7.9], ['devices', 72.5, 0, 5.4], ['outro', 77.5, 0, 8.5]],
  teaser: [['intro', 0, 0.5, 3.4], ['idea', 2.5, 3.7, 8.7], ['card', 7.5, 3.7, 6.6], ['dashboard', 10.0, 0.9, 3.8], ['outro', 12.5, 0, 5.0]],
  cover: [['cover', 0, 0, 1]],
};
const cut = CUTS[CUT].map(([name, start, from, to]) => ({ name, start, from, to, len: to - from }));
const DUR = CUT === 'cover' ? 1 : Math.max(...cut.map((c) => c.start + c.len));
const CHROME = CUT === 'full' ? [5.3, 77.6] : CUT === 'teaser' ? [2.6, 12.6] : [-1, -1];

function renderAt(t) {
  bgUpdate(t + (CUT === 'teaser' ? 20 : 0));
  for (const name in SCENES) st(SCENES[name].root, { display: 'none' });
  cut.forEach((c, i) => {
    const u = t - c.start;
    if (u < -0.001 || u > c.len + 0.001) return;
    const S = SCENES[c.name];
    const first = i === 0, last = i === cut.length - 1;
    const pin = first ? 1 : P(u, 0, 0.6), pout = last ? 0 : P(u, c.len - 0.5, c.len);
    const o = E.out(pin) * (1 - E.inn(pout));
    const sc = L(1.04, 1, E.out5(pin)) * L(1, 0.975, E.inn(pout));
    const bl = (1 - E.out(pin)) * 14 + E.inn(pout) * 12;
    st(S.root, { display: 'block', opacity: o.toFixed(4), transform: `scale(${sc.toFixed(5)})`, filter: bl > 0.05 ? fx(bl) : 'none', zIndex: String(i + 1) });
    S.update(c.from + u, c.len);
  });
  const ch = P(t, CHROME[0], CHROME[0] + 0.8) * (1 - P(t, CHROME[1] - 0.6, CHROME[1]));
  st(devnote, { opacity: (0.85 * ch).toFixed(3), display: ch > 0 ? 'flex' : 'none' });
  st(bug, { opacity: (0.9 * ch).toFixed(3), display: ch > 0 ? 'flex' : 'none' });
  const f = CUT === 'cover' ? 0 : Math.max(1 - P(t, 0, 0.35), P(t, DUR - 0.7, DUR - 0.05));
  st(fade, { opacity: f.toFixed(3), display: f > 0.001 ? 'block' : 'none' });
}

window.SHOW = {
  cut: CUT, duration: DUR, renderAt,
  ready: Promise.all([document.fonts.ready, ...IMGS.map((i) => i.decode().catch(() => { throw new Error('image failed: ' + i.src); }))]),
};
renderAt(Number(Q.get('t') || 0));
if (Q.get('play')) { window.SHOW.ready.then(() => { const t0 = performance.now() - Number(Q.get('t') || 0) * 1000; const loop = () => { renderAt(((performance.now() - t0) / 1000) % DUR); requestAnimationFrame(loop); }; loop(); }); }
