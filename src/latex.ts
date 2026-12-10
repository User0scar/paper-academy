// Visual mode: a lossless block model. Anything we cannot edit visually is kept as a
// "raw" chip/block and written back verbatim; the preamble is never touched.
const COMMON = String.raw`\usepackage[T1]{fontenc}
\usepackage[utf8]{inputenc}
\usepackage{lmodern}
\usepackage{amsmath,amssymb}
\usepackage{enumitem}
\usepackage{microtype}
\usepackage{xcolor}
\usepackage{fancyhdr}
\usepackage{titlesec}
\usepackage{pifont}`;
const HYPER = (c: string) => String.raw`\usepackage[colorlinks=true,allcolors=${c}]{hyperref}`;

export const STYLES = [
  { id: 'essay', name: 'Essay', desc: 'Classic and readable. 12pt, generous spacing, plain headings.', color: '#334155',
    pre: String.raw`\documentclass[12pt,a4paper]{article}
${COMMON}
\usepackage[a4paper,margin=25mm]{geometry}
${HYPER('blue')}
\linespread{1.15}\setlength{\parskip}{0.6em}\setlength{\parindent}{0pt}
\pagestyle{plain}` },
  { id: 'philosophy', name: 'Philosophy paper', desc: 'Ornamented title, green headings, small-caps running header.', color: '#0c5a2e',
    pre: String.raw`\documentclass[11pt,a4paper]{article}
${COMMON}
\usepackage[a4paper,top=26mm,bottom=26mm,left=30mm,right=30mm,headheight=14pt]{geometry}
\definecolor{accent}{HTML}{0C5A2E}\definecolor{muted}{HTML}{5C6670}
${HYPER('accent')}
\setlength{\parindent}{0pt}\setlength{\parskip}{0.65em}
\titleformat{\section}{\Large\bfseries\color{accent}}{\thesection.}{0.6em}{}
\titleformat{\subsection}{\large\bfseries}{\thesubsection}{0.6em}{}
\makeatletter
\renewcommand{\maketitle}{\begin{center}\vspace*{4mm}{\color{accent}\Large\ding{167}}\par\vspace{4mm}{\huge\bfseries\color{accent}\@title}\par\vspace{4mm}{\large\@author}\par\vspace{1mm}{\color{muted}\@date}\par\vspace{3mm}{\color{accent}\rule{0.35\linewidth}{0.8pt}}\end{center}\vspace{4mm}}
\pagestyle{fancy}\fancyhf{}\fancyhead[L]{\small\scshape\color{muted}\@title}\fancyhead[R]{\small\color{muted}\thepage}
\makeatother
\renewcommand{\headrulewidth}{0.4pt}` },
  { id: 'report', name: 'Report', desc: 'Modern and tidy. Sans-serif headings in navy, page numbers in the footer.', color: '#1f3a5f',
    pre: String.raw`\documentclass[11pt,a4paper]{article}
${COMMON}
\usepackage[a4paper,margin=24mm]{geometry}
\definecolor{accent}{HTML}{1F3A5F}\definecolor{muted}{HTML}{5C6670}
${HYPER('accent')}
\setlength{\parindent}{0pt}\setlength{\parskip}{0.6em}
\titleformat{\section}{\sffamily\Large\bfseries\color{accent}}{\thesection}{0.7em}{}
\titleformat{\subsection}{\sffamily\large\bfseries\color{accent}}{\thesubsection}{0.7em}{}
\makeatletter
\renewcommand{\maketitle}{{\sffamily\raggedright{\Huge\bfseries\color{accent}\@title}\par\vspace{2mm}{\large\color{muted}\@author\quad\@date}\par\vspace{2mm}\noindent{\color{accent}\rule{\linewidth}{1.2pt}}}\vspace{6mm}}
\makeatother
\pagestyle{fancy}\fancyhf{}\fancyfoot[C]{\small\color{muted}\thepage}\renewcommand{\headrulewidth}{0pt}` },
];

