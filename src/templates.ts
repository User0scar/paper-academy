import type { Preset, PresetCatalog, Project, ProjectFile } from './types';

const BASE = `${import.meta.env.BASE_URL}presets`;

export async function loadPresetCatalog(): Promise<PresetCatalog> {
  const response = await fetch(`${BASE}/templates.json`);
  if (!response.ok) throw new Error('The bundled template catalogue could not be loaded.');
  return response.json() as Promise<PresetCatalog>;
}

export function presetThumbnail(preset: Preset) {
  return `${BASE}/${preset.folder}/thumb.png`;
}

export function presetPdfUrl(preset: Preset) {
  return `${BASE}/${preset.folder}/main.pdf`;
}

export async function loadPresetProject(preset: Preset): Promise<Project> {
  const files: ProjectFile[] = [];
  for (const name of preset.files) {
    const response = await fetch(`${BASE}/${preset.folder}/${name}`);
    if (!response.ok) throw new Error(`Could not load ${name} for ${preset.name}.`);
    if (name.endsWith('.tex') || name.endsWith('.bib') || name.endsWith('.md') || name.endsWith('.txt')) {
      files.push({ path: name, text: await response.text(), mime: name.endsWith('.tex') ? 'text/x-tex' : 'text/plain' });
    } else {
      files.push({ path: name, binary: await response.arrayBuffer(), mime: response.headers.get('content-type') || mimeFromPath(name) });
    }
  }
  const readmeResponse = await fetch(`${BASE}/${preset.folder}/README.md`);
  if (readmeResponse.ok) files.push({ path: 'README.md', text: await readmeResponse.text(), mime: 'text/markdown' });
  return {
    id: crypto.randomUUID(),
    name: preset.name,
    mainFile: files.some(file => file.path === 'main.tex') ? 'main.tex' : files.find(file => file.path.endsWith('.tex'))?.path || 'main.tex',
    files,
    templateId: preset.id,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function mimeFromPath(path: string) {
  const ext = path.split('.').pop()?.toLowerCase();
  const map: Record<string, string> = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml',
    bib: 'text/plain', tex: 'text/x-tex', sty: 'text/plain', cls: 'text/plain', txt: 'text/plain', md: 'text/markdown',
  };
  return map[ext || ''] || 'application/octet-stream';
}
