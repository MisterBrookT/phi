// @area tools @speed pr
// brook 12-11: no plugin error can kill pi. Pi's runner already catches what it calls (pi.on handlers, commands,
// tool execute, pi.events); the rest (listeners, servers, fs.watch, floating promises) go through core/stale.ts
// quietly()/quiet(), enforced by ESLint. This loads every installed plugin (base and, when present, phi-personal)
// and fires each event, command and tool with garbage input: nothing may reach uncaughtException/unhandledRejection.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packageRoots } from "../../plugins/core/installed.ts";

const base = fileURLToPath(new URL("../..", import.meta.url));
const child = fileURLToPath(new URL("./fixtures/fire-every-plugin.mjs", import.meta.url));

test("every installed plugin survives garbage events, commands and tools without an uncaught error", () => {
	const roots = [base, ...packageRoots().filter(r => !r.startsWith(base.replace(/\/$/, "")))];
	const home = mkdtempSync(join(tmpdir(), "plugin-fire-"));
	const out = execFileSync(process.execPath, [child, ...roots], {
		env: { ...process.env, PHI_HOME: home, HOME: home, PHI_NO_HUB: "1" }, encoding: "utf8", timeout: 60_000,
	});
	const r = JSON.parse(out.slice(out.lastIndexOf("{\"loaded\"")));
	// brook 2026-12-11: the base alone has 4 extensions (the feature plugins are in phi-personal); every listed one must load.
	const listed = roots.reduce((n, r) => n + (JSON.parse(readFileSync(join(r, "package.json"), "utf8")).pi?.extensions?.length ?? 0), 0);
	assert.ok(r.loaded === listed && r.handlers > 10 && r.commands >= 3, `plugins actually loaded: ${JSON.stringify({ ...r, listed, crashes: undefined })}`);
	assert.deepEqual(r.crashes, []);
});
