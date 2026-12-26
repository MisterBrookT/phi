#!/usr/bin/env node
// tools 2026-12-26: "Every PR shows what it costs in memory, CPU and time, and a PR that makes Phi clearly heavier cannot
// merge." What phi costs, each number against a limit (scripts/bench/limits.json); what each one means: scripts/bench/README.md.
//   node scripts/bench.mjs [--full] [--only hub,page,pi,reload,idle,long] [--json <file>] [--plant slow|leak]
// Exit 1 when a number is over its limit. The limits are the GitHub Linux runner's; elsewhere the numbers are only printed
// unless --check is given. Everything runs in scratch homes on free ports (scripts/bench/rig.mjs).
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { median, overLimit, scaleCpu, summarize } from "./bench/rule.mjs";
import { root } from "./bench/rig.mjs";

const flag = n => process.argv.includes(n), arg = n => flag(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined;
const { referenceMs, metrics: limits } = JSON.parse(readFileSync(new URL("bench/limits.json", import.meta.url), "utf8"));
const units = Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, v.unit]));
const parts = {
	hub: { runs: [3, 5], load: async () => (await import("./bench/hub.mjs")).hubPart },
	page: { runs: [3, 5], load: async () => (await import("./bench/page.mjs")).pagePart },
	pi: { runs: [3, 5], load: async () => (await import("./bench/pi.mjs")).piPart },
	reload: { runs: [1, 3], load: async () => (await import("./bench/pi.mjs")).reloadPart },
	idle: { runs: [1, 3], load: async () => (await import("./bench/idle.mjs")).idlePart },
	long: { runs: [2, 5], load: async () => (await import("./bench/pi.mjs")).longPart },
};

/** CPU ms of a fixed piece of work, a fresh Node that loads TypeScript: GitHub's runners differ by up to two thirds in what a
 *  Pi start costs, and by 8 % after dividing by this. */
function reference() {
	const code = `import("typescript").then(() => { const c = process.cpuUsage(); console.log((c.user + c.system) / 1000); })`;
	return median(Array.from({ length: 3 }, () => Number(execFileSync(process.execPath, ["-e", code], { cwd: root, encoding: "utf8" }))));
}

const only = arg("--only")?.split(","), plant = arg("--plant"), result = {}, t0 = performance.now(), refs = [];
const unknown = only?.filter(n => !parts[n]) ?? [];
if (unknown.length || (plant && !["slow", "leak"].includes(plant))) { console.error(`bench: unknown ${unknown.length ? `part ${unknown.join(", ")}` : `plant ${plant}`}`); process.exit(2); }
const nodeArgs = plant ? ["--import", new URL(`bench/plant.mjs?${plant}`, import.meta.url).href] : [];
for (const [name, { runs, load }] of Object.entries(parts)) {
	if (only && !only.includes(name)) continue;
	const measure = await load(), all = [], start = performance.now(), n = runs[flag("--full") ? 1 : 0];
	for (let i = 0; i < n; i++) { const before = reference(), one = await measure({ nodeArgs }), ref = (before + reference()) / 2; refs.push(ref); all.push(...scaleCpu([one], units, referenceMs / ref)); }
	Object.assign(result, summarize(all));
	console.error(`${name}: ${n} runs, ${((performance.now() - start) / 1000).toFixed(0)} s`);
}
const check = flag("--check") || (process.platform === "linux" && !!process.env.GITHUB_ACTIONS), red = check ? overLimit(result, limits) : [];
const rows = Object.entries(result).map(([k, v]) => [k, v.value.toFixed(2), `${v.min.toFixed(2)} to ${v.max.toFixed(2)}`, limits[k]?.limit ?? "not judged", limits[k]?.unit ?? "?", red.some(r => r.startsWith(`${k} `)) ? "RED" : ""]);
const table = [["number", "median", "runs", "limit", "unit", ""], ["---", "---", "---", "---", "---", "---"], ...rows].map(r => `| ${r.join(" | ")} |`).join("\n");
const machine = `${cpus()[0]?.model ?? "?"}, reference work ${median(refs).toFixed(0)} ms (limits: ${referenceMs}), ${((performance.now() - t0) / 1000).toFixed(0)} s${plant ? `, planted: ${plant}` : ""}`;
console.log(`${table}\n\n${machine}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## What phi costs\n\n${table}\n\n${machine}\n`);
if (arg("--json")) writeFileSync(arg("--json"), JSON.stringify({ machine, result, red }, null, 1));
for (const r of red) console.log(`red: bench: ${r}`);
if (check) console.log(red.length ? `bench: ${red.length} over the limit` : "bench: all under their limits");
process.exit(red.length ? 1 : 0);
