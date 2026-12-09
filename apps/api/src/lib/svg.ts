// Allowlist SVG sanitizer for category icons (manual uploads, AI output, stored rows rendered into pages).
// Icons are inlined into HTML, so anything outside a small set of shape elements/attributes is dropped:
// no <script>, <foreignObject>, <use href>, event handlers, external references, CSS or entities.

const ELEMENTS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'title', 'desc']);
const ATTRS = new Set([
  'xmlns', 'viewbox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'fill-rule', 'clip-rule', 'opacity', 'fill-opacity', 'stroke-opacity', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
  'points', 'transform', 'aria-hidden', 'role', 'focusable', 'vector-effect',
]);
// Attribute values: geometry, numbers, colors, keywords. No url(), no quotes/brackets/colons/ampersands.
const SAFE_VALUE = /^[\w\s.,#%()+\-/]*$/;
const MAX_LEN = 20_000;

const escText = (s: string) => s.replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** Returns a sanitized SVG string, or null when the input is not a usable SVG. */
export function sanitizeSvg(input: string): string | null {
  if (typeof input !== 'string' || input.length > MAX_LEN) return null;
  const src = input.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<![^>]*>/g, '');
  const out: string[] = [];
  const stack: string[] = [];
  let skipDepth = 0; // >0 while inside a disallowed element (its whole subtree is dropped)
  const tagRe = /<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|(<)/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(src))) {
    const [, close, rawName, rawAttrs, selfClose, text, stray] = m;
    if (stray) return null; // unparseable markup
    if (text !== undefined) {
      if (!skipDepth && stack.length && ['title', 'desc'].includes(stack[stack.length - 1]!)) out.push(escText(text));
      continue;
    }
    const name = rawName!.toLowerCase();
    const allowed = ELEMENTS.has(name);
    if (close) {
      if (skipDepth) { skipDepth--; continue; }
      if (stack[stack.length - 1] !== name) return null;
      stack.pop();
      out.push(`</${name}>`);
      continue;
    }
    if (skipDepth || !allowed) { if (!selfClose) skipDepth++; continue; }
    if (!stack.length && name !== 'svg') return null;
    const attrs: string[] = [];
    const attrRe = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(rawAttrs ?? ''))) {
      const key = a[1]!.toLowerCase();
      const val = (a[2] ?? a[3] ?? a[4] ?? '').trim();
      if (!ATTRS.has(key)) continue;
      if (key === 'xmlns') { attrs.push('xmlns="http://www.w3.org/2000/svg"'); continue; }
      if (!SAFE_VALUE.test(val) || /url\s*\(|expression/i.test(val)) continue;
      attrs.push(`${key === 'viewbox' ? 'viewBox' : key}="${val}"`);
    }
    out.push(`<${name}${attrs.length ? ' ' + attrs.join(' ') : ''}${selfClose ? '/' : ''}>`);
    if (!selfClose) stack.push(name);
  }
  if (stack.length || !out.length || !out[0]!.startsWith('<svg')) return null;
  return out.join('');
}

/** Sanitize for rendering; falls back to the given safe icon when the stored value is unusable. */
export function safeSvg(input: string | null | undefined, fallback: string): string {
  return (input && sanitizeSvg(input)) || fallback;
}
