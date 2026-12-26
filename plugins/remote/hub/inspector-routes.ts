import { matchPageRoute } from "../api/session-routes.ts";
// brook 12-13 (inspector PR 3, Otty-like): the inspector's tabs come from ~/.phi/config.json `inspector.tabs`;
// GET /api/inspector reads them, POST changes them by one action (api/inspector-tabs.ts), and the event `inspector` then gives every
// open page the new list (brook 12-27; a page that connects gets it too). `rev` grows with each change: an answer that comes late never
// replaces a newer list. POST /api/reveal {session, how, path} runs
// `open -R <path>` (Finder) or `open -a "Visual Studio Code" <path>` on the Mac, only for that session's own cwd; the relay never
// forwards it (the phone hides those actions).
import { execFile } from "node:child_process";
import { quietly } from "../../core/stale.ts";
import type { HubPlugin } from "../../core/hub-plugin.ts";
import { changeInspectorTabs, readConfig } from "../../core/config.ts";
import { changeTabs, type InspectorAction } from "../api/inspector-tabs.ts";

export type Run = (cmd: string, args: string[]) => void;
const realRun: Run = (cmd, args) => { execFile(cmd, args, { timeout: 10_000 }, quietly(() => {})); };

export const inspectorRelayAllowed = (path: string, method: string) => path === "/api/inspector" && (method === "GET" || method === "POST");

export const inspectorHub = (opts: { run?: Run } = {}): HubPlugin => ctx => {
	const run = opts.run ?? realRun;
	let rev = Date.now(); // the clock, so it also grows over a restart of the hub
	const state = () => { const { tabs, cron } = readConfig().inspector; return { tabs, cron, rev }; };
	return {
		initial() { try { return [["inspector", state()]]; } catch { return []; } }, // a broken config file: the health check names it
		route(method, path, body) {
			if (matchPageRoute("getInspector", method, path) || matchPageRoute("postInspector", method, path)) {
				if (method === "GET") return { status: 200, body: state() };
				return (async () => {
					const b = await body();
					// A page from before 12-27 sends its whole list, which may be old.
					if (!b || "tabs" in b) return { status: 409, body: { error: "Not saved: this page is from an older Phi. Reload it, then change the tabs again." } };
					try {
						if (changeInspectorTabs(tabs => changeTabs(tabs, b as InspectorAction))) { rev = Math.max(rev + 1, Date.now()); ctx.publish("inspector", state()); }
					} catch (e) { return { status: 400, body: { error: (e as Error).message } }; }
					return { status: 200, body: state() };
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
