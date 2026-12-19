// Turns a raw TeX log into a short list of clickable problems.
export type Issue = {
  severity: 'error' | 'warning';
  message: string;
  file?: string;   // project file the problem belongs to, when it can be determined
  line?: number;
  context?: string; // the source text TeX printed next to the error
};

const FILE_OPEN = /\(((?:\.\/)?[^\s()]*\.(?:tex|sty|cls|bib|def|cfg|clo|fd|ldf|aux|bbl))/g;
const normalise = (p: string) => p.replace(/^(\.\/)+/, '');

export function parseLog(log: string, knownFiles: string[], mainFile: string): Issue[] {
  const known = new Set(knownFiles);
  const lines = log.split(/\r?\n/);
  const stack: string[] = [];
  const issues: Issue[] = [];
  let current: Issue | null = null;
  let budget = 0;

  const fileNow = (): { file?: string; external: boolean } => {
    const top = stack[stack.length - 1];
    if (!top) return { file: mainFile, external: false };
    const n = normalise(top);
    if (known.has(n)) return { file: n, external: false };
    return { file: undefined, external: true };
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('!')) {
      const where = fileNow();
      current = { severity: 'error', message: line.slice(1).trim().replace(/\.$/, ''), file: where.file };
      if (where.external) current.message += ' (inside a package or class file)';
      issues.push(current);
      budget = 14;
      continue;
    }

    if (current && budget > 0) {
      budget--;
      const m = /^l\.(\d+)\s?(.*)$/.exec(line);
      if (m && current.line === undefined && current.file) { current.line = Number(m[1]); current.context = m[2].trim(); budget = 2; }
      if (budget === 0 || (m && lines[i + 1]?.trim() === '')) current = null;
      continue;
    }

    const w = /^(?:LaTeX|Package [\w-]+|Class [\w-]+) Warning:\s*(.*)$/.exec(line);
    if (w) {
      let message = w[1];
      let j = i + 1;
      while (j < lines.length && /^\(\S+\)\s/.test(lines[j]) && j < i + 4) { message += ' ' + lines[j].replace(/^\(\S+\)\s+/, ''); j++; }
      const onLine = /on input line (\d+)/.exec(message);
      const where = fileNow();
      issues.push({
        severity: 'warning',
        message: message.replace(/\s*on input line \d+\.?/, '').replace(/\s+/g, ' ').trim(),
        file: where.file,
        line: onLine && where.file ? Number(onLine[1]) : undefined,
      });
    }

    // Track which file TeX is reading, so errors can be attributed to the right one.
    for (const m of line.matchAll(new RegExp(FILE_OPEN.source + '|\\)', 'g'))) {
      if (m[1]) stack.push(m[1]); else if (stack.length) stack.pop();
    }
  }

  // Drop duplicates and cap warnings so the panel stays readable.
  const seen = new Set<string>();
  let warnings = 0;
  return issues.filter(issue => {
    const key = `${issue.severity}|${issue.file}|${issue.line}|${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (issue.severity === 'warning' && ++warnings > 25) return false;
    return true;
  });
}

// Paren-matching in logs is a heuristic. Before jumping, check that the printed source
// context really appears on that line; otherwise look for the right file.
export function locateIssue(issue: Issue, files: Array<{ path: string; text?: string }>): Issue {
  if (!issue.line || !issue.context) return issue;
  const needle = issue.context.slice(0, 24).trim();
  if (!needle) return issue;
  const fits = (path?: string) => {
    const text = files.find(f => f.path === path)?.text;
    return text?.split('\n')[issue.line! - 1]?.includes(needle) ?? false;
  };
  if (fits(issue.file)) return issue;
  const alt = files.find(f => f.text !== undefined && /\.(tex|sty|cls)$/i.test(f.path) && fits(f.path));
  return alt ? { ...issue, file: alt.path } : issue;
}
