import { useMemo, useState } from 'react';
import { BookOpen, Check, Clipboard, Search, X } from 'lucide-react';
import { DOC_CATEGORIES, DOCS, type DocEntry } from './docs';

type Props = { onInsert?: (code: string) => void; onClose?: () => void; onReplayTutorial?: () => void; embedded?: boolean };

export function Documentation({ onInsert, onClose, onReplayTutorial, embedded = false }: Props) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('LaTeX fundamentals');
  const [selectedId, setSelectedId] = useState('documentclass');
  const [copied, setCopied] = useState(false);
  const selected = DOCS.find(entry => entry.id === selectedId) || DOCS[0];
  const filtered = useMemo(() => DOCS.filter(entry => {
    const q = query.trim().toLowerCase();
    return (!q || [entry.title, entry.purpose, entry.syntax, entry.example, entry.category].join(' ').toLowerCase().includes(q))
      && (!category || entry.category === category);
  }), [query, category]);

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  }

  return <div className={`docs-view ${embedded ? 'docs-embedded' : ''}`}>
    <div className="docs-header">
      <div><div className="eyebrow">REFERENCE LIBRARY</div><h2>LaTeX reference</h2><p>Clear explanations, practical examples and snippets you can insert into your document.</p></div>
      <div className="docs-header-actions">{onReplayTutorial && <button className="secondary-button compact" onClick={onReplayTutorial}>Replay tutorial</button>}{onClose && <button className="icon-button" onClick={onClose} aria-label="Close documentation"><X size={18} /></button>}</div>
    </div>
    <div className="docs-layout">
      <aside className="docs-sidebar">
        <div className="search-box"><Search size={16} /><input placeholder="Search commands…" value={query} onChange={event => setQuery(event.target.value)} /></div>
        <div className="docs-category-label">CATEGORIES</div>
        {DOC_CATEGORIES.map(item => <button className={`docs-category ${category === item ? 'active' : ''}`} key={item} onClick={() => setCategory(item)}>{item}<span>{DOCS.filter(entry => entry.category === item).length}</span></button>)}
        <button className={`docs-category all-docs ${category === '' ? 'active' : ''}`} onClick={() => setCategory('')}>All topics</button>
      </aside>
      <div className="docs-results">
        {filtered.length ? filtered.map(entry => <button key={entry.id} className={`doc-result ${selected.id === entry.id ? 'active' : ''}`} onClick={() => setSelectedId(entry.id)}><span className="doc-result-title">{entry.title}</span><span>{entry.purpose}</span></button>) : <div className="empty-state small">No matching commands.</div>}
      </div>
      <article className="doc-article">
        {selected ? <>
          <div className="doc-breadcrumb"><BookOpen size={15} /> {selected.category}</div>
          <h3>{selected.title}</h3>
          <p className="doc-purpose">{selected.purpose}</p>
          <h4>Syntax</h4>
          <pre className="code-sample"><code>{selected.syntax}</code><button onClick={() => copy(selected.syntax)} aria-label="Copy syntax"><Clipboard size={15} /></button></pre>
          <h4>Example</h4>
          <pre className="code-sample"><code>{selected.example}</code><button onClick={() => copy(selected.example)} aria-label="Copy example">{copied ? <Check size={15} /> : <Clipboard size={15} />}</button></pre>
          <h4>How it works</h4>
          <p>{selected.explanation}</p>
          <div className="doc-actions">
            {onInsert && <button className="primary-button compact" onClick={() => onInsert(selected.example)}>Insert example <span>↗</span></button>}
            <button className="secondary-button compact" onClick={() => copy(selected.example)}>{copied ? 'Copied' : 'Copy example'}</button>
          </div>
          {selected.related.length > 0 && <div className="related-docs"><span>RELATED</span>{selected.related.map(id => {
            const related = DOCS.find(entry => entry.id === id);
            return related ? <button key={id} onClick={() => { setSelectedId(id); setCategory(related.category); }}>{related.title}</button> : null;
          })}</div>}
        </> : <div className="empty-state">Choose a topic to begin.</div>}
      </article>
    </div>
    <div className="docs-shortcuts"><b>Workspace shortcuts</b><div><span><kbd>Ctrl / ⌘ + Enter</kbd> Compile</span><span><kbd>Ctrl / ⌘ + F</kbd> Find</span><span><kbd>Ctrl / ⌘ + H</kbd> Find and replace</span><span><kbd>Ctrl / ⌘ + S</kbd> Save to folder</span><span><kbd>Ctrl / ⌘ + Shift + S</kbd> Export ZIP</span><span><kbd>Ctrl / ⌘ + Shift + E</kbd> Toggle files</span><span><kbd>Ctrl / ⌘ + Shift + P</kbd> Toggle preview</span><span><kbd>Ctrl / ⌘ + Shift + 0–3</kbd> Layout presets</span></div></div>
  </div>;
}
