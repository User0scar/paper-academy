import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type CSSProperties } from 'react';
import Editor, { loader, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import {
  AlignLeft, Archive, ArrowDownToLine, ArrowLeft, ArrowRight, BookOpen, Braces, Check, ChevronDown,
  ChevronRight, ChevronUp, CircleAlert, CircleCheck, Clock3, Code2, Command, Copy, Download, Ellipsis, ExternalLink,
  Eye, File, FileArchive, FileCode2, FileImage, FilePlus2, FileText, Folder, FolderOpen, FolderPlus,
  GraduationCap, HelpCircle, AlertTriangle, Compass, Send, Palette, Paintbrush, PenLine, Home, Info, Laptop, List, LoaderCircle, Menu, Moon, MoreHorizontal, PanelLeft,
  PanelRight, Plus, Printer, RefreshCw, Search, Settings, ShieldCheck, Sparkles, Sun, Upload, X,
} from 'lucide-react';
import type { CompileState, EditorPreferences, Preset, PresetCatalog, Project, ProjectFile } from './types';
import { DEFAULT_PREFERENCES } from './types';
import { deleteProject, listProjects, readPreferences, savePreferences, saveProject } from './store';
import { loadPresetCatalog, loadPresetProject, presetPdfUrl, presetThumbnail, mimeFromPath } from './templates';
import { compileProject, prewarmCompiler } from './compiler';
import { parseLog, locateIssue, type Issue } from './logParser';
import { PathDialog, DeleteDialog, FileMenu } from './FileDialogs';
import { Menu as PopupMenu, type MenuEntry } from './Menu';
import { FileTree } from './FileTree';
import { downloadBlob, exportProjectZip, fileAsText, findMainFile, importTexFile, importZip, readDirectory, writeProjectToDirectory } from './files';
import { BLANK_TEX, STYLES, applyStyle, canUseVisualEditor, currentStyle, getAccent, hash, setAccent } from './latex';
import { PdfViewer } from './PdfViewer';
import { Tour, type TourStep } from './Tour';
import { isDiscordWebhook, sendToDiscord } from './discord';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { VisualEditor } from './VisualEditor';
import { Documentation } from './Documentation';

// Resolve Monaco from the bundled dependency rather than a remote CDN.
loader.config({ monaco });
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = { getWorker: () => new EditorWorker() };

function defineThemes(m: typeof monaco) {
  const root = document.documentElement, cs = getComputedStyle(root);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  const h = (name: string) => v(name).replace('#', '');
  m.editor.defineTheme('scripta', { base: root.dataset.theme === 'light' ? 'vs' : 'vs-dark', inherit: true, rules: [
    { token: 'comment', foreground: h('--syn-comment'), fontStyle: 'italic' }, { token: 'keyword', foreground: h('--syn-command'), fontStyle: 'italic' },
    { token: 'keyword.control', foreground: h('--syn-env'), fontStyle: 'italic' }, { token: 'type', foreground: h('--syn-name') },
    { token: 'variable', foreground: h('--syn-math') }, { token: 'string', foreground: h('--syn-opt') }, { token: 'number', foreground: h('--syn-num') },
    { token: 'operator', foreground: h('--syn-env') }, { token: 'delimiter.bracket', foreground: h('--syn-text') }],
  colors: { 'editor.background': v('--paper'), 'editor.foreground': v('--syn-text'), 'editor.lineHighlightBackground': `${v('--editor-line')}66`, 'editorLineNumber.foreground': v('--subtle'), 'editorLineNumber.activeForeground': v('--ink-muted'), 'editor.selectionBackground': v('--editor-line'), 'editorCursor.foreground': v('--syn-math'), 'editorIndentGuide.background1': v('--line'), 'scrollbarSlider.background': `${v('--line-strong')}99` } });
}

type PermissionAwareDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};

