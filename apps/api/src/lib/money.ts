/** All money is integer agorot. */
export const ils = (shekels: number) => Math.round(shekels * 100);
export const toShekels = (agorot: number) => agorot / 100;
export const fmtIls = (agorot: number | null | undefined) =>
  agorot === null || agorot === undefined ? '—' : `₪${(agorot / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 })}`;

/** Commission = round(base × rate), banker-neutral half-up on agorot. */
export function commissionOf(baseAgorot: number, rate: number | string): number {
  return Math.round(baseAgorot * Number(rate));
}
