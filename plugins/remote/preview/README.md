# remote/preview

File and link preview, one place. core.ts: path or url -> kind -> handler, version (mtime + size) for the phone cache,
1 MB range pieces (`/api/sessions/:id/preview?what=info|quick|full|bytes`). shared.ts: types, pieces, memo, tools, screenshots.
kinds/: media (ffmpeg poster; streamed by the service worker, features/files/preview-sw.ts), image (sips), doc (Quick Look
first page; PDF/pptx pages via LibreOffice + Poppler, Word via textutil, Excel sheets via Quick Look (LibreOffice when it would cut a sheet), other sheets via LibreOffice), text, web (HTML bundle +
screenshot), link (screenshot; then a paper's PDF, the live page in a frame, or a reader view via kinds/reader.ts: Readability on linkedom, images inlined; Safari last), file (Quick Look).

## Ownership

- **Writes:** only temp dirs; a downloaded PDF is reused from there.
- **Check:** tests/remote/preview/, tests/remote/files/flow-file-preview-formats.test.mjs.
