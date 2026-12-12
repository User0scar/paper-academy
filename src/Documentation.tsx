import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, Copy, Search, X } from 'lucide-react';
import { DOC_CATEGORIES, DOCS } from './docs';

type Props = { onInsert?: (code: string) => void; onClose?: () => void; embedded?: boolean };

export function Documentation({ onInsert, onClose, embedded = false }: Props) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [selectedId, setSelectedId] = useState(DOCS[0].id);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState('');
  const article = useRef<HTMLElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DOCS.filter(e => (!q || [e.title, e.purpose, e.syntax, e.example, e.category].join(' ').toLowerCase().includes(q)) && (!category || e.category === category));
  }, [query, category]);

  useEffect(() => { if (filtered.length && !filtered.some(e => e.id === selectedId)) setSelectedId(filtered[0].id); }, [filtered, selectedId]);

  const selected = DOCS.find(e => e.id === selectedId) || DOCS[0];
  const groups = (category || query.trim() ? [['', filtered]] : DOC_CATEGORIES.map(c => [c, filtered.filter(e => e.category === c)])).filter(g => (g[1] as typeof DOCS).length) as Array<[string, typeof DOCS]>;

  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); window.setTimeout(() => setCopied(''), 1400); } catch { /* clipboard blocked */ }
  };
  const pick = (id: string) => { setSelectedId(id); setOpen(true); article.current?.scrollTo?.({ top: 0 }); window.scrollTo({ top: embedded ? window.scrollY : 0 }); };

  const code = (label: string, key: string, text: string) => <div className="dx-code">
    <div className="dx-code-bar"><span>{label}</span><button onClick={() => copy(key, text)} aria-label={`Copy ${label.toLowerCase()}`}>{copied === key ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</button></div>
    <pre><code>{text}</code></pre>
  </div>;

  return <div className={`dx ${embedded ? 'dx-embedded' : ''} ${open ? 'dx-open' : ''}`}>
    <header className="dx-hero">
      {onClose && (embedded
        ? <button className="icon-button dx-close" onClick={onClose} aria-label="Close documentation"><X size={18} /></button>
        : <button className="dx-back" onClick={onClose}><ArrowLeft size={15} /> Back</button>)}
      <div className="eyebrow">DOCUMENTATION</div>
      <h1>Learn LaTeX</h1>
      <p>Short explanations and examples for the commands you use most.</p>
      <label className="dx-search"><Search size={18} /><input placeholder="Search commands, for example section or table" value={query} onChange={e => setQuery(e.target.value)} />{query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={15} /></button>}</label>
      <div className="dx-chips" role="tablist">
        <button className={!category ? 'active' : ''} onClick={() => setCategory('')}>All</button>
        {DOC_CATEGORIES.map(c => <button key={c} className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>{c}</button>)}
      </div>
    </header>

    <div className="dx-body">
      <nav className="dx-list" aria-label="Topics">
        {groups.length ? groups.map(([label, list]) => <div key={label || 'results'} className="dx-group">
          {label && <div className="dx-group-label">{label}</div>}
          {list.map(e => <button key={e.id} className={`dx-item ${e.id === selected.id ? 'active' : ''}`} onClick={() => pick(e.id)}>
            <b className={e.title.startsWith('\\') ? 'mono' : ''}>{e.title}</b><span>{e.purpose}</span>
          </button>)}
        </div>) : <div className="dx-empty"><b>No topics found</b><span>Try a different word.</span><button className="secondary-button compact" onClick={() => { setQuery(''); setCategory(''); }}>Clear search</button></div>}
      </nav>

      <article className="dx-article" ref={article}>
        <button className="dx-mobile-back" onClick={() => setOpen(false)}><ArrowLeft size={15} /> All topics</button>
        <span className="dx-pill">{selected.category}</span>
        <h2 className={selected.title.startsWith('\\') ? 'mono' : ''}>{selected.title}</h2>
        <p className="dx-lead">{selected.purpose}</p>
        {code('Syntax', 'syntax', selected.syntax)}
        {code('Example', 'example', selected.example)}
        <h3>How it works</h3>
        <p>{selected.explanation}</p>
        <div className="dx-actions">
          {onInsert && <button className="primary-button" onClick={() => onInsert(selected.example)}>Insert into document <ArrowUpRight size={16} /></button>}
          <button className="secondary-button" onClick={() => copy('example', selected.example)}>{copied === 'example' ? 'Copied' : 'Copy example'}</button>
        </div>
        {selected.related.length > 0 && <div className="dx-related"><span>Related</span>{selected.related.map(id => {
          const r = DOCS.find(e => e.id === id);
          return r ? <button key={id} onClick={() => { setCategory(''); pick(id); }}>{r.title}</button> : null;
        })}</div>}
      </article>
    </div>
  </div>;
}