type View = 'home' | 'workspace' | 'docs';
type Mode = 'source' | 'visual';
type Modal = 'name' | 'style' | 'color' | 'preview' | 'settings' | 'project' | 'leave' | 'new-document' | null;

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
  const [toolMenu, setToolMenu] = useState<{ kind: 'design' | 'more'; x: number; y: number } | null>(null);
  const [fileMenu, setFileMenu] = useState<{ path: string; x: number; y: number } | null>(null);
  const [fileDialog, setFileDialog] = useState<{ kind: 'new' | 'rename' | 'delete'; path?: string } | null>(null);
  const buildId = useRef(0);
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
  const lastDiscord = useRef(0);
  const wantTour = useRef(false);
  const tourSnap = useRef<{ mode: Mode; sidebar: boolean; preview: boolean; panel: 'files' | 'editor' | 'preview' } | null>(null);
  const [tourAsk, setTourAsk] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const work = useRef({ id: '', total: 0, work: 0, last: Date.now() });
  const [remind, setRemind] = useState<'off' | 'in' | 'out'>('off');
  const [remindHold, setRemindHold] = useState(false);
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
    document.documentElement.dataset.palette = preferences.palette;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', document.documentElement.dataset.theme === 'light' ? '#ffffff' : '#07090c');
    if (preferences.accent) document.documentElement.style.setProperty('--accent', preferences.accent);
    else document.documentElement.style.removeProperty('--accent');
    requestAnimationFrame(() => { defineThemes(monaco); monaco.editor.setTheme('scripta'); });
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
    const root = document.documentElement;
    const io = new IntersectionObserver(items => items.forEach(i => { if (i.isIntersecting) { i.target.classList.add('in'); io.unobserve(i.target); } }), { threshold: .08 });
    const watch = () => document.querySelectorAll('.reveal:not(.in)').forEach(el => io.observe(el));
    watch(); root.classList.add('reveal-ready');
    const mo = new MutationObserver(watch);
    mo.observe(document.body, { childList: true, subtree: true });
    const failsafe = window.setTimeout(() => document.querySelectorAll('.reveal').forEach(el => el.classList.add('in')), 2500);
    return () => { window.clearTimeout(failsafe); io.disconnect(); mo.disconnect(); root.classList.remove('reveal-ready'); };
  }, [view]);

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
    // The browser recovery copy is written continuously, so only warn while a write is
    // pending or has failed. Otherwise closing the tab would nag on every visit.
    if (!project || hasDiskSave || recoveryState === 'saved') return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [project, hasDiskSave, recoveryState]);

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

  const doCreateBlank = useCallback(async (name: string) => {
    const next: Project = {
      id: crypto.randomUUID(), name, mainFile: 'main.tex',
      files: [{ path: 'main.tex', text: BLANK_TEX, mime: 'text/x-tex' }], createdAt: Date.now(), updatedAt: Date.now(),
    };
    await saveProject(next);
    openProject(next, 'visual');
    notify('New document created');
  }, [notify, openProject]);

  const doUseTemplate = useCallback(async (preset: Preset, name: string) => {
    try {
      const next = { ...(await loadPresetProject(preset)), name };
      await saveProject(next);
      setModal(null);
      openProject(next, 'source');
      notify(`${preset.name} added to your projects`);
    } catch (error) { notify(error instanceof Error ? error.message : 'Template could not be opened'); }
  }, [notify, openProject]);


  type Pending = { preset?: Preset } | null;
  const [pendingNew, setPendingNew] = useState<Pending>(null);
  const [newName, setNewName] = useState('');
  const createBlankProject = useCallback(() => { setPendingNew({}); setNewName('Untitled document'); setModal('name'); }, []);
  const useTemplate = useCallback(async (preset: Preset) => { setPendingNew({ preset }); setNewName(preset.name); setModal('name'); }, []);
  const confirmName = () => {
    const name = newName.trim().slice(0, 80) || (pendingNew?.preset?.name ?? 'Untitled document');
    const pending = pendingNew;
    setModal(null); setPendingNew(null);
    try { if (localStorage.getItem('scripta.tourAsked') !== '1') wantTour.current = true; } catch { /* storage blocked */ }
    if (pending?.preset) void doUseTemplate(pending.preset, name); else void doCreateBlank(name);
  };

  const doImport = useCallback(async (file: File, type: 'zip' | 'tex') => {
    try {
      const next = type === 'zip' ? await importZip(file) : await importTexFile(file);
      await saveProject(next);
      openProject(next, 'source');
      notify('Project imported');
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
      notify('Saved to your folder');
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
      work.current.work = 0; work.current.last = Date.now();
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
    work.current.work = 0; work.current.last = Date.now();
    notify('LaTeX source exported');
  }, [notify, project]);

  const WARN_KEY = 'scripta.hideLocalWarning';
  const [warnOpen, setWarnOpen] = useState(false);
  const [warnLeft, setWarnLeft] = useState(10);
  const [warnNever, setWarnNever] = useState(false);

  useEffect(() => {
    if (view !== 'workspace' || !project?.id) return;
    let hidden = false;
    try { hidden = localStorage.getItem(WARN_KEY) === '1'; } catch { /* storage blocked */ }
    if (!hidden) { setWarnLeft(10); setWarnNever(false); setWarnOpen(true); }
  }, [view, project?.id]);

  useEffect(() => {
    if (!warnOpen || warnLeft <= 0) return undefined;
    const t = window.setTimeout(() => setWarnLeft(left => left - 1), 1000);
    return () => window.clearTimeout(t);
  }, [warnOpen, warnLeft]);

  useEffect(() => {
    if (!warnOpen) return undefined;
    const block = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener('keydown', block, true);
    return () => window.removeEventListener('keydown', block, true);
  }, [warnOpen]);


  const textSize = (p: Project) => p.files.reduce((n, f) => n + (f.text?.length || 0), 0);
  useEffect(() => {
    if (project?.id) work.current = { id: project.id, total: textSize(project), work: 0, last: Date.now() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, project?.lastDiskSaveAt]);

  useEffect(() => {
    if (!project || view !== 'workspace' || work.current.id !== project.id) return;
    const w = work.current, total = textSize(project);
    if (total !== w.total) w.work += Math.max(Math.abs(total - w.total), 15);
    w.total = total;
    if (w.work >= 1200 && Date.now() - w.last >= 10 * 60 * 1000 && !warnOpen && remind === 'off') { setRemind('in'); w.work = 0; w.last = Date.now(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.updatedAt, project?.sourceUpdatedAt]);

  useEffect(() => {
    if (remind !== 'in' || remindHold) return undefined;
    const t = window.setTimeout(() => setRemind('out'), 10000);
    return () => window.clearTimeout(t);
  }, [remind, remindHold]);
  useEffect(() => {
    if (remind !== 'out') return undefined;
    const t = window.setTimeout(() => setRemind('off'), 380);
    return () => window.clearTimeout(t);
  }, [remind]);


  useEffect(() => {
    const file = (mode === 'visual' && project ? project.mainFile : activeFile?.path)?.split('/').pop();
    const busy = compileState === 'loading' || compileState === 'compiling';
    document.title = view === 'workspace' && project ? `${busy ? 'Building… ' : ''}${file ? `${file} · ` : ''}${project.name} · Scripta`
      : view === 'docs' ? 'Documentation · Scripta' : 'Scripta: LaTeX made simple';
  }, [view, project?.name, project?.mainFile, activeFile?.path, mode, compileState]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const cs = getComputedStyle(document.documentElement);
      const accent = cs.getPropertyValue('--accent').trim() || '#4f6ef7', ink = cs.getPropertyValue('--on-accent').trim() || '#ffffff';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${accent}"/><path d="M9 11h14M9 16h14M9 21h8" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/></svg>`;
      const link = document.querySelector<HTMLLinkElement>('link[rel=icon]') ?? document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
      link.type = 'image/svg+xml'; link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', cs.getPropertyValue('--bar').trim());
    });
    return () => cancelAnimationFrame(id);
  }, [preferences.accent, preferences.palette, preferences.theme]);

  const sendLatestToDiscord = async () => {
    if (!project || !compiledPdf) { notify('Compile first, then send.'); return; }
    notify('Sending to Discord…');
    const mainText = project.files.find(f => f.path === project.mainFile)?.text;
    const r = await sendToDiscord(preferences.discordWebhook, { project: project.name, pdf: compiledPdf, tex: mainText, texName: project.mainFile.split('/').pop() });
    notify(r.ok ? 'Backup sent to Discord' : r.message);
  };


  const tourSteps = useMemo<TourStep[]>(() => {
    const s: TourStep[] = [{ id: 'hi', title: 'Welcome to Scripta', body: 'This short tour shows the main parts of the editor. Use Next and Back at your own pace.' }];
    if (isMobile) {
      s.push({ id: 'nav', target: '.mobile-workspace-nav', title: 'Three views', body: 'Write is for typing, Preview shows your PDF, and LaTeX shows the code behind it.' });
      if (canVisual) s.push(
        { id: 'fmt', target: '.visual-toolbar', enter: () => { setMobilePanel('editor'); setMode('visual'); }, title: 'Format your text', body: 'Use these buttons for headings, bold, lists and equations.' },
        { id: 'design', target: '.design-button', title: 'Design', body: 'Change the look of the whole paper, and pick its colour. Your words stay the same.' });
      s.push(
        { id: 'build', target: '.compile-button', title: 'Build your PDF', body: 'Tap Compile to turn your writing into a PDF.' },
        { id: 'prev', target: '.preview-panel', enter: () => setMobilePanel('preview'), title: 'Your PDF', body: 'Your pages show up here. Use the zoom buttons to read closer.' },
        { id: 'code', target: '.monaco-wrap', enter: () => { setMode('source'); setMobilePanel('editor'); }, title: 'The LaTeX code', body: 'This is the code behind your paper. You can edit it directly.' },
        { id: 'save', target: '.save-button', title: 'Save', body: 'Save writes real files to a folder on your device. Your work is also autosaved in this browser.' });
    } else {
      s.push({ id: 'modes', target: '.view-toggle', title: 'Visual or LaTeX', body: 'Visual lets you write like in a normal document. LaTeX shows the code. You can switch any time and your text stays the same.' });
      if (canVisual) s.push(
        { id: 'fmt', target: '.visual-toolbar', enter: () => setMode('visual'), title: 'Format your text', body: 'Use these buttons for headings, bold, italic, lists, quotes and equations.' },
        { id: 'design', target: '.design-button', title: 'Design', body: 'Change the look of the whole paper, and pick the colour of headings and links. Your words stay the same.' });
      s.push(
        { id: 'code', target: '.monaco-wrap', enter: () => setMode('source'), title: 'The LaTeX code', body: 'This is the code behind your paper. Commands start with a backslash, and the colours help you read them.' },
        { id: 'files', target: '.file-sidebar', enter: () => setShowSidebar(true), title: 'Your files', body: 'Every file in the project is listed here. Add new ones, or import images and bibliographies.' },
        { id: 'build', target: '.compile-button', title: 'Build your PDF', body: 'Press Compile, or Ctrl and Enter, to turn your writing into a PDF.' },
        { id: 'prev', target: '.preview-panel', enter: () => setShowPreview(true), title: 'Your PDF', body: 'Your finished pages show up here. Use the buttons at the top to zoom or download.' },
        { id: 'save', target: '.save-button', title: 'Save and export', body: 'Save writes real files to a folder on your device. The ⋯ menu also downloads your .tex file or a ZIP.' },
        { id: 'more', target: '.more-button', title: 'More', body: 'Documentation, settings, this tour and the light or dark theme are all in this menu.' });
    }
    s.push({ id: 'end', title: 'You are all set', body: 'Download your .tex file now and then, because your work is stored in this browser only. Have fun writing.' });
    return s;
  }, [isMobile, canVisual]);

  const beginTour = () => {
    try { localStorage.setItem('scripta.tourAsked', '1'); } catch { /* storage blocked */ }
    setTourAsk(false);
    tourSnap.current = { mode, sidebar: showSidebar, preview: showPreview, panel: mobilePanel };
    setTourOpen(true);
  };
  const closeTour = () => {
    setTourOpen(false);
    const snap = tourSnap.current;
    if (snap) { setMode(snap.mode); setShowSidebar(snap.sidebar); setShowPreview(snap.preview); setMobilePanel(snap.panel); }
  };
  const declineTour = () => { try { localStorage.setItem('scripta.tourAsked', '1'); } catch { /* storage blocked */ } setTourAsk(false); };

  useEffect(() => {
    if (view !== 'workspace' || !project?.id || !wantTour.current) return undefined;
    const t = window.setTimeout(() => { if (wantTour.current) { wantTour.current = false; setTourAsk(true); } }, 900);
    return () => window.clearTimeout(t);
  }, [view, project?.id]);

  const closeWarning = () => {
    if (warnNever) { try { localStorage.setItem(WARN_KEY, '1'); } catch { /* storage blocked */ } }
    setWarnOpen(false);
  };

  const compile = useCallback(async (projectToBuild = project, force = false) => {
    if (!projectToBuild) return;
    const buildKey = `${projectToBuild.mainFile}|${preferences.engine}|${hash(projectToBuild.files.filter(f => f.text !== undefined && !f.path.startsWith('output/')).map(f => f.path + f.text).join('\u0001'))}`;
    if (!force && buildKey === lastBuildKey.current) { notify('Already up to date'); setMobilePanel('preview'); return; }
    const start = performance.now();
    const myBuild = ++buildId.current;
    setCompileState('loading');
    setCompileMessage('Preparing browser compiler');
    setCompileLog('');
    setShowBuildPanel(false);
    try {
      const result = await compileProject(projectToBuild, label => { setCompileMessage(label); if (/typesetting|compile|running/i.test(label)) setCompileState('compiling'); }, preferences.engine);
      if (myBuild !== buildId.current) return; // a newer build has started; ignore this result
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
        if (preferences.discordAuto && isDiscordWebhook(preferences.discordWebhook) && Date.now() - lastDiscord.current > 20000) {
          lastDiscord.current = Date.now();
          const mainText = projectToBuild.files.find(f => f.path === projectToBuild.mainFile)?.text;
          void sendToDiscord(preferences.discordWebhook, { project: projectToBuild.name, pdf: blob, tex: mainText, texName: projectToBuild.mainFile.split('/').pop() }).then(r => notify(r.ok ? 'Backup sent to Discord' : r.message));
        }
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
      if (myBuild !== buildId.current) return;
      setCompileDuration(Math.round(performance.now() - start));
      setCompileState('error');
      setCompileMessage('Compilation failed');
      setShowBuildPanel(true);
      setCompileLog(error instanceof Error ? error.message : 'The local LaTeX compiler could not be started.');
    }
  }, [project, preferences.engine, preferences.discordAuto, preferences.discordWebhook, notify]);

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

  const accentNow = getAccent(mainSource);
  const chooseColor = (hex: string) => { if (project) updateFileContent(project.mainFile, setAccent(mainSource, hex)); };

  const chooseStyle = (id: string) => {
    if (!project) return;
    if (!currentStyle(mainSource) && !window.confirm('This document has a custom design. Applying a style replaces its design settings (your text is kept). Continue?')) return;
    updateFileContent(project.mainFile, applyStyle(mainSource, id));
    setModal(null);
    notify(`Style changed to ${STYLES.find(x => x.id === id)?.name}`);
  };

  const addNewFile = () => { if (project) setFileDialog({ kind: 'new' }); };

  const createFile = (path: string) => {
    const text = path.endsWith('.tex') ? '% New LaTeX file\n\n' : '';
    setProject(current => current ? ({ ...current, files: [...current.files, { path, text, mime: mimeFromPath(path) }], updatedAt: Date.now(), sourceUpdatedAt: Date.now() }) : current);
    setActivePath(path);
    setOpenTabs(tabs => tabs.includes(path) ? tabs : [...tabs, path]);
    setFileDialog(null);
  };

  const renameFile = (from: string, to: string) => {
    setProject(current => current ? ({
      ...current,
      files: current.files.map(entry => entry.path === from ? { ...entry, path: to, mime: entry.mime || mimeFromPath(to) } : entry),
      mainFile: current.mainFile === from ? to : current.mainFile,
      updatedAt: Date.now(), sourceUpdatedAt: Date.now(),
    }) : current);
    setActivePath(current => current === from ? to : current);
    setOpenTabs(tabs => tabs.map(tab => tab === from ? to : tab));
    setFileDialog(null);
    notify('File renamed');
  };

  const deleteFile = (path: string) => {
    if (!project) return;
    const remaining = project.files.filter(entry => entry.path !== path);
    const nextMain = project.mainFile === path ? findMainFile(remaining) : project.mainFile;
    setProject({ ...project, files: remaining, mainFile: nextMain, updatedAt: Date.now(), sourceUpdatedAt: Date.now() });
    const tabs = openTabs.filter(tab => tab !== path);
    setOpenTabs(tabs.length ? tabs : [nextMain]);
    if (activePath === path) setActivePath(tabs.at(-1) || nextMain);
    setFileDialog(null);
    notify('File deleted');
  };

  const setMainFile = (path: string) => {
    setProject(current => current ? ({ ...current, mainFile: path, updatedAt: Date.now(), sourceUpdatedAt: Date.now() }) : current);
    notify(`${path} is now the main document`);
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

  const issues = useMemo<Issue[]>(() => {
    if (!project || !compileLog) return [];
    const parsed = parseLog(compileLog, project.files.map(f => f.path), project.mainFile)
      .map(issue => locateIssue(issue, project.files));
    if (compileState === 'error' && !parsed.some(i => i.severity === 'error')) {
      const first = compileLog.split('\n').find(l => l.trim());
      if (first) parsed.unshift({ severity: 'error', message: first.trim() });
    }
    return parsed;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compileLog, compileState, project?.id]);
  const errorCount = issues.filter(i => i.severity === 'error').length;
  const warningCount = issues.length - errorCount;

  // Mark problems in the editor gutter for whichever file is open.
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const marks = mode === 'source' ? issues.filter(i => i.file === activePath && i.line && i.line <= model.getLineCount()) : [];
    monaco.editor.setModelMarkers(model, 'scripta-build', marks.map(i => ({
      severity: i.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      message: i.message, startLineNumber: i.line!, endLineNumber: i.line!,
      startColumn: 1, endColumn: model.getLineMaxColumn(i.line!),
    })));
  }, [issues, activePath, mode, source]);

  const jumpToIssue = (issue: Issue) => {
    if (!issue.file || !issue.line) return;
    const { file, line } = issue;
    setMode('source');
    if (file !== activePath) chooseTab(file);
    else if (isMobile) setMobilePanel('editor');
    window.setTimeout(() => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.revealLineInCenter(line);
      editor.setPosition({ lineNumber: line, column: 1 });
      editor.focus();
    }, file !== activePath ? 220 : 30);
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
    notify('Project removed');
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

  const templateCategories = ['All', ...Array.from(new Set((catalog?.presets ?? []).map(p => p.category)))];
  const filteredPresets = useMemo(() => (catalog?.presets || []).filter(preset => {
    const q = templateSearch.toLowerCase().trim();
    return (templateCategory === 'All' || preset.category === templateCategory)
      && (!q || [preset.name, preset.subtitle, preset.category, preset.style].join(' ').toLowerCase().includes(q));
  }).sort((a, b) => Number(b.featured) - Number(a.featured) || (a.featuredOrder || 99) - (b.featuredOrder || 99)), [catalog, templateCategory, templateSearch]);

  const currentPdf = previewUrl;
  const isDarkTheme = preferences.theme === 'dark' || (preferences.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const openToolMenu = (kind: 'design' | 'more', el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setToolMenu(current => current?.kind === kind ? null : { kind, x: r.right, y: r.bottom + 6 });
  };
  const toggleTheme = () => setPreferences(current => ({ ...current, theme: isDarkTheme ? 'light' : 'dark' }));

  return <div className={`app-shell ${isDragging ? 'is-resizing' : ''}`}>
    {view !== 'workspace' && <header className="app-topbar">
      <button className="brand-lockup" onClick={() => project ? closeProject() : setView('home')} aria-label="Scripta home">
        <span className="brand-mark"><span /></span><span className="brand-word">scripta</span><span className="brand-dot">.</span>
      </button>
      <div className="topbar-center">
        {view === 'docs' ? <><span className="crumb-muted">Library</span><ChevronRight size={14} /><span className="crumb-current">Documentation</span></> : null}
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
          <div className="eyebrow hero-eyebrow"><span className="eyebrow-line" /> LATEX EDITOR</div>
          <h1>Write papers<br /><em>that look good.</em></h1>
          <p>Write in plain LaTeX or in a simple visual editor. Your PDF builds right in the browser.</p>
          <div className="hero-actions">
            <button className="primary-button" onClick={openNewDocumentDialog}><Plus size={17} /> New document</button>
            <button className="secondary-button" onClick={() => void openFolder()}><FolderOpen size={17} /> Open project folder</button>
          </div>
          <div className="hero-assurance"><ShieldCheck size={15} /> Your files stay on your device <span>·</span> No account needed</div>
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
          <div><div className="eyebrow">TEMPLATES</div><h2>Pick a starting point.</h2><p>Choose a template or open your own project.</p></div>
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
          {projects.length ? projects.slice(0, 8).map(item => <button className="recent-project" key={item.id} onClick={async () => { const latest = (await listProjects()).find(entry => entry.id === item.id); if (latest) openProject(latest); }}><span className="recent-file-icon"><FileText size={19} /></span><span className="recent-project-info"><b>{item.name}</b><small>{item.mainFile} · {new Date(item.updatedAt).toLocaleDateString()}</small></span><ChevronRight size={16} /></button>) : <div className="empty-state">Your projects will show up here.</div>}
        </div>}

        <div className="home-bottom-row reveal">
          <button className="import-card" onClick={() => importInput.current?.click()}><span className="import-icon"><Archive size={20} /></span><span><b>Import a LaTeX project</b><small>Import a ZIP from Overleaf or another editor.</small></span><ArrowRight size={17} /></button>
          <button className="import-card" onClick={() => texInput.current?.click()}><span className="import-icon"><FileCode2 size={20} /></span><span><b>Open a .tex file</b><small>Open a single .tex file.</small></span><ArrowRight size={17} /></button>
          <button className="import-card" onClick={() => setView('docs')}><span className="import-icon"><GraduationCap size={20} /></span><span><b>Learn as you write</b><small>Look up LaTeX commands.</small></span><ArrowRight size={17} /></button>
        </div>
      </section>
      <footer className="home-footer reveal"><span>© 2026 Scripta</span><span><ShieldCheck size={14} /> Everything stays on your device</span><span>Real LaTeX. Real PDFs.</span></footer>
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
          <button className="toolbar-icon-action" onClick={() => setShowSidebar(value => !value)} title="Toggle file explorer"><PanelLeft size={16} /></button>
          <button className="toolbar-icon-action" onClick={() => setShowPreview(value => !value)} title="Toggle PDF preview"><PanelRight size={16} /></button>
        </div>
        <div className="workspace-toolbar-actions">
          <div className={`save-status ${recoveryState === 'error' ? 'status-error' : ''}`} title={hasDiskSave ? 'Saved to your project folder' : 'Saved in this browser only. Use Save to write it to a folder.'}>
            {recoveryState === 'saving' ? <LoaderCircle className="spin" size={14} /> : hasDiskSave ? <Check size={14} /> : <Clock3 size={14} />}
            <span>{recoveryState === 'saving' ? 'Recovering…' : recoveryState === 'error' ? 'Recovery failed' : hasDiskSave ? 'Saved to disk' : 'Recovery saved'}</span>
          </div>
          {(canVisual || accentNow) && <button className="export-button design-button" aria-haspopup="menu" aria-expanded={toolMenu?.kind === 'design'} title="Style and colour" onClick={event => openToolMenu('design', event.currentTarget)}>
            <Palette size={15} /><span>Design</span>{accentNow && <i className="color-dot" style={{ background: `#${accentNow}` }} />}<ChevronDown size={13} /></button>}
          <button className="toolbar-icon-action more-button" aria-haspopup="menu" aria-expanded={toolMenu?.kind === 'more'} title="More" aria-label="More options" onClick={event => openToolMenu('more', event.currentTarget)}><MoreHorizontal size={17} /></button>
          <button className="save-button" onClick={() => void saveToFolder()}><Download size={15} /><span>Save</span></button>
          <button className={`compile-button ${compileState === 'compiling' || compileState === 'loading' ? 'busy' : ''}`} disabled={compileState === 'compiling' || compileState === 'loading'} onClick={() => void compile(project, true)}><span className="compile-play">{compileState === 'compiling' || compileState === 'loading' ? <LoaderCircle className="spin" size={14} /> : <span className="play-triangle" />}</span><span>Compile</span><kbd>Ctrl ↵</kbd></button>
        </div>
      </div>

      <div className={`compile-progress ${compileState === 'loading' || compileState === 'compiling' ? 'on' : ''}`} />
      <div className="workspace-panels">
        {showSidebar && <aside className="file-sidebar panel">
          <div className="panel-heading"><span>PROJECT</span><div className="panel-heading-actions"><button title="Add file" onClick={addNewFile}><FilePlus2 size={15} /></button><button title="Add assets" onClick={() => assetInput.current?.click()}><FolderPlus size={15} /></button><button title="Project settings" onClick={() => { setProjectRename(project.name); setMainFileChoice(project.mainFile); setModal('project'); }}><Settings size={14} /></button></div></div>
          <div className="project-root-row"><ChevronDown size={14} /><FolderOpen size={15} /><b>{project.name}</b></div>
          <FileTree files={project.files} activePath={activePath} mainFile={project.mainFile} iconFor={iconForPath} onOpen={chooseTab}
            onMenu={(path, rect) => setFileMenu(current => current?.path === path ? null : { path, x: rect.left, y: rect.bottom + 4 })} />
          <div className="sidebar-bottom"><button onClick={() => void saveToFolder()}><ShieldCheck size={15} /> Local project backup <span className={hasDiskSave ? 'ok' : 'warn'}>{hasDiskSave ? 'Synced' : 'Not saved'}</span></button><button onClick={() => setShowDocs(true)}><HelpCircle size={15} /> LaTeX reference</button></div>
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
              {mode === 'source' ? <><span className="language-chip">LaTeX</span><button onClick={() => setSearchOpen(value => !value)} title="Find in file"><Search size={14} /></button></> : <span className="visual-chip"><Sparkles size={13} /> VISUAL MODE</span>}
            </div>
          </div>
          {mode === 'source' ? <div className={`monaco-wrap ${fileSwitching ? 'file-switching' : ''}`}>
            {activeFile && isTextFile(activeFile) ? <Editor
              height="100%" language={activePath.endsWith('.tex') ? 'latex' : activePath.endsWith('.bib') ? 'plaintext' : activePath.endsWith('.json') ? 'json' : 'plaintext'}
              theme="scripta" beforeMount={defineThemes} value={source} onMount={onEditorMount}
              onChange={value => updateFileContent(activePath, value || '')}
              options={{ automaticLayout: true, lineNumbersMinChars: 3, lineDecorationsWidth: 10, minimap: { enabled: false }, fontSize: preferences.fontSize, fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", Consolas, monospace', fontLigatures: false, lineNumbers: 'on', roundedSelection: true, scrollBeyondLastLine: false, wordWrap: 'on', tabSize: 2, renderLineHighlight: 'line', cursorBlinking: 'smooth', cursorSmoothCaretAnimation: 'on', smoothScrolling: true, padding: { top: 16, bottom: 24 }, suggestOnTriggerCharacters: true, quickSuggestions: true, bracketPairColorization: { enabled: true }, folding: false, matchBrackets: 'always', glyphMargin: false, overviewRulerBorder: false }} /> : <div className="file-preview-placeholder"><File size={28} /><b>{activeFile?.path.split('/').pop() || 'No file selected'}</b><span>This file is part of the project. You can only edit text files here.</span>{activeFile?.binary && <button className="secondary-button compact" onClick={() => downloadBlob(new Blob([activeFile.binary!], { type: activeFile.mime || 'application/octet-stream' }), activeFile.path.split('/').pop() || 'file')}>Download file</button>}</div>}
            {searchOpen && <div className="editor-search"><Search size={14} /><input autoFocus value={searchTerm} placeholder="Find in current file" onChange={event => setSearchTerm(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && searchTerm) editorRef.current?.getAction('actions.find')?.run(); if (event.key === 'Escape') setSearchOpen(false); }} /><button onClick={() => { editorRef.current?.getAction('actions.find')?.run(); setSearchOpen(false); }}><ArrowRight size={14} /></button><button onClick={() => setSearchOpen(false)}><X size={14} /></button></div>}
          </div> : <>
            <VisualEditor source={mainSource} onChange={changeVisualTex} />
          </>}
          <div className="editor-statusbar"><span><span className="status-green-dot" /> {mode === 'visual' ? 'Visual mode' : 'LaTeX'} </span><span>{activeFile?.text?.split('\n').length || 0} lines</span><span>UTF-8</span><span>LF</span><span className="statusbar-spacer" /><span>{hasDiskSave ? 'Folder saved' : 'Browser recovery only'}</span></div>
          {showBuildPanel && <div className={`build-panel ${compileState}`}>
            <div className="build-panel-heading"><div><span className={`build-status-icon ${compileState}`}>{compileState === 'success' ? <CircleCheck size={15} /> : compileState === 'error' ? <CircleAlert size={15} /> : compileState === 'loading' || compileState === 'compiling' ? <LoaderCircle className="spin" size={15} /> : <Code2 size={15} />}</span><b>Build output</b><span className="build-status-label">{compileMessage}{issues.length > 0 ? ` · ${errorCount} error${errorCount === 1 ? '' : 's'}, ${warningCount} warning${warningCount === 1 ? '' : 's'}` : ''}</span></div><div><span className="build-duration">{compileDuration ? `${(compileDuration / 1000).toFixed(1)}s` : ''}</span><button onClick={() => setShowBuildPanel(false)} aria-label="Close build output"><X size={15} /></button></div></div>
            <div className="build-body">
              {issues.length > 0 && <ul className="issue-list" aria-label="Problems found in the build">
                {issues.map((issue, n) => {
                  const jumpable = Boolean(issue.file && issue.line);
                  const label = <><span className={`issue-dot ${issue.severity}`} aria-hidden="true">{issue.severity === 'error' ? <CircleAlert size={14} /> : <AlertTriangle size={14} />}</span>
                    <span className="issue-text"><b>{issue.message}</b>{issue.context && <code>{issue.context}</code>}</span>
                    {issue.file && <span className="issue-where">{issue.file}{issue.line ? `:${issue.line}` : ''}</span>}</>;
                  return <li key={n}>{jumpable
                    ? <button className="issue-row" onClick={() => jumpToIssue(issue)} title="Jump to this line">{label}</button>
                    : <div className="issue-row static">{label}</div>}</li>;
                })}
              </ul>}
              {issues.length > 0
                ? <details className="raw-log"><summary>Full build log</summary><pre>{compileLog}</pre></details>
                : <pre>{compileLog || (compileState === 'loading' || compileState === 'compiling' ? 'Getting the compiler ready. The first build can take a little longer.' : 'Compile to see errors and the log.')}</pre>}
            </div>
          </div>}
        </section>

        {showPreview && !isMobile && <div className="resize-handle" onPointerDown={event => beginDrag(event, 'right')} />}
        {showPreview && <aside className="preview-panel panel">
          <div className="preview-header"><div><span className="preview-header-dot" /><b>PDF PREVIEW</b><span className={`preview-state ${compileState}`}>{compileState === 'success' ? 'UP TO DATE' : compileState === 'error' ? 'BUILD ERROR' : compileState === 'loading' || compileState === 'compiling' ? 'COMPILING' : currentPdf ? 'LAST BUILD' : 'NOT BUILT YET'}</span></div><div className="preview-actions">{isDiscordWebhook(preferences.discordWebhook) && <button title="Send this PDF and .tex to Discord" aria-label="Send to Discord" disabled={!compiledPdf} onClick={() => void sendLatestToDiscord()}><Send size={15} /></button>}<button title="Zoom out" onClick={() => setZoom(value => Math.max(50, value - 10))}><span>−</span></button><span>{zoom}%</span><button title="Zoom in" onClick={() => setZoom(value => Math.min(180, value + 10))}><span>+</span></button><button title="Open PDF in new tab" disabled={!currentPdf} onClick={() => currentPdf && window.open(currentPdf, '_blank', 'noopener')}><ExternalLink size={14} /></button><button title="Download PDF" disabled={!compiledPdf && !previewFile?.binary} onClick={() => compiledPdf ? downloadBlob(compiledPdf, `${project.name}.pdf`) : previewFile?.binary && downloadBlob(new Blob([previewFile.binary], { type: 'application/pdf' }), previewFile.path)}><Download size={14} /></button></div></div>
          <div className="pdf-stage">
            {currentPdf ? <PdfViewer url={currentPdf} zoom={zoom} /> : <div className="pdf-empty"><div className="pdf-empty-icon"><FileText size={28} /></div><h3>Your PDF will show up here.</h3><p>Press Compile to build your PDF. You can keep writing while it builds.</p><button className="primary-button compact" onClick={() => void compile()}><span className="play-triangle" /> Compile document</button><span className="pdf-empty-meta">Builds in your browser</span></div>}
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

    {remind !== 'off' && <div className={`backup-toast ${remind === 'out' ? 'leaving' : ''}`} role="status" onMouseEnter={() => setRemindHold(true)} onMouseLeave={() => setRemindHold(false)}>
      <span className="backup-icon"><Download size={16} /></span>
      <div><b>Back up your work</b><p>You have written a lot since your last download. Save a copy in case your browser data gets cleared.</p>
        <div className="backup-actions"><button className="primary-button compact" onClick={() => { exportMainSource(); setRemind('out'); }}>Download .tex</button><button className="text-button" onClick={() => setRemind('out')}>Later</button></div></div>
      <i className="backup-bar" key={remindHold ? 'hold' : 'run'} style={{ animationPlayState: remindHold ? 'paused' : 'running' }} />
    </div>}

    {tourAsk && !warnOpen && !tourOpen && view === 'workspace' && <div className="overlay"><div className="simple-modal tour-ask">
      <span className="tour-ask-icon"><Compass size={24} /></span>
      <h2>Want a quick tour?</h2>
      <p>It takes about a minute. You move at your own pace with Next and Back, and you can skip any time. You can start it again later from Settings.</p>
      <div className="warn-actions"><button className="primary-button" onClick={beginTour}>Show me around</button><button className="secondary-button" onClick={declineTour}>Not now</button></div>
    </div></div>}
    {tourOpen && <Tour steps={tourSteps} onClose={closeTour} />}

    {warnOpen && <div className="warn-overlay" role="alertdialog" aria-modal="true" aria-labelledby="warn-title"><div className="warn-modal">
      <span className="warn-icon"><AlertTriangle size={26} /></span>
      <h2 id="warn-title">Your files live in this browser</h2>
      <p>Scripta saves your work on this device only. If you clear your cookies or site data, or delete or reset your browser, your documents are gone for good.</p>
      <p>To keep them safe, download your <b>.tex</b> file or a ZIP of the project every now and then. You can open it again later.</p>
      <div className="warn-actions"><button className="secondary-button" onClick={exportMainSource}><Download size={16} /> Download .tex</button><button className="secondary-button" onClick={() => void exportProject()}><Download size={16} /> Download ZIP</button></div>
      <div className="warn-progress" aria-hidden="true"><i /></div>
      <label className={`warn-check ${warnLeft > 0 ? 'off' : ''}`}><input type="checkbox" disabled={warnLeft > 0} checked={warnNever} onChange={e => setWarnNever(e.target.checked)} /> Don't show this again</label>
      <button className="primary-button warn-continue" disabled={warnLeft > 0} onClick={closeWarning}>{warnLeft > 0 ? `Please read this (${warnLeft})` : 'I understand'}</button>
    </div></div>}

    {modal === 'name' && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) { setModal(null); setPendingNew(null); } }}><div className="simple-modal name-modal">
      <div className="modal-titlebar"><div><div className="eyebrow">NEW DOCUMENT</div><h2>Name your document</h2><p>You can change it later in project settings.</p></div><button className="icon-button" onClick={() => { setModal(null); setPendingNew(null); }} aria-label="Close"><X size={18} /></button></div>
      <label className="field-label">Name<input autoFocus value={newName} maxLength={80} onFocus={event => event.target.select()} onChange={event => setNewName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') confirmName(); }} /></label>
      <div className="modal-footer"><span />{<div><button className="secondary-button compact" onClick={() => { setModal(null); setPendingNew(null); }}>Cancel</button><button className="primary-button compact" onClick={confirmName}>Create</button></div>}</div>
    </div></div>}

    {modal === 'color' && project && accentNow && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}><div className="simple-modal color-modal">
      <div className="modal-titlebar"><div><div className="eyebrow">PDF COLOUR</div><h2>Pick a colour</h2><p>Changes the headings and links. Compile to see it.</p></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={18} /></button></div>
      <div className="swatches">{['1F6F54', '2B4C7E', '1F3A5F', '7C2D3A', '8A5A12', '5B3F8C', '0F766E', '3F3F46'].map(c => <button key={c} className={`swatch ${accentNow === c.toLowerCase() ? 'active' : ''}`} style={{ background: `#${c}` }} aria-label={`#${c}`} onClick={() => chooseColor(c)}>{accentNow === c.toLowerCase() && <Check size={16} />}</button>)}</div>
      <label className="field-label">Custom colour<input type="color" value={`#${accentNow}`} onChange={event => chooseColor(event.target.value)} /></label>
    </div></div>}

    {modal === 'style' && project && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}><div className="simple-modal style-modal">
      <div className="modal-titlebar"><div><div className="eyebrow">DOCUMENT STYLE</div><h2>Pick a look</h2><p>Your words stay the same. Only the design changes.</p></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={18} /></button></div>
      <div className="style-grid">{STYLES.map(st => <button key={st.id} className={`style-card ${currentStyle(mainSource) === st.id ? 'active' : ''}`} onClick={() => chooseStyle(st.id)}>
        <span className={`style-swatch s-${st.id}`} style={{ '--c': st.color } as CSSProperties}><i /><b /><u /><u /><u /></span>
        <b>{st.name}</b><small>{st.desc}</small>{currentStyle(mainSource) === st.id && <span className="style-current"><Check size={12} /> Current</span>}</button>)}</div>
    </div></div>}

    {modal === 'new-document' && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}><div className="simple-modal new-document-modal">
      <div className="modal-titlebar"><div><div className="eyebrow">NEW DOCUMENT</div><h2>New document</h2><p>Start from a blank page or pick a template.</p></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close"><X size={18} /></button></div>
      <div className="new-document-choices">
        <button className="new-document-choice" onClick={() => { setModal(null); void createBlankProject(); }}><span className="new-document-choice-icon"><FilePlus2 size={21} /></span><b>Blank document</b><small>A blank page with a simple style.</small><span className="new-document-choice-action">Start blank <ArrowRight size={14} /></span></button>
        <button className="new-document-choice" onClick={() => { setModal(null); setHomeTab('templates'); setTemplateCategory('All'); window.requestAnimationFrame(() => document.getElementById('template-gallery')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }}><span className="new-document-choice-icon"><BookOpen size={21} /></span><b>Use a preset</b><small>Browse ready made documents.</small><span className="new-document-choice-action">Browse presets <ArrowRight size={14} /></span></button>
      </div>
      <div className="new-document-footer"><span>Every template is plain LaTeX you can edit.</span><button className="text-button" onClick={() => setModal(null)}>Cancel</button></div>
    </div></div>}

    {modal === 'preview' && previewPreset && <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}><div className="template-preview-modal">
      <div className="modal-titlebar"><div><div className="eyebrow">TEMPLATE PREVIEW</div><h2>{previewPreset.name}</h2><p>{previewPreset.subtitle} · {previewPreset.category} · {previewPreset.level}</p></div><button className="icon-button" onClick={() => setModal(null)}><X size={19} /></button></div>
      <div className="template-preview-body"><div className="template-preview-info"><img src={presetThumbnail(previewPreset)} alt={`${previewPreset.name} first page`} /><div className="preset-description">{previewPreset.style}</div><div className="preset-feature-list"><span><Check size={14} /> Editable .tex source</span><span><Check size={14} /> Included PDF reference</span><span><Check size={14} /> Standard LaTeX project</span></div></div><div className="template-pdf-frame"><PdfViewer url={presetPdfUrl(previewPreset)} zoom={100} /></div></div>
      <div className="modal-footer"><span><Info size={14} /> Previewing does not create a project.</span><div><button className="secondary-button compact" onClick={() => setModal(null)}>Close preview</button><button className="primary-button compact" onClick={() => void useTemplate(previewPreset)}>Use this template <ArrowRight size={15} /></button></div></div>
    </div></div>}

    {modal === 'settings' || showSettings ? <SettingsModal preferences={preferences} onChange={setPreferences} onTour={() => { setModal(null); setShowSettings(false); if (view === 'workspace' && project) beginTour(); else notify('Open a document to take the tour.'); }} onClose={() => { setModal(null); setShowSettings(false); }} /> : null}

    {modal === 'project' && project && <div className="overlay"><div className="simple-modal"><div className="modal-titlebar"><div><div className="eyebrow">PROJECT SETTINGS</div><h2>Project details</h2></div><button className="icon-button" onClick={() => setModal(null)}><X size={18} /></button></div><label className="field-label">Project name<input value={projectRename} onChange={event => setProjectRename(event.target.value)} /></label><label className="field-label">Main document<select value={mainFileChoice} onChange={event => setMainFileChoice(event.target.value)}>{project.files.filter(file => file.path.endsWith('.tex')).map(file => <option key={file.path} value={file.path}>{file.path}</option>)}</select></label><div className="project-settings-meta"><span>Files in project <b>{project.files.length}</b></span><span>Recovery copy <b>Local browser storage</b></span></div><div className="modal-footer"><button className="danger-text-button" onClick={() => void deleteCurrentProject()}>Delete local project</button><div><button className="secondary-button compact" onClick={() => setModal(null)}>Cancel</button><button className="primary-button compact" onClick={() => void saveProjectDetails()}>Save details</button></div></div></div></div>}

    {modal === 'leave' && project && <div className="overlay"><div className="simple-modal leave-modal"><div className="leave-icon"><ShieldCheck size={23} /></div><div className="eyebrow">NOT SAVED TO A FOLDER</div><h2>Save your work.</h2><p>“{project.name}” has a browser recovery copy, but its latest changes have not been written to a project folder. Save to a folder before leaving, or continue with the local recovery copy.</p><div className="leave-options"><button className="primary-button" onClick={() => void confirmClose('save')}><Download size={16} /> Save to folder & close</button><button className="secondary-button" onClick={() => void confirmClose('discard')}>Close, keep recovery copy</button><button className="text-button" onClick={() => setModal(null)}>Stay in document</button></div></div></div>}

    <input ref={importInput} type="file" accept=".zip,application/zip" hidden onChange={event => { const file = event.target.files?.[0]; if (file) void doImport(file, 'zip'); event.currentTarget.value = ''; }} />
    <input ref={texInput} type="file" accept=".tex,text/plain" hidden onChange={event => { const file = event.target.files?.[0]; if (file) void doImport(file, 'tex'); event.currentTarget.value = ''; }} />
    <input ref={assetInput} type="file" multiple hidden onChange={event => { void addAssets(event.target.files); event.currentTarget.value = ''; }} />

    {toolMenu && project && <PopupMenu x={toolMenu.x} y={toolMenu.y} right label={toolMenu.kind === 'design' ? 'Design' : 'More options'} onClose={() => setToolMenu(null)} items={toolMenu.kind === 'design'
      ? [
        ...(canVisual ? [{ label: 'Document style…', icon: <Palette size={15} />, onSelect: () => setModal('style') }] : []),
        ...(accentNow ? [{ label: 'Accent colour…', icon: <Paintbrush size={15} />, trailing: <i className="color-dot" style={{ background: `#${accentNow}` }} />, onSelect: () => setModal('color') }] : []),
      ] as MenuEntry[]
      : [
        { label: 'Save to folder', icon: <Download size={15} />, onSelect: () => void saveToFolder() },
        { label: 'Download .tex', icon: <FileCode2 size={15} />, onSelect: exportMainSource },
        { label: 'Download project ZIP', icon: <Archive size={15} />, onSelect: () => void exportProject() },
        'separator',
        { label: 'Documentation', icon: <BookOpen size={15} />, onSelect: () => setShowDocs(true) },
        { label: 'Take the tour', icon: <HelpCircle size={15} />, onSelect: beginTour },
        { label: 'Settings', icon: <Settings size={15} />, onSelect: () => setShowSettings(true) },
        'separator',
        { label: isDarkTheme ? 'Switch to light theme' : 'Switch to dark theme', icon: isDarkTheme ? <Sun size={15} /> : <Moon size={15} />, onSelect: toggleTheme },
      ] as MenuEntry[]} />}
    {fileMenu && project && <FileMenu x={fileMenu.x} y={fileMenu.y} path={fileMenu.path} isMain={fileMenu.path === project.mainFile} canBeMain={/\.tex$/i.test(fileMenu.path)}
      onClose={() => setFileMenu(null)}
      onRename={() => { setFileDialog({ kind: 'rename', path: fileMenu.path }); setFileMenu(null); }}
      onSetMain={() => { setMainFile(fileMenu.path); setFileMenu(null); }}
      onDelete={() => { setFileDialog({ kind: 'delete', path: fileMenu.path }); setFileMenu(null); }} />}
    {fileDialog && project && (fileDialog.kind === 'delete' && fileDialog.path
      ? <DeleteDialog path={fileDialog.path} onClose={() => setFileDialog(null)} onDelete={() => deleteFile(fileDialog.path!)}
          blockedReason={fileDialog.path === project.mainFile && !project.files.some(f => f.path !== fileDialog.path && /\.tex$/i.test(f.path)) ? 'This is the only .tex file in the project, so it can’t be deleted. Add another .tex file first.' : undefined} />
      : fileDialog.kind !== 'delete' && <PathDialog kind={fileDialog.kind} path={fileDialog.path} existing={project.files.map(f => f.path)} onClose={() => setFileDialog(null)}
          onSubmit={path => fileDialog.kind === 'new' ? createFile(path) : renameFile(fileDialog.path!, path)} />)}
    {toast && <div className="toast-message"><Check size={15} /> {toast}</div>}
  </div>;
}

