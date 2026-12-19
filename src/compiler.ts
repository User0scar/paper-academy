import { SiglumCompiler, resolveRuntime } from '@siglum/engine';
import workerUrl from '@siglum/engine/worker?url';
import type { Project } from './types';

let compilerPromise: Promise<SiglumCompiler> | undefined;

async function getCompiler(onProgress?: (label: string) => void) {
  if (!compilerPromise) {
    compilerPromise = (async () => {
      onProgress?.('Preparing the local TeX runtime…');
      const runtime = await resolveRuntime();
      const compiler = new SiglumCompiler({
        ...runtime,
        workerUrl,
        enableCtan: true,
        enableLazyFS: true,
        enableDocCache: true,
        maxRetries: 5,
        verbose: false,
        onProgress: (stage: string) => onProgress?.(stage),
      });
      await compiler.init();
      return compiler;
    })().catch(error => {
      compilerPromise = undefined;
      throw error;
    });
  }
  return compilerPromise;
}

export function prewarmCompiler() { void getCompiler().catch(() => undefined); }

// The engine runs in one worker, so builds must never overlap: queue them.
let queue: Promise<unknown> = Promise.resolve();
export function compileProject(...args: Parameters<typeof runCompile>): ReturnType<typeof runCompile> {
  const next = queue.then(() => runCompile(...args), () => runCompile(...args));
  queue = next.catch(() => undefined);
  return next;
}

async function runCompile(
  project: Project,
  onProgress?: (label: string) => void,
  engine: 'auto' | 'pdflatex' | 'xelatex' = 'auto',
) {
  const main = project.files.find(file => file.path === project.mainFile);
  if (!main?.text) throw new Error(`The main source file (${project.mainFile}) is missing or empty.`);
  const additionalFiles: Record<string, string | Uint8Array> = {};
  for (const file of project.files) {
    if (file.path === project.mainFile || file.path.toLowerCase().startsWith('output/')) continue;
    const ext = file.path.split('.').pop()?.toLowerCase();
    if (!['tex', 'bib', 'sty', 'cls', 'bst', 'bbl', 'def', 'cfg', 'clo', 'png', 'jpg', 'jpeg', 'pdf', 'eps', 'svg', 'dat', 'csv', 'txt', 'ttf', 'otf', 'ttc', 'pfb'].includes(ext || '')) continue;
    if (file.text !== undefined) additionalFiles[file.path] = file.text;
    else if (file.binary) additionalFiles[file.path] = new Uint8Array(file.binary);
  }
  const compiler = await getCompiler(onProgress);
  onProgress?.('Typesetting your document…');
  const compileOptions = { mainFile: project.mainFile, engine, additionalFiles };
  const result = await compiler.compile(main.text, compileOptions);
  const diagnostic = `${result.error || ''}\n${result.log || ''}`;

  // Some hosted runtime releases have temporarily omitted XeLaTeX's generated
  // format file even though the WASM engine itself is present. When Auto chose
  // XeLaTeX for an otherwise ordinary document, retry once with the fully
  // supported pdfLaTeX format instead of leaving the user with a hard failure.
  if (!result.success && engine === 'auto' && /xelatex\.fmt/i.test(diagnostic)) {
    onProgress?.('XeLaTeX format is unavailable; retrying with pdfLaTeX…');
    const fallback = await compiler.compile(main.text, { ...compileOptions, engine: 'pdflatex' });
    if (fallback.success) {
      return {
        ...fallback,
        log: `Auto retry: this runtime did not provide xelatex.fmt, so Scripta successfully rebuilt the document with pdfLaTeX.\n\n${fallback.log || ''}`,
      };
    }
    return {
      ...fallback,
      error: `${fallback.error || 'pdfLaTeX retry also failed.'}\n\nThe initial Auto/XeLaTeX attempt could not find xelatex.fmt.`,
      log: `${diagnostic}\n\n--- pdfLaTeX retry ---\n${fallback.log || ''}`,
    };
  }

  if (!result.success && engine === 'xelatex' && /xelatex\.fmt/i.test(diagnostic)) {
    return {
      ...result,
      error: `${result.error || 'XeLaTeX could not start.'}\n\nThis hosted runtime is missing the XeLaTeX format file. Choose pdfLaTeX in Settings → Compilation for this document, or retry XeLaTeX after the runtime is updated.`,
    };
  }
  return result;
}
