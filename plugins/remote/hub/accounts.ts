// Settings > Accounts (web/features/settings/js/26-accounts.ts): the one interface to every account (brook 2026-12-28). OpenCode Go is phi's own
// (opencode-go.ts). Claude, Codex and Google still belong to pi-x: this runs its command (package-command.ts), and leaves their sign-ins
// (/api/accounts/signin*) to its routes. So this plugin is asked first (hub-service.ts) and answers a sign-in only for the id opencode-go.
//   GET  /api/accounts            {accounts: [row], providers: [line], add: [{provider, name, window?}], notes?: [{provider, text}]}
//   GET  /api/accounts/run/:item  the answer of a command still running
//   POST /api/accounts/add        {provider, name}: the new list and `added`, its id; no sign-in yet
//   POST /api/accounts/remove     {id, confirm: "unregister-only"}: off the list; the login and its files stay
import type { HubPlugin, HubRouteResult } from "../../core/hub-plugin.ts";
import { matchPageRoute } from "../api/session-routes.ts";
import { GO, openCodeGo } from "./opencode-go.ts";
import { packageCommand, type CommandOptions } from "./package-command.ts";

const ROUTES = ["getAccounts", "getAccountsRun", "postAccountsAdd", "postAccountsRemove"] as const;
const SIGNIN = "/api/accounts/signin", OURS = `${SIGNIN}/${GO}`;
/** The key window opens on the Mac; a page away from it only sees whether it is open. */
const goSignin = (path: string, method: string) => method === "POST" ? path === SIGNIN || path === `${OURS}/cancel` || path === `${OURS}/input` : method === "GET" && path === OURS;
export const accountsRelayAllowed = (path: string, method: string) => ROUTES.some(r => matchPageRoute(r, method, path)) || goSignin(path, method);

const NOT_CONFIRMED = "Confirm local unregistration; provider login and credentials will be kept.";
const NONE: HubRouteResult = { status: 200, body: { accounts: [], providers: [], add: [] } }, NOT_INSTALLED: HubRouteResult = { status: 404, body: { error: "Accounts are not installed" } };
/** The command's arguments for a change, or what is wrong with it. */
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
type Input = { id?: unknown; confirm?: unknown; provider?: unknown; name?: unknown } | undefined;
const addArgs = (i: Input) => text(i?.provider) && text(i.name) ? ["add", "--provider", i.provider, "--name", i.name] : "An account needs a provider and a name";
const removeArgs = (i: Input) => i?.confirm !== "unregister-only" ? NOT_CONFIRMED : text(i.id) ? ["remove", "--id", i.id] : "id must be an account id";

/** `go`: false = without it, as on another computer than a Mac. */
export const accountsHub = ({ go: ownGo, ...o }: Partial<CommandOptions> & { go?: ReturnType<typeof openCodeGo> | false } = {}): HubPlugin => () => {
	const go = ownGo ?? (process.platform === "darwin" && openCodeGo());
	// 2 s: several pages share one run, and a Terminal sign-in, read every 3 s, still sees each change.
	const command = packageCommand({ script: "accounts.mjs", label: "Accounts", freshMs: 2_000, ...o });
	/** A list gets Go's row; an error, or an answer still to come, is passed on as it is. */
	const whole = async (r: HubRouteResult | Promise<HubRouteResult>): Promise<HubRouteResult> => {
		const { status, body } = await r, list = body as Record<string, unknown>;
		return go && status === 200 && Array.isArray(list.accounts) ? { status, body: await go.with(list) } : { status, body };
	};
	async function signin(on: Exclude<typeof go, false>, method: string, path: string, body: () => Promise<Input>): Promise<HubRouteResult | undefined> {
		if (path === SIGNIN) return (await body())?.id === GO ? { status: 200, body: on.start() } : undefined;
		if (method === "GET") return { status: 200, body: on.status() };
		if (path.endsWith("/input")) return { status: 400, body: { error: "The key goes into the window on the Mac" } };
		on.cancel(); return { status: 200, body: { cancelled: true } };
	}
	/** Go's own part of a change; undefined: not about Go. */
	async function changeGo(on: Exclude<typeof go, false>, adds: boolean, i: Input): Promise<HubRouteResult | undefined> {
		if (adds ? i?.provider !== on.provider : i?.id !== GO) return undefined;
		const wrong = adds ? undefined : i?.confirm !== "unregister-only" ? NOT_CONFIRMED : await on.remove();
		if (wrong) return { status: 400, body: { error: wrong } };
		const file = command.file(), r = await whole(file ? command.read(file, ["list"]) : NONE);
		return adds && r.status === 200 ? { status: 200, body: { ...r.body as object, added: GO } } : r;
	}
	return {
		route(method, path, body) {
			if (go && goSignin(path, method)) return signin(go, method, path, body);
			const run = matchPageRoute("getAccountsRun", method, path);
			if (run) return whole(command.later(run[1]));
			const list = matchPageRoute("getAccounts", method, path);
			const adds = !!matchPageRoute("postAccountsAdd", method, path), argsOf = adds ? addArgs : matchPageRoute("postAccountsRemove", method, path) ? removeArgs : undefined;
			if (!list && !argsOf) return undefined;
			const file = command.file();
			if (!file && !go) return NOT_INSTALLED;
			if (!argsOf) return whole(file ? command.read(file, ["list"]) : NONE);
			return (async () => {
				const input: Input = await body().catch(() => undefined), own = go && await changeGo(go, adds, input);
				if (own) return own;
				if (!file) return NOT_INSTALLED;
				const args = argsOf(input);
				return typeof args === "string" ? { status: 400, body: { error: args } } : whole(command.write(file, args));
			})();
		},
	};
};
