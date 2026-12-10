import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type CSSProperties } from 'react';
import Editor, { loader, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import {
  AlignLeft, Archive, ArrowDownToLine, ArrowLeft, ArrowRight, BookOpen, Braces, Check, ChevronDown,
  ChevronRight, ChevronUp, CircleAlert, CircleCheck, Clock3, Code2, Command, Copy, Download, Ellipsis, ExternalLink,
  Eye, File, FileArchive, FileCode2, FileImage, FilePlus2, FileText, Folder, FolderOpen, FolderPlus,
  GraduationCap, HelpCircle, Palette, PenLine, Home, Info, Laptop, List, LoaderCircle, Menu, Moon, MoreHorizontal, PanelLeft,
  PanelRight, Plus, Printer, RefreshCw, Search, Settings, ShieldCheck, Sparkles, Sun, Upload, X,
} from 'lucide-react';
import type { CompileState, EditorPreferences, Preset, PresetCatalog, Project, ProjectFile } from './types';
import { DEFAULT_PREFERENCES } from './types';
import { deleteProject, listProjects, readPreferences, savePreferences, saveProject } from './store';
import { loadPresetCatalog, loadPresetProject, presetPdfUrl, presetThumbnail, mimeFromPath } from './templates';
import { compileProject, prewarmCompiler } from './compiler';
import { downloadBlob, exportProjectZip, fileAsText, findMainFile, importTexFile, importZip, readDirectory, writeProjectToDirectory } from './files';
import { BLANK_TEX, STYLES, applyStyle, canUseVisualEditor, currentStyle, hash } from './latex';
import { PdfViewer } from './PdfViewer';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { VisualEditor } from './VisualEditor';
import { Documentation } from './Documentation';

// Resolve Monaco from the bundled dependency rather than a remote CDN.
loader.config({ monaco });
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = { getWorker: () => new EditorWorker() };

function defineThemes(m: typeof monaco) {
  const base = { inherit: true, rules: [] as monaco.editor.ITokenThemeRule[] };
  m.editor.defineTheme('scripta-dark', { ...base, base: 'vs-dark', rules: [
    { token: 'comment', foreground: '6272a4', fontStyle: 'italic' }, { token: 'keyword', foreground: 'bd93f9', fontStyle: 'italic' },
    { token: 'keyword.control', foreground: 'ff79c6', fontStyle: 'italic' }, { token: 'type', foreground: '8be9fd' },
    { token: 'variable', foreground: '50fa7b' }, { token: 'string', foreground: 'f1fa8c' }, { token: 'number', foreground: 'ffb86c' },
    { token: 'operator', foreground: 'ff79c6' }, { token: 'delimiter.bracket', foreground: 'f8f8f2' } ],
    colors: { 'editor.background': '#0f141b', 'editor.lineHighlightBackground': '#44475a55', 'editorLineNumber.foreground': '#5b6a82', 'editorLineNumber.activeForeground': '#c9d3e3', 'editor.selectionBackground': '#44475a', 'editorCursor.foreground': '#50fa7b', 'editorIndentGuide.background1': '#2e3948', 'scrollbarSlider.background': '#44475a66' } });
  m.editor.defineTheme('scripta-light', { ...base, base: 'vs', rules: [
    { token: 'comment', foreground: '7a8794', fontStyle: 'italic' }, { token: 'keyword', foreground: '6f42c1', fontStyle: 'italic' },
    { token: 'keyword.control', foreground: 'c2185b', fontStyle: 'italic' }, { token: 'type', foreground: '0b7285' },
    { token: 'variable', foreground: '098842' }, { token: 'string', foreground: 'b45309' }, { token: 'number', foreground: 'd9480f' } ],
    colors: { 'editor.lineHighlightBackground': '#eef2f6', 'editorLineNumber.foreground': '#9aa7b6' } });
}

type PermissionAwareDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};

type View = 'home' | 'workspace' | 'docs';
type Mode = 'source' | 'visual';
type Modal = 'style' | 'preview' | 'settings' | 'project' | 'leave' | 'new-document' | null;

const iconForPath = (path: string) => {
  const ext = path.split('.').pop()?.toLowerCase();
  if (ext === 'tex' || ext === 'bib' || ext === 'sty' || ext === 'cls') return FileCode2;
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'svg') return FileImage;
  if (ext === 'pdf') return FileText;
  if (ext === 'zip') return FileArchive;
  return File;
};

function fileUrl(file: ProjectFile | undefined) {
  if (!file?.binary) return undefined;
  return URL.createObjectURL(new Blob([file.binary], { type: file.mime || mimeFromPath(file.path) }));
}

function isTextFile(file: ProjectFile) {
  return file.text !== undefined || /\.(tex|bib|sty|cls|md|txt|json|csv|svg)$/i.test(file.path);
}

