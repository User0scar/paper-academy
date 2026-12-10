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
        maxRetries: 8,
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

export async function compileProject(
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
    if (!['tex', 'bib', 'sty', 'cls', 'bst', 'png', 'jpg', 'jpeg', 'pdf', 'eps', 'svg', 'dat', 'csv', 'txt'].includes(ext || '')) continue;
    if (file.text !== undefined) additionalFiles[file.path] = file.text;
    else if (file.binary) additionalFiles[file.path] = new Uint8Array(file.binary);
  }
  const compiler = await getCompiler(onProgress);
  onProgress?.('Typesetting your document…');
  return compiler.compile(main.text, {
    mainFile: project.mainFile,
    engine,
    additionalFiles,
  });
}
