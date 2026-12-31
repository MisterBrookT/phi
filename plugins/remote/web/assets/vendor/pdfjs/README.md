# pdf.js 6.4.299 (Apache-2.0), not edited

Draws PDFs on the device (`plugins/remote/web/features/files/js/33b-pdf.ts`). Only the parts phi uses, 4.6 MB of the package's 35:
the legacy build (older Safari), the tables for Chinese, Japanese and Korean text (`cmaps`), the fonts a PDF may leave out
(`standard_fonts`) and the decoders for scans (`wasm`: JBIG2 and JPEG 2000). The two scripts are served as `/term/pdf-6.4.299.mjs` and
`/term/pdf.worker-6.4.299.mjs`; the rest comes from the Mac when a PDF asks for it.

Update: `npm pack pdfjs-dist@<version>`, copy the same files, put the new version in both asset modules and `33b-pdf.ts`.
