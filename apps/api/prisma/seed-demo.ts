// DEMO DATA for the preview environment only. All names and numbers are fictional (050-0000xxx range) and
// every host/advertiser is marked "נתוני דמו". Created through the real domain flows so states are consistent.
import { prisma } from '../src/db.js';
import { createPlaque } from '../src/domain/plaques.js';
import { SYSTEM } from '../src/lib/audit.js';
import { drainJobs } from '../src/jobs/queue.js';
import { assignInstaller } from '../src/domain/installations.js';
import { requestCommissionChange } from '../src/domain/hosts.js';
import { flushEvents, recordScan, recordVisit, recordClick, refreshDailyAggregate } from '../src/domain/events.js';
import { staffActor, onboardHost, registerAdvertiser, hostResponds, payJoinFee, installForAdvertiser } from '../src/dev/scenario.js';
import { DEMO_DOMAIN } from './seed.js';

const DEMO = 'נתוני דמו';

export async function seedDemoData() {
  if (await prisma.host.findFirst({ where: { notes: DEMO } })) {
    console.log('demo data already present — skipping base stage');
  } else {
    await seedDemoBase();
  }
  const { seedDemoExtended } = await import('./seed-demo-extended.js');
  await seedDemoExtended();
}

async function seedDemoBase() {
  const admin = await staffActor(`admin@${DEMO_DOMAIN}`);
  const installer = await staffActor(`installer@${DEMO_DOMAIN}`);

  // stock plaques for every launch category
  const cats = await prisma.category.findMany({ where: { status: 'APPROVED', productionApproved: true } });
  await prisma.$transaction(async (tx) => {
    for (const c of cats) for (let i = 0; i < 3; i++) await createPlaque(tx, { categoryId: c.id, physicalStatus: 'IN_STOCK', supplier: 'ספק דמו' }, SYSTEM);
  }, { timeout: 120_000 });

  const hostsInput = [
    { businessName: 'מכולת השכונה', businessType: 'מכולת', ownerName: 'דנה לוי', phone: '0500000201', address: 'הרצל 10', city: 'רמת גן', taxId: '514000001', hours: 'א-ה 7:00-21:00', notes: DEMO },
    { businessName: 'קפה הפינה', businessType: 'בית קפה', ownerName: 'אבי כהן', phone: '0500000202', address: 'ביאליק 5', city: 'תל אביב', taxId: '514000002', hours: 'א-ו 7:00-19:00', notes: DEMO },
    { businessName: 'מספרת סטייל', businessType: 'מספרה', ownerName: 'מירב פרץ', phone: '0500000203', address: 'סוקולוב 22', city: 'חולון', taxId: '514000003', hours: 'ב-ו 9:00-19:00', notes: DEMO },
  ];
  const hosts = [];
  for (const [i, h] of hostsInput.entries()) hosts.push(await onboardHost(h, { rate: 0.3, bank: i !== 2, installer, admin }));
  await prisma.host.updateMany({ where: { id: { in: hosts.map((h) => h.id) } }, data: { notes: DEMO } });

  // A not-yet-active host (onboarding)
  const { createHost } = await import('../src/domain/hosts.js');
  await createHost({ businessName: 'פיצה רמה', businessType: 'פיצריה', ownerName: 'יוסי מזרחי', phone: '0500000204', address: 'ז׳בוטינסקי 40', city: 'פתח תקווה', taxId: '514000004', notes: DEMO }, admin);

  const ads = [
    { joinCode: hosts[0]!.joinCode, category: 'משפטים', plan: 'PLUS' as const, fullName: 'עו"ד רונית אברהם', businessName: 'אברהם ושות׳ משרד עורכי דין', phone: '0500000301', email: 'ronit@example.com', stage: 'active' },
    { joinCode: hosts[0]!.joinCode, category: 'אינסטלציה', plan: 'BASIC' as const, fullName: 'משה דוד', businessName: 'משה אינסטלציה', phone: '0500000302', stage: 'active' },
    { joinCode: hosts[1]!.joinCode, category: 'חשמל', plan: 'PLUS' as const, fullName: 'אלון ברק', businessName: 'ברק חשמל', phone: '0500000303', stage: 'active' },
    { joinCode: hosts[1]!.joinCode, category: 'חשבונאות', plan: 'PLUS' as const, fullName: 'שירה גולן', businessName: 'גולן ראיית חשבון', phone: '0500000304', stage: 'pending_install' },
    { joinCode: hosts[2]!.joinCode, category: 'צילום', plan: 'BASIC' as const, fullName: 'נועה שמש', businessName: 'נועה שמש צילום', phone: '0500000305', stage: 'pending_host' },
    { joinCode: hosts[2]!.joinCode, category: 'שיפוצים', plan: 'BASIC' as const, fullName: 'יעקב חדד', businessName: 'חדד שיפוצים', phone: '0500000306', stage: 'pending_payment' },
    { joinCode: hosts[0]!.joinCode, category: 'רכב', plan: 'BASIC' as const, fullName: 'גיל אוחיון', businessName: 'מוסך גיל', phone: '0500000307', stage: 'rejected' },
  ];
  for (const a of ads) {
    const token = await registerAdvertiser(a);
    if (a.stage === 'pending_host') continue;
    if (a.stage === 'rejected') {
      await hostResponds(token, 'REJECT', 'כבר יש מוסך בשכונה');
      continue;
    }
    await hostResponds(token, 'APPROVE');
    if (a.stage === 'pending_payment') continue;
    await payJoinFee(token);
    const adv = await prisma.advertiser.findUniqueOrThrow({ where: { phone: `+972${a.phone.slice(1)}` } });
    await prisma.advertiser.update({ where: { id: adv.id }, data: { notes: DEMO } });
    if (a.stage === 'active') await installForAdvertiser(adv.id, installer, admin);
  }
  await drainJobs(500);

  // Installer app demo: the pending installation is assigned to the demo installer.
  const openTasks = await prisma.installationTask.findMany({ where: { status: 'PLANNED' }, select: { id: true } });
  if (openTasks.length) {
    await assignInstaller(openTasks.map((t) => t.id), installer.id!, admin);
  }
  // Approval-queue demo: a commission change requested by ops, waiting for a second person (four-eyes).
  const ops = await staffActor(`ops@${DEMO_DOMAIN}`).catch(() => null);
  await requestCommissionChange(hosts[1]!.id, 0.32, new Date(), 'הסכם מעודכן עם בית הקפה (דמו)', ops ?? admin).catch((e) => console.warn('commission demo skipped:', e.message));

  // Activity for the last 30 days on active plaques (through the same event pipeline as real scans).
  const active = await prisma.plaqueAssignment.findMany({ where: { endedAt: null, subscription: { status: 'ACTIVE' } }, include: { plaque: true, advertiser: { include: { card: true } } } });
  for (const a of active) {
    const n = 20 + Math.floor(Math.random() * 25);
    for (let i = 0; i < n; i++) {
      await recordScan({ plaqueId: a.plaqueId, plaqueCode: a.plaque.code, assignmentId: a.id, hostId: a.hostId, advertiserId: a.advertiserId, type: a.advertiser.card ? 'REDIRECT_CARD' : 'REDIRECT_WHATSAPP' }, `10.0.${i}.${n}`, 'Mozilla/5.0 (iPhone) demo');
      if (a.advertiser.card && i % 2 === 0) {
        await recordVisit({ cardId: a.advertiser.card.id, advertiserId: a.advertiserId, source: 'PLAQUE', referrer: null }, `10.0.${i}.${n}`, 'Mozilla/5.0 (iPhone) demo');
        if (i % 4 === 0) await recordClick({ cardId: a.advertiser.card.id, advertiserId: a.advertiserId, channel: i % 8 === 0 ? 'PHONE' : 'WHATSAPP', source: 'PLAQUE' }, 'Mozilla/5.0 (iPhone) demo');
      }
    }
  }
  await flushEvents();
  // spread the demo scans over the last 30 days so charts have shape
  await prisma.$executeRawUnsafe(`UPDATE "ScanEvent" SET at = now() - (random() * interval '30 days') WHERE "userAgent" LIKE '%demo%'`);
  await prisma.$executeRawUnsafe(`UPDATE "CardVisit" SET at = now() - (random() * interval '30 days')`);
  await prisma.$executeRawUnsafe(`UPDATE "ContactClick" SET at = now() - (random() * interval '30 days')`);
  for (const a of active) for (let d = 0; d <= 30; d++) await refreshDailyAggregate(a.advertiserId, new Date(Date.now() - d * 864e5));
}
