import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';

export type TourStep = { id: string; target?: string; title: string; body: string; enter?: () => void };
type Box = { x: number; y: number; w: number; h: number; r: number };

function measureTarget(selector?: string): Box | null {
  if (!selector) return null;
  const els = Array.from(document.querySelectorAll(selector)).filter(e => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0; });
  if (!els.length) return null;
  const rects = els.map(e => e.getBoundingClientRect());
  const vw = window.innerWidth, vh = window.innerHeight;
  const l = Math.max(0, Math.min(...rects.map(q => q.left))), t = Math.max(0, Math.min(...rects.map(q => q.top)));
  const r = Math.min(vw, Math.max(...rects.map(q => q.right))), b = Math.min(vh, Math.max(...rects.map(q => q.bottom)));
  if (r <= l || b <= t) return null;
  const w = r - l, h = b - t;
  // Big panels and full width bars get a ring inside their edges. Small controls get an even gap all round.
  const big = w * h > vw * vh * 0.2 || w > vw * 0.9 || h > vh * 0.9;
  const gap = Math.min(l, t, vw - r, vh - b);
  const pad = big ? -6 : Math.max(4, Math.min(8, gap));
  const x = Math.max(0, l - pad), y = Math.max(0, t - pad);
  const bw = Math.min(vw, r + pad) - x, bh = Math.min(vh, b + pad) - y;
  const own = Math.max(...els.map(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0));
  const pill = own >= Math.min(w, h) / 2 - 1;
  const radius = pill ? Math.min(bw, bh) / 2 : Math.min(big ? Math.max(14, own) : own + Math.max(pad, 0), Math.min(bw, bh) / 2);
  return { x, y, w: bw, h: bh, r: radius };
}

function useTween(target: Box): Box {
  const cur = useRef(target);
  const raf = useRef(0);
  const [v, setV] = useState(target);
  useEffect(() => {
    const a = { ...cur.current }, t0 = performance.now();
    const D = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 380;
    cancelAnimationFrame(raf.current);
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - p, 3);
      const n = { x: a.x + (target.x - a.x) * e, y: a.y + (target.y - a.y) * e, w: a.w + (target.w - a.w) * e, h: a.h + (target.h - a.h) * e, r: a.r + (target.r - a.r) * e };
      cur.current = n; setV(n);
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target.x, target.y, target.w, target.h, target.r]);
  return v;
}

function holePath(vw: number, vh: number, b: Box) {
  const r = Math.max(0, Math.min(b.r, b.w / 2, b.h / 2)), x2 = b.x + b.w, y2 = b.y + b.h;
  return `path(evenodd, "M0 0H${vw}V${vh}H0Z M${b.x + r} ${b.y}H${x2 - r}A${r} ${r} 0 0 1 ${x2} ${b.y + r}V${y2 - r}A${r} ${r} 0 0 1 ${x2 - r} ${y2}H${b.x + r}A${r} ${r} 0 0 1 ${b.x} ${y2 - r}V${b.y + r}A${r} ${r} 0 0 1 ${b.x + r} ${b.y}Z")`;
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

  const shown = useTween(box ?? { x: vp.w / 2, y: vp.h / 2, w: 0, h: 0, r: 0 });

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
    <div className="tour-dim" style={{ clipPath: holePath(vp.w, vp.h, shown), WebkitClipPath: holePath(vp.w, vp.h, shown) }} />
    {box && <div className="tour-ring" style={{ left: shown.x, top: shown.y, width: shown.w, height: shown.h, borderRadius: shown.r }} />}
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
