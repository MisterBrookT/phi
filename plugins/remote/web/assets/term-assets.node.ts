import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Mac / tests: the terminal engines and the font, read from node_modules on first request: every Pi loads this module
// through the relay agent, so reading them at load slowed each start (tests/remote/flow-startup-imports.test.mjs).
// The relay Worker imports the same files as text / data (term-assets.worker.ts, wrangler rules in slot/wrangler.*.jsonc).
const require = createRequire(import.meta.url);
const file = (spec: string) => readFileSync(require.resolve(spec));
const readers: Record<string, () => string | Uint8Array> = {
	"ghostty.js": () => file("@zerodice0/ghostty-web").toString("utf8"),
	"xterm.js": () => file("@xterm/xterm/lib/xterm.js").toString("utf8"),
	"xterm-fit.js": () => file("@xterm/addon-fit/lib/addon-fit.js").toString("utf8"),
	"xterm-links.js": () => file("@xterm/addon-web-links/lib/addon-web-links.js").toString("utf8"),
	"xterm-image.js": () => file("@xterm/addon-image/lib/addon-image.js").toString("utf8"),
	"xterm.css": () => file("@xterm/xterm/css/xterm.css").toString("utf8"),
	// The command palette (core/js/16-palette.ts): ninja-keys, vendored as one bundle (header: version and rebuild command).
	"ninja-keys.js": () => readFileSync(new URL("./vendor/ninja-keys.js", import.meta.url), "utf8"),
	"mono.woff2": () => new Uint8Array(file("@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2")),
	"mono-bold.woff2": () => new Uint8Array(file("@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2")),
};

const cache: Record<string, string | Uint8Array> = {};
export const termFiles: Record<string, string | Uint8Array> = Object.defineProperties({}, Object.fromEntries(Object.entries(readers).map(([name, read]) =>
	[name, { enumerable: true, get: () => cache[name] ??= read() }])));
