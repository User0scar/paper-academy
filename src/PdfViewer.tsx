import { useEffect, useRef, useState } from 'react';

export type Locate = { line: string; word: string; page: number; pages: number; relY: number };
type Props = { url: string; zoom: number; onLocate?: (hit: Locate) => void };
let libPromise: Promise<typeof import('pdfjs-dist')> | undefined;
const loadLib = () => libPromise ??= (async () => {
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
})();

// Canvas PDF viewer: works on phones (where <iframe> PDFs often do not), keeps scroll between builds.
export function PdfViewer({ url, zoom, onLocate }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const pages = useRef<Array<{ page: import('pdfjs-dist').PDFPageProxy; bw: number; bh: number }>>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const el = box.current!;
    let t: number;
    const ro = new ResizeObserver(() => { window.clearTimeout(t); t = window.setTimeout(() => setWidth(el.clientWidth), 120); });
    ro.observe(el); setWidth(el.clientWidth);
    return () => { ro.disconnect(); window.clearTimeout(t); };
  }, []);

  useEffect(() => {
    if (!width) return;
    let dead = false;
    const el = box.current!;
    (async () => {
      try {
        const [lib, data] = await Promise.all([loadLib(), fetch(url).then(r => r.arrayBuffer())]);
        const pdf = await lib.getDocument({ data }).promise;
        const keep = el.scrollTop / Math.max(1, el.scrollHeight);
        const frag = document.createDocumentFragment();
        const loaded: typeof pages.current = [];
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n);
          if (dead) return;
          const base = page.getViewport({ scale: 1 });
          loaded.push({ page, bw: base.width, bh: base.height });
          const scale = ((width - 24) * zoom / 100) / base.width;
          const vp = page.getViewport({ scale: scale * dpr });
          const c = document.createElement('canvas');
          c.width = vp.width; c.height = vp.height;
          c.style.width = `${vp.width / dpr}px`; c.style.height = `${vp.height / dpr}px`;
          await page.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise;
          frag.append(c);
        }
        if (dead) return;
        pages.current = loaded;
        el.replaceChildren(frag);
        el.scrollTop = keep * el.scrollHeight;
        setState('ready');
      } catch { if (!dead) setState('error'); }
    })();
    return () => { dead = true; };
  }, [url, zoom, width]);

  const click = async (e: React.MouseEvent<HTMLDivElement>) => {
    const canvas = (e.target as HTMLElement).closest('canvas');
    if (!onLocate || !canvas) return;
    const index = Array.from(box.current!.children).indexOf(canvas);
    const info = pages.current[index];
    if (!info) return;
    const r = canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * info.bw, py = info.bh - ((e.clientY - r.top) / r.height) * info.bh;
    const content = await info.page.getTextContent();
    const items = content.items.filter((it): it is import('pdfjs-dist/types/src/display/api').TextItem => 'str' in it && it.str.trim().length > 0);
    let best: (typeof items)[number] | null = null, bestD = Infinity;
    for (const it of items) {
      const x0 = it.transform[4], y0 = it.transform[5], x1 = x0 + it.width, y1 = y0 + (it.height || 10);
      const dx = Math.max(x0 - px, 0, px - x1), dy = Math.max(y0 - py, 0, py - y1), d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = it; }
    }
    if (!best || bestD > 40) return;
    const y = best.transform[5], tol = (best.height || 10) * 0.6;
    const line = items.filter(it => Math.abs(it.transform[5] - y) < tol).sort((a, b) => a.transform[4] - b.transform[4]).map(it => it.str).join(' ');
    onLocate({ line, word: best.str, page: index + 1, pages: pages.current.length, relY: 1 - py / info.bh });
  };

  return <div ref={box} className={`pdf-canvas ${onLocate ? 'locatable' : ''}`} data-state={state} onClick={onLocate ? e => void click(e) : undefined} title={onLocate ? 'Click to jump to the LaTeX source' : undefined}>{state === 'error' && <p className="pdf-error">The PDF could not be displayed.</p>}</div>;
}
