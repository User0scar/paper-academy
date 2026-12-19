# Scripta: Local-first LaTeX Studio

Scripta is a browser-based document workspace built around ordinary LaTeX project files. It includes a three-panel editor, a Word-like visual mode for supported simple documents, a full source editor, local project storage, PDF preview, documentation and the supplied nine-template collection.

## Deploy to GitHub Pages

This project is configured for GitHub Pages. You do not need to upload a separate `dist` folder or install anything on a server.

1. Extract this ZIP. Keep all the files together (including the hidden `.github` folder).
2. Create an empty GitHub repository. The default branch should be named `main`.
3. From a terminal opened inside the extracted folder, run the commands below (replace the URL with your repository URL):

   ```bash
   git init
   git branch -M main
   git add .
   git commit -m "Initial Scripta release"
   git remote add origin https://github.com/USERNAME/REPOSITORY.git
   git push -u origin main
   ```

   This includes the hidden `.github/workflows/deploy.yml` file, which is essential for deployment. Alternatively, use GitHub Desktop to publish the entire extracted folder.
4. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
5. Push/commit to `main`, or run **Actions → Deploy Scripta to GitHub Pages → Run workflow**.
6. When the workflow finishes, open the Pages URL shown in the deployment job.

The workflow installs the exact top-level dependency versions listed in `package.json`, builds the static site and deploys `dist/`. Vite automatically uses `/<repository-name>/` for a normal project Pages site and `/` for a `username.github.io` repository. The template catalogue, PDF previews, service worker and compiled assets all use the configured base path. The workflow uses `npm ci`, so builds are reproducible from `package-lock.json`; no local `node_modules` folder is needed in this ZIP.

### Custom domain or a non-standard deployment path

For a custom domain serving the site from the domain root, set a repository Actions variable named `VITE_BASE_PATH` to `/`. For a subdirectory deployment, set it to the full path with both leading and trailing slashes, for example `/docs/`. Leave it unset for normal GitHub Pages deployments.

## Run locally

Requirements: Node.js 20.19+ and npm.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Create a production build locally with `npm run build`, then preview it with `npm run preview`.

## What is included

- **Nine supplied presets** with their actual `.tex`, `.pdf`, README and rendered first-page thumbnail. The Argument and Disputatio are featured first.
- **Real browser-side LaTeX compilation** through `@siglum/engine` (TeX Live/WebAssembly). The source is compiled in a browser worker; it is not sent to a compilation server.
- **Bundled Monaco source editor** with LaTeX tokenisation, snippets/autocomplete, line numbers, folding, bracket matching, search and keyboard shortcuts. The editor bundle is not fetched from a CDN.
- **PDF preview** for supplied preset PDFs and newly compiled output.
- **Project workspace** with multiple source/assets, file creation, rename/delete, main-file selection, ZIP import/export and PDF download.
- **Local-first persistence** using IndexedDB for recovery snapshots, and the File System Access API for opening and writing real project folders where supported.
- **Responsive layouts** for desktop, tablet and mobile.
- **LaTeX knowledge centre** covering fundamentals, formatting, structure, lists, mathematics, tables/figures, citations, advanced features and common errors.
- **Appearance/editor/compiler preferences** stored locally, plus a service worker for caching the app shell and preset assets.

## Recent usability and compiler updates

- A one-click Light/Dark switch is available in the global header. Dark mode now uses neutral charcoal/blue-grey surfaces instead of green-tinted backgrounds.
- The workspace's Scripta breadcrumb header can be collapsed on desktop and restored with a small floating control.
- File tabs and editor content animate when files are opened and closed. Animations respect `prefers-reduced-motion`.
- New document asks whether to start blank or browse the preset gallery.
- New installations default to pdfLaTeX. If Auto selects XeLaTeX and the hosted runtime reports a missing `xelatex.fmt`, Scripta retries with pdfLaTeX and reports that fallback in the build log. Explicit XeLaTeX selection remains available for projects that need it.

## What's new in v14

- **Darker theme.** The default dark palette (and the Midnight, Forest and Ember variants) is deeper and calmer. Muted text and code comments were raised to 5.6:1 and 5.4:1 contrast (they were 4.1:1 and 4.2:1).
- **Cleaner toolbar.** Style and Colour now live in one **Design** menu; downloads, documentation, settings, the tour and the theme switch live in a **⋯** menu. The bar keeps only the mode switch, panel toggles, Save and Compile.
- **A real file tree.** Folders nest and collapse, compiled output is tucked into a muted folder, and the main document carries a small “main” tag.
- **Clearer save state.** “Not saved” shows in amber in the sidebar.
- **Reduced motion.** Animations are minimised for people who ask their system for less motion.

## What's new in v13

