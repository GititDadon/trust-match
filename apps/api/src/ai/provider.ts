// AI provider adapter (open decision #17). The shipped provider is LOCAL: deterministic rules over the curated
// profession dictionary — no external calls, zero cost. A real LLM/image adapter can be plugged in behind this
// interface once a provider and budget are approved. Every call is logged as an AiJob by the callers.
import { GENERIC_QUESTIONS, OFFENSIVE, PROFESSIONS } from './dictionary.js';
import { ICONS, iconSvg } from './icons.js';
import { normalizeText, similarity, tokens } from '../lib/normalize.js';

export interface ClassifyResult {
  status: 'OK' | 'UNCLEAR' | 'BLOCKED';
  normalizedName?: string;
  superCategory?: string;
  synonyms?: string[];
  confidence: number;
  suggestions?: string[];
  iconHint?: string;
}

export interface CardContentInput {
  fullName: string;
  businessName: string;
  category: string;
  services: string[];
  audience: string[];
  segment?: string;
  unique: string[];
  freeText?: string;
}

export interface AiProvider {
  name: string;
  model: string;
  classify(text: string): Promise<ClassifyResult>;
  generateIcon(name: string, hint?: string): Promise<{ svg: string; source: 'AI' | 'TEMPORARY'; costUsd: number }>;
  questions(category: string): Promise<{ key: string; title: string; type: string; optional: boolean; options: string[] }[]>;
  cardContent(input: CardContentInput): Promise<{ title: string; description: string; services: string[] }>;
}

const VERB_NOISE = /^(אני|אנחנו|אנו|עוסק|עוסקת|עוסקים|נותן|נותנת|מציע|מציעה|מתמחה|מתמחה|עובד|עובדת|בתחום|של|ב|ו)$/;

function bestProfession(text: string) {
  const norm = normalizeText(text);
  let best: { p: (typeof PROFESSIONS)[number]; score: number } | null = null;
  for (const p of PROFESSIONS) {
    let score = 0;
    for (const k of [p.name, ...p.keywords, ...p.synonyms]) {
      const nk = normalizeText(k);
      if (nk && (` ${norm} `.includes(` ${nk} `) || norm.includes(nk))) score = Math.max(score, nk.length > 3 ? 0.9 : 0.75);
      score = Math.max(score, similarity(text, k) * 0.95);
    }
    if (!best || score > best.score) best = { p, score };
  }
  return best;
}

export class LocalAiProvider implements AiProvider {
  name = 'local';
  model = 'local-rules-v1';

  async classify(text: string): Promise<ClassifyResult> {
    const norm = normalizeText(text);
    if (OFFENSIVE.some((w) => norm.includes(normalizeText(w)))) return { status: 'BLOCKED', confidence: 1 };
    const toks = tokens(text).filter((t) => !VERB_NOISE.test(t));
    if (!toks.length || norm.replace(/\s/g, '').length < 2 || !/\p{L}{2,}/u.test(norm)) {
      return { status: 'UNCLEAR', confidence: 0, suggestions: this.suggest(text) };
    }
    const best = bestProfession(text);
    if (best && best.score >= 0.75) {
      return { status: 'OK', normalizedName: best.p.name, superCategory: best.p.super, synonyms: [text.trim()], confidence: best.score, iconHint: best.p.icon };
    }
    if (toks.length > 6 && (!best || best.score < 0.3)) {
      // long, unrecognised text: ask for clarification with suggestions
      return { status: 'UNCLEAR', confidence: 0.2, suggestions: this.suggest(text) };
    }
    // Unknown profession: normalise to a short, singular label without names/titles.
    const name = toks.slice(0, 3).join(' ');
    return { status: 'OK', normalizedName: name, superCategory: 'אחר', synonyms: [text.trim()], confidence: 0.6, iconHint: best && best.score > 0.45 ? best.p.icon : undefined };
  }

  private suggest(text: string): string[] {
    return PROFESSIONS.map((p) => ({ n: p.name, s: Math.max(...[p.name, ...p.synonyms].map((k) => similarity(text, k))) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 3)
      .map((x) => x.n);
  }

  async generateIcon(name: string, hint?: string) {
    const best = bestProfession(name);
    const key = hint && ICONS[hint] ? hint : best && best.score >= 0.6 ? best.p.icon : null;
    if (!key) return { svg: iconSvg('generic'), source: 'TEMPORARY' as const, costUsd: 0 };
    return { svg: iconSvg(key), source: 'AI' as const, costUsd: 0 };
  }

  async questions(category: string) {
    const prof = PROFESSIONS.find((p) => p.name === category) ?? bestProfession(category)?.p;
    const services = prof && (prof.name === category || (bestProfession(category)?.score ?? 0) >= 0.75) ? prof.services : [];
    return GENERIC_QUESTIONS.map((q) => ({
      key: q.key,
      title: q.title,
      type: q.type,
      optional: q.optional,
      options: q.key === 'services' ? services : 'options' in q ? [...q.options] : [],
    }));
  }

  async cardContent(i: CardContentInput) {
    const services = [...new Set(i.services.map((s) => s.trim()).filter(Boolean))];
    const segText = i.segment === 'עסקים' ? 'לעסקים' : i.segment === 'פרטיים' ? 'ללקוחות פרטיים' : i.segment === 'שניהם' ? 'ללקוחות פרטיים ולעסקים' : '';
    const title = services.length
      ? `${i.category}${segText ? ' ' + segText : ''} · ${services.slice(0, 2).join(' ו')}`
      : `${i.category}${segText ? ' ' + segText : ''}`;
    const uniq = i.unique.length ? `${i.unique.slice(0, 2).join(' ו')}.` : '';
    const description = [`${i.businessName} – ${i.category}${segText ? ' ' + segText : ''}.`, uniq].filter(Boolean).join(' ');
    return { title, description, services };
  }
}

let provider: AiProvider = new LocalAiProvider();
export const ai = () => provider;
export const setAiProvider = (p: AiProvider) => (provider = p);

/** Fact filter (spec p.34): flag numbers, years, degrees and superlatives that did not appear in the user's input. */
const RISKY = /(\d+|מוסמך|מוסמכת|מוביל|מובילה|הטוב ביותר|הכי|מומחה|מומחית|תואר|ד"ר|פרופסור|זוכה|פרס|שנות ניסיון|ניסיון של|מבטיח|100%|מספר 1)/g;
export function factFilter(output: string, sourceFacts: string, restricted: string[] = []) {
  const src = normalizeText(sourceFacts);
  const flagged: string[] = [];
  let text = output;
  for (const m of output.matchAll(RISKY)) {
    const w = m[0];
    if (!src.includes(normalizeText(w))) flagged.push(w);
  }
  for (const r of restricted) if (normalizeText(text).includes(normalizeText(r))) flagged.push(r);
  for (const f of new Set(flagged)) text = text.split(f).join('').replace(/\s{2,}/g, ' ').trim();
  return { text, flagged: [...new Set(flagged)] };
}
