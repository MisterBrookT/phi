// The model sheet's Roles tab (web/core/js/27b-model-roles.ts): which models each role uses, in order. The roles and their
// file (models.yaml) belong to pi-x, so this runs its command, `node <package>/scripts/model-roles.mjs read|set`, which
// prints JSON: exit 0 = done, 2 = refused with only {error}, 1 = crashed. No installed package has it: no tab.
//   GET  /api/model-roles           {available}: is the command there (runs nothing)
//   GET  /api/model-roles/:id       the roles and models for a live session
//   POST /api/model-roles/:id       {role, list}: save; list null = the default list
//   GET  /api/model-roles/run/:item the answer of a command still running
// A first read took 27 s on a busy Mac (2026-12-25) and the relay gives up after 15 s: after ANSWER_MS the answer is
// {pending: run} and the page asks for that run. A save cut off at LIMIT_MS may still have been written: {unsure: true},
// and the page reads again before it says anything.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { HubPlugin, HubRouteResult } from "../../core/hub-plugin.ts";
import { packageRoots } from "../../core/installed.ts";
import { quiet, quietly } from "../../core/stale.ts";
import { matchPageRoute } from "../api/session-routes.ts";

const ANSWER_MS = 8_000, LIMIT_MS = 60_000, FRESH_MS = 10_000, KEEP_MS = 120_000;
const command = () => packageRoots().slice(1).map(r => join(r, "scripts/model-roles.mjs")).find(f => existsSync(f));

export const modelRolesRelayAllowed = (path: string, method: string) =>
	!!(matchPageRoute("getModelRoles", method, path) || matchPageRoute("getModelRolesRun", method, path) || matchPageRoute("getModelRolesId", method, path) || matchPageRoute("postModelRolesId", method, path));

const parsed = (text: string): Record<string, unknown> | undefined => { try { const v = JSON.parse(text); return v && typeof v === "object" ? v : undefined; } catch { return undefined; } };

function runCommand(file: string, args: string[], limitMs: number): Promise<HubRouteResult> {
	return new Promise(done => {
		execFile(process.execPath, [file, ...args], { timeout: limitMs, killSignal: "SIGKILL", maxBuffer: 16 << 20 }, quietly((err, stdout) => {
			const body = parsed(stdout);
			if (!err && body) return done({ status: 200, body });
			if (err?.killed) return done(args[0] === "set" ? { status: 200, body: { unsure: true } } : { status: 504, body: { error: `Model roles took over ${Math.round(limitMs / 1000)} s; try again` } });
			if (err?.code === 2 && typeof body?.error === "string") return done({ status: 400, body: { error: body.error } });
			done({ status: 502, body: { error: "The model roles command failed" } });
		}));
	});
}

export const modelRolesHub = (o: { answerMs?: number; limitMs?: number; freshMs?: number } = {}): HubPlugin => ctx => {
	const runs = new Map<string, Promise<HubRouteResult>>(), reads = new Map<string, string>();
	let lastSave: Promise<unknown> = Promise.resolve();
	const start = (work: Promise<HubRouteResult>) => {
		const id = randomUUID();
		runs.set(id, work);
		void quiet(() => work.then(() => { setTimeout(quietly(() => runs.delete(id)), KEEP_MS).unref(); }));
		return id;
	};
	/** The run's answer, or {pending} when it takes longer than one request may. */
	const answer = async (id: string): Promise<HubRouteResult> => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const later = new Promise<HubRouteResult>(r => { timer = setTimeout(quietly(() => r({ status: 200, body: { pending: id } })), o.answerMs ?? ANSWER_MS); });
		try { return await Promise.race([runs.get(id)!, later]); } finally { clearTimeout(timer); }
	};
	const read = (file: string, session: string) => {
		const have = reads.get(session);
		if (have && runs.has(have)) return have;
		const work = lastSave.then(() => runCommand(file, ["read", "--session", session], o.limitMs ?? LIMIT_MS)), id = start(work);
		reads.set(session, id);
		const forget = () => { if (reads.get(session) === id) reads.delete(session); };
		void quiet(() => work.then(r => { if (r.status === 200) setTimeout(quietly(forget), o.freshMs ?? FRESH_MS).unref(); else forget(); }));
		return id;
	};
	const save = (file: string, session: string, role: string, list: unknown) => {
		const work = lastSave.then(() => { reads.clear(); return runCommand(file, ["set", "--role", role, "--list", JSON.stringify(list), "--session", session], o.limitMs ?? LIMIT_MS); });
		lastSave = work.then(() => reads.clear());
		return start(work);
	};
	return {
		route(method, path, body) {
			if (matchPageRoute("getModelRoles", method, path)) return { status: 200, body: { available: !!command() } };
			const run = matchPageRoute("getModelRolesRun", method, path);
			if (run) return runs.has(run[1]) ? answer(run[1]) : { status: 404, body: { error: "This answer is gone; open Roles again" } };
			const match = matchPageRoute("getModelRolesId", method, path) ?? matchPageRoute("postModelRolesId", method, path);
			if (!match) return undefined;
			const file = command(), session = match[1];
			if (!file) return { status: 404, body: { error: "Model roles are not installed" } };
			if (!ctx.liveSessions().some(s => s.id === session)) return { status: 404, body: { error: "Model scope session is not live" } };
			if (method === "GET") return answer(read(file, session));
			return (async () => {
				const input = await body().catch(() => undefined);
				if (typeof input?.role !== "string" || !/^\w[\w-]{0,39}$/.test(input.role)) return { status: 400, body: { error: "role must be a role name" } };
				if (input.list === undefined) return { status: 400, body: { error: "list must be an array of up to 20 models, or null for auto" } };
				return answer(save(file, session, input.role, input.list));
			})();
		},
	};
};