const MK1 = '% >>> scripta-style', MK2 = '% <<< scripta-style';
const styleBlock = (id: string) => `${MK1}:${id}\n${(STYLES.find(x => x.id === id) || STYLES[0]).pre}\n${MK2}`;
export const currentStyle = (src: string) => src.match(/% >>> scripta-style:(\w+)/)?.[1] || '';

export function getMeta(src: string, key: 'title' | 'author') {
  return src.match(new RegExp(`^\\\\${key}\\{(.*)\\}[ \\t]*$`, 'm'))?.[1] ?? '';
}
export function setMeta(src: string, key: 'title' | 'author', value: string) {
  const re = new RegExp(`^\\\\${key}\\{.*\\}[ \\t]*$`, 'm');
  if (re.test(src)) return src.replace(re, () => `\\${key}{${value}}`);
  return src.replace('\\begin{document}', () => `\\${key}{${value}}\n\\begin{document}`);
}

export function applyStyle(src: string, id: string) {
  const parts = splitDoc(src);
  if (!parts) return src;
  const re = /% >>> scripta-style[\s\S]*?% <<< scripta-style/;
  let pre = parts.pre;
  if (re.test(pre)) pre = pre.replace(re, () => styleBlock(id));
  else {
    const keep = ['title', 'author', 'date'].map(k => pre.match(new RegExp(`^\\\\${k}\\{.*\\}[ \\t]*$`, 'm'))?.[0]).filter(Boolean);
    pre = `${styleBlock(id)}\n${keep.join('\n')}\n\\begin{document}`;
  }
  return pre + parts.body + parts.post;
}

export const BLANK_TEX = `${styleBlock('essay')}
\\title{Untitled document}
\\author{Your name}
\\date{\\today}
\\begin{document}
\\maketitle

\\section{Introduction}
Start writing here. Select text to format it, or use the toolbar to add headings, lists and equations such as $E = mc^2$.
\\end{document}
`;

const ESC: Record<string, string> = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '%': '\\%', _: '\\_', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
const esc = (s: string) => s.replace(/[\\{}$&#%_~^]/g, c => ESC[c]);
const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const enc = encodeURIComponent;
const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
export function hash(s: string) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

export function splitDoc(src: string) {
  const open = '\\begin{document}';
  const a = src.indexOf(open), b = src.lastIndexOf('\\end{document}');
  if (a < 0 || b < a) return null;
  return { pre: src.slice(0, a + open.length), body: src.slice(a + open.length, b), post: src.slice(b) };
}
export const canUseVisualEditor = (src: string) => !!splitDoc(src);

function group(s: string, i: number): number {
  let d = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === '\\') { k++; continue; }
    if (c === '{') d++;
    else if (c === '}' && --d === 0) return k;
  }
  return -1;
}

export const chip = (raw: string, label = raw, math = false) =>
  `<span class="raw-inline${math ? ' math' : ''}" contenteditable="false" data-raw="${enc(raw)}">${escHtml(label.length > 34 ? `${label.slice(0, 33)}…` : label)}</span>`;

const FMT: Record<string, string> = { textbf: 'strong', textit: 'em', emph: 'em', underline: 'u', texttt: 'code' };

