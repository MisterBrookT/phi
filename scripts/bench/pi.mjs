// One Pi session in a terminal of its own, plain and with phi, on the same session file; idle, reloaded and on a very long file.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PI_NODE_FLAGS } from "../../plugins/core/launch.ts";
import { writeSessionFile } from "./data.mjs";
import { median } from "./rule.mjs";
import { ask, probe, root, scratch, sleep, startHub, until } from "./rig.mjs";

// A pty without a tmux server: python3 is on every Mac with Xcode and on the GitHub runners. The size is set before Pi starts.
const PTY = "import pty,sys,fcntl,termios,struct,os\npid,fd=pty.fork()\nif pid==0:\n fcntl.ioctl(0,termios.TIOCSWINSZ,struct.pack('HHHH',40,120,0,0)); os.execvp(sys.argv[1],sys.argv[1:])\nfcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack('HHHH',40,120,0,0))\nimport threading\ndef pump():\n while True:\n  d=os.read(0,1024)\n  if not d: os.kill(pid,15); return\n  os.write(fd,d)\nthreading.Thread(target=pump,daemon=True).start()\ntry:\n while os.read(fd,65536): pass\nexcept OSError: pass\nos.waitpid(pid,0)\n";

/** Pi's own files in a scratch home: a fake model nobody calls, phi as the one package (or none). */
function piHome(s, phi) {
	const agent = join(s.home, phi ? "phi-agent" : "plain-agent");
	mkdirSync(agent, { recursive: true });
	writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { faux: { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "bench", models: [{ id: "m", contextWindow: 2_000_000 }] } } }));
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "faux", defaultModel: "m", quietStartup: true, compaction: { enabled: false }, packages: phi ? [root] : [] }));
	return agent;
}

/** Start Pi on `file`; resolves when its session started and, with phi, the hub has its messages. */
async function openPi(s, hub, file, phi, { nodeArgs = [] } = {}) {
	const sock = join(s.home, phi ? "phi.sock" : "plain.sock"), t0 = performance.now();
	const args = [...PI_NODE_FLAGS, "--import", probe, ...nodeArgs, join(root, "node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js"), "--session", file, "-e", join(root, "scripts/bench/count-starts.mjs"), "--approve"];
	const child = spawn("python3", ["-c", PTY, process.execPath, ...args], { cwd: s.home, stdio: ["pipe", "ignore", "inherit"], env: { ...s.env, PI_CODING_AGENT_DIR: piHome(s, phi), PHI_BENCH_SOCK: sock, ...(phi ? { PHI_REMOTE_AUTOSTART: "1", PHI_REMOTE_PORT: String(hub.port) } : {}) } });
	let pid = child.pid;
	const gone = new Promise(r => child.once("exit", r));
	child.stdin.on("error", () => {});
	const quit = async () => { child.stdin.end(); const t = setTimeout(() => { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }, 5000); await gone; clearTimeout(t); };
	s.after(quit);
	const starts = n => until(`${phi ? "phi" : "plain"} Pi start ${n}`, async () => { if (child.exitCode !== null) throw new Error(`Pi ended (${child.exitCode})`); return (await ask(sock, "cpu").catch(() => undefined))?.starts >= n; }, 120_000);
	await starts(1);
	if (phi) await until("phi's session on the hub", async () => (await hub.call("GET", "/api/sessions")).some(x => x.preview));
	// Pi says it started before it has drawn the chat, and takes no key until then: ready = it answers and has stopped working.
	const openMs = await settled(sock) - t0;
	pid = (await ask(sock, "cpu")).pid;
	return { sock, openMs, quit, reload: async n => { child.stdin.write("/reload\r"); await starts(n); await settled(sock); } };
}

/** Waits until the process used under 50 ms of CPU in half a second; returns when that quiet half second began. */
async function settled(sock) {
	for (let last = (await ask(sock, "cpu")).cpuMs, at = performance.now(); ;) {
		await sleep(500);
		const now = (await ask(sock, "cpu")).cpuMs;
		if (now - last < 50) return at;
		last = now; at = performance.now();
	}
}

const cpuOver = async (socks, ms) => {
	const before = await Promise.all(socks.map(x => ask(x, "cpu")));
	await sleep(ms);
	return Promise.all(socks.map(async (x, i) => ((await ask(x, "cpu")).cpuMs - before[i].cpuMs) * 60_000 / ms));
};

/** Starts phi's Pi once before, not counted: a first start on a machine compiles phi's TypeScript into jiti's cache. */
async function warm(s, hub, file) { await (await openPi(s, hub, file, true)).quit(); }

/** Idle cost next to plain Pi. */
export async function piPart({ nodeArgs } = {}) {
	const s = scratch();
	try {
		const hub = await startHub(s), file = join(s.home, "s.jsonl"), file2 = join(s.home, "p.jsonl");
		for (const f of [file, file2]) writeSessionFile(f, s.home, 2);
		await warm(s, hub, file);
		const plain = await openPi(s, hub, file2, false), phi = await openPi(s, hub, file, true, { nodeArgs });
		const start = await Promise.all([plain, phi].map(p => ask(p.sock, "cpu")));
		await sleep(3000);
		const [plainIdle, phiIdle] = await cpuOver([plain.sock, phi.sock], 16_000); // two of phi's 8 s heartbeats
		const p = await ask(plain.sock), f = await ask(phi.sock);
		return {
			"pi.plain.startCpu": start[0].cpuMs, "pi.phi.startCpu": start[1].cpuMs, "pi.plain.idleCpu": plainIdle, "pi.phi.idleCpu": phiIdle,
			"pi.plain.heap": p.heapMb, "pi.phi.heap": f.heapMb, "pi.plain.memory": p.ownMb, "pi.phi.memory": f.ownMb,
		};
	} finally { await s.stop(); }
}

/** Growth over reloads. Each of the first 3 to 8 keeps about 5 MB, then it stops (2026-12-26, 30 runs, cause not known). So
 *  two numbers: what the first reloads left in all, and the median of the last five, which only a leak without end raises. */
export async function reloadPart({ nodeArgs } = {}) {
	const s = scratch();
	try {
		const hub = await startHub(s), file = join(s.home, "s.jsonl");
		writeSessionFile(file, s.home, 2);
		await warm(s, hub, file);
		const phi = await openPi(s, hub, file, true, { nodeArgs }), heap = [(await ask(phi.sock)).heapMb], cpu = [];
		for (let n = 2; n <= 13; n++) {
			const before = await ask(phi.sock, "cpu");
			await phi.reload(n);
			const now = await ask(phi.sock);
			heap.push(now.heapMb); cpu.push(now.cpuMs - before.cpuMs);
		}
		return { "reload.kept": heap.at(-1) - heap[0], "reload.growth": median(heap.slice(-5).map((h, i) => h - heap.at(i - 6))), "reload.cpu": median(cpu) };
	} finally { await s.stop(); }
}

/** A very long session file, with phi: from start to its rows on the hub. */
export async function longPart({ nodeArgs, mb = 150 } = {}) {
	const s = scratch();
	try {
		const hub = await startHub(s), file = join(s.home, "long.jsonl");
		writeSessionFile(file, s.home, mb);
		const p = await openPi(s, hub, file, true, { nodeArgs }), m = await ask(p.sock, "cpu"), kept = await ask(p.sock);
		return { "long.open": p.openMs, "long.openCpu": m.cpuMs, "long.peak": m.peakMb, "long.heap": kept.heapMb };
	} finally { await s.stop(); }
}
