/** Normalize Israeli phone numbers to E.164 (+972...). Returns null if invalid. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (s.startsWith('+972')) s = '0' + s.slice(4);
  else if (s.startsWith('972')) s = '0' + s.slice(3);
  if (s.startsWith('+')) {
    // other international numbers: basic E.164 validation
    return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
  }
  // Israeli: mobile 05X-XXXXXXX (10 digits) or landline 0X-XXXXXXX (9 digits), 07X VoIP (10 digits)
  if (/^05\d{8}$/.test(s) || /^07\d{8}$/.test(s) || /^0[2-489]\d{7}$/.test(s)) {
    return '+972' + s.slice(1);
  }
  return null;
}

export const isMobile = (e164: string) => /^\+9725\d{8}$/.test(e164);

/** Display: +972501234567 → 050-123-4567 */
export function displayPhone(e164: string | null | undefined): string {
  if (!e164) return '';
  if (e164.startsWith('+972')) {
    const local = '0' + e164.slice(4);
    if (local.length === 10) return `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}`;
    return `${local.slice(0, 2)}-${local.slice(2, 5)}-${local.slice(5)}`;
  }
  return e164;
}

export const waDigits = (e164: string) => e164.replace(/\D/g, '');
