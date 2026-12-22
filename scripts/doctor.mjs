#!/usr/bin/env node
// `npm run doctor` (brook 11-10: "make our whole repo easy to diagnose and fix; each part clear"). One line per part:
// OK, or what is wrong and where to look. Local only (localhost, files, launchctl, git), under 3 s.
// brook 11-13: plus one `tests` line (the last `npm run ratchet`: when, pass/fail, coverage) and the top 5 hotspots.
// Paths come from env so tests can point it at fake dirs: PHI_HOME (~/.phi), PI_CODING_AGENT_DIR (~/.pi/agent),
// PHI_REMOTE_PORT (8787); tests pass piVersion to skip running pi.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { lastRunLine } from "./ratchet.mjs";

const root = join(import.meta.dirname, "..");
const read = f => { try { return readFileSync(f, "utf8"); } catch { return undefined; } };
// The installed tools, not this repo's node_modules/.bin (npm run puts it first on PATH).
const PATH = (process.env.PATH ?? "").split(":").filter(p => !p.includes("node_modules/.bin")).join(":");
const sh = (cmd, args, ms = 1500) => { try { return execFileSync(cmd, args, { encoding: "utf8", timeout: ms, env: { ...process.env, PATH }, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return undefined; } };
const ok = (part, msg = "OK") => ({ part, ok: true, msg });
const bad = (part, msg) => ({ part, ok: false, msg });

export function env(e = process.env, fake = {}) {
	const home = e.PHI_HOME ?? join(homedir(), ".phi"), agent = e.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent");
	return { home, agent, port: Number(e.PHI_REMOTE_PORT || 8787),
		token: fake.token ?? read(join(agent, "phi-remote/token"))?.trim(),
		ratchetFile: fake.ratchetFile ?? join(root, ".ratchet/last.json"),
		piVersion: fake.piVersion, now: Date.now() };
}

export async function hub(c) {
	const where = `see ${c.home}/logs and plugins/remote/hub/hub-service.ts`;
	try {
		const r = await fetch(`http://127.0.0.1:${c.port}/`, { signal: AbortSignal.timeout(1000) });
		return r.status < 500 ? ok("hub", `OK (:${c.port} answers ${r.status})`) : bad("hub", `:${c.port} answers ${r.status}; ${where}`);
	} catch { return bad("hub", `nothing answers on :${c.port}; ${where}`); }
}

/** Tools every fresh Phi session has (smoke-session checks bash+subagent are on at start). */
export const DEFAULT_TOOLS = ["read", "bash", "edit", "write", "job", "check", "session", "question", "subagent"];

/** Each live session's active tools (core/live-session.ts `tools`) against a fresh session's defaults. Read-only GETs. */
export async function sessionTools(c) {
	const part = "session tools";
	if (!c.token) return ok(part, "skipped (no hub token)");
	const get = async p => { const r = await fetch(`http://127.0.0.1:${c.port}${p}`, { headers: { authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(1000) }); if (!r.ok) throw Error(String(r.status)); return r.json(); };
	let list; try { list = (await get("/api/sessions")).filter(s => !s.unregistered); } catch { return ok(part, "skipped (hub not answering)"); }
	const rows = await Promise.all(list.map(async s => { try { return { s, full: await get(`/api/sessions/${encodeURIComponent(s.id)}?after=0`).then(r => r.meta) }; } catch { return { s }; } }));
	const stale = [], silent = [];
	for (const { s, full } of rows) {
		const name = s.name || s.id;
		if (!Array.isArray(full?.tools)) { silent.push(name); continue; }
		const miss = DEFAULT_TOOLS.filter(t => !full.tools.includes(t));
		if (miss.length) stale.push(`${name} is missing ${miss.join(", ")}; needs a full restart (/quit and reopen), not /reload`);
	}
	const msgs = [...stale, ...(silent.length ? [`${silent.join(", ")} runs Phi code older than this check (no tools published); /reload, then run doctor again`] : [])];
	return msgs.length ? bad(part, msgs.join("; ")) : ok(part, `OK (${rows.length} sessions have the default tools)`);
}

/** brook 11-11 ("we'd better checking such consistency, that's the key"): one line per session comparing what the UI
 * shows (the published subagent rows and whether the Mac line is mounted) with the truth (live run dirs). Pure. */
export function subagentConsistency(name, liveIds, ui) {
	const part = "subagent lines", n = liveIds.length, rows = ui?.rows ?? 0;
	if (n !== rows) return bad(part, `${name}: ${n} live run(s) on disk, ${rows} shown${n > rows ? " (ghost helpers)" : " (dead run still shown)"}`);
	if (n && ui?.shown === false) return bad(part, `${name}: ${n} live run(s) but the Mac line is not drawn`);
	return ok(part, n ? `${name}: OK (${n} live, ${rows} shown)` : `${name}: OK`);
}

/** brook 2026-12-11: the subagents plugin ships in a package (phi-personal), not the base. Its folder in the installed
 *  packages (core/installed.ts), or undefined. c.packages (roots) is a test seam. */
async function subagentsPlugin(c) {
	const roots = c.packages ?? (await import("../plugins/core/installed.ts")).packageRoots();
	return roots.map(r => join(r, "plugins/subagents")).find(d => existsSync(join(d, "subagent-widget.ts")));
}
const NO_SUBAGENTS = "skipped (no subagents plugin installed)";

/** Every live session's rows against sessionJobs (plugins/subagents/subagent-widget.ts), the one live-run list. */
export async function subagentLines(c) {
	const part = "subagent lines";
	const dir = await subagentsPlugin(c);
	if (!dir) return ok(part, NO_SUBAGENTS);
	const get = async p => { const r = await fetch(`http://127.0.0.1:${c.port}${p}`, { headers: { authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(1000) }); if (!r.ok) throw Error(String(r.status)); return r.json(); };
	let list; try { list = (await get("/api/sessions")).filter(s => !s.unregistered); } catch { return ok(part, "skipped (hub not answering)"); }
	const { createJiti } = await import("jiti");
	const { sessionJobs } = await createJiti(import.meta.url).import(join(dir, "subagent-widget.ts"));
	const all = sessionJobs(undefined, c.runsDir);
	const bads = [];
	let total = 0;
	for (const s of list) {
		let full; try { full = (await get(`/api/sessions/${encodeURIComponent(s.id)}?after=0`)).meta; } catch { continue; }
		// status.json sessionId is the session file; its name ends with _<hub id>.jsonl.
		const mine = all.filter(j => { const f = j.sessionFile ?? ""; return f.endsWith(`_${s.id}.jsonl`) || f === s.id; }).map(j => j.asyncId);
		const rows = Array.isArray(full?.subagents) ? full.subagents.filter(r => r.running !== false) : [];
		const r = subagentConsistency(s.name ?? s.id, mine, { rows: rows.length, shown: rows.some(x => x.drawn === false) ? false : undefined });
		total += mine.length;
		if (!r.ok) bads.push(r.msg);
	}
	return bads.length ? bad(part, bads.join("; ")) : ok(part, `OK (${total} live run(s) match what ${list.length} sessions show)`);
}

/** The live slot from the router's /slots (blue/green relay). c.readLive is a test seam. */
export async function relay(c) {
	const { readLive } = await import("./deploy-relay.mjs");
	const { cloudflare } = await import("../plugins/remote/transports/cloudflare/index.ts");
	const { remoteConfig } = await import("../plugins/remote/transports/index.ts");
	if (!remoteConfig().transports.includes(cloudflare({}).name)) return ok("relay", "off (cloudflare not in remote.transports)");
	const { cloudflareOrigin } = await import("../plugins/remote/transports/cloudflare/origin.ts");
	const origin = c.origin ?? cloudflareOrigin();
	const live = await (c.readLive ?? readLive)(origin);
	if (!live) return bad("relay", `could not read the live slot from ${origin || "(no origin)"}/slots; see ${c.home}/relay-deploy.out`);
	return ok("relay", `OK (live slot ${live})`);
}

/** brook 11-20: code-written state lives in ~/.phi/phi.db (plugins/core/phidb.ts); it must open and be WAL. */
export function phidb(c) {
	const f = join(c.home, "phi.db");
	if (!existsSync(f)) return ok("phi db", "OK (not created yet)");
	try {
		const d = new DatabaseSync(f, { readOnly: true }), mode = d.prepare("PRAGMA journal_mode").get()?.journal_mode, n = d.prepare("SELECT count(*) n FROM kv").get()?.n; d.close();
		return mode === "wal" ? ok("phi db", `OK (${n} kv keys)`) : bad("phi db", `${f} journal_mode=${mode}, expected wal`);
	} catch (e) { return bad("phi db", `${f} does not open: ${e.message}`); }
}

export function subagentConfig(c) {
	if (c.packages && !c.packages.some(r => existsSync(join(r, "plugins/subagents")))) return ok("subagent config", NO_SUBAGENTS);
	const f = join(c.agent, "extensions/subagent/config.json"), t = read(f);
	if (t === undefined) return bad("subagent config", `no ${f}; a Phi session writes it on start (plugins/background/subagent-settings.ts)`);
	let v; try { v = JSON.parse(t); } catch { return bad("subagent config", `${f} does not parse`); }
	return v.toolActivation === "eager" ? ok("subagent config") : bad("subagent config", `toolActivation is ${JSON.stringify(v.toolActivation)}, not "eager"; restart a Phi session or see plugins/background/subagent-settings.ts`);
}

export function piVersion(c) {
	const pin = JSON.parse(read(join(root, "package.json"))).devDependencies?.["@earendil-works/pi-coding-agent"];
	const have = c.piVersion ?? sh("pi", ["--version"]);
	if (!have) return bad("Pi version", "pi --version gave nothing; is pi on PATH?");
	return have === pin ? ok("Pi version", `OK (${have})`) : bad("Pi version", `pi is ${have}, package.json pins ${pin}; update the pin (devDependencies) or the install`);
}

/** Every JSON / JSONL data file Phi keeps; names the owner from tests/one-owner.json. */
export function dataFiles(c) {
	const owners = JSON.parse(read(join(root, "tests/one-owner.json")) ?? "{}").owners ?? {};
	const dirs = [c.home, join(c.home, "proactive"), join(c.home, "run"), join(c.home, "remote")];
	const broken = [];
	let n = 0;
	for (const d of dirs) {
		let names = []; try { names = readdirSync(d); } catch { continue; }
		for (const f of names.filter(f => /\.jsonl?$/.test(f))) {
			const p = join(d, f), t = read(p) ?? ""; n++;
			const badLines = f.endsWith(".jsonl") ? t.split("\n").filter(l => l.trim()).filter(l => { try { JSON.parse(l); return false; } catch { return true; } }).length : (() => { try { JSON.parse(t); return 0; } catch { return 1; } })();
			if (badLines) broken.push(`${p}${f.endsWith(".jsonl") ? ` (${badLines} bad lines)` : ""}${owners[basename(p)] ? ` [writer ${owners[basename(p)]}]` : ""}`);
		}
	}
	return broken.length ? bad("data files", `${broken.length} of ${n} do not parse: ${broken.join("; ")}`) : ok("data files", `OK (${n} parse)`);
}

/** brook 11-17 ("my phone cannot connect"): the phone's own link log (~/.phi/phone-link.log, sent by the page when it
 * reconnects). Shows the last outage: from the first down event (close, agent-offline, timeout...) to the next "up". A line
 * to read, never a problem. */
const DOWN = new Set(["close", "agent-offline", "not-connected", "timeout", "check-dead", "wake-dead", "net-offline", "slots-fail"]);
export function phoneLink(c) {
	const rows = (read(join(c.home, "phone-link.log")) ?? "").split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return undefined; } }).filter(Boolean);
	if (!rows.length) return ok("phone link", "no phone link log yet (the page sends it when it reconnects)");
	let last;
	for (const dev of ["iPhone", "iPad"]) {
		let from;
		for (const r of rows.filter(r => r.device === dev)) {
			if (DOWN.has(r.e)) { from ??= r; continue; }
			if (r.e === "up" && from) { const ms = Date.parse(r.at) - Date.parse(from.at); if (ms >= 2000 && (!last || r.at > last.to)) last = { dev, from: from.at, to: r.at, ms, why: from.e + (from.c ? ` ${from.c}` : ""), slot: from.s }; from = undefined; }
		}
	}
	const n = rows.at(-1);
	if (!last) return ok("phone link", `no outage logged (last ${n.device} event ${n.at})`);
	const t = s => s.slice(5, 19).replace("T", " ") + "Z";
	return ok("phone link", `last outage ${last.dev} ${t(last.from)} to ${t(last.to)} (${Math.round(last.ms / 1000)} s, began with ${last.why}${last.slot ? ` on ${last.slot}` : ""}); log ${c.home}/phone-link.log`);
}

/** brook 11-13: the test numbers next to the runtime health. Read from the last `npm run ratchet` result; a line to
 * read, never a problem here (the ratchet itself is what fails). */
export const tests = c => ok("tests", lastRunLine(c.ratchetFile));

export async function doctor(c = env()) {
	const sync = [phidb, subagentConfig, piVersion, dataFiles, phoneLink].map(f => { try { return f(c); } catch (e) { return bad(f.name || "check", `check crashed: ${e.message}`); } });
	const [h, t, l, r] = await Promise.all([hub(c), sessionTools(c), subagentLines(c).catch(e => bad("subagent lines", `check crashed: ${e.message}`)), relay(c).catch(e => bad("relay", `check crashed: ${e.message}`))]);
	return [h, t, l, r, ...sync, tests(c)];
}

/** Top n files by baselined ESLint findings (eslint-suppressions.json) x commits touching them. */
export function hotspotLines(n = 5, cwd = fileURLToPath(new URL("..", import.meta.url))) {
	const sup = JSON.parse(readFileSync(join(cwd, "eslint-suppressions.json"), "utf8"));
	const churn = {};
	for (const l of execFileSync("git", ["log", "--format=", "--name-only"], { cwd, encoding: "utf8", maxBuffer: 64 << 20 }).split("\n")) if (l) churn[l] = (churn[l] ?? 0) + 1;
	const rows = Object.entries(sup).map(([file, rules]) => { const f = Object.values(rules).reduce((a, r) => a + r.count, 0); return { file, f, c: churn[file] ?? 0, score: f * Math.max(churn[file] ?? 0, 1) }; })
		.sort((a, b) => b.score - a.score).slice(0, n);
	return ["hotspots (baselined eslint findings x churn; nothing fails on it)", ...rows.map(r => `  ${r.file}  findings ${r.f}  churn ${r.c}  score ${r.score}`)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const t0 = Date.now(), rows = await doctor();
	const w = Math.max(...rows.map(r => r.part.length));
	for (const r of rows) console.log(`${r.ok ? "✓" : "✗"} ${r.part.padEnd(w)}  ${r.msg}`);
	console.log(`${rows.filter(r => !r.ok).length} problem(s), ${Date.now() - t0} ms`);
	// Agreed 11-11: "phi doctor shows two numbers, hotspots and coverage". brook 12-01: hotspots = ESLint findings still in
	// the baseline (eslint-suppressions.json) x git churn per file; printed, never a problem.
	try { console.log("\n" + hotspotLines().join("\n")); } catch (e) { console.log(`\nhotspots: not measured (${e.message})`); }
	// brook 11-13: where each agent's time went today (state/agents.ts reads the event log; nothing fails on it).
	try { const { run } = await import("./agents.mjs"); const all = run([]); console.log("\n" + all.slice(0, 6).join("\n") + (all.length > 6 ? `\n  and ${all.length - 6} more: npm run agents` : "") + "\n  one agent in detail: npm run agents -- <name>"); } catch (e) { console.log(`\nagents: not measured (${e.message})`); }
	process.exitCode = rows.every(r => r.ok) ? 0 : 1;
}
