// Accounting documents adapter (open decision #15). SANDBOX only: produces clearly-marked test documents,
// numbered SBX-…, that are NOT legal tax documents. VAT handling follows the billing.vatMode parameter.
import { prisma, type Db } from '../db.js';
import { config } from '../config.js';
import { fmtIls } from '../lib/money.js';
import { getSetting } from '../lib/settings.js';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function issueDocument(
  db: Db,
  p: { kind: 'INVOICE_RECEIPT' | 'RECEIPT' | 'CREDIT_NOTE'; paymentId?: string; refundId?: string; amount: number; customerName: string; businessName?: string; description: string },
) {
  const vatMode = (await getSetting('billing.vatMode')) as string;
  const count = await db.accountingDocument.count();
  const prefix = { INVOICE_RECEIPT: 'INV', RECEIPT: 'RCP', CREDIT_NOTE: 'CRN' }[p.kind];
  const number = `SBX-${prefix}-${String(count + 1).padStart(6, '0')}`;
  const title = { INVOICE_RECEIPT: 'חשבונית מס / קבלה', RECEIPT: 'קבלה', CREDIT_NOTE: 'הודעת זיכוי' }[p.kind];
  const html = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>${number}</title>
<style>body{font-family:Heebo,Arial,sans-serif;max-width:640px;margin:32px auto;color:#0f2340}h1{font-size:22px}.sbx{background:#fff3cd;border:1px solid #e0b100;padding:10px;border-radius:8px;font-weight:700}table{width:100%;border-collapse:collapse;margin-top:16px}td{padding:8px;border-bottom:1px solid #e5e7eb}</style>
<div class="sbx">מסמך בדיקה (Sandbox) – אינו מסמך חשבונאי ואינו תקף לצורכי מס. ספק המסמכים טרם נבחר.</div>
<h1>${title} ${number}</h1>
<p>${esc(config.brandName)} · תאריך: ${new Date().toLocaleDateString('he-IL')}</p>
<table><tr><td>לכבוד</td><td>${esc(p.customerName)}${p.businessName ? ' · ' + esc(p.businessName) : ''}</td></tr>
<tr><td>תיאור</td><td>${esc(p.description)}</td></tr>
<tr><td>סכום</td><td>${fmtIls(p.amount)}</td></tr>
<tr><td>מע"מ</td><td>${vatMode === 'UNDECIDED' ? 'טרם הוחלט (פרמטר)' : vatMode === 'INCLUDED' ? 'כלול במחיר' : 'בנוסף למחיר'}</td></tr></table></html>`;
  return db.accountingDocument.create({
    data: { kind: p.kind, number, paymentId: p.paymentId, refundId: p.refundId, amount: p.amount, provider: 'sandbox', html, isSandbox: true, sentAt: new Date(), sendCount: 1 },
  });
}
