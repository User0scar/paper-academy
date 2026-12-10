import { useEffect, useRef } from 'react';
import { Bold, Italic, Underline, List, ListOrdered, Heading1, Heading2, Quote, Minus, Sigma } from 'lucide-react';
import { sanitizeVisualHtml } from './latex';

type Props = { html: string; onChange: (html: string) => void; disabled?: boolean };

export function VisualEditor({ html, onChange, disabled = false }: Props) {
  const canvas = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (canvas.current && canvas.current.innerHTML !== html) canvas.current.innerHTML = html;
  }, [html]);

  function run(command: string, value?: string) {
    if (disabled || !canvas.current) return;
    canvas.current.focus();
    document.execCommand(command, false, value);
    onChange(sanitizeVisualHtml(canvas.current.innerHTML));
  }

  function insertMath() {
    if (!canvas.current || disabled) return;
    const formula = window.prompt('Enter a LaTeX expression (without $ signs):', 'E = mc^2');
    if (!formula) return;
    canvas.current.focus();
    const span = document.createElement('span');
    span.dataset.math = formula;
    span.textContent = ` ${formula} `;
    const selection = window.getSelection();
    if (selection?.rangeCount) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      range.insertNode(span);
      range.setStartAfter(span);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    } else canvas.current.append(span);
    onChange(sanitizeVisualHtml(canvas.current.innerHTML));
  }

  const controls = [
    { icon: Heading1, label: 'Heading 1', action: () => run('formatBlock', 'h1') },
    { icon: Heading2, label: 'Heading 2', action: () => run('formatBlock', 'h2') },
    { icon: Bold, label: 'Bold', action: () => run('bold') },
    { icon: Italic, label: 'Italic', action: () => run('italic') },
    { icon: Underline, label: 'Underline', action: () => run('underline') },
    { icon: List, label: 'Bulleted list', action: () => run('insertUnorderedList') },
    { icon: ListOrdered, label: 'Numbered list', action: () => run('insertOrderedList') },
    { icon: Quote, label: 'Quote', action: () => run('formatBlock', 'blockquote') },
    { icon: Sigma, label: 'Insert equation', action: insertMath },
    { icon: Minus, label: 'Divider', action: () => run('insertHorizontalRule') },
  ];

  return <div className="visual-editor-shell">
    <div className="visual-toolbar" role="toolbar" aria-label="Document formatting">
      {controls.map(({ icon: Icon, label, action }) => <button key={label} type="button" title={label} aria-label={label} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={action}><Icon size={16} /></button>)}
      <span className="toolbar-spacer" />
      <span className="visual-mode-label">Visual writing</span>
    </div>
    <div className="visual-paper-wrap">
      <div ref={canvas} className={`visual-paper ${disabled ? 'is-disabled' : ''}`} contentEditable={!disabled} suppressContentEditableWarning spellCheck onInput={() => canvas.current && onChange(sanitizeVisualHtml(canvas.current.innerHTML))} onBlur={() => canvas.current && onChange(sanitizeVisualHtml(canvas.current.innerHTML))} />
    </div>
  </div>;
}