function inline(s: string): string {
  let out = '', buf = '', i = 0;
  const flush = () => { if (buf) { out += escHtml(buf); buf = ''; } };
  const raw = (end: number, label?: string, math = false) => { flush(); out += chip(s.slice(i, end), label, math); i = end; };
  while (i < s.length) {
    const c = s[i];
    if (c === '\n' || c === '\t') { buf += ' '; i++; }
    else if (c === '~') raw(i + 1);
    else if (c === '$') {
      const dbl = s[i + 1] === '$';
      const close = s.indexOf(dbl ? '$$' : '$', i + (dbl ? 2 : 1));
      if (close < 0) { buf += c; i++; } else raw(close + (dbl ? 2 : 1), undefined, true);
    } else if (c === '{') {
      const e = group(s, i);
      if (e < 0) { buf += c; i++; } else raw(e + 1);
    } else if (c === '\\') {
      const n = s[i + 1] || '';
      if (n === '\\') { flush(); out += '<br>'; i += 2; while (s[i] === ' ') i++; }
      else if ('%&$#_{}'.includes(n) && n) { buf += n; i += 2; }
      else if (n === '(' || n === '[') { const close = s.indexOf(n === '(' ? '\\)' : '\\]', i + 2); raw(close < 0 ? i + 2 : close + 2, undefined, true); }
      else if (/[a-zA-Z]/.test(n)) {
        let j = i + 1; while (/[a-zA-Z@]/.test(s[j] || '')) j++;
        const name = s.slice(i + 1, j);
        if (FMT[name] && s[j] === '{') {
          const e = group(s, j);
          if (e > 0) { flush(); out += `<${FMT[name]}>${inline(s.slice(j + 1, e))}</${FMT[name]}>`; i = e + 1; continue; }
        }
        if (s[j] === '*') j++;
        for (;;) {
          const m = s.slice(j).match(/^\s*\[[^\]]*\]/);
          if (m) { j += m[0].length; continue; }
          if (s[j] === '{') { const e = group(s, j); if (e > 0) { j = e + 1; continue; } }
          break;
        }
        raw(j);
      } else raw(i + 2);
    } else { buf += c; i++; }
  }
  flush();
  return out;
}

