// @area tools @speed pr
// brook 2026-12-09 (refactor phase 3): "commit a tsconfig (strict, noEmit) and a ratchet test: the tsc --strict error
// count and the any count may only go down, both recorded in a baseline file." tsconfig.json covers plugins/, state/
// and scripts/ .ts (the vendored subagents backend aside); tests/types-baseline.json holds both counts. A lower count
// fails too, until the baseline is lowered with it, so every win is kept.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { typeCounts as counts } from "../scripts/checks.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const ts = createRequire(import.meta.url)("typescript");
const baseline = JSON.parse(readFileSync(new URL("types-baseline.json", import.meta.url), "utf8"));

// The counting lives in scripts/checks.mjs (phi-personal runs the same code from its pinned base).
const typeCounts = () => counts(root);

test("tsc --strict errors and `any` count only go down (tests/types-baseline.json)", () => {
	const now = typeCounts();
	assert.ok(now.errors <= baseline.errors, `tsc --strict: ${now.errors} errors, baseline ${baseline.errors}. New ones:\n${now.list.join("\n")}`);
	assert.ok(now.anys <= baseline.anys, `${now.anys} explicit any, baseline ${baseline.anys}: type the new code instead`);
	assert.deepEqual({ errors: now.errors, anys: now.anys }, { errors: baseline.errors, anys: baseline.anys }, "fewer now: lower tests/types-baseline.json to the new counts");
});

/** tsc errors of each snippet, checked as if it lived at plugins/core/ (strict, tsconfig.json options); one program for all. */
export function snippetErrors(codes) {
	const file = ts.findConfigFile(root, ts.sys.fileExists, "tsconfig.json");
	const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(file, ts.sys.readFile).config, ts.sys, root);
	const names = codes.map((_, i) => `${root}plugins/core/_snippet${i}.ts`), code = new Map(names.map((n, i) => [n, codes[i]]));
	const host = ts.createCompilerHost(parsed.options);
	const read = host.readFile.bind(host), exists = host.fileExists.bind(host), get = host.getSourceFile.bind(host);
	host.readFile = f => code.get(f) ?? read(f);
	host.fileExists = f => code.has(f) || exists(f);
	host.getSourceFile = (f, v, ...rest) => code.has(f) ? ts.createSourceFile(f, code.get(f), v) : get(f, v, ...rest);
	const program = ts.createProgram(names, parsed.options, host);
	return names.map(n => ts.getPreEmitDiagnostics(program, program.getSourceFile(n)).map(d => ts.flattenDiagnosticMessageText(d.messageText, " ")));
}

// brook 2026-12-09 (refactor phase 3): "convert the core state and protocol types to discriminated unions with exhaustive
// switches". Each union rejects a state it does not name, and unreachable() makes a switch that misses a member fail.
test("state unions reject unknown states; a switch missing a member does not compile", () => {
	const [ok, unknownState, missing] = snippetErrors([
		`import type { JobInfo, JobState } from "./background-state.ts"; import { unreachable } from "./background-state.ts";
		const j: JobInfo = { id: "1", command: "c", label: "c", state: "running", started: 0 };
		export const f = (s: JobState) => { switch (s) { case "running": case "completed": case "failed": case "stopped": return s; default: return unreachable(s); } }; void j;`,
		`import type { JobInfo } from "./background-state.ts"; export const j: JobInfo = { id: "1", command: "c", label: "c", state: "done", started: 0 };`,
		`import type { JobState } from "./background-state.ts"; import { unreachable } from "./background-state.ts";
		export const f = (s: JobState) => { switch (s) { case "running": return 1; default: return unreachable(s); } };`,
	]);
	assert.deepEqual(ok, []);
	assert.match(unknownState.join(), /"done"/);
	assert.match(missing.join(), /not assignable to parameter of type 'never'/);
});
