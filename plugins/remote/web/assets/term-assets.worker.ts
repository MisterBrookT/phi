// The relay Worker has no file system: each asset is a module (wrangler rules Text for *.cjs/*.js/*.css, Data for *.woff2).
// @ts-expect-error text module
import ghostty from "../../../../node_modules/@zerodice0/ghostty-web/dist/ghostty-web.umd.cjs";
// @ts-expect-error text module
import xterm from "../../../../node_modules/@xterm/xterm/lib/xterm.js";
// @ts-expect-error text module
import fit from "../../../../node_modules/@xterm/addon-fit/lib/addon-fit.js";
// @ts-expect-error text module
import links from "../../../../node_modules/@xterm/addon-web-links/lib/addon-web-links.js";
// @ts-expect-error text module
import image from "../../../../node_modules/@xterm/addon-image/lib/addon-image.js";
// @ts-expect-error text module
import css from "../../../../node_modules/@xterm/xterm/css/xterm.css";
// @ts-expect-error text module
import ninja from "./vendor/ninja-keys.js";
// @ts-expect-error text module
import pdf from "./vendor/pdfjs/pdf.min.mjs";
// @ts-expect-error text module
import pdfWorker from "./vendor/pdfjs/pdf.worker.min.mjs";
// @ts-expect-error data module
import mono from "../../../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2";
// @ts-expect-error data module
import bold from "../../../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2";

export const termFiles: Record<string, string | Uint8Array> = { "ghostty.js": ghostty, "xterm.js": xterm, "xterm-fit.js": fit, "xterm-links.js": links, "xterm-image.js": image, "xterm.css": css, "ninja-keys.js": ninja, "pdf-6.4.299.mjs": pdf, "pdf.worker-6.4.299.mjs": pdfWorker, "mono.woff2": new Uint8Array(mono), "mono-bold.woff2": new Uint8Array(bold) };
