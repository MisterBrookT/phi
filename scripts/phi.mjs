#!/usr/bin/env node
// brook 12-18 (otty top 5, item 1): `phi skill show` prints the phi skill's live instructions, generated from what the
// installed Pi loads (its slash commands and skills), so the skill file is a stub that can't drift from the install.
//   node ~/.phi/live/scripts/phi.mjs skill show
// It asks a headless Pi (`--mode rpc`, no session) for get_commands, with the user's own settings and agent dir.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const bundled = join(root, "node_modules/@earendil-works/pi-coding-agent/dist/cli.js");

/** The installed commands, as Pi reports them: [{ name, description, source }]. */
export function installedCommands(timeoutMs = 30_000) {
	const [cmd, args] = existsSync(bundled) ? [process.execPath, [bundled]] : ["pi", []];
	return new Promise((resolve, reject) => {
		const child = spawn(cmd, [...args, "--mode", "rpc", "--no-session"], { stdio: ["pipe", "pipe", "ignore"], env: process.env });
		const timer = setTimeout(() => { child.kill(); reject(new Error("pi did not answer get_commands")); }, timeoutMs);
		let buf = "";
		child.stdout.on("data", d => {
			buf += d;
			for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) {
				let msg; try { msg = JSON.parse(buf.slice(0, i)); } catch { continue; }
				if (msg.id !== "cmds" || msg.type !== "response") continue;
				clearTimeout(timer); child.kill();
				return msg.success ? resolve(msg.data.commands) : reject(new Error(msg.error ?? "get_commands failed"));
			}
		});
		child.on("error", e => { clearTimeout(timer); reject(e); });
		child.stdin.end(JSON.stringify({ type: "get_commands", id: "cmds" }) + "\n");
	});
}

/** The skill text: a short frame, then one line per installed command grouped by kind. */
export function skillText(commands) {
	const line = c => `- /${c.name}${c.description ? `: ${c.description.replace(/\s+/g, " ").trim()}` : ""}`;
	const group = (title, kind) => {
		const rows = commands.filter(c => c.source === kind).sort((a, b) => a.name.localeCompare(b.name)).map(line);
		return rows.length ? [`## ${title}`, ...rows, ""] : [];
	};
	const known = new Set(["extension", "skill", "prompt"]);
	return [
		"# phi (live)",
		"",
		"Generated now from the Pi this Mac runs (`phi skill show`), so it matches the install. phi = Pi plus the hub, relay,",
		"phone page and Mac app; the Mac runs the release in ~/.phi/live. Type a slash command in a Pi session to run it.",
		"",
		...group("Slash commands", "extension"),
		...group("Skills", "skill"),
		...group("Prompt templates", "prompt"),
		...(commands.some(c => !known.has(c.source)) ? ["## Other", ...commands.filter(c => !known.has(c.source)).map(line), ""] : []),
	].join("\n");
}

const usage = "usage: phi skill show";
if (import.meta.main) {
	const [verb, sub] = process.argv.slice(2);
	if (verb !== "skill" || sub !== "show") { console.error(usage); process.exit(2); }
	try { process.stdout.write(skillText(await installedCommands()) + "\n"); process.exit(0); }
	catch (e) { console.error(`phi skill show: ${e.message}`); process.exit(1); }
}
