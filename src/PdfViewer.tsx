import { useEffect, useRef, useState } from 'react';

type Props = { url: string; zoom: number };
let libPromise: Promise<typeof import('pdfjs-dist')> | undefined;
const loadLib = () => libPromise ??= (async () => {
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
})();

// Canvas PDF viewer: works on phones (where <iframe> PDFs often do not), keeps scroll between builds.
export function PdfViewer({ url, zoom }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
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
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n);
          if (dead) return;
          const base = page.getViewport({ scale: 1 });
          const scale = ((width - 24) * zoom / 100) / base.width;
          const vp = page.getViewport({ scale: scale * dpr });
          const c = document.createElement('canvas');
          c.width = vp.width; c.height = vp.height;
          c.style.width = `${vp.width / dpr}px`; c.style.height = `${vp.height / dpr}px`;
          await page.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise;
          frag.append(c);
        }
        if (dead) return;
        el.replaceChildren(frag);
        el.scrollTop = keep * el.scrollHeight;
        setState('ready');
      } catch { if (!dead) setState('error'); }
    })();
    return () => { dead = true; };
  }, [url, zoom, width]);

  return <div ref={box} className="pdf-canvas" data-state={state}>{state === 'error' && <p className="pdf-error">The PDF could not be displayed.</p>}</div>;
}
