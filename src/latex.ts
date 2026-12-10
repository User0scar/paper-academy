export const DEFAULT_VISUAL_HTML = '<h1>Untitled document</h1><p>Start writing your document here. Select text to format it, or add headings and lists from the toolbar.</p>';

function escapeTex(value: string) {
  return value
    .replace(/([#$%&_{}])/g, '\\$1')
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}');
}

function inlineNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeTex(node.textContent || '');
  if (!(node instanceof HTMLElement)) return '';
  const inner = Array.from(node.childNodes).map(inlineNode).join('');
  switch (node.tagName.toLowerCase()) {
    case 'strong': case 'b': return `\\textbf{${inner}}`;
    case 'em': case 'i': return `\\textit{${inner}}`;
    case 'u': return `\\underline{${inner}}`;
    case 'code': return `\\texttt{${inner}}`;
    case 'br': return '\\\\';
    case 'span':
      if (node.dataset.math) return `$${node.dataset.math}$`;
      return inner;
    default: return inner;
  }
}

export function sanitizeVisualHtml(raw: string) {
  const parsed = new DOMParser().parseFromString(raw, 'text/html');
  const allowed = new Set(['H1', 'H2', 'H3', 'P', 'DIV', 'STRONG', 'B', 'EM', 'I', 'U', 'CODE', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'BR', 'SPAN', 'HR']);
  function clean(parent: ParentNode) {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const element = child as HTMLElement;
        if (!allowed.has(element.tagName)) {
          const text = parsed.createTextNode(element.textContent || '');
          element.replaceWith(text);
          continue;
        }
        for (const attr of Array.from(element.attributes)) {
          if (!(element.tagName === 'SPAN' && attr.name === 'data-math')) element.removeAttribute(attr.name);
        }
        clean(element);
      } else if (child.nodeType !== Node.TEXT_NODE) child.remove();
    }
  }
  clean(parsed.body);
  return parsed.body.innerHTML || '<p></p>';
}

export function visualHtmlToLatex(raw: string) {
  const parsed = new DOMParser().parseFromString(sanitizeVisualHtml(raw), 'text/html');
  const lines: string[] = [];
  function renderBlock(element: HTMLElement): string {
    const tag = element.tagName.toLowerCase();
    const children = Array.from(element.childNodes).map(inlineNode).join('').trim();
    if (tag === 'h1') return `\\section{${children}}`;
    if (tag === 'h2') return `\\subsection{${children}}`;
    if (tag === 'h3') return `\\subsubsection{${children}}`;
    if (tag === 'blockquote') return `\\begin{quote}\n${children}\n\\end{quote}`;
    if (tag === 'hr') return '';
    if (tag === 'ul' || tag === 'ol') {
      const env = tag === 'ul' ? 'itemize' : 'enumerate';
      const items = Array.from(element.children).filter(el => el.tagName === 'LI').map(el => `\\item ${Array.from(el.childNodes).map(inlineNode).join('').trim()}`);
      return `\\begin{${env}}\n${items.join('\n')}\n\\end{${env}}`;
    }
    if (tag === 'div') return Array.from(element.children).map(child => renderBlock(child as HTMLElement)).join('\n\n');
    return children ? `${children}\n` : '';
  }
  for (const child of Array.from(parsed.body.children)) lines.push(renderBlock(child as HTMLElement));
  const body = lines.filter(Boolean).join('\n\n');
  return `% Scripta visual document
% Standard article setup; edit the content between the document markers.

\\documentclass[11pt, a4paper]{article}

% Page layout and typography
\\usepackage[margin=25mm]{geometry}
\\usepackage[T1]{fontenc}
\\usepackage[utf8]{inputenc}
\\usepackage{lmodern}
\\usepackage{microtype}

% Mathematics, lists and links
\\usepackage{amsmath, amssymb}
\\usepackage{enumitem}
\\usepackage{hyperref}

% Paragraph spacing
\\setlength{\\parskip}{0.55em}
\\setlength{\\parindent}{0pt}

\\begin{document}

${body}

\\end{document}
`;
}

export function canUseVisualEditor(source: string) {
  const bodyMatch = source.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  if (!bodyMatch) return false;
  const body = bodyMatch[1];
  // Preserve source comments by using a separate visual draft rather than dropping them.
  if (/%/.test(body)) return false;
  const checkedBody = body.replace(/\$[^$]*\$/g, '').replace(/\\\([\s\S]*?\\\)/g, '');
  if (/\\begin\{(?!document\}|itemize\}|enumerate\}|quote\})/.test(checkedBody)) return false;
  if (/\\(includegraphics|input|include|bibliography|addbibresource|cite|ref|label|newcommand|renewcommand|def|newenvironment|tableofcontents|maketitle|title|author|footnote|href|url)\b/.test(checkedBody)) return false;
  if (/\\[a-zA-Z]+/.test(checkedBody.replace(/\\(section|subsection|subsubsection|textbf|textit|underline|texttt|item|begin|end)\b/g, ''))) return false;
  return true;
}

