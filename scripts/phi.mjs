#!/usr/bin/env node
// brook 12-18 (otty top 5, item 1): `phi skill show` prints the phi skill's live instructions, generated from what the
// installed Pi loads (its slash commands and skills), so the skill file is a stub that can't drift from the install.
//   node ~/.phi/live/scripts/phi.mjs skill show
//   node ~/.phi/live/scripts/phi.mjs hub renew
//   node ~/.phi/live/scripts/phi.mjs reopen
//   node ~/.phi/live/scripts/phi.mjs wake <session id>
// `hub renew`: the hub swaps its worker for a new one, which loads the add-on parts installed now. An add-on's update calls it.
// `wake`: phi's server starts a sleeping or stopped session. For an add-on that is asked from outside a session (pix 2027-01-01).
//   Exit 0 = the server took it. 3 = no server is running, so nothing was started and the caller may start it itself. Anything
//   else = refused or unclear, one line on stderr: do not try another way, the session may be starting.
// skill show asks a headless Pi (`--mode rpc`, no session) for get_commands, with the user's own settings and agent dir.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "..");
const bundled = join(root, "node_modules/.bin/pi");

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

const read = f => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
const inode = f => statSync(f, { throwIfNoEntry: false })?.ino;
/** What is added to `file` from now on, also after the hub moved it to `file`.1 (at 200 KB) and began a new one. */
function follow(file) {
	const ino = inode(file), from = read(file).length;
	return () => {
		if (inode(file) === ino) return read(file).slice(from);
		const moved = ino === undefined ? "" : read(`${file}.1`);
		return (inode(`${file}.1`) === ino ? moved.slice(from) : moved) + read(file);
	};
}
/** SIGUSR1 to the hub's supervisor (apps/phi-hub), then its answer from relay.log. -> {ok, text}. The old worker serves until
 *  the new one is ready, so sessions, terminals and the phone stay connected. */
export async function renewHub({ pidFile = process.env.PHI_HUB_PIDFILE || join(homedir(), ".pi/agent/phi-remote/hub-supervisor.pid"), timeoutMs = 7 * 60_000 } = {}) {
	const pid = Number(read(pidFile).trim()), logFile = join(dirname(pidFile), "relay.log");
	const command = pid > 0 ? spawnSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim() : "";
	// Only the Rust supervisor: the pid may since belong to anything else, and SIGUSR1 opens a Node process's inspector.
	if (!/(^|\/)phi-hub-[0-9a-f]+$/.test(command.split(/\s+/)[0])) return { ok: true, text: "no hub is running; it loads the installed parts when it starts" };
	const added = follow(logFile), asked = Date.now(), mine = ` pid=${pid} hub-service hub handoff `;
	process.kill(pid, "SIGUSR1");
	for (const end = asked + timeoutMs; Date.now() < end; await new Promise(r => setTimeout(r, 200))) {
		for (const line of added().split("\n").filter(l => l.includes(mine))) {
			const done = /handoff (\d+) -> (\d+) in (\d+) ms/.exec(line);
			if (!done) return { ok: false, text: line.slice(line.indexOf("hub handoff")) };
			// A swap that began before this call may have loaded the old parts; ours follows it.
			if (Date.parse(line.split(" ")[0]) - Number(done[3]) >= asked) return { ok: true, text: `hub renewed in ${(Number(done[3]) / 1000).toFixed(1)} s (worker ${done[1]} -> ${done[2]})` };
		}
	}
	return { ok: false, text: `no answer from the hub supervisor in ${Math.round(timeoutMs / 1000)} s; see ${logFile}` };
}

/** `reopen`: opens again what was open before the last Mac restart, whatever the setting says; a running one is left alone. */
async function reopen() {
	const { defaultReopenDeps, reopenAfterBoot } = await import("../plugins/remote/mac/reopen.ts"), d = defaultReopenDeps();
	await reopenAfterBoot({ ...d, byHand: true, log: line => { d.log(line); console.log(line); } });
}

/** Asks the server on this Mac to start session `id`. -> undefined, or { code, text } for the exit. */
export async function wake(id) {
	const { remoteDefaultPort, remoteHost, remoteTokenPath } = await import("../plugins/core/hub-paths.ts");
	const url = `http://${remoteHost}:${Number(process.env.PHI_REMOTE_PORT || remoteDefaultPort)}/api/resume`, token = read(remoteTokenPath).trim();
	let r;
	try { r = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ id }), signal: AbortSignal.timeout(20_000) }); }
	catch (e) {
		// Only a refused connection says that nobody got the question.
		if (e.cause?.code === "ECONNREFUSED") return { code: 3, text: "phi's server is not running" };
		return { code: 1, text: `phi's server did not answer, the session may be starting: ${String(e.cause?.message ?? e.message).split("\n")[0]}` };
	}
	if (r.ok) return undefined;
	const said = await r.json().catch(() => undefined);
	return { code: 1, text: String(said?.error ?? `phi's server answered ${r.status}`).split("\n")[0] };
}

const usage = "usage: phi skill show | phi hub renew | phi reopen | phi wake <session id>";
if (import.meta.main) {
	const command = process.argv.slice(2).join(" ");
	try {
		if (command === "skill show") process.stdout.write(skillText(await installedCommands()) + "\n");
		else if (command === "hub renew") { const r = await renewHub(); if (!r.ok) throw Error(r.text); console.log(r.text); }
		else if (command === "reopen") await reopen();
		else if (/^wake [\w-]{1,100}$/.test(command)) { const no = await wake(command.slice(5)); if (no) { console.error(`phi wake: ${no.text}`); process.exit(no.code); } }
		else { console.error(usage); process.exit(2); }
		process.exit(0);
	} catch (e) { console.error(`phi ${command}: ${e.message}`); process.exit(1); }
}
