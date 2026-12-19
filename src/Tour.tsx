import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';

export type TourStep = { id: string; target?: string; title: string; body: string; enter?: () => void };
type Box = { x: number; y: number; w: number; h: number };
const PAD = 8;

function measureTarget(selector?: string): Box | null {
  if (!selector) return null;
  const els = Array.from(document.querySelectorAll(selector)).map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
  if (!els.length) return null;
  const vw = window.innerWidth, vh = window.innerHeight;
  const l = Math.max(0, Math.min(...els.map(r => r.left))), t = Math.max(0, Math.min(...els.map(r => r.top)));
  const r = Math.min(vw, Math.max(...els.map(q => q.right))), b = Math.min(vh, Math.max(...els.map(q => q.bottom)));
  if (r <= l || b <= t) return null;
  const x = Math.max(4, l - PAD), y = Math.max(4, t - PAD);
  return { x, y, w: Math.min(vw - 4, r + PAD) - x, h: Math.min(vh - 4, b + PAD) - y };
}

export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: (finished: boolean) => void }) {
  const list = useRef(steps).current;
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [cardH, setCardH] = useState(230);
  const card = useRef<HTMLDivElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);
  const step = list[i], last = i === list.length - 1;

  const measure = useCallback(() => { setVp({ w: window.innerWidth, h: window.innerHeight }); setBox(measureTarget(list[i].target)); }, [i, list]);
  useLayoutEffect(() => {
    list[i].enter?.();
    measure();
    const timers = [60, 240, 520].map(ms => window.setTimeout(measure, ms));
    window.addEventListener('resize', measure);
    return () => { timers.forEach(window.clearTimeout); window.removeEventListener('resize', measure); };
  }, [i, list, measure]);
  useLayoutEffect(() => { if (card.current) setCardH(card.current.offsetHeight); nextBtn.current?.focus({ preventScroll: true }); }, [i, box]);

  const go = useCallback((d: number) => { if (d > 0 && last) onClose(true); else setI(n => Math.min(list.length - 1, Math.max(0, n + d))); }, [last, list.length, onClose]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(false);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go, onClose]);

  const hole = box ?? { x: vp.w / 2, y: vp.h / 2, w: 0, h: 0 };
  const px = (n: number) => Math.max(0, Math.round(n));
  const dims: CSSProperties[] = [
    { left: 0, top: 0, width: vp.w, height: px(hole.y) },
    { left: 0, top: px(hole.y + hole.h), width: vp.w, height: px(vp.h - hole.y - hole.h) },
    { left: 0, top: px(hole.y), width: px(hole.x), height: px(hole.h) },
    { left: px(hole.x + hole.w), top: px(hole.y), width: px(vp.w - hole.x - hole.w), height: px(hole.h) },
  ];

  const cw = Math.min(370, vp.w - 24);
  let left = (vp.w - cw) / 2, top = Math.max(12, (vp.h - cardH) / 2);
  if (box) {
    const above = box.y, below = vp.h - box.y - box.h, gap = 14, cx = box.x + box.w / 2 - cw / 2;
    if (vp.w < 640) {
      left = (vp.w - cw) / 2;
      top = above >= cardH + gap + 8 ? box.y - cardH - gap : below >= cardH + gap + 8 ? box.y + box.h + gap : box.y + box.h / 2 > vp.h / 2 ? 12 : vp.h - cardH - 12;
    } else if (below >= cardH + gap + 8) { left = cx; top = box.y + box.h + gap; }
    else if (above >= cardH + gap + 8) { left = cx; top = box.y - cardH - gap; }
    else if (vp.w - box.x - box.w >= cw + gap + 8) { left = box.x + box.w + gap; top = box.y + box.h / 2 - cardH / 2; }
    else if (box.x >= cw + gap + 8) { left = box.x - cw - gap; top = box.y + box.h / 2 - cardH / 2; }
    else { left = (vp.w - cw) / 2; top = vp.h - cardH - 16; }
  }
  left = Math.min(Math.max(12, left), Math.max(12, vp.w - cw - 12));
  top = Math.min(Math.max(12, top), Math.max(12, vp.h - cardH - 12));

  return <div className="tour" role="dialog" aria-modal="true" aria-label="Site tour">
    <div className="tour-shield" />
    {dims.map((s, n) => <div key={n} className="tour-dim" style={s} />)}
    {box && <div className="tour-ring" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
    <div ref={card} className="tour-card" style={{ left, top, width: cw }}>
      <div key={step.id} className="tour-body">
        <div className="tour-top"><span>STEP {i + 1} OF {list.length}</span><button className="icon-button" onClick={() => onClose(false)} aria-label="Skip tour"><X size={16} /></button></div>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
      </div>
      <div className="tour-progress"><i style={{ width: `${((i + 1) / list.length) * 100}%` }} /></div>
      <div className="tour-actions">
        {i === 0 ? <button className="text-button" onClick={() => onClose(false)}>Skip tour</button> : <button className="secondary-button compact" onClick={() => go(-1)}><ArrowLeft size={15} /> Back</button>}
        <button ref={nextBtn} className="primary-button compact" onClick={() => go(1)}>{last ? 'Finish' : 'Next'} {!last && <ArrowRight size={15} />}</button>
      </div>
    </div>
  </div>;
}
