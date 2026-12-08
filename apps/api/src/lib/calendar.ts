// Calendar engine: billing/installation dates (1st/15th) with configurable weekend/holiday rule (spec p.9, open #12–13).
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import { prisma } from '../db.js';
import { getSetting } from './settings.js';

dayjs.extend(utc);

export const toDateOnly = (d: Date | string) => dayjs.utc(d).startOf('day').toDate();
export const isoDate = (d: Date) => dayjs.utc(d).format('YYYY-MM-DD');
export const monthKey = (d: Date) => dayjs.utc(d).format('YYYY-MM');

/** Next 1st or 15th on or after `from`. */
export function nextAnchor(from: Date, days: number[] = [1, 15]): Date {
  let d = dayjs.utc(from).startOf('day');
  for (let i = 0; i < 62; i++) {
    if (days.includes(d.date())) return d.toDate();
    d = d.add(1, 'day');
  }
  throw new Error('no anchor');
}

/** Anchor strictly after `from`. */
export function anchorAfter(from: Date, days: number[] = [1, 15]): Date {
  return nextAnchor(dayjs.utc(from).add(1, 'day').toDate(), days);
}

/** Next billing date for a billing day (1|15) strictly after `from`. */
export function nextBillingDate(billingDay: number, from: Date): Date {
  let d = dayjs.utc(from).startOf('day').date(billingDay);
  if (!d.isAfter(dayjs.utc(from).startOf('day'))) d = d.add(1, 'month').date(billingDay);
  return d.toDate();
}

/** Billing cycle (1|15) = the anchor on/after activation (open decision: install date vs batch date). */
export function billingDayFor(activation: Date): 1 | 15 {
  return nextAnchor(activation).getUTCDate() as 1 | 15;
}

export async function adjustForCalendar(date: Date): Promise<Date> {
  const rule = (await getSetting('calendar.rule')) as string;
  if (rule === 'NONE') return date;
  const weekend = (await getSetting('calendar.weekendDays')) as unknown as number[];
  const holidays = new Set((await prisma.holiday.findMany()).map((h) => isoDate(h.date)));
  const isOff = (d: dayjs.Dayjs) => weekend.includes(d.day()) || holidays.has(d.format('YYYY-MM-DD'));
  let d = dayjs.utc(date);
  const step = rule === 'ADVANCE' ? -1 : 1;
  for (let i = 0; i < 14 && isOff(d); i++) d = d.add(step, 'day');
  return d.toDate();
}
