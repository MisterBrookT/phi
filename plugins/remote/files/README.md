# remote/files

Mac files on the phone: path checks, folder lists, editing, uploads (remote-files), album thumbnails (remote-thumb).
Previews live in ../preview/.

## How it is built

Files: `remote-files.ts`, `remote-thumb.ts`.

## Ownership

- **Writes:** thumb cache only.
- **Check:** tests/remote/files/remote-files.test.mjs.