export function latexToVisualHtml(source: string) {
  if (!canUseVisualEditor(source)) return DEFAULT_VISUAL_HTML;
  const body = source.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/)?.[1] || '';
  const rawBlocks = body
    .replace(/%[^\n]*/g, '')
    .replace(/\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g, (_m, items) => `<ul>${items.split(/\\item\s+/).filter(Boolean).map((item: string) => `<li>${item.trim()}</li>`).join('')}</ul>`)
    .replace(/\\begin\{enumerate\}([\s\S]*?)\\end\{enumerate\}/g, (_m, items) => `<ol>${items.split(/\\item\s+/).filter(Boolean).map((item: string) => `<li>${item.trim()}</li>`).join('')}</ol>`)
    .replace(/\\section\*?\{([^{}]*)\}/g, '<h1>$1</h1>')
    .replace(/\\subsection\*?\{([^{}]*)\}/g, '<h2>$1</h2>')
    .replace(/\\subsubsection\*?\{([^{}]*)\}/g, '<h3>$1</h3>')
    .replace(/\\textbf\{([^{}]*)\}/g, '<strong>$1</strong>')
    .replace(/\\textit\{([^{}]*)\}/g, '<em>$1</em>')
    .replace(/\\underline\{([^{}]*)\}/g, '<u>$1</u>')
    .replace(/\\texttt\{([^{}]*)\}/g, '<code>$1</code>')
    .replace(/\\\\/g, '<br>')
    .trim();
  return sanitizeVisualHtml(rawBlocks.split(/\n\s*\n/).map(block => {
    const trimmed = block.trim();
    if (!trimmed) return '';
    if (/^<(h[1-3]|ul|ol)>/.test(trimmed)) return trimmed;
    return `<p>${trimmed.replace(/\n/g, ' ')}</p>`;
  }).join(''));
}

/** Build a separate, deliberately lossy visual draft from a complex source.
 * The original .tex file is never rewritten by this conversion. Unsupported
 * commands are omitted from the draft rather than round-tripped destructively.
 */
export function latexToVisualDraftHtml(source: string, title = 'Visual draft') {
  const body = source.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/)?.[1] || source;
  const markers: string[] = [];
  const mark = (html: string) => { const token = `@@SCRIPTA_BLOCK_${markers.length}@@`; markers.push(html); return `\n\n${token}\n\n`; };
  let text = body
    .replace(/%[^\n]*/g, '')
    .replace(/\\(?:section|subsection|subsubsection)\*?\{([^{}]*)\}/g, (_m, heading: string) => mark(`<h2>${escapeHtml(heading.trim())}</h2>`))
    .replace(/\\textbf\{([^{}]*)\}/g, (_m, value: string) => ` ${value} `)
    .replace(/\\textit\{([^{}]*)\}/g, (_m, value: string) => ` ${value} `)
    .replace(/\\(?:begin|end)\{[^{}]*\}/g, '\n')
    .replace(/\\\\/g, '\n')
    .replace(/\\item(?:\[[^\]]*\])?/g, '\n• ')
    .replace(/\\(?:label|ref|eqref|cite|parencite|textcite)\{[^{}]*\}/g, '')
    .replace(/\\(?:includegraphics|input|include|bibliography|addbibresource)\*?(?:\[[^\]]*\])?\{[^{}]*\}/g, '')
    .replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, '')
    .replace(/\\([#$%&_{}])/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const blocks = text.split(/\n\s*\n/).filter(Boolean).map(block => {
    const marker = block.match(/^@@SCRIPTA_BLOCK_(\d+)@@$/);
    if (marker) return markers[Number(marker[1])];
    const restored = block.replace(/@@SCRIPTA_BLOCK_(\d+)@@/g, (_m, index: string) => markers[Number(index)]);
    const escaped = escapeHtml(restored).replace(/\n/g, '<br>');
    if (/^•\s/.test(restored)) {
      const items = restored.split(/\n/).map(line => line.replace(/^•\s*/, '').trim()).filter(Boolean);
      return `<ul>${items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
    }
    return `<p>${escaped}</p>`;
  });
  return sanitizeVisualHtml(`<h1>${escapeHtml(title)}</h1>${blocks.join('')}<blockquote>This is a separate visual draft. Advanced LaTeX from the original source remains preserved in its original file.</blockquote>`);
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&#39;');
}

export function insertAtCursor(text: string) {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  range.deleteContents();
  range.insertNode(document.createTextNode(text));
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}


/** Replace only the document body, retaining the user's original preamble and wrapper. */
export function replaceLatexDocumentBody(original: string, generated: string) {
  const originalStart = original.match(/\\begin\{document\}/);
  const originalEnd = original.lastIndexOf('\\end{document}');
  const generatedStart = generated.match(/\\begin\{document\}/);
  const generatedEnd = generated.lastIndexOf('\\end{document}');
  if (!originalStart || originalEnd < 0 || !generatedStart || generatedEnd < 0) return original;
  const start = originalStart.index! + originalStart[0].length;
  const generatedBodyStart = generatedStart.index! + generatedStart[0].length;
  return `${original.slice(0, start)}\n${generated.slice(generatedBodyStart, generatedEnd).trim()}\n${original.slice(originalEnd)}`;
}
