// Pi's packages for native modules. Pi gives an extension its packages from memory (its bundle), but only to files its own
// loader (jiti) runs: a plugin part loaded with require (core/installed.ts) or a package that is a native module
// (pi-subagents) read a second copy from disk, ~1,700 files per start (tools 2026-12-24: 15-58 s on a Mac short of memory).
// This extension comes first in package.json, so the hook is there before any of those load.
import * as agentCore from "@earendil-works/pi-agent-core";
import * as ai from "@earendil-works/pi-ai";
import * as codingAgent from "@earendil-works/pi-coding-agent";
import * as tui from "@earendil-works/pi-tui";
import { registerHooks } from "node:module";
import * as typebox from "typebox";
import * as compile from "typebox/compile";
import * as value from "typebox/value";

type Module = Record<string, unknown>;
const modules: Record<string, Module> = {
	"@earendil-works/pi-agent-core": agentCore, "@earendil-works/pi-ai": ai, "@earendil-works/pi-coding-agent": codingAgent,
	"@earendil-works/pi-tui": tui, typebox, "typebox/compile": compile, "typebox/value": value,
};
const scheme = "phi-pi:";
const shared = globalThis as { __phiPiModules?: { modules: typeof modules; hooks: { deregister(): void } } };

/** An ES module whose exports are those of the module in memory. */
const source = (name: string) => [
	`const m = globalThis.__phiPiModules.modules[${JSON.stringify(name)}];`,
	...Object.keys(modules[name]!).filter(k => k !== "default").map((k, i) => `const v${i} = m[${JSON.stringify(k)}]; export { v${i} as ${JSON.stringify(k)} };`),
	"export default m.default;",
].join("\n");

export default function piModules() {
	shared.__phiPiModules?.hooks.deregister(); // a reload brings a new copy of this file
	shared.__phiPiModules = { modules, hooks: registerHooks({
		resolve: (name, context, next) => Object.hasOwn(modules, name) ? { url: scheme + name, format: "module", shortCircuit: true } : next(name, context),
		load: (url, context, next) => url.startsWith(scheme) ? { format: "module", source: source(url.slice(scheme.length)), shortCircuit: true } : next(url, context),
	}) };
}
