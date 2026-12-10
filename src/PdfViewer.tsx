import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight, LoaderCircle, ZoomIn, ZoomOut } from 'lucide-react';
import './pdf-viewer.css';

GlobalWorkerOptions.workerSrc = workerUrl;

type Props = { url: string; sections?: string[] };

/** A small, theme-aware PDF.js page viewer. The current page is retained across URL updates. */
export function PdfViewer({ url, sections = [] }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const documentRef = useRef<PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [documentVersion, setDocumentVersion] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [navigationMessage, setNavigationMessage] = useState('');
  const scale = Math.max(50, Math.min(200, zoom)) / 100;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const task = getDocument(url);
    task.promise.then(async pdf => {
      if (cancelled) { await pdf.destroy(); return; }
      documentRef.current = pdf;
      setPageCount(pdf.numPages);
      setDocumentVersion(version => version + 1);
      setNavigationMessage('');
      setPage(current => Math.min(current, pdf.numPages) || 1);
    }).catch(reason => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : 'The PDF could not be opened.');
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; renderTaskRef.current?.cancel(); void task.destroy(); documentRef.current = null; };
  }, [url]);

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const pdf = documentRef.current;
      const canvas = canvasRef.current;
      if (!pdf || !canvas || !pageCount) return;
      renderTaskRef.current?.cancel();
      try {
        const pdfPage = await pdf.getPage(page);
        if (cancelled) return;
        const viewport = pdfPage.getViewport({ scale });
        const ratio = window.devicePixelRatio || 1;
        // Render off-screen first. The visible page stays intact until the new
        // page is complete, avoiding a white flash during recompiles and paging.
        const stagingCanvas = document.createElement('canvas');
        stagingCanvas.width = Math.floor(viewport.width * ratio);
        stagingCanvas.height = Math.floor(viewport.height * ratio);
        const stagingContext = stagingCanvas.getContext('2d');
        if (!stagingContext) throw new Error('Canvas rendering is unavailable.');
        const task = pdfPage.render({ canvasContext: stagingContext, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;
        canvas.width = stagingCanvas.width;
        canvas.height = stagingCanvas.height;
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const visibleContext = canvas.getContext('2d');
        if (!visibleContext) throw new Error('Canvas rendering is unavailable.');
        visibleContext.drawImage(stagingCanvas, 0, 0);
      } catch (reason) {
        if (!cancelled && !(reason instanceof Error && reason.name === 'RenderingCancelledException')) {
          setError(reason instanceof Error ? reason.message : 'This PDF page could not be rendered.');
        }
      }
    };
    void render();
    return () => { cancelled = true; renderTaskRef.current?.cancel(); };
  }, [page, pageCount, scale, documentVersion]);

  async function jumpToSection(title: string) {
    setNavigationMessage('Searching PDF…');
    const pdf = documentRef.current;
    if (!pdf) { setNavigationMessage('The PDF is still loading.'); return; }
    const normalize = (value: string) => value.toLocaleLowerCase().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').trim();
    const target = normalize(title);
    try {
      for (let index = 1; index <= pdf.numPages; index += 1) {
        const pageData = await pdf.getPage(index);
        const content = await pageData.getTextContent();
        const pageText = normalize(content.items.map(item => 'str' in item ? item.str : '').join(' '));
        if (pageText.includes(target)) { setPage(index); setNavigationMessage(`Page ${index}`); return; }
      }
      setNavigationMessage('Heading not found in this PDF.');
    } catch { setNavigationMessage('Could not search this PDF.'); }
  }

  return <div className="pdfjs-viewer">
    <div className="pdfjs-toolbar">
      <div className="pdfjs-page-controls">
        <button aria-label="Previous page" title="Previous page" disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}><ChevronLeft size={16} /></button>
        <input aria-label="PDF page number" type="number" min={1} max={pageCount || 1} value={page} onChange={event => setPage(Math.max(1, Math.min(pageCount || 1, Math.round(Number(event.target.value)) || 1)))} />
        <span>of {pageCount || '—'}</span>
        <button aria-label="Next page" title="Next page" disabled={!pageCount || page >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}><ChevronRight size={16} /></button>
      </div>
      {sections.length > 0 && <div className="pdfjs-section-controls"><select aria-label="Jump to source section" defaultValue="" onChange={event => { if (event.target.value) void jumpToSection(event.target.value); }}><option value="">Jump to section…</option>{sections.map((section, index) => <option key={`${section}-${index}`} value={section}>{section}</option>)}</select>{navigationMessage && <span>{navigationMessage}</span>}</div>}
      <div className="pdfjs-zoom-controls">
        <button aria-label="Zoom out" title="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(value => Math.max(50, value - 10))}><ZoomOut size={15} /></button>
        <span>{zoom}%</span>
        <button aria-label="Zoom in" title="Zoom in" disabled={zoom >= 200} onClick={() => setZoom(value => Math.min(200, value + 10))}><ZoomIn size={15} /></button>
      </div>
    </div>
    <div className="pdfjs-page-stage">
      {loading && <div className="pdfjs-message"><LoaderCircle className="spin" size={18} /> Loading PDF…</div>}
      {error && <div className="pdfjs-message pdfjs-error">{error}</div>}
      <canvas ref={canvasRef} aria-label={`PDF page ${page}`} />
    </div>
  </div>;
}
