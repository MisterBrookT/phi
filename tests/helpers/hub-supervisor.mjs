// A hub supervisor (apps/phi-hub, the Rust binary svkit's hub-service.ts execs into) of its own for a test: a scratch
// "release" (a link to this checkout, as ~/.phi/live links one release), its relay.log, and the worker argv the service
// gives it. handoff() signals SIGUSR1 and waits for the log line; worker() reads the current worker from the log.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crateBinary } from "../../plugins/remote/hub/rust-bin.ts";
import { supervisorArgs } from "../../plugins/remote/hub/hub-service.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const wait = ms => new Promise(r => setTimeout(r, ms));

/** env: the worker's env; options: the start message's options (a file, re-read at every worker start). */
export async function startSupervisor({ env, options = {}, sup = {}, code = "test", live } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "phi-sup-"));
	if (!live) { live = join(dir, "live"); symlinkSync(repo, live); }
	const optionsFile = join(dir, "options.json");
	const setOptions = o => writeFileSync(optionsFile, JSON.stringify(o));
	setOptions(options);
	const bin = await crateBinary("phi-hub");
	const args = supervisorArgs({ root: repo, code, dir, live, execArgv: [] });
	args.splice(args.indexOf("--"), 0, "--options", optionsFile);
	const supEnv = { ...env, PHI_HUB_CHECK_MS: String(sup.checkMs ?? 3_600_000), PHI_HUB_QUIET_MS: String(sup.quietMs ?? 90_000), PHI_HUB_LOADED_MS: String(sup.loadedMs ?? 180_000), PHI_HUB_RETRY_MS: String(sup.retryMs ?? 60_000) };
	const child = spawn(bin, args, { env: supEnv, stdio: "ignore" });
	const logFile = join(dir, "relay.log");
	const logs = () => { try { return readFileSync(logFile, "utf8").split("\n").filter(Boolean); } catch { return []; } };
	const until = async (f, ms = 60_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(50); } throw Error(`timed out: ${logs().join(" | ")}`); };
	const worker = () => {
		let pid;
		for (const l of logs()) { const up = /hub worker (\d+) up/.exec(l), ho = /hub handoff \d+ -> (\d+)/.exec(l); if (up) pid = Number(up[1]); if (ho) pid = Number(ho[1]); }
		return pid ? { pid } : undefined;
	};
	await until(() => worker());
	return {
		pid: child.pid, dir, logs, worker, setOptions,
		/** Hand over now (SIGUSR1); resolves once a handoff succeeded or failed. */
		handoff: async () => { const n = logs().length; child.kill("SIGUSR1"); await until(() => logs().slice(n).some(l => /hub handoff/.test(l)), 240_000); },
		stop: async () => { child.kill("SIGTERM"); await new Promise(r => { if (child.exitCode !== null) r(); else child.once("exit", r); }); },
	};
}
