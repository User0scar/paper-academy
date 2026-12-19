import JSZip from 'jszip';
import type { Project, ProjectFile } from './types';
import { mimeFromPath } from './templates';

type DirectoryHandleWithEntries = FileSystemDirectoryHandle & {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
};

function safeRelativePath(path: string) {
  const normal = path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/');
  const parts = normal.split('/').filter(Boolean);
  if (!parts.length || parts.some(part => part === '.' || part === '..')) return '';
  return parts.join('/');
}

export function normalizeProjectPath(input: string): { path: string; error?: string } {
  const raw = input.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/');
  if (!raw || raw.endsWith('/')) return { path: '', error: 'Enter a file name, for example chapters/intro.tex.' };
  if (raw.split('/').some(part => part === '.' || part === '..' || part === '')) return { path: '', error: 'Paths cannot contain “.” or “..” segments.' };
  if (/[<>:"|?*\u0000-\u001f]/.test(raw)) return { path: '', error: 'File names cannot contain < > : " | ? * or control characters.' };
  if (/^output\//i.test(raw)) return { path: '', error: 'The output folder is reserved for compiled PDFs.' };
  if (raw.length > 200) return { path: '', error: 'That path is too long.' };
  return { path: raw };
}

export async function importZip(file: File): Promise<Project> {
  const zip = await JSZip.loadAsync(file, { checkCRC32: true });
  type ZipEntry = { name: string; dir: boolean; async(type: 'string'): Promise<string>; async(type: 'arraybuffer'): Promise<ArrayBuffer> };
  const entries = (Object.values(zip.files) as ZipEntry[]).filter(entry => !entry.dir);
  if (!entries.length) throw new Error('This archive does not contain any files.');
  const firstParts = entries.map(entry => entry.name.split('/')[0]);
  const commonRoot = firstParts.every(part => part === firstParts[0]) && entries.every(entry => entry.name.includes('/')) ? `${firstParts[0]}/` : '';
  const files: ProjectFile[] = [];
  for (const entry of entries) {
    const relative = safeRelativePath(commonRoot ? entry.name.slice(commonRoot.length) : entry.name);
    if (!relative) continue;
    const lower = relative.toLowerCase();
    const textLike = /\.(tex|bib|sty|cls|bst|bbl|def|cfg|clo|txt|md|json|csv|svg)$/i.test(lower);
    if (textLike) files.push({ path: relative, text: await entry.async('string'), mime: mimeFromPath(relative) });
    else files.push({ path: relative, binary: await entry.async('arraybuffer'), mime: mimeFromPath(relative) });
  }
  if (!files.length) throw new Error('No safe files were found in this archive.');
  const mainFile = findMainFile(files);
  return {
    id: crypto.randomUUID(), name: file.name.replace(/\.zip$/i, '') || 'Imported project', mainFile, files,
    createdAt: Date.now(), updatedAt: Date.now(),
  };
}

export async function importTexFile(file: File): Promise<Project> {
  const text = await file.text();
  return {
    id: crypto.randomUUID(), name: file.name.replace(/\.tex$/i, '') || 'Imported document',
    mainFile: file.name, files: [{ path: file.name, text, mime: 'text/x-tex' }],
    createdAt: Date.now(), updatedAt: Date.now(),
  };
}

export function findMainFile(files: ProjectFile[]) {
  const tex = files.filter(file => file.path.toLowerCase().endsWith('.tex'));
  return tex.find(file => file.path.toLowerCase() === 'main.tex')?.path
    || tex.find(file => file.path.split('/').length === 1)?.path
    || tex[0]?.path
    || 'main.tex';
}

export async function exportProjectZip(project: Project) {
  const zip = new JSZip();
  for (const file of project.files) {
    if (file.text !== undefined) zip.file(file.path, file.text);
    else if (file.binary) zip.file(file.path, file.binary);
  }
  zip.file('project-settings.json', JSON.stringify({ name: project.name, mainFile: project.mainFile, templateId: project.templateId }, null, 2));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function fileAsText(file: ProjectFile | undefined) {
  return file?.text ?? '';
}

export async function readDirectory(handle: FileSystemDirectoryHandle): Promise<ProjectFile[]> {
  const files: ProjectFile[] = [];
  async function visit(directory: FileSystemDirectoryHandle, prefix = ''): Promise<void> {
    for await (const [name, entry] of (directory as DirectoryHandleWithEntries).entries()) {
      const path = safeRelativePath(prefix ? `${prefix}/${name}` : name);
      if (!path) continue;
      if (entry.kind === 'directory') await visit(entry as FileSystemDirectoryHandle, path);
      else {
        const source = await (entry as FileSystemFileHandle).getFile();
        if (source.size > 80 * 1024 * 1024) continue;
        if (/\.(tex|bib|sty|cls|bst|bbl|def|cfg|clo|txt|md|json|csv|svg)$/i.test(name)) files.push({ path, text: await source.text(), mime: source.type || mimeFromPath(path) });
        else files.push({ path, binary: await source.arrayBuffer(), mime: source.type || mimeFromPath(path) });
      }
    }
  }
  await visit(handle);
  return files;
}

export async function writeProjectToDirectory(project: Project, root: FileSystemDirectoryHandle) {
  for (const file of project.files) {
    const parts = safeRelativePath(file.path).split('/');
    if (!parts.length || !parts[0]) continue;
    let folder = root;
    for (const segment of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(segment, { create: true });
    const handle = await folder.getFileHandle(parts[parts.length - 1], { create: true });
    const writable = await handle.createWritable();
    if (file.text !== undefined) await writable.write(file.text);
    else if (file.binary) await writable.write(file.binary);
    await writable.close();
  }
  const config = await root.getFileHandle('project-settings.json', { create: true });
  const writable = await config.createWritable();
  await writable.write(JSON.stringify({ name: project.name, mainFile: project.mainFile, templateId: project.templateId }, null, 2));
  await writable.close();
}