- **Clickable build problems.** Errors and warnings from the TeX log are listed above the raw log; click one to jump to its line. Problems are also marked in the editor gutter.
- **Proper file menu.** The file tree's ⋯ button opens a keyboard-accessible menu (Rename, Set as main document, Delete) with validated paths and no more `prompt()` dialogs. Adding a file uses the same dialog.
- **Updates reach returning visitors.** The service worker is now network-first for the page and template list, so a new deploy appears on the next visit instead of being masked by the cache.
- **Safer builds.** Compiles are queued (never overlap), stale results are ignored, and fonts (`.ttf/.otf`) and `.bbl` files are passed to the compiler.
- **Fewer false alarms.** The "leave site?" prompt only appears while the recovery copy is being written or has failed.
- **Discord backup is opt-in.** Automatic Discord upload now defaults to off (existing saved preferences are respected).

## Important saving distinction

Scripta automatically saves a recovery snapshot in this browser's IndexedDB. That protects against an accidental refresh while the browser data remains available, but it is **not the same as saving normal project files to disk**. Use **Save** to choose a project folder and write the files there. In browsers without the File System Access API, Save downloads a ZIP archive instead. Exported projects remain standard `.tex`, `.bib`, image and other files.

## LaTeX compiler and GitHub Pages notes

The compiler is loaded lazily when the user compiles. The first run may download a WebAssembly engine, format/font bundles and packages that are not already cached. Those assets are cached by the runtime for later use; a first-time compile therefore needs an internet connection. Once the relevant runtime assets and packages are cached, compilation can work offline.

The compiler supports pdfLaTeX and XeLaTeX. GitHub Pages does not provide configurable COOP/COEP response headers, so it cannot enable the browser's cross-origin-isolated `SharedArrayBuffer` fast path through Pages settings. The selected Siglum engine documents `SharedArrayBuffer` as optional and supports browsers without it by loading complete bundles; compilation is therefore designed to use that compatibility path on GitHub Pages. Compilation still depends on the browser having enough memory (the engine documentation estimates approximately 512 MB for compilation) and on the runtime/package hosts being reachable for first-time downloads.

For bibliography workflows, the current Siglum engine automatically handles BibTeX; Biber is not bundled, so use `biblatex` with `backend=bibtex` or provide a prebuilt `.bbl`.

## Visual editing compatibility

Visual mode supports headings, paragraphs, bold/italic/underline, code, lists, quotes and simple inline equations. The visual-to-LaTeX converter is deliberately conservative. If an imported source contains custom environments, macros, figures, references or other constructs it cannot round-trip safely, Scripta keeps Visual disabled for that project and offers a separate visual draft. The original source is not rewritten or stripped. Advanced LaTeX mode remains the authoritative source.

## Current scope / limitations

This is a functional first implementation, not a claim that every item in the full product brief is finished. In particular:

- Full bidirectional WYSIWYG editing for arbitrary LaTeX is not implemented; unsupported source stays in code mode.
- Spellchecking is browser-native in the visual writing surface. Dedicated grammar/style suggestion workflows are not included yet.
- Folder synchronisation writes/updates current project files but does not delete unrelated extra files already present in the chosen folder.
- Browser PDF viewing is provided by the browser's built-in PDF viewer inside an iframe; page navigation and print controls depend on that viewer.
- ZIP import has a per-file size guard for folder reads; unusually large imports may need to be split.

## Project layout

```text
.github/workflows/deploy.yml  GitHub Pages build/deploy workflow
public/presets/               All nine preset source/PDF/thumbnail files
public/sw.js                  Base-path-aware service worker
src/App.tsx                   Main application and workspace shell
src/compiler.ts               Siglum WebAssembly adapter
src/files.ts                  ZIP / File System Access import and export
src/store.ts                  IndexedDB recovery and preferences
src/templates.ts              Preset loader (base-path aware)
src/latex.ts                   Safe visual-mode conversion helpers
src/docs.ts                    LaTeX reference content
src/VisualEditor.tsx           Beginner visual editor
src/Documentation.tsx          Searchable documentation UI
src/styles.css                 Responsive design system
```

## Privacy and network behaviour

There are no user accounts or document database. Source files, editor state, preferences and recovery snapshots stay in the local browser unless the user chooses to export or save them. The compiler downloads its runtime and missing package assets from its configured public runtime/package hosts; document source is compiled in a local WebAssembly worker.

## Primary technical references

- Siglum engine usage and hosting: https://github.com/SiglumProject/siglum/blob/main/docs/usage.md
- GitHub Pages with GitHub Actions: https://docs.github.com/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages
- Monaco Editor: https://github.com/microsoft/monaco-editor
- File System Access API: https://developer.mozilla.org/docs/Web/API/File_System_Access_API