function TemplateCard({ preset, compact = false, onPreview, onUse }: { preset: Preset; compact?: boolean; onPreview: () => void; onUse: () => void }) {
  return <article className={`template-card ${compact ? 'compact' : 'featured'} ${preset.featured ? 'is-featured' : ''}`}>
    <button className="template-thumb" onClick={onPreview} aria-label={`Preview ${preset.name}`}><img src={presetThumbnail(preset)} alt={`${preset.name} document preview`} loading="lazy" />{preset.featured && <span className="featured-pill"><Sparkles size={11} /> FEATURED</span>}<span className="thumb-preview-overlay"><Eye size={15} /> Preview PDF</span></button>
    <div className="template-card-content"><div className="template-card-meta"><span>{preset.category}</span><i />{preset.level}</div><h3>{preset.name}</h3><p>{preset.style}</p><div className="template-card-actions"><button className="text-action" onClick={onPreview}>Preview <ArrowRight size={14} /></button><button className="use-template-button" onClick={onUse}>Use template <ArrowRight size={14} /></button></div></div>
  </article>;
}

function SettingsModal({ preferences, onChange, onClose, onTour }: { preferences: EditorPreferences; onChange: (prefs: EditorPreferences) => void; onClose: () => void; onTour?: () => void }) {
  const [section, setSection] = useState('Appearance');
  const update = <K extends keyof EditorPreferences>(key: K, value: EditorPreferences[K]) => onChange({ ...preferences, [key]: value });
  return <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="settings-modal">
    <div className="modal-titlebar"><div><div className="eyebrow">PREFERENCES</div><h2>Settings</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div>
    <div className="settings-body"><nav className="settings-nav">{['Appearance', 'Editor', 'Compilation', 'Saving & recovery', 'Discord backup', 'Privacy'].map(item => <button className={section === item ? 'active' : ''} key={item} onClick={() => setSection(item)}>{item}</button>)}</nav>
      <div className="settings-content">
        {section === 'Appearance' && <><h3>Appearance</h3><p>Theme and colours.</p><label className="settings-row"><span><b>Application theme</b><small>Light or dark.</small></span><select value={preferences.theme} onChange={event => update('theme', event.target.value as EditorPreferences['theme'])}><option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option></select></label><label className="settings-row"><span><b>Colour palette</b><small>Background colours of the app.</small></span><select value={preferences.palette} onChange={event => update('palette', event.target.value as EditorPreferences['palette'])}><option value="graphite">Graphite</option><option value="midnight">Midnight</option><option value="forest">Forest</option><option value="ember">Ember</option></select></label><div className="settings-row"><span><b>Accent colour</b><small>Buttons and highlights. Auto follows the palette.</small></span><div className="accent-picks"><button className={`swatch sm ${!preferences.accent ? 'active' : ''}`} onClick={() => update('accent', '')}>Auto</button>{['4f6ef7', '3b82f6', '0e7490', '15803d', 'c2410c', 'be185d', '7c3aed', '52525b'].map(c => <button key={c} className={`swatch sm ${preferences.accent.toLowerCase() === `#${c}` ? 'active' : ''}`} style={{ background: `#${c}` }} aria-label={`#${c}`} onClick={() => update('accent', `#${c}`)} />)}<input type="color" value={preferences.accent || '#4f6ef7'} onChange={event => update('accent', event.target.value)} /></div></div>{onTour && <div className="settings-row"><span><b>App tour</b><small>A quick walk through the main features.</small></span><button className="secondary-button compact" onClick={onTour}>Take the tour</button></div>}</>}
        {section === 'Editor' && <><h3>Editor</h3><p>Code editor options.</p><label className="settings-row"><span><b>Editor font size</b><small>Text size in the code editor.</small></span><select value={preferences.fontSize} onChange={event => update('fontSize', Number(event.target.value))}>{[12, 13, 14, 15, 16, 17, 18].map(size => <option key={size} value={size}>{size}px</option>)}</select></label></>}
        {section === 'Compilation' && <><h3>Compilation</h3><p>Choose when your PDF builds.</p><label className="settings-row"><span><b>Automatic compilation</b><small>Build when you stop typing.</small></span><input type="checkbox" checked={preferences.autoCompile} onChange={event => update('autoCompile', event.target.checked)} /></label><label className="settings-row"><span><b>Build delay</b><small>How long to wait after you stop typing.</small></span><select value={preferences.autoCompileDelay} onChange={event => update('autoCompileDelay', Number(event.target.value))}><option value={800}>0.8 seconds</option><option value={1400}>1.4 seconds</option><option value={2200}>2.2 seconds</option><option value={3000}>3 seconds</option></select></label><label className="settings-row"><span><b>LaTeX engine</b><small>pdfLaTeX is fast and fine for most documents. Use XeLaTeX if you need fontspec or your own fonts.</small></span><select value={preferences.engine} onChange={event => update('engine', event.target.value as EditorPreferences['engine'])}><option value="auto">Auto detect</option><option value="pdflatex">pdfLaTeX</option><option value="xelatex">XeLaTeX</option></select></label><div className="settings-note"><Info size={15} /> The first build downloads the compiler and any missing packages. Your document is built in your browser.</div></>}
        {section === 'Saving & recovery' && <><h3>Saving & recovery</h3><p>Autosave and saving to a folder are two different things.</p><div className="settings-note"><ShieldCheck size={16} /> Your work is autosaved in this browser. Use Save to write real files to a folder, or export a ZIP.</div><div className="settings-note muted"><Info size={15} /> Clearing your browser data can delete autosaves. Save to a folder or export a ZIP as a backup.</div></>}
        {section === 'Discord backup' && <DiscordSettings preferences={preferences} onPatch={patch => onChange({ ...preferences, ...patch })} />}
        {section === 'Privacy' && <><h3>Privacy</h3><p>Your documents stay on your device.</p><div className="privacy-list"><span><Check size={15} /> No account needed.</span><span><Check size={15} /> Your document is built in your browser.</span><span><Check size={15} /> Autosaves stay in this browser.</span><span><Info size={15} /> The compiler and TeX packages are downloaded once. Your document is never sent anywhere, unless you turn on Discord backup.</span></div></>}
      </div>
    </div>
    <div className="modal-footer"><span>Preferences are saved in this browser.</span><button className="primary-button compact" onClick={onClose}>Done</button></div>
  </div></div>;
}

export default App;

function DiscordSettings({ preferences, onPatch }: { preferences: EditorPreferences; onPatch: (patch: Partial<EditorPreferences>) => void }) {
  const [status, setStatus] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const hook = preferences.discordWebhook;
  const valid = isDiscordWebhook(hook);
  const test = async () => {
    setBusy(true); setStatus(null);
    const r = await sendToDiscord(hook, { project: 'Scripta', note: 'Test message from Scripta. Your PDF and .tex backups will show up here.' });
    setStatus({ text: r.ok ? 'Test message sent. Check your Discord channel.' : r.message, bad: !r.ok });
    setBusy(false);
  };
  return <>
    <h3>Discord backup</h3>
    <p>Send each new PDF and your .tex file to a Discord channel, so you always have a copy.</p>
    <b>Webhook link</b>
    <input className="hook-input" type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://discord.com/api/webhooks/..." value={hook} onChange={event => { setStatus(null); onPatch({ discordWebhook: event.target.value.trim() }); }} />
    {hook && !valid && <div className="hook-msg bad">This does not look like a Discord webhook link.</div>}
    {status && <div className={`hook-msg ${status.bad ? 'bad' : ''}`}>{status.text}</div>}
    <div className="hook-row">
      <button className="primary-button compact" disabled={!valid || busy} onClick={() => void test()}>{busy ? 'Sending…' : 'Send test message'}</button>
      {hook && <button className="secondary-button compact" onClick={() => { onPatch({ discordWebhook: '' }); setStatus(null); }}>Remove</button>}
    </div>
    <label className="settings-row"><span><b>Send after every build</b><small>Off means you send by hand with the Discord button above the preview.</small></span><input type="checkbox" checked={preferences.discordAuto} onChange={event => onPatch({ discordAuto: event.target.checked })} /></label>
    <div className="settings-note"><Info size={16} /> In Discord open your channel, then Edit Channel, Integrations, Webhooks, New Webhook, and copy the link. Anyone with this link can post to your channel, so keep it private. When this is on, your PDF and .tex file are uploaded to Discord.</div>
  </>;
}
