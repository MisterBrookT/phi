// The terminal host (brook 12-11: "every tab is a terminal"): one node-pty shell per tab, one WebSocket per attached page,
// a 4 MB ring buffer per tab so a reloaded page or a phone back from a dropped link gets what it missed.
// Its own process (like a tmux server), so tabs outlive hub handoffs and restarts. It listens only on a unix socket
// (~/.phi/term.sock, mode 0600); the hub (term-proxy.ts) is the one door, behind its token / passkey / relay login.
// It exits when its code changed and no tab is open, or when idle with no tab for PHI_TERM_IDLE_MS (default 30 min);
// it checks its hub is alive every PHI_TERM_ORPHAN_MS (default 1 s) and exits once no hub has been alive for
// PHI_TERM_ORPHAN_GRACE_MS (default 2 min: a crashed hub's supervisor starts a new one in seconds, and it finds the tabs).
import { OLD_PHI_TMUX, PHI_TMUX } from "../../core/launch.ts";
import { quietly, quietlyVoid } from "../../core/stale.ts";
import { chmodSync, existsSync, mkdirSync, statSync, unlinkSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import type { Duplex } from "node:stream";
import type { IPty } from "node-pty";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { kvGet, kvSet } from "../../core/phidb.ts";
import { termCodeHash, termSocketPath } from "./term-proxy.ts";
import { cwds, files, git, gitRoot, liveSessions, piSessions, ports, procTable, tree, type Proc } from "./term-procs.ts";
import { WebSocketServer, type WebSocket } from "ws";

const RING = Number(process.env.PHI_TERM_RING ?? 4_000_000);
const SHELL = process.env.SHELL || "/bin/zsh";
const SHELLS = new Set(["zsh", "bash", "fish", "sh", "-zsh", "-bash", "login"]);
const UI_KEY = "term-ui";

interface Tab { id: string; pty: IPty; chunks: string[]; size: number; total: number; clients: Set<Client>; cwd: string; created: number; lastOut: number; view: boolean; cmd?: string; osc?: string; wasRunning?: boolean; doneAt?: number }
type Client = WebSocket;

const require = createRequire(import.meta.url);
function loadPty() {
	const pty = require("node-pty");
	// node-pty 1.1 ships spawn-helper without its exec bit on some installs: posix_spawnp then fails.
	try { const helper = join(dirname(require.resolve("node-pty")), "..", "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper"); if (existsSync(helper) && !(statSync(helper).mode & 0o111)) chmodSync(helper, 0o755); } catch {}
	return pty;
}

export function startTermHost(o: { socket?: string; idleMs?: number; orphanMs?: number; orphanGraceMs?: number; codeHash?: () => string; parent?: number; watchMs?: number } = {}) {
	const pty = loadPty();
	const socket = o.socket ?? termSocketPath();
	const tabs = new Map<string, Tab>();
	let nextId = 1, lastUse = Date.now();
	// The hubs this host serves: the one that started it and any that talked to it since. When none is alive the host
	// exits with its tabs (lead 12-11: a test's hub must not leave a host behind); a handoff's new hub says hello first.
	const hubs = new Set<number>(o.parent ? [o.parent] : []);
	// wanted: the host code the latest hub would start (x-phi-host-code); differing from this host's own means a new release.
	let wanted = "";
	const heard = (req: IncomingMessage) => { const p = Number(req.headers["x-phi-hub"]); if (p > 0) hubs.add(p); const c = req.headers["x-phi-host-code"]; if (typeof c === "string" && c) wanted = c; };
	const isAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };

	function createTab(a: { cwd?: string; cmd?: string; view?: boolean; type?: string } = {}): Tab {
		const id = String(nextId++);
		const cwd = a.cwd && existsSync(a.cwd) ? a.cwd : homedir();
		const p = pty.spawn(SHELL, a.cmd ? ["-lc", a.cmd] : ["-l"], { name: "xterm-256color", cols: 100, rows: 30, cwd,
			env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "phi" } });
		const tab: Tab = { id, pty: p, chunks: [], size: 0, total: 0, clients: new Set(), cwd, created: Date.now(), lastOut: Date.now(), view: !!a.view, cmd: a.cmd };
		p.onData((d: string) => {
			tab.chunks.push(d); tab.size += d.length; tab.total += d.length; tab.lastOut = Date.now();
			// OSC 0/1/2 title (pi sets "π - name - cwd").
			for (const m of d.matchAll(/\x1b\][012];([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) tab.osc = m[1];
			while (tab.size > RING && tab.chunks.length > 1) tab.size -= tab.chunks.shift()!.length;
			for (const c of tab.clients) c.send(d);
		});
		p.onExit(() => { for (const c of tab.clients) c.close(4000, "exit"); tabs.delete(id); });
		// A pre-typed line (no Enter): the shell shows it at its first prompt.
		if (a.type) p.write(a.type);
		tabs.set(id, tab);
		return tab;
	}
	const visible = () => [...tabs.values()].filter(t => !t.view);

	// ---- facts for the sidebar and details panel ----
	const rootCache = new Map<string, string | null>();
	const isPi = (p: Proc) => p.comm === "pi" || /(^|\/)pi(\s|$)/.test(p.args.split(/\s+/).slice(0, 2).join(" "));
	const fgOf = (procs: Proc[]) => [...procs].reverse().find(p => !SHELLS.has(p.comm) && !p.args.startsWith("(")) ?? procs[0];
	const programOf = (fg: Proc | undefined, pi: Proc | undefined) => pi ? "pi" : fg && !SHELLS.has(fg.comm) ? fg.comm : null;
	/** A tab running `tmux [-L sock] attach -t name` shows a session that lives in tmux's server, not under the tab (brook 12-20:
	 *  opening a session row attaches its tmux): the processes in that tmux session's panes, so Info finds its Pi. */
	async function attachedPanes(tab: Tab, all: Map<number, Proc>): Promise<Proc[]> {
		// From the tab's own command: on Linux the tmux client renames itself ("tmux: client"), so its ps args are gone.
		const m = tab.cmd && /^tmux\s+(?:-L\s+(\S+)\s+)?attach(?:-session)?\s+-t\s+"?([^"]+?)"?\s*$/.exec(tab.cmd.trim());
		if (!m) return [];
		const out = await new Promise<string>(ok => execFile("tmux", [...(m[1] ? ["-L", m[1]] : []), "list-panes", "-s", "-t", m[2], "-F", "#{pane_pid}"], { encoding: "utf8", timeout: 3000 }, quietly((_e: unknown, o: string) => ok(o ?? ""))));
		return out.split("\n").map(Number).filter(Boolean).flatMap(pid => tree(pid, all));
	}
	const sessionOf = (procs: Proc[]) => {
		const all = piSessions(), byPid = new Map(all.filter(s => s.pid && !s.ended).map(s => [s.pid, s]));
		const sess = procs.map(p => byPid.get(p.pid)).find(Boolean);
		return sess ? { id: sess.id, name: sess.name, parent: sess.parent, parentName: all.find(s => s.id === sess.parent)?.name ?? null, busy: sess.busy } : null;
	};
	function describe(tab: Tab, procs: Proc[], where: Map<number, string>) {
		const fg = fgOf(procs), pi = procs.find(isPi), sess = sessionOf(procs);
		const cwd = where.get((pi ?? fg ?? { pid: tab.pty.pid }).pid) ?? tab.cwd;
		const running = sess ? sess.busy : !pi && !!fg && !SHELLS.has(fg.comm) && Date.now() - tab.lastOut < 1500;
		if (tab.wasRunning && !running) tab.doneAt = Date.now();
		tab.wasRunning = running;
		return { id: tab.id, created: tab.created, updated: tab.lastOut, cwd, root: rootCache.get(cwd) ?? null, folder: basename(cwd || ""),
			program: programOf(fg, pi), osc: tab.osc ?? null, running, doneAt: tab.doneAt ?? 0,
			session: sess && { id: sess.id, name: sess.name, parent: sess.parent, parentName: sess.parentName },
			procs: procs.map(({ pid, comm, etime }) => ({ pid, comm, etime })) };
	}
	let metaCache: { at: number; p?: Promise<unknown> } = { at: 0 };
	async function metaNow() {
		const all = await procTable(), list = visible();
		const trees = list.map(t => tree(t.pty.pid, all));
		const where = await cwds(trees.map(p => (p.find(isPi) ?? fgOf(p))?.pid).filter((x): x is number => !!x));
		for (const c of new Set(where.values())) if (!rootCache.has(c)) rootCache.set(c, await gitRoot(c));
		const tabsOut = list.map((t, i) => describe(t, trees[i], where));
		// Pi sessions running outside the page (Otty, tmux): listed so the sidebar shows every session.
		const inTabs = new Set(tabsOut.map(t => t.session?.id).filter(Boolean));
		const sessions = liveSessions().filter(s => !inTabs.has(s.id)).map(s => ({ id: s.id, name: s.name, cwd: s.cwd, parent: s.parent, busy: s.busy, started: s.lastTs * 1000, pid: s.pid }));
		return { tabs: tabsOut, sessions };
	}
	const meta = () => { if (!metaCache.p || Date.now() - metaCache.at > 1000) metaCache = { at: Date.now(), p: metaNow().catch(() => ({ tabs: [], sessions: [] })) }; return metaCache.p!; };

	/** Open an outside session here: attach when it runs in tmux, else a shell in its cwd with `pi --session <id>` typed, not run. */
	async function openSession(id: string) {
		const s = piSessions().find(x => x.id === id);
		if (!s) return undefined;
		const all = await procTable();
		const chain: number[] = []; for (let p = s.pid ? all.get(s.pid) : undefined; p && chain.length < 30; p = all.get(p.ppid)) chain.push(p.pid);
		if (chain.some(pid => all.get(pid)?.comm === "tmux")) {
			// Phi's own tmux server first (launchPi starts every pi there), then brook's default one.
			for (const sock of [PHI_TMUX, OLD_PHI_TMUX, undefined]) {
				const args = [...(sock ? ["-L", sock] : []), "list-panes", "-a", "-F", "#{pane_pid} #{session_name}"];
				const panes = await new Promise<string>(ok => execFile("tmux", args, { encoding: "utf8" }, quietly((_e: unknown, out: string) => ok(out ?? ""))));
				for (const line of panes.split("\n")) { const [pid, name] = line.split(" "); if (name && chain.includes(Number(pid))) return createTab({ cwd: s.cwd ?? undefined, cmd: `tmux ${sock ? `-L ${sock} ` : ""}attach -t ${JSON.stringify(name)}` }); }
			}
		}
		// Not attachable (an Otty pane, a plain terminal): a shell in its folder with the resume line typed, not run, since the
		// session is still open elsewhere and two Pis on one session would both write it.
		return createTab({ cwd: s.cwd ?? undefined, type: `pi --session ${id}` });
	}

	// ---- HTTP ----
	const send = (res: ServerResponse, code: number, v: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
	const body = async (req: IncomingMessage) => { let b = ""; for await (const c of req) b += c; return b ? JSON.parse(b) : {}; };
	const newTab = async (req: IncomingMessage) => {
		const a = await body(req), from = a.from && tabs.get(String(a.from));
		const cwd = typeof a.cwd === "string" ? a.cwd : from ? (await cwds([from.pty.pid])).get(from.pty.pid) : undefined;
		const t = createTab({ cwd, cmd: typeof a.cmd === "string" ? a.cmd : undefined, view: !!a.view });
		return { id: t.id, cwd: t.cwd };
	};
	const openSessionRoute = async (req: IncomingMessage): Promise<[number, unknown]> => {
		const t = await openSession(String((await body(req)).id ?? ""));
		return t ? [200, { id: t.id, cwd: t.cwd }] : [404, { error: "no such session" }];
	};
	const openOnMac = async (req: IncomingMessage): Promise<[number, unknown]> => {
		const { app, path: p } = await body(req);
		if (typeof p !== "string" || !p.startsWith("/")) return [400, { error: "absolute path needed" }];
		execFile("open", app === "finder" ? ["-R", p] : typeof app === "string" && app ? ["-a", app, p] : [p], quietly(() => {}));
		return [200, { ok: true }];
	};
	const saveUi = async (req: IncomingMessage) => { kvSet(UI_KEY, { ...kvGet(UI_KEY, {}), ...await body(req) }); return { ok: true }; };
	type Route = (req: IncomingMessage, res: ServerResponse) => Promise<[number, unknown] | undefined> | [number, unknown] | undefined;
	const ok = (v: unknown): [number, unknown] => [200, v];
	const routes: Record<string, Route> = {
		"GET /tabs": () => ok(visible().map(t => ({ id: t.id, cwd: t.cwd }))),
		"POST /tabs": async req => ok(await newTab(req)),
		"POST /open-session": openSessionRoute,
		"GET /meta": async () => ok(await meta()),
		"GET /home": () => ok({ home: homedir() }),
		"GET /ui": () => ok(kvGet(UI_KEY, {})),
		"POST /ui": async req => ok(await saveUi(req)),
		"POST /open": openOnMac,
		"POST /quit": (_req, res) => { send(res, 200, { ok: true }); stop(); return undefined; },
	};
	/** /tabs/<id>[/info|git|files|close]: facts about one tab for the details panel. */
	async function tabRoute(path: string, url: URL): Promise<[number, unknown]> {
		const m = /^\/tabs\/(\d+)(?:\/(info|git|files|close))?$/.exec(path), t = m ? tabs.get(m[1]) : undefined;
		if (m?.[2] === "close") { t?.pty.kill(); return ok({ ok: true }); }
		if (!m || !t) return [404, { error: "not found" }];
		const all = await procTable(), own = tree(t.pty.pid, all);
		// A tmux attach shows the attached session's panes too, so its Pi (Pi section, Outputs) is found.
		const procs = sessionOf(own) ? own : [...own, ...await attachedPanes(t, all)];
		const where = await cwds([(procs.find(isPi) ?? fgOf(procs))?.pid ?? t.pty.pid]);
		const d = describe(t, procs, where);
		if (!m[2]) return ok({ id: t.id, cwd: d.cwd });
		if (m[2] === "info") return ok({ ...d, ports: await ports(procs.map(p => p.pid)) });
		if (m[2] === "git") return ok(git(d.cwd));
		const dir = resolve(d.cwd, url.searchParams.get("dir") || ".");
		return ok({ dir, entries: files(dir) });
	}
	const server = createServer(quietlyVoid(async (req: IncomingMessage, res: ServerResponse) => {
		lastUse = Date.now(); heard(req);
		if (req.url === "/hello") return send(res, 200, { ok: true });
		const url = new URL(req.url ?? "/", "http://x"), path = url.pathname.replace(/^\/api\/term/, "");
		try {
			const route = routes[`${req.method} ${path}`];
			const out = route ? await route(req, res) : await tabRoute(path, url);
			if (out) send(res, out[0], out[1]);
		} catch (e) { send(res, 400, { error: String((e as Error)?.message ?? e) }); }
	}));

	// ---- WebSocket: /ws/<tab>?from=<n> ----
	// First text frame: {"start":n,"reset":bool}: where the replay starts in the tab's output (reset = the page's copy is
	// gone from the ring, start over). Then pty output. Page frames: {"t":"i","d"} input, {"t":"r",cols,rows} resize.
	const wss = new WebSocketServer({ noServer: true, maxPayload: 4_000_000 });
	server.on("upgrade", quietly((req: IncomingMessage, sock: Duplex, head: Buffer) => {
		lastUse = Date.now(); heard(req);
		const url = new URL(req.url ?? "/", "http://x"), m = /^(?:\/api\/term)?\/ws\/(\d+)$/.exec(url.pathname), tab = m ? tabs.get(m[1]) : undefined;
		if (!tab) { sock.destroy(); return; }
		wss.handleUpgrade(req, sock, head, quietly((ws: WebSocket) => {
			const from = Number(url.searchParams.get("from") ?? -1), start = tab.total - tab.size, keep = from >= start && from <= tab.total;
			ws.send(JSON.stringify({ start: keep ? from : start, reset: !keep }));
			const tail = tab.chunks.join("").slice(keep ? from - start : 0);
			if (tail) ws.send(tail);
			tab.clients.add(ws);
			ws.on("message", quietly((raw: Buffer) => {
				const msg = JSON.parse(raw.toString("utf8"));
				if (msg.t === "i" && typeof msg.d === "string") tab.pty.write(msg.d);
				else if (msg.t === "r" && msg.cols > 0 && msg.rows > 0) tab.pty.resize(Math.min(500, msg.cols | 0), Math.min(300, msg.rows | 0));
			}));
			ws.on("close", quietly(() => tab.clients.delete(ws)));
			ws.on("error", quietly(() => tab.clients.delete(ws)));
		}));
	}));

	mkdirSync(dirname(socket), { recursive: true });
	try { unlinkSync(socket); } catch {}
	const ready = new Promise<void>((ready0, bad) => { server.once("error", quietly(bad)); server.listen(socket, quietly(() => { try { chmodSync(socket, 0o600); } catch {} ready0(); })); });
	const start0 = o.codeHash?.();
	const idleMs = o.idleMs ?? Number(process.env.PHI_TERM_IDLE_MS ?? 30 * 60_000);
	// How often it checks that a hub is still alive (default 1 s; the orphan test uses a short one).
	const orphanMs = o.orphanMs ?? Number(process.env.PHI_TERM_ORPHAN_MS ?? 1000);
	// brook 12-19 (v2 audit): a hub that dies without a handoff (crash, kill) is started again by its supervisor within
	// seconds; the tabs wait PHI_TERM_ORPHAN_GRACE_MS (default 2 min) for it, then go with the host.
	const graceMs = o.orphanGraceMs ?? Number(process.env.PHI_TERM_ORPHAN_GRACE_MS ?? 120_000);
	let lonelySince = 0;
	const orphan = setInterval(quietly(() => {
		for (const p of hubs) if (!isAlive(p)) hubs.delete(p);
		if (!o.parent || hubs.size) { lonelySince = 0; return; }
		lonelySince ||= Date.now();
		if (Date.now() - lonelySince >= graceMs) stop();
	}), orphanMs);
	const watch = setInterval(quietly(() => {
		if (tabs.size) return;
		if ((start0 && wanted && wanted !== start0) || Date.now() - lastUse > idleMs) stop();
	}), o.watchMs ?? Math.min(30_000, Math.max(200, idleMs / 4)));
	function stop() { clearInterval(watch); clearInterval(orphan); for (const t of tabs.values()) try { t.pty.kill(); } catch {} server.close(); try { unlinkSync(socket); } catch {} if (import.meta.url === `file://${process.argv[1]}`) setTimeout(quietly(() => process.exit(0)), 50); }
	return { ready, stop, tabs };
}

/** This host's own code, compared with what the hub would start (x-phi-host-code): a new release takes over once no tab is open. */
const here = dirname(fileURLToPath(import.meta.url));
const codeHash = () => termCodeHash(here);

if (import.meta.url === `file://${process.argv[1]}`) {
	const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
	const host = startTermHost({ socket: arg("--socket"), parent: Number(arg("--parent")) || undefined, codeHash });
	await host.ready;
	process.on("SIGTERM", quietly(() => host.stop()));
}
