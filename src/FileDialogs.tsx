import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, FileText, PencilLine, Star, Trash2, X } from 'lucide-react';
import { normalizeProjectPath } from './files';
import { Menu, type MenuEntry } from './Menu';

// Shared dialog behaviour: focus moves in, Tab stays inside, Escape closes, focus returns.
function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const box = ref.current;
    const focusable = () => Array.from(box?.querySelectorAll<HTMLElement>('input,button,select,textarea,[href],[tabindex]:not([tabindex="-1"])') ?? []).filter(el => !el.hasAttribute('disabled'));
    (box?.querySelector<HTMLElement>('[data-autofocus]') ?? focusable()[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); window.setTimeout(() => previous?.focus?.(), 0); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

type Common = { onClose: () => void };
type Existing = { existing: string[] };

function Shell({ title, eyebrow, onClose, children, dialogRef }: { title: string; eyebrow: string; onClose: () => void; children: ReactNode; dialogRef: React.RefObject<HTMLDivElement> }) {
  return <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="simple-modal name-modal" role="dialog" aria-modal="true" aria-label={title} ref={dialogRef}>
      <div className="modal-titlebar"><div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      {children}
    </div>
  </div>;
}

export function PathDialog({ kind, path = '', existing, onSubmit, onClose }: Common & Existing & { kind: 'new' | 'rename'; path?: string; onSubmit: (path: string) => void }) {
  const ref = useDialog(onClose);
  const [value, setValue] = useState(kind === 'new' ? 'chapters/notes.tex' : path);
  const [error, setError] = useState('');
  const submit = () => {
    const result = normalizeProjectPath(value);
    if (result.error) { setError(result.error); return; }
    if (result.path === path) { onClose(); return; }
    if (existing.some(p => p.toLowerCase() === result.path.toLowerCase() && p !== path)) { setError('A file with that name already exists.'); return; }
    onSubmit(result.path);
  };
  return <Shell dialogRef={ref} onClose={onClose} eyebrow={kind === 'new' ? 'NEW FILE' : 'RENAME FILE'} title={kind === 'new' ? 'Add a file' : 'Rename file'}>
    <label className="field-label">File path
      <input data-autofocus value={value} aria-invalid={Boolean(error)} aria-describedby="path-hint" spellCheck={false}
        onFocus={e => { const dot = e.target.value.lastIndexOf('.'); e.target.setSelectionRange(e.target.value.lastIndexOf('/') + 1, dot > 0 ? dot : e.target.value.length); }}
        onChange={e => { setValue(e.target.value); setError(''); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
    </label>
    <p id="path-hint" className="dialog-hint">{error ? <span className="dialog-error" role="alert">{error}</span> : kind === 'new' ? 'Folders are created automatically.' : 'References such as \\input{…} are not updated automatically.'}</p>
    <div className="modal-footer"><span /><div><button className="secondary-button compact" onClick={onClose}>Cancel</button><button className="primary-button compact" onClick={submit}>{kind === 'new' ? 'Add file' : 'Rename'}</button></div></div>
  </Shell>;
}

export function DeleteDialog({ path, blockedReason, onDelete, onClose }: Common & { path: string; blockedReason?: string; onDelete: () => void }) {
  const ref = useDialog(onClose);
  return <Shell dialogRef={ref} onClose={onClose} eyebrow="DELETE FILE" title="Delete this file?">
    <p className="dialog-hint"><AlertTriangle size={14} /> {blockedReason || <><b>{path}</b> will be removed from this project. This can’t be undone from inside Scripta (a folder you have saved to is not touched).</>}</p>
    <div className="modal-footer"><span /><div><button className="secondary-button compact" data-autofocus onClick={onClose}>Cancel</button>
      <button className="primary-button compact danger" disabled={Boolean(blockedReason)} onClick={onDelete}>Delete</button></div></div>
  </Shell>;
}

export function FileMenu({ x, y, path, isMain, canBeMain, onRename, onSetMain, onDelete, onClose }: {
  x: number; y: number; path: string; isMain: boolean; canBeMain: boolean;
  onRename: () => void; onSetMain: () => void; onDelete: () => void; onClose: () => void;
}) {
  const items: MenuEntry[] = [
    { label: 'Rename…', icon: <PencilLine size={15} />, onSelect: onRename },
    ...(canBeMain ? [isMain
      ? { label: 'This is the main document', icon: <FileText size={15} />, disabled: true, onSelect: () => undefined }
      : { label: 'Set as main document', icon: <Star size={15} />, onSelect: onSetMain }] : []),
    { label: 'Delete…', icon: <Trash2 size={15} />, danger: true, onSelect: onDelete },
  ];
  return <Menu x={x} y={y} label={`Actions for ${path}`} items={items} onClose={onClose} />;
}
