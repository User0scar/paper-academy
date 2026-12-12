import { useEffect, useRef, type CSSProperties } from 'react';
import { Bold, Code, Heading1, Heading2, Heading3, Italic, List, ListOrdered, Minus, Pilcrow, Quote, Redo2, Sigma, Underline, Undo2 } from 'lucide-react';
import { chip, getAccent, getMeta, setMeta, stampHashes, texToVisual, visualToTex } from './latex';

type Props = { source: string; onChange: (tex: string) => void };

export function VisualEditor({ source, onChange }: Props) {
  const canvas = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const pending = useRef(false);
  const latest = useRef({ source, onChange });
  latest.current = { source, onChange };

  const flush = () => {
    window.clearTimeout(timer.current);
    if (!pending.current || !canvas.current) return;
    pending.current = false;
    const tex = visualToTex(latest.current.source, canvas.current);
    if (tex !== latest.current.source) latest.current.onChange(tex);
  };
  const touch = () => { pending.current = true; window.clearTimeout(timer.current); timer.current = window.setTimeout(flush, 280); };

  useEffect(() => {
    const el = canvas.current!;
    el.innerHTML = texToVisual(latest.current.source);
    stampHashes(el);
    return () => flush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const meta = (key: 'title' | 'author', v: string) => { flush(); latest.current.onChange(setMeta(latest.current.source, key, v)); };
  const hasTitle = /^\\title\{/m.test(source);

  useEffect(() => {
    const f = () => flush();
    window.addEventListener('scripta-flush', f);
    return () => window.removeEventListener('scripta-flush', f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = (cmd: string, value?: string) => { canvas.current?.focus(); document.execCommand(cmd, false, value); touch(); };
  const insertMath = () => {
    const f = window.prompt('LaTeX formula (without $ signs):', 'E = mc^2');
    if (!f) return;
    canvas.current?.focus();
    document.execCommand('insertHTML', false, `${chip(`$${f}$`, f, true)}&#8203;`);
    touch();
  };
  const editChip = (target: HTMLElement) => {
    const el = target.closest('.raw-inline') as HTMLElement | null;
    if (!el) return;
    const current = decodeURIComponent(el.dataset.raw || '');
    const next = window.prompt('Edit LaTeX:', current);
    if (next === null || next === current) return;
    el.dataset.raw = encodeURIComponent(next);
    el.textContent = next.length > 34 ? `${next.slice(0, 33)}…` : next;
    touch();
  };

  const tools: Array<[typeof Bold, string, () => void] | null> = [
    [Undo2, 'Undo', () => run('undo')], [Redo2, 'Redo', () => run('redo')], null,
    [Heading1, 'Section', () => run('formatBlock', 'h1')], [Heading2, 'Subsection', () => run('formatBlock', 'h2')],
    [Heading3, 'Subsubsection', () => run('formatBlock', 'h3')], [Pilcrow, 'Paragraph', () => run('formatBlock', 'p')], null,
    [Bold, 'Bold', () => run('bold')], [Italic, 'Italic', () => run('italic')], [Underline, 'Underline', () => run('underline')],
    [Code, 'Monospace', () => { const s = window.getSelection()?.toString(); if (s) run('insertHTML', `<code>${s.replace(/</g, '&lt;')}</code>`); }], null,
    [List, 'Bulleted list', () => run('insertUnorderedList')], [ListOrdered, 'Numbered list', () => run('insertOrderedList')],
    [Quote, 'Quote', () => run('formatBlock', 'blockquote')], [Sigma, 'Equation', insertMath], [Minus, 'Divider', () => run('insertHorizontalRule')],
  ];

  return <div className="visual-editor-shell">
    <div className="visual-toolbar" role="toolbar" aria-label="Formatting">
      {tools.map((t, i) => t ? <button key={t[1]} type="button" title={t[1]} aria-label={t[1]} onMouseDown={e => e.preventDefault()} onClick={t[2]}>{(() => { const I = t[0]; return <I size={16} />; })()}</button> : <span key={i} className="toolbar-divider" />)}
      <span className="toolbar-spacer" /><span className="visual-mode-label">Visual · your preamble is preserved</span>
    </div>
    <div className="visual-paper-wrap">
      {hasTitle && <div className="doc-meta"><label>Title<input value={getMeta(source, 'title')} placeholder="Document title" onChange={e => meta('title', e.target.value)} /></label><label>Author<input value={getMeta(source, 'author')} placeholder="Your name" onChange={e => meta('author', e.target.value)} /></label></div>}
      <div ref={canvas} className="visual-paper" style={{ ...(getAccent(source) ? { '--doc-accent': `#${getAccent(source)}` } : {}) } as CSSProperties} contentEditable suppressContentEditableWarning spellCheck
        onInput={touch} onBlur={flush} onClick={e => editChip(e.target as HTMLElement)}
        onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }} />
    </div>
  </div>;
}
