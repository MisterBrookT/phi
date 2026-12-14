// Child of flow-plugin-never-kills-pi.test.mjs: load every installed plugin (base + PHI_PACKAGES roots) with a fake
// pi, fire every event handler, command and tool with garbage input, and print what reached the process level.
// Errors a handler throws back to its caller are fine (Pi's runner catches those); only uncaught ones kill Pi.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const roots = process.argv.slice(2);
const crashes = [];
process.on("uncaughtException", e => crashes.push(`uncaught: ${e?.stack ?? e}`));
process.on("unhandledRejection", e => crashes.push(`unhandled rejection: ${e?.stack ?? e}`));

// A ctx/event whose every property is garbage: functions that throw, values that are nonsense.
const garbage = (depth = 0) => new Proxy(function () { throw new Error("garbage call"); }, {
	get: (_t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => "garbage" : depth > 3 ? undefined : garbage(depth + 1),
	apply: () => { throw new Error("garbage call"); },
});
const handlers = [], commands = [], tools = [];
const pi = new Proxy({}, {
	get: (_t, k) => {
		if (k === "on") return (event, fn) => handlers.push([event, fn]);
		if (k === "registerCommand") return (name, c) => commands.push([name, c]);
		if (k === "registerTool") return t => tools.push(t);
		if (k === "events") return { on: () => () => {}, emit: () => {} };
		return () => undefined;
	},
});
const swallow = async fn => { try { await fn(); } catch { /* Pi's runner catches these */ } };
let loaded = 0;
for (const root of roots) {
	for (const rel of JSON.parse(readFileSync(join(root, "package.json"), "utf8")).pi?.extensions ?? []) {
		await swallow(async () => { const m = await import(pathToFileURL(join(root, rel)).href); await m.default?.(pi); loaded++; });
	}
}
for (const [event, fn] of handlers) {
	await swallow(() => fn(garbage(), garbage()));
	await swallow(() => fn(undefined, undefined));
}
for (const [, c] of commands) { await swallow(() => c.handler?.("\u0000garbage", garbage())); await swallow(() => c.getArgumentCompletions?.(garbage())); }
for (const t of tools) await swallow(() => t.execute?.("id", garbage(), undefined, () => {}, garbage()));
await new Promise(r => setTimeout(r, 1500));
process.stdout.write(JSON.stringify({ loaded, handlers: handlers.length, commands: commands.length, tools: tools.length, crashes }));
process.exit(0);
