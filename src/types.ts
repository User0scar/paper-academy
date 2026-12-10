export type ProjectFile = {
  path: string;
  text?: string;
  binary?: ArrayBuffer;
  mime?: string;
};

export type Project = {
  id: string;
  name: string;
  mainFile: string;
  files: ProjectFile[];
  templateId?: string;
  visualHtml?: string;
  visualDraftFile?: string;
  directoryHandle?: FileSystemDirectoryHandle;
  createdAt: number;
  updatedAt: number;
  sourceUpdatedAt?: number;
  lastDiskSaveAt?: number;
};

export type Preset = {
  id: string;
  folder: string;
  name: string;
  subtitle: string;
  category: string;
  level: string;
  style: string;
  files: string[];
  featured: boolean;
  featuredOrder?: number;
  collectionRole: string;
};

export type PresetCatalog = {
  collection: string;
  version: number;
  description: string;
  presets: Preset[];
};

export type CompileState = 'idle' | 'loading' | 'compiling' | 'success' | 'error';

export type SavedProjectSummary = Pick<Project, 'id' | 'name' | 'mainFile' | 'templateId' | 'updatedAt' | 'lastDiskSaveAt'>;

export type EditorPreferences = {
  theme: 'light' | 'dark' | 'system';
  editorTheme: 'vs' | 'vs-dark';
  fontSize: number;
  autoCompile: boolean;
  autoCompileDelay: number;
  engine: 'auto' | 'pdflatex' | 'xelatex';
  previewZoom: number;
  accent: string;
};

export const DEFAULT_PREFERENCES: EditorPreferences = {
  theme: 'light',
  editorTheme: 'vs',
  fontSize: 14,
  autoCompile: false,
  autoCompileDelay: 1400,
  engine: 'pdflatex',
  previewZoom: 100,
  accent: '#2c7771',
};
