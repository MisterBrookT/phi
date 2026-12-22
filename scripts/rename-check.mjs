#!/usr/bin/env node
// rename-check <old-name>: the rename checklist (brook 12-06: mackit's svkit services.toml still ran the old checkout path
// after the rename to phi). Greps repos under ~/workspace/tools and explicit checkout paths, ~/Library/LaunchAgents and mackit's
// svkit services.toml for the old name, and prints file:line for each hit. Exit 1 when anything is left.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const places = (home = homedir(), checkouts = []) => {
	const tools = join(home, "workspace/tools");
	const repos = existsSync(tools) ? readdirSync(tools).map(n => join(tools, n)).filter(d => existsSync(join(d, ".git"))) : [];
	return { repos: [...new Set([...repos, ...checkouts])].filter(existsSync), files: [join(home, "Library/LaunchAgents"), join(tools, "mackit/svkit/services.toml")].filter(existsSync) };
};
const word = old => new RegExp(`(^|[^A-Za-z0-9])${old}([^A-Za-z0-9]|$)`);
/** Every line naming `old` as a word (old-anthropic, ~/.old, tools/old), as "file:line: text". */
export function leftovers(old, p = places()) {
	const re = word(old), out = [];
	for (const repo of p.repos) {
		let hits = ""; try { hits = execFileSync("git", ["-C", repo, "grep", "-n", "-I", "-w", "-e", old], { encoding: "utf8", maxBuffer: 64 << 20 }); } catch { /* exit 1 = none */ }
		for (const l of hits.split("\n").filter(Boolean)) if (re.test(l.split(":").slice(2).join(":"))) out.push(`${join(repo, l.split(":")[0])}:${l.split(":").slice(1).join(":")}`);
	}
	for (const f of p.files) {
		const files = statSync(f).isDirectory() ? readdirSync(f).map(n => join(f, n)).filter(x => statSync(x).isFile()) : [f];
		for (const x of files) readFileSync(x, "utf8").split("\n").forEach((l, i) => { if (re.test(l)) out.push(`${x}:${i + 1}:${l.trim()}`); });
	}
	return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
	const old = process.argv[2];
	if (!old) { console.error("usage: rename-check <old-name> [checkout ...]"); process.exit(2); }
	const hits = leftovers(old, places(homedir(), process.argv.slice(3)));
	for (const h of hits) console.log(h);
	console.log(hits.length ? `${hits.length} leftover(s) of "${old}"` : `no leftovers of "${old}"`);
	process.exit(hits.length ? 1 : 0);
}
