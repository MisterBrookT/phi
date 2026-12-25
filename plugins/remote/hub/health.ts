// The Health tab (web/features/health-tab): the /health views as sections. pi-x makes them, so this runs its command
// (package-command.ts): `health.mjs [view] [argument]`.
//   GET /api/health-tab                    {available}: a package has the command
//   GET /api/health[/:view[/:argument]]    {view, views, repos, sections}
//   GET /api/health/run/:item              the answer of a command still running, so no view can be called "run"
import type { HubPlugin } from "../../core/hub-plugin.ts";
import { matchPageRoute } from "../api/session-routes.ts";
import { packageCommand, type CommandOptions } from "./package-command.ts";

const viewRoute = (method: string, path: string) => matchPageRoute("getHealth", method, path) ?? matchPageRoute("getHealthView", method, path) ?? matchPageRoute("getHealthArg", method, path);
export const healthRelayAllowed = (path: string, method: string) => !!(matchPageRoute("getHealthTab", method, path) || matchPageRoute("getHealthRun", method, path) || viewRoute(method, path));

const VIEW = /^\w[\w.-]{0,39}$/, ARGUMENT = /^\w[\w .-]{0,39}$/;
/** The command's arguments, or undefined when a part is no view or argument. */
function commandArgs(parts: string[]): string[] | undefined {
	try {
		const args = parts.map(p => decodeURIComponent(p));
		return args.every((a, i) => (i ? ARGUMENT : VIEW).test(a)) ? args : undefined;
	} catch { return undefined; }
}

export const healthHub = (o: Partial<CommandOptions> = {}): HubPlugin => () => {
	const command = packageCommand({ script: "health.mjs", label: "Health", freshMs: 2_000, ...o });
	return {
		route(method, path) {
			const run = matchPageRoute("getHealthRun", method, path);
			if (run) return command.later(run[1]);
			const file = command.file();
			if (matchPageRoute("getHealthTab", method, path)) return { status: 200, body: { available: !!file } };
			const view = viewRoute(method, path);
			if (!view) return undefined;
			if (!file) return { status: 404, body: { error: "Health is not installed" } };
			const args = commandArgs(view.slice(1));
			return args ? command.read(file, args) : { status: 400, body: { error: "No such health view" } };
		},
	};
};
