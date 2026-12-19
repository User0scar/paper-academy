import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Folder, FolderOpen, MoreHorizontal, type LucideIcon } from 'lucide-react';

type Entry = { path: string };
type Dir = { name: string; path: string; dirs: Dir[]; files: Entry[] };

function build(files: Entry[]): Dir {
  const root: Dir = { name: '', path: '', dirs: [], files: [] };
  for (const file of files) {
    const parts = file.path.split('/');
    let dir = root;
    parts.slice(0, -1).forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      let next = dir.dirs.find(d => d.path === path);
      if (!next) { next = { name: part, path, dirs: [], files: [] }; dir.dirs.push(next); }
      dir = next;
    });
    dir.files.push(file);
  }
  const sort = (d: Dir) => { d.dirs.sort((a, b) => a.name.localeCompare(b.name)); d.files.sort((a, b) => a.path.localeCompare(b.path)); d.dirs.forEach(sort); };
  sort(root);
  return root;
}

export function FileTree({ files, activePath, mainFile, iconFor, onOpen, onMenu }: {
  files: Entry[]; activePath: string; mainFile: string;
  iconFor: (path: string) => LucideIcon;
  onOpen: (path: string) => void;
  onMenu: (path: string, rect: DOMRect) => void;
}) {
  const tree = useMemo(() => build(files), [files]);
  // Compiled output starts tucked away; everything else starts open.
  const [collapsed, setCollapsed] = useState<string[]>(['output']);

  // Opening a file always reveals the folders that contain it.
  useEffect(() => {
    const parts = activePath.split('/').slice(0, -1);
    const ancestors = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    setCollapsed(current => current.some(p => ancestors.includes(p)) ? current.filter(p => !ancestors.includes(p)) : current);
  }, [activePath]);

  const toggle = (path: string) => setCollapsed(current => current.includes(path) ? current.filter(p => p !== path) : [...current, path]);

  const renderDir = (dir: Dir, depth: number): React.ReactNode => <>
    {dir.dirs.map(child => {
      const open = !collapsed.includes(child.path);
      return <div key={child.path} role="group">
        <button className={`folder-row ${child.path === 'output' ? 'is-output' : ''}`} style={{ paddingLeft: 8 + depth * 14 }} aria-expanded={open} onClick={() => toggle(child.path)}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{open ? <FolderOpen size={15} /> : <Folder size={15} />}<span>{child.name}</span>
        </button>
        {open && renderDir(child, depth + 1)}
      </div>;
    })}
    {dir.files.map(file => {
      const Icon = iconFor(file.path);
      const name = file.path.split('/').pop() || file.path;
      return <div className={`file-row ${activePath === file.path ? 'active' : ''}`} key={file.path}>
        <button style={{ paddingLeft: 8 + depth * 14 + 17 }} onClick={() => onOpen(file.path)} title={file.path}>
          <Icon size={15} /><span>{name}</span>{file.path === mainFile && <em className="main-tag">main</em>}
        </button>
        <button className="file-more" title="File actions" aria-label={`Actions for ${file.path}`} aria-haspopup="menu" onClick={e => onMenu(file.path, e.currentTarget.getBoundingClientRect())}><MoreHorizontal size={15} /></button>
      </div>;
    })}
  </>;

  return <div className="file-tree" role="tree" aria-label="Project files">{renderDir(tree, 0)}</div>;
}
