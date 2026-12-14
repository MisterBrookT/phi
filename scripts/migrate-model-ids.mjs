#!/usr/bin/env node
// migrate-model-ids [--dry]: one-time hard cut of stored model ids pix-* -> phi-* (brook 12-06; new subagents failed with
// "Model pix-anthropic/claude-opus-5-5:minimal not found"). Rewrites the provider of model_change and session entries in
// ~/.pi/agent/sessions/**/*.jsonl, and defaultProvider / enabledModels in ~/.pi/agent/settings.json. Streams line by line
// (session files reach 100+ MB); a file with no match is not touched. No aliases.
import { closeSync, createReadStream, createWriteStream, existsSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { once } from "node:events";

const OLD = /^pix-(anthropic|codex|auto)$/;
const fix = v => typeof v === "string" && OLD.test(v) ? v.replace(/^pix-/, "phi-") : v;
const fixRef = v => typeof v === "string" ? v.replace(/^pix-(anthropic|codex|auto)\//, "phi-$1/") : v;
/** One jsonl line rewritten, or the same string when it needs nothing. */
export function fixLine(line) {
	if (!line.includes('"pix-')) return line;
	let e; try { e = JSON.parse(line); } catch { return line; }
	if (e?.type === "model_change" && OLD.test(e.provider)) return JSON.stringify({ ...e, provider: fix(e.provider) });
	if (e?.type === "session" && (OLD.test(e.provider ?? "") || /^pix-/.test(e.model ?? ""))) return JSON.stringify({ ...e, ...(e.provider ? { provider: fix(e.provider) } : {}), ...(e.model ? { model: fixRef(e.model) } : {}) });
	return line;
}
const endsWithNewline = path => { const fd = openSync(path, "r"), b = Buffer.alloc(1); try { readSync(fd, b, 0, 1, statSync(path).size - 1); } finally { closeSync(fd); } return b[0] === 10; };
/** Rewrite one file through a temp file; true when it changed. */
export async function fixFile(path, dry = false) {
	const tmp = `${path}.migrate-${process.pid}.tmp`;
	const out = dry ? undefined : createWriteStream(tmp);
	let changed = false;
	const rl = createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity });
	let first = true;
	for await (const line of rl) {
		const next = fixLine(line);
		if (next !== line) changed = true;
		if (out && !out.write((first ? "" : "\n") + next)) await once(out, "drain");
		first = false;
	}
	if (out) {
		if (!first && endsWithNewline(path)) out.write("\n");
		out.end(); await once(out, "finish");
		if (changed) renameSync(tmp, path); else rmSync(tmp, { force: true });
	}
	return changed;
}
export function fixSettings(path, dry = false) {
	if (!existsSync(path)) return false;
	const s = JSON.parse(readFileSync(path, "utf8")), was = JSON.stringify(s);
	if (s.defaultProvider) s.defaultProvider = fix(s.defaultProvider);
	if (Array.isArray(s.enabledModels)) s.enabledModels = s.enabledModels.map(fixRef);
	const changed = JSON.stringify(s) !== was;
	if (changed && !dry) { const tmp = `${path}.migrate.tmp`; writeFileSync(tmp, JSON.stringify(s, null, 2) + "\n", { mode: 0o600 }); renameSync(tmp, path); }
	return changed;
}
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? walk(join(dir, d.name)) : d.name.endsWith(".jsonl") ? [join(dir, d.name)] : []);
export async function migrate(agent = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent"), dry = false) {
	const sessions = join(agent, "sessions"), files = existsSync(sessions) ? walk(sessions) : [];
	let n = 0;
	for (const f of files) if (statSync(f).size && await fixFile(f, dry)) n++;
	return { files: n, settings: fixSettings(join(agent, "settings.json"), dry) };
}
if (import.meta.url === `file://${process.argv[1]}`) {
	const dry = process.argv.includes("--dry");
	const r = await migrate(undefined, dry);
	console.log(`${dry ? "would rewrite" : "rewrote"} ${r.files} session file(s); settings.json ${r.settings ? "changed" : "unchanged"}`);
}