function App() {
  const [view, setView] = useState<View>('home');
  const [catalog, setCatalog] = useState<PresetCatalog | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [activePath, setActivePath] = useState('main.tex');
  const [openTabs, setOpenTabs] = useState<string[]>(['main.tex']);
  const [mode, setMode] = useState<Mode>('source');
  const [compileState, setCompileState] = useState<CompileState>('idle');
  const [compileLog, setCompileLog] = useState('');
  const [compileMessage, setCompileMessage] = useState('Ready to compile');
  const [compiledPdf, setCompiledPdf] = useState<Blob | null>(null);
  const [compileDuration, setCompileDuration] = useState<number | null>(null);
  const [showBuildPanel, setShowBuildPanel] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [previewPreset, setPreviewPreset] = useState<Preset | null>(null);
  const [templateSearch, setTemplateSearch] = useState('');
  const [templateCategory, setTemplateCategory] = useState('All');
  const [homeTab, setHomeTab] = useState<'templates' | 'recent'>('templates');
  const [preferences, setPreferences] = useState<EditorPreferences>(DEFAULT_PREFERENCES);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [recoveryState, setRecoveryState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [toast, setToast] = useState('');
  const [showSidebar, setShowSidebar] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [closingTabs, setClosingTabs] = useState<string[]>([]);
  const [fileSwitching, setFileSwitching] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(246);
  const [previewWidth, setPreviewWidth] = useState(43);
  const [isDragging, setIsDragging] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<'files' | 'editor' | 'preview'>('editor');
  const [zoom, setZoom] = useState(100);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [projectRename, setProjectRename] = useState('');
  const [mainFileChoice, setMainFileChoice] = useState('main.tex');
  const importInput = useRef<HTMLInputElement>(null);
  const texInput = useRef<HTMLInputElement>(null);
  const assetInput = useRef<HTMLInputElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const recoveryTimer = useRef<number | null>(null);
  const compileTimer = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; left: number; right: number; side: 'left' | 'right' } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const pdfObjectUrl = useRef<string | null>(null);

  const activeFile = project?.files.find(file => file.path === activePath);
  const source = fileAsText(activeFile);
  const mainSource = project ? fileAsText(project.files.find(file => file.path === project.mainFile)) : '';
  const canVisual = canUseVisualEditor(mainSource);
  const lastBuildKey = useRef('');
  const mobileRef = useRef(false);
  const hasDiskSave = Boolean(project?.lastDiskSaveAt && project.lastDiskSaveAt >= project.updatedAt);
  const mainPdfName = project?.mainFile.split('/').pop()?.replace(/\.tex$/i, '.pdf') || 'main.pdf';
  const previewFile = project?.files.find(file => file.path.toLowerCase() === `output/${mainPdfName.toLowerCase()}`)
    || project?.files.find(file => file.path.toLowerCase() === project.mainFile.replace(/\.tex$/i, '.pdf'))
    || project?.files.find(file => file.path.toLowerCase() === 'main.pdf');
  const previewUrl = useMemo(() => compiledPdf ? URL.createObjectURL(compiledPdf) : fileUrl(previewFile), [compiledPdf, previewFile?.path, previewFile?.binary]);
  // Compilation output is deliberately excluded: updating output/main.pdf must not
  // retrigger automatic compilation and create a build loop.
  const compileSignature = project
    ? `${project.id}:${project.mainFile}:${project.sourceUpdatedAt ?? project.updatedAt}`
    : '';

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2800);
  }, []);

  const refreshProjects = useCallback(async () => {
    try { setProjects(await listProjects()); } catch { setProjects([]); }
  }, []);

  useEffect(() => {
    let live = true;
    Promise.all([loadPresetCatalog(), listProjects(), readPreferences()]).then(([nextCatalog, nextProjects, prefs]) => {
      if (!live) return;
      setCatalog(nextCatalog);
      setProjects(nextProjects);
      setPreferences(prefs);
      setPreferencesReady(true);
    }).catch(error => { if (live) setCatalogError(error instanceof Error ? error.message : 'Unable to load local data.'); });
    const mq = window.matchMedia('(max-width: 820px)');
    const update = () => { mobileRef.current = mq.matches; setIsMobile(mq.matches); };
    update(); if (window.innerWidth < 1100) setShowSidebar(false); mq.addEventListener('change', update);
    if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
    return () => { live = false; mq.removeEventListener('change', update); };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme === 'system'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : preferences.theme;
    document.documentElement.style.setProperty('--accent', preferences.accent);
    document.documentElement.style.setProperty('--accent-soft', `${preferences.accent}18`);
    if (preferencesReady) savePreferences(preferences).catch(() => undefined);
  }, [preferences, preferencesReady]);

  useEffect(() => { if (view === 'workspace') prewarmCompiler(); }, [view]);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest?.('.template-card,.import-card,.recent-project,.style-card,.new-document-choice') as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    document.addEventListener('pointermove', move, { passive: true });
    return () => document.removeEventListener('pointermove', move);
  }, []);

  useEffect(() => {
    if (view !== 'home') return undefined;
    const io = new IntersectionObserver(items => items.forEach(i => { if (i.isIntersecting) { i.target.classList.add('in'); io.unobserve(i.target); } }), { threshold: .12 });
    const t = window.setTimeout(() => document.querySelectorAll('.reveal').forEach(el => io.observe(el)), 60);
    return () => { window.clearTimeout(t); io.disconnect(); };
  }, [view, homeTab, templateCategory]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const set = () => document.documentElement.style.setProperty('--app-h', `${vv.height}px`);
    set(); vv.addEventListener('resize', set);
    return () => vv.removeEventListener('resize', set);
  }, []);

  useEffect(() => {
    setFileSwitching(true);
    const transition = window.setTimeout(() => setFileSwitching(false), 190);
    return () => window.clearTimeout(transition);
  }, [activePath]);

  useEffect(() => {
    if (!project) return;
    setRecoveryState('saving');
    if (recoveryTimer.current) window.clearTimeout(recoveryTimer.current);
    recoveryTimer.current = window.setTimeout(() => {
      saveProject(project).then(() => {
        setRecoveryState('saved');
        refreshProjects();
      }).catch(() => setRecoveryState('error'));
    }, 650);
    return () => { if (recoveryTimer.current) window.clearTimeout(recoveryTimer.current); };
  }, [project, refreshProjects]);

  useEffect(() => {
    if (!project || hasDiskSave) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (project.lastDiskSaveAt && project.lastDiskSaveAt >= project.updatedAt) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [project, hasDiskSave]);

  useEffect(() => {
    return () => {
      if (pdfObjectUrl.current) URL.revokeObjectURL(pdfObjectUrl.current);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!previewUrl) return undefined;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const openProject = useCallback((next: Project, nextMode: Mode = 'source') => {
    const normalized = { ...next, sourceUpdatedAt: next.sourceUpdatedAt ?? next.updatedAt };
    setProject(normalized);
    setRecoveryState('saving');
    setActivePath(normalized.mainFile);
    setOpenTabs([normalized.mainFile]);
    setMode(nextMode === 'source' && mobileRef.current && canUseVisualEditor(fileAsText(normalized.files.find(file => file.path === normalized.mainFile))) ? 'visual' : nextMode);
    lastBuildKey.current = '';
    setCompiledPdf(null);
    setCompileState('idle');
    setCompileLog('');
    setShowBuildPanel(false);
    setShowDocs(false);
    setShowSettings(false);
    setView('workspace');
    setMobilePanel('editor');
  }, []);

  const openNewDocumentDialog = useCallback(() => setModal('new-document'), []);

  const createBlankProject = useCallback(async () => {
    const next: Project = {
      id: crypto.randomUUID(), name: 'Untitled document', mainFile: 'main.tex',
      files: [{ path: 'main.tex', text: BLANK_TEX, mime: 'text/x-tex' }], createdAt: Date.now(), updatedAt: Date.now(),
    };
    await saveProject(next);
    openProject(next, 'visual');
    notify('New document created');
  }, [notify, openProject]);

  const useTemplate = useCallback(async (preset: Preset) => {
    try {
      const next = await loadPresetProject(preset);
      await saveProject(next);
      setModal(null);
      openProject(next, 'source');
      notify(`${preset.name} added to your local projects`);
    } catch (error) { notify(error instanceof Error ? error.message : 'Template could not be opened'); }
  }, [notify, openProject]);

  const doImport = useCallback(async (file: File, type: 'zip' | 'tex') => {
    try {
      const next = type === 'zip' ? await importZip(file) : await importTexFile(file);
      await saveProject(next);
      openProject(next, 'source');
      notify('Project imported into local storage');
    } catch (error) { notify(error instanceof Error ? error.message : 'The selected file could not be imported'); }
  }, [notify, openProject]);

  const openFolder = useCallback(async () => {
    const picker = (window as Window & { showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
    if (!picker) {
      notify('Folder access is not available in this browser. Import a ZIP or .tex file instead.');
      return;
    }
    try {
      const handle = await picker({ mode: 'readwrite' });
      const files = await readDirectory(handle);
      const next: Project = {
        id: crypto.randomUUID(), name: handle.name, mainFile: findMainFile(files), files,
        directoryHandle: handle, createdAt: Date.now(), updatedAt: Date.now(), lastDiskSaveAt: Date.now(),
      };
      await saveProject(next);
      openProject(next, 'source');
      notify(`Opened ${handle.name}`);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      notify(error instanceof Error ? error.message : 'Could not open that folder');
    }
  }, [notify, openProject]);

  const updateFileContent = useCallback((path: string, value: string) => {
    setProject(current => {
      if (!current) return current;
      const exists = current.files.some(file => file.path === path);
      const files = exists
        ? current.files.map(file => file.path === path ? { ...file, text: value, binary: undefined } : file)
        : [...current.files, { path, text: value, mime: mimeFromPath(path) }];
      return { ...current, files, updatedAt: Date.now(), sourceUpdatedAt: Date.now() };
    });
  }, []);

  const saveToFolder = useCallback(async (withNewFolder = false): Promise<boolean> => {
    if (!project) return false;
    let handle = project.directoryHandle;
    try {
      if (!handle || withNewFolder) {
        const picker = (window as Window & { showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
        if (!picker) {
          const blob = await exportProjectZip(project);
          downloadBlob(blob, `${project.name.replace(/[^\w.-]+/g, '-')}.zip`);
          await saveProject(project);
          notify('ZIP export downloaded. This browser cannot write directly to folders.');
          return true;
        }
        handle = await picker({ mode: 'readwrite' });
      } else {
        const permissionHandle = handle as PermissionAwareDirectoryHandle;
        const permission = await permissionHandle.requestPermission({ mode: 'readwrite' });
        if (permission !== 'granted') throw new Error('Permission to write to this project folder was not granted.');
      }
      await writeProjectToDirectory(project, handle);
      const now = Date.now();
      const saved = { ...project, directoryHandle: handle, lastDiskSaveAt: now, updatedAt: now };
      setProject(saved);
      await saveProject(saved);
      notify('Project files saved to disk');
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      notify(error instanceof Error ? error.message : 'The project could not be saved to disk');
      return false;
    }
  }, [notify, project]);

  const exportProject = useCallback(async () => {
    if (!project) return;
    try {
      const blob = await exportProjectZip(project);
      downloadBlob(blob, `${project.name.replace(/[^\w.-]+/g, '-') || 'scripta-project'}.zip`);
      notify('Project ZIP exported');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Project export failed');
    }
  }, [notify, project]);

  const exportMainSource = useCallback(() => {
    if (!project) return;
    const main = project.files.find(file => file.path === project.mainFile);
    if (!main?.text) { notify('The main source file is missing.'); return; }
    const filename = project.mainFile.split('/').pop() || 'main.tex';
    downloadBlob(new Blob([main.text], { type: 'text/x-tex;charset=utf-8' }), filename);
    notify('LaTeX source exported');
  }, [notify, project]);

  const compile = useCallback(async (projectToBuild = project, force = false) => {
    if (!projectToBuild) return;
    const buildKey = `${projectToBuild.mainFile}|${preferences.engine}|${hash(projectToBuild.files.filter(f => f.text !== undefined && !f.path.startsWith('output/')).map(f => f.path + f.text).join('\u0001'))}`;
    if (!force && buildKey === lastBuildKey.current) { notify('Already up to date'); setMobilePanel('preview'); return; }
    const start = performance.now();
    setCompileState('loading');
    setCompileMessage('Preparing browser compiler');
    setCompileLog('');
    setShowBuildPanel(false);
    try {
      const result = await compileProject(projectToBuild, label => { setCompileMessage(label); if (/typesetting|compile|running/i.test(label)) setCompileState('compiling'); }, preferences.engine);
      const elapsed = Math.round(performance.now() - start);
      setCompileDuration(elapsed);
      if (result.success) {
        const bytes = new Uint8Array(result.pdf);
        const binary = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const blob = new Blob([binary], { type: 'application/pdf' });
        setCompiledPdf(blob);
        const mainName = projectToBuild.mainFile.split('/').pop()?.replace(/\.tex$/i, '') || 'main';
        setProject(current => {
          if (!current || current.id !== projectToBuild.id) return current;
          const outputPath = `output/${mainName}.pdf`;
          const found = current.files.some(file => file.path === outputPath);
          const files = found
            ? current.files.map(file => file.path === outputPath ? { ...file, binary, text: undefined, mime: 'application/pdf' } : file)
            : [...current.files, { path: outputPath, binary, mime: 'application/pdf' }];
          return { ...current, files, updatedAt: Date.now() };
        });
        lastBuildKey.current = buildKey;
        setCompileState('success');
        setCompileMessage('Compiled successfully');
        setCompileLog(result.log || 'No warnings or errors were reported.');
        setMobilePanel('preview');
      } else {
        setCompileState('error');
        setCompileMessage('Compilation failed');
        setShowBuildPanel(true);
        setCompileLog(`${result.error || 'The compiler did not produce a PDF.'}\n\n${result.log || ''}`);
      }
    } catch (error) {
      setCompileDuration(Math.round(performance.now() - start));
      setCompileState('error');
      setCompileMessage('Compilation failed');
      setShowBuildPanel(true);
      setCompileLog(error instanceof Error ? error.message : 'The local LaTeX compiler could not be started.');
    }
  }, [project, preferences.engine]);

  useEffect(() => {
    if (!preferences.autoCompile || !project || view !== 'workspace' || !compileSignature) return;
    if (compileTimer.current) window.clearTimeout(compileTimer.current);
    const projectAtSchedule = project;
    compileTimer.current = window.setTimeout(() => { void compile(projectAtSchedule); }, preferences.autoCompileDelay);
    return () => { if (compileTimer.current) window.clearTimeout(compileTimer.current); };
  }, [compileSignature, preferences.autoCompile, preferences.autoCompileDelay, preferences.engine, view]);

  const changeVisualTex = useCallback((tex: string) => { if (project) updateFileContent(project.mainFile, tex); }, [project?.mainFile, updateFileContent]);

  const switchMode = (next: Mode) => {
    if (next === 'visual' && !canVisual) {
      notify('Visual mode needs a \\begin{document} … \\end{document} body.');
      return;
    }
    setMode(next);
  };

  const chooseStyle = (id: string) => {
    if (!project) return;
    if (!currentStyle(mainSource) && !window.confirm('This document has a custom design. Applying a style replaces its design settings (your text is kept). Continue?')) return;
    updateFileContent(project.mainFile, applyStyle(mainSource, id));
    setModal(null);
    notify(`Style changed to ${STYLES.find(x => x.id === id)?.name}`);
  };

  const addNewFile = () => {
    if (!project) return;
    const path = window.prompt('New file path (folders are created automatically):', 'chapters/notes.tex');
    if (!path) return;
    const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.split('/').some(part => part === '..' || part === '.')) { notify('Please enter a safe relative path.'); return; }
    if (project.files.some(file => file.path === normalized)) { notify('A file with that name already exists.'); return; }
    const text = normalized.endsWith('.tex') ? '% New LaTeX file\n\n' : '';
    setProject(current => current ? ({ ...current, files: [...current.files, { path: normalized, text, mime: mimeFromPath(normalized) }], updatedAt: Date.now(), sourceUpdatedAt: Date.now() }) : current);
    setActivePath(normalized);
    setOpenTabs(tabs => tabs.includes(normalized) ? tabs : [...tabs, normalized]);
  };

  const addAssets = async (files: FileList | null) => {
    if (!project || !files?.length) return;
    const additions: ProjectFile[] = [];
    for (const file of Array.from(files)) {
      const path = `assets/${file.name}`;
      additions.push({ path, binary: await file.arrayBuffer(), mime: file.type || mimeFromPath(path) });
    }
    setProject(current => current ? ({ ...current, files: [...current.files.filter(item => !additions.some(addition => addition.path === item.path)), ...additions], updatedAt: Date.now(), sourceUpdatedAt: Date.now() }) : current);
    notify(`${additions.length} asset${additions.length === 1 ? '' : 's'} added`);
  };

  const closeProject = () => {
    if (project && (!project.lastDiskSaveAt || project.updatedAt > project.lastDiskSaveAt)) setModal('leave');
    else { setProject(null); setView('home'); refreshProjects(); }
  };

  const confirmClose = async (action: 'save' | 'discard') => {
    if (!project) return;
    if (action === 'save' && !(await saveToFolder())) return;
    if (action === 'discard') {
      // Preserve the most recent recovery snapshot even if the debounce has not fired yet.
      await saveProject(project);
    }
    setModal(null);
    setProject(null);
    setView('home');
    refreshProjects();
  };

  const chooseTab = (path: string) => {
    setActivePath(path);
    setOpenTabs(tabs => tabs.includes(path) ? tabs : [...tabs, path]);
    if (isMobile) setMobilePanel('editor');
  };

  const closeTab = (path: string) => {
    if (closingTabs.includes(path)) return;
    setClosingTabs(tabs => [...tabs, path]);
    const nextActive = openTabs.filter(tab => tab !== path).at(-1) || project?.mainFile || 'main.tex';
    if (activePath === path) setActivePath(nextActive);
    // Let the tab animate out before removing it from the tab strip.
    window.setTimeout(() => {
      setOpenTabs(currentTabs => {
        const remaining = currentTabs.filter(tab => tab !== path);
        return remaining.length ? remaining : [project?.mainFile || 'main.tex'];
      });
      setClosingTabs(tabs => tabs.filter(tab => tab !== path));
    }, 165);
  };

  const saveProjectDetails = async () => {
    if (!project || !projectRename.trim()) return;
    const next = { ...project, name: projectRename.trim(), mainFile: mainFileChoice, updatedAt: Date.now(), sourceUpdatedAt: Date.now() };
    setProject(next);
    setActivePath(mainFileChoice);
    setOpenTabs(tabs => tabs.includes(mainFileChoice) ? tabs : [...tabs, mainFileChoice]);
    await saveProject(next);
    setModal(null);
    notify('Project details updated');
  };

  const deleteCurrentProject = async () => {
    if (!project) return;
    if (!window.confirm(`Delete the local recovery copy of “${project.name}”? Files in a linked folder will not be deleted.`)) return;
    await deleteProject(project.id);
    setProject(null); setView('home'); setModal(null); refreshProjects();
    notify('Local project record removed');
  };

  const insertSnippet = (code: string) => {
    if (mode === 'visual') {
      notify('Switch to LaTeX mode to insert a source snippet.');
      return;
    }
    const editor = editorRef.current;
    if (!editor) return;
    const selection = editor.getSelection();
    if (selection) {
      editor.executeEdits('scripta-doc-insert', [{ range: selection, text: code, forceMoveMarkers: true }]);
      editor.focus();
    }
    setShowDocs(false);
  };

  const onEditorMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    if (!monacoInstance.languages.getLanguages().some(language => language.id === 'latex')) {
      monacoInstance.languages.register({ id: 'latex' });
      monacoInstance.languages.setMonarchTokensProvider('latex', {
        tokenizer: {
          root: [
            [/%.*$/, 'comment'],
            [/(\\(?:begin|end))(\{)([^}]*)(\})/, ['keyword.control', 'delimiter.bracket', 'type', 'delimiter.bracket']],
            [/\\(?:[a-zA-Z@]+\*?|.)/, 'keyword'],
            [/\$\$[^$]*\$\$|\$[^$\n]*\$/, 'variable'],
            [/[{}]/, 'delimiter.bracket'],
            [/\[[^\]\n]*\]/, 'string'],
            [/&/, 'operator'],
            [/\d+(\.\d+)?(pt|mm|cm|em|ex)?/, 'number'],
          ],
        },
      });
      monacoInstance.languages.registerCompletionItemProvider('latex', {
        provideCompletionItems: (model, position) => {
          const suggestions = [
            ['documentclass', '\\documentclass[11pt,a4paper]{article}', 'Document class'],
            ['begin', '\\begin{document}\n$0\n\\end{document}', 'Begin document'],
            ['section', '\\section{$0}', 'Section'], ['subsection', '\\subsection{$0}', 'Subsection'],
            ['textbf', '\\textbf{$0}', 'Bold text'], ['textit', '\\textit{$0}', 'Italic text'],
            ['itemize', '\\begin{itemize}\n  \\item $0\n\\end{itemize}', 'Bulleted list'],
            ['enumerate', '\\begin{enumerate}\n  \\item $0\n\\end{enumerate}', 'Numbered list'],
            ['equation', '\\begin{equation}\n$0\n\\end{equation}', 'Numbered equation'],
            ['figure', '\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=.8\\linewidth]{$0}\n  \\caption{}\n  \\label{fig:}\n\\end{figure}', 'Figure'],
            ['table', '\\begin{table}[ht]\n  \\centering\n  \\begin{tabular}{lr}\n    \\toprule\n    Heading & Value \\\\\n    \\midrule\n    Item & 0 \\\\\n    \\bottomrule\n  \\end{tabular}\n\\end{table}', 'Table'],
          ];
          return { suggestions: suggestions.map(([label, insertText, detail]) => ({
            label, kind: monacoInstance.languages.CompletionItemKind.Snippet, insertText,
            insertTextRules: monacoInstance.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail, range: new monacoInstance.Range(position.lineNumber, position.column, position.lineNumber, position.column),
          })) };
        },
      });
    }
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyS, () => { void saveToFolder(); });
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.Enter, () => { void compile(); });
    editor.updateOptions({ fontSize: preferences.fontSize });
  };

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>, side: 'left' | 'right') => {
    if (isMobile) return;
    event.preventDefault();
    dragRef.current = { startX: event.clientX, left: sidebarWidth, right: previewWidth, side };
    setIsDragging(true);
    const move = (moveEvent: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const delta = moveEvent.clientX - drag.startX;
      if (drag.side === 'left') setSidebarWidth(Math.max(190, Math.min(390, drag.left + delta)));
      else setPreviewWidth(Math.max(27, Math.min(57, drag.right - (delta / window.innerWidth) * 100)));
    };
    const up = () => { dragRef.current = null; setIsDragging(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const templateCategories = ['All', 'Everyday', 'Academic', 'Philosophy', 'Professional', 'Writing', 'Example'];
  const filteredPresets = useMemo(() => (catalog?.presets || []).filter(preset => {
    const q = templateSearch.toLowerCase().trim();
    return (templateCategory === 'All' || preset.category === templateCategory)
      && (!q || [preset.name, preset.subtitle, preset.category, preset.style].join(' ').toLowerCase().includes(q));
  }).sort((a, b) => Number(b.featured) - Number(a.featured) || (a.featuredOrder || 99) - (b.featuredOrder || 99)), [catalog, templateCategory, templateSearch]);

  const currentPdf = previewUrl;
  const isDarkTheme = preferences.theme === 'dark' || (preferences.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const toggleTheme = () => setPreferences(current => ({ ...current, theme: isDarkTheme ? 'light' : 'dark' }));

  return <div className={`app-shell ${isDragging ? 'is-resizing' : ''}`}>
    {view !== 'workspace' && <header className="app-topbar">
      <button className="brand-lockup" onClick={() => project ? closeProject() : setView('home')} aria-label="Scripta home">
        <span className="brand-mark"><span /></span><span className="brand-word">scripta</span><span className="brand-dot">.</span>
      </button>
      <div className="topbar-center">
        {view === 'docs' ? <><span className="crumb-muted">Library</span><ChevronRight size={14} /><span className="crumb-current">Documentation</span></> : <span className="crumb-current">Document studio</span>}
      </div>
      <div className="topbar-actions">
        <button className="theme-toggle-button" onClick={toggleTheme} title={`Switch to ${isDarkTheme ? 'light' : 'dark'} mode`} aria-label={`Switch to ${isDarkTheme ? 'light' : 'dark'} mode`}>{isDarkTheme ? <Sun size={16} /> : <Moon size={16} />}<span>{isDarkTheme ? 'Light mode' : 'Dark mode'}</span></button>
        <button className="topbar-link" onClick={() => { setShowDocs(false); setView('docs'); }}><BookOpen size={15} /> <span>Documentation</span></button>
        <button className="topbar-icon" title="Settings" onClick={() => setShowSettings(true)}><Settings size={17} /></button>
      </div>
    </header>}

    {view === 'home' && <main className="home-view">
      <section className="home-hero">
        <div className="hero-copy">
          <div className="eyebrow hero-eyebrow"><span className="eyebrow-line" /> THE LOCAL DOCUMENT STUDIO</div>
          <h1>Good ideas deserve<br /><em>beautiful pages.</em></h1>
          <p>Write naturally. Shape every detail. Compile real LaTeX — right here on your device.</p>
          <div className="hero-actions">
            <button className="primary-button" onClick={openNewDocumentDialog}><Plus size={17} /> New document</button>
            <button className="secondary-button" onClick={() => void openFolder()}><FolderOpen size={17} /> Open project folder</button>
          </div>
          <div className="hero-assurance"><ShieldCheck size={15} /> Your files stay on your device <span>·</span> No account required</div>
        </div>
        <div className="hero-art" aria-label="A layered preview of a typeset document">
          <div className="art-back art-page"><div className="art-rule" /><div className="art-line wide" /><div className="art-line" /><div className="art-line short" /><div className="art-section" /><div className="art-line wide" /><div className="art-line" /><div className="art-line" /><div className="art-quote" /></div>
          <div className="art-front art-page"><div className="art-kicker">PHILOSOPHY / PAPER 01</div><div className="art-title">On the nature<br />of first principles</div><div className="art-subtitle">An inquiry into the grounds of explanation</div><div className="art-author">A. WRITER <span>DECEMBER 2026</span></div><div className="art-teal-rule" /><div className="art-section">01 &nbsp; Preliminary distinctions</div><div className="art-line wide" /><div className="art-line" /><div className="art-line wide" /><div className="art-line short" /><div className="art-section">02 &nbsp; The argument</div><div className="art-premises"><span>1.</span><i /><span>2.</span><i /><span>3.</span><i /></div><div className="art-line" /><div className="art-line wide" /><div className="art-page-number">1</div></div>
          <div className="art-note"><span className="note-dot" /> LIVE PREVIEW <span className="note-separator" /> A4 / SERIF</div>
          <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
        </div>
      </section>

      <section className="home-content" id="template-gallery">
        <div className="section-heading-row reveal">
          <div><div className="eyebrow">A PLACE FOR EVERY KIND OF WORK</div><h2>Start with a good foundation.</h2><p>Choose a design, or bring a project you already have.</p></div>
          <div className="home-tabs"><button className={homeTab === 'templates' ? 'active' : ''} onClick={() => setHomeTab('templates')}>Templates</button><button className={homeTab === 'recent' ? 'active' : ''} onClick={() => { setHomeTab('recent'); void refreshProjects(); }}>Recent projects</button></div>
        </div>

        {homeTab === 'templates' ? <>
          <div className="template-toolbar">
            <div className="template-filters">{templateCategories.map(category => <button key={category} className={templateCategory === category ? 'active' : ''} onClick={() => setTemplateCategory(category)}>{category}</button>)}</div>
            <label className="search-box template-search"><Search size={16} /><input placeholder="Find a template" value={templateSearch} onChange={event => setTemplateSearch(event.target.value)} /></label>
          </div>
          {catalogError && <div className="inline-alert"><CircleAlert size={16} /> {catalogError}</div>}
          {filteredPresets.some(preset => preset.featured) && <div className="featured-grid">
            {filteredPresets.filter(preset => preset.featured).map(preset => <TemplateCard key={preset.id} preset={preset} onPreview={() => { setPreviewPreset(preset); setModal('preview'); }} onUse={() => void useTemplate(preset)} />)}
          </div>}
          {filteredPresets.some(preset => !preset.featured) && <div className="more-templates-section reveal"><div className="minor-section-title"><span>MORE WAYS TO WRITE</span><span>{filteredPresets.filter(preset => !preset.featured).length} PRESETS</span></div><div className="template-grid">{filteredPresets.filter(preset => !preset.featured).map(preset => <TemplateCard key={preset.id} preset={preset} compact onPreview={() => { setPreviewPreset(preset); setModal('preview'); }} onUse={() => void useTemplate(preset)} />)}</div></div>}
          {!filteredPresets.length && <div className="empty-state">No templates match those filters.</div>}
        </> : <div className="recent-project-grid">
          {projects.length ? projects.slice(0, 8).map(item => <button className="recent-project" key={item.id} onClick={async () => { const latest = (await listProjects()).find(entry => entry.id === item.id); if (latest) openProject(latest); }}><span className="recent-file-icon"><FileText size={19} /></span><span className="recent-project-info"><b>{item.name}</b><small>{item.mainFile} · {new Date(item.updatedAt).toLocaleDateString()}</small></span><ChevronRight size={16} /></button>) : <div className="empty-state">Your local projects will appear here. Start with a template or open an existing folder.</div>}
        </div>}

        <div className="home-bottom-row reveal">
          <button className="import-card" onClick={() => importInput.current?.click()}><span className="import-icon"><Archive size={20} /></span><span><b>Import a LaTeX project</b><small>Bring a ZIP from Overleaf or another editor.</small></span><ArrowRight size={17} /></button>
          <button className="import-card" onClick={() => texInput.current?.click()}><span className="import-icon"><FileCode2 size={20} /></span><span><b>Open a .tex file</b><small>Start from a single LaTeX source file.</small></span><ArrowRight size={17} /></button>
          <button className="import-card" onClick={() => setView('docs')}><span className="import-icon"><GraduationCap size={20} /></span><span><b>Learn as you write</b><small>Browse the built-in LaTeX reference.</small></span><ArrowRight size={17} /></button>
        </div>
      </section>
      <footer className="home-footer reveal"><span>© 2026 Scripta Studio</span><span><ShieldCheck size={14} /> Local-first by design</span><span>Real LaTeX · PDF output · Open formats</span></footer>
    </main>}

    {view === 'docs' && <main className="docs-page"><Documentation onInsert={project ? insertSnippet : undefined} onClose={() => setView(project ? 'workspace' : 'home')} /></main>}

    {view === 'workspace' && project && <main className={`workspace ${!showSidebar ? 'sidebar-hidden' : ''} ${!showPreview ? 'preview-hidden' : ''} ${isMobile ? `mobile-panel-${mobilePanel}` : ''}`} style={{ '--sidebar-width': `${sidebarWidth}px`, '--preview-width': `${previewWidth}%` } as unknown as CSSProperties}>
      <div className="workspace-toolbar">
        <div className="workspace-project-title">
          <button className="brand-lockup" onClick={closeProject} title="Back to dashboard" aria-label="Back to dashboard"><span className="brand-mark"><span /></span></button>
          <div className="workspace-title-copy"><b>{project.name}</b><span>{project.templateId ? 'Template project' : 'LaTeX project'}</span></div>
          <button className="small-icon-button title-menu-button" title="Project settings" onClick={() => { setProjectRename(project.name); setMainFileChoice(project.mainFile); setModal('project'); }}><Ellipsis size={18} /></button>
        </div>
        <div className="workspace-toolbar-center">
          <button className={`view-toggle ${mode === 'visual' ? 'active' : ''}`} disabled={!canVisual} title="Visual editing (your preamble is preserved)" onClick={() => switchMode('visual')}><AlignLeft size={15} /> <span>Visual</span></button>
          <button className={`view-toggle ${mode === 'source' ? 'active' : ''}`} onClick={() => switchMode('source')}><Code2 size={15} /> <span>LaTeX</span></button>
          <span className="toolbar-divider" />
          <button className="toolbar-icon-action" onClick={() => setShowDocs(true)} title="Documentation"><BookOpen size={16} /></button>
          <button className="toolbar-icon-action" onClick={() => setShowSidebar(value => !value)} title="Toggle file explorer"><PanelLeft size={16} /></button>
          <button className="toolbar-icon-action" onClick={() => setShowPreview(value => !value)} title="Toggle PDF preview"><PanelRight size={16} /></button>
        </div>
        <div className="workspace-toolbar-actions">
          <div className={`save-status ${recoveryState === 'error' ? 'status-error' : ''}`} title={hasDiskSave ? 'Saved to your project folder' : 'Stored in browser recovery; not yet written to a project folder'}>
            {recoveryState === 'saving' ? <LoaderCircle className="spin" size={14} /> : hasDiskSave ? <Check size={14} /> : <Clock3 size={14} />}
            <span>{recoveryState === 'saving' ? 'Recovering…' : recoveryState === 'error' ? 'Recovery failed' : hasDiskSave ? 'Saved to disk' : 'Recovery saved'}</span>
          </div>
          <button className="export-button source-export-button" onClick={exportMainSource} title="Download the main .tex source"><FileCode2 size={14} /><span>Source</span></button>
          <button className="export-button zip-export-button" onClick={() => void exportProject()} title="Download the complete project as a ZIP"><Archive size={14} /><span>ZIP</span></button>
          {canVisual && <button className="export-button style-button" title="Change document style" onClick={() => setModal('style')}><Palette size={15} /><span>Style</span></button>}
          <button className="toolbar-icon-action" title="Settings" onClick={() => setShowSettings(true)}><Settings size={16} /></button><button className="toolbar-icon-action" title="Toggle theme" onClick={toggleTheme}>{isDarkTheme ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button className="save-button" onClick={() => void saveToFolder()}><Download size={15} /><span>Save</span></button>
          <button className={`compile-button ${compileState === 'compiling' || compileState === 'loading' ? 'busy' : ''}`} disabled={compileState === 'compiling' || compileState === 'loading'} onClick={() => void compile(project, true)}><span className="compile-play">{compileState === 'compiling' || compileState === 'loading' ? <LoaderCircle className="spin" size={14} /> : <span className="play-triangle" />}</span><span>Compile</span><kbd>Ctrl ↵</kbd></button>
        </div>
      </div>

      <div className={`compile-progress ${compileState === 'loading' || compileState === 'compiling' ? 'on' : ''}`} />
      <div className="workspace-panels">
        {showSidebar && <aside className="file-sidebar panel">
          <div className="panel-heading"><span>PROJECT</span><div className="panel-heading-actions"><button title="Add file" onClick={addNewFile}><FilePlus2 size={15} /></button><button title="Add assets" onClick={() => assetInput.current?.click()}><FolderPlus size={15} /></button><button title="Project settings" onClick={() => { setProjectRename(project.name); setMainFileChoice(project.mainFile); setModal('project'); }}><Settings size={14} /></button></div></div>
          <div className="project-root-row"><ChevronDown size={14} /><FolderOpen size={15} /><b>{project.name}</b></div>
          <div className="file-tree">
            {project.files.slice().sort((a, b) => a.path.localeCompare(b.path)).map(file => {
              const Icon = iconForPath(file.path);
              return <div className={`file-row ${activePath === file.path ? 'active' : ''}`} key={file.path}>
                <button onClick={() => chooseTab(file.path)}><Icon size={15} /><span>{file.path}</span>{file.path === project.mainFile && <i className="main-file-dot" title="Main document" />}</button>
                <button className="file-more" title="File actions" onClick={() => {
                  const action = window.prompt(`File: ${file.path}\nType R to rename or D to delete:`, 'R');
                  if (action?.toLowerCase() === 'r') {
                    const nextPath = window.prompt('New relative path:', file.path);
                    if (nextPath && !nextPath.split('/').some(part => part === '..' || part === '.')) {
                      setProject(current => current ? ({ ...current, files: current.files.map(entry => entry.path === file.path ? { ...entry, path: nextPath } : entry), mainFile: current.mainFile === file.path ? nextPath : current.mainFile, updatedAt: Date.now(), sourceUpdatedAt: Date.now() }) : current);
                      setActivePath(nextPath); setOpenTabs(tabs => tabs.map(tab => tab === file.path ? nextPath : tab));
                    }
                  } else if (action?.toLowerCase() === 'd') {
                    if (window.confirm(`Delete ${file.path} from this project?`)) {
                      setProject(current => current ? ({ ...current, files: current.files.filter(entry => entry.path !== file.path), mainFile: current.mainFile === file.path ? findMainFile(current.files.filter(entry => entry.path !== file.path)) : current.mainFile, updatedAt: Date.now(), sourceUpdatedAt: Date.now() }) : current);
                      setOpenTabs(tabs => tabs.filter(tab => tab !== file.path));
                    }
                  }
                }}><MoreHorizontal size={15} /></button>
              </div>;
            })}
          </div>
          <div className="sidebar-bottom"><button onClick={() => void saveToFolder()}><ShieldCheck size={15} /> Local project backup <span>{hasDiskSave ? 'Synced' : 'Not saved'}</span></button><button onClick={() => setShowDocs(true)}><HelpCircle size={15} /> LaTeX reference</button></div>
        </aside>}
        {showSidebar && !isMobile && <div className="resize-handle" onPointerDown={event => beginDrag(event, 'left')} />}

        <section className="editor-panel panel">
          <div className="editor-file-tabs">
            <div className="tabs-list">{openTabs.map(tab => <button key={tab} className={`file-tab ${activePath === tab ? 'active' : ''} ${closingTabs.includes(tab) ? 'is-closing' : ''}`} onClick={() => chooseTab(tab)}><FileCode2 size={14} /><span>{tab.split('/').pop()}</span><i role="button" aria-label={`Close ${tab}`} onClick={event => { event.stopPropagation(); closeTab(tab); }}><X size={12} /></i></button>)}</div>
            <button className="tabs-add" title="New file" onClick={addNewFile}><Plus size={15} /></button>
          </div>
          <div className="editor-context-bar">
            <div className="editor-path"><span>project</span><ChevronRight size={12} /><b>{activePath}</b></div>
            <div className="editor-context-actions">
              {mode === 'source' ? <><span className="language-chip">LaTeX</span><button onClick={() => setSearchOpen(value => !value)} title="Find in file"><Search size={14} /></button></> : <span className="visual-chip"><Sparkles size={13} /> WORD-LIKE EDITING</span>}
            </div>
          </div>
          {mode === 'source' ? <div className={`monaco-wrap ${fileSwitching ? 'file-switching' : ''}`}>
            {activeFile && isTextFile(activeFile) ? <Editor
              height="100%" language={activePath.endsWith('.tex') ? 'latex' : activePath.endsWith('.bib') ? 'plaintext' : activePath.endsWith('.json') ? 'json' : 'plaintext'}
              theme={isDarkTheme ? 'scripta-dark' : 'scripta-light'} beforeMount={defineThemes} value={source} onMount={onEditorMount}
              onChange={value => updateFileContent(activePath, value || '')}
              options={{ automaticLayout: true, minimap: { enabled: false }, fontSize: preferences.fontSize, fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", Consolas, monospace', fontLigatures: false, lineNumbers: 'on', roundedSelection: true, scrollBeyondLastLine: false, wordWrap: 'on', tabSize: 2, renderLineHighlight: 'line', cursorBlinking: 'smooth', cursorSmoothCaretAnimation: 'on', smoothScrolling: true, padding: { top: 16, bottom: 24 }, suggestOnTriggerCharacters: true, quickSuggestions: true, bracketPairColorization: { enabled: true }, folding: true, matchBrackets: 'always', glyphMargin: true, overviewRulerBorder: false }} /> : <div className="file-preview-placeholder"><File size={28} /><b>{activeFile?.path.split('/').pop() || 'No file selected'}</b><span>This file is stored in the project. Text editing is available for source and text files.</span>{activeFile?.binary && <button className="secondary-button compact" onClick={() => downloadBlob(new Blob([activeFile.binary!], { type: activeFile.mime || 'application/octet-stream' }), activeFile.path.split('/').pop() || 'file')}>Download file</button>}</div>}
            {searchOpen && <div className="editor-search"><Search size={14} /><input autoFocus value={searchTerm} placeholder="Find in current file" onChange={event => setSearchTerm(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && searchTerm) editorRef.current?.getAction('actions.find')?.run(); if (event.key === 'Escape') setSearchOpen(false); }} /><button onClick={() => { editorRef.current?.getAction('actions.find')?.run(); setSearchOpen(false); }}><ArrowRight size={14} /></button><button onClick={() => setSearchOpen(false)}><X size={14} /></button></div>}
          </div> : <>
            <VisualEditor source={mainSource} onChange={changeVisualTex} />
          </>}
          <div className="editor-statusbar"><span><span className="status-green-dot" /> {mode === 'visual' ? 'Visual mode' : 'LaTeX'} </span><span>{activeFile?.text?.split('\n').length || 0} lines</span><span>UTF-8</span><span>LF</span><span className="statusbar-spacer" /><span>{hasDiskSave ? 'Folder saved' : 'Browser recovery only'}</span></div>
          {showBuildPanel && <div className={`build-panel ${compileState}`}>
            <div className="build-panel-heading"><div><span className={`build-status-icon ${compileState}`}>{compileState === 'success' ? <CircleCheck size={15} /> : compileState === 'error' ? <CircleAlert size={15} /> : compileState === 'loading' || compileState === 'compiling' ? <LoaderCircle className="spin" size={15} /> : <Code2 size={15} />}</span><b>Build output</b><span className="build-status-label">{compileMessage}</span></div><div><span className="build-duration">{compileDuration ? `${(compileDuration / 1000).toFixed(1)}s` : ''}</span><button onClick={() => setShowBuildPanel(false)} aria-label="Close build output"><X size={15} /></button></div></div>
            <pre>{compileLog || (compileState === 'loading' || compileState === 'compiling' ? 'The browser-based compiler is preparing the local TeX runtime. The first run may download engine and package files.' : 'Compile to see diagnostics and the TeX log.')}</pre>
          </div>}
        </section>

        {showPreview && !isMobile && <div className="resize-handle" onPointerDown={event => beginDrag(event, 'right')} />}
        {showPreview && <aside className="preview-panel panel">
          <div className="preview-header"><div><span className="preview-header-dot" /><b>PDF PREVIEW</b><span className={`preview-state ${compileState}`}>{compileState === 'success' ? 'UP TO DATE' : compileState === 'error' ? 'BUILD ERROR' : compileState === 'loading' || compileState === 'compiling' ? 'COMPILING' : 'LAST BUILD'}</span></div><div className="preview-actions"><button title="Zoom out" onClick={() => setZoom(value => Math.max(50, value - 10))}><span>−</span></button><span>{zoom}%</span><button title="Zoom in" onClick={() => setZoom(value => Math.min(180, value + 10))}><span>+</span></button><button title="Open PDF in new tab" disabled={!currentPdf} onClick={() => currentPdf && window.open(currentPdf, '_blank', 'noopener')}><ExternalLink size={14} /></button><button title="Download PDF" disabled={!compiledPdf && !previewFile?.binary} onClick={() => compiledPdf ? downloadBlob(compiledPdf, `${project.name}.pdf`) : previewFile?.binary && downloadBlob(new Blob([previewFile.binary], { type: 'application/pdf' }), previewFile.path)}><Download size={14} /></button></div></div>
          <div className="pdf-stage">
            {currentPdf ? <PdfViewer url={currentPdf} zoom={zoom} /> : <div className="pdf-empty"><div className="pdf-empty-icon"><FileText size={28} /></div><h3>Your pages will appear here.</h3><p>Compile the current source to create a PDF preview. The editor remains available while the local engine works.</p><button className="primary-button compact" onClick={() => void compile()}><span className="play-triangle" /> Compile document</button><span className="pdf-empty-meta">PDFLaTeX / XeLaTeX · Local WebAssembly</span></div>}
          </div>
          <div className="preview-footer"><span><FileText size={13} /> {compiledPdf ? 'Fresh compilation' : previewFile ? 'Supplied template preview' : 'No PDF generated yet'}</span><span>{compileState === 'success' ? '✓' : 'A4'}</span></div>
        </aside>}
      </div>
      {isMobile && <nav className="mobile-workspace-nav">
        <button className={mobilePanel === 'editor' && mode === 'visual' ? 'active' : ''} onClick={() => { if (canVisual) setMode('visual'); setMobilePanel('editor'); }}><PenLine size={18} /> Write</button>
        <button className={mobilePanel === 'preview' ? 'active' : ''} onClick={() => { setMobilePanel('preview'); void compile(); }}><Eye size={18} /> Preview</button>
        <button className={mobilePanel === 'editor' && mode === 'source' || mobilePanel === 'files' ? 'active' : ''} onClick={() => { setMode('source'); setMobilePanel('editor'); }}><Code2 size={18} /> LaTeX</button>
      </nav>}
    </main>}

    {showDocs && <div className="overlay docs-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setShowDocs(false); }}><div className="docs-modal"><Documentation embedded onInsert={insertSnippet} onClose={() => setShowDocs(false)} /></div></div>}

    {modal === 'style' && project && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}><div className="simple-modal style-modal">
      <div className="modal-titlebar"><div><div className="eyebrow">DOCUMENT STYLE</div><h2>Pick a look</h2><p>Your words stay the same. Only the design changes.</p></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={18} /></button></div>
      <div className="style-grid">{STYLES.map(st => <button key={st.id} className={`style-card ${currentStyle(mainSource) === st.id ? 'active' : ''}`} onClick={() => chooseStyle(st.id)}>
        <span className={`style-swatch s-${st.id}`} style={{ '--c': st.color } as CSSProperties}><i /><b /><u /><u /><u /></span>
        <b>{st.name}</b><small>{st.desc}</small>{currentStyle(mainSource) === st.id && <span className="style-current"><Check size={12} /> Current</span>}</button>)}</div>
    </div></div>}

    {modal === 'new-document' && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}><div className="simple-modal new-document-modal">
      <div className="modal-titlebar"><div><div className="eyebrow">NEW DOCUMENT</div><h2>How would you like to begin?</h2><p>Start with a clean page or use a professionally designed LaTeX preset.</p></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={18} /></button></div>
      <div className="new-document-choices">
        <button className="new-document-choice" onClick={() => { setModal(null); void createBlankProject(); }}><span className="new-document-choice-icon"><FilePlus2 size={21} /></span><b>Blank document</b><small>Start from a simple editable document with no preset styling.</small><span className="new-document-choice-action">Start blank <ArrowRight size={14} /></span></button>
        <button className="new-document-choice" onClick={() => { setModal(null); setHomeTab('templates'); setTemplateCategory('All'); window.requestAnimationFrame(() => document.getElementById('template-gallery')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }}><span className="new-document-choice-icon"><BookOpen size={21} /></span><b>Use a preset</b><small>Browse The Argument, Disputatio and the rest of the template collection.</small><span className="new-document-choice-action">Browse presets <ArrowRight size={14} /></span></button>
      </div>
      <div className="new-document-footer"><span>Every preset remains fully editable as standard .tex source.</span><button className="text-button" onClick={() => setModal(null)}>Cancel</button></div>
    </div></div>}

    {modal === 'preview' && previewPreset && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}><div className="template-preview-modal">
      <div className="modal-titlebar"><div><div className="eyebrow">TEMPLATE PREVIEW</div><h2>{previewPreset.name}</h2><p>{previewPreset.subtitle} · {previewPreset.category} · {previewPreset.level}</p></div><button className="icon-button" onClick={() => setModal(null)}><X size={19} /></button></div>
      <div className="template-preview-body"><div className="template-preview-info"><img src={presetThumbnail(previewPreset)} alt={`${previewPreset.name} first page`} /><div className="preset-description">{previewPreset.style}</div><div className="preset-feature-list"><span><Check size={14} /> Editable .tex source</span><span><Check size={14} /> Included PDF reference</span><span><Check size={14} /> Standard LaTeX project</span></div></div><div className="template-pdf-frame"><PdfViewer url={presetPdfUrl(previewPreset)} zoom={100} /></div></div>
      <div className="modal-footer"><span><Info size={14} /> Previewing does not create a project.</span><div><button className="secondary-button compact" onClick={() => setModal(null)}>Close preview</button><button className="primary-button compact" onClick={() => void useTemplate(previewPreset)}>Use this template <ArrowRight size={15} /></button></div></div>
    </div></div>}

    {modal === 'settings' || showSettings ? <SettingsModal preferences={preferences} onChange={setPreferences} onClose={() => { setModal(null); setShowSettings(false); }} /> : null}

    {modal === 'project' && project && <div className="overlay"><div className="simple-modal"><div className="modal-titlebar"><div><div className="eyebrow">PROJECT SETTINGS</div><h2>Project details</h2></div><button className="icon-button" onClick={() => setModal(null)}><X size={18} /></button></div><label className="field-label">Project name<input value={projectRename} onChange={event => setProjectRename(event.target.value)} /></label><label className="field-label">Main document<select value={mainFileChoice} onChange={event => setMainFileChoice(event.target.value)}>{project.files.filter(file => file.path.endsWith('.tex')).map(file => <option key={file.path} value={file.path}>{file.path}</option>)}</select></label><div className="project-settings-meta"><span>Files in project <b>{project.files.length}</b></span><span>Recovery copy <b>Local browser storage</b></span></div><div className="modal-footer"><button className="danger-text-button" onClick={() => void deleteCurrentProject()}>Delete local project</button><div><button className="secondary-button compact" onClick={() => setModal(null)}>Cancel</button><button className="primary-button compact" onClick={() => void saveProjectDetails()}>Save details</button></div></div></div></div>}

    {modal === 'leave' && project && <div className="overlay"><div className="simple-modal leave-modal"><div className="leave-icon"><ShieldCheck size={23} /></div><div className="eyebrow">PROJECT NOT SAVED TO A FOLDER</div><h2>Keep your work close.</h2><p>“{project.name}” has a browser recovery copy, but its latest changes have not been written to a project folder. Save to a folder before leaving, or continue with the local recovery copy.</p><div className="leave-options"><button className="primary-button" onClick={() => void confirmClose('save')}><Download size={16} /> Save to folder & close</button><button className="secondary-button" onClick={() => void confirmClose('discard')}>Close, keep recovery copy</button><button className="text-button" onClick={() => setModal(null)}>Stay in document</button></div></div></div>}

    <input ref={importInput} type="file" accept=".zip,application/zip" hidden onChange={event => { const file = event.target.files?.[0]; if (file) void doImport(file, 'zip'); event.currentTarget.value = ''; }} />
    <input ref={texInput} type="file" accept=".tex,text/plain" hidden onChange={event => { const file = event.target.files?.[0]; if (file) void doImport(file, 'tex'); event.currentTarget.value = ''; }} />
    <input ref={assetInput} type="file" multiple hidden onChange={event => { void addAssets(event.target.files); event.currentTarget.value = ''; }} />

    {toast && <div className="toast-message"><Check size={15} /> {toast}</div>}
  </div>;
}

function TemplateCard({ preset, compact = false, onPreview, onUse }: { preset: Preset; compact?: boolean; onPreview: () => void; onUse: () => void }) {
  return <article className={`template-card ${compact ? 'compact' : 'featured'} ${preset.featured ? 'is-featured' : ''}`}>
    <button className="template-thumb" onClick={onPreview} aria-label={`Preview ${preset.name}`}><img src={presetThumbnail(preset)} alt={`${preset.name} document preview`} loading="lazy" />{preset.featured && <span className="featured-pill"><Sparkles size={11} /> FEATURED</span>}<span className="thumb-preview-overlay"><Eye size={15} /> Preview PDF</span></button>
    <div className="template-card-content"><div className="template-card-meta"><span>{preset.category}</span><i />{preset.level}</div><h3>{preset.name}</h3><p>{preset.style}</p><div className="template-card-actions"><button className="text-action" onClick={onPreview}>Preview <ArrowRight size={14} /></button><button className="use-template-button" onClick={onUse}>Use template <ArrowRight size={14} /></button></div></div>
  </article>;
}

function SettingsModal({ preferences, onChange, onClose }: { preferences: EditorPreferences; onChange: (prefs: EditorPreferences) => void; onClose: () => void }) {
  const [section, setSection] = useState('Appearance');
  const update = <K extends keyof EditorPreferences>(key: K, value: EditorPreferences[K]) => onChange({ ...preferences, [key]: value });
  return <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="settings-modal">
    <div className="modal-titlebar"><div><div className="eyebrow">PREFERENCES</div><h2>Settings</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div>
    <div className="settings-body"><nav className="settings-nav">{['Appearance', 'Editor', 'Compilation', 'Saving & recovery', 'Privacy'].map(item => <button className={section === item ? 'active' : ''} key={item} onClick={() => setSection(item)}>{item}</button>)}</nav>
      <div className="settings-content">
        {section === 'Appearance' && <><h3>Appearance</h3><p>Make the workspace comfortable to read and write in.</p><label className="settings-row"><span><b>Application theme</b><small>Choose a light or dark workspace.</small></span><select value={preferences.theme} onChange={event => update('theme', event.target.value as EditorPreferences['theme'])}><option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option></select></label><label className="settings-row"><span><b>Accent colour</b><small>Used for active controls and key actions.</small></span><input type="color" value={preferences.accent} onChange={event => update('accent', event.target.value)} /></label></>}
        {section === 'Editor' && <><h3>Editor</h3><p>Adjust the source editor for your preferred workflow.</p><label className="settings-row"><span><b>Editor font size</b><small>Monaco source editor size.</small></span><select value={preferences.fontSize} onChange={event => update('fontSize', Number(event.target.value))}>{[12, 13, 14, 15, 16, 17, 18].map(size => <option key={size} value={size}>{size}px</option>)}</select></label></>}
        {section === 'Compilation' && <><h3>Compilation</h3><p>Control when the local WebAssembly compiler runs.</p><label className="settings-row"><span><b>Automatic compilation</b><small>Build after a pause in editing.</small></span><input type="checkbox" checked={preferences.autoCompile} onChange={event => update('autoCompile', event.target.checked)} /></label><label className="settings-row"><span><b>Build delay</b><small>Wait after the last edit before compiling.</small></span><select value={preferences.autoCompileDelay} onChange={event => update('autoCompileDelay', Number(event.target.value))}><option value={800}>0.8 seconds</option><option value={1400}>1.4 seconds</option><option value={2200}>2.2 seconds</option><option value={3000}>3 seconds</option></select></label><label className="settings-row"><span><b>LaTeX engine</b><small>pdfLaTeX is the recommended default. Choose XeLaTeX when you need fontspec or system fonts.</small></span><select value={preferences.engine} onChange={event => update('engine', event.target.value as EditorPreferences['engine'])}><option value="auto">Auto detect</option><option value="pdflatex">pdfLaTeX</option><option value="xelatex">XeLaTeX</option></select></label><div className="settings-note"><Info size={15} /> First compilation may download the TeX runtime and missing packages. Files are compiled in your browser. If Auto encounters a missing XeLaTeX format, Scripta retries with pdfLaTeX.</div></>}
        {section === 'Saving & recovery' && <><h3>Saving & recovery</h3><p>Browser recovery and project-folder saving are separate.</p><div className="settings-note"><ShieldCheck size={16} /> Scripta stores recovery snapshots in IndexedDB on this device. Use Save to write ordinary files to a folder you choose, or export the whole project as a ZIP.</div><div className="settings-note muted"><Info size={15} /> Clearing browser data can remove recovery snapshots. They are not a replacement for a folder save or ZIP backup.</div></>}
        {section === 'Privacy' && <><h3>Privacy</h3><p>Your documents are kept local by default.</p><div className="privacy-list"><span><Check size={15} /> No account or cloud database.</span><span><Check size={15} /> Source compiled locally in WebAssembly.</span><span><Check size={15} /> Local recovery stored in this browser.</span><span><Info size={15} /> The first compiler run and missing TeX packages may be downloaded from the configured runtime/package hosts. Document source is not sent to a compilation server.</span></div></>}
      </div>
    </div>
    <div className="modal-footer"><span>Preferences are saved in this browser.</span><button className="primary-button compact" onClick={onClose}>Done</button></div>
  </div></div>;
}

export default App;
