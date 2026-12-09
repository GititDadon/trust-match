// Digital card editor shared by the advertiser area ("הכרטיס שלי") and the control center. Changes stay in a local
// draft (kept on the device if a save fails) until saved; the live preview shows exactly what will be published.
import { useState, type ReactNode } from 'react';
import { Badge, Button, Card, Field, Input, Modal, Notice, Section, Tabs, Textarea, cx, errorText, useToast } from './kit';
import { CropModal, type Crop } from './Cropper';
import { CardPreview, TEMPLATES, TemplateThumb, type CardData, type CardTemplate } from './brand';

export type CardDraft = { data: CardData; template: CardTemplate };

export function CardEditor({ initial, editable, draftKey, icon, imageUrl, hostName, category, onSave, saveLabel, onImage, imageBusy, improve, header, phoneHint }: {
  initial: CardDraft; editable: boolean; draftKey: string; icon?: string | null; imageUrl?: string | null; hostName?: string | null; category?: string | null;
  onSave: (d: CardDraft) => Promise<unknown>; saveLabel: string; onImage: (kind: 'ICON' | 'LOGO' | 'PHOTO', file?: File, crop?: Crop) => Promise<unknown>; imageBusy?: boolean;
  improve?: (description: string) => Promise<{ suggestion: string; flagged: string[] }>; header?: ReactNode; phoneHint?: string;
}) {
  const toast = useToast();
  const [draft, setDraftState] = useState<CardDraft | null>(() => { try { return JSON.parse(localStorage.getItem(draftKey) ?? 'null'); } catch { return null; } });
  const setDraft = (d: CardDraft | null) => { setDraftState(d); if (d) localStorage.setItem(draftKey, JSON.stringify(d)); else localStorage.removeItem(draftKey); };
  const [tab, setTab] = useState<'details' | 'services' | 'links' | 'image'>('details');
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sugg, setSugg] = useState<{ suggestion: string; flagged: string[] } | null>(null);
  const [improving, setImproving] = useState(false);
  const [cropFile, setCropFile] = useState<{ kind: 'LOGO' | 'PHOTO'; file: File } | null>(null);
  const cur = draft ?? initial;
  const set = (patch: Partial<CardData>) => setDraft({ ...cur, data: { ...cur.data, ...patch } });
  const u = (k: keyof CardData) => (e: { target: { value: string } }) => set({ [k]: e.target.value });
  const list = (k: 'services' | 'serviceAreas') => (e: { target: { value: string } }) => set({ [k]: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) });
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await onSave(draft);
      setDraft(null); // only cleared after the server confirmed the save
    } catch (e) {
      toast.err(`${errorText(e)} · הטיוטה נשמרה במכשיר ולא אבדה`);
    } finally {
      setSaving(false);
    }
  };
  const previewEl = <CardPreview data={cur.data} template={cur.template} icon={icon} imageUrl={imageUrl} hostName={hostName} category={category} />;
  return (
    <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
      <div className="grid gap-5 min-w-0">
        {header}
        {!editable && <Notice tone="sand">עריכת הכרטיס זמינה במסלול פלוס.</Notice>}
        {draft && <Notice tone="blue">{saveLabel.includes('פרסום') ? 'יש שינויים שטרם פורסמו' : 'יש שינויים שטרם נשמרו'}. הם שמורים במכשיר הזה עד לשמירה.</Notice>}
        <div className="flex items-center justify-between gap-2 lg:hidden"><span className="text-sm text-ink-500">רוצים לראות איך זה ייראה?</span><Button size="sm" variant="secondary" onClick={() => setPreview(true)}>תצוגה בנייד</Button></div>
        <Section title="עיצוב">
          <div className="grid grid-cols-3 gap-2">{TEMPLATES.map((t) => <button key={t.key} type="button" disabled={!editable} aria-pressed={cur.template === t.key} onClick={() => setDraft({ ...cur, template: t.key })} className={cx('rounded-xl border-2 p-2.5 text-right transition', cur.template === t.key ? 'border-brand-600 bg-brand-600/5' : 'border-paper-200 hover:border-paper-300')}><TemplateThumb k={t.key} /><div className="font-medium text-sm mt-2">{t.name}</div><div className="text-xs text-ink-400 mt-0.5">{t.desc}</div></button>)}</div>
        </Section>
        <Card className="p-0 overflow-hidden">
          <div className="px-4 pt-1"><Tabs value={tab} onChange={setTab} tabs={[{ key: 'details', label: 'פרטי העסק' }, { key: 'services', label: 'שירותים' }, { key: 'links', label: 'קשר וקישורים' }, { key: 'image', label: 'תמונה ולוגו' }]} /></div>
          <fieldset disabled={!editable} className="grid gap-3 p-5">
            {tab === 'details' && <>
              <div className="grid sm:grid-cols-2 gap-3"><Field label="שם בעל העסק"><Input value={cur.data.fullName} onChange={u('fullName')} maxLength={80} /></Field><Field label="שם העסק"><Input value={cur.data.businessName ?? ''} onChange={u('businessName')} maxLength={100} /></Field></div>
              <Field label="תחום / כותרת מקצועית" hint="למשל: עורכת דין לדיני משפחה"><Input value={cur.data.title ?? ''} onChange={u('title')} maxLength={120} /></Field>
              <Field label="תיאור העסק" hint={`${(cur.data.description ?? '').length}/500${improve ? ' · אפשר לבקש הצעת ניסוח. רק מה שתאשרו יישמר' : ''}`}>
                <Textarea value={cur.data.description ?? ''} onChange={u('description')} rows={4} maxLength={500} />
              </Field>
              {improve && <div><Button type="button" size="sm" variant="ghost" loading={improving} onClick={async () => { setImproving(true); try { setSugg(await improve(cur.data.description ?? '')); } catch (e) { toast.err(e); } finally { setImproving(false); } }}>✨ הצעת ניסוח</Button></div>}
              {sugg && <Notice tone="blue" title="הצעה לניסוח">{sugg.suggestion}{sugg.flagged.length > 0 && <div className="text-xs mt-1 text-amber-700">הוסרו טענות שלא ניתן לאמת: {sugg.flagged.join(', ')}</div>}<div className="mt-2 flex gap-2"><Button type="button" size="sm" onClick={() => { set({ description: sugg.suggestion }); setSugg(null); }}>שימוש בהצעה</Button><Button type="button" size="sm" variant="ghost" onClick={() => setSugg(null)}>ביטול</Button></div></Notice>}
            </>}
            {tab === 'services' && <>
              <Field label="שירותים ותחומי התמחות" hint="מופרדים בפסיק"><Textarea rows={3} value={(cur.data.services ?? []).join(', ')} onChange={list('services')} /></Field>
              {(cur.data.services ?? []).length > 0 && <div className="flex flex-wrap gap-1.5">{cur.data.services!.map((x) => <Badge key={x}>{x}</Badge>)}</div>}
              <Field label="אזורי שירות" hint="מופרדים בפסיק"><Input value={(cur.data.serviceAreas ?? []).join(', ')} onChange={list('serviceAreas')} /></Field>
              <Field label="כתובת" hint="מוצגת בכרטיס רק אם הוזנה"><Input value={cur.data.address ?? ''} onChange={u('address')} maxLength={200} /></Field>
            </>}
            {tab === 'links' && <div className="grid sm:grid-cols-2 gap-3">
              <Field label="טלפון ווואטסאפ" hint={phoneHint ?? 'שינוי מספר מתבצע באימות קוד'}><Input value={(cur.data.phone ?? '').replace('+972', '0')} disabled className="ltr text-right" /></Field>
              <Field label="דוא״ל"><Input type="email" value={cur.data.email ?? ''} onChange={u('email')} className="ltr text-right" /></Field>
              <Field label="אתר"><Input value={cur.data.website ?? ''} onChange={u('website')} className="ltr text-right" placeholder="https://" /></Field>
              <Field label="פייסבוק"><Input value={cur.data.facebook ?? ''} onChange={u('facebook')} className="ltr text-right" placeholder="https://facebook.com/…" /></Field>
              <Field label="אינסטגרם"><Input value={cur.data.instagram ?? ''} onChange={u('instagram')} className="ltr text-right" placeholder="https://instagram.com/…" /></Field>
              <Field label="לינקדאין"><Input value={cur.data.linkedin ?? ''} onChange={u('linkedin')} className="ltr text-right" placeholder="https://linkedin.com/in/…" /></Field>
            </div>}
            {tab === 'image' && <div className="grid gap-3">
              <p className="text-sm text-ink-500">בחרו מה יוצג בראש הכרטיס: הסמל המקצועי, הלוגו של העסק או תמונה אישית. התמונה נשמרת ומתעדכנת בכרטיס מיד.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" loading={imageBusy} onClick={() => onImage('ICON').then(() => toast.ok('הכרטיס מציג כעת את סמל התחום'), toast.err)}>סמל התחום</Button>
                {(['LOGO', 'PHOTO'] as const).map((k) => (
                  <label key={k} className="inline-flex items-center h-8 px-3 rounded-xl border border-paper-300 text-sm cursor-pointer hover:bg-paper-50 focus-within:ring-2 focus-within:ring-brand-500">
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (f.size > 8 * 1024 * 1024) return toast.err('הקובץ גדול מדי (עד 8MB)'); setCropFile({ kind: k, file: f }); }} />{k === 'LOGO' ? 'העלאת לוגו' : 'העלאת תמונה'}
                  </label>
                ))}
              </div>
              <p className="text-xs text-ink-400">PNG, JPG או WEBP עד 8MB. אחרי הבחירה אפשר לחתוך ולמקם.</p>
            </div>}
          </fieldset>
        </Card>
        {draft && <div className="sticky bottom-20 md:bottom-4 z-10 flex flex-wrap gap-2 bg-paper-100/90 backdrop-blur rounded-2xl p-2 -m-2"><Button size="lg" loading={saving} onClick={save}>{saveLabel}</Button><Button size="lg" variant="secondary" onClick={() => setPreview(true)}>תצוגה מקדימה</Button><Button size="lg" variant="ghost" onClick={() => setDraft(null)}>ביטול שינויים</Button></div>}
      </div>
      <div className="hidden lg:block lg:sticky lg:top-6"><div className="text-sm text-ink-400 mb-2 text-center">תצוגה מקדימה {draft ? '(כולל שינויים שטרם נשמרו)' : ''}</div>{previewEl}</div>
      <Modal open={preview} onClose={() => setPreview(false)} title="תצוגה מקדימה">{previewEl}</Modal>
      <CropModal file={cropFile?.file ?? null} busy={imageBusy} onCancel={() => setCropFile(null)} onDone={(crop) => cropFile && onImage(cropFile.kind, cropFile.file, crop).then(() => { toast.ok('התמונה נשמרה בכרטיס'); setCropFile(null); }, toast.err)} />
    </div>
  );
}
