import { useEffect, useRef, type ReactNode } from 'react';

export type MenuEntry = 'separator' | {
  label: string; icon?: ReactNode; trailing?: ReactNode; danger?: boolean; disabled?: boolean; onSelect: () => void;
};

// A small keyboard-accessible popup menu. `x`/`y` is the anchor point; with `right` the
// menu's right edge lines up with x (used for buttons at the right of the toolbar).
export function Menu({ x, y, right, label, items, onClose }: { x: number; y: number; right?: boolean; label: string; items: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const buttons = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    buttons()[0]?.focus();
    const away = (e: PointerEvent) => {
      const target = e.target as Element;
      // A press on a menu button is handled by that button's own click (toggle), so leave it alone.
      if (!ref.current?.contains(target) && !target.closest('[aria-haspopup="menu"]')) onClose();
    };
    const key = (e: KeyboardEvent) => {
      const list = buttons(); const i = list.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
      else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
      else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
      else if (e.key === 'Tab') onClose();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', key); window.removeEventListener('resize', onClose); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const top = Math.max(8, Math.min(y, window.innerHeight - 60));
  const style = right ? { top, right: Math.max(8, window.innerWidth - x) } : { top, left: Math.max(8, Math.min(x, window.innerWidth - 232)) };
  return <div className="file-menu" role="menu" aria-label={label} ref={ref} style={style}>
    {items.map((item, n) => item === 'separator'
      ? <div className="menu-sep" role="separator" key={n} />
      : <button key={n} role="menuitem" disabled={item.disabled} className={item.danger ? 'danger' : ''} onClick={() => { item.onSelect(); onClose(); }}>
        {item.icon}<span>{item.label}</span>{item.trailing && <span className="menu-trailing">{item.trailing}</span>}
      </button>)}
  </div>;
}
