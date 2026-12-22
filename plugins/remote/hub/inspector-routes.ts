import { matchPageRoute } from "../api/session-routes.ts";
// brook 12-13 (inspector PR 3, Otty-like): the inspector's tabs come from ~/.phi/config.json `inspector.tabs`;
// GET /api/inspector reads them, POST saves them (Settings > Inspector). POST /api/reveal {session, how, path} runs
// `open -R <path>` (Finder) or `open -a "Visual Studio Code" <path>` on the Mac, only for that session's own cwd; the relay never
// forwards it (the phone hides those actions).
import { execFile } from "node:child_process";
import { quietly } from "../../core/stale.ts";
import type { HubPlugin } from "../../core/hub-plugin.ts";
import { readConfig, writeInspectorTabs, type InspectorTab } from "../../core/config.ts";

export type Run = (cmd: string, args: string[]) => void;
const realRun: Run = (cmd, args) => { execFile(cmd, args, { timeout: 10_000 }, quietly(() => {})); };

export const inspectorRelayAllowed = (path: string, method: string) => path === "/api/inspector" && (method === "GET" || method === "POST");

export const inspectorHub = (opts: { run?: Run } = {}): HubPlugin => ctx => {
	const run = opts.run ?? realRun;
	return {
		route(method, path, body) {
			if (matchPageRoute("getInspector", method, path) || matchPageRoute("postInspector", method, path)) {
				if (method === "GET") { const c = readConfig().inspector; return { status: 200, body: { tabs: c.tabs, cron: c.cron } }; }
				if (method !== "POST") return undefined;
				return (async () => {
					const b = await body();
					try { writeInspectorTabs(b?.tabs as InspectorTab[]); } catch (e) { return { status: 400, body: { error: (e as Error).message } }; }
					const c = readConfig().inspector; return { status: 200, body: { tabs: c.tabs, cron: c.cron } };
				})();
			}
			if (!matchPageRoute("postReveal", method, path)) return undefined;
			return (async () => {
				const b = await body(), s = ctx.liveSessions().find(x => x.id === b?.session);
				if (!s || typeof b?.path !== "string" || b.path !== s.cwd) return { status: 403, body: { error: "only the session's own folder" } };
				if (b.how === "finder") run("open", ["-R", s.cwd]);
				// brook 12-18: the `code` CLI is not on PATH (the button did nothing); the app opens by name, as /vscode does.
				else if (b.how === "code") run("open", ["-a", "Visual Studio Code", s.cwd]);
				else return { status: 400, body: { error: "how: finder or code" } };
				return { status: 200, body: { ok: true } };
			})();
		},
	};
};
