// package.json "imports": node reads node_modules, the relay Worker imports each file as a module.
import { termFiles } from "#term-assets";

// Static files of the terminal under /term/<name>: the engines (ghostty-web, xterm.js fallback) and JetBrains Mono.
// Served with a long cache by the hub and the relay Worker; the page itself stays small and no-store.
const types: Record<string, string> = { js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", woff2: "font/woff2" };
export function termAsset(path: string): { body: string | Uint8Array<ArrayBuffer>; type: string } | undefined {
	const name = /^\/term\/([\w.-]+)$/.exec(path)?.[1];
	const body = name ? (termFiles as Record<string, string | Uint8Array<ArrayBuffer>>)[name] : undefined;
	return body === undefined ? undefined : { body, type: types[name!.split(".").pop()!] ?? "application/octet-stream" };
}
