// Settings > Accounts (web/features/settings/js/26-accounts.ts): the rows, and taking one off the list. The accounts belong to
// pi-x, so this runs its command (package-command.ts). Signing in keeps a process open between requests, so those routes
// (/api/accounts/signin*) stay with pi-x.
//   GET  /api/accounts            {accounts: [row]}
//   GET  /api/accounts/run/:item  the answer of a command still running
//   POST /api/accounts/remove     {id, confirm: "unregister-only"}: off the list; the login and its files stay
import type { HubPlugin } from "../../core/hub-plugin.ts";
import { matchPageRoute } from "../api/session-routes.ts";
import { packageCommand, type CommandOptions } from "./package-command.ts";

export const accountsRelayAllowed = (path: string, method: string) =>
	!!(matchPageRoute("getAccounts", method, path) || matchPageRoute("getAccountsRun", method, path) || matchPageRoute("postAccountsRemove", method, path));

export const accountsHub = (o: Partial<CommandOptions> = {}): HubPlugin => () => {
	// 2 s: several pages share one run, and a Terminal sign-in, read every 3 s, still sees each change.
	const command = packageCommand({ script: "accounts.mjs", label: "Accounts", freshMs: 2_000, ...o });
	return {
		route(method, path, body) {
			const run = matchPageRoute("getAccountsRun", method, path);
			if (run) return command.later(run[1]);
			const list = matchPageRoute("getAccounts", method, path);
			if (!list && !matchPageRoute("postAccountsRemove", method, path)) return undefined;
			const file = command.file();
			if (!file) return { status: 404, body: { error: "Accounts are not installed" } };
			if (list) return command.read(file, ["list"]);
			return (async () => {
				const input = await body().catch(() => undefined);
				if (input?.confirm !== "unregister-only") return { status: 400, body: { error: "Confirm local unregistration; provider login and credentials will be kept." } };
				if (typeof input.id !== "string" || !input.id || input.id.length > 200) return { status: 400, body: { error: "id must be an account id" } };
				return command.write(file, ["remove", "--id", input.id]);
			})();
		},
	};
};
