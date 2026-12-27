// Settings > Accounts (web/features/settings/js/26-accounts.ts): the rows, adding one and taking one off the list. The accounts belong to
// pi-x, so this runs its command (package-command.ts). Signing in keeps a process open between requests, so those routes
// (/api/accounts/signin*) stay with pi-x.
//   GET  /api/accounts            {accounts: [row], providers: [line], add: [{provider, name}]}
//   GET  /api/accounts/run/:item  the answer of a command still running
//   POST /api/accounts/add        {provider, name}: the new list and `added`, its id; no sign-in yet
//   POST /api/accounts/remove     {id, confirm: "unregister-only"}: off the list; the login and its files stay
import type { HubPlugin } from "../../core/hub-plugin.ts";
import { matchPageRoute } from "../api/session-routes.ts";
import { packageCommand, type CommandOptions } from "./package-command.ts";

const ROUTES = ["getAccounts", "getAccountsRun", "postAccountsAdd", "postAccountsRemove"] as const;
export const accountsRelayAllowed = (path: string, method: string) => ROUTES.some(r => matchPageRoute(r, method, path));

/** The command's arguments for a change, or what is wrong with it. */
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
type Input = { id?: unknown; confirm?: unknown; provider?: unknown; name?: unknown } | undefined;
const addArgs = (i: Input) => text(i?.provider) && text(i.name) ? ["add", "--provider", i.provider, "--name", i.name] : "An account needs a provider and a name";
const removeArgs = (i: Input) => i?.confirm !== "unregister-only" ? "Confirm local unregistration; provider login and credentials will be kept." : text(i.id) ? ["remove", "--id", i.id] : "id must be an account id";

export const accountsHub = (o: Partial<CommandOptions> = {}): HubPlugin => () => {
	// 2 s: several pages share one run, and a Terminal sign-in, read every 3 s, still sees each change.
	const command = packageCommand({ script: "accounts.mjs", label: "Accounts", freshMs: 2_000, ...o });
	return {
		route(method, path, body) {
			const run = matchPageRoute("getAccountsRun", method, path);
			if (run) return command.later(run[1]);
			const list = matchPageRoute("getAccounts", method, path);
			const argsOf = matchPageRoute("postAccountsAdd", method, path) ? addArgs : matchPageRoute("postAccountsRemove", method, path) ? removeArgs : undefined;
			if (!list && !argsOf) return undefined;
			const file = command.file();
			if (!file) return { status: 404, body: { error: "Accounts are not installed" } };
			if (!argsOf) return command.read(file, ["list"]);
			return (async () => {
				const args = argsOf(await body().catch(() => undefined));
				return typeof args === "string" ? { status: 400, body: { error: args } } : command.write(file, args);
			})();
		},
	};
};
