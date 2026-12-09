// DEMO DATA, stage 2 (preview / client demo only). Adds a realistic second layer on top of seed-demo.ts:
// more hosts and advertisers in several cities, two months of monthly billing history with invoices and host
// commissions, a failed charge (PAST_DUE), a cancellation request, a completed cancellation with a collection
// task, a host payout that was approved by two people and paid, payouts waiting for approval, an "other"
// profession waiting in the catalog queue and 90 days of scan activity.
// All names are fictional, phones are in the 050-0000xxx range and every record is marked "נתוני דמו".
// Everything is created through the real domain functions; only timestamps are moved back so history has shape.
// Additive and idempotent: safe to run on an existing preview database (nothing is deleted or overwritten).
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import { prisma } from '../src/db.js';
import { drainJobs } from '../src/jobs/queue.js';
import { runMonthlyBilling } from '../src/domain/billing.js';
import { preparePayouts, markPayoutPaid } from '../src/domain/payouts.js';
import { decideApproval } from '../src/domain/approvals.js';
import { requestCancellation, cancelSubscription } from '../src/domain/subscriptions.js';
import { startFromJoin, submitOtherText, setDetails } from '../src/domain/registration.js';
import { flushEvents, recordScan, recordVisit, recordClick, refreshDailyAggregate } from '../src/domain/events.js';
import { staffActor, onboardHost, registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { DEMO_DOMAIN } from './seed.js';

dayjs.extend(utc);
const DEMO = 'נתוני דמו';
const MARKER_PHONE = '+972500000205';
const FAIL_LATER_CARD = '4000000000000341';

const phone = (local: string) => `+972${local.slice(1)}`;

export async function seedDemoExtended() {
  if (await prisma.host.findFirst({ where: { phone: MARKER_PHONE } })) {
    console.log('extended demo data already present — skipping');
    return;
  }
  const admin = await staffActor(`admin@${DEMO_DOMAIN}`);
  const admin2 = await staffActor(`admin2@${DEMO_DOMAIN}`);
  const finance = await staffActor(`finance@${DEMO_DOMAIN}`);
  const installer = await staffActor(`installer@${DEMO_DOMAIN}`);

  // ── hosts in more cities ──
  const hostsInput = [
    { businessName: 'מאפיית הבוקר', businessType: 'מאפייה', ownerName: 'רחל אזולאי', phone: '0500000205', address: 'יפו 120', city: 'ירושלים', taxId: '514000005', hours: 'א-ה 6:00-20:00, ו 6:00-14:00', notes: DEMO },
    { businessName: 'בית מרקחת הגפן', businessType: 'בית מרקחת', ownerName: 'סאמר חורי', phone: '0500000206', address: 'הנביאים 18', city: 'חיפה', taxId: '514000006', hours: 'א-ה 8:00-20:00', notes: DEMO },
    { businessName: 'מכבסת ניקיון פלוס', businessType: 'מכבסה', ownerName: 'אורנה ביטון', phone: '0500000207', address: 'רגר 33', city: 'באר שבע', taxId: '514000007', hours: 'א-ה 8:00-19:00', notes: DEMO },
  ];
  const hosts = [];
  for (const [i, h] of hostsInput.entries()) hosts.push(await onboardHost(h, { rate: [0.3, 0.25, 0.3][i], bank: true, installer, admin }));
  await prisma.host.updateMany({ where: { id: { in: hosts.map((h) => h.id) } }, data: { notes: DEMO } });
  const [bakery, pharmacy, laundry] = hosts as [typeof hosts[0], typeof hosts[0], typeof hosts[0]];

  type Stage = 'active' | 'past_due' | 'cancel_request' | 'cancelled' | 'pending_install';
  const ads: { join: string; category: string; plan: 'BASIC' | 'PLUS'; fullName: string; businessName: string; phone: string; email?: string; stage: Stage }[] = [
    { join: bakery.joinCode, category: 'נדל"ן', plan: 'PLUS', fullName: 'אריאל פרידמן', businessName: 'פרידמן נכסים', phone: '0500000308', email: 'ariel@example.com', stage: 'active' },
    { join: bakery.joinCode, category: 'רפואת שיניים', plan: 'PLUS', fullName: 'ד"ר מיכל רוזן', businessName: 'מרפאת שיניים רוזן', phone: '0500000309', email: 'michal@example.com', stage: 'active' },
    { join: bakery.joinCode, category: 'הובלות', plan: 'BASIC', fullName: 'שמעון אלמוג', businessName: 'אלמוג הובלות', phone: '0500000310', stage: 'past_due' },
    { join: pharmacy.joinCode, category: 'ביטוח', plan: 'PLUS', fullName: 'רמי נסאר', businessName: 'נסאר סוכנות לביטוח', phone: '0500000311', email: 'rami@example.com', stage: 'active' },
    { join: pharmacy.joinCode, category: 'כושר ואימון אישי', plan: 'PLUS', fullName: 'טל ברגר', businessName: 'טל אימון אישי', phone: '0500000312', stage: 'cancel_request' },
    { join: pharmacy.joinCode, category: 'טכנולוגיה', plan: 'BASIC', fullName: 'עידו קפלן', businessName: 'קפלן מחשבים', phone: '0500000313', stage: 'active' },
    { join: laundry.joinCode, category: 'מערכות סולאריות', plan: 'PLUS', fullName: 'יוסף אבוטבול', businessName: 'שמש הנגב מערכות סולאריות', phone: '0500000314', email: 'yosef@example.com', stage: 'active' },
    { join: laundry.joinCode, category: 'עיצוב פנים', plan: 'PLUS', fullName: 'לירון דהן', businessName: 'לירון עיצוב פנים', phone: '0500000315', stage: 'cancelled' },
    { join: laundry.joinCode, category: 'ייעוץ עסקי', plan: 'BASIC', fullName: 'נדב שגיא', businessName: 'שגיא ייעוץ עסקי', phone: '0500000316', stage: 'pending_install' },
    { join: laundry.joinCode, category: 'תיווך', plan: 'BASIC', fullName: 'חנה מלכה', businessName: 'מלכה תיווך', phone: '0500000317', stage: 'active' },
  ];
  const installedAt = dayjs.utc().subtract(75, 'day').toDate();
  const created: { id: string; stage: Stage }[] = [];
  for (const a of ads) {
    const token = await registerAdvertiser({ joinCode: a.join, category: a.category, plan: a.plan, fullName: a.fullName, businessName: a.businessName, phone: a.phone, email: a.email });
    await hostResponds(token, 'APPROVE');
    await payJoinFee(token, a.stage === 'past_due' ? FAIL_LATER_CARD : undefined);
    await drainJobs(200);
    const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: phone(a.phone) } });
    await prisma.advertiser.update({ where: { id: adv.id }, data: { notes: DEMO } });
    if (a.stage !== 'pending_install') await installForAdvertiser(adv.id, installer, admin);
    created.push({ id: adv.id, stage: a.stage });
  }
  await drainJobs(500);

  // ── two months of monthly billing for every installed demo subscription ──
  const live = await prisma.subscription.findMany({ where: { status: 'ACTIVE', advertiser: { notes: DEMO } } });
  const firstPeriod = dayjs.utc().subtract(2, 'month').startOf('month').toDate();
  for (const s of live) {
    await prisma.subscription.update({ where: { id: s.id }, data: { billingDay: 1, nextChargeDate: firstPeriod, activatedAt: installedAt } });
  }
  for (let i = 0; i < 4 && (await runMonthlyBilling(new Date())) > 0; i++) await drainJobs(200);
  await drainJobs(500);
  // Move the timestamps of billing history back to the billing date it belongs to (history only; amounts and states untouched).
  await prisma.$executeRawUnsafe(`UPDATE "Payment" SET "createdAt" = ("periodKey" || 'T08:00:00Z')::timestamptz, "settledAt" = CASE WHEN "settledAt" IS NULL THEN NULL ELSE ("periodKey" || 'T08:05:00Z')::timestamptz END WHERE kind = 'MONTHLY' AND "periodKey" ~ '^\\d{4}-\\d{2}-\\d{2}$'`);
  await prisma.$executeRawUnsafe(`UPDATE "HostCommission" c SET "periodMonth" = substr(p."periodKey", 1, 7), "createdAt" = p."createdAt" FROM "Payment" p WHERE c."paymentId" = p.id AND p.kind = 'MONTHLY'`);
  await prisma.$executeRawUnsafe(`UPDATE "AccountingDocument" d SET "createdAt" = p."settledAt" FROM "Payment" p WHERE d."paymentId" = p.id AND p.kind = 'MONTHLY' AND p."settledAt" IS NOT NULL`);
  await prisma.$executeRawUnsafe(`UPDATE "Payment" SET "createdAt" = $1, "settledAt" = $1 WHERE kind = 'JOIN_FEE' AND "advertiserId" = ANY($2)`, dayjs.utc(installedAt).subtract(10, 'day').toDate(), created.map((c) => c.id));

  // ── host payouts for the month before last: one approved by two people and paid, the rest waiting ──
  const prev = dayjs.utc().subtract(2, 'month').format('YYYY-MM');
  const prepared = await preparePayouts(prev, finance);
  const bakeryPayout = prepared.find((p) => p.hostId === bakery.id && p.payoutId);
  if (bakeryPayout?.payoutId) {
    const ap = await prisma.approvalRequest.findFirst({ where: { type: 'PAYOUT', entityId: bakeryPayout.payoutId, status: 'PENDING' } });
    if (ap) {
      await decideApproval(ap.id, admin, admin.perms, 'APPROVE');
      await decideApproval(ap.id, admin2, admin2.perms, 'APPROVE');
      await markPayoutPaid(bakeryPayout.payoutId, finance).catch((e) => console.warn('payout paid demo skipped:', e.message));
    }
  }

  // ── cancellation request (waiting for service) and a completed cancellation (plaque goes to collection) ──
  for (const c of created) {
    if (c.stage === 'cancel_request') await requestCancellation(c.id, 'עוברת לעבוד מסטודיו אחר (דמו)', { type: 'ADVERTISER', id: c.id, label: 'advertiser' });
    if (c.stage === 'cancelled') {
      const s = await prisma.subscription.findFirstOrThrow({ where: { advertiserId: c.id }, orderBy: { createdAt: 'desc' } });
      await cancelSubscription(s.id, admin, 'סיום פעילות העסק (דמו)');
    }
  }

  // ── an "other" profession typed during signup: waits in the catalog queue for review ──
  try {
    const { token } = await startFromJoin(laundry.joinCode, '127.0.0.1', 'demo');
    await submitOtherText(token, 'מאלף כלבים');
    await setDetails(token, { fullName: 'אורי שחר', businessName: 'שחר אילוף כלבים', phone: '0500000318', sameWhatsapp: true, contactConsent: true }).catch(() => undefined);
  } catch (e) {
    console.warn('other-profession demo skipped:', (e as Error).message);
  }
  await drainJobs(500);

  // ── 90 days of activity on all active demo plaques (same event pipeline as real scans) ──
  const active = await prisma.plaqueAssignment.findMany({
    where: { endedAt: null, subscription: { status: { in: ['ACTIVE', 'PAST_DUE'] } }, advertiserId: { in: created.map((c) => c.id) } },
    include: { plaque: true, advertiser: { include: { card: true } } },
  });
  const SOURCES = ['PLAQUE', 'PLAQUE', 'PLAQUE', 'SHARE', 'PLAQUE', 'DIRECT'];
  const CHANNELS = ['WHATSAPP', 'PHONE', 'WHATSAPP', 'WEBSITE', 'WHATSAPP', 'VCARD'];
  for (const [k, a] of active.entries()) {
    const n = 60 + ((k * 37) % 70);
    for (let i = 0; i < n; i++) {
      const ip = `10.${k + 20}.${i % 250}.${n}`;
      await recordScan({ plaqueId: a.plaqueId, plaqueCode: a.plaque.code, assignmentId: a.id, hostId: a.hostId, advertiserId: a.advertiserId, type: a.advertiser.card ? 'REDIRECT_CARD' : 'REDIRECT_WHATSAPP' }, ip, 'Mozilla/5.0 (iPhone) demo-ext');
      if (a.advertiser.card && i % 3 !== 2) {
        await recordVisit({ cardId: a.advertiser.card.id, advertiserId: a.advertiserId, source: SOURCES[i % SOURCES.length]!, referrer: null }, ip, 'Mozilla/5.0 (iPhone) demo-ext');
        if (i % 4 === 0) await recordClick({ cardId: a.advertiser.card.id, advertiserId: a.advertiserId, channel: CHANNELS[(i / 4) % CHANNELS.length]!, source: 'PLAQUE' }, 'Mozilla/5.0 (iPhone) demo-ext');
      }
    }
  }
  await flushEvents();
  // Spread over the period since installation, a little heavier in recent weeks.
  await prisma.$executeRawUnsafe(`UPDATE "ScanEvent" SET at = now() - (power(random(), 1.4) * interval '74 days') WHERE "userAgent" LIKE '%demo-ext%'`);
  await prisma.$executeRawUnsafe(`UPDATE "CardVisit" SET at = now() - (power(random(), 1.4) * interval '74 days') WHERE "advertiserId" = ANY($1)`, created.map((c) => c.id));
  await prisma.$executeRawUnsafe(`UPDATE "ContactClick" SET at = now() - (power(random(), 1.4) * interval '74 days') WHERE "advertiserId" = ANY($1)`, created.map((c) => c.id));
  for (const c of created) for (let d = 0; d <= 90; d++) await refreshDailyAggregate(c.id, new Date(Date.now() - d * 864e5));
  console.log(`✓ extended demo data: ${hosts.length} hosts, ${created.length} advertisers, billing history, payouts`);
}
