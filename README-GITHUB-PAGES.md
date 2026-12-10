# Scripta — GitHub Pages deployment

This archive contains the **contents of the repository root** (there is no enclosing `scripta-studio/` directory). It includes the source app, all bundled templates and previews, and the GitHub Actions deployment workflow at `.github/workflows/deploy.yml`.

## Important: do not upload this ZIP file as a ZIP to GitHub

1. Extract this archive on your computer.
2. Open the extracted folder and select **all its contents**, including the hidden `.github` folder.
3. Upload those contents to the **root of your GitHub repository**. The repository root must contain `index.html`, `package.json`, `src/`, `public/`, `vite.config.ts`, and `.github/workflows/deploy.yml` directly.
4. Commit to the `main` branch.
5. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. Do not select “Deploy from a branch”.
6. Open the **Actions** tab. Wait for “Deploy Scripta to GitHub Pages” to finish successfully, then open the Pages URL.

The deployed page should load a built bundle under `/assets/...`. It should **not** show `/src/main.tsx` in the page source. If you still see a blank page, open the Actions run and inspect the failed step; also check that `.github/workflows/deploy.yml` is at the repository root, not inside another folder. The workflow has already been used successfully for this repository.

## Local development

Requires Node.js 20.19+ (Node.js 22 recommended).

```bash
npm install
npm run dev
```

## Notes

- The GitHub Actions workflow detects the repository name and configures Vite's base path automatically for a project Pages site (for example, `https://OWNER.github.io/REPOSITORY/`).
- The compiler uses a browser-based WebAssembly engine. The first compilation may need an internet connection to obtain compiler resources. Offline operation depends on previously cached resources and browser support.
- GitHub Pages only hosts the static application. User projects and recovery data remain in the browser/local files; Pages does not store them.
