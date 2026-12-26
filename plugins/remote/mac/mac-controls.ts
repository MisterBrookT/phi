import { matchPageRoute } from "../api/session-routes.ts";
// Mac controls brook sets from the phone (Settings or a shortcut); only autoAwake acts on its own (it follows the sessions):
// - cover: the privacy cover over the Mac's displays (privacy-cover.swift reads phi.db kv "mac-controls"; real Mac input turns it off).
// brook 11-20: code-written, so it lives in ~/.phi/phi.db kv "mac-controls" (was mac-controls.json). `home` = the Phi home.
// - awake: keep the Mac from idle sleep while on (a caffeinate the hub owns). Default off.
// - autoAwake (brook 12-18, Otty's prevent-sleep): hold the same caffeinate only while any session is working; release when none is.
// - notify: which agent events push to the phone (Otty's per-event toggles): working (a turn starts), done (a turn ends), ask (a question).
import { quietly } from "../../core/stale.ts"; import { singleInterval } from "../../core/single-timer.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { kvGet, kvSet } from "../../core/phidb.ts";
import { join } from "node:path";
import { phiHome } from "../../core/phi-home.ts"; import { readConfig, writeRestartSessions } from "../../core/config.ts";
import type { HubPlugin } from "../../core/hub-plugin.ts";

export interface NotifyEvents { working: boolean; done: boolean; ask: boolean }
export interface MacControls { cover: boolean; awake: boolean; autoAwake: boolean; notify: NotifyEvents }
const notifyDefaults: NotifyEvents = { working: false, done: true, ask: true };
export const controlsPath = () => phiHome();

export function readControls(file = controlsPath()): MacControls {
	const j = kvGet<any>("mac-controls", {}, file) ?? {}; const n = j.notify ?? {};
	return { cover: j.cover === true, awake: j.awake === true, autoAwake: j.autoAwake === true,
		notify: Object.fromEntries(Object.entries(notifyDefaults).map(([k, d]) => [k, typeof n[k] === "boolean" ? n[k] : d])) as unknown as NotifyEvents };
}
export type ControlsPatch = Partial<Omit<MacControls, "notify">> & { notify?: Partial<NotifyEvents> };
export function writeControls(patch: ControlsPatch, file = controlsPath()): MacControls {
	const now = readControls(file), next = { ...now, ...patch, notify: { ...now.notify, ...patch.notify } };
	kvSet("mac-controls", next, file);
	return next;
}

export type Caffeinate = () => { kill(): void };
const realCaffeinate: Caffeinate = () => {
	// -i: no idle sleep, -w: ends with this hub. The display may still sleep.
	const c: ChildProcess = spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" });
	c.on("error", quietly(() => {}));
	return { kill: () => c.kill() };
};

export const macControlsRelayAllowed = (path: string, method: string) => path === "/api/mac" && (method === "GET" || method === "POST");

/** Phone: GET /api/mac reads, POST /api/mac {cover?, awake?, autoAwake?, notify?: {working?, done?, ask?}, afterRestart?} sets.
 *  afterRestart ("reopen" | "empty") is config.json's knobs.restart.sessions, not a control in phi.db. */
export const macControlsHub = (opts: { file?: string; caffeinate?: Caffeinate; followMs?: number } = {}): HubPlugin => ctx => {
	const file = opts.file ?? controlsPath(), start = opts.caffeinate ?? realCaffeinate;
	let held: { kill(): void } | undefined;
	const working = () => { try { return ctx?.liveSessions?.().some(s => s.busy) === true; } catch { return false; } };
	const apply = (c: MacControls) => { const want = c.awake || (c.autoAwake && working()); if (want && !held) held = start(); else if (!want && held) { held.kill(); held = undefined; } return c; };
	apply(readControls(file));
	const answer = (c: MacControls) => ({ ...apply(c), afterRestart: readConfig(file).knobs.restart.sessions });
	// /awake and /cover in any Pi write the db directly, and sessions start and stop working: follow both within 2 s.
	const follow = singleInterval(`mac-controls:${file}`, () => apply(readControls(file)), opts.followMs ?? 2000);
	return {
		route(method, path, body) {
			if (!matchPageRoute("getMac", method, path) && !matchPageRoute("postMac", method, path)) return undefined;
			if (method === "GET") return { status: 200, body: answer(readControls(file)) };
			if (method !== "POST") return undefined;
			return (async () => {
				const b = await body(), patch: ControlsPatch = {};
				if (typeof b?.cover === "boolean") patch.cover = b.cover;
				if (typeof b?.awake === "boolean") patch.awake = b.awake;
				if (typeof b?.autoAwake === "boolean") patch.autoAwake = b.autoAwake;
				const n: Partial<NotifyEvents> = Object.fromEntries(Object.keys(notifyDefaults).filter(k => typeof b?.notify?.[k] === "boolean").map(k => [k, b.notify[k]]));
				if (Object.keys(n).length) patch.notify = n;
				if (b?.afterRestart === "reopen" || b?.afterRestart === "empty") writeRestartSessions(b.afterRestart, file);
				return { status: 200, body: answer(writeControls(patch, file)) };
			})();
		},
		close() { clearInterval(follow); held?.kill(); held = undefined; },
	};
};

/** `/awake [on|off]`, `/cover [on|off|toggle]`: no arg toggles. Returns the line to print, or an error. */
export function macCommand(key: "cover" | "awake", arg: string, file = controlsPath()): { ok: boolean; text: string } {
	const a = arg.trim().toLowerCase(), label = key === "awake" ? "Keep awake" : "Mac cover";
	if (a && !["on", "off", "toggle", "status"].includes(a)) return { ok: false, text: `Usage: /${key} [on|off|toggle|status]` };
	const now = readControls(file);
	const c = a === "status" ? now : writeControls({ [key]: a === "on" ? true : a === "off" ? false : !now[key] }, file);
	return { ok: true, text: `${label} ${c[key] ? "on" : "off"}` };
}
