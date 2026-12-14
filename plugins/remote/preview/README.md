# remote/preview

File and link preview, one place. core.ts: path or url -> kind -> handler, version (mtime + size) for the phone cache,
1 MB range pieces (`/api/sessions/:id/preview?what=info|quick|full|bytes`). shared.ts: types, pieces, memo, tools, screenshots.
kinds/: media (ffmpeg poster; streamed by the service worker, features/files/preview-sw.ts), image (sips), doc (Quick Look
first page; PDF/pptx pages via LibreOffice + Poppler, Word via textutil, sheets via LibreOffice), text, web (HTML bundle +
screenshot), link (screenshot; then a paper's PDF, the live page in a frame, or a reader view via kinds/reader.ts: Readability on linkedom, images inlined; Safari last), file (Quick Look).

## How it is built

Files: `core.ts`, `kinds/`, `shared.ts`.

## Ownership

- **Writes:** nothing on disk beyond temp dirs; in-memory memo only.
- **Check:** tests/remote/preview/, tests/remote/files/flow-file-preview-formats.test.mjs.