const INLINE_START = /^\\(textbf|textit|emph|underline|texttt)\b|^\\[(\[]/;
function chunks(body: string) {
  const out: string[] = []; let cur: string[] = [], depth = 0;
  const flush = () => { if (cur.length) out.push(cur.join('\n')); cur = []; };
  for (const line of body.replace(/\r/g, '').split('\n')) {
    const t = line.trim(), code = t.replace(/(^|[^\\])%.*$/, '$1');
    if (depth === 0) {
      if (!t) { flush(); continue; }
      if (t.startsWith('\\') && !INLINE_START.test(t) && !(cur.length && /^\\(item|\\)/.test(t))) flush();
      else if (!t.startsWith('\\') && cur.length && /^\\/.test(cur[cur.length - 1].trim()) && !INLINE_START.test(cur[cur.length - 1].trim())) flush();
    }
    cur.push(line);
    depth = Math.max(0, depth + (code.match(/\\begin\{/g) || []).length - (code.match(/\\end\{/g) || []).length);
    if (depth === 0 && /^\\(begin|section|subsection|subsubsection)\b/.test(cur[0].trim()) && t.startsWith('\\end{')) flush();
  }
  flush();
  return out;
}

const wrap = (tag: string, inner: string, src: string, extra = '') => `<${tag} data-s="${enc(src)}"${extra}>${inner}</${tag}>`;
function rawBlock(src: string) {
  const first = src.trim().split('\n')[0];
  const label = first.length > 70 ? `${first.slice(0, 69)}…` : first;
  return `<div class="raw-block" contenteditable="false" data-s="${enc(src)}" data-raw="${enc(src)}"><span class="raw-tag">LaTeX</span><code>${escHtml(label)}</code>${src.trim().includes('\n') ? '<small>+ more lines · edit in LaTeX mode</small>' : ''}</div>`;
}

function block(src: string): string {
  const text = src.trim();
  if (!text) return '';
  if (/(^|[^\\])%/.test(text)) return rawBlock(src);
  const h = text.match(/^\\(sub){0,2}section(\*?)\{/);
  if (h) {
    const open = text.indexOf('{'), end = group(text, open);
    const level = ((h[1] ? 1 : 0) + (text.startsWith('\\subsubsection') ? 1 : 0)) + 1;
    const lines = text.split('\n'), firstLine = lines[0];
    if (end > 0 && end >= firstLine.length - 1 && text.slice(end + 1, firstLine.length).trim() === '') {
      const head = wrap(`h${level}`, inline(text.slice(open + 1, end)), firstLine, h[2] ? ' data-star="1"' : '');
      return head + block(lines.slice(1).join('\n'));
    }
    return rawBlock(src);
  }
  const list = text.match(/^\\begin\{(itemize|enumerate)\}\s*([\s\S]*?)\s*\\end\{\1\}$/);
  if (list && !/\\begin\{|\\item\s*\[/.test(list[2])) {
    const items = list[2].split(/\\item(?![a-zA-Z])/).slice(1).map(x => `<li>${inline(x.trim())}</li>`).join('');
    if (items) return wrap(list[1] === 'itemize' ? 'ul' : 'ol', items, src);
  }
  const quote = text.match(/^\\begin\{quote\}\s*([\s\S]*?)\s*\\end\{quote\}$/);
  if (quote && !/\\begin\{/.test(quote[1])) return wrap('blockquote', inline(quote[1]), src);
  if (/^\\(?!textbf\b|textit\b|emph\b|underline\b|texttt\b|\(|\[)[a-zA-Z@]*/.test(text) && text.startsWith('\\')) return rawBlock(src);
  if (/\\begin\{|\\end\{/.test(text)) return rawBlock(src);
  return wrap('p', inline(text), src);
}

export function texToVisual(source: string) {
  const parts = splitDoc(source);
  if (!parts) return '';
  const merged: string[] = [];
  let prevRaw = false;
  for (const c of chunks(parts.body)) {
    const raw = block(c).startsWith('<div class="raw-block"');
    if (raw && prevRaw) merged[merged.length - 1] += `\n${c}`; else merged.push(c);
    prevRaw = raw;
  }
  return merged.map(block).join('');
}

export function stampHashes(root: HTMLElement) {
  for (const child of Array.from(root.children)) (child as HTMLElement).dataset.h = hash(child.innerHTML);
}

function toTex(n: Node): string {
  if (n.nodeType === 3) return esc((n.textContent || '').replace(/[\u00a0\u200b]/g, ' '));
  if (!(n instanceof HTMLElement)) return '';
  if (n.dataset.raw !== undefined && n.classList.contains('raw-inline')) return dec(n.dataset.raw);
  const inner = Array.from(n.childNodes).map(toTex).join('');
  switch (n.tagName) {
    case 'STRONG': case 'B': return inner.trim() ? `\\textbf{${inner}}` : inner;
    case 'EM': case 'I': return inner.trim() ? `\\textit{${inner}}` : inner;
    case 'U': return inner.trim() ? `\\underline{${inner}}` : inner;
    case 'CODE': return inner.trim() ? `\\texttt{${inner}}` : inner;
    case 'BR': return '\\\\\n';
    default: return inner;
  }
}

const inl = (el: HTMLElement) => Array.from(el.childNodes).map(toTex).join('').replace(/[ \t]+\n/g, '\n').trim();

export function visualToTex(source: string, root: HTMLElement) {
  const parts = splitDoc(source);
  if (!parts) return source;
  const out: string[] = [];
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === 3) { const t = toTex(node).trim(); if (t) out.push(t); continue; }
    if (!(node instanceof HTMLElement)) continue;
    const orig = node.dataset.s !== undefined && node.dataset.h === hash(node.innerHTML) ? dec(node.dataset.s) : null;
    if (orig !== null) { out.push(orig.trim()); continue; }
    if (node.classList.contains('raw-block')) { out.push(dec(node.dataset.raw || '').trim()); continue; }
    const tag = node.tagName;
    const level = /^H[1-3]$/.test(tag) ? Number(tag[1]) : 0;
    if (level) { const t = inl(node); if (t) out.push(`\\${'sub'.repeat(level - 1)}section${node.dataset.star ? '*' : ''}{${t}}`); }
    else if (tag === 'UL' || tag === 'OL') {
      const env = tag === 'UL' ? 'itemize' : 'enumerate';
      const items = Array.from(node.children).filter(x => x.tagName === 'LI').map(x => `  \\item ${inl(x as HTMLElement)}`);
      if (items.length) out.push(`\\begin{${env}}\n${items.join('\n')}\n\\end{${env}}`);
    } else if (tag === 'BLOCKQUOTE') { const t = inl(node); if (t) out.push(`\\begin{quote}\n${t}\n\\end{quote}`); }
    else if (tag === 'HR') out.push('\\noindent\\rule{\\linewidth}{0.4pt}');
    else { const t = inl(node); if (t) out.push(t); }
  }
  return `${parts.pre}\n${out.join('\n\n')}\n${parts.post}`;
}
