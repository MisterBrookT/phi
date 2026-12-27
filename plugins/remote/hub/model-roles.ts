// Model roles (web/core/js/27b-model-roles.ts): which models each role uses, in order. The roles and their
// file (models.yaml) belong to pi-x, so this runs its command, `node <package>/scripts/model-roles.mjs read|set`, which
// prints JSON: exit 0 = done, 2 = refused with only {error}, 1 = crashed. No installed package has it: not offered.
//   GET  /api/model-roles           {available, models}: is the command there; the roles' models as `provider/id`, for the
//                                   model menu's short list (web/core/js/27-model.ts), left out when they take too long
//   GET  /api/model-roles/:id       the roles and models for a live session
//   POST /api/model-roles/:id       {role, list}: save; list null = the default list
//   GET  /api/model-roles/run/:item the answer of a command still running
// A slow answer ({pending}) and a save cut off by the time limit ({unsure}): package-command.ts.
import type { HubPlugin, HubRouteResult } from "../../core/hub-plugin.ts";
import { matchPageRoute } from "../api/session-routes.ts";
import { packageCommand, type CommandOptions } from "./package-command.ts";

export const modelRolesRelayAllowed = (path: string, method: string) =>
	!!(matchPageRoute("getModelRoles", method, path) || matchPageRoute("getModelRolesRun", method, path) || matchPageRoute("getModelRolesId", method, path) || matchPageRoute("postModelRolesId", method, path));

/** A role may name a family (`pi-anthropic/opus`); `families` says which model that is now. */
const ownModels = ({ status, body }: HubRouteResult) => {
	const b = body as { roles?: Record<string, { provider: string; id: string }[]>; families?: Record<string, string> };
	return status !== 200 || !b.roles ? undefined : [...new Set(Object.values(b.roles).flat().map(m => `${m.provider}/${b.families?.[`${m.provider}/${m.id}`] ?? m.id}`))].slice(0, 20);
};

export const modelRolesHub = (o: Partial<CommandOptions> = {}): HubPlugin => ctx => {
	const command = packageCommand({ script: "model-roles.mjs", label: "Model roles", freshMs: 10_000, ...o });
	return {
		route(method, path, body) {
			if (matchPageRoute("getModelRoles", method, path)) {
				const file = command.file();
				if (!file) return { status: 200, body: { available: false } };
				return command.read(file, ["read"]).then(r => ({ status: 200, body: { available: true, models: ownModels(r) } }));
			}
			const run = matchPageRoute("getModelRolesRun", method, path);
			if (run) return command.later(run[1]);
			const match = matchPageRoute("getModelRolesId", method, path) ?? matchPageRoute("postModelRolesId", method, path);
			if (!match) return undefined;
			const file = command.file(), session = match[1];
			if (!file) return { status: 404, body: { error: "Model roles are not installed" } };
			if (!ctx.liveSessions().some(s => s.id === session)) return { status: 404, body: { error: "Model scope session is not live" } };
			if (method === "GET") return command.read(file, ["read", "--session", session]);
			return (async () => {
				const input = await body().catch(() => undefined);
				if (typeof input?.role !== "string" || !/^\w[\w-]{0,39}$/.test(input.role)) return { status: 400, body: { error: "role must be a role name" } };
				if (input.list === undefined) return { status: 400, body: { error: "list must be an array of up to 20 models, or null for auto" } };
				return command.write(file, ["set", "--role", input.role, "--list", JSON.stringify(input.list), "--session", session]);
			})();
		},
	};
};
