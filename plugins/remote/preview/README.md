# remote/preview

File and link preview, one place. `core.ts` turns a path or url into a kind and its handler, with a version (mtime + size) for the phone's cache and range pieces; `shared.ts` holds the types and tools; `kinds/` has one file per kind.
A big HTML page is bundled in a process of its own (`kinds/web-build.ts`), its large pictures left out (`kinds/web-pics.ts`).
Office files need LibreOffice and Poppler on the Mac.

## Ownership

- **Writes:** only temp dirs; a downloaded PDF is reused from there.
- **Check:** tests/remote/preview/, tests/remote/files/flow-file-preview-formats.test.mjs.
