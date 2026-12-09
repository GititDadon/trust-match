// Square image cropper: drag to position, slider to zoom. Returns the crop in the image's natural pixels;
// the server re-validates and performs the actual crop (the browser never sends a modified file).
import { useEffect, useRef, useState } from 'react';
import { Button, Modal } from './kit';

export type Crop = { x: number; y: number; w: number; h: number };
const FRAME = 260;

export function CropModal({ file, onCancel, onDone, busy }: { file: File | null; onCancel: () => void; onDone: (crop: Crop) => void; busy?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [nat, setNat] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setUrl(u); setZoom(1); setPos({ x: 0, y: 0 }); setNat({ w: 0, h: 0 });
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const base = nat.w && nat.h ? FRAME / Math.min(nat.w, nat.h) : 1; // scale at which the short side fills the frame
  const scale = base * zoom;
  const dispW = nat.w * scale, dispH = nat.h * scale;
  const clamp = (p: { x: number; y: number }) => ({ x: Math.min(0, Math.max(FRAME - dispW, p.x)), y: Math.min(0, Math.max(FRAME - dispH, p.y)) });
  useEffect(() => { if (nat.w) setPos((p) => clamp(p)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [zoom, nat.w]);

  const done = () => {
    const side = FRAME / scale;
    onDone({ x: Math.round(-pos.x / scale), y: Math.round(-pos.y / scale), w: Math.round(side), h: Math.round(side) });
  };

  return (
    <Modal open={!!file} onClose={onCancel} title="חיתוך התמונה" footer={<><Button loading={busy} disabled={!nat.w} onClick={done}>שמירה</Button><Button variant="ghost" onClick={onCancel}>ביטול</Button></>}>
      <div className="grid gap-4 justify-items-center">
        <div
          dir="ltr"
          className="relative overflow-hidden rounded-2xl bg-sand-200 touch-none cursor-grab active:cursor-grabbing select-none"
          style={{ width: FRAME, height: FRAME }}
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y }; }}
          onPointerMove={(e) => { const d = drag.current; if (d) setPos(clamp({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y })); }}
          onPointerUp={() => (drag.current = null)}
          onKeyDown={(e) => { const step = 10; const m: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }; const v = m[e.key]; if (v) { e.preventDefault(); setPos((p) => clamp({ x: p.x + v[0], y: p.y + v[1] })); } }}
          tabIndex={0}
          role="img"
          aria-label="אזור החיתוך. גררו או השתמשו בחצים כדי למקם"
        >
          {url && <img src={url} alt="" draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} style={{ position: 'absolute', left: pos.x, top: pos.y, width: dispW || undefined, height: dispH || undefined, maxWidth: 'none' }} />}
          <div className="absolute inset-0 rounded-full ring-[999px] ring-black/35 pointer-events-none" />
        </div>
        <label className="flex items-center gap-3 text-sm w-full max-w-[260px]">
          <span className="text-navy-500">הגדלה</span>
          <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-teal-600" />
        </label>
        <p className="text-xs text-navy-400 text-center">גררו את התמונה כדי למקם אותה. כך היא תוצג בכרטיס.</p>
      </div>
    </Modal>
  );
}
