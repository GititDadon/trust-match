// Monochrome line-icon library in the plaque series style: 64×64, single stroke colour, uniform stroke width, no text.
// Used for seeded categories and by the local icon generator. Real image-model generation is an adapter (open #17).
const S = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS: Record<string, string> = {
  scales: S('<path d="M32 10v44M20 54h24M14 18h36"/><path d="M14 18l-8 16a8 6 0 0 0 16 0z"/><path d="M50 18l-8 16a8 6 0 0 0 16 0z"/><circle cx="32" cy="12" r="2"/>'),
  house: S('<path d="M8 30L32 10l24 20"/><path d="M14 26v26h36V26"/><path d="M27 52V38h10v14"/>'),
  key: S('<circle cx="22" cy="32" r="10"/><path d="M32 32h24M48 32v8M54 32v6"/>'),
  calculator: S('<rect x="14" y="8" width="36" height="48" rx="4"/><rect x="20" y="14" width="24" height="10" rx="1"/><path d="M22 32h2M31 32h2M40 32h2M22 40h2M31 40h2M40 40h2M22 48h2M31 48h2M40 48h2"/>'),
  wrench: S('<path d="M40 8a12 12 0 0 0-11 16L10 43a5 5 0 0 0 7 7l19-19A12 12 0 0 0 52 20l-7 3-5-5 3-7a12 12 0 0 0-3-3z"/>'),
  car: S('<path d="M10 40l4-12a6 6 0 0 1 6-4h24a6 6 0 0 1 6 4l4 12"/><rect x="8" y="38" width="48" height="12" rx="3"/><circle cx="18" cy="50" r="4"/><circle cx="46" cy="50" r="4"/>'),
  tools: S('<path d="M14 50l20-20M30 14l6 6-4 4-6-6zM36 20l8-8 8 8-8 8"/><path d="M40 40l10 10a4 4 0 0 1-6 6L34 46"/><path d="M12 14l10 10"/>'),
  monitor: S('<rect x="8" y="12" width="48" height="32" rx="3"/><path d="M24 54h16M32 44v10"/>'),
  briefcase: S('<rect x="8" y="20" width="48" height="32" rx="4"/><path d="M24 20v-6h16v6M8 34h48M30 34v4h4v-4"/>'),
  solar: S('<circle cx="46" cy="14" r="6"/><path d="M46 2v3M46 23v3M34 14h3M55 14h3M38 6l2 2M52 20l2 2M54 6l-2 2"/><path d="M8 54l6-22h30l-6 22z"/><path d="M11 43h30M22 32l-4 22M33 32l-4 22"/>'),
  bolt: S('<path d="M36 6L14 36h16l-4 22 24-32H34z"/>'),
  dog: S('<path d="M18 24l-6-10 10 4M46 24l6-10-10 4"/><path d="M18 24c0 18 6 28 14 28s14-10 14-28c0-6-6-10-14-10S18 18 18 24z"/><circle cx="26" cy="32" r="1.5"/><circle cx="38" cy="32" r="1.5"/><path d="M29 42h6l-3 3z"/>'),
  scissors: S('<circle cx="16" cy="46" r="7"/><circle cx="16" cy="18" r="7"/><path d="M22 22l32 24M22 42l32-24"/>'),
  camera: S('<rect x="8" y="18" width="48" height="34" rx="4"/><path d="M22 18l4-6h12l4 6"/><circle cx="32" cy="35" r="9"/>'),
  tooth: S('<path d="M20 10c-8 0-10 8-8 16 2 8 4 26 8 28 3 1 4-12 6-16 1-2 3-2 4 0 2 4 3 17 6 16 4-2 6-20 8-28 2-8 0-16-8-16-4 0-6 2-8 2s-4-2-8-2z"/>'),
  brush: S('<path d="M44 8l12 12-22 22-12-12z"/><path d="M22 30c-6 0-10 4-10 10 0 6-4 10-4 14 8 0 22-2 22-14"/>'),
  heart: S('<path d="M32 54S8 40 8 24a12 12 0 0 1 24-4 12 12 0 0 1 24 4c0 16-24 30-24 30z"/>'),
  leaf: S('<path d="M12 52C12 24 28 12 54 10c-2 26-14 42-42 42z"/><path d="M12 52L36 28"/>'),
  book: S('<path d="M8 14h18a6 6 0 0 1 6 6v34a5 5 0 0 0-5-5H8zM56 14H38a6 6 0 0 0-6 6v34a5 5 0 0 1 5-5h19z"/>'),
  shield: S('<path d="M32 6l22 8v16c0 14-10 24-22 28C20 54 10 44 10 30V14z"/><path d="M22 32l7 7 13-14"/>'),
  truck: S('<path d="M6 16h32v28H6zM38 26h12l8 10v8H38z"/><circle cx="16" cy="46" r="5"/><circle cx="48" cy="46" r="5"/>'),
  paint: S('<rect x="10" y="8" width="40" height="14" rx="3"/><path d="M50 15h6v14H32v8"/><rect x="28" y="37" width="8" height="18" rx="2"/>'),
  plug: S('<path d="M22 6v12M42 6v12M16 18h32v10a16 16 0 0 1-32 0zM32 44v14"/>'),
  chart: S('<path d="M8 8v48h48"/><path d="M16 42l12-14 10 8 16-20"/>'),
  fitness: S('<path d="M8 26v12M14 20v24M50 20v24M56 26v12M14 32h36"/>'),
  utensils: S('<path d="M18 6v20a6 6 0 0 0 12 0V6M24 6v52M44 6c-6 4-8 14-8 22h8v30"/>'),
  stethoscope: S('<path d="M14 8v14a12 12 0 0 0 24 0V8"/><path d="M26 34v6a12 12 0 0 0 24 0v-6"/><circle cx="50" cy="30" r="5"/>'),
  glasses: S('<circle cx="18" cy="36" r="10"/><circle cx="46" cy="36" r="10"/><path d="M28 34a6 6 0 0 1 8 0M8 34l-2-12M56 34l2-12"/>'),
  baby: S('<circle cx="32" cy="22" r="12"/><path d="M27 22h0M37 22h0M28 28c2 2 6 2 8 0M16 56c0-10 7-16 16-16s16 6 16 16"/>'),
  flower: S('<circle cx="32" cy="24" r="5"/><path d="M32 19c0-8 8-10 8-4s-8 9-8 9-8-3-8-9 8-4 8 4zM32 29v27M32 44c-6-6-14-4-14-4s4 8 14 8M32 40c6-6 14-4 14-4s-4 8-14 8"/>'),
  music: S('<path d="M24 46V12l28-6v34"/><circle cx="18" cy="46" r="6"/><circle cx="46" cy="40" r="6"/>'),
  globe: S('<circle cx="32" cy="32" r="24"/><path d="M8 32h48M32 8c8 8 8 40 0 48M32 8c-8 8-8 40 0 48"/>'),
  generic: S('<path d="M32 8l6 14 15 1-11 10 4 15-14-8-14 8 4-15-11-10 15-1z"/>'),
};

export function iconSvg(key: string): string {
  return ICONS[key] ?? ICONS.generic!;
}

/** Automated icon checks (spec p.32): no text, uniform stroke, monochrome (contrast-safe). */
export function checkIcon(svg: string) {
  const noText = !/<text[\s>]/i.test(svg);
  const widths = [...svg.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => m[1]);
  const uniformStroke = new Set(widths).size <= 1;
  const colors = new Set([...svg.matchAll(/(?:stroke|fill)="(#[0-9a-f]{3,8}|rgb[^"]*)"/gi)].map((m) => m[1]!.toLowerCase()));
  const monochrome = colors.size <= 1;
  return { noText, uniformStroke, monochrome, contrast: monochrome, passed: noText && uniformStroke && monochrome };
}
