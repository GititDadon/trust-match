// Hebrew-aware text normalization & similarity for the category pipeline (spec p.32).
const FINALS: Record<string, string> = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const STOP = new Set(['של', 'את', 'על', 'עם', 'ו', 'ה', 'אני', 'שלי', 'גם', 'וגם', 'לכל', 'כל', 'בע"מ', 'בעמ', 'אצל', 'בתחום', 'תחום', 'שירותי', 'שירות', 'נותן', 'נותנת', 'עוסק', 'עוסקת']);
const TITLES = /\b(עו"ד|עוה"ד|רו"ח|ד"ר|דר|מר|גב'|פרופ')\b/g;

export function normalizeText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[֑-ׇ]/g, '') // niqqud & cantillation
    .replace(/["'`׳״]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/[ךםןףץ]/g, (c) => FINALS[c] ?? c)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokens(s: string): string[] {
  return normalizeText(s.replace(TITLES, ' '))
    .split(' ')
    .map((t) => (t.length > 3 && /^[והבלמש]/.test(t) ? t : t))
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function trigrams(s: string): Set<string> {
  const p = `  ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3));
  return out;
}

function dice(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return (2 * inter) / (a.size + b.size);
}

/** Strip one leading Hebrew prefix letter (ה/ו/ב/ל/מ/ש) for fuzzy token matching. */
const stem = (t: string) => (t.length > 3 && /^[והבלמש]/.test(t) ? t.slice(1) : t);

/** 0..1 similarity between free text and a category label. */
export function similarity(input: string, label: string): number {
  const a = normalizeText(input);
  const b = normalizeText(label);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = tokens(a).map(stem);
  const tb = tokens(b).map(stem);
  // containment: every label token appears (fuzzily) in input → strong match
  const tokenHit = (x: string, pool: string[]) => pool.some((y) => y === x || dice(trigrams(x), trigrams(y)) >= 0.72);
  const coveredLabel = tb.length ? tb.filter((t) => tokenHit(t, ta)).length / tb.length : 0;
  const coveredInput = ta.length ? ta.filter((t) => tokenHit(t, tb)).length / ta.length : 0;
  const charSim = dice(trigrams(a), trigrams(b));
  let score = Math.max(charSim, 0.6 * coveredLabel + 0.25 * coveredInput + 0.15 * charSim);
  if (coveredLabel === 1 && tb.length >= 1) score = Math.max(score, 0.9 + 0.05 * coveredInput);
  return Math.min(1, Number(score.toFixed(3)));
}

export function slugify(s: string): string {
  const map: Record<string, string> = {
    א: 'a', ב: 'b', ג: 'g', ד: 'd', ה: 'h', ו: 'v', ז: 'z', ח: 'ch', ט: 't', י: 'y', כ: 'k', ך: 'k', ל: 'l', מ: 'm', ם: 'm',
    נ: 'n', ן: 'n', ס: 's', ע: 'a', פ: 'p', ף: 'f', צ: 'tz', ץ: 'tz', ק: 'k', ר: 'r', ש: 'sh', ת: 't',
  };
  return s
    .toLowerCase()
    .split('')
    .map((c) => map[c] ?? c)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'card';
}
