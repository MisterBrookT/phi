// A terminal host (apps/phi-term-host) of its own for a test, started the way term-proxy.ts starts it: the cached binary
// with --socket and --code. stop() kills it; a host whose test died goes when its --parent (the test process) is gone.
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { crateBinary } from "../../plugins/remote/hub/rust-bin.ts";

export async function startHost(socket, { code = "test", env = {} } = {}) {
	const bin = await crateBinary("phi-term-host");
	const child = spawn(bin, ["--socket", socket, "--parent", String(process.pid), "--code", code], { stdio: "ignore", env: { ...process.env, ...env } });
	// Its socket file is there a moment before it listens (bind, then listen): ready is when it takes a connection.
	const answers = () => new Promise(ok => { const c = connect(socket, () => { c.destroy(); ok(true); }); c.on("error", () => ok(false)); });
	let up = false;
	for (let i = 0; i < 200 && !(up = await answers()); i++) await new Promise(r => setTimeout(r, 25));
	if (!up) { child.kill(); throw Error("terminal host did not start"); }
	return { pid: child.pid, stop: () => { try { child.kill(); } catch {} } };
}
