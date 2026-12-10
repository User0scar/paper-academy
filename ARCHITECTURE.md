# Architecture and implementation notes

## Data model

A project is a list of path-addressed files plus a main `.tex` path. Text files use UTF-8 strings; binary assets use `ArrayBuffer`. The model is intentionally compatible with a normal folder tree and ZIP archive rather than a proprietary document container.

## Persistence layers

1. IndexedDB stores a browser recovery copy and settings.
2. A `FileSystemDirectoryHandle`, when supported and granted by the user, writes actual project files to a chosen local folder.
3. ZIP export is the portable fallback and interchange format.

These layers have separate status indicators so recovery snapshots are never described as disk saves.

## Compilation flow

`App.tsx` calls `compileProject()` in `compiler.ts`. That adapter resolves the Siglum runtime, initialises its worker, passes the main source and safe relative project files as `additionalFiles`, then returns the engine's success/failure result and PDF bytes. The engine is lazily loaded and cached as a singleton for the page lifetime.

## Source of truth

The standard `.tex` file is authoritative. Visual mode only edits a conservative subset of basic document structures. On unsupported source the interface blocks round-tripping and offers a new draft file instead of flattening or deleting the original constructs.

## Template workflow

The gallery reads `public/presets/templates.json`. Preview loads the supplied PDF without creating a project. Use Template creates a new in-browser project record by reading the supplied source and PDF; it does not modify the bundled preset directory.
